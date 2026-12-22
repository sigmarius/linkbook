import type { ReviewFinding, ReviewReport, ReviewVerdict } from "./review-parse.ts";

function findingKey(item: ReviewFinding): string {
  return `${item.file}:${item.line}:${item.title}`;
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function criterionLines(report: ReviewReport): string[] {
  if (report.criteria.length === 0) return ["- нет"];
  return report.criteria.flatMap((item) => [
    `- ${item.met ? "✅" : "❌"} ${item.criterion}`,
    `  ${oneLine(item.evidence)}`,
    "",
  ]);
}

function outcomeAlert(outcome: "approve" | "changes"): string[] {
  if (outcome === "approve") {
    return ["> [!TIP]", "> **approve** - принято, вливается в ветку фазы"];
  }
  return ["> [!WARNING]", "> **changes** - возвращено исполнителю"];
}

function findingBlocks(findings: ReviewFinding[]): string[] {
  if (findings.length === 0) return ["нет"];
  const lines: string[] = [];
  for (const priority of [0, 1, 2, 3] as const) {
    const group = findings.filter((item) => item.priority === priority);
    if (group.length === 0) continue;
    lines.push(`#### P${priority}`, "");
    for (const item of group) {
      lines.push(`- \`${item.file}:${item.line}\` - ${item.title}`, "", item.body, "");
    }
  }
  return lines;
}

function previousLines(report: ReviewReport, previous: ReviewVerdict | null): string[] {
  if (!previous) return [];
  const currentFindings = new Set(report.findings.map(findingKey));
  const currentUnmet = new Set(report.criteria.filter((item) => !item.met).map((item) => item.criterion));
  const prevFindings = [...previous.blocking, ...previous.nonBlocking];
  const fixed = [
    ...previous.unmet.filter((item) => !currentUnmet.has(item.criterion)).map((item) => `критерий ${item.criterion}`),
    ...prevFindings.filter((item) => !currentFindings.has(findingKey(item))).map((item) => `${item.file}:${item.line} ${item.title}`),
  ];
  const open = [
    ...previous.unmet.filter((item) => currentUnmet.has(item.criterion)).map((item) => `критерий ${item.criterion}`),
    ...prevFindings.filter((item) => currentFindings.has(findingKey(item))).map((item) => `${item.file}:${item.line} ${item.title}`),
  ];
  return [
    "### Прошлый раунд",
    "",
    `- исправлены: ${fixed.length > 0 ? fixed.join("; ") : "нет"}`,
    `- не исправлены: ${open.length > 0 ? open.join("; ") : "нет"}`,
    "",
  ];
}

/** Комментарий issue после раунда ревью. previous нужен, чтобы отметить прошлые замечания. */
export function renderReviewComment(
  report: ReviewReport,
  round: number,
  verdict: ReviewVerdict,
  previous: ReviewVerdict | null = null,
): string {
  const outcome = verdict.outcome === "approve" ? "approve" : "changes";
  return [
    `## Ревью, раунд ${round}`,
    "",
    ...outcomeAlert(outcome),
    "",
    report.summary,
    "",
    "### Критерии готовности",
    "",
    ...criterionLines(report),
    "### Находки",
    "",
    ...findingBlocks(report.findings),
    ...previousLines(report, previous),
  ].join("\n");
}
