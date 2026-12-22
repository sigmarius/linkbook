import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendRunLog } from "./exec.ts";
import { renderReviewComment } from "./review-comment.ts";
import { reviewLogLine, runReviewRound, stageReviewDiff, verdict, type ReviewCfg, type ReviewVerdict } from "./review.ts";
import { formatPreviousNotes, formatReviewNotes, renderReviewPrompt } from "./review-prompt.ts";
import { addUsage, emptyUsage, type TokenUsage } from "./summary.ts";
import { commentIssueRaw, type Issue } from "./tasks.ts";

export type ReviewStep =
  | { kind: "approve"; usage: TokenUsage; verdict: ReviewVerdict }
  | { kind: "changes"; notes: string; verdict: ReviewVerdict; usage: TokenUsage }
  | { kind: "stop"; error: string; usage: TokenUsage };

async function publishReview(issue: Issue, body: string, cwd: string): Promise<void> {
  try {
    await commentIssueRaw(issue.number, body, cwd);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    appendRunLog(`не удалось опубликовать комментарий ревью #${issue.number}: ${message.replace(/\s+/g, " ")}`);
  }
}

export async function reviewChanges(opts: {
  review: ReviewCfg;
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
  const usage = reviewed.usage || emptyUsage();
  if (!reviewed.ok) return { kind: "stop", error: reviewed.error, usage };
  writeFileSync(join(opts.dir, `review-${opts.round}.json`), `${JSON.stringify(reviewed.report, null, 2)}\n`);
  const judged = verdict(reviewed.report, opts.review.blockingPriorities);
  appendRunLog(reviewLogLine(opts.round, reviewed.report, judged.outcome));
  await publishReview(opts.issue, renderReviewComment(reviewed.report, opts.round, judged, opts.previous), opts.cwd);
  if (judged.outcome === "changes") return { kind: "changes", notes: formatReviewNotes(judged), verdict: judged, usage };
  return { kind: "approve", usage, verdict: judged };
}

export function addReviewUsage(total: TokenUsage, step: ReviewStep): TokenUsage {
  return addUsage(total, step.usage);
}
