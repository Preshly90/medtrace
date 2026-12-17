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

- `src/frontend/` — Custom UI dashboard (`App.tsx`, `Dashboard.tsx`,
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

The manifest ships with a placeholder app id. Register the app first,
then deploy and install:

```bash
forge register
forge deploy
forge install
```

Open MedTrace from the Jira Apps menu, enter a Jira project key and an
optional Confluence space key, and run the analysis.
