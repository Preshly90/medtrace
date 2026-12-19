import api, { route } from "@forge/api";
import type { Requirement } from "../shared/types";

/**
 * Read-only Jira access. Requirements are the issues in one project.
 * Calls run as the viewing user, so Jira permissions apply.
 * Paginates with nextPageToken up to a safety cap.
 */

interface JiraSearchResponse {
  issues?: Array<{
    key: string;
    fields: {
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
}

export async function fetchRequirements(
  projectKey: string,
): Promise<FetchResult<Requirement>> {
  const key = (projectKey ?? "").trim().toUpperCase();
  if (!PROJECT_KEY_PATTERN.test(key)) {
    throw new Error(`Invalid Jira project key: ${projectKey}`);
  }
  const requirements: Requirement[] = [];
  let nextPageToken: string | undefined;
  let truncated = false;
  for (;;) {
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
    if (!response.ok) throw new Error(`Jira search failed with status ${response.status}.`);
    const data = (await response.json()) as JiraSearchResponse;
    for (const issue of data.issues ?? []) {
      requirements.push({
        key: issue.key,
        summary: issue.fields.summary ?? "",
        status: issue.fields.status?.name ?? "Unknown",
        statusCategory: issue.fields.status?.statusCategory?.key,
        labels: issue.fields.labels ?? [],
        updatedAt: issue.fields.updated ?? new Date(0).toISOString(),
      });
    }
    if (data.isLast || !data.nextPageToken || (data.issues ?? []).length === 0) break;
    if (requirements.length >= MAX_REQUIREMENTS) { truncated = true; break; }
    nextPageToken = data.nextPageToken;
  }
  return { items: requirements.slice(0, MAX_REQUIREMENTS), truncated };
}
