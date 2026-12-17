import api, { route } from "@forge/api";
import type { Requirement } from "../shared/types";

/**
 * Read-only Jira access. Requirements are the issues in one project.
 * Calls run as the viewing user, so Jira permissions apply.
 */

interface JiraSearchResponse {
  issues?: Array<{
    key: string;
    fields: {
      summary?: string;
      status?: { name?: string };
      labels?: string[];
      updated?: string;
    };
  }>;
}

const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,9}$/;

export async function fetchRequirements(
  projectKey: string,
): Promise<Requirement[]> {
  const key = projectKey.trim().toUpperCase();
  if (!PROJECT_KEY_PATTERN.test(key)) {
    throw new Error(`Invalid Jira project key: ${projectKey}`);
  }

  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: `project = ${key} ORDER BY key ASC`,
        maxResults: 100,
        fields: ["summary", "status", "labels", "updated"],
      }),
    });

  if (!response.ok) {
    throw new Error(`Jira search failed with status ${response.status}.`);
  }

  const data = (await response.json()) as JiraSearchResponse;
  return (data.issues ?? []).map((issue) => ({
    key: issue.key,
    summary: issue.fields.summary ?? "",
    status: issue.fields.status?.name ?? "Unknown",
    labels: issue.fields.labels ?? [],
    updatedAt: issue.fields.updated ?? new Date(0).toISOString(),
  }));
}
