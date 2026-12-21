import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { grokCommandLine, resumeAgent, runAgent } from "./agent.ts";
import { runChecks, syncPostmanIfNeeded, tailLog, workingTreeDirty } from "./checks.ts";
import { appendRunLog, repoRoot, run, setRunLog } from "./exec.ts";
import { assertClean, branchAheadOfMain, changedFiles, commitAll, ensurePhaseBranch, issueBranchName, mergeIssueIntoPhase, pushPhase, startIssueBranch, switchPhase } from "./git.ts";
import { failedReport, parseReport, type AgentReport } from "./report.ts";
import { parseReviewConfig, reviewCommandLine, reviewLogLine, runReviewRound, stageReviewDiff, verdict, type ReviewCfg, type ReviewVerdict } from "./review.ts";
import { formatNonBlockingComment, formatPreviousNotes, formatReviewNotes, renderCheckFix, renderReviewFix, renderReviewPrompt } from "./review-prompt.ts";
import { closeIssue, closedPhaseLines, commentIssue, ensurePhasePr, listPhaseIssues, loadStates, markBlocked, markCriteriaDone, pickNext, type Issue } from "./tasks.ts";

const here = dirname(fileURLToPath(import.meta.url));

type PhaseCfg = { label: string; branch: string; maxIterations: number; checks: string[] };
type LoopCfg = PhaseCfg & { maxFixAttempts: number; review: ReviewCfg };

type AgentAsk = {
  report: AgentReport;
  sessionId: string | null;
  resumeFailed: boolean;
};

/** maxFixAttempts - целое положительное число возвратов агенту после красной проверки. */
export function parseMaxFixAttempts(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error("maxFixAttempts должен быть целым положительным числом");
  }
  return value;
}

function loadConfig(phase: string): LoopCfg {
  const path = process.env.RALPH_CONFIG || join(here, "ralph.config.json");
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    maxFixAttempts?: unknown;
    review?: unknown;
    phases: Record<string, PhaseCfg>;
  };
  const cfg = raw.phases[phase];
  if (!cfg) throw new Error(`неизвестная фаза: ${phase}`);
  return { ...cfg, maxFixAttempts: parseMaxFixAttempts(raw.maxFixAttempts), review: parseReviewConfig(raw.review) };
}

function renderPrompt(issue: Issue): string {
  return readFileSync(join(here, "ralph.md"), "utf8")
    .replaceAll("{{number}}", String(issue.number))
    .replaceAll("{{title}}", issue.title)
    .replaceAll("{{body}}", issue.body || "");
}

function renderFixPrompt(issue: Issue, log: string, review?: string): string {
  return review ? renderReviewFix(issue.number, review) : renderCheckFix(issue.number, log);
}

function artifact(dir: string, attempt: number, kind: "prompt" | "events" | "report" | "agent" | "check"): string {
  const names = {
    prompt: `prompt-${attempt}.md`,
    events: `events-${attempt}.jsonl`,
    report: `report-${attempt}.json`,
    agent: `agent-${attempt}.log`,
    check: `check-${attempt}.log`,
  };
  return join(dir, names[kind]);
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

async function askAgent(opts: {
  cwd: string;
  dir: string;
  issue: Issue;
  attempt: number;
  prompt: string;
  sessionId?: string;
}): Promise<AgentAsk> {
  mkdirSync(opts.dir, { recursive: true });
  const promptPath = artifact(opts.dir, opts.attempt, "prompt");
  writeFileSync(promptPath, opts.prompt);
  const resume = Boolean(opts.sessionId);
  console.log(`ralph: grok для #${opts.issue.number}${resume ? " (resume)" : opts.attempt > 1 ? " (повтор)" : ""}`);
  try {
    const launch = {
      cwd: opts.cwd,
      promptPath,
      eventsPath: artifact(opts.dir, opts.attempt, "events"),
      reportPath: artifact(opts.dir, opts.attempt, "report"),
      logPath: artifact(opts.dir, opts.attempt, "agent"),
    };
    const run = resume ? await resumeAgent(opts.sessionId as string, launch) : await runAgent(launch);
    if (resume && run.code !== 0) {
      return { report: failedReport(agentFailure(run)), sessionId: run.sessionId, resumeFailed: true };
    }
    if (run.code !== 0 || (run.stopReason && run.stopReason !== "end_turn")) {
      return { report: failedReport(agentFailure(run)), sessionId: run.sessionId, resumeFailed: false };
    }
    try {
      return { report: parseReport(run.text), sessionId: run.sessionId, resumeFailed: false };
    } catch (error) {
      return {
        report: failedReport(agentFailure(run, error instanceof Error ? error.message : String(error))),
        sessionId: run.sessionId,
        resumeFailed: false,
      };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { report: failedReport(message), sessionId: null, resumeFailed: resume };
  }
}

async function verify(cfg: PhaseCfg, cwd: string, logPath: string): Promise<boolean> {
  if (!(await workingTreeDirty(cwd))) {
    writeFileSync(logPath, "нет изменений в рабочей копии\n");
    return false;
  }
  return (await runChecks(cfg.checks, cwd, logPath)).ok;
}

async function commitReady(opts: {
  cwd: string;
  report: AgentReport;
  logPath: string;
}): Promise<boolean> {
  const commit = await commitAll(opts.report.commit_message, opts.cwd);
  if (!commit.ok) {
    const prev = existsSync(opts.logPath) ? readFileSync(opts.logPath, "utf8") : "";
    writeFileSync(opts.logPath, `${prev}${prev.endsWith("\n") || prev === "" ? "" : "\n"}${commit.output}`);
    appendRunLog(`commit red log=${opts.logPath}`);
    return false;
  }
  return true;
}

async function ship(issue: Issue, report: AgentReport, cfg: PhaseCfg, cwd: string, branch: string, extra = "") {
  await mergeIssueIntoPhase(branch, cfg.branch, cwd);
  await pushPhase(cfg.branch, cwd);
  await syncPostmanIfNeeded(await changedFiles(cwd), cwd);
  await markCriteriaDone(issue.number, cwd, report.summary);
  await closeIssue(issue.number, `${report.summary}${extra}`, cwd);
}

type ReviewStep =
  | { kind: "approve"; extra: string }
  | { kind: "changes"; notes: string; verdict: ReviewVerdict }
  | { kind: "stop"; error: string };

async function reviewChanges(opts: {
  cfg: LoopCfg;
  cwd: string;
  dir: string;
  issue: Issue;
  round: number;
  previous: ReviewVerdict | null;
}): Promise<ReviewStep> {
  mkdirSync(opts.dir, { recursive: true });
  const diffPath = join(opts.dir, `review-${opts.round}.diff`);
  const savedDiff = await stageReviewDiff(opts.cwd, diffPath);
  const promptPath = join(opts.dir, `review-prompt-${opts.round}.md`);
  writeFileSync(promptPath, renderReviewPrompt({
    number: opts.issue.number,
    title: opts.issue.title,
    body: opts.issue.body || "",
    diff: diffPath,
    previous: formatPreviousNotes(opts.previous),
  }));
  console.log(`ralph: ревью #${opts.issue.number} раунд ${opts.round}`);
  const reviewed = await runReviewRound({
    cwd: opts.cwd,
    promptPath,
    eventsPath: join(opts.dir, `review-${opts.round}.jsonl`),
    reportPath: join(opts.dir, `review-${opts.round}.json`),
    diffPath,
    savedDiff,
  });
  if (!reviewed.ok) return { kind: "stop", error: reviewed.error };
  writeFileSync(join(opts.dir, `review-${opts.round}.json`), `${JSON.stringify(reviewed.report, null, 2)}\n`);
  const judged = verdict(reviewed.report, opts.cfg.review.blockingPriorities);
  appendRunLog(reviewLogLine(opts.round, reviewed.report, judged.outcome));
  if (judged.outcome === "changes") return { kind: "changes", notes: formatReviewNotes(judged), verdict: judged };
  return { kind: "approve", extra: formatNonBlockingComment(judged.nonBlocking) };
}

async function handleReport(report: AgentReport, issue: Issue, cfg: PhaseCfg, cwd: string): Promise<"next" | "stop" | "continue"> {
  console.log(`ralph: отчет ${report.status}`);
  appendRunLog(`report status=${report.status}`);
  if (report.status === "blocked") {
    await markBlocked(issue.number, report.summary, cwd);
    // После done и красной проверки дерево уже грязное; без очистки следующая задача не стартует.
    await run("git", ["reset", "--hard"], { cwd });
    await run("git", ["clean", "-fd"], { cwd });
    await switchPhase(cfg.branch, cwd, true);
    return "next";
  }
  if (report.status === "failed") {
    await commentIssue(issue.number, report.summary, cwd);
    return "stop";
  }
  return "continue";
}

async function returnToAgent(opts: {
  cwd: string;
  dir: string;
  issue: Issue;
  attempt: number;
  sessionId: string | null;
  logPath: string;
  review?: string;
}): Promise<AgentAsk & { attempt: number }> {
  const log = tailLog(opts.logPath, 80);
  const fixPrompt = renderFixPrompt(opts.issue, log, opts.review);
  if (!opts.sessionId) {
    appendRunLog(opts.review ? "sessionId не найден, холодный старт с замечаниями ревью" : "sessionId не найден, холодный старт с логом проверки");
    const started = await askAgent({
      cwd: opts.cwd,
      dir: opts.dir,
      issue: opts.issue,
      attempt: opts.attempt,
      prompt: `${renderPrompt(opts.issue)}\n\n${fixPrompt}`,
    });
    return { ...started, attempt: opts.attempt };
  }
  const resumed = await askAgent({
    cwd: opts.cwd,
    dir: opts.dir,
    issue: opts.issue,
    attempt: opts.attempt,
    prompt: fixPrompt,
    sessionId: opts.sessionId,
  });
  if (!resumed.resumeFailed) return { ...resumed, attempt: opts.attempt };
  const reason = resumed.report.summary.replace(/\s+/g, " ");
  appendRunLog(`resume не удался (${reason}), холодный старт${opts.review ? " с замечаниями ревью" : " с логом проверки"}`);
  const fallbackAttempt = opts.attempt + 1;
  const started = await askAgent({
    cwd: opts.cwd,
    dir: opts.dir,
    issue: opts.issue,
    attempt: fallbackAttempt,
    prompt: `${renderPrompt(opts.issue)}\n\n${fixPrompt}`,
  });
  return { ...started, attempt: fallbackAttempt };
}

async function runIteration(cfg: LoopCfg, cwd: string, runDir: string, issue: Issue, closed: string[]) {
  await assertClean(cwd);
  await ensurePhaseBranch(cfg.branch, cwd);
  const branch = await startIssueBranch(issue.number, cfg.branch, cwd);
  const dir = join(runDir, `issue-${issue.number}`);
  console.log(`ralph: задача #${issue.number} ${issue.title}`);
  appendRunLog(`issue #${issue.number} ${issue.title}`);
  let attempt = 1;
  let asked = await askAgent({ cwd, dir, issue, attempt, prompt: renderPrompt(issue) });
  let handled = await handleReport(asked.report, issue, cfg, cwd);
  if (handled !== "continue") return handled;
  let sessionId = asked.sessionId;
  let fixAttempts = 0;
  let reviewRound = 0;
  let previousReview: ReviewVerdict | null = null;
  let lastFail = "проверка красная";
  for (;;) {
    const logPath = artifact(dir, attempt, "check");
    console.log("ralph: проверки");
    const green = await verify(cfg, cwd, logPath);
    appendRunLog(`checks ${green ? "green" : "red"} log=${logPath}`);
    let reviewNotes: string | undefined;
    let extra = "";
    if (green && cfg.review.enabled) {
      reviewRound += 1;
      const step = await reviewChanges({ cfg, cwd, dir, issue, round: reviewRound, previous: previousReview });
      if (step.kind === "stop") {
        await commentIssue(issue.number, `ревью не удалось\n${step.error}`, cwd);
        return "stop";
      }
      if (step.kind === "changes") {
        previousReview = step.verdict;
        reviewNotes = step.notes;
        lastFail = "ревью вернуло замечания";
      } else extra = step.extra;
    }
    if (green && !reviewNotes) {
      if (await commitReady({ cwd, report: asked.report, logPath })) {
        await ship(issue, asked.report, cfg, cwd, branch, extra);
        closed.push(`#${issue.number} ${issue.title}`);
        return "next";
      }
      lastFail = "проверка красная";
    } else if (!green) lastFail = "проверка красная";
    if (fixAttempts >= cfg.maxFixAttempts) {
      await commentIssue(issue.number, `${lastFail} после ${cfg.maxFixAttempts} возвратов\n${asked.report.summary}`, cwd);
      return "stop";
    }
    fixAttempts += 1;
    attempt += 1;
    asked = await returnToAgent({ cwd, dir, issue, attempt, sessionId, logPath, review: reviewNotes });
    attempt = asked.attempt;
    sessionId = asked.sessionId || sessionId;
    handled = await handleReport(asked.report, issue, cfg, cwd);
    if (handled !== "continue") return handled;
  }
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const self = resolve(fileURLToPath(import.meta.url));
  const invoked = resolve(entry);
  return process.platform === "win32" ? self.toLowerCase() === invoked.toLowerCase() : self === invoked;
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
    console.log(`maxFixAttempts: ${cfg.maxFixAttempts}`);
    console.log(`review: ${cfg.review.enabled ? "on" : "off"}`);
    console.log(`grok: ${grokCommandLine({ promptPath: "prompt-1.md", cwd, cache: null })}`);
    console.log(`grok resume: ${grokCommandLine({ promptPath: "prompt-2.md", cwd, cache: null, sessionId: "<sessionId>" })}`);
    if (cfg.review.enabled) {
      console.log(`grok review: ${reviewCommandLine({ promptPath: "review-prompt-1.md", cwd })}`);
    }
    console.log("команды: gh issue list/view, git switch/commit/merge/push, grok, gh issue close, gh pr create");
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = join(cwd, ".ralph", "runs", stamp);
  setRunLog(join(runDir, "run.log"));
  console.log(`ralph: run ${runDir}`);
  appendRunLog(`ralph start phase=${cli.phase} max=${max} maxFixAttempts=${cfg.maxFixAttempts} review=${cfg.review.enabled ? "on" : "off"}`);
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

if (isDirectRun()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
