import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runAgent } from "./agent.ts";
import { runChecks, syncPostmanIfNeeded, tailLog, workingTreeDirty } from "./checks.ts";
import { appendRunLog, repoRoot, setRunLog } from "./exec.ts";
import { assertClean, branchAheadOfMain, changedFiles, commitAll, ensurePhaseBranch, issueBranchName, mergeIssueIntoPhase, pushPhase, startIssueBranch, switchPhase } from "./git.ts";
import { failedReport, parseReport, type AgentReport } from "./report.ts";
import { closeIssue, closedPhaseLines, commentIssue, ensurePhasePr, listPhaseIssues, loadStates, markBlocked, markCriteriaDone, pickNext, type Issue } from "./tasks.ts";

const here = dirname(fileURLToPath(import.meta.url));

type PhaseCfg = { label: string; branch: string; maxIterations: number; checks: string[] };

function loadConfig(phase: string): PhaseCfg {
  const raw = JSON.parse(readFileSync(join(here, "ralph.config.json"), "utf8")) as { phases: Record<string, PhaseCfg> };
  const cfg = raw.phases[phase];
  if (!cfg) throw new Error(`неизвестная фаза: ${phase}`);
  return cfg;
}

function renderPrompt(issue: Issue, retry = ""): string {
  return readFileSync(join(here, "ralph.md"), "utf8")
    .replaceAll("{{number}}", String(issue.number))
    .replaceAll("{{title}}", issue.title)
    .replaceAll("{{body}}", issue.body || "")
    .replaceAll("{{retry}}", retry);
}

function parseCli(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { phase: { type: "string" }, "dry-run": { type: "boolean", default: false }, "max-iterations": { type: "string" } } });
  if (!values.phase) throw new Error("нужен --phase");
  return { phase: values.phase, dryRun: Boolean(values["dry-run"]), max: values["max-iterations"] };
}

async function chooseIssue(cfg: PhaseCfg, cwd: string): Promise<Issue | null> {
  const issues = await listPhaseIssues(cfg.label, cwd);
  return pickNext(issues, await loadStates(issues, cwd));
}

function agentFailure(run: { code: number; text: string; stderr: string; stopReason: string | null; error: string | null }, parseError?: string): string {
  const parts = [
    run.code !== 0 ? `grok завершился с кодом ${run.code}` : "",
    run.stopReason && run.stopReason !== "end_turn" ? `stopReason=${run.stopReason}` : "",
    run.error || "",
    parseError || "",
    !run.text.trim() && run.stderr.trim() ? run.stderr.trim() : "",
  ].filter(Boolean);
  return parts.join("\n") || "grok не вернул отчет";
}

async function askAgent(cwd: string, dir: string, issue: Issue, retry: string): Promise<AgentReport> {
  mkdirSync(dir, { recursive: true });
  const promptPath = join(dir, "prompt.md");
  writeFileSync(promptPath, renderPrompt(issue, retry));
  console.log(`ralph: grok для #${issue.number}${retry ? " (повтор)" : ""}`);
  try {
    const run = await runAgent({ cwd, promptPath, eventsPath: join(dir, "events.jsonl"), reportPath: join(dir, "report.json") });
    if (run.code !== 0 || (run.stopReason && run.stopReason !== "end_turn")) {
      return failedReport(agentFailure(run));
    }
    try {
      return parseReport(run.text);
    } catch (error) {
      return failedReport(agentFailure(run, error instanceof Error ? error.message : String(error)));
    }
  } catch (error) {
    return failedReport(error instanceof Error ? error.message : String(error));
  }
}

async function verify(cfg: PhaseCfg, cwd: string, logPath: string): Promise<boolean> {
  if (!(await workingTreeDirty(cwd))) {
    writeFileSync(logPath, "нет изменений в рабочей копии\n");
    return false;
  }
  return (await runChecks(cfg.checks, cwd, logPath)).ok;
}

async function ship(issue: Issue, report: AgentReport, cfg: PhaseCfg, cwd: string, branch: string, logPath: string) {
  const commit = await commitAll(report.commit_message, cwd);
  if (!commit.ok) {
    writeFileSync(logPath, `${tailLog(logPath)}\n${commit.output}`);
    return false;
  }
  await mergeIssueIntoPhase(branch, cfg.branch, cwd);
  await pushPhase(cfg.branch, cwd);
  await syncPostmanIfNeeded(await changedFiles(cwd), cwd);
  await markCriteriaDone(issue.number, cwd, report.summary);
  await closeIssue(issue.number, report.summary, cwd);
  return true;
}

async function runIteration(cfg: PhaseCfg, cwd: string, runDir: string, issue: Issue, closed: string[]) {
  await assertClean(cwd);
  await ensurePhaseBranch(cfg.branch, cwd);
  const branch = await startIssueBranch(issue.number, cfg.branch, cwd);
  const dir = join(runDir, `issue-${issue.number}`);
  const logPath = join(dir, "check.log");
  console.log(`ralph: задача #${issue.number} ${issue.title}`);
  appendRunLog(`issue #${issue.number} ${issue.title}`);
  let report = await askAgent(cwd, dir, issue, "");
  console.log(`ralph: отчет ${report.status}`);
  appendRunLog(`report status=${report.status}`);
  if (report.status === "blocked") {
    await markBlocked(issue.number, report.summary, cwd);
    await switchPhase(cfg.branch, cwd, true);
    return "next";
  }
  if (report.status === "failed") {
    await commentIssue(issue.number, report.summary, cwd);
    return "stop";
  }
  console.log("ralph: проверки");
  let green = await verify(cfg, cwd, logPath);
  appendRunLog(`checks ${green ? "green" : "red"} log=${logPath}`);
  if (!green) {
    const retry = `\n\nПредыдущая проверка красная. Последние 80 строк check.log:\n${tailLog(logPath, 80)}\n`;
    report = await askAgent(cwd, dir, issue, retry);
    if (report.status !== "done") {
      await commentIssue(issue.number, report.summary, cwd);
      return "stop";
    }
    green = await verify(cfg, cwd, logPath);
  }
  if (report.status === "done" && green && (await ship(issue, report, cfg, cwd, branch, logPath))) {
    closed.push(`#${issue.number} ${issue.title}`);
    return "next";
  }
  const reason = report.status === "done" && green ? "ошибка коммита" : "проверка красная после повтора";
  await commentIssue(issue.number, `${reason}\n${report.summary}`, cwd);
  return "stop";
}

async function main() {
  const cli = parseCli(process.argv.slice(2));
  const cfg = loadConfig(cli.phase);
  const max = cli.max ? Number(cli.max) : cfg.maxIterations;
  const cwd = await repoRoot();
  if (!cli.dryRun) await assertClean(cwd);
  if (cli.dryRun) {
    const issue = await chooseIssue(cfg, cwd);
    if (!issue) {
      console.log("нет подходящих задач");
      return;
    }
    console.log(`задача #${issue.number}: ${issue.title}`);
    console.log(`ветка фазы: ${cfg.branch}`);
    console.log(`ветка задачи: ${issueBranchName(issue.number, cfg.branch)}`);
    console.log(`проверки: ${cfg.checks.join(", ")}`);
    console.log("команды: gh issue list/view, git switch/commit/merge/push, grok, gh issue close, gh pr create");
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = join(cwd, ".ralph", "runs", stamp);
  setRunLog(join(runDir, "run.log"));
  console.log(`ralph: run ${runDir}`);
  appendRunLog(`ralph start phase=${cli.phase} max=${max}`);
  const closed: string[] = [];
  for (let i = 0; i < max; i += 1) {
    const issue = await chooseIssue(cfg, cwd);
    if (!issue) break;
    const outcome = await runIteration(cfg, cwd, runDir, issue, closed);
    if (outcome === "stop") break;
  }
  if (await branchAheadOfMain(cfg.branch, cwd)) {
    const lines = closed.length > 0 ? closed : await closedPhaseLines(cfg.label, cwd);
    await ensurePhasePr(cfg.branch, lines, cwd);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
