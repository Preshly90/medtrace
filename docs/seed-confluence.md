# MedTrace demo documentation seed

Create these Confluence pages on one-atlas-lxky.atlassian.net so CG
traceability improves from 0 documentation pages. Each page mentions
its requirement keys in title and body, which is how MedTrace traces.

## Page 1: CG requirements documentation
Body: This page documents CG-1 Add password reset flow (link expires
30 minutes, rate limited, tests cover expiry), CG-2 Fix invoice
rounding error (totals match line items to the cent, regression
test), CG-3 Migrate session storage to Redis (no session loss on
deploy, rollback plan), and CG-4 Update landing page hero copy
(headline matches approved text). Verification evidence and risk
classification are recorded per requirement in Jira labels.

## Page 2: CG operations documentation
Body: This page documents CG-5 follow-up from PR 3 findings, CG-6
Add audit log export (covers last 90 days, permission checked), CG-7
Refactor billing calculations (totals unchanged, tax rounding
tests), and CG-8 follow-up requirement. Owners review these pages
whenever the linked Jira requirement changes.
