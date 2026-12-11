# Custom Code Migration to S/4HANA

Read for: scoping custom code with usage data, running the S/4HANA readiness checks with
remote ATC, the Custom Code Migration app, SPDD / SPAU, and the most common findings and
their fixes. This file covers the move from ECC to S/4HANA. Moving code toward ABAP Cloud
(tier model, released APIs, wrappers) is in
`domain/clean-core/references/wrappers-migration.md`. Values marked (verify) were not
confirmed against current SAP documentation.

## 1. Process

```
1. Scope        SCMON / SUSG usage data ─▶ list of used and unused custom objects
2. Clean up     decommission unused code (delete or archive in a transport)
3. Analyze      remote ATC, check variant S4HANA_READINESS_<release>
4. Adapt        fix mandatory findings (functional and data model), then SPDD / SPAU after SUM
5. Optimize     optional: performance (HANA), modern syntax, ABAP Cloud readiness
```

SAP's custom code recommendations are collected in SAP Note 2190420. The check content
(simplification database) comes from SAP Note 2241080 and must match the target release.

## 2. Usage Data

| Tool | What it records | Where |
|---|---|---|
| `SCMON` (ABAP Call Monitor) | Which custom objects run in production and who calls them | production system, run for months to cover period-end and year-end |
| `SUSG` (usage data aggregation) | Aggregates SCMON data so it can be exported to the analysis system | production system |
| Custom Code Migration app | Combines usage data and ATC findings, supports scoping and decommissioning | SAP BTP ABAP environment or S/4HANA 1809 and later |

Usage data covers only code that ran while monitoring was on; confirm rarely used programs
(year-end, audit) with the business before deleting them.

## 3. Remote ATC Checks

- Set up a central check system (a current S/4HANA or SAP BTP ABAP environment) with an RFC
  connection to each system to check. The checked system needs only the RFC stubs from the
  notes listed in the setup note (SAP Note 2436688, recommended notes for the S/4HANA custom code checks).
- Use the check variant `S4HANA_READINESS_<release>` that matches the target release, for
  example `S4HANA_READINESS_2023`; SAP Note 2485726 has the release information.
- Findings point to the simplification item note. Many have ADT quick fixes (for example
  missing `ORDER BY` before `READ TABLE ... BINARY SEARCH` on HANA, field length extensions).

Typical finding categories:

| Category | Example | Fix |
|---|---|---|
| Removed or changed data model | `SELECT` on `KONV`, `VBUK`, `MKPF`/`MSEG` writes | Read via the new tables or compatibility views; never write to compatibility views |
| Field length extension | Material number 18 → 40 characters (`MATNR`) | Use the dictionary type, not `C(18)`; fix offset/length access and concatenations |
| Changed functionality | Credit management, output, BP replacing customer/vendor transactions | Move to the successor (FSCM credit management, BP transaction, new APIs) |
| HANA-specific | Code that relies on implicit sort order of `SELECT` | Add `ORDER BY` or sort explicitly |
| Native SQL / DB hints | Database-specific hints or native SQL for the old database | Remove or rewrite for HANA |

## 4. SPDD and SPAU

| Transaction | When | Objects |
|---|---|---|
| `SPDD` | During SUM, before activation of the new dictionary | Modified dictionary objects (tables, data elements, domains) |
| `SPAU` | After SUM | Modified programs, function modules, screens, notes, enhancements |
| `SPAU_ENH` | After SUM | Enhancement implementations |

Decide per modification: return to standard (preferred when SAP now covers it) or keep the
change. Assign the adjustments to transports so the conversion of QA and PRD reuses them.

## 5. Questions to Ask the User

- Target release and whether the target is on-premise or private cloud.
- Whether a central check system exists and which ATC check content it has.
- How long usage monitoring has run in production.
- Whether the goal stops at "runs on S/4HANA" or continues to clean core / ABAP Cloud.
