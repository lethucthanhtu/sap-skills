# Transition Paths and the System Conversion Sequence

Read for: choosing between new implementation, system conversion and selective data
transition; the preparation and run of a system conversion (Maintenance Planner, checks,
SUM / DMO, follow-up); the business partner and finance steps; data migration for a new
implementation. Values marked (verify) were not confirmed against the target release's
conversion guide; check them before relying on them.

## 1. Choosing a Path

| Question | New implementation | System conversion | Selective data transition |
|---|---|---|---|
| Keeps history and custom code | no (only migrated master / open items) | yes | selected parts |
| Process redesign | full | gradual after go-live | per scope |
| Target public cloud | yes (only path) | no | no |
| Typical driver | standardize on fit-to-standard | keep processes, move fast | merge / split company codes, keep some history |
| Main tooling | Migration Cockpit | Maintenance Planner, SUM (with DMO), SI checks | partner or SAP services tooling (verify current SAP offering) |

Ask about the source release, database, Unicode status, add-ons, industry solutions and
target deployment before recommending a path.

## 2. System Conversion — Phases

```
Prepare                         Realize (technical)          Realize (application)       Post
───────────────────────────────────────────────────────────────────────────────────────────────
Maintenance Planner ──┐         SUM: uptime phases           Finance migration           Test,
SI checks             │         SUM: downtime phases         (FINS_MIG_STATUS)           cut over,
CVI → business partner├────────▶ DMO if source DB is not ───▶ follow-up activities  ────▶ hypercare
Custom code analysis  │         HANA                         from SI notes
Finance pre-checks    │         SPDD / SPAU adjustments      Silent data migration
Readiness Check       ┘                                       (runs after the upgrade)
```

### 2.1 Prepare

| Step | What it does | Tool |
|---|---|---|
| Readiness Check | Overview: relevant simplification items, add-ons, business functions, custom code, sizing hints | SAP Readiness Check (collector reports in the source, result in SAP for Me) |
| Maintenance Planner | Checks add-ons and business functions against the target, creates the stack file SUM needs | Maintenance Planner (SAP for Me / support portal) |
| Simplification item checks | Runs the checks behind each relevant simplification item, some must be resolved before SUM | report `/SDF/RC_START_CHECK` (SAP Note 2399707) |
| Business partner | Every customer and vendor needs a business partner via CVI | `CVI_COCKPIT`, synchronization cockpit `MDS_LOAD_COCKPIT`, error handling `MDS_PPO2` |
| Custom code | Find code that uses changed objects | remote ATC, see `domain/s4-migration/references/custom-code-migration.md` |
| Finance consistency | Reconcile ledgers, close periods, check asset accounting and open items before conversion | finance pre-checks from the conversion guide (verify per release) |

Prerequisites to confirm in the conversion guide for the target release: source SAP ERP 6.0
EHP level, Unicode, supported database for DMO, and the minimum SUM version.

### 2.2 Technical Conversion With SUM

- SUM performs the software update and the data model conversion; with DMO it also
  migrates a non-HANA database to SAP HANA in the same run.
- Uptime phases build the shadow system; the downtime phase switches and converts data.
  Minimize downtime with the SUM downtime-optimized options described for the SUM version.
- `SPDD` adjusts modified dictionary objects during the run; `SPAU` adjusts modified
  repository objects afterwards. Record the adjustments in transports so the next system in
  the landscape reuses them.

### 2.3 Application Follow-Up

- Finance: after SUM, run the Customizing steps of the migration to SAP S/4HANA Finance and
  monitor them in `FINS_MIG_STATUS`. The migration fills the Universal Journal (`ACDOCA`)
  from the old FI/CO/AA data.
- Follow-up activities: each relevant simplification item note lists manual steps after
  conversion (for example credit management, output, material ledger).
- Silent data migration (SDMI) classes convert remaining data after the upgrade while the
  system is in use (verify the list for the target release).

## 3. New Implementation — Data Migration

| Tool | Use |
|---|---|
| Migrate Your Data – Migration Cockpit (Fiori app) | Standard migration objects for master data and open items |
| Staging tables approach | Load data into generated staging tables (from files or ETL), then migrate |
| Direct transfer approach | Pull data from an SAP source system over RFC (on-premise / private cloud) |
| `LTMOM` (Migration Object Modeler) | Adjust or create migration objects (on-premise / private cloud) |
| `LTMC` | Older transaction for the Migration Cockpit; replaced by the Fiori app (verify the release where it was removed) |

Public Cloud: only the Fiori app with the staging-table approach and its file templates is
available; there is no `LTMOM`.

## 4. Planning Facts to Verify Before Quoting

| Fact | Where to confirm |
|---|---|
| End of mainstream and extended maintenance for SAP ERP 6.0 | SAP's maintenance strategy page / SAP Note on Business Suite 7 maintenance |
| Compatibility-scope items and their usage-right end dates | SAP Note 2269324 (compatibility scope matrix) |
| Readiness Check collector notes | SAP Readiness Check help (collector note, e.g. 2913617 (verify)) |
| Minimum EHP and database for a one-step conversion | conversion guide of the target release |
