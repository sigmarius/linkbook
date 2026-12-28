import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
export type ClosedIssue = { line: string; result: string };
export type ReviewNote = { issue: number; file: string; title: string; priority: number };

export type RunSummary = {
  feature: string;
  phase: string;
  phaseTitle: string;
  branch: string;
  startedAt: number;
  endedAt: number;
  usage: TokenUsage;
  closed: ClosedIssue[];
  blocked: NotedIssue[];
  failed: NotedIssue[];
  leftover: ReviewNote[];
  blockingLeft: ReviewNote[];
  closedP1: number;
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

function reviewLine(item: ReviewNote): string {
  return `\`#${item.issue}\` \`${item.file}\` - ${item.title}`;
}

/** Заголовок фазы из плана фичи. Нет файла или заголовка - короткое "Фаза N". */
export function readPhaseTitle(cwd: string, feature: string, phase: string): string {
  const path = join(cwd, "docs", "plans", `${feature}.md`);
  if (!existsSync(path)) return `Фаза ${phase}`;
  const text = readFileSync(path, "utf8");
  const match = text.match(new RegExp(`^### Фаза ${phase}\\. (.+)$`, "m"));
  return match ? `Фаза ${phase}. ${match[1].trim()}` : `Фаза ${phase}`;
}

/** Первый абзац отчета агента без списка критериев. Длину не режет: строка идет в summary.md и тело PR фазы. */
export function firstResultLine(summary: string): string {
  const cut = summary.split(/\n\s*\n|Закрытые критерии(?: готовности)?\s*:/i)[0] || summary;
  return oneLine(cut);
}

/** Markdown-отчет прогона для summary.md, тела PR и комментария к уже открытому PR. */
export function renderSummary(summary: RunSummary): string {
  const minutes = ((summary.endedAt - summary.startedAt) / 60_000).toFixed(1);
  const detail = summary.stopDetail ? ` (${oneLine(summary.stopDetail)})` : "";
  const blocking = summary.blockingLeft.length > 0
    ? summary.blockingLeft.map(reviewLine).join("; ")
    : "нет";
  const leftover = summary.leftover.length > 0
    ? summary.leftover.map(reviewLine).join("; ")
    : "нет";
  return [
    `# ${summary.phaseTitle}`,
    "",
    `- фича: ${summary.feature}`,
    `- ветка: ${summary.branch}`,
    "",
    "## Что сделано",
    "",
    ...listOrNone(summary.closed.map((item) => `- ${item.result}`)),
    "",
    "## Закрытые задачи",
    "",
    ...listOrNone(summary.closed.map((item) => `- ${item.line} - ${item.result}`)),
    "",
    "## Ревью Ralph",
    "",
    `- P0/P1 к мержу: ${blocking}`,
    `- найдено и закрыто P1: ${summary.closedP1}`,
    `- P2/P3, можно поправить до мержа: ${leftover}`,
    "",
    "## Blocked",
    "",
    ...listOrNone(summary.blocked.map((item) => `- ${item.line}: ${oneLine(item.reason)}`)),
    "",
    "## ralph-failed",
    "",
    ...listOrNone(summary.failed.map((item) => `- ${item.line}: ${oneLine(item.reason)}`)),
    "",
    "## Прогон",
    "",
    `- время: ${minutes} мин`,
    `- токены: вход ${summary.usage.input}, кэш ${summary.usage.cache}, выход ${summary.usage.output}`,
    `- возвраты от проверок: ${summary.checkReturns}`,
    `- возвраты от ревью: ${summary.reviewReturns}`,
    `- причина остановки: ${summary.stopReason}${detail}`,
    "",
  ].join("\n");
}
