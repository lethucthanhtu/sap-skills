# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `sap-researcher` may use a private `sap-corpus` MCP server when one is connected, and the
  research workflow says to search it first for training-material questions. The server is
  not part of this repository; without it the tool glob matches nothing.

### Changed

- README: the claude.ai install now links the `sap.zip` asset of the latest GitHub release;
  building from source stays as the alternative.

## [1.0.0] - 2026-12-12

### Added

- Claude Code plugin packaging: `.claude-plugin/plugin.json` (skill `sap` loaded from the
  repository root) and `.claude-plugin/marketplace.json` (marketplace `sap-skills`).
- Subagents `sap-researcher`, `abap-reviewer` and `sap-architect` (read-only tool allowlists).
- Command `/sap:research` for a sourced answer to one SAP question.
- `claude-ai/project-instructions.md` for claude.ai Projects.
- Domains CDS, OData, Clean Core, MDG, BTP, Fiori / SAPUI5, CAP, HANA / SQLScript and
  Integration Suite, alongside ABAP Core and RAP.
- Domains Classic ABAP (ALV, dynpro, forms and output, workflow, batch input and data
  load), Functional (FI/CO, SD, MM, Business Partner and PP), Basis & Operations
  (transports, authorizations, jobs and logs, monitoring), Analytics (embedded analytics,
  extraction to BW / Datasphere, SAC) and S/4HANA Migration.
- Integration Suite references (iFlow design, Groovy, API Management and events,
  on-premise IDoc/RFC/proxy); MDG data model / UI and BRF+ validations; HANA Cloud / HDI;
  BTP ABAP environment; CAP remote services and messaging; modern UI5 tooling.
- MCP server `sap-docs` in `.mcp.json` (public, read-only documentation search), plus a
  README list of opt-in SAP MCP servers with their risks.
- Answer-quality evals: `evals/quality.json` → `evals/quality/*/case.yaml`, run with
  `npm run evals:quality` (`--ablation with-without`); eval report in `docs/reports/`.
- Zero-dependency tooling (Node.js ≥ 22): `npm run validate` (frontmatter, routing and
  orphan checks for `SKILL.md` → `DOMAIN.md` → `references/`, agents, manifests, links,
  secrets, token budget), `npm run build` (deterministic `dist/claude-ai/sap.zip`),
  `npm run evals:gen` / `evals:run` (48 trigger cases for `claude plugin eval`), unit tests.
- Prettier configuration and `npm run format:check`; `npm run check` runs the full gate.
- GitHub Actions workflow running validate, tests, format check, build and
  `claude plugin validate .` on `main` and `latest`.
- `THIRD_PARTY_NOTICES.md` crediting the MIT-licensed projects that topic outlines were
  adapted from.

### Changed

- `SKILL.md` is now a single router skill named `sap` that routes to
  `domain/<name>/DOMAIN.md`; the RAP release table follows the RAP BDL feature table in the
  ABAP keyword documentation (unmanaged 7.53, managed 7.54, draft 7.55, `strict` 7.56,
  `strict(2)` and business events 7.57, side effects 7.58).
- Cross-domain links use full `domain/<name>/references/…` paths.
- README rewritten for the plugin and claude.ai install paths and the new layout.
- ABAP Core and RAP references translated to English (they mixed Vietnamese and English).

### Fixed

- `AUTHORITY-CHECK OBJECT` and CDS table functions are documented as allowed in ABAP Cloud
  (they were listed as forbidden).
- BAdI reference links pointed to clean-core files under an outdated path.
- The skill did not trigger on key user, on-stack or side-by-side extensibility questions
  (found by the trigger evals); the description now names those terms.
- The same applied to Kyma vs Cloud Foundry and to `KONV` / `PRCD_ELEMENTS` pricing questions;
  the description now names those terms too.
- Agent frontmatter did not parse as YAML (unquoted `: ` in `description`), so Claude Code
  dropped every field except the name, including the read-only `tools` allowlist. The
  descriptions are quoted, and `npm run validate` now rejects an unquoted `: ` in a value.
- `npm run validate -- --online` crashed on URLs with placeholders; it now skips them and
  `localhost`. Dead links fixed: CAP documentation paths, SAP tutorial URLs ending in
  `..html`, a removed CAP sample repository and a removed tutorial group.
- Transport RC 8 guidance said to re-import after a fix; it now says to fix a broken object in
  DEV and move it with a follow-up request (found by the quality evals).
- Accuracy fixes across RAP, ABAP, Integration Suite, S/4HANA migration, functional and
  platform references (release mapping, SAP Note numbers, API names, dates). The README
  claude.ai download now points to the `main` source zip and the build step instead of dead
  CDN links.

[Unreleased]: https://github.com/lethucthanhtu/sap-skills/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/lethucthanhtu/sap-skills/releases/tag/v1.0.0
