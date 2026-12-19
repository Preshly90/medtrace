/**
 * Shared types for MedTrace.
 *
 * MedTrace traces requirements held in Jira against documentation held in
 * Confluence and reports traceability gaps: requirements with no
 * documentation, documentation that has gone stale, requirements with no
 * verification evidence, and pages that trace to nothing.
 */

export interface Requirement {
  /** Jira issue key, for example "MED-123". */
  key: string;
  summary: string;
  /** Jira status name, for example "In Progress" or "Done". */
  status: string;
  /** Jira status category key: "new", "indeterminate" or "done". */
  statusCategory?: string;
  labels: string[];
  /** ISO timestamp of the last update. */
  updatedAt: string;
}

export interface DocPage {
  /** Confluence page id. */
  id: string;
  title: string;
  labels: string[];
  /** ISO timestamp of the last update. */
  updatedAt: string;
  /** Requirement keys mentioned in the page title or body. */
  requirementKeys: string[];
}

export type GapType =
  | "undocumented-requirement"
  | "stale-documentation"
  | "missing-verification"
  | "missing-risk-label"
  | "orphan-page";

export type GapSeverity = "high" | "medium" | "low";

export interface Gap {
  /** Stable id, for example "undocumented-requirement:MED-123". */
  id: string;
  type: GapType;
  severity: GapSeverity;
  requirementKey?: string;
  pageId?: string;
  message: string;
  evidence: string;
}

export interface GapReport {
  generatedAt: string;
  /** Traceability score from 0 to 100. Higher is better. */
  score: number;
  requirementCount: number;
  pageCount: number;
  gaps: Gap[];
  countsByType: Record<GapType, number>;
  /** Non-fatal problems, for example a truncated search. */
  warnings: string[];
}

export interface GapEngineOptions {
  /** Days after which documentation counts as stale. Defaults to 90. */
  staleDays?: number;
  /** Label marking a requirement as verified. Defaults to "verified". */
  verificationLabel?: string;
  /** Label prefix marking risk classification. Defaults to "risk-". */
  riskLabelPrefix?: string;
  /** Reference time, injectable for tests. Defaults to now. */
  now?: Date;
}

export interface GapReportRequest {
  /** Jira project key holding the requirements, for example "MED". */
  projectKey: string;
  /** Optional Confluence space key to limit the documentation search. */
  spaceKey?: string;
  staleDays?: number;
}

export interface AskAnswer {
  answer: string;
  evidence: string[];
  score: number;
  requirementCount: number;
  pageCount: number;
  gapCount: number;
}

export interface AskRequest extends GapReportRequest {
  question: string;
}
