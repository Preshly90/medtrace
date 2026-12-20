# MedTrace

MedTrace is healthcare operations intelligence built on Atlassian Forge
for Codegeist 2026, Apps for Specialized Industries. It traces
requirements held in Jira against procedures held in Confluence and
reports traceability gaps with evidence, so hospital and healthcare
operations teams can prove procedures still match requirements before
an audit, incident review or patient safety check.

## What it checks

- **Undocumented requirement.** A Jira issue no Confluence page mentions.
- **Stale documentation.** The freshest linked page is older than the
  stale threshold and the requirement changed after it.
- **Missing verification.** A Done requirement without the `verified`
  label.
- **Missing risk label.** A requirement with no `risk-` label.
- **Orphan page.** A Confluence page that traces to no known requirement.

Ask MedTrace (dashboard panel, Rovo agent and MCP tool) answers questions from the same report evidence only. No model invents conclusions.

Each run returns a traceability score from 0 to 100 and a list of gaps
with severity, message and evidence. The rules are deterministic: the
same inputs always produce the same report. The app is read-only and
calls Jira and Confluence as the viewing user, so existing permissions
apply.

## Layout

- `src/frontend-custom/` — React Custom UI dashboard (`main.tsx`,
  `styles.css`, `index.html`), built to `static/` with esbuild.
  Navy sidebar, hero, metric cards, Operational Health donut and a
  Critical Gaps panel where every gap expands to its evidence.
  Responsive: sidebar collapses to a top bar on mobile.
- `src/backend/index.ts` — Forge resolver (`getGapReport`, `askMedTrace`) plus the Rovo/MCP `ask-medtrace` action.
- `src/backend/jira.ts` — read-only Jira requirement search.
- `src/backend/confluence.ts` — read-only Confluence page search and
  requirement-key extraction.
- `src/backend/ask.ts` — deterministic Ask MedTrace evidence answers.
- `src/backend/gap-engine.ts` — pure, unit-tested gap rules.
- `src/shared/types.ts` — types shared by frontend and backend.
- `tests/gap-engine.test.ts` — gap engine tests.

## Develop

```bash
npm install
npm test
npm run typecheck
npm run build:ui
```

## Deploy

The app is registered (app id in `manifest.yml`) and deployed to the
development and production environments, installed in Jira and
Confluence on the demo site one-atlas-lxky.atlassian.net:

https://one-atlas-lxky.atlassian.net/jira/apps/2136f43e-5726-4043-a376-1c71f3e9faa2/6a3854de-f21e-4744-acc4-2530a0764cbb

To redeploy:

```bash
npm run build:ui
npm test && npm run typecheck
forge deploy -e development
forge deploy -e production
forge install -e development -s one-atlas-lxky.atlassian.net -p Jira --confirm-scopes
forge install -e development -s one-atlas-lxky.atlassian.net -p Confluence --confirm-scopes
forge install -e production -s one-atlas-lxky.atlassian.net -p Jira --confirm-scopes
forge install -e production -s one-atlas-lxky.atlassian.net -p Confluence --confirm-scopes
```

Open MedTrace from the Jira Apps menu, enter project key CG, leave
the Confluence space blank, keep stale after 90 days, and run the
analysis. Verified live demo result: 8 requirements, 3 documentation
pages, 8 gaps (all missing a risk label), 0 critical gaps and an
84 percent traceability score.

## Limits

- At most 500 requirements and 100 documentation pages per run.
  Confluence search targets pages mentioning a requirement key from
  the project (chunked, parallel, 12s budget) instead of scanning
  every page on the site, which timed out at the 25s Forge limit.
  Truncation is reported as a warning in the dashboard, never
  silently. Orphan detection covers key-mentioning pages only.
- Requirement keys are matched in page titles and bodies, case
  insensitively. Links that never mention the key are not traced.
- If Confluence search is unavailable the report still runs and warns
  that documentation gaps may be overstated.
- Verification and risk classification are label conventions
  (`verified`, `risk-` prefix), not workflow enforcement.

Demo documentation seed pages: `docs/seed-confluence.md`.
Privacy policy: `PRIVACY.md`.
