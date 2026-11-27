# Basis & Operations Domain — Router & Rules

## When to Read This File

Activate when the user mentions: `transport`, `transport request`, `CTS`, `STMS`, `SE09`, `SE10`,
`SE01`, `import queue`, `return code 8`, `RC 12`, `tp`, `gCTS`, `abapGit`, `transport of copies`,
`Manage Software Components`, `Cloud Transport Management`, `PFCG`, `SU24`, `SU53`, `SU22`,
`STAUTHTRACE`, `ST01`, `authorization trace`, `SAP_ALL`, `SAP_NEW`, `AUTHORITY-CHECK`,
`IAM app`, `business catalog`, `business role`, `restriction type`, `SM36`, `SM37`,
`background job`, `application job`, `job catalog`, `job template`, `IF_APJ_DT_EXEC_OBJECT`,
`IF_APJ_RT_EXEC_OBJECT`, `SLG1`, `SLG0`, `BAL`, `application log`, `CL_BALI_LOG`, `ST22`,
`short dump`, `runtime error`, `SM21`, `ST05`, `SAT`, `SM50`, `SM66`, `SM59`, `RFC destination`,
`SM12`, `lock entry`, `SM13`, `update error`, `Basis`, `system monitoring`.

Basis administration of the SAP HANA database, kernel upgrades, installation and licensing is out
of scope. BTP-level operations (subaccounts, destinations, Cloud Connector) → `domain/btp/DOMAIN.md`.

---

## MANDATORY Rules for ALL Basis & Operations Responses

### Rule R1 — Identify the Environment First

The tool for the same task differs by environment. State which one you assume, or ask.

```
Task              Classic / S/4HANA on-prem / private cloud   S/4HANA Public Cloud / BTP ABAP Environment
Transport         SE09 / SE10, STMS, tp                       Manage Software Components (gCTS), Cloud Transport Mgmt
Authorization     PFCG + SU24 + SU53                          IAM app → business catalog → business role
Background job    SM36 / SM37                                 Application Jobs app + job catalog + job template
Application log   SLG1, BAL_* function modules                Application Logs app, CL_BALI_LOG
Short dump        ST22                                        ABAP Runtime Errors app, ADT feed reader
```

If the user does not say which environment, ask before answering. Never give a SAP GUI
transaction as the only answer for a public cloud question.

### Rule R2 — Read the Evidence Before Acting

Diagnose first: transport log, return code, short dump, system log, trace. Do not recommend
deleting locks, update records or queue entries, re-importing, or restarting anything before the
cause is known. Return code 4 is a warning that still needs a read of the log; return code 8 and
above means the import failed for some or all objects (see `references/transports-change-management.md`).

### Rule R3 — Least Privilege; No SAP_ALL / SAP_NEW in Production

Never recommend `SAP_ALL` or `SAP_NEW` for users in a production system. Find the missing
authorization with SU53 or an authorization trace and fix the PFCG role (or the IAM business
role in ABAP Cloud). `SAP_NEW` is only a temporary bridge during an upgrade (SU25), and only in
non-production or for a short, controlled window. Details in `references/authorizations-security.md`.

### Rule R4 — Changes Flow Through Transports

No direct changes in production: development in DEV, test in QA, import to PRD through the
transport route. Emergency changes need the system-change option and a documented approval, and
are transported back. Use transport of copies for a test import, never to bypass the route.

### Rule R5 — Background Work and Logging by Environment

Classic systems: SM36/SM37 jobs with an ABAP report, messages in an application log (SLG1) with
a defined object/subobject. ABAP Cloud: an application job class implementing
`IF_APJ_DT_EXEC_OBJECT` and `IF_APJ_RT_EXEC_OBJECT`, plus a catalog entry and template, and
logging with `CL_BALI_LOG`. Do not write personal data or full payloads into logs.
Details in `references/background-jobs-logging.md`.

---

## Domain File Routing

| User asks about... | Read file |
|---|---|
| CTS, STMS, SE09/SE10, transport return codes, import queue, gCTS, abapGit, transport of copies | `references/transports-change-management.md` |
| PFCG roles, SU24, SU53, STAUTHTRACE / ST01, `AUTHORITY-CHECK`, IAM apps, business catalogs and roles | `references/authorizations-security.md` |
| SM36/SM37, application jobs framework, job catalog and template, SLG1, `CL_BALI_LOG` | `references/background-jobs-logging.md` |
| ST22, SM21, ST05, SAT, SM50/SM66, SM59, SM12, SM13, "symptom → T-code" table | `references/monitoring-troubleshooting.md` |

**Cross-domain routing:**
- RAP authorization (`authorization master`, `get_instance_authorizations`) → `domain/rap/references/authorization.md`
- ABAP Cloud rules, released classes (`cl_bali_log`, jobs) → `domain/clean-core/DOMAIN.md`
- ABAP syntax, exceptions, unit tests → `domain/abap-core/DOMAIN.md`
- BTP destinations, Cloud Connector, CI/CD and Cloud Transport Management → `domain/btp/DOMAIN.md`
- CDS access control (DCL) → `domain/cds/DOMAIN.md`
- Calling remote systems from Integration Suite → `domain/integration-suite/DOMAIN.md`

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| `SAP_ALL` / `SAP_NEW` given to fix an authorization error | Full access in production, audit finding | SU53 / STAUTHTRACE, then adjust the role |
| Ignoring RC 4 as "just a warning" | Deletions, missing dependencies, generation problems go unnoticed | Read the import log, decide per message |
| Re-importing after RC 8 without reading the log | Same failure, extra dependencies broken | Fix the root cause (activation, missing object), then re-import |
| Importing a request out of order | Older version overwrites newer one | Keep the queue order, or check object versions first |
| Deleting SM12 locks or SM13 records "to clear the error" | Data inconsistency | Find the owner and the update module first |
| Manual change of a role in PRD | Role differs from DEV, lost on next transport | Change in DEV, transport |
| SM36 / `SUBMIT` / `WRITE` list in an ABAP Cloud answer | Not available there | Application job class + `CL_BALI_LOG` |
| `BAL_LOG_CREATE` in ABAP Cloud code | Not released | `CL_BALI_LOG=>CREATE_WITH_HEADER` |
| ST05 / authorization trace left running | Performance cost, huge trace files | Deactivate right after the test |
| Generic `AUTHORITY-CHECK` object without field values | Check passes too widely or fails unpredictably | Check with the actual field values (ACTVT etc.) |
| Personal data written into application logs | Data protection issue | Log IDs and statuses only |

---

## Sources

| Topic | URL |
|---|---|
| Application jobs sample (job class, catalog, template) | https://github.com/SAP-samples/abap-platform-application-jobs |
| Application logs and jobs in ABAP Cloud | https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-sap/create-application-logs-and-attach-it-to-application-job-in-abap-cloud/ba-p/13574237 |
| Authorization model and IAM app in BTP ABAP Environment | https://developers.sap.com/tutorials/abap-environment-authorization |
| gCTS in BTP ABAP Environment | https://developers.sap.com/tutorials/abap-environment-branch/ |
| `AUTHORITY-CHECK` in ABAP Cloud | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/ABAPAUTHORITY-CHECK.html |
| Released ABAP classes (cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
