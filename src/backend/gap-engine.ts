import type {
  DocPage,
  Gap,
  GapEngineOptions,
  GapReport,
  GapSeverity,
  GapType,
  Requirement,
} from "../shared/types";

/**
 * Deterministic traceability gap engine.
 *
 * Pure functions only: no Forge, Jira or Confluence calls, so the rules
 * are unit-testable in isolation. The same inputs always produce the
 * same report.
 */

const SEVERITY_DEDUCTION: Record<GapSeverity, number> = {
  high: 10,
  medium: 5,
  low: 2,
};

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(earlier: string, later: Date): number {
  const start = Date.parse(earlier);
  if (Number.isNaN(start)) return 0;
  return Math.floor((later.getTime() - start) / DAY_MS);
}

function hasLabel(labels: string[], wanted: string): boolean {
  return labels.some((label) => label.toLowerCase() === wanted.toLowerCase());
}

function hasLabelPrefix(labels: string[], prefix: string): boolean {
  return labels.some((label) =>
    label.toLowerCase().startsWith(prefix.toLowerCase()),
  );
}

export function analyzeGaps(
  requirements: Requirement[],
  pages: DocPage[],
  options: GapEngineOptions = {},
  warnings: string[] = [],
): GapReport {
  const now = options.now ?? new Date();
  const staleDays = options.staleDays ?? 90;
  const verificationLabel = options.verificationLabel ?? "verified";
  const riskLabelPrefix = options.riskLabelPrefix ?? "risk-";

  const gaps: Gap[] = [];
  const knownKeys = new Set(requirements.map((r) => r.key.toUpperCase()));

  const pagesByRequirement = new Map<string, DocPage[]>();
  for (const page of pages) {
    for (const key of page.requirementKeys) {
      const normalised = key.toUpperCase();
      const list = pagesByRequirement.get(normalised) ?? [];
      list.push(page);
      pagesByRequirement.set(normalised, list);
    }
  }

  for (const requirement of requirements) {
    const linked = pagesByRequirement.get(requirement.key.toUpperCase()) ?? [];

    if (linked.length === 0) {
      gaps.push({
        id: `undocumented-requirement:${requirement.key}`,
        type: "undocumented-requirement",
        severity: "high",
        requirementKey: requirement.key,
        message: `${requirement.key} has no linked documentation.`,
        evidence: `No Confluence page mentions ${requirement.key}.`,
      });
    } else {
      const freshest = linked.reduce((a, b) =>
        Date.parse(a.updatedAt) >= Date.parse(b.updatedAt) ? a : b,
      );
      const pageAge = daysBetween(freshest.updatedAt, now);
      const requirementChangedAfterPage =
        Date.parse(requirement.updatedAt) > Date.parse(freshest.updatedAt);
      if (pageAge > staleDays && requirementChangedAfterPage) {
        gaps.push({
          id: `stale-documentation:${requirement.key}`,
          type: "stale-documentation",
          severity: "medium",
          requirementKey: requirement.key,
          pageId: freshest.id,
          message: `Documentation for ${requirement.key} may be stale.`,
          evidence:
            `Freshest linked page "${freshest.title}" was updated ` +
            `${pageAge} days ago, before the requirement last changed.`,
        });
      }
    }

    const isDone =
      requirement.statusCategory?.toLowerCase() === "done" ||
      ["done", "resolved", "closed"].includes(
        requirement.status.toLowerCase(),
      );
    if (isDone && !hasLabel(requirement.labels, verificationLabel)) {
      gaps.push({
        id: `missing-verification:${requirement.key}`,
        type: "missing-verification",
        severity: "high",
        requirementKey: requirement.key,
        message: `${requirement.key} is Done with no verification evidence.`,
        evidence: `Status is Done but the "${verificationLabel}" label is missing.`,
      });
    }

    if (!hasLabelPrefix(requirement.labels, riskLabelPrefix)) {
      gaps.push({
        id: `missing-risk-label:${requirement.key}`,
        type: "missing-risk-label",
        severity: "low",
        requirementKey: requirement.key,
        message: `${requirement.key} has no risk classification.`,
        evidence: `No label starting with "${riskLabelPrefix}" is present.`,
      });
    }
  }

  for (const page of pages) {
    const tracesToKnown = page.requirementKeys.some((key) =>
      knownKeys.has(key.toUpperCase()),
    );
    if (!tracesToKnown) {
      gaps.push({
        id: `orphan-page:${page.id}`,
        type: "orphan-page",
        severity: "low",
        pageId: page.id,
        message: `"${page.title}" traces to no known requirement.`,
        evidence:
          page.requirementKeys.length === 0
            ? "The page mentions no requirement keys."
            : `Mentioned keys (${page.requirementKeys.join(", ")}) are not in the requirement set.`,
      });
    }
  }

  const severityRank: Record<GapSeverity, number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  gaps.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      a.id.localeCompare(b.id),
  );

  const countsByType: Record<GapType, number> = {
    "undocumented-requirement": 0,
    "stale-documentation": 0,
    "missing-verification": 0,
    "missing-risk-label": 0,
    "orphan-page": 0,
  };
  let deduction = 0;
  for (const gap of gaps) {
    countsByType[gap.type] += 1;
    deduction += SEVERITY_DEDUCTION[gap.severity];
  }

  return {
    generatedAt: now.toISOString(),
    score: Math.max(0, 100 - deduction),
    requirementCount: requirements.length,
    pageCount: pages.length,
    gaps,
    countsByType,
    warnings:
      requirements.length === 0
        ? [...warnings, "No requirements found in this project."]
        : warnings,
  };
}
