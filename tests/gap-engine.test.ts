import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyzeGaps } from "../src/backend/gap-engine.ts";
import type { DocPage, Requirement } from "../src/shared/types.ts";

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
});
