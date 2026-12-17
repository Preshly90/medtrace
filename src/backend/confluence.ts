import api, { route } from "@forge/api";
import type { DocPage } from "../shared/types";

/**
 * Read-only Confluence access. Pages are searched with CQL and scanned
 * for requirement keys such as MED-123 in the title and body.
 */

interface ConfluenceSearchResponse {
  results?: Array<{
    content?: {
      id: string;
      title?: string;
      history?: { lastUpdated?: { when?: string } };
      metadata?: { labels?: { results?: Array<{ name?: string }> } };
      body?: { storage?: { value?: string } };
    };
  }>;
}

const SPACE_KEY_PATTERN = /^[A-Za-z0-9_~.-]{1,255}$/;
const REQUIREMENT_KEY_PATTERN = /\b[A-Z][A-Z0-9_]{1,9}-\d+\b/g;

export function extractRequirementKeys(text: string): string[] {
  return [...new Set(text.match(REQUIREMENT_KEY_PATTERN) ?? [])];
}

function stripStorageFormat(html: string): string {
  return html.replace(/<[^>]*>/g, " ");
}

export async function fetchDocPages(spaceKey?: string): Promise<DocPage[]> {
  let cql = "type = page ORDER BY lastmodified DESC";
  if (spaceKey !== undefined && spaceKey.trim() !== "") {
    const key = spaceKey.trim();
    if (!SPACE_KEY_PATTERN.test(key)) {
      throw new Error(`Invalid Confluence space key: ${spaceKey}`);
    }
    cql = `type = page AND space = "${key}" ORDER BY lastmodified DESC`;
  }

  const response = await api
    .asUser()
    .requestConfluence(
      route`/wiki/rest/api/content/search?cql=${cql}&limit=50&expand=history.lastUpdated,metadata.labels,body.storage`,
    );

  if (!response.ok) {
    throw new Error(
      `Confluence search failed with status ${response.status}.`,
    );
  }

  const data = (await response.json()) as ConfluenceSearchResponse;
  return (data.results ?? [])
    .filter((result) => result.content !== undefined)
    .map((result) => {
      const content = result.content as NonNullable<typeof result.content>;
      const bodyText = stripStorageFormat(content.body?.storage?.value ?? "");
      return {
        id: content.id,
        title: content.title ?? "Untitled",
        labels: (content.metadata?.labels?.results ?? [])
          .map((label) => label.name ?? "")
          .filter((name) => name !== ""),
        updatedAt:
          content.history?.lastUpdated?.when ?? new Date(0).toISOString(),
        requirementKeys: extractRequirementKeys(
          `${content.title ?? ""} ${bodyText}`,
        ),
      };
    });
}
