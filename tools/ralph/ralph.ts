import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { grokCommandLine } from "./agent.ts";
import { budgetStop, loadConfig, parseMaxFixAttempts, parseMaxIterationsFlag } from "./config.ts";
import { appendRunLog, repoRoot, setRunLog } from "./exec.ts";
import { assertClean, branchAheadOfMain, ensurePhaseBranch, issueBranchName } from "./git.ts";
import { fuseTripped, nextConsecutive, type RunStats } from "./loop-fail.ts";
import { runIteration } from "./loop.ts";
import { PREFLIGHT_RED, runPreflight } from "./preflight.ts";
import { reviewCommandLine } from "./review.ts";
import { notifyRunFinished } from "./notify.ts";
import { billedTokens, emptyUsage, readPhaseTitle, renderSummary, type StopReason, type TokenUsage } from "./summary.ts";
import { ensureMilestone, ensurePhasePr, selectNextIssue, type Issue } from "./tasks.ts";

export { parseMaxFixAttempts };

function parseCli(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      feature: { type: "string" },
      phase: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      "skip-preflight": { type: "boolean", default: false },
      "max-iterations": { type: "string" },
    },
  });
  if (!values.feature) throw new Error("нужен --feature");
  if (!values.phase) throw new Error("нужен --phase");
  const max = values["max-iterations"] === undefined ? undefined : parseMaxIterationsFlag(values["max-iterations"]);
  return {
    feature: values.feature,
    phase: values.phase,
    dryRun: Boolean(values["dry-run"]),
    skipPreflight: Boolean(values["skip-preflight"]),
    max,
  };
}

async function chooseIssue(label: string, cwd: string, skip: Set<number>): Promise<Issue | null> {
  return selectNextIssue(label, cwd, skip);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const invoked = resolve(entry);
  return process.platform === "win32" ? self.toLowerCase() === invoked.toLowerCase() : self === invoked;
}

async function dryRun(feature: string, phase: string, cwd: string): Promise<void> {
  const cfg = loadConfig(feature, phase);
  await ensureMilestone(cfg.milestone, cwd);
  console.log(`фича: ${cfg.feature}`);
  console.log(`метка: ${cfg.label}`);
  console.log(`ветка фазы: ${cfg.branch}`);
  console.log(`журнал: ${cfg.progressPath}`);
  const issue = await chooseIssue(cfg.label, cwd, new Set());
  if (!issue) {
    console.log("нет подходящих задач");
    return;
  }
  console.log(`задача #${issue.number}: ${issue.title}`);
  console.log(`ветка задачи: ${issueBranchName(issue.number, cfg.branch)}`);
  console.log(`preflight: ${cfg.checks.join(", ")}`);
  console.log(`проверки: ${cfg.checks.join(", ")}`);
  console.log(`maxFixAttempts: ${cfg.maxFixAttempts}`);
  console.log(`maxConsecutiveFailures: ${cfg.maxConsecutiveFailures}`);
  console.log(`review: ${cfg.review.enabled ? "on" : "off"}`);
  console.log(`grok: ${grokCommandLine({ promptPath: "prompt-1.md", cwd, cache: null })}`);
  console.log(`grok resume: ${grokCommandLine({ promptPath: "prompt-2.md", cwd, cache: null, sessionId: "<sessionId>" })}`);
  if (cfg.review.enabled) console.log(`grok review: ${reviewCommandLine({ promptPath: "review-prompt-1.md", cwd })}`);
  console.log("команды: gh api issues, gh issue view, git switch/commit/merge/push, grok, gh issue close, gh pr create");
}

function emptyStats(): RunStats {
  return { closed: [], blocked: [], failed: [], leftover: [], blockingLeft: [], closedP1: 0, checkReturns: 0, reviewReturns: 0 };
}

async function main() {
  const cli = parseCli(process.argv.slice(2));
  const cfg = loadConfig(cli.feature, cli.phase);
  const max = cli.max ?? cfg.maxIterations;
  const cwd = await repoRoot();
  if (cli.dryRun) {
    await dryRun(cli.feature, cli.phase, cwd);
    return;
  }
  const startedAt = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = join(cwd, ".ralph", "runs", stamp);
  mkdirSync(runDir, { recursive: true });
  setRunLog(join(runDir, "run.log"));
  console.log(`ralph: run ${runDir}`);
  appendRunLog(`ralph start feature=${cli.feature} phase=${cli.phase} max=${max} maxFixAttempts=${cfg.maxFixAttempts} review=${cfg.review.enabled ? "on" : "off"}`);
  const stats: RunStats = emptyStats();
  const finished = new Set<number>();
  let usage: TokenUsage = emptyUsage();
  let stopReason: StopReason = "задачи кончились";
  let stopDetail: string | undefined;
  let consecutive = 0;
  let started = false;
  try {
    await assertClean(cwd);
    await ensureMilestone(cfg.milestone, cwd);
    started = true;
    await ensurePhaseBranch(cfg.branch, cwd);
    if (!cli.skipPreflight) {
      const logPath = join(runDir, "preflight.log");
      console.log("ralph: preflight");
      if (!(await runPreflight(cfg.checks, cwd, logPath))) {
        stopReason = "preflight";
        stopDetail = PREFLIGHT_RED;
        throw new Error(PREFLIGHT_RED);
      }
    }
    for (let i = 0; i < max; i += 1) {
      const budget = budgetStop({
        startedAt, now: Date.now(), billedTokens: billedTokens(usage), maxMinutes: cfg.maxMinutes, maxTokens: cfg.maxTokens,
      });
      if (budget) {
        stopReason = budget;
        break;
      }
      const issue = await chooseIssue(cfg.label, cwd, finished);
      if (!issue) break;
      const ran = await runIteration({ cfg, cwd, runDir, issue, stats, usage });
      finished.add(issue.number);
      usage = ran.usage;
      consecutive = nextConsecutive(consecutive, ran.outcome);
      if (fuseTripped(consecutive, cfg.maxConsecutiveFailures)) {
        stopReason = "предохранитель";
        stopDetail = `${consecutive} ralph-failed подряд`;
        break;
      }
    }
    if (stopReason === "задачи кончились" && stats.closed.length + stats.blocked.length + stats.failed.length >= max) {
      if (await chooseIssue(cfg.label, cwd, finished)) stopReason = "лимит итераций";
    }
  } catch (error) {
    if (stopReason !== "preflight") {
      stopReason = "ошибка раннера";
      stopDetail = error instanceof Error ? error.message : String(error);
    }
    throw error;
  } finally {
    if (started) {
      const text = renderSummary({
        feature: cfg.feature,
        phase: cfg.phase,
        phaseTitle: readPhaseTitle(cwd, cfg.feature, cfg.phase),
        branch: cfg.branch,
        startedAt, endedAt: Date.now(), usage, closed: stats.closed, blocked: stats.blocked,
        failed: stats.failed, leftover: stats.leftover, blockingLeft: stats.blockingLeft, closedP1: stats.closedP1,
        checkReturns: stats.checkReturns, reviewReturns: stats.reviewReturns, stopReason, stopDetail,
      });
      const summaryPath = join(runDir, "summary.md");
      writeFileSync(summaryPath, text);
      try {
        if (await branchAheadOfMain(cfg.branch, cwd)) await ensurePhasePr(cfg.branch, text, cwd, cfg.milestone);
      } catch (error) {
        appendRunLog(`PR фазы не обновлен: ${error instanceof Error ? error.message : String(error)}`);
      }
      console.log(summaryPath);
      try {
        await notifyRunFinished({ phase: `${cfg.feature} / ${cfg.phase}`, stopReason, summaryPath });
      } catch (error) {
        appendRunLog(`уведомление не показано: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
