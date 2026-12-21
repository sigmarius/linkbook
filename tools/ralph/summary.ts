export type TokenUsage = { input: number; cache: number; output: number };

export type StopReason =
  | "задачи кончились"
  | "лимит итераций"
  | "maxMinutes"
  | "maxTokens"
  | "предохранитель"
  | "preflight"
  | "ошибка раннера";

export type NotedIssue = { line: string; reason: string };

export type RunSummary = {
  phase: string;
  startedAt: number;
  endedAt: number;
  usage: TokenUsage;
  closed: string[];
  blocked: NotedIssue[];
  failed: NotedIssue[];
  checkReturns: number;
  reviewReturns: number;
  stopReason: StopReason;
  stopDetail?: string;
};

export function emptyUsage(): TokenUsage {
  return { input: 0, cache: 0, output: 0 };
}

export function addUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  return { input: left.input + right.input, cache: left.cache + right.cache, output: left.output + right.output };
}

/** В лимит maxTokens входят только вход и выход, кэш показывают отдельно. */
export function billedTokens(usage: TokenUsage): number {
  return usage.input + usage.output;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function fromUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  return {
    input: num(usage.input_tokens),
    cache: num(usage.cache_read_input_tokens) + num(usage.cache_creation_input_tokens) + num(usage.cached_input_tokens),
    output: num(usage.output_tokens),
  };
}

/** Usage одного вызова Grok: end.usage, иначе последний usage. Битые строки пропускает. */
export function parseGrokUsage(jsonl: string): TokenUsage {
  let lastUsage: TokenUsage | null = null;
  let endUsage: TokenUsage | null = null;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line) as { type?: string; usage?: unknown };
      if (event.type === "usage") lastUsage = fromUsage(event.usage) || lastUsage;
      if (event.type === "end") endUsage = fromUsage(event.usage) || endUsage;
    } catch {
      // обрезанный или не-JSON хвост стрима не должен обнулять уже прочитанный usage
    }
  }
  return endUsage || lastUsage || emptyUsage();
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function listOrNone(items: string[]): string[] {
  return items.length > 0 ? items : ["- нет"];
}

/** Markdown-отчет прогона для summary.md, тела PR и комментария к уже открытому PR. */
export function renderSummary(summary: RunSummary): string {
  const minutes = ((summary.endedAt - summary.startedAt) / 60_000).toFixed(1);
  const detail = summary.stopDetail ? ` (${oneLine(summary.stopDetail)})` : "";
  return [
    "# Ralph summary",
    "",
    `- фаза: ${summary.phase}`,
    `- время: ${minutes} мин`,
    `- токены: вход ${summary.usage.input}, кэш ${summary.usage.cache}, выход ${summary.usage.output}`,
    "",
    "## Закрытые",
    "",
    ...listOrNone(summary.closed.map((line) => `- ${line}`)),
    "",
    "## Blocked",
    "",
    ...listOrNone(summary.blocked.map((item) => `- ${item.line}: ${oneLine(item.reason)}`)),
    "",
    "## ralph-failed",
    "",
    ...listOrNone(summary.failed.map((item) => `- ${item.line}: ${oneLine(item.reason)}`)),
    "",
    `- возвраты от проверок: ${summary.checkReturns}`,
    `- возвраты от ревью: ${summary.reviewReturns}`,
    `- причина остановки: ${summary.stopReason}${detail}`,
    "",
  ].join("\n");
}
