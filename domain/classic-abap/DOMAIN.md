# Classic ABAP Domain — Reports, Dynpro, Forms, Workflow, Data Load

## When to Read This File

Activate when the user mentions: `report`, `selection screen`, `PARAMETERS`, `SELECT-OPTIONS`,
`ALV`, `SALV`, `CL_SALV_TABLE`, `CL_GUI_ALV_GRID`, `REUSE_ALV_GRID_DISPLAY`, `SALV IDA`,
`CL_SALV_GUI_TABLE_IDA`, `dynpro`, `module pool`, `screen painter`, `SE51`, `PBO`, `PAI`,
`table control`, `GUI status`, `F4 help`, `search help`, `lock object`, `ENQUEUE`, `DEQUEUE`,
`update task`, `COMMIT WORK`, `PERFORM ON COMMIT`, `SAP LUW`, `SAPscript`, `Smart Forms`,
`SMARTFORMS`, `Adobe Forms`, `SFP`, `FP_JOB_OPEN`, `NACE`, `NAST`, `output management`,
`output control`, `Forms Service by Adobe`, `Business Workflow`, `SWDD`, `SWI1`, `SWIA`,
`SWU3`, `SWEL`, `work item`, `flexible workflow`, `BOR`, `BDC`, `batch input`,
`CALL TRANSACTION USING`, `SHDB`, `LSMW`, `BAPI_TRANSACTION_COMMIT`, `GUI_UPLOAD`,
`OPEN DATASET`, `AL11`, `STARTING NEW TASK`, `SPTA`, `parallel processing`.

This domain covers **classic ABAP** only: ECC and S/4HANA on-premise / private cloud
(standard ABAP, "tier 3" / classic development). **Nothing here is allowed in ABAP Cloud**
(S/4HANA Cloud Public Edition, BTP ABAP environment): no `REPORT` with selection screens, no
dynpros, no `WRITE`, no SAPscript/Smart Forms, no SWDD workflow, no `CALL TRANSACTION`, no
`OPEN DATASET`, no `COMMIT WORK`. Every reference below names the cloud alternative.

Modern language features (inline declarations, constructor expressions, ABAP SQL, Clean ABAP,
exceptions, BAdIs, ABAP Unit) are NOT repeated here — read `domain/abap-core/DOMAIN.md`.

---

## MANDATORY Rules for ALL Classic ABAP Responses

### Rule R1 — Classic Only Where It Is Allowed

Before writing classic UI/output/load code, confirm the system: ECC, S/4HANA on-premise or
private cloud. If the user is on S/4HANA Cloud Public Edition or the BTP ABAP environment,
do NOT produce reports/dynpros/Smart Forms/BDC — answer with the cloud alternative:

| Classic technique | ABAP Cloud / clean-core alternative |
|---|---|
| Report + selection screen | Application job (class implementing `IF_APJ_RT_RUN`; the older `IF_APJ_DT_EXEC_OBJECT` / `IF_APJ_RT_EXEC_OBJECT` pair is legacy and not for new development) + job catalog entry and job template, or a RAP action |
| ALV list / dynpro screen | Fiori elements app on a RAP BO (`domain/rap/DOMAIN.md`, `domain/fiori-sapui5/DOMAIN.md`) |
| SAPscript / Smart Forms / SFP in on-prem | Adobe form template via Forms Service by Adobe / output management of S/4HANA Cloud |
| SAP Business Workflow (SWDD) | Flexible workflow (S/4HANA), SAP Build Process Automation |
| BDC / LSMW | Released APIs via EML; migration cockpit (S/4HANA migration domain) |
| `OPEN DATASET`, `GUI_UPLOAD` | Application job + attachment/object store, or a RAP upload action |
| `CALL FUNCTION STARTING NEW TASK` | RAP `ASYNCHRONOUS` / business events, application jobs, background processing framework bgPF (`CL_BGMC_PROCESS_FACTORY`, operations implement `IF_BGMC_OP_SINGLE` or `IF_BGMC_OP_SINGLE_TX_UNCONTR`) |
| `COMMIT WORK` | RAP save sequence / `COMMIT ENTITIES` |

If tier is unknown, ask; if the object must survive a move to the cloud, route to
`domain/clean-core/DOMAIN.md` before coding.

### Rule R2 — Prefer SALV over REUSE_ALV_* Function Modules

`CL_SALV_TABLE` is the default for list output. `REUSE_ALV_GRID_DISPLAY` / `REUSE_ALV_LIST_DISPLAY`
(and the old `ALV Grid Control` fieldcat boilerplate) are legacy — only maintain, never create.
Use `CL_GUI_ALV_GRID` only when you need an editable grid or custom containers. On HANA with
millions of rows use SALV IDA (`CL_SALV_GUI_TABLE_IDA`). For new reports on S/4, check first
whether a Fiori elements app or a CDS-based analytical app replaces the report.

### Rule R3 — COMMIT Discipline

- One `COMMIT WORK` per logical SAP LUW, issued at the outermost level by the **caller that owns
  the transaction**; never inside a reusable method, BAPI wrapper, enhancement, user exit or BAdI.
- Never `COMMIT WORK` between a lock (`ENQUEUE_*`) and the last change it protects, unless the lock scope is intended to end there.
- After `BAPI_*` calls: check `RETURN` for type `E`/`A`/`X`; on error `BAPI_TRANSACTION_ROLLBACK`,
  on success `BAPI_TRANSACTION_COMMIT` (use `wait = abap_true` when the next step reads the result).
- `CALL FUNCTION ... IN UPDATE TASK` is only executed by `COMMIT WORK`; `ROLLBACK WORK` discards it.
- Know the implicit commits (synchronous RFC, `WAIT`, `STARTING NEW TASK`, dialog messages,
  screen change) — they split the SAP LUW; see `references/dynpro-dialog.md`.

### Rule R4 — Never BDC When a BAPI / Released API Exists

Order of preference for writing business data: (1) released API / RAP BO via EML (S/4HANA),
(2) BAPI or released function module / class, (3) IDoc inbound / standard load program,
(4) migration cockpit for one-time migration, (5) `CALL TRANSACTION USING` (BDC) only as a last
resort and documented. BDC breaks on screen changes, depends on user settings, and bypasses
nothing — it is slow and brittle. LSMW is not a target for new work (obsolete in S/4HANA).
Details in `references/data-load-batch.md`.

### Rule R5 — Authorization and Locking by Default

Every report/dynpro that reads or changes business data has an `AUTHORITY-CHECK` against a
suitable (own, custom-defined) authorization object; every update of shared data has an
enqueue/dequeue pair around the change. File access respects `S_DATASET`.

---

## Domain File Routing

| User asks about... | Read |
|---|---|
| Report structure, events, selection screen, SALV, editable ALV grid, SALV IDA | `references/alv-reports.md` |
| Module pool, PBO/PAI, screen flow, table control, GUI status, F4 help, lock objects, update task, SAP LUW | `references/dynpro-dialog.md` |
| SAPscript, Smart Forms, Adobe Forms (SFP), NACE/NAST, S/4 output management, Forms Service by Adobe | `references/forms-output.md` |
| SAP Business Workflow, SWDD, SWI1, SWEL, events, BOR vs class, flexible workflow | `references/workflow.md` |
| BDC, SHDB, LSMW, BAPI commit pattern, file upload/download, parallel processing | `references/data-load-batch.md` |

Cross-domain routing:

| User asks about... | Read |
|---|---|
| Modern syntax, ABAP SQL, exceptions, BAdIs, unit tests | `domain/abap-core/DOMAIN.md` |
| Replace a report/form/BDC with a clean-core alternative, extension style | `domain/clean-core/DOMAIN.md` |
| RAP action instead of a report; EML instead of BDC/BAPI | `domain/rap/DOMAIN.md`, `domain/rap/references/eml-patterns.md` |
| Wrapping a BAPI in a RAP BO | `domain/rap/references/bapi-wrapper.md` |
| Fiori elements as the report replacement | `domain/fiori-sapui5/DOMAIN.md` |
| MDG change-request workflow (not SWDD from scratch) | `domain/mdg/DOMAIN.md` |
| Data migration for S/4HANA conversion/new implementation | S/4HANA migration domain (migration cockpit) |

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| New code with `REUSE_ALV_GRID_DISPLAY` | Legacy FM API, hard to maintain | `CL_SALV_TABLE` |
| `COMMIT WORK` inside a class method / BAdI / user exit | Breaks the caller's LUW | Commit only at the transaction owner |
| `CALL TRANSACTION` BDC for creating orders/materials/partners | Brittle, slow, no proper error info | BAPI / released API / EML |
| BAPI called without `RETURN` evaluation or without commit | Silent data loss or partial data | Check `RETURN`, then `BAPI_TRANSACTION_COMMIT` / `_ROLLBACK` |
| `CALL FUNCTION ... IN UPDATE TASK` but no `COMMIT WORK` | Update never runs | `COMMIT WORK` at the end of the LUW |
| `ENQUEUE_*` without `DEQUEUE_*`/commit path, or ignoring `foreign_lock` | Lock leak / lost update | Check `sy-subrc`, release in all paths |
| `SELECT` in `LOOP` in a PBO module | Slow screen, repeated DB access | Read once in an initial method |
| Logic in dynpro modules (PBO/PAI) | Not testable | Thin modules delegating to a local/global class |
| `GUI_UPLOAD`/`GUI_DOWNLOAD` in a job-capable report | Fails in background | `OPEN DATASET` on application server |
| `OPEN DATASET` with a user-supplied path | Directory traversal | Logical file name (`FILE`) + `S_DATASET` check |
| LSMW project for a new S/4HANA load | Not supported as a migration tool in S/4HANA | Migration cockpit |
| Parallel `STARTING NEW TASK` without a resource check / without `WAIT` | Work-process exhaustion, lost results | `SPBT_INITIALIZE`, callback + `WAIT UNTIL` |
| Smart Form modified in the SAP namespace | Overwritten on upgrade | Copy to `Z*` form |
| Writing new SAPscript forms | Legacy | Adobe Forms (SFP) or Smart Forms for existing; S/4 output management for new |
| `WRITE:` list output for a user report | Poor UX | SALV (or Fiori) |

---

## Sources

| Topic | URL |
|---|---|
| ABAP Keyword Documentation (latest) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/index.htm |
| ABAP Platform documentation | https://help.sap.com/docs/ABAP_PLATFORM_NEW |
| SAP S/4HANA on-premise documentation | https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE |
| ABAP Cloud (what is not allowed) | https://help.sap.com/docs/abap-cloud/abap-concepts/abap-for-cloud-development |
| ABAP Cheat Sheets | https://github.com/SAP-samples/abap-cheat-sheets |
| Released ABAP classes: application jobs, bgPF (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
