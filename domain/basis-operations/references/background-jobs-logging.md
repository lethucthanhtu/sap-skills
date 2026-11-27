# Background Jobs & Application Logging

Read for: SM36/SM37 classic background jobs, the Application Jobs framework (`IF_APJ_DT_EXEC_OBJECT`,
`IF_APJ_RT_EXEC_OBJECT`, job catalog, job template), the Application Log (SLG1, BAL, `CL_BALI_LOG`
for ABAP Cloud), scheduling, monitoring and error handling.

---

## 1. Classic Background Jobs (SM36 / SM37)

| T-code | Purpose |
|---|---|
| SM36 | Define a background job (name, steps, start condition, target server) |
| SM37 | Job overview: monitor, display logs, cancel, release, repeat |
| SM50 / SM66 | Work process view to see running jobs |

A job step runs an ABAP program (report), an external command, or an external program. For ABAP
programs, the program must be executable (`TYPE 1` or `EXECUTABLE`); class methods cannot be
scheduled directly — wrap them in a report or use the Application Jobs framework.

**Job definition (SM36):**
- Name + job class (A / B / C) — A and B run on dedicated background work processes.
- Steps: program, variant, language, authorization (user who owns the job), target server or
  server group.
- Start condition: immediate, date/time, after job, after event (`BP_EVENT_RAISE`), or periodic.

**Monitoring (SM37):**
- Status: Scheduled → Released → Ready → Active → Finished / Cancelled.
- The job log (menu *Job → Spool* or *Display Log*) shows the program output and return codes.
- A finished job with a non-zero return code in the log needs investigation.
- Cancelled jobs: check SM50 for the work process, then SM12/SM13 if the job held locks or
  update records.

**Authorization:** the user entered in the job step must have the authorizations that the program
needs (PFCG role). Do not use `SAP_ALL` — see `references/authorizations-security.md` Rule R3.

---

## 2. Application Jobs Framework (ABAP Cloud)

This is the **only** way to run scheduled background work in ABAP Cloud (S/4HANA Cloud Public,
BTP ABAP Environment). Classic `SM36` / `SUBMIT ... AND RETURN` / `WRITE` list output are not
available.

### Architecture

```
Job class (implements IF_APJ_DT_EXEC_OBJECT + IF_APJ_RT_EXEC_OBJECT)
   → Job catalog entry (ADT)
   → Job template (ADT; parameter defaults, scheduling restrictions)
   → Scheduled & run via the Fiori app "Application Jobs" (F1240)
   → Logs in Fiori app "Application Logs" (F1487)
```

### The Job Class

```abap
CLASS zcl_my_job DEFINITION
  PUBLIC
  FINAL
  CREATE PUBLIC.

  PUBLIC SECTION.
    INTERFACES:
      if_apj_dt_exec_object,   " design time: parameter definition
      if_apj_rt_exec_object,   " runtime: execution
      if_oo_adt_classrun.      " optional: run in ADT console for quick test

  PRIVATE SECTION.
    " helper methods, constants
ENDCLASS.
```

**`IF_APJ_DT_EXEC_OBJECT~GET_PARAMETERS`** — called when the job template is created/edited.
Defines which parameters the job accepts and their default values.

```abap
METHOD if_apj_dt_exec_object~get_parameters.
  " Parameter definitions (shown in the template UI)
  et_parameter_def = VALUE #(
    ( selname        = 'P_COMPANY'
      kind           = if_apj_dt_exec_object=>parameter
      param_text     = 'Company Code'
      length         = 4
      mandatory_ind  = abap_true )
    ( selname        = 'S_DATE'
      kind           = if_apj_dt_exec_object=>select_option
      param_text     = 'Posting Date'
      length         = 8 ) ).

  " Default values for the template
  et_parameter_val = VALUE #(
    ( selname = 'P_COMPANY' kind = if_apj_dt_exec_object=>parameter
      sign = 'I' option = 'EQ' low = '1000' ) ).
ENDMETHOD.
```

Field names of `et_parameter_def` / `et_parameter_val` (`selname`, `kind`, `param_text`,
`mandatory_ind`, `sign`, `option`, `low`, `high`) are written from memory of the SAP sample
(verify against `zapp_cl_demo_01` in the sample repository).

- `kind = parameter` → single value.
- `kind = select_option` → range (sign, option, low, high).
- `et_parameter_def` describes the UI; `et_parameter_val` provides the initial values in the
  template.

**`IF_APJ_RT_EXEC_OBJECT~EXECUTE`** — called at runtime when the job runs.

```abap
METHOD if_apj_rt_exec_object~execute.
  " it_parameters TYPE if_apj_rt_exec_object=>tt_templ_val (verify)
  DATA lv_company TYPE c LENGTH 4.

  " Read the values passed by the scheduler
  LOOP AT it_parameters INTO DATA(ls_param).
    CASE ls_param-selname.
      WHEN 'P_COMPANY'.
        lv_company = ls_param-low.
    ENDCASE.
  ENDLOOP.

  TRY.
      " Business logic, then logging (section 3)
      process_data( lv_company ).
    CATCH cx_apj_rt_content INTO DATA(lx_err).
      " Failing the run: raise the exception so the job run ends in an error state
      RAISE EXCEPTION lx_err.
  ENDTRY.
ENDMETHOD.
```

- The scheduler passes the parameters in `it_parameters`; there is no separate runtime object in
  this signature (verify against the sample).
- `cx_apj_rt_content` is the exception class used by the SAP sample for content errors in the
  job run.
- Keep the method idempotent: a job can be re-run after a failure.

### Job Catalog and Job Template

Created in ADT (Eclipse) as development objects:

1. **Job Catalog** (`Job Catalog` object type): groups related job templates. Assign a package
   and transport request.
2. **Job Template** (`Job Template` object type): references the job class, belongs to a catalog,
   defines parameter defaults and scheduling restrictions (e.g., "not on weekends", "max
   runtime 2h").

Transport the catalog and template like any other development object. The schedule itself (the
actual run times) is maintained in the Fiori app *Application Jobs* and is **not** transported.

### Scheduling and Monitoring (Fiori)

| App | ID | Purpose |
|---|---|---|
| Application Jobs | F1240 | Create schedules from templates, monitor runs, display logs |
| Application Job Templates | F2058 | Maintain templates (less common; usually ADT) |
| Application Logs | F1487 (verify) | View logs attached to job runs |

A schedule links a template, a start condition (immediate, periodic, after event), and a target
system (in multi-system landscapes). The scheduler creates a job run; the framework instantiates
the class and calls `execute`.

---

## 3. Application Log (SLG1 / BAL / `CL_BALI_LOG`)

### Classic: SLG1, Function Modules `BAL_*`

| Object | Use |
|---|---|
| `BAL_LOG_CREATE` | Create a log with header (object, subobject, external ID) |
| `BAL_LOG_MSG_ADD` | Add a message (from T100 or free text) |
| `BAL_DB_SAVE` | Save the log to the database |
| `BAL_DSP_LOG_DISPLAY` | Display (SLG1) |

Log object and subobject must be defined in table `BALOBJ` / `BALSUB` (or via the *Application
Log* customizing in SPRO). The object is cross-client; subobject can be client-dependent.

### ABAP Cloud: `CL_BALI_LOG`

Released class for the Application Log in ABAP Cloud. The log object and subobject must already
exist (create in ADT as *Application Log Object*).

```abap
DATA(lo_log) = cl_bali_log=>create_with_header(
  header = cl_bali_header_setter=>create(
    object      = 'ZMY_OBJECT'
    subobject   = 'JOB_RUN'
    external_id = |{ sy-uname }-{ sy-datum }-{ sy-uzeit }|
  ) ).

" Add a message (from message class or free text)
lo_log->add_item(
  cl_bali_message_setter=>create(
    msgid = 'ZMY_MSG'
    msgno = '001'
    msgv1 = lv_company
    severity = if_bali_constants=>c_severity_error
  ) ).

" Or free text
lo_log->add_item(
  cl_bali_free_text_setter=>create(
    text = |Processed { lines } records for { lv_company }|
    severity = if_bali_constants=>c_severity_info
  ) ).

" Or from sy-msg*
lo_log->add_item(
  cl_bali_message_setter=>create_from_sy( ) ).

" Or an exception
lo_log->add_item(
  cl_bali_exception_setter=>create( lx_err ) ).

" Save, optionally attach to the current application job run
cl_bali_log_db=>get_instance( )->save_log(
  log = lo_log
  assign_to_current_appl_job = abap_true ).
```

**Severities** (`IF_BALI_CONSTANTS=>C_SEVERITY_*`): information, warning and error constants
exist (`c_severity_error`, `c_severity_warning`, `c_severity_information`; verify exact names in
ADT with Ctrl+Space on `if_bali_constants=>`).

**Exceptions:** `CX_BALI_RUNTIME`, `CX_BALI_INVALID_PARAMETER`.

### Attaching Logs to Application Jobs

Create the log inside the job class `execute` method as shown above and save it with
`assign_to_current_appl_job = abap_true`. The log then appears in the *Application Jobs* app
(F1240) under the run details, and in the *Application Logs* app. Do not call `save_log` in a
loop for every item; add all items, then save once (and handle `cx_bali_runtime`).

---

## 4. Anti-Patterns

| Pattern | Problem | Fix |
|---|---|---|
| `SUBMIT ... AND RETURN` in ABAP Cloud | Not available | Application job class |
| `WRITE` / list output in ABAP Cloud | Not available | Application log (`CL_BALI_LOG`) |
| `BAL_LOG_CREATE` in ABAP Cloud | Not released | `CL_BALI_LOG=>CREATE_WITH_HEADER` |
| No log object/subobject defined | Save fails | Create *Application Log Object* in ADT first |
| Personal data in logs | GDPR / data protection | Log IDs, counts, statuses only |
| Job runs forever / no timeout | Blocks work processes | Set max runtime in job template |
| Scheduled job runs as a dialog user | Missing authorizations | Dedicated technical user with minimal role |

---

## Sources

| Topic | URL |
|---|---|
| Application Jobs sample (job class, catalog, template) | https://github.com/SAP-samples/abap-platform-application-jobs |
| Application Logs and attach to Application Job in ABAP Cloud | https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-sap/create-application-logs-and-attach-it-to-application-job-in-abap-cloud/ba-p/13574237 |
| `CL_BALI_LOG` released class (cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
| Fiori apps reference library (look up F1240, F1487, F2058) | https://fioriappslibrary.hana.ondemand.com |
| Application Job Templates app (App ID F2058) | https://help.sap.com/docs/BTP/65de2977205c403bbc107264b8eccf4b/9c930d50f09e45f8b7f516bde4a8e96d.html |