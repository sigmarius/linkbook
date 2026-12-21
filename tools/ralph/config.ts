import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseReviewConfig, type ReviewCfg } from "./review-parse.ts";

const here = dirname(fileURLToPath(import.meta.url));

export type PhaseCfg = { label: string; branch: string; maxIterations: number; checks: string[] };
export type LoopCfg = PhaseCfg & {
  maxFixAttempts: number;
  maxConsecutiveFailures: number;
  maxMinutes?: number;
  maxTokens?: number;
  review: ReviewCfg;
};

/** Целое положительное число. 0, дробь и не-number дают ошибку с именем поля. */
export function parsePositiveInt(name: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} должен быть целым положительным числом`);
  }
  return value;
}

/** Нет поля - лимита нет. Иначе то же правило, что у обязательных счетчиков. */
export function parseOptionalPositiveInt(name: string, value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return parsePositiveInt(name, value);
}

export function parseMaxFixAttempts(value: unknown): number {
  return parsePositiveInt("maxFixAttempts", value);
}

/** Нет поля - две неудачи подряд останавливают прогон. */
export function parseMaxConsecutiveFailures(value: unknown): number {
  if (value === undefined || value === null) return 2;
  return parsePositiveInt("maxConsecutiveFailures", value);
}

export function loadConfig(phase: string): LoopCfg {
  const path = process.env.RALPH_CONFIG || join(here, "ralph.config.json");
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    maxFixAttempts?: unknown;
    maxConsecutiveFailures?: unknown;
    maxMinutes?: unknown;
    maxTokens?: unknown;
    review?: unknown;
    phases: Record<string, PhaseCfg>;
  };
  const cfg = raw.phases[phase];
  if (!cfg) throw new Error(`неизвестная фаза: ${phase}`);
  return {
    ...cfg,
    maxFixAttempts: parseMaxFixAttempts(raw.maxFixAttempts),
    maxConsecutiveFailures: parseMaxConsecutiveFailures(raw.maxConsecutiveFailures),
    maxMinutes: parseOptionalPositiveInt("maxMinutes", raw.maxMinutes),
    maxTokens: parseOptionalPositiveInt("maxTokens", raw.maxTokens),
    review: parseReviewConfig(raw.review),
  };
}

/** Лимит смотрим перед новой задачей: текущую не обрываем. */
export function budgetStop(opts: {
  startedAt: number;
  now: number;
  billedTokens: number;
  maxMinutes?: number;
  maxTokens?: number;
}): "maxMinutes" | "maxTokens" | null {
  if (opts.maxMinutes !== undefined && opts.now - opts.startedAt >= opts.maxMinutes * 60_000) return "maxMinutes";
  if (opts.maxTokens !== undefined && opts.billedTokens >= opts.maxTokens) return "maxTokens";
  return null;
}
