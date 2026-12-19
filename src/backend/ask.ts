import type { AskAnswer, Gap, GapReport, GapType } from "../shared/types";

/**
 * Deterministic "Ask MedTrace" evidence answers.
 *
 * No model is involved: the question is matched against fixed intents
 * and the answer is assembled only from the gap report the rules
 * engine produced. Every claim carries the gap evidence behind it.
 * If the report has no data for the question, the answer says so.
 */

const TYPE_INTENTS: Array<{ type: GapType; words: string[]; label: string }> = [
  { type: "undocumented-requirement", words: ["undocumented", "no documentation", "missing documentation", "not documented"], label: "undocumented requirements" },
  { type: "stale-documentation", words: ["stale", "outdated", "old documentation"], label: "stale documentation" },
  { type: "missing-verification", words: ["verification", "unverified", "verified"], label: "missing verification" },
  { type: "missing-risk-label", words: ["risk"], label: "missing risk labels" },
  { type: "orphan-page", words: ["orphan"], label: "orphan pages" },
];

function cite(gaps: Gap[]): string[] {
  return gaps.map((g) => `${g.message} Evidence: ${g.evidence}`);
}

export function answerQuestion(question: string, report: GapReport): AskAnswer {
  const q = (question ?? "").trim().toLowerCase();
  const base = { score: report.score, requirementCount: report.requirementCount, pageCount: report.pageCount, gapCount: report.gaps.length };
  if (q === "") return { ...base, answer: "Ask about critical gaps, undocumented requirements, stale documentation, verification, risk labels, orphan pages, the score, or a requirement key such as CG-1.", evidence: [] };

  const keyMatch = q.toUpperCase().match(/\b[A-Z][A-Z0-9_]{1,9}-\d+\b/);
  if (keyMatch) {
    const key = keyMatch[0];
    const gaps = report.gaps.filter((g) => g.requirementKey?.toUpperCase() === key);
    if (gaps.length === 0) return { ...base, answer: `${key} has no gaps in this report. Either it passed every rule or it is not in the analysed project.`, evidence: [] };
    return { ...base, answer: `${key} has ${gaps.length} gap${gaps.length === 1 ? "" : "s"}: ${gaps.map((g) => g.message).join(" ")}`, evidence: cite(gaps) };
  }

  if (q.includes("critical") || q.includes("high severity") || q.includes("worst")) {
    const gaps = report.gaps.filter((g) => g.severity === "high");
    if (gaps.length === 0) return { ...base, answer: "No critical gaps. Every high-severity rule passed in this report.", evidence: [] };
    return { ...base, answer: `${gaps.length} critical gap${gaps.length === 1 ? "" : "s"}: ${gaps.map((g) => g.message).join(" ")}`, evidence: cite(gaps) };
  }

  for (const intent of TYPE_INTENTS) {
    if (intent.words.some((w) => q.includes(w))) {
      const gaps = report.gaps.filter((g) => g.type === intent.type);
      if (gaps.length === 0) return { ...base, answer: `No ${intent.label} in this report.`, evidence: [] };
      return { ...base, answer: `${gaps.length} ${intent.label}: ${gaps.map((g) => g.message).join(" ")}`, evidence: cite(gaps) };
    }
  }

  if (q.includes("score") || q.includes("health") || q.includes("how") || q.includes("summary") || q.includes("overview")) {
    const counts = Object.entries(report.countsByType).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${t}`).join(", ") || "no gaps";
    return { ...base, answer: `Traceability score ${report.score} out of 100 across ${report.requirementCount} requirements and ${report.pageCount} documentation pages. Gaps: ${counts}.`, evidence: cite(report.gaps.slice(0, 5)) };
  }

  return { ...base, answer: "I can only answer from the report evidence. Try: critical gaps, undocumented requirements, stale documentation, verification, risk labels, orphan pages, the score, or a requirement key.", evidence: [] };
}
