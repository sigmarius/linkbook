export type ReviewFinding = { priority: 0 | 1 | 2 | 3; title: string; body: string; file: string; line: number };
export type ReviewCriterion = { criterion: string; met: boolean; evidence: string };
export type ReviewReport = { summary: string; criteria: ReviewCriterion[]; findings: ReviewFinding[] };
export type ReviewCfg = { enabled: boolean; blockingPriorities: number[] };
export type ReviewVerdict = {
  outcome: "approve" | "changes";
  blocking: ReviewFinding[];
  nonBlocking: ReviewFinding[];
  unmet: ReviewCriterion[];
};

const REPORT_KEYS = ["summary", "criteria", "findings"];
const CRITERION_KEYS = ["criterion", "met", "evidence"];
const FINDING_KEYS = ["priority", "title", "body", "file", "line"];

function sliceObject(source: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return null;
}

function extractJson(text: string): string {
  const trimmed = text.trim();
  const fences = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)];
  const source = fences.length > 0 ? fences[fences.length - 1][1].trim() : trimmed;
  const marker = source.lastIndexOf("{\"summary\"");
  if (marker >= 0) {
    const sliced = sliceObject(source, marker);
    if (sliced) return sliced;
  }
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("review JSON not found");
  return source.slice(start, end + 1);
}

function onlyKeys(raw: Record<string, unknown>, keys: string[], label: string): void {
  const got = Object.keys(raw);
  if (got.length !== keys.length || got.some((key) => !keys.includes(key))) {
    throw new Error(`${label} has unexpected fields`);
  }
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} is invalid`);
  return value as Record<string, unknown>;
}

function parseCriterion(value: unknown): ReviewCriterion {
  const raw = asRecord(value, "criterion");
  onlyKeys(raw, CRITERION_KEYS, "criterion");
  if (typeof raw.criterion !== "string" || typeof raw.met !== "boolean" || typeof raw.evidence !== "string") {
    throw new Error("criterion fields are invalid");
  }
  return { criterion: raw.criterion, met: raw.met, evidence: raw.evidence };
}

function parseFinding(value: unknown): ReviewFinding {
  const raw = asRecord(value, "finding");
  onlyKeys(raw, FINDING_KEYS, "finding");
  if (typeof raw.priority !== "number" || !Number.isInteger(raw.priority) || raw.priority < 0 || raw.priority > 3) {
    throw new Error("finding priority is invalid");
  }
  if (typeof raw.title !== "string" || typeof raw.body !== "string" || typeof raw.file !== "string") {
    throw new Error("finding fields are invalid");
  }
  if (typeof raw.line !== "number" || !Number.isInteger(raw.line)) throw new Error("finding line is invalid");
  return { priority: raw.priority as 0 | 1 | 2 | 3, title: raw.title, body: raw.body, file: raw.file, line: raw.line };
}

/** Разбирает отчет ревьюера. Лишнее поле, битый JSON и priority вне 0-3 дают ошибку. */
export function parseReviewReport(text: string): ReviewReport {
  const raw = JSON.parse(extractJson(text)) as Record<string, unknown>;
  onlyKeys(raw, REPORT_KEYS, "review");
  if (typeof raw.summary !== "string") throw new Error("review summary is invalid");
  if (!Array.isArray(raw.criteria) || !Array.isArray(raw.findings)) throw new Error("review lists are invalid");
  return { summary: raw.summary, criteria: raw.criteria.map(parseCriterion), findings: raw.findings.map(parseFinding) };
}

/** Вердикт считает скрипт: блокирует приоритет из конфига или критерий met: false. */
export function verdict(report: ReviewReport, blockingPriorities: number[]): ReviewVerdict {
  const blocking = report.findings.filter((item) => blockingPriorities.includes(item.priority));
  const nonBlocking = report.findings.filter((item) => !blockingPriorities.includes(item.priority));
  const unmet = report.criteria.filter((item) => !item.met);
  return { outcome: blocking.length > 0 || unmet.length > 0 ? "changes" : "approve", blocking, nonBlocking, unmet };
}

/** Нет блока review - ревью выключено. Приоритеты только целые 0-3. */
export function parseReviewConfig(value: unknown): ReviewCfg {
  if (value === undefined || value === null) return { enabled: false, blockingPriorities: [0, 1] };
  const raw = asRecord(value, "review");
  if (typeof raw.enabled !== "boolean") throw new Error("review.enabled должен быть boolean");
  const priorities = raw.blockingPriorities;
  if (!Array.isArray(priorities) || priorities.some((item) => typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 3)) {
    throw new Error("review.blockingPriorities должен быть массивом целых 0-3");
  }
  return { enabled: raw.enabled, blockingPriorities: priorities };
}

export function reviewLogLine(round: number, report: ReviewReport, outcome: "approve" | "changes"): string {
  const counts = [0, 1, 2, 3].map((priority) => `P${priority}=${report.findings.filter((item) => item.priority === priority).length}`);
  const unmet = report.criteria.filter((item) => !item.met).map((item) => item.criterion);
  return `review ${round} ${counts.join(" ")} unmet=${unmet.length ? unmet.join("; ") : "-"} ${outcome}`;
}
