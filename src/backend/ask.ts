import type { AskAnswer, Gap, GapReport, GapType } from "../shared/types";

/**
 * Deterministic "Ask MedTrace" evidence answers.
 *
 * No model is involved: the question is matched against fixed intents
 * and the answer is assembled only from the gap report the rules
 * engine produced. Every claim carries the gap evidence behind it.
 * If the report has no data for the question, the answer says so.
 * Serious report warnings (Confluence unavailable, truncated search,
 * no requirements) are surfaced so a degraded report never reads as
 * a confident all-clear or a confident critical list. The standing
 * orphan-coverage scope note is not repeated here; it is shown in
 * the dashboard warnings.
 */

const TYPE_INTENTS: Array<{ type: GapType; words: string[]; label: string }> = [
  { type: "undocumented-requirement", words: ["undocumented", "no documentation", "missing documentation", "not documented"], label: "undocumented requirements" },
  { type: "stale-documentation", words: ["stale", "outdated", "old documentation"], label: "stale documentation" },
  { type: "missing-verification", words: ["missing verification", "unverified", "verification", "no verification"], label: "missing verification" },
  { type: "missing-risk-label", words: ["risk"], label: "missing risk labels" },
  { type: "orphan-page", words: ["orphan"], label: "orphan pages" },
];

/** Cap list answers so a large report cannot flood Rovo/MCP/UI. */
const MAX_LISTED = 20;

function hasWord(question: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(question);
}

function cite(gaps: Gap[]): string[] {
  return gaps.slice(0, MAX_LISTED).map((g) => `${g.message} Evidence: ${g.evidence}`);
}

function summarise(gaps: Gap[]): string {
  const listed = gaps.slice(0, MAX_LISTED).map((g) => g.message).join(" ");
  const more = gaps.length > MAX_LISTED ? ` Plus ${gaps.length - MAX_LISTED} more in the full report.` : "";
  return `${listed}${more}`;
}

function seriousWarnings(report: GapReport): string[] {
  return report.warnings.filter((w) => !w.startsWith("Documentation search covers pages mentioning"));
}

export function answerQuestion(question: string, report: GapReport): AskAnswer {
  const q = String(question ?? "").trim().toLowerCase();
  const base = { score: report.score, requirementCount: report.requirementCount, pageCount: report.pageCount, gapCount: report.gaps.length };
  const warnings = seriousWarnings(report);
  const warn = (answer: string): string =>
    warnings.length ? `Warning: ${warnings.join(" ")} ${answer}` : answer;
  if (q === "") return { ...base, answer: "Ask about critical gaps, undocumented requirements, stale documentation, verification, risk labels, orphan pages, the score, or a requirement key such as CG-1.", evidence: [] };

  const keys = [...new Set(q.toUpperCase().match(/\b[A-Z][A-Z0-9_]{1,9}-\d+\b/g) ?? [])];
  const wantsCritical = hasWord(q, "critical") || q.includes("high severity") || hasWord(q, "worst");
  if (keys.length > 0) {
    let gaps = report.gaps.filter((g) => g.requirementKey && keys.includes(g.requirementKey.toUpperCase()));
    if (wantsCritical) gaps = gaps.filter((g) => g.severity === "high");
    const label = keys.join(", ");
    if (gaps.length === 0) {
      return { ...base, answer: warn(`${label} has no ${wantsCritical ? "critical " : ""}gaps in this report. Either it passed every rule or it is not in the analysed project.`), evidence: [] };
    }
    return { ...base, answer: warn(`${label} has ${gaps.length} gap${gaps.length === 1 ? "" : "s"}: ${summarise(gaps)}`), evidence: cite(gaps) };
  }

  if (wantsCritical) {
    const gaps = report.gaps.filter((g) => g.severity === "high");
    if (gaps.length === 0) return { ...base, answer: warn("No critical gaps. Every high-severity rule passed in this report."), evidence: [] };
    return { ...base, answer: warn(`${gaps.length} critical gap${gaps.length === 1 ? "" : "s"}: ${summarise(gaps)}`), evidence: cite(gaps) };
  }

  // Polarity guard: "which are verified?" must not return the
  // missing-verification list as if it were the verified list.
  if (hasWord(q, "verified") && !hasWord(q, "unverified") && !q.includes("missing")) {
    const missing = report.countsByType["missing-verification"];
    return {
      ...base,
      answer: warn(missing === 0
        ? "No Done requirement is missing verification evidence in this report."
        : `This report lists requirements missing verification evidence, not the verified ones. ${missing} Done requirement${missing === 1 ? " is" : "s are"} missing the verified label. Ask about missing verification for the list.`),
      evidence: [],
    };
  }

  for (const intent of TYPE_INTENTS) {
    if (intent.words.some((w) => hasWord(q, w))) {
      const gaps = report.gaps.filter((g) => g.type === intent.type);
      if (gaps.length === 0) return { ...base, answer: warn(`No ${intent.label} in this report.`), evidence: [] };
      return { ...base, answer: warn(`${gaps.length} ${intent.label}: ${summarise(gaps)}`), evidence: cite(gaps) };
    }
  }

  if (hasWord(q, "score") || hasWord(q, "health") || hasWord(q, "how") || hasWord(q, "summary") || hasWord(q, "overview") || hasWord(q, "gaps")) {
    const counts = Object.entries(report.countsByType).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${t}`).join(", ") || "no gaps";
    return { ...base, answer: warn(`Traceability score ${report.score} out of 100 across ${report.requirementCount} requirements and ${report.pageCount} documentation pages. Gaps: ${counts}.`), evidence: cite(report.gaps.slice(0, 5)) };
  }

  return { ...base, answer: "I can only answer from the report evidence. Try: critical gaps, undocumented requirements, stale documentation, verification, risk labels, orphan pages, the score, or a requirement key.", evidence: [] };
}
