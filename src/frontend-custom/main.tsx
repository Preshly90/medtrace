import { invoke } from "@forge/bridge";
import React, { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { AskAnswer, Gap, GapReport, GapSeverity, GapType } from "../shared/types";

const GAP_LABEL: Record<GapType, string> = {
  "undocumented-requirement": "Undocumented requirements",
  "stale-documentation": "Stale documentation",
  "missing-verification": "Missing verification",
  "missing-risk-label": "Missing risk label",
  "orphan-page": "Orphan pages",
};
const SEV: Record<GapSeverity, string> = { high: "Critical", medium: "High", low: "Medium" };

function Ecg() {
  return (
    <svg className="ecg" viewBox="0 0 120 48" aria-hidden="true">
      <polyline points="0,24 28,24 36,10 44,38 52,4 60,24 86,24 94,14 102,32 110,24 120,24" fill="none" stroke="#19e3e3" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

function GapRow({ gap }: { gap: Gap }) {
  const [open, setOpen] = useState(false);
  return (
    <article className={`gap gap-${gap.severity}`}>
      <button className="gap-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="gap-icon">{gap.severity === "high" ? "!" : gap.severity === "medium" ? "◷" : "i"}</span>
        <span className="gap-main">
          <strong>{gap.message}</strong>
          <small>{GAP_LABEL[gap.type]}{gap.requirementKey ? ` · ${gap.requirementKey}` : ""}</small>
        </span>
        <span className={`pill pill-${gap.severity}`}>{SEV[gap.severity]}</span>
        <span aria-hidden="true">{open ? "⌄" : "›"}</span>
      </button>
      {open && (
        <div className="evidence">
          <span>Evidence</span>
          <p>{gap.evidence}</p>
        </div>
      )}
    </article>
  );
}

function App() {
  const [projectKey, setProjectKey] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [staleDays, setStaleDays] = useState("90");
  const [report, setReport] = useState<GapReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"dashboard" | "critical" | "all" | "settings">("dashboard");
  const [query, setQuery] = useState("");
  const [question, setQuestion] = useState("");
  const [askAnswer, setAskAnswer] = useState<AskAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  // Parameters the displayed report was actually run with. Ask and
  // Settings use these, never whatever is currently typed, so an
  // answer can never describe a different project than the report.
  const [runParams, setRunParams] = useState<{ projectKey: string; spaceKey?: string; staleDays?: number } | null>(null);
  const askSeq = useRef(0);
  const staleDaysValid = staleDays.trim() === "" ||
    (/^\d+$/.test(staleDays.trim()) && Number(staleDays) <= 3650);
  async function ask(q: string) {
    if (!q.trim() || !runParams) return;
    const seq = ++askSeq.current;
    setAsking(true); setAskError(null);
    try {
      const answer = (await invoke("askMedTrace", { ...runParams, question: q })) as AskAnswer;
      if (askSeq.current === seq) setAskAnswer(answer);
    } catch (err) {
      if (askSeq.current === seq) {
        setAskAnswer(null);
        setAskError(err instanceof Error ? err.message : "Ask MedTrace failed.");
      }
    } finally { if (askSeq.current === seq) setAsking(false); }
  }

  async function run() {
    const params = {
      projectKey: projectKey.trim(),
      spaceKey: spaceKey.trim() === "" ? undefined : spaceKey.trim(),
      staleDays: staleDays.trim() === "" ? undefined : Number(staleDays),
    };
    setLoading(true); setError(null);
    setAskAnswer(null); setAskError(null); setQuery("");
    askSeq.current += 1;
    try {
      const result = (await invoke("getGapReport", params)) as GapReport;
      setReport(result); setRunParams(params); setView("dashboard");
    } catch (err) {
      setReport(null); setRunParams(null);
      setError(err instanceof Error ? err.message : "The analysis failed to run.");
    } finally { setLoading(false); }
  }

  const gaps = useMemo(() => {
    const all = report?.gaps ?? [];
    const q = query.trim().toLowerCase();
    return q ? all.filter((g) => `${g.message} ${g.evidence} ${g.requirementKey ?? ""} ${GAP_LABEL[g.type]} ${SEV[g.severity]}`.toLowerCase().includes(q)) : all;
  }, [report, query]);
  const critical = gaps.filter((g) => g.severity === "high");
  const highCount = report?.gaps.filter((g) => g.severity === "high").length ?? 0;
  const documented = report && report.requirementCount > 0
    ? Math.max(0, 100 - Math.round(100 * report.countsByType["undocumented-requirement"] / report.requirementCount)) : 0;
  const verifiedShare = report && report.requirementCount > 0
    ? Math.max(0, 100 - Math.round(100 * report.countsByType["missing-verification"] / report.requirementCount)) : 0;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><Ecg /><div><h1>Med<span>Trace</span></h1><p>Healthcare Operations Intelligence</p></div></div>
        <nav>
          {([["dashboard", "⌂ Dashboard"], ["critical", "⚠ Critical Gaps"], ["all", "☰ All Gaps"], ["settings", "⚙ Settings"]] as const).map(([v, label]) => (
            <button key={v} className={view === v ? "active" : ""} aria-current={view === v ? "page" : undefined} onClick={() => setView(v)}>{label}</button>
          ))}
        </nav>
        <div className="side-card"><Ecg /><p>Smarter Operations.<br />Safer Care.</p></div>
        <p className="side-note">Read-only. Deterministic rules. Every gap carries evidence.</p>
      </aside>

      <main>
        <header className="topbar">
          <label className="search">⌕<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search gaps, requirements or evidence…" aria-label="Search gaps" /></label>
          <span className="live"><i />{report ? "Report ready" : "Ready"}</span>
        </header>

        <section className="hero">
          <Ecg />
          <div>
            <h2>Med<span>Trace</span></h2>
            <p className="tagline">Every action accounted for. Every operational gap visible.</p>
            <p>Connect Jira requirements and Confluence documentation to detect traceability risks before they impact patient care.</p>
          </div>
        </section>

        <section className="controls card">
          <label>Jira project key<input value={projectKey} disabled={loading} onChange={(e) => setProjectKey(e.target.value)} placeholder="MED" /></label>
          <label>Confluence space (optional)<input value={spaceKey} disabled={loading} onChange={(e) => setSpaceKey(e.target.value)} placeholder="DOCS" /></label>
          <label>Stale after (days)<input inputMode="numeric" type="number" min="0" max="3650" step="1" disabled={loading} aria-invalid={!staleDaysValid} value={staleDays} onChange={(e) => setStaleDays(e.target.value)} /></label>
          <button className="primary" disabled={loading || projectKey.trim() === "" || !staleDaysValid} onClick={() => void run()}>
            {loading ? "Analysing…" : "Run analysis →"}
          </button>
          {!staleDaysValid && <p className="field-error" role="alert">Stale after must be a whole number of days from 0 to 3650, or blank for the 90 day default.</p>}
        </section>

        {error && <div className="alert error" role="alert"><strong>Analysis failed.</strong> {error}</div>}
        {(report?.warnings ?? []).map((w) => <div key={w} className="alert warn" role="status">{w}</div>)}

        {!report && !error && view !== "settings" && (
          <section className="card empty">
            <h3>No report yet</h3>
            <p>Enter a Jira project key and run the analysis. MedTrace never writes to Jira or Confluence, and calls run as you, so your existing permissions apply.</p>
          </section>
        )}

        {view === "settings" && (
          <section className="card">
            <h3>How MedTrace decides</h3>
            <ul className="rules">
              <li>Undocumented: no Confluence page mentions the requirement key.</li>
              <li>Stale: freshest linked page is older than {runParams?.staleDays ?? (staleDaysValid && staleDays.trim() !== "" ? staleDays : 90)} days and the requirement changed after it.</li>
              <li>Missing verification: Done status without the verified label.</li>
              <li>Missing risk label: no label starting with risk-.</li>
              <li>Orphan page: page traces to no known requirement.</li>
            </ul>
            <p>Same inputs always produce the same report. No model judgement, no hidden scoring.</p>
          </section>
        )}

        {report && view !== "settings" && (
          <>
            <section className="metrics">
              {[
                ["▤", report.requirementCount, "Requirements", "#2563eb"],
                ["▦", report.pageCount, "Documentation pages", "#7c3aed"],
                ["⚠", report.gaps.length, "Total gaps", "#f97316"],
                ["◷", highCount, "Critical gaps", "#ef4444"],
              ].map(([icon, value, label, colour]) => (
                <article key={String(label)} className="card metric">
                  <span className="metric-icon" style={{ background: String(colour) }}>{icon}</span>
                  <div><strong>{value}</strong><small>{label}</small></div>
                </article>
              ))}
            </section>

            {(view === "dashboard" || view === "critical") && (
              <section className="grid">
                <article className="card health">
                  <header><h3>▥ Operational Health</h3><span className="pill pill-ok">{report.score >= 80 ? "On Track" : report.score >= 50 ? "At Risk" : "Critical"}</span></header>
                  <div className="donut-wrap">
                    <div className="donut" style={{ background: `conic-gradient(#16a34a ${report.score * 3.6}deg, #e5e7eb 0)` }}>
                      <div><strong>{report.score}%</strong><small>Traceability score</small></div>
                    </div>
                    <div className="bars">
                      {[["Documented requirements", documented, "#2563eb"], ["Verification coverage", verifiedShare, "#7c3aed"],
                        ["Fresh documentation", report.requirementCount ? Math.max(0, 100 - Math.round(100 * report.countsByType["stale-documentation"] / report.requirementCount)) : 0, "#f97316"],
                        ["Risk classified", report.requirementCount ? Math.max(0, 100 - Math.round(100 * report.countsByType["missing-risk-label"] / report.requirementCount)) : 0, "#ef4444"]]
                        .map(([label, value, colour]) => (
                          <div key={String(label)} className="bar-row">
                            <span>{label}</span><strong>{value}%</strong>
                            <div className="bar"><i style={{ width: `${value}%`, background: String(colour) }} /></div>
                          </div>
                        ))}
                    </div>
                  </div>
                  <small>Generated {new Date(report.generatedAt).toLocaleString()}</small>
                </article>

                <article className="card critical-panel">
                  <header><h3>⚠ Critical Gaps</h3><button className="link" onClick={() => setView("all")}>View All →</button></header>
                  {critical.length === 0
                    ? <p className="ok">{query.trim() && highCount > 0
                        ? `No critical gaps match your search. ${highCount} critical gap${highCount === 1 ? "" : "s"} exist in this report.`
                        : "No critical gaps. Every high-severity rule passed."}</p>
                    : critical.slice(0, view === "critical" ? undefined : 5).map((g) => <GapRow key={g.id} gap={g} />)}
                  {view !== "critical" && critical.length > 5 && (
                    <p className="hint">Plus {critical.length - 5} more critical gaps. Open Critical Gaps to see all.</p>
                  )}
                  <p className="hint">Tap a gap to see its evidence.</p>
                </article>
              </section>
            )}

            {view === "dashboard" && (
              <section className="types">
                {(Object.keys(GAP_LABEL) as GapType[]).map((t) => (
                  <article key={t} className="card type-card">
                    <small>{GAP_LABEL[t]}</small>
                    <strong>{report.countsByType[t]}</strong>
                    <span>{report.gaps.length ? Math.round(100 * report.countsByType[t] / report.gaps.length) : 0}% of gaps</span>
                  </article>
                ))}
              </section>
            )}

            {view === "dashboard" && (
              <section className="card ask">
                <header><h3>Ask MedTrace</h3><span className="pill pill-ok">Evidence only</span></header>
                <p>Answers come only from this report and its evidence. No invented conclusions.</p>
                <div className="ask-row">
                  <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Show critical gaps, or ask about CG-1" aria-label="Ask MedTrace a question" onKeyDown={(e) => { if (e.key === "Enter") void ask(question); }} />
                  <button className="primary" disabled={asking || !question.trim()} onClick={() => void ask(question)}>{asking ? "Checking…" : "Ask"}</button>
                </div>
                <div className="chips">
                  {["What are the critical gaps?", "Which requirements are undocumented?", "What is the score?"].map((q) => (
                    <button key={q} disabled={asking} onClick={() => { setQuestion(q); void ask(q); }}>{q}</button>
                  ))}
                </div>
                {askError && <div className="alert error" role="alert"><strong>Ask MedTrace failed.</strong> {askError}</div>}
                {askAnswer && (
                  <div className="evidence ask-answer">
                    <span>Answer</span><p>{askAnswer.answer}</p>
                    {askAnswer.evidence.map((e, i) => <p key={`${i}-${e}`}>• {e}</p>)}
                  </div>
                )}
              </section>
            )}

            {view === "all" && (
              <section className="card">
                <header><h3>All gaps ({gaps.length})</h3></header>
                {gaps.length === 0 ? <p className="ok">No gaps match.</p> : gaps.map((g) => <GapRow key={g.id} gap={g} />)}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
