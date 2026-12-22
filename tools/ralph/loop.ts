import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runChecks, syncPostmanIfNeeded, tailLog } from "./checks.ts";
import type { LoopCfg, PhaseCfg } from "./config.ts";
import { appendRunLog } from "./exec.ts";
import { assertClean, changedFiles, commitAll, ensurePhaseBranch, mergeIssueIntoPhase, pushPhase, startIssueBranch } from "./git.ts";
import { diffHash, sameProgress } from "./git-park.ts";
import { artifact, askAgent, renderPrompt, returnToAgent } from "./loop-agent.ts";
import { finishBlocked, finishFailed, type IssueOutcome, type RunStats } from "./loop-fail.ts";
import { addReviewUsage, reviewChanges } from "./loop-review.ts";
import type { AgentReport } from "./report.ts";
import type { ReviewFinding, ReviewVerdict } from "./review.ts";
import { addUsage, firstResultLine, type TokenUsage } from "./summary.ts";
import { closeIssue, ensureProgressFile, markCriteriaDone, type Issue } from "./tasks.ts";

async function verify(cfg: PhaseCfg, cwd: string, logPath: string, baseline: string): Promise<boolean> {
  // Каркас журнала уже грязнит дерево до агента, поэтому смотрим хеш, а не просто isDirty.
  if ((await diffHash(cwd)) === baseline) {
    writeFileSync(logPath, "нет изменений в рабочей копии\n");
    return false;
  }
  return (await runChecks(cfg.checks, cwd, logPath)).ok;
}

async function commitReady(cwd: string, report: AgentReport, logPath: string): Promise<boolean> {
  const commit = await commitAll(report.commit_message, cwd);
  if (commit.ok) return true;
  const prev = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
  writeFileSync(logPath, `${prev}${prev.endsWith("\n") || prev === "" ? "" : "\n"}${commit.output}`);
  appendRunLog(`commit red log=${logPath}`);
  return false;
}

async function ship(issue: Issue, report: AgentReport, cfg: PhaseCfg, cwd: string, branch: string, reviewOn: boolean) {
  await mergeIssueIntoPhase(branch, cfg.branch, cwd);
  await pushPhase(cfg.branch, cwd);
  await syncPostmanIfNeeded(await changedFiles(cwd), cwd);
  await markCriteriaDone(issue.number, cwd, report.summary);
  const extra = reviewOn ? "\n\nзамечания ревью - выше" : "";
  await closeIssue(issue.number, `${report.summary}${extra}`, cwd);
}

export async function runIteration(opts: {
  cfg: LoopCfg;
  cwd: string;
  runDir: string;
  issue: Issue;
  stats: RunStats;
  usage: TokenUsage;
}): Promise<{ outcome: IssueOutcome; usage: TokenUsage }> {
  const { cfg, cwd, issue, stats } = opts;
  let usage = opts.usage;
  await assertClean(cwd);
  await ensurePhaseBranch(cfg.branch, cwd);
  const branch = await startIssueBranch(issue.number, cfg.branch, cwd);
  ensureProgressFile(cwd, cfg);
  const baseline = await diffHash(cwd);
  const dir = join(opts.runDir, `issue-${issue.number}`);
  console.log(`ralph: задача #${issue.number} ${issue.title}`);
  appendRunLog(`issue #${issue.number} ${issue.title}`);
  let attempt = 1;
  let asked = await askAgent({ cwd, dir, issue, attempt, prompt: renderPrompt(issue, cfg.progressPath) });
  usage = addUsage(usage, asked.usage);
  if (asked.report.status === "blocked") {
    await finishBlocked(issue, asked.report.summary, cfg, cwd, stats);
    return { outcome: "blocked", usage };
  }
  if (asked.report.status === "failed") {
    await finishFailed({ issue, reason: asked.report.summary, detail: "", cfg, cwd, stats });
    return { outcome: "failed", usage };
  }
  let sessionId = asked.sessionId;
  let fixAttempts = 0;
  let reviewRound = 0;
  let previousReview: ReviewVerdict | null = null;
  let lastVerdict: ReviewVerdict | null = null;
  const closedP1Keys = new Set<string>();
  let lastFail = "проверка красная";
  let lastHash: string | null = null;
  let lastLog = artifact(dir, attempt, "check");
  for (;;) {
    const logPath = artifact(dir, attempt, "check");
    lastLog = logPath;
    console.log("ralph: проверки");
    const green = await verify(cfg, cwd, logPath, baseline);
    appendRunLog(`checks ${green ? "green" : "red"} log=${logPath}`);
    let reviewNotes: string | undefined;
    if (green && cfg.review.enabled) {
      reviewRound += 1;
      const step = await reviewChanges({ review: cfg.review, cwd, dir, issue, round: reviewRound, previous: previousReview });
      usage = addReviewUsage(usage, step);
      if (step.kind === "stop") {
        rememberBlocking(issue.number, lastVerdict, stats);
        await finishFailed({ issue, reason: "ревью не удалось", detail: step.error, logPath, cfg, cwd, stats });
        return { outcome: "failed", usage };
      }
      if (step.kind === "changes") {
        previousReview = step.verdict;
        lastVerdict = step.verdict;
        for (const item of step.verdict.blocking) {
          if (item.priority === 1) closedP1Keys.add(`${item.file}\0${item.line}\0${item.title}`);
        }
        reviewNotes = step.notes;
        lastFail = "ревью вернуло замечания";
      } else if (step.kind === "approve") {
        lastVerdict = step.verdict;
      }
    }
    if (green && !reviewNotes) {
      if (await commitReady(cwd, asked.report, logPath)) {
        await ship(issue, asked.report, cfg, cwd, branch, cfg.review.enabled);
        stats.closed.push({ line: `#${issue.number} ${issue.title}`, result: firstResultLine(asked.report.summary) });
        stats.closedP1 += closedP1Keys.size;
        if (lastVerdict) {
          for (const item of lastVerdict.nonBlocking) {
            stats.leftover.push(reviewNote(issue.number, item));
          }
        }
        return { outcome: "ok", usage };
      }
      lastFail = "проверка красная";
    } else if (!green) lastFail = "проверка красная";
    const hash = await diffHash(cwd);
    if (sameProgress(lastHash, hash)) {
      rememberBlocking(issue.number, lastVerdict, stats);
      await finishFailed({ issue, reason: "нет прогресса", detail: lastFail, logPath: lastLog, cfg, cwd, stats });
      return { outcome: "failed", usage };
    }
    lastHash = hash;
    if (fixAttempts >= cfg.maxFixAttempts) {
      rememberBlocking(issue.number, lastVerdict, stats);
      await finishFailed({
        issue, reason: `${lastFail} после ${cfg.maxFixAttempts} возвратов`, detail: asked.report.summary, logPath: lastLog, cfg, cwd, stats,
      });
      return { outcome: "failed", usage };
    }
    if (reviewNotes) stats.reviewReturns += 1;
    else stats.checkReturns += 1;
    fixAttempts += 1;
    attempt += 1;
    asked = await returnToAgent({
      cwd, dir, issue, attempt, sessionId, logPath, review: reviewNotes, logTail: tailLog(logPath, 80),
      progressPath: cfg.progressPath,
    });
    usage = addUsage(usage, asked.usage);
    attempt = asked.attempt;
    sessionId = asked.sessionId || sessionId;
    console.log(`ralph: отчет ${asked.report.status}`);
    appendRunLog(`report status=${asked.report.status}`);
    if (asked.report.status === "blocked") {
      await finishBlocked(issue, asked.report.summary, cfg, cwd, stats);
      return { outcome: "blocked", usage };
    }
    if (asked.report.status === "failed") {
      rememberBlocking(issue.number, lastVerdict, stats);
      await finishFailed({ issue, reason: asked.report.summary, detail: "", logPath: lastLog, cfg, cwd, stats });
      return { outcome: "failed", usage };
    }
  }
}

function reviewNote(issue: number, item: ReviewFinding) {
  return { issue, file: item.file, title: item.title, priority: item.priority };
}

function rememberBlocking(issue: number, verdict: ReviewVerdict | null, stats: RunStats): void {
  if (!verdict) return;
  for (const item of verdict.blocking) stats.blockingLeft.push(reviewNote(issue, item));
}
