# MedTrace

MedTrace is an Atlassian Forge app that traces requirements held in Jira
against documentation held in Confluence and reports traceability gaps.

## What it checks

- **Undocumented requirement.** A Jira issue no Confluence page mentions.
- **Stale documentation.** The freshest linked page is older than the
  stale threshold and the requirement changed after it.
- **Missing verification.** A Done requirement without the `verified`
  label.
- **Missing risk label.** A requirement with no `risk-` label.
- **Orphan page.** A Confluence page that traces to no known requirement.

Each run returns a traceability score from 0 to 100 and a list of gaps
with severity, message and evidence. The rules are deterministic: the
same inputs always produce the same report. The app is read-only and
calls Jira and Confluence as the viewing user, so existing permissions
apply.

## Layout

- `src/frontend/` — UI Kit dashboard (`App.tsx`, `Dashboard.tsx`,
  `styles.css`).
- `src/backend/index.ts` — Forge resolver exposing `getGapReport`.
- `src/backend/jira.ts` — read-only Jira requirement search.
- `src/backend/confluence.ts` — read-only Confluence page search and
  requirement-key extraction.
- `src/backend/gap-engine.ts` — pure, unit-tested gap rules.
- `src/shared/types.ts` — types shared by frontend and backend.
- `tests/gap-engine.test.ts` — gap engine tests.

## Develop

```bash
npm install
npm test
npm run typecheck
```

## Deploy

The app is registered (app id in `manifest.yml`) and deployed to the
development environment, installed in Jira and Confluence on the demo
site one-atlas-lxky.atlassian.net:

https://one-atlas-lxky.atlassian.net/jira/apps/2136f43e-5726-4043-a376-1c71f3e9faa2/6a3854de-f21e-4744-acc4-2530a0764cbb

To redeploy:

```bash
forge deploy -e development
forge install -e development -s one-atlas-lxky.atlassian.net -p Jira --confirm-scopes
forge install -e development -s one-atlas-lxky.atlassian.net -p Confluence --confirm-scopes
```

Open MedTrace from the Jira Apps menu, enter a Jira project key and an
optional Confluence space key, and run the analysis.
