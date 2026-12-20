import api, { route } from "@forge/api";
import type { Requirement } from "../shared/types";

/**
 * Read-only Jira access. Requirements are the issues in one project.
 * Calls run as the viewing user, so Jira permissions apply.
 * Paginates with nextPageToken up to a safety cap and a deadline, so
 * a slow Jira cannot eat the whole Forge function budget.
 */

interface JiraSearchResponse {
  issues?: Array<{
    key?: string;
    fields?: {
      summary?: string;
      status?: { name?: string; statusCategory?: { key?: string } };
      labels?: string[];
      updated?: string;
    };
  }>;
  nextPageToken?: string;
  isLast?: boolean;
}

const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,9}$/;
const PAGE_SIZE = 100;
const MAX_REQUIREMENTS = 500;

export interface FetchResult<T> {
  items: T[];
  truncated: boolean;
  warnings?: string[];
}

export function isValidProjectKey(projectKey: unknown): boolean {
  return typeof projectKey === "string" && PROJECT_KEY_PATTERN.test(projectKey.trim().toUpperCase());
}

export async function fetchRequirements(
  projectKey: string,
  deadline: number = Date.now() + 8_000,
): Promise<FetchResult<Requirement>> {
  if (!isValidProjectKey(projectKey)) {
    throw new Error("Invalid Jira project key. Enter a key such as CG.");
  }
  const key = projectKey.trim().toUpperCase();
  const requirements: Requirement[] = [];
  const seen = new Set<string>();
  let nextPageToken: string | undefined;
  let truncated = false;
  for (;;) {
    if (requirements.length > 0 && Date.now() > deadline) { truncated = true; break; }
    const response = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `project = ${key} ORDER BY key ASC`,
        maxResults: PAGE_SIZE,
        fields: ["summary", "status", "labels", "updated"],
        ...(nextPageToken ? { nextPageToken } : {}),
      }),
    });
    if (!response.ok) throw new Error(`Jira search failed with status ${response.status}. Check the project key and your access.`);
    const data = (await response.json()) as JiraSearchResponse;
    for (const issue of data.issues ?? []) {
      if (!issue.key || seen.has(issue.key.toUpperCase())) continue;
      seen.add(issue.key.toUpperCase());
      const fields = issue.fields ?? {};
      requirements.push({
        key: issue.key,
        summary: fields.summary ?? "",
        status: fields.status?.name ?? "Unknown",
        statusCategory: fields.status?.statusCategory?.key,
        labels: Array.isArray(fields.labels) ? fields.labels.filter((l) => typeof l === "string") : [],
        updatedAt: fields.updated ?? "",
      });
    }
    if (data.isLast || !data.nextPageToken || (data.issues ?? []).length === 0) break;
    if (requirements.length >= MAX_REQUIREMENTS) { truncated = true; break; }
    nextPageToken = data.nextPageToken;
  }
  if (requirements.length > MAX_REQUIREMENTS) truncated = true;
  return { items: requirements.slice(0, MAX_REQUIREMENTS), truncated };
}
