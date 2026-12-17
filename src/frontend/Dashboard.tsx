import { invoke } from "@forge/bridge";
import React, { useState } from "react";
import type { GapReport, GapSeverity } from "../shared/types";

const SEVERITY_LABEL: Record<GapSeverity, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export function Dashboard(): React.JSX.Element {
  const [projectKey, setProjectKey] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [report, setReport] = useState<GapReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function runAnalysis(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const result = (await invoke("getGapReport", {
        projectKey: projectKey.trim(),
        spaceKey: spaceKey.trim() === "" ? undefined : spaceKey.trim(),
      })) as GapReport;
      setReport(result);
    } catch (err) {
      setReport(null);
      setError(
        err instanceof Error ? err.message : "The analysis failed to run.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="medtrace">
      <header className="medtrace-header">
        <h1>MedTrace</h1>
        <p>
          Traceability gaps between Jira requirements and Confluence
          documentation.
        </p>
      </header>

      <section className="medtrace-controls">
        <label>
          Jira project key
          <input
            value={projectKey}
            onChange={(event) => setProjectKey(event.target.value)}
            placeholder="MED"
          />
        </label>
        <label>
          Confluence space key (optional)
          <input
            value={spaceKey}
            onChange={(event) => setSpaceKey(event.target.value)}
            placeholder="DOCS"
          />
        </label>
        <button
          type="button"
          onClick={() => void runAnalysis()}
          disabled={loading || projectKey.trim() === ""}
        >
          {loading ? "Analysing..." : "Run analysis"}
        </button>
      </section>

      {error !== null && <p className="medtrace-error">{error}</p>}

      {report !== null && (
        <section className="medtrace-report">
          <div className="medtrace-score">
            <strong>{report.score}</strong>
            <span>traceability score</span>
          </div>
          <p>
            {report.requirementCount} requirements, {report.pageCount} pages,{" "}
            {report.gaps.length} gaps. Generated{" "}
            {new Date(report.generatedAt).toLocaleString()}.
          </p>
          {report.gaps.length === 0 ? (
            <p>No gaps found. Every requirement traces to documentation.</p>
          ) : (
            <ul className="medtrace-gaps">
              {report.gaps.map((gap) => (
                <li key={gap.id} className={`gap gap-${gap.severity}`}>
                  <span className="gap-severity">
                    {SEVERITY_LABEL[gap.severity]}
                  </span>
                  <div>
                    <p className="gap-message">{gap.message}</p>
                    <p className="gap-evidence">{gap.evidence}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
