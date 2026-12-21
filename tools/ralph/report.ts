export type ReportStatus = "done" | "blocked" | "failed";

export type AgentReport = {
  status: ReportStatus;
  summary: string;
  commit_message: string;
};

const STATUSES: ReportStatus[] = ["done", "blocked", "failed"];

/** Вырезает объект с позиции `{`, учитывая строки и экранирование. */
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
  // Агент пишет промежуточный текст вроде `/api/links/{id}` до финального отчета.
  const marker = source.lastIndexOf("{\"status\"");
  if (marker >= 0) {
    const sliced = sliceObject(source, marker);
    if (sliced) return sliced;
  }
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("report JSON not found");
  return source.slice(start, end + 1);
}

function isStatus(value: unknown): value is ReportStatus {
  return typeof value === "string" && STATUSES.includes(value as ReportStatus);
}

/** Разбирает отчет агента. Невалидный текст дает ошибку - цикл считает это failed. */
export function parseReport(text: string): AgentReport {
  const raw = JSON.parse(extractJson(text)) as Record<string, unknown>;
  const keys = Object.keys(raw);
  if (keys.length !== 3 || keys.some((key) => !["status", "summary", "commit_message"].includes(key))) {
    throw new Error("report has unexpected fields");
  }
  if (!isStatus(raw.status)) throw new Error("report status is invalid");
  if (typeof raw.summary !== "string" || raw.summary.trim() === "") {
    throw new Error("report summary is empty");
  }
  if (typeof raw.commit_message !== "string" || raw.commit_message.trim() === "") {
    throw new Error("report commit_message is empty");
  }
  return {
    status: raw.status,
    summary: raw.summary,
    commit_message: raw.commit_message,
  };
}

/** Готовит failed-отчет, если агент вернул мусор или упал. */
export function failedReport(summary: string): AgentReport {
  return { status: "failed", summary, commit_message: "chore: останавливает ralph после failed" };
}
