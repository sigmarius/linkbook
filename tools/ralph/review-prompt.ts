import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReviewFinding, ReviewVerdict } from "./review-parse.ts";

const here = dirname(fileURLToPath(import.meta.url));
const REVIEW_MARK = "<!-- review -->";

export function renderReviewPrompt(opts: {
  number: number;
  title: string;
  body: string;
  diff: string;
  previous: string;
}): string {
  return readFileSync(join(here, "ralph-review.md"), "utf8")
    .replaceAll("{{number}}", String(opts.number))
    .replaceAll("{{title}}", opts.title)
    .replaceAll("{{body}}", opts.body)
    .replaceAll("{{diff}}", opts.diff)
    .replaceAll("{{previous}}", opts.previous);
}

function fixSection(kind: "check" | "review"): string {
  const raw = readFileSync(join(here, "ralph-fix.md"), "utf8");
  const at = raw.indexOf(REVIEW_MARK);
  if (at < 0) throw new Error("в ralph-fix.md нет раздела ревью");
  return kind === "check" ? raw.slice(0, at).trimEnd() + "\n" : raw.slice(at + REVIEW_MARK.length).trimStart();
}

export function renderCheckFix(number: number, log: string, progressPath = "docs/ralph/progress.md"): string {
  return fixSection("check")
    .replaceAll("{{number}}", String(number))
    .replaceAll("{{log}}", log)
    .replaceAll("{{progress}}", progressPath);
}

export function renderReviewFix(number: number, review: string, progressPath = "docs/ralph/progress.md"): string {
  return fixSection("review")
    .replaceAll("{{number}}", String(number))
    .replaceAll("{{review}}", review)
    .replaceAll("{{progress}}", progressPath);
}

function findingLine(item: ReviewFinding): string {
  return `P${item.priority} ${item.file}:${item.line} ${item.title} - ${item.body}`;
}

/** Текст прошлого раунда для нового ревьюера и для resume исполнителя. */
export function formatReviewNotes(verdict: ReviewVerdict): string {
  const lines = [
    ...verdict.unmet.map((item) => `критерий не выполнен: ${item.criterion} (${item.evidence})`),
    ...verdict.blocking.map(findingLine),
  ];
  return lines.join("\n") || "нет";
}

export function formatPreviousNotes(verdict: ReviewVerdict | null): string {
  if (!verdict) return "нет";
  const extra = verdict.nonBlocking.map(findingLine);
  return [formatReviewNotes(verdict), ...extra].filter((line) => line !== "нет").join("\n") || "нет";
}

export function formatNonBlockingComment(findings: ReviewFinding[]): string {
  if (findings.length === 0) return "";
  return `\n\nНеблокирующие замечания ревью:\n${findings.map((item) => `- ${findingLine(item)}`).join("\n")}`;
}
