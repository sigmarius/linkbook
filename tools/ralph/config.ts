import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseReviewConfig, type ReviewCfg } from "./review-parse.ts";

const here = dirname(fileURLToPath(import.meta.url));

export type PhaseCfg = {
  feature: string;
  phase: string;
  label: string;
  branch: string;
  milestone: string;
  progressPath: string;
  maxIterations: number;
  checks: string[];
};

const LABEL_MAX = 50;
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

/**
 * Номер фазы из `--phase` / `PHASE`.
 * Только целое положительное без ведущих нулей: иначе метка и имя ветки разъедутся
 * (`02` дало бы `<slug>-phase-02`, а issues помечены `<slug>-phase-2`).
 */
export function parsePhase(value: string): string {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error("фаза должна быть целым положительным числом");
  }
  return value;
}

/** Slug плана: kebab-case, как в `docs/plans/<slug>.md`. */
export function parseFeature(value: string): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error("фича должна быть slug плана в kebab-case");
  }
  return value;
}

/** Команды preflight и проверки задачи. Пустой список или не-строка - ошибка конфига. */
export function parseChecks(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string" || item.trim() === "")) {
    throw new Error("checks должен быть непустым массивом строк");
  }
  return value;
}

/** Метка, ветка, milestone и журнал собираются из slug фичи и номера фазы. */
export function phaseNames(feature: string, phase: string): {
  feature: string;
  phase: string;
  label: string;
  branch: string;
  milestone: string;
  progressPath: string;
} {
  const parsedFeature = parseFeature(feature);
  const parsedPhase = parsePhase(phase);
  const name = `${parsedFeature}-phase-${parsedPhase}`;
  if (name.length > LABEL_MAX) {
    throw new Error(`метка ${name} длиннее ${LABEL_MAX} символов`);
  }
  return {
    feature: parsedFeature,
    phase: parsedPhase,
    label: name,
    branch: name,
    milestone: parsedFeature,
    progressPath: `docs/ralph/progress/${name}.md`,
  };
}

/** CLI `--max-iterations`: та же проверка, что у числовых полей конфига. */
export function parseMaxIterationsFlag(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error("--max-iterations должен быть целым положительным числом");
  }
  return Number(value);
}

export function loadConfig(feature: string, phase: string): LoopCfg {
  const names = phaseNames(feature, phase);
  const path = process.env.RALPH_CONFIG || join(here, "ralph.config.json");
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    maxIterations?: unknown;
    maxFixAttempts?: unknown;
    maxConsecutiveFailures?: unknown;
    maxMinutes?: unknown;
    maxTokens?: unknown;
    checks?: unknown;
    review?: unknown;
  };
  return {
    ...names,
    maxIterations: parsePositiveInt("maxIterations", raw.maxIterations),
    checks: parseChecks(raw.checks),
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
