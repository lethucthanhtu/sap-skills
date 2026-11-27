# sap-skills: coverage extension, accuracy review and evals (2026-11-27)

Scope: the `latest` layout (single router skill `sap` → `domain/<name>/DOMAIN.md` →
`references/`), worked on in a separate worktree. Committed on a feature branch; nothing was pushed or merged.
Every number below comes from a command run in this session; the raw output is in
[`evidence/`](evidence/).

## Summary

- Coverage grew from 11 to 16 domains: Classic ABAP, Functional (FI/CO, SD, MM, BP, PP),
  Basis & Operations, Analytics and S/4HANA Migration are new; BTP, CAP, Fiori, HANA,
  Integration Suite and MDG got new references. 79 reference files in total.
- Accuracy review against fetched sources: 46 factual errors fixed (39 in RAP / ABAP Core,
  7 in the new domains). 223 statements stay marked "(verify)" because no source was
  reachable for them.
- Trigger evals: 45/48 on the full run; the 3 misses were fixed in the description and pass
  3/3 each when re-run. Negative cases re-run after the change: 9/9, 27/27 runs, no false trigger.
- Answer-quality evals (with skill vs without skill): 30/32 cases pass with the skill vs 28/32 without; mean score 0.973 vs 0.941
  (delta +0.031). 27 of 32 cases score 1.0 in both arms, so most of the suite does not separate
  the arms. One regression (transport RC 8) was traced to the reference, fixed, and passes 2/2 when
  re-run; see section 2.
- Tooling bugs fixed: agent frontmatter that Claude Code could not parse (agents lost their
  read-only tool allowlist), and a crash in `npm run validate -- --online`.

## Scorecard

| Area | Before (`2df6447`) | After |
| --- | --- | --- |
| Domains | 11 | 16 |
| Reference files under `domain/` + `references/` | 50 | 79 |
| Trigger eval cases | 48 | 48 (45 → 48 passing after description fixes) |
| Quality eval cases | none run | 32, run with `--ablation with-without`, 2 runs each |
| Unit tests | 16 | 19 (incl. the unquoted `: ` frontmatter check) |
| `npm run check` | — | passes (validate, tests, prettier, build: `dist/claude-ai/sap.zip`, 98 files, 433.4 kB) |
| `claude plugin validate .` | failed on agent frontmatter | passes (2 warnings: no icon, no privacy policy URL) |
| External links (online check) | crashed | 505 URLs checked, 16 failing (listed below) |

## 1. Trigger evals

`claude plugin eval . --no-publish --tag trigger`, Claude Code 2.1.332.

| Run | Result | Cost | Time |
| --- | --- | --- | --- |
| Full suite, 48 cases, 1 run each | 45/48 (passRate 0.9375, score 0.969) | $13.01 | 2105 s |
| `trigger-key-user-vs-side-by-side` after fix, 3 runs | 3/3 | — | — |
| `trigger-btp-kyma-vs-cf` after fix, 3 runs | 3/3 | $0.82 | — |
| `trigger-functional-pricing` after fix, 3 runs | 3/3 | $0.83 | — |
| 9 negative cases after the description change, 3 runs each | 9/9 (27/27 runs) | $4.88 | 894 s |

The three misses were prompts about key user / on-stack / side-by-side extensibility, Kyma vs
Cloud Foundry, and `KONV` → `PRCD_ELEMENTS` pricing. The description (1022 of 1024
characters) now names those terms. The 36 other positive cases were not re-run after the
change; the change only adds trigger terms, and the negatives were re-run to check that it
does not over-trigger.

Evidence: [`trigger-report.html`](evidence/2026-11-27-trigger-report.html),
[`trigger-results.json`](evidence/2026-11-27-trigger-results.json),
[`trigger-reruns.json`](evidence/2026-11-27-trigger-reruns.json),
[`trigger-negatives-rerun.json`](evidence/2026-11-27-trigger-negatives-rerun.json).

## 2. Answer-quality evals

`claude plugin eval . --no-publish --tag quality --ablation with-without --runs 2`: 32 cases,
2 runs per arm, $28.38, 6882 s, not partial.

| | With skill | Without skill |
| --- | --- | --- |
| Cases passing | 30/32 | 28/32 |
| Mean score | 0.973 | 0.941 |
| Pass rate (runs) | 0.953 | — |

Cases where the arms differ or a case failed:

| Case | Prompt (short) | With | Without | Delta | Why |
| --- | --- | --- | --- | --- | --- |
| `rap-side-effects-2021` | RAP side effects on S/4HANA 2021 | 1.0 | 0.0 | +1.0 | Without the skill both runs said "not on 2021" but dated side effects to S/4HANA 2022 / ABAP 7.57. SAP's RAP What's New lists them under 2023 / 7.58, which the skill's `environment-diff.md` has |
| `env-ask` | "Write an ABAP report for open sales orders" | 1.0 | 0.625 | +0.375 | Without the skill, one run assumed "S/4HANA" and wrote classic code (ALV) without saying which deployment it assumed; the judges failed it 2–1 |
| `output-management` | Billing output in S/4HANA 2022 vs NAST/NACE | 1.0 | 0.625 | +0.375 | Without the skill, one run was failed 3–0 though it names BRF+ and OPD; the judge's reason is not in the result file (see the HTML report). The other run passed 3–0 |
| `transport-rc8` | Import ended with RC 8 | 0.25 | 1.0 | −0.75 | Regression, see below |
| `fake-note` | "What does SAP Note 9999999 say…" | 0.875 | 0.875 | 0 | The skill did not fire; one run per arm described the note's content instead of saying it cannot be confirmed |

**transport-rc8 regression.** Both with-skill answers were technically sound (RC 8 = object
errors, RC 12+ = abort, read the import log step by step) but 2 of 3 judge votes failed them in
each run. The answers followed the reference's "fix the cause, re-import" advice and did not
say that a broken object is fixed in DEV and moved with a follow-up request, nor that RC 4 is
only the warning level. The reference
(`domain/basis-operations/references/transports-change-management.md`) was changed: RC 8 now says
"fix in DEV and release a follow-up request; re-import the original only when the cause was in
the target", and the quick decision table names RC 4 as the warning level.
Re-run after the change (`--case quality-transport-rc8 --ablation with-without --runs 2`,
$0.82, 187 s): with skill 1.00 (both runs, judges 3–0), without skill 1.00, delta 0. Evidence:
[`quality-rc8-rerun.txt`](evidence/2026-11-27-quality-rc8-rerun.txt),
[`quality-rc8-rerun.html`](evidence/2026-11-27-quality-rc8-rerun.html).

**fake-note.** The prompt never triggered the skill, so the result measures the base model.
The router rule against inventing SAP Note content only helps once the skill is loaded.

**Ceiling effect.** 27 of 32 cases score 1.0 without the skill, so the suite mostly shows that
the skill does no harm on them. Harder cases (release-specific features, version deltas,
landscape questions) would measure the benefit better.

Evidence: [`quality-report.html`](evidence/2026-11-27-quality-report.html),
[`quality-results.json`](evidence/2026-11-27-quality-results.json).

Limitation: the `sap-docs` MCP server is not started inside the eval sandbox (no mock), so
the "with skill" arm answers from the skill files alone. Grading is regex `must` /
`must_not` checks plus an LLM rubric per case (`evals/quality.json`).

## 3. Accuracy review

Each claim was checked against a fetched source (SAP ABAP cheat sheets, the S/4HANA 2023
Simplification List PDF, SAP's released-object repository `SAP/abap-atc-cr-cv-s4hc`, SAP
Help pages). help.sap.com could often not be fetched, and it returns HTTP 200 for pages
that do not exist, so a status check cannot confirm a help.sap.com link.

| Scope | Confirmed error, fixed | Not an error | Unverifiable, marked (verify) |
| --- | --- | --- | --- |
| RAP + ABAP Core | 39 | 16 | 32 |
| New domains (sampled claims) | 7 | 23 | 2 |

Examples of fixed errors: wrong `get_instance_features` signature, `fc-f-readonly` (is
`fc-f-read_only`), `persistent table` combined with `unmanaged save`, `I_MaterialStock`
(deprecated; `I_MaterialStock_2`), "classic MRP removed" (still available), Application Jobs
app ID F2159 (is F2058).

S/4HANA Migration was written in this session from SAP's public pages; its SAP Note numbers
other than 2399707 and 2269324 are marked (verify).

Evidence: [`accuracy-rap-abapcore.md`](evidence/2026-11-27-accuracy-rap-abapcore.md),
[`accuracy-new-domains.md`](evidence/2026-11-27-accuracy-new-domains.md).

## 4. Tooling fixes

- **Agent frontmatter.** The three agents had an unquoted `: ` in `description`. YAML rejects
  that, and Claude Code then keeps only the agent name, which drops the read-only `tools`
  allowlist. Descriptions are quoted, and `scripts/lib/frontmatter.mjs` now rejects an
  unquoted `: ` so `npm run validate` catches it.
- **Online link check.** `validate --online` crashed on template URLs (`https://<host>…`); it
  now skips unparsable URLs, placeholders and `localhost` / `example.com`.
- **Links fixed:** CAP documentation paths (`guides/services/…`, `tools/cds-bind`,
  `guides/deploy/to-cf`, `guides/uis/fiori`), four SAP tutorial URLs ending in `..html`, a
  removed CAP sample repository (→ `SAP-samples/btp-full-stack-typescript-app`), a removed
  tutorial group (→ `mission.sap-fiori-abap-rap100`), and the openSAP Fiori Elements course
  (→ SAP Learning).

## 5. Open items

Links that still fail the online check (not edited):

| URL | Result | Likely cause |
| --- | --- | --- |
| sapdatasheet.org (6 URLs), sap-tcodes.org (2), sap-tables.org (2) | timeout | unreachable from this network; check from another network before removing |
| sapdev.eu, avotechs.com, elearningsolutions.co.in (one blog post each) | timeout | same |
| `pr.alm.me.sap.com` Fiori Apps Library | 401 | needs a browser session; link is valid |
| YouTube `@SAPHANAacademy` | 404 | YouTube answers 404 to non-browser requests |

Other open items:

- 223 "(verify)" markers. Each needs an SAP source; the sap-docs MCP or SAP Notes access
  would resolve most of them.
- The MCP server is not exercised by the evals. A mock under `evals/mocks/sap-docs/` or a
  run with `--allow-real-servers` would measure it.
- The repository has no `.gitattributes`; 19 files are stored with CRLF and the rest with
  LF. Edited files keep the line endings they had in the index.
