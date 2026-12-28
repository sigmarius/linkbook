import { tailLog } from "./checks.ts";
import type { PhaseCfg } from "./config.ts";
import { parkBlockedChanges, parkFailedChanges } from "./git-park.ts";
import { markBlocked, markFailed, type Issue } from "./tasks.ts";

export type IssueOutcome = "ok" | "blocked" | "failed";

export type RunStats = {
  closed: { line: string; result: string }[];
  blocked: { line: string; reason: string }[];
  failed: { line: string; reason: string }[];
  leftover: { issue: number; file: string; title: string; priority: number }[];
  blockingLeft: { issue: number; file: string; title: string; priority: number }[];
  closedP1: number;
  checkReturns: number;
  reviewReturns: number;
};

function issueLine(issue: Issue): string {
  return `#${issue.number} ${issue.title}`;
}

/** Причина blocked/ralph-failed для summary.md и тела PR фазы. Длину не режет. */
export function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function stashHint(sha: string | null): string {
  return sha ? `git stash apply ${sha}` : "stash не создан: рабочая копия была чистой";
}

/** blocked не считается неудачей прогона: агент явно попросил человека. */
export async function finishBlocked(issue: Issue, summary: string, cfg: PhaseCfg, cwd: string, stats: RunStats): Promise<void> {
  const sha = await parkBlockedChanges(issue.number, cfg.branch, cwd);
  await markBlocked(issue.number, `${summary}\n${stashHint(sha)}`, cwd);
  stats.blocked.push({ line: issueLine(issue), reason: oneLine(summary) });
}

export async function finishFailed(opts: {
  issue: Issue;
  reason: string;
  detail: string;
  logPath?: string;
  cfg: PhaseCfg;
  cwd: string;
  stats: RunStats;
}): Promise<void> {
  const sha = await parkFailedChanges(opts.issue.number, opts.cfg.branch, opts.cwd);
  const tail = opts.logPath ? tailLog(opts.logPath, 40) : "";
  const body = [opts.reason, opts.detail, tail, stashHint(sha)].filter(Boolean).join("\n");
  await markFailed(opts.issue.number, body, opts.cwd);
  opts.stats.failed.push({ line: issueLine(opts.issue), reason: oneLine(opts.reason) });
}

/** Успех обнуляет счетчик. blocked его не меняет. */
export function nextConsecutive(prev: number, outcome: IssueOutcome): number {
  if (outcome === "failed") return prev + 1;
  if (outcome === "ok") return 0;
  return prev;
}

export function fuseTripped(count: number, max: number): boolean {
  return count >= max;
}
