import Resolver from "@forge/resolver";
import type { AskAnswer, AskRequest, GapReport, GapReportRequest } from "../shared/types";
import { answerQuestion } from "./ask";
import { fetchDocPages, isValidSpaceKey } from "./confluence";
import { analyzeGaps } from "./gap-engine";
import { fetchRequirements, isValidProjectKey } from "./jira";

/**
 * Forge resolver plus Rovo action. Read-only. Requirements are fetched
 * first so the Confluence search can target pages mentioning those
 * keys instead of scanning every page on the site (the old behaviour,
 * which timed out at 25s even on the 8-issue CG project). The whole
 * analysis shares one deadline anchored at its start. A Confluence
 * failure degrades to a warning instead of failing the whole report,
 * and Ask surfaces that warning. Ask MedTrace answers are
 * deterministic: assembled from report evidence only, no model
 * judgement.
 */

/** Whole-analysis budget. Forge kills the function at 25s. */
const TOTAL_BUDGET_MS = 18_000;
const JIRA_BUDGET_MS = 8_000;

function coerceStaleDays(value: unknown): number | undefined {
  const days = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof days === "number" && Number.isFinite(days) && days >= 0 && days <= 3650
    ? Math.floor(days)
    : undefined;
}

async function buildReport(payload: GapReportRequest): Promise<GapReport> {
  if (!isValidProjectKey(payload?.projectKey)) {
    throw new Error("Invalid Jira project key. Enter a key such as CG.");
  }
  const spaceKey = typeof payload.spaceKey === "string" && payload.spaceKey.trim() !== ""
    ? payload.spaceKey.trim()
    : undefined;
  if (spaceKey !== undefined && !isValidSpaceKey(spaceKey)) {
    throw new Error("Invalid Confluence space key. Check the space key or leave it blank.");
  }
  const staleDays = coerceStaleDays(payload.staleDays);
  const startedAt = Date.now();
  const warnings: string[] = [];
  const requirementsResult = await fetchRequirements(
    payload.projectKey,
    startedAt + JIRA_BUDGET_MS,
  );
  const pagesResult = await fetchDocPages(
    spaceKey,
    requirementsResult.items.map((r) => r.key),
    startedAt + TOTAL_BUDGET_MS,
  ).catch((err: unknown) => {
    warnings.push(`Confluence search unavailable: ${err instanceof Error ? err.message : "unknown error"} Documentation gaps may be overstated.`);
    return { items: [], truncated: false, warnings: [] as string[] };
  });
  warnings.push(...(pagesResult.warnings ?? []));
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
  return answerQuestion(String(payload.question ?? ""), await buildReport(payload));
});

export const handler = resolver.getDefinitions();

/** Rovo / MCP action: same deterministic evidence answer, as text.
 *  Errors return as a plain answer so the agent reports them instead
 *  of improvising around a raw tool failure. */
export async function askMedTraceAction(payload: AskRequest): Promise<{ answer: string }> {
  try {
    const result = answerQuestion(
      String(payload?.question ?? ""),
      await buildReport(payload ?? ({} as AskRequest)),
    );
    const evidence = result.evidence.length ? `\n\nEvidence:\n${result.evidence.map((e) => `- ${e}`).join("\n")}` : "";
    return { answer: `${result.answer}${evidence}\n\nScore ${result.score}/100, ${result.requirementCount} requirements, ${result.pageCount} documentation pages, ${result.gapCount} gaps.` };
  } catch (err) {
    return {
      answer: `MedTrace could not run the analysis: ${err instanceof Error ? err.message : "unknown error"} No gaps or score can be reported for this request.`,
    };
  }
}
