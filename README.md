# SAP skills for Claude

> One environment-aware **SAP skill** plus three subagents and a research command, usable in
> **Claude Code** (plugin marketplace) and on **claude.ai** (skill zip + Project instructions).
>
> The skill establishes the target environment first (ECC, S/4HANA on-premise, S/4HANA Cloud
> Public Edition, BTP ABAP environment), verifies release-specific facts instead of recalling
> them, and cites its sources.

---

## Table of contents

- [What is included](#what-is-included)
- [Domains](#domains)
- [Folder structure](#folder-structure)
- [Install in Claude Code](#install-in-claude-code)
- [Install on claude.ai](#install-on-claudeai)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

---

## What is included

| Piece | Where | What it does |
|---|---|---|
| Skill `sap` | `SKILL.md` | Router and core rules (namespace, environment, verify-don't-recall, sources, answer format, anti-pattern guard) |
| Domains | `domain/<name>/DOMAIN.md` + `references/` | Per-domain rules, routing and deep references, read on demand |
| Root references | `references/` | Research workflow, environment matrix, anti-patterns, resources |
| Agent `sap-researcher` | `agents/sap-researcher.md` | Verifies release, API and availability questions against official sources |
| Agent `abap-reviewer` | `agents/abap-reviewer.md` | Reviews ABAP / CDS / RAP code for the target environment |
| Agent `sap-architect` | `agents/sap-architect.md` | Chooses extension and integration options under clean-core rules |
| Command `/sap:research` | `commands/research.md` | Runs a sourced research answer for one SAP question |
| claude.ai instructions | `claude-ai/project-instructions.md` | Paste into a claude.ai Project (agents and commands do not exist there) |

## Domains

| Domain | Status | References |
|---|---|---|
| ABAP Core | ✅ | modern syntax, clean ABAP, ABAP SQL, exceptions, ABAP Unit, BAdIs |
| Classic ABAP | ✅ | reports and ALV, dynpro and dialog, BDC and batch input, forms and output, workflow |
| CDS | ✅ | entity types, metadata extensions, parameters/aggregation, table functions/hierarchies, virtual elements, testing |
| RAP | ✅ | managed, unmanaged, draft, actions/validations, EML, authorization, events, performance, testing, BAPI wrappers, extension, environment differences |
| OData | ✅ | `$apply`/`$batch`/delta, deep insert, draft protocol, errors/headers, ETag/actions |
| Clean Core | ✅ | ABAP Cloud rules, extension options, released classes, wrappers/migration |
| S/4HANA Migration | ✅ | conversion paths, custom code migration, simplification items |
| Functional | ✅ | FI/CO, SD, MM, Business Partner and PP tables, APIs and ECC vs S/4HANA changes |
| Basis & Operations | ✅ | transports, authorizations, jobs, dumps and monitoring |
| Analytics | ✅ | embedded analytics and analytical queries, extraction to BW / Datasphere, SAC |
| MDG | ✅ | concepts, tasks and design, data model and UI, BRF+ validations and derivations |
| BTP | ✅ | accounts/runtimes, connectivity/security, deploy/integration, ABAP environment |
| Fiori / SAPUI5 | ✅ | UI annotations, deploy/launchpad, freestyle/tooling, modern UI5 tooling |
| CAP | ✅ | models/handlers, auth/capabilities, remote services/messaging |
| HANA / SQLScript | ✅ | SQLScript/AMDP, calculation views/performance, HANA Cloud/HDI |
| Integration Suite | ✅ | iFlows and adapters, Groovy scripting, API Management and events, IDoc/RFC/proxy on-premise integration |

## Folder structure

```text
sap-skills/
├── SKILL.md                      # skill "sap": router + core rules
├── references/                   # cross-domain references
├── domain/
│   └── <name>/
│       ├── DOMAIN.md             # domain rules + routing
│       └── references/*.md       # deep references
├── agents/                       # Claude Code subagents
├── commands/research.md          # /sap:research
├── claude-ai/project-instructions.md
├── .claude-plugin/               # plugin.json + marketplace.json
├── .mcp.json                     # sap-docs MCP server
├── evals/triggers.json           # trigger eval source → evals/triggers/*/case.yaml
├── evals/quality.json            # answer-quality eval source → evals/quality/*/case.yaml
├── docs/reports/                 # eval reports with evidence
├── scripts/                      # validate, build, gen-evals (Node ≥ 22, no dependencies)
└── tests/
```

---

## Install in Claude Code

```text
/plugin marketplace add lethucthanhtu/sap-skills
/plugin install sap@sap-skills
```

Or in one step (the form `claude plugin validate .` suggests):

```text
/plugin install sap --marketplace lethucthanhtu/sap-skills
```

The skill triggers automatically on SAP prompts, or explicitly with `/sap`. The agents are
available as `sap-researcher`, `abap-reviewer` and `sap-architect`; the command is
`/sap:research <question>`.

### MCP servers

The plugin ships one MCP server in `.mcp.json`:

| Server | Transport | Credentials | Writes to SAP | Tools the skill uses |
|---|---|---|---|---|
| `sap-docs` ([marianfoo/mcp-sap-docs](https://github.com/marianfoo/mcp-sap-docs), Apache-2.0) | remote HTTP | none | no | `search`, `fetch`, `abap_feature_matrix`, `sap_get_object_details`, `sap_community_search` |

It is a public community endpoint. Your search queries are sent to it, so do not put customer
data or credentials in a prompt that the skill may forward. To keep queries on your own
machine, run its container (`ghcr.io/marianfoo/mcp-sap-docs`) and point the URL at it, or
disable the server with `/mcp`.

The servers below are opt-in. They are not shipped because each needs local tooling,
credentials or a live system, or can change objects. Add the ones you need to your own
`.mcp.json`.

| Server | Publisher | Needs | Risk |
|---|---|---|---|
| `@cap-js/mcp-server` (`npx -y @cap-js/mcp-server`) | SAP | Node, a CAP project | low: read-only CDS model and docs search |
| `@ui5/mcp-server` (`npx -y @ui5/mcp-server`) | SAP | Node | low: API reference and linter; it can also scaffold apps |
| `@sap-ux/fiori-mcp-server` | SAP | Node, optional SAP system connection | medium: generates and modifies Fiori apps |
| `@sap/mdk-mcp-server` | SAP | `cf login` | high: can deploy to SAP Mobile Services |
| ADT MCP server (ADT for VS Code / Eclipse, Joule for Developers) | SAP | live ADT session, AI Units | high: creates and activates objects, applies ATC fixes |
| `mario-andreschak/mcp-abap-adt` | community, MIT | SAP user and password | medium: read-only, but `GetTableContents` can read business data |
| `fr0ster/mcp-abap-adt` | community, AGPL-3.0 | SAP credentials or service key | high: creates, changes, deletes and activates objects |

Connect a server that holds live-system credentials only to a sandbox or development client
with a least-privilege user.

## Install on claude.ai

1. Download **[`sap.zip`](https://github.com/lethucthanhtu/sap-skills/releases/latest/download/sap.zip)**
   from the latest release. To build it yourself instead, clone the repo and run
   `npm run build` (Node.js 22+) → `dist/claude-ai/sap.zip`.
2. On [claude.ai](https://claude.ai), open **Customize → Skills**, click **+ → Create skill →
   Upload files**, and upload `sap.zip`.
3. Optional, recommended: create a **Project** and paste
   `claude-ai/project-instructions.md` into its instructions.

The skill activates on SAP keywords, or explicitly with `/sap`.

---

## Development

Requires Node.js 22 or later; there are no runtime dependencies.

| Command | What it does |
|---|---|
| `npm run validate` | Lints `SKILL.md`, every `DOMAIN.md` and reference (routing, orphans, dangling paths), agents, commands, manifests, links, secrets and generated eval cases; prints the token budget |
| `npm run validate:online` | Same, plus checks that external URLs respond |
| `npm test` | Unit tests for the tooling |
| `npm run format:check` | Prettier check for scripts, tests and JSON/YAML (`npm run format` to fix) |
| `npm run build` | Builds `dist/claude-ai/sap.zip` and copies the project instructions |
| `npm run evals:gen` | Regenerates `evals/triggers/*/case.yaml` and `evals/quality/*/case.yaml` from their JSON sources |
| `npm run evals:run` | Runs the trigger evals with `claude plugin eval` (uses your Claude credential) |
| `npm run evals:quality` | Runs the answer-quality evals with and without the skill (`--ablation with-without`) and reports the delta |
| `npm run check` | validate + test + format check + build (what CI runs, plus `claude plugin validate .`) |

Rules for content changes:

- Every file in `domain/<name>/references/` must be routed from its `DOMAIN.md`; every
  `DOMAIN.md` must be routed from `SKILL.md`; every root reference must be routed from
  `SKILL.md`. `npm run validate` enforces this.
- Cross-domain links use the full path (`domain/clean-core/references/released-classes.md`).
- Release-specific facts cite the ABAP keyword documentation or SAP Help for that release.
- No customer, employer-internal or system-specific data: this repository is public.

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm run check` and add an
entry under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md).

## License

**GPL-3.0** — see [LICENSE](LICENSE). Parts of the topic outlines are adapted from MIT-licensed
projects; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
