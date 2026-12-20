import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeGaps } from "../src/backend/gap-engine";
import { extractRequirementKeys } from "../src/backend/confluence";
import type { DocPage, Requirement } from "../src/shared/types";

const NOW = new Date("2026-12-17T00:00:00.000Z");

function requirement(overrides: Partial<Requirement> = {}): Requirement {
  return {
    key: "MED-1",
    summary: "Infusion pump alarm threshold",
    status: "In Progress",
    labels: ["risk-high"],
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function page(overrides: Partial<DocPage> = {}): DocPage {
  return {
    id: "100",
    title: "Alarm design notes",
    labels: [],
    updatedAt: "2026-12-10T00:00:00.000Z",
    requirementKeys: ["MED-1"],
    ...overrides,
  };
}

describe("analyzeGaps", () => {
  it("reports no gaps for a documented, classified requirement", () => {
    const report = analyzeGaps([requirement()], [page()], { now: NOW });
    assert.equal(report.score, 100);
    assert.deepEqual(report.gaps, []);
  });

  it("flags an undocumented requirement as high severity", () => {
    const report = analyzeGaps([requirement()], [], { now: NOW });
    assert.equal(report.countsByType["undocumented-requirement"], 1);
    assert.equal(report.gaps[0]?.severity, "high");
    assert.equal(report.score, 90);
  });

  it("flags stale documentation changed after the page", () => {
    const report = analyzeGaps(
      [requirement({ updatedAt: "2026-12-01T00:00:00.000Z" })],
      [page({ updatedAt: "2026-06-01T00:00:00.000Z" })],
      { now: NOW, staleDays: 90 },
    );
    assert.equal(report.countsByType["stale-documentation"], 1);
  });

  it("does not flag fresh documentation as stale", () => {
    const report = analyzeGaps(
      [requirement({ updatedAt: "2026-12-01T00:00:00.000Z" })],
      [page({ updatedAt: "2026-11-01T00:00:00.000Z" })],
      { now: NOW, staleDays: 90 },
    );
    assert.equal(report.countsByType["stale-documentation"], 0);
  });

  it("flags a Done requirement without verification", () => {
    const report = analyzeGaps(
      [requirement({ status: "Done" })],
      [page()],
      { now: NOW },
    );
    assert.equal(report.countsByType["missing-verification"], 1);
  });

  it("accepts the verified label as verification evidence", () => {
    const report = analyzeGaps(
      [requirement({ status: "Done", labels: ["risk-high", "verified"] })],
      [page()],
      { now: NOW },
    );
    assert.equal(report.countsByType["missing-verification"], 0);
  });

  it("flags a requirement with no risk classification", () => {
    const report = analyzeGaps([requirement({ labels: [] })], [page()], {
      now: NOW,
    });
    assert.equal(report.countsByType["missing-risk-label"], 1);
  });

  it("flags a page that traces to no known requirement", () => {
    const report = analyzeGaps(
      [requirement()],
      [page(), page({ id: "200", title: "Loose notes", requirementKeys: [] })],
      { now: NOW },
    );
    assert.equal(report.countsByType["orphan-page"], 1);
  });

  it("sorts gaps by severity and never scores below zero", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      requirement({ key: `MED-${i + 1}`, status: "Done", labels: [] }),
    );
    const report = analyzeGaps(many, [], { now: NOW });
    assert.equal(report.score, 0);
    assert.equal(report.gaps[0]?.severity, "high");
  });
  it("treats Resolved and done-category statuses as done", () => {
    const a = analyzeGaps([requirement({ status: "Resolved" })], [page()], { now: NOW });
    assert.equal(a.countsByType["missing-verification"], 1);
    const b = analyzeGaps([requirement({ status: "Shipped", statusCategory: "done" })], [page()], { now: NOW });
    assert.equal(b.countsByType["missing-verification"], 1);
  });

  it("warns when no requirements are found and passes warnings through", () => {
    const report = analyzeGaps([], [], { now: NOW }, ["truncated"]);
    assert.ok(report.warnings.includes("truncated"));
    assert.ok(report.warnings.some((w) => w.includes("No requirements")));
  });

  it("extracts requirement keys case-insensitively without duplicates", () => {
    assert.deepEqual(extractRequirementKeys("see med-1, MED-1 and CG-42."), ["MED-1", "CG-42"]);
    assert.deepEqual(extractRequirementKeys("no keys here"), []);
  });
});

import { buildCql, buildRecentCql, chunkKeys, filterPagesForKeys, mergePages, parseSearchResults } from "../src/backend/confluence";

describe("targeted Confluence search (timeout fix)", () => {
  it("chunks and dedupes requirement keys", () => {
    const keys = Array.from({ length: 45 }, (_, i) => `CG-${i + 1}`);
    const chunks = chunkKeys([...keys, "cg-1"]);
    assert.deepEqual(chunks.map((c) => c.length), [20, 20, 5]);
  });

  it("builds targeted text CQL, with optional space scope", () => {
    assert.equal(
      buildCql(["CG-1", "CG-2"]),
      'type = page AND (text ~ "CG-1" OR title ~ "CG-1" OR text ~ "CG-2" OR title ~ "CG-2") ORDER BY lastmodified DESC',
    );
    assert.ok(buildCql(["CG-1"], "DOCS").includes('space = "DOCS"'));
  });

  it("parses direct content/search results (seeded SD pages)", () => {
    const pages = parseSearchResults({ results: [
      { id: "111", title: "CG requirements documentation", history: { lastUpdated: { when: "2026-12-19T23:00:00Z" } },
        body: { storage: { value: "<p>Documents CG-1, CG-2, CG-3 and CG-4.</p>" } } },
      { id: "112", title: "CG operations documentation",
        body: { storage: { value: "<p>Documents CG-5, CG-6, CG-7 and CG-8.</p>" } } },
    ]});
    assert.deepEqual(pages.map((p) => p.requirementKeys),
      [["CG-1", "CG-2", "CG-3", "CG-4"], ["CG-5", "CG-6", "CG-7", "CG-8"]]);
  });

  it("parses wrapped /search results and filters fallback pages", () => {
    const pages = parseSearchResults({ results: [
      { content: { id: "9", title: "Notes" }, excerpt: "mentions CG-1" },
      { id: "10", title: "Unrelated", body: { storage: { value: "<p>no keys</p>" } } },
    ]});
    assert.deepEqual(filterPagesForKeys(pages, ["CG-1"]).map((p) => p.id), ["9"]);
    assert.equal(buildRecentCql("SD"), 'type = page AND space = "SD" ORDER BY lastmodified DESC');
  });

  it("merges chunk results without duplicate pages", () => {
    const merged = mergePages([[page()], [page(), page({ id: "200" })]]);
    assert.deepEqual(merged.map((p) => p.id), ["100", "200"]);
  });
});

import { answerQuestion } from "../src/backend/ask";

it("ask answers critical gaps from evidence only", () => {
  const report = analyzeGaps(
    [{ key: "CG-1", summary: "x", status: "To Do", labels: [], updatedAt: "2026-12-01T00:00:00Z" }],
    [], { now: new Date("2026-12-19T00:00:00Z") });
  const a = answerQuestion("What are the critical gaps?", report);
  assert.match(a.answer, /1 critical gap/);
  assert.match(a.evidence[0] ?? "", /No Confluence page mentions CG-1/);
  const b = answerQuestion("Tell me about CG-1", report);
  assert.match(b.answer, /CG-1 has 2 gaps/);
  const c = answerQuestion("What is the score?", report);
  assert.match(c.answer, /Traceability score/);
  const d = answerQuestion("unrelated weather", report);
  assert.match(d.answer, /only answer from the report evidence/);
});
