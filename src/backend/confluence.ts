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
 * parallel chunks, under a hard deadline anchored to the start of
 * the whole analysis. Partial results are salvaged: one failed chunk
 * degrades to a warning, never to zero pages. Truncation is always
 * reported, never silent.
 *
 * Trade-off, stated honestly in the report warnings: orphan detection
 * covers pages that mention a requirement key from this project.
 * Pages mentioning no key at all are not scanned.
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
 * excerpt. Accept both shapes.
 */
interface ConfluenceSearchResponse {
  results?: Array<Partial<ConfluenceContent> & { content?: ConfluenceContent; excerpt?: string }>;
  totalSize?: number;
  _links?: { next?: string };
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
      updatedAt: content.history?.lastUpdated?.when ?? content.version?.when ?? "",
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
/** Confluence gets at most this long, and never past the caller's
 *  overall deadline. Forge kills the function at 25s. */
export const CONFLUENCE_BUDGET_MS = 12_000;

export function isValidSpaceKey(spaceKey: unknown): boolean {
  return typeof spaceKey === "string" && SPACE_KEY_PATTERN.test(spaceKey.trim());
}

export function extractRequirementKeys(text: string): string[] {
  return [...new Set((text.match(REQUIREMENT_KEY_PATTERN) ?? []).map((k) => k.toUpperCase()))];
}

function stripStorageFormat(html: string): string {
  return html
    .replace(/&#0*45;|&hyphen;|&ndash;|&mdash;/gi, "-")
    .replace(/&nbsp;/gi, " ")
    .replace(/<\/(p|li|tr|div|h[1-6])\s*>|<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "");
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
      route`/wiki/rest/api/content/search?cql=${cql}&limit=${PAGE_SIZE}&start=${start}&expand=history.lastUpdated,version,body.storage`,
    );
    if (!response.ok) {
      throw new Error(`Confluence search failed with status ${response.status}.`);
    }
    const data = (await response.json()) as ConfluenceSearchResponse;
    const results = data.results ?? [];
    pages.push(...parseSearchResults(data));
    start += results.length;
    const moreAvailable =
      results.length === PAGE_SIZE ||
      (typeof data.totalSize === "number" && start < data.totalSize) ||
      Boolean(data._links?.next);
    if (results.length === 0 || !moreAvailable) break;
    if (pages.length >= maxPages) { truncated = true; break; }
  }
  return { pages, truncated };
}

export async function fetchDocPages(
  spaceKey: string | undefined,
  requirementKeys: string[],
  overallDeadline: number = Date.now() + CONFLUENCE_BUDGET_MS,
): Promise<FetchResult<DocPage>> {
  let space: string | undefined;
  if (spaceKey !== undefined && String(spaceKey).trim() !== "") {
    if (!isValidSpaceKey(spaceKey)) throw new Error("Invalid Confluence space key. Check the space key or leave it blank.");
    space = String(spaceKey).trim();
  }
  if (requirementKeys.length === 0) return { items: [], truncated: false };

  const deadline = Math.min(Date.now() + CONFLUENCE_BUDGET_MS, overallDeadline);
  const chunks = chunkKeys(requirementKeys);
  const lists: DocPage[][] = [];
  const warnings: string[] = [];
  let truncated = false;
  let failures = 0;
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next++;
      if (index >= chunks.length) return;
      if (Date.now() > deadline) { truncated = true; return; }
      try {
        const result = await searchChunk(buildCql(chunks[index] as string[], space), deadline);
        lists.push(result.pages);
        if (result.truncated) truncated = true;
      } catch (err) {
        // Salvage the other chunks: one failed query must not turn
        // every requirement undocumented.
        failures += 1;
        truncated = true;
        warnings.push(`Part of the documentation search failed (${err instanceof Error ? err.message : "unknown error"}) Documentation gaps may be overstated.`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));
  if (failures > 0 && lists.length === 0) {
    throw new Error(warnings[0] ?? "Confluence search unavailable.");
  }

  // Drop fuzzy CQL matches that mention no requirement key at all:
  // they are not documentation for this project and would otherwise
  // inflate the page count and read as orphans.
  let merged = mergePages(lists).filter((page) => page.requirementKeys.length > 0);

  const covered = new Set(merged.flatMap((p) => p.requirementKeys.map((k) => k.toUpperCase())));
  const uncovered = requirementKeys.some((k) => !covered.has(k.toUpperCase()));
  if (uncovered && Date.now() <= deadline) {
    // Fallback: text indexing can lag on freshly created pages and
    // hyphenated keys tokenise oddly in some indexes. Scan the most
    // recently modified pages and keep only pages that actually
    // mention a requested key in title or body.
    try {
      const recent = await searchChunk(buildRecentCql(space), deadline, PAGE_SIZE);
      if (recent.truncated) truncated = true;
      merged = mergePages([merged, filterPagesForKeys(recent.pages, requirementKeys)]);
    } catch {
      truncated = true;
      warnings.push("The recent-pages documentation fallback failed. Documentation gaps may be overstated.");
    }
  }

  // Deterministic cap: freshest pages survive, same every run.
  merged.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.id.localeCompare(b.id));
  if (merged.length > MAX_PAGES) truncated = true;
  return { items: merged.slice(0, MAX_PAGES), truncated, warnings };
}
