# Monitoring & Troubleshooting

Read for: ST22 runtime errors / short dumps, SM21 system log, ST05 SQL / RFC / buffer trace,
SAT runtime analysis, SM50 / SM66 work process monitoring, SM59 RFC destinations, SM12 lock
entries, SM13 update errors, the symptom-to-tool decision table, and the ABAP Cloud equivalents.

---

## 1. Symptom → T-code / Fiori App

| Symptom | Classic / S/4 on-prem | ABAP Cloud (Fiori / ADT) | First action |
|---|---|---|---|
| Short dump / "Runtime error" message | **ST22** | ABAP Runtime Errors app (F7770), ADT feed reader | Filter by user and time; read error key and "where terminated" |
| Transaction or job "runs forever" | **SM50** (local), **SM66** (global) | Application Jobs app (F1240) for jobs | Find the work process: action, table, runtime; do not kill before checking SM12 |
| Slow database access | **ST05** (SQL trace) | ADT ABAP performance trace (SQL trace), SQL Trace Analysis app | Trace one user and one run, then Explain the most expensive statement |
| Slow ABAP code, SQL is fast | **SAT** | ADT ABAP profiling | Measure, read Hit List by net time |
| Work process died, server hiccup | **SM21** (and `dev_w*` trace in ST11) | BTP-level logging, not on the ABAP side (verify) | Read the system log around the time stamp |
| RFC / HTTP call to another system fails | **SM59** (Connection Test, Authorization Test) | Communication Arrangement, Communication System (Fiori) | Test the connection first, then the user and authorizations (`S_RFC`) |
| "Locked by user X" | **SM12** | Not available to customers (verify) | Check whether the owner is still active before touching the lock |
| Dialog ended OK but data not saved | **SM13** (update records), ST22 | ABAP Runtime Errors app | Look for records in status Error; read the matching dump |
| "No authorization" | **SU53**, **STAUTHTRACE** | Business role / IAM app check | `references/authorizations-security.md` |
| Import ended RC 8 / 12 | **STMS** import log | Manage Software Components, Cloud Transport Mgmt | `references/transports-change-management.md` |
| Background job cancelled | **SM37** | Application Jobs app (F1240) | `references/background-jobs-logging.md` |
| Application message trail | **SLG1** | Application Logs app (F1487) | `references/background-jobs-logging.md` |

Fiori app IDs are from SAP Community search results; confirm them in the Fiori apps reference
library for the release in use.

---

## 2. ST22 — Runtime Errors (Short Dumps)

ST22 lists the dumps of the selected user and date. Read the dump top-down:

1. **Runtime error** key and exception class (for example `TIME_OUT`, `CX_SY_ZERODIVIDE`).
2. **What happened** and **Error analysis**: plain-language cause, often with the exception text.
3. **Information on where terminated**: program, include, line, and the source extract with
   the failing statement marked.
4. **Active calls / events**: the call stack. The first line is where it stopped; follow it down
   to the code that started the call.
5. **Contents of system fields and variables**: `sy-subrc`, values at the time of the dump.

| Runtime error | Usual cause | Direction |
|---|---|---|
| `TIME_OUT` | Dialog step longer than `rdisp/max_wprun_time` | Optimize the SQL or loop; move heavy work to a background or application job |
| `TSV_TNEW_PAGE_ALLOC_FAILED`, `SYSTEM_NO_MORE_PAGING` | Memory exhausted by a large internal table | Package the data (`UP TO`, cursor / `FETCH NEXT`), reduce the selection |
| `OBJECTS_OBJREF_NOT_ASSIGNED` | Method call on an initial reference | Check object creation and factory results |
| `ASSIGN_CASTING_ILLEGAL_CAST`, `CONVT_*` | Wrong type or conversion | Fix the type or check the input first |
| `RFC_*` / communication errors | Remote system or destination problem | SM59 and SM21 |

Share the dump with the developer: user, time, program and the "where terminated" excerpt.
Do not copy variable contents that hold personal data into tickets.

---

## 3. SM21 — System Log

SM21 shows kernel and system events: work process restarts, database and communication errors,
security-relevant messages.

- Set the date and time window around the incident and choose the right application server;
  the log is per server.
- Read red entries first. Open an entry for the message text, work process number and user.
- If a work process died, check the trace file `dev_w<n>` of that process (ST11 or OS work
  directory) and ST22 for a matching dump.
- Correlate a time stamp with SM50, ST22 and SM13 before concluding.

---

## 4. ST05 — Performance Trace

1. Open ST05, select the trace types (SQL, enqueue, RFC, buffer).
2. Activate the trace with a **user filter**. Never trace all users in production.
3. The user runs the scenario once.
4. **Deactivate the trace immediately.**
5. Display the trace; sort by duration; check identical selects, large row counts, and statements
   without an index.
6. Use *Explain* for the worst statement: index range scan versus full table scan, and whether
   conversions or functions on columns prevent index use.
7. Change code or index, then repeat with the same scenario to prove the improvement.

---

## 5. SAT — Runtime Analysis

Use SAT when ST05 shows the database part is small but the run is still slow.

- Measure a program, transaction or function module in the current session, or another user's
  session through a measurement restriction.
- Read the **Hit List** sorted by net time (own time) and gross time (including calls); then the
  **Call Hierarchy** to find nested loops and repeated calls.
- The split between ABAP, database and system time tells whether to tune SQL or ABAP logic.
- SAT replaces the old SE30.

---

## 6. SM50 / SM66 — Work Processes

| T-code | Scope |
|---|---|
| SM50 | Work processes of the current application server |
| SM66 | Global overview across all application servers |

Work process types: DIA (dialog), BGD (background), UPD / UP2 (update), ENQ (enqueue), SPO (spool).

- Read status, runtime, user, program, action and table of each process.
- A DIA process close to `rdisp/max_wprun_time` is about to dump with `TIME_OUT`.
- A process in "Hold" waits for something (lock, RFC answer, roll area).
- Cancelling a process (with or without core) needs approval in production; check SM12 first,
  because a cancelled process can leave update records or locks behind.

---

## 7. SM59 — RFC Destinations

| Type | Use |
|---|---|
| 3 | ABAP to ABAP |
| T | TCP/IP, registered or started external program |
| G / H | HTTP to an external server / to an ABAP server |

Troubleshooting order:
1. **Connection Test**: network, host name, port, SAProuter, listener.
2. **Authorization Test** (verify availability per type): user, password, client.
3. Check the communication user's authorization (`S_RFC` for the function group).
4. Check the gateway and SM21 on both sides, and the target's ST22.
5. For HTTPS: certificates in `STRUST`, and the proxy settings.

For BTP-side destinations and Cloud Connector, see `domain/btp/DOMAIN.md`.

---

## 8. SM12 and SM13

### SM12 — Lock Entries

- Lists enqueue locks with user, table and lock argument, and whether the owner is an update.
- Delete a lock only when the owner is confirmed gone (no session, no work process, no pending
  update). Deleting a lock held for an update task can lead to inconsistent data.
- Prefer finding why locks pile up (long dialog sessions, failed jobs) over deleting them.

### SM13 — Update Records

- Shows update requests per status: Initial, Started (still running), Error (aborted).
- Select the request to see the failing update module and the error; correlate with ST22.
- Do not repeat or delete an Error record before the cause is fixed and the business owner has
  agreed; the original dialog had already finished, so the data is incomplete.
- A growing queue of Initial records points to blocked update work processes (SM50).

---

## 9. ABAP Cloud Notes

Developers in BTP ABAP Environment and S/4HANA Cloud Public Edition have no SAP GUI access to
these transactions. Use the Fiori apps listed in section 1, the ADT feed reader (runtime errors
for your user and project) and the ADT profiling tools. For the cloud logging and alerting of
the platform itself, see `domain/btp/DOMAIN.md`.

---

## Sources

| Topic | URL |
|---|---|
| ABAP keyword documentation (runtime errors, exception classes) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/index.htm |
| Fiori apps reference library (look up F1240, F1487, F7770) | https://fioriappslibrary.hana.ondemand.com |
| ABAP Development Tools (ADT) download and docs | https://tools.hana.ondemand.com/#abap |

The T-code procedures in this file (ST22, SM21, ST05, SAT, SM50/SM66, SM59, SM12, SM13) are
standard SAP GUI behaviour summarized from general Basis knowledge and SAP Community search
results; verify the screen details in your release.
