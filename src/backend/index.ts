import Resolver from "@forge/resolver";
import type { GapReport, GapReportRequest } from "../shared/types";
import { fetchDocPages } from "./confluence";
import { analyzeGaps } from "./gap-engine";
import { fetchRequirements } from "./jira";

/**
 * Forge resolver. The dashboard calls getGapReport with a Jira project
 * key and an optional Confluence space key. Everything is read-only.
 */

const resolver = new Resolver();

resolver.define(
  "getGapReport",
  async (req: { payload: GapReportRequest }): Promise<GapReport> => {
    const { projectKey, spaceKey, staleDays } = req.payload;
    const [requirements, pages] = await Promise.all([
      fetchRequirements(projectKey),
      fetchDocPages(spaceKey),
    ]);
    return analyzeGaps(requirements, pages, { staleDays });
  },
);

export const handler = resolver.getDefinitions();
