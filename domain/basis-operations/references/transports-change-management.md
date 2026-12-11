# Transports & Change Management

Read for: CTS / CTS+, STMS, SE09 / SE10 / SE01, request and task types, transport return codes
(RC 0 / 4 / 8 / 12), import queue problems, gCTS, abapGit, transport of copies, Manage Software
Components and Cloud Transport Management in ABAP Cloud.

---

## 1. Landscape and Objects

```
DEV (client with development)  →  QA / TEST  →  PRD          (transport route, defined in STMS)
Request   = container of objects, released and exported to the file system (cofiles + data)
Task      = a user's part of a request; release all tasks, then the request
```

| Item | Meaning |
|---|---|
| Workbench request | Repository objects (programs, classes, DDIC, CDS). Cross-client |
| Customizing request | Client-specific customizing (SPRO). Client-dependent |
| Transport of copies | Copy of objects into a new request for transport; original tasks stay open (section 5) |
| Relocation | Moves objects between packages/systems with a changed original system |
| Domain controller | The system that owns the TMS configuration (STMS) |
| `/usr/sap/trans` | Transport directory: `cofiles`, `data`, `buffer`, `log` |

| T-code | Use |
|---|---|
| SE09 / SE10 | Transport Organizer (workbench / customizing and transports of copies) |
| SE01 | Transport Organizer (extended view, create, search, request types) |
| STMS | Transport Management System: routes, import queues, import history, alerts |
| STMS_IMPORT | Import overview (queue per system) |
| SE03 | Search for objects in requests, change object lock/original system |
| SCC1 | Copy a customizing request into the current client |

Typical flow: create a request on the first change (or in SE09), release tasks, release the
request (export), it appears in the import queue of the next system in STMS, import with the
right options, check the import log and the return code.

---

## 2. Transport Return Codes (RC) and How to Read Them

The return code is the highest severity of the steps of one import (export, add to buffer,
import, generation, post-processing). Always open the log in STMS (Import History or the log
icon) and read the step that carries the highest code.

| RC | Meaning | What to do |
|---|---|---|
| 0 | Successful | Nothing, spot-check the objects if they were critical |
| 4 | Warning: import finished, but something is special (for example deletion of an object, a table conversion, an object that was already newer, a generation warning) | Read the log. Usually acceptable, but production surprises hide here |
| 6 | Post-processing required (for example documentation objects that were not saved in active form) | Do the follow-up step named in the log |
| 8 | Error: individual objects failed (activation or syntax error, missing dependency, DDIC activation, method execution error, program generation) | Open the log, find the first error. If the object itself is wrong (syntax, activation), fix it in DEV and release a follow-up request; re-import the original only when the cause was in the target (missing predecessor request, inactive object there) |
| 12 | Import aborted: serious error, normally not caused by the content of the request (missing or corrupt file, wrong permissions, database or `tp` problem, import stopped) | Check `tp` and OS logs, the data/cofile in `/usr/sap/trans`, authorizations of `<sid>adm`, then re-import |
| 16 and higher | `tp` terminated (internal `tp` error or other fatal problem; a general error normally gives a code above 200) | Escalate to the Basis team, check SM21 and the dev_w* trace |

Additional rules from the SAP `tp` return code documentation and SAP community sources:
- `tp` may add a multiple of 100 to the code (for example 1204); the last two digits are the
  real severity, so 1204 behaves like a warning.
- Codes above 200 point to a general `tp` problem (cannot reach the database, wrong
  configuration), not to the request content.
- 8000 means the request could not be marked for import (write problem at OS level).
- The same code can mean different things in different steps (for example generation `G`
  versus activation `A` versus `R3trans`); read the step name before drawing conclusions.

Reading the log: find the first line with `ERROR` or the highest-numbered step; the later errors
are usually follow-up errors. Typical root causes:
- Missing predecessor: table content transported before the table, class before its interface.
- Inactive objects in the target: activate manually (SE80 / SE24 / SE11) or transport the dependency.
- Version conflict: a newer version already exists in the target (order of the import).
- Authorization or lock problem of the transport user (`ADMIN` / `DDIC` / `TMSADM` in client 000).

---

## 3. Import Queue Issues

| Symptom | Likely cause | Action |
|---|---|---|
| Request missing in the queue | Not released, wrong target, queue not refreshed | Check release in SE09; STMS: refresh the queue (F5) or *Extras → Other Requests → Add* |
| Queue shows "import all" disabled / queue locked | Import running or `tp` lock left over | Check SM50/SM37 for the import job; do not clear locks before the process is gone |
| Import is stuck / long running | Generation, table conversion (large tables), DB lock | SM50 and SM12, ST22, tp log |
| Request imported in wrong order | Selective import of a dependent request | Import the predecessors, or re-import the correct order |
| "Request is not in the buffer / does not exist" | Cofile or data file missing in `/usr/sap/trans` | Copy the files from the source system, add to buffer again |
| TMS communication error between systems | RFC destination `TMSADM@<domain>` broken | STMS → *System Overview → Check*, SM59 (see `references/monitoring-troubleshooting.md`) |
| Import ends RC 8 only on one system | Missing objects or different release/support package | Compare SAP_BASIS / component level, import the missing support package or note |

Import options (STMS, Import Request dialog):
- *Leave Transport Request in Queue for Later Import*: for staged imports into several clients.
- *Overwrite Originals* / *Overwrite Objects in Unconfirmed Repairs*: only when you understand the repair.
- *Ignore Non-Permitted Transport Type* / *Ignore Predecessor Relations*: use only with a reason; it breaks the order guarantee.

Never import into production out of hours without a documented approval and a rollback idea.

---

## 4. gCTS and abapGit

### gCTS (Git-enabled CTS)

- gCTS stores the repository content in a Git repository and transports by commit / pull instead of
  file export. Each software component maps 1:1 to a repository.
- BTP ABAP Environment / S/4HANA Cloud: use the **Manage Software Components** Fiori app to
  create, clone and pull a software component. Releasing a transport request commits and pushes to
  the repository; the receiving system pulls (or Cloud Transport Management triggers the import).
- Bring your own Git (BYOG) lets you connect your own GitHub / GitLab repositories; changes made
  directly in the remote repository are not imported into the system (as documented in the SAP
  tutorial, verify for your release).
- gCTS is also available in on-premise S/4HANA releases (configuration in transaction `GCTS` /
  `GCTS_MAINTAIN`, verify the exact T-codes for your release).

### abapGit

- Open-source Git client for ABAP (https://abapgit.org). Use it to import or export code and
  objects: migration from on-prem to cloud, backups, sharing code between systems, publishing
  open-source projects.
- It is not a transport mechanism for a regulated landscape: no CTS route, no import queue, no
  approval workflow. Use CTS or gCTS between DEV, QA and PRD.
- Stay inside released APIs when a repository will be pulled into an ABAP Cloud system.

---

## 5. Transport of Copies

- Create in SE09 / SE01: request type *Transport of Copies*, give the target system.
- Include objects (menu *Request/Task → Object List → Include Objects*), release it.
- The objects are copied; the original tasks stay open and objects stay locked in their
  development request. Good for a test import into QA without releasing the development request.
- On import of a copy, the objects are not overwritten as originals; the next regular transport
  of the same objects to the same system still has to arrive in the correct order.
- Never use a transport of copies to push a change into PRD past the route; the audit trail then
  does not match the real release.
- In ABAP Cloud development there is no SE09; use the transport request in ADT and the Manage
  Software Components app; "copy" scenarios there are done through the software component and
  branch handling (verify).

---

## 6. Quick Decision Table

| Question | Answer |
|---|---|
| Is RC 4 a failure? | No, but read the log |
| RC 8 after import | Errors, not a warning (RC 4 is the warning level). Open the log, find the first error, fix in DEV and transport the fix in a follow-up request |
| RC 12 | Environmental/tool error: tp, OS, files, authorizations |
| I need to test objects in QA before release | Transport of copies |
| I need to move code between unrelated systems | abapGit |
| I need Git-based transports in the cloud | gCTS via Manage Software Components, cTMS for the landscape |

---

## Sources

| Topic | URL |
|---|---|
| tp return codes explained | https://buddysap.com/meaning-of-the-return-codes-in-stms/ |
| SAP transport errors and return codes 4, 8, 12 | https://www.basisadmin.com/blog/sap-transport-errors-return-codes |
| Common transport errors (SAP Community) | https://community.sap.com/t5/technology-q-a/common-transport-errors/qaq-p/1589344 |
| Transport ABAP objects using gCTS (SAP tutorial) | https://developers.sap.com/tutorials/abap-environment-branch/ |
| BYOG with gCTS | https://developers.sap.com/tutorials/abap-environment-gcts-byog.html |
| gCTS on public cloud / BTP ABAP Environment | https://community.sap.com/t5/technology-blog-posts-by-sap/sap-gcts-on-public-cloud-btp-abap-environment-complete-setup-guide/ba-p/14418371 |
| abapGit | https://abapgit.org |
| Cloud Transport Management for BTP ABAP Environment | https://sapextensibility101.com/enable-cloud-transportation-management-service-for-btp-abap-environment/ |
