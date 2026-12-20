import api, { route } from "@forge/api";
import type { DocPage } from "../shared/types";
import type { FetchResult } from "./jira";

/**
 * Read-only Confluence access.
 *
 * Performance: the previous implementation searched every page on the
 * site and expanded body.storage for up to 250 pages, paginating
 * sequentially. On a small project (CG, 8 issues) that alone blew the
 * 25s Forge function timeout. Now the search is targeted: only pages
 * whose text mentions one of the requirement keys are fetched, in
 * parallel chunks, without the unused labels expansion, under a hard
 * time budget that returns partial results with a truncation warning
 * instead of timing out.
 *
 * Trade-off, stated honestly in the report warnings: orphan detection
 * now covers pages that mention a requirement key from this project.
 * Pages mentioning no key at all are no longer scanned.
 */

interface ConfluenceContent {
  id: string;
  title?: string;
  history?: { lastUpdated?: { when?: string } };
  version?: { when?: string };
  body?: { storage?: { value?: string } };
}

/**
 * /wiki/rest/api/content/search returns each result AS the content
 * object. /wiki/rest/api/search wraps it in a `content` field with an
 * excerpt. The previous parser only accepted the wrapped shape, so
 * every real result was skipped and seeded pages (SD space, CG-1..8)
 * reported as 0 documentation pages. Accept both shapes.
 */
interface ConfluenceSearchResponse {
  results?: Array<Partial<ConfluenceContent> & { content?: ConfluenceContent; excerpt?: string }>;
  totalSize?: number;
}

export function parseSearchResults(data: ConfluenceSearchResponse): DocPage[] {
  const pages: DocPage[] = [];
  for (const result of data.results ?? []) {
    const content = result.content ?? result;
    if (!content?.id) continue;
    const bodyText = stripStorageFormat(content.body?.storage?.value ?? result.excerpt ?? "");
    pages.push({
      id: String(content.id),
      title: content.title ?? "Untitled",
      labels: [],
      updatedAt: content.history?.lastUpdated?.when ?? content.version?.when ?? new Date(0).toISOString(),
      requirementKeys: extractRequirementKeys(`${content.title ?? ""} ${bodyText}`),
    });
  }
  return pages;
}

export function filterPagesForKeys(pages: DocPage[], keys: string[]): DocPage[] {
  const wanted = new Set(keys.map((k) => k.toUpperCase()));
  return pages.filter((page) => page.requirementKeys.some((k) => wanted.has(k.toUpperCase())));
}

export function buildRecentCql(spaceKey?: string): string {
  const spaceClause = spaceKey ? ` AND space = "${spaceKey}"` : "";
  return `type = page${spaceClause} ORDER BY lastmodified DESC`;
}

const SPACE_KEY_PATTERN = /^[A-Za-z0-9_~.-]{1,255}$/;
const REQUIREMENT_KEY_PATTERN = /\b[A-Za-z][A-Za-z0-9_]{1,9}-\d+\b/g;
/** Keys per CQL query; keeps each query short and results small. */
export const KEYS_PER_QUERY = 20;
/** Parallel CQL queries. */
const CONCURRENCY = 4;
const PAGE_SIZE = 25;
const MAX_PAGES = 100;
/** Stop starting new Confluence work after this long. Forge kills the
 *  function at 25s; Jira + analysis need headroom. */
export const CONFLUENCE_BUDGET_MS = 12_000;

export function extractRequirementKeys(text: string): string[] {
  return [...new Set((text.match(REQUIREMENT_KEY_PATTERN) ?? []).map((k) => k.toUpperCase()))];
}

function stripStorageFormat(html: string): string {
  return html.replace(/<[^>]*>/g, " ");
}

export function chunkKeys(keys: string[], size = KEYS_PER_QUERY): string[][] {
  const unique = [...new Set(keys.map((k) => k.toUpperCase()))];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += size) chunks.push(unique.slice(i, i + size));
  return chunks;
}

export function buildCql(keys: string[], spaceKey?: string): string {
  const textClause = keys.flatMap((k) => [`text ~ "${k}"`, `title ~ "${k}"`]).join(" OR ");
  const spaceClause = spaceKey ? ` AND space = "${spaceKey}"` : "";
  return `type = page${spaceClause} AND (${textClause}) ORDER BY lastmodified DESC`;
}

export function mergePages(lists: DocPage[][]): DocPage[] {
  const byId = new Map<string, DocPage>();
  for (const list of lists) for (const page of list) if (!byId.has(page.id)) byId.set(page.id, page);
  return [...byId.values()];
}

async function searchChunk(cql: string, deadline: number, maxPages = MAX_PAGES): Promise<{ pages: DocPage[]; truncated: boolean }> {
  const pages: DocPage[] = [];
  let start = 0;
  let truncated = false;
  for (;;) {
    if (Date.now() > deadline) { truncated = true; break; }
    const response = await api.asUser().requestConfluence(
      route`/wiki/rest/api/content/search?cql=${cql}&limit=${PAGE_SIZE}&start=${start}&expand=history.lastUpdated,body.storage`,
    );
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`Confluence search failed with status ${response.status}. ${detail}`);
    }
    const data = (await response.json()) as ConfluenceSearchResponse;
    const results = data.results ?? [];
    pages.push(...parseSearchResults(data));
    if (results.length < PAGE_SIZE) break;
    if (pages.length >= maxPages) { truncated = true; break; }
    start += PAGE_SIZE;
  }
  return { pages, truncated };
}

export async function fetchDocPages(
  spaceKey: string | undefined,
  requirementKeys: string[],
): Promise<FetchResult<DocPage>> {
  let space: string | undefined;
  if (spaceKey !== undefined && spaceKey.trim() !== "") {
    space = spaceKey.trim();
    if (!SPACE_KEY_PATTERN.test(space)) throw new Error(`Invalid Confluence space key: ${spaceKey}`);
  }
  if (requirementKeys.length === 0) return { items: [], truncated: false };

  const deadline = Date.now() + CONFLUENCE_BUDGET_MS;
  const chunks = chunkKeys(requirementKeys);
  const lists: DocPage[][] = [];
  let truncated = false;
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next++;
      if (index >= chunks.length) return;
      if (Date.now() > deadline) { truncated = true; return; }
      const result = await searchChunk(buildCql(chunks[index] as string[], space), deadline);
      lists.push(result.pages);
      if (result.truncated) truncated = true;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));

  let merged = mergePages(lists);
  if (merged.length === 0 && Date.now() <= deadline) {
    // Fallback: text indexing can lag on freshly created pages and
    // hyphenated keys tokenise oddly in some indexes. Scan the most
    // recently modified pages (seeded docs are recent) and keep only
    // pages that actually mention a requested key in title/body.
    const recent = await searchChunk(buildRecentCql(space), deadline, PAGE_SIZE);
    merged = filterPagesForKeys(recent.pages, requirementKeys);
  }
  if (merged.length > MAX_PAGES) truncated = true;
  return { items: merged.slice(0, MAX_PAGES), truncated };
}
