import Resolver from "@forge/resolver";
import type { AskAnswer, AskRequest, GapReport, GapReportRequest } from "../shared/types";
import { answerQuestion } from "./ask";
import { fetchDocPages } from "./confluence";
import { analyzeGaps } from "./gap-engine";
import { fetchRequirements } from "./jira";

/**
 * Forge resolver plus Rovo action. Read-only. Requirements are fetched
 * first so the Confluence search can target pages mentioning those
 * keys instead of scanning every page on the site (the old behaviour,
 * which timed out at 25s even on the 8-issue CG project). A Confluence
 * failure degrades to a warning instead of failing the whole report.
 * Ask MedTrace answers are deterministic: assembled from report
 * evidence only, no model judgement.
 */

async function buildReport(payload: GapReportRequest): Promise<GapReport> {
  const staleDays =
    payload.staleDays !== undefined && Number.isFinite(payload.staleDays) &&
    payload.staleDays >= 0 && payload.staleDays <= 3650
      ? Math.floor(payload.staleDays) : undefined;
  const warnings: string[] = [];
  const requirementsResult = await fetchRequirements(payload.projectKey);
  const pagesResult = await fetchDocPages(
    payload.spaceKey,
    requirementsResult.items.map((r) => r.key),
  ).catch((err: unknown) => {
    warnings.push(`Confluence search unavailable: ${err instanceof Error ? err.message : "unknown error"} Documentation gaps may be overstated.`);
    return { items: [], truncated: false };
  });
  if (requirementsResult.truncated) warnings.push(`Requirement list truncated at ${requirementsResult.items.length}.`);
  if (pagesResult.truncated) warnings.push(`Documentation search stopped early at ${pagesResult.items.length} pages to stay within the time limit. Add a space key to narrow the search.`);
  warnings.push("Documentation search covers pages mentioning a requirement key from this project. Pages mentioning no key are not scanned, so orphan counts cover key-mentioning pages only.");
  return analyzeGaps(requirementsResult.items, pagesResult.items, { staleDays }, warnings);
}

const resolver = new Resolver();

resolver.define("getGapReport", async (req: { payload: GapReportRequest }): Promise<GapReport> =>
  buildReport(req.payload ?? ({} as GapReportRequest)));

resolver.define("askMedTrace", async (req: { payload: AskRequest }): Promise<AskAnswer> => {
  const payload = req.payload ?? ({} as AskRequest);
  return answerQuestion(payload.question ?? "", await buildReport(payload));
});

export const handler = resolver.getDefinitions();

/** Rovo / MCP action: same deterministic evidence answer, as text. */
export async function askMedTraceAction(payload: AskRequest): Promise<{ answer: string }> {
  const result = answerQuestion(payload?.question ?? "", await buildReport(payload ?? ({} as AskRequest)));
  const evidence = result.evidence.length ? `\n\nEvidence:\n${result.evidence.map((e) => `- ${e}`).join("\n")}` : "";
  return { answer: `${result.answer}${evidence}\n\nScore ${result.score}/100, ${result.requirementCount} requirements, ${result.pageCount} documentation pages, ${result.gapCount} gaps.` };
}
