# Data Load, Batch Input and Parallel Processing

Read for: choosing a load technique, BAPI commit pattern, BDC with `CALL TRANSACTION ... USING`,
batch input sessions, LSMW status in S/4HANA versus the migration cockpit, file access with
`OPEN DATASET` and its authorization checks, frontend upload, and parallel processing with
asynchronous RFC.

---

## 1. Availability

| Technique | ECC | S/4HANA on-premise / private cloud | ABAP Cloud |
|---|---|---|---|
| BAPI / released function module | Yes | Yes (check the simplification list for the object) | Only released APIs; prefer RAP BOs via EML |
| `CALL TRANSACTION ... USING` (BDC), batch input sessions | Yes | Yes, last resort | Not available |
| LSMW | Yes | Restricted use, not a migration tool (SAP Note 2287723) | Not available |
| Migration cockpit ("Migrate Your Data") | No (ECC is a source system only) | Yes | S/4HANA Cloud: yes; BTP ABAP environment: no |
| `OPEN DATASET` (application server files) | Yes | Yes | Not available |
| `GUI_UPLOAD` / `cl_gui_frontend_services` | Yes (dialog only) | Yes (dialog only) | Not available |
| aRFC `STARTING NEW TASK` | Yes | Yes | Not available: application jobs, bgPF (`CL_BGMC_PROCESS_FACTORY`) |

Order of preference for writing business data is Rule R4 in `DOMAIN.md`: released API / EML, then
BAPI, then IDoc or a standard load program, then the migration cockpit for one-time loads, and
BDC only as a documented last resort.

## 2. BAPI pattern

```abap
DATA lt_return TYPE STANDARD TABLE OF bapiret2 WITH EMPTY KEY.

CALL FUNCTION 'BAPI_...'
  EXPORTING ...
  TABLES    return = lt_return.

IF line_exists( lt_return[ type = 'E' ] ) OR line_exists( lt_return[ type = 'A' ] )
   OR line_exists( lt_return[ type = 'X' ] ).
  CALL FUNCTION 'BAPI_TRANSACTION_ROLLBACK'.
  " log lt_return (application log), continue with next record
ELSE.
  CALL FUNCTION 'BAPI_TRANSACTION_COMMIT'
    EXPORTING wait = abap_true.      " when the next step reads what was just posted
ENDIF.
```

- BAPIs do not commit: the caller decides (Rule R3).
- Some BAPIs return messages in a structure, others in a table, some in both; read the
  documentation of the BAPI.
- Load one business object per LUW, so one error rolls back only that object.
- Log every record with the BAL application log (`BAL_LOG_CREATE`, `BAL_LOG_MSG_ADD`,
  `BAL_DB_SAVE`) so the result can be reviewed in `SLG1`.

## 3. BDC with `CALL TRANSACTION ... USING`

Record the transaction with `SHDB` first; it generates the screen sequence and field names.

```abap
DATA: lt_bdc  TYPE STANDARD TABLE OF bdcdata WITH EMPTY KEY,
      lt_msg  TYPE STANDARD TABLE OF bdcmsgcoll WITH EMPTY KEY,
      ls_opt  TYPE ctu_params.

lt_bdc = VALUE #(
  ( program = 'SAPMZTEST' dynpro = '0100' dynbegin = abap_true )
  ( fnam = 'BDC_CURSOR' fval = 'ZSCREEN-FIELD1' )
  ( fnam = 'ZSCREEN-FIELD1' fval = lv_value )
  ( fnam = 'BDC_OKCODE' fval = '=SAVE' ) ).

ls_opt-dismode  = 'N'.     " no screens
ls_opt-updmode  = 'S'.     " synchronous update (component name: verify in SE11, see below)
ls_opt-defsize  = abap_true.
ls_opt-racommit = abap_true.   " COMMIT WORK does not end the transaction

TRY.
    CALL TRANSACTION 'ZTEST' WITH AUTHORITY-CHECK
      USING lt_bdc
      OPTIONS FROM ls_opt
      MESSAGES INTO lt_msg.
  CATCH cx_sy_authorization_error.
    " user may not run the transaction
ENDTRY.

IF sy-subrc <> 0.
  " evaluate lt_msg (MSGTYP, MSGID, MSGNR, MSGV1..4) and log
ENDIF.
```

Facts from the ABAP keyword documentation:

- `BDCDATA` fields: `PROGRAM`, `DYNPRO`, `DYNBEGIN` (`'X'` starts a new screen), `FNAM`, `FVAL`.
  `FNAM` can also hold the control names `BDC_OKCODE` (function code) and `BDC_CURSOR`
  (cursor position).
- `CTU_PARAMS` components include `DISMODE`, the update mode, `CATTMODE`, `DEFSIZE`, `RACOMMIT`,
  `NOBINPT`, `NOBIEND`. The 7.52 keyword documentation spells the update-mode component
  `UPMODE`, while the DDIC structure is commonly `UPDMODE`: check `CTU_PARAMS` in `SE11` (verify).
- Display mode (`MODE` or `DISMODE`): `A` all screens, `E` only on error, `N` no screens, `P` no
  screens but debugging possible. In mode `N`, a breakpoint ends processing with `sy-subrc` 1001.
- Update mode (`UPDATE` or `UPDMODE`): `A` asynchronous, `S` synchronous, `L` local.
- `sy-subrc`: 0 success, values below 1000 come from the called transaction, 1001 processing
  error. Messages go to `MESSAGES INTO` a table of type `BDCMSGCOLL`.
- Inside the called program `sy-binpt` is `'X'`.
- Use `WITH AUTHORITY-CHECK` (catch `CX_SY_AUTHORIZATION_ERROR`); without it the transaction
  start authorization is not checked in the way the user expects.

Rules:

- Screen numbers and field names change with releases and user settings (screen variants,
  personalisation, `DEFSIZE`). Test BDC after every upgrade.
- Use asynchronous update only when you do not need the result; otherwise `S` and check messages.
- Never use BDC in S/4HANA for objects that have a released API, BAPI or migration object
  (Business Partner, material, sales order, purchase order...).

## 4. Batch input sessions

- Build a session with `BDC_OPEN_GROUP`, one `BDC_INSERT` per transaction (`tcode` + `BDCDATA`),
  and `BDC_CLOSE_GROUP` (verify parameter names in `SE37`).
- Sessions are processed in `SM35` (online or in the background, by `RSBDCSUB` as a job,
  verify); errors stay in the session for reprocessing, and the log is kept.
- Sessions update synchronously, so each transaction completes before the next starts.
- Use sessions when users must correct errors interactively; use `CALL TRANSACTION` when the
  program handles errors itself.

## 5. LSMW and the migration cockpit

- LSMW is in restricted use in S/4HANA and is not the migration tool for S/4HANA
  (SAP Note 2287723). Existing LSMW projects may run, but objects with changed data models
  (customer/vendor → Business Partner, material) no longer fit. Do not start new LSMW work.
- The **migration cockpit** is named "Migrate Your Data – Migration Cockpit" (Fiori app).
  Transaction `LTMC` was deprecated with S/4HANA 2020 and is read-only from 2021.
- Two approaches:
  - **Staging tables**: for data that does not come from an SAP system (templates or tables
    filled by your own tools).
  - **Direct transfer**: when the source is an SAP system, typically ECC to S/4HANA.
- `LTMOM` (migration object modeler) remains the tool to extend migration objects and add custom
  fields; it is not deprecated.
- Detailed migration guidance belongs to the S/4HANA migration domain.

## 6. Files on the application server: `OPEN DATASET`

```abap
DATA lv_file TYPE string.
lv_file = lv_dir && '/' && lv_name.        " absolute path, built from a trusted directory

CALL FUNCTION 'AUTHORITY_CHECK_DATASET'
  EXPORTING  activity = sabc_act_read     " (verify constant names, e.g. sabc_act_read)
             filename = lv_file
  EXCEPTIONS no_authority = 1
             activity_unknown = 2
             OTHERS = 3.
IF sy-subrc <> 0. RETURN. ENDIF.

TRY.
    OPEN DATASET lv_file FOR INPUT IN TEXT MODE ENCODING UTF-8.
    IF sy-subrc <> 0. RETURN. ENDIF.
    DO.
      READ DATASET lv_file INTO DATA(lv_line).
      IF sy-subrc <> 0. EXIT. ENDIF.
      " process lv_line
    ENDDO.
    CLOSE DATASET lv_file.
  CATCH cx_sy_file_authority cx_sy_file_open INTO DATA(lx_file).
    " log lx_file->get_text( )
ENDTRY.
```

Facts and rules (ABAP keyword documentation):

- Forms: `FOR INPUT | OUTPUT | APPENDING | UPDATE`, `IN TEXT MODE ENCODING UTF-8 | DEFAULT |
  NON-UNICODE` or `IN BINARY MODE` (also legacy modes). `sy-subrc` is 0 or 8. At most 100 files
  can be open per internal session; always `CLOSE DATASET`.
- Automatic authorization check against `S_DATASET` (program, file name, activity); failure
  raises `CX_SY_FILE_AUTHORITY`. Call `AUTHORITY_CHECK_DATASET` beforehand to check without the
  exception. Further checks come from table `SPTH` with authorization object `S_PATH`.
- Use absolute paths. Never build a path from user input without validation: a value such as
  `../../` gives directory traversal. Map user choices to logical file names (`FILE`,
  `FILE_GET_NAME`, verify) or validate against an allowed directory.
- Use `AL11` to view directories; the operating-system user of the application server must have
  the file permissions.
- In a job, the file is on the application server that runs the job; with several servers use a
  shared directory.

## 7. Files on the frontend

- `cl_gui_frontend_services=>gui_upload` / `gui_download` (or the `GUI_UPLOAD` / `GUI_DOWNLOAD`
  function modules) work only in dialog with SAP GUI. They fail in background jobs, in RFC
  without GUI and in ABAP Cloud.
- Pattern for a job-capable load: dialog step uploads the file and stores it (application
  server file or a table), the job processes it.
- For Excel: read `.xlsx` with `CL_FDT_XL_SPREADSHEET` or the abap2xlsx open-source project
  (verify availability in your system); do not rely on OLE automation.

## 8. Parallel processing with asynchronous RFC

```abap
CALL FUNCTION 'SPBT_INITIALIZE'
  EXPORTING  group_name     = lv_group          " RFC server group from RZ12
  IMPORTING  max_pbt_wps    = lv_max
             free_pbt_wps   = lv_free
  EXCEPTIONS invalid_group_name = 1 internal_error = 2 pbt_env_already_initialized = 3
             currently_no_resources_avail = 4 no_pbt_resources_found = 5
             cant_init_different_pbt_groups = 6 OTHERS = 7.   " (verify exception names)

LOOP AT lt_packages INTO DATA(ls_package).
  DATA(lv_task) = |TASK{ sy-tabix }|.               " max. 32 characters, unique
  CALL FUNCTION 'Z_PROCESS_PACKAGE'
    STARTING NEW TASK lv_task
    DESTINATION IN GROUP lv_group
    CALLING on_done ON END OF TASK
    EXPORTING  is_package = ls_package
    EXCEPTIONS resource_failure      = 1
               system_failure        = 2
               communication_failure = 3.
  IF sy-subrc = 1.
    " no free work process: wait for running tasks, then retry this package
  ENDIF.
ENDLOOP.

WAIT FOR ASYNCHRONOUS TASKS UNTIL gv_done >= lines( lt_packages ) UP TO 600 SECONDS.  " (verify syntax)
```

```abap
METHOD on_done.                     " IMPORTING p_task TYPE clike
  RECEIVE RESULTS FROM FUNCTION 'Z_PROCESS_PACKAGE'
    IMPORTING  et_return = DATA(lt_return)
    EXCEPTIONS system_failure = 1 communication_failure = 2.
  gv_done += 1.
ENDMETHOD.
```

Facts and rules (ABAP keyword documentation, SAP Help):

- `DESTINATION IN GROUP group` uses an RFC server group (type `RZLLI_APCL`, maintained in `RZ12`);
  `DEFAULT` uses all servers. A program uses one group.
- The called function must be remote-enabled. Each aRFC causes an implicit database commit in
  the caller, so it ends the caller's database LUW (Rule R3).
- The callback is processed only when the caller reaches `WAIT FOR ASYNCHRONOUS TASKS` (or a
  similar change of state); without `WAIT`, results are lost when the program ends.
- `RECEIVE RESULTS FROM FUNCTION` reads the results once in the callback; `KEEPING TASK` keeps the
  remote context for further calls.
- Parallel processing needs at least three dialog work processes on the server; `SPBT_INITIALIZE`
  returns the maximum and free work processes for the group. `SPBT_GET_PP_DESTINATION` and
  `SPBT_DO_NOT_USE_SERVER` handle server selection and exclusion.
- Do not call `SUBMIT` or `CALL TRANSACTION` in the parallel task.
- Package the data so each task runs for minutes, not seconds; too many short tasks cost more than
  they save.
- Framework alternative: the `SPTA` parallel processing framework (`SPTA_PARA_PROCESS_START_2`,
  verify) handles distribution and callbacks for you.
- ABAP Cloud: application jobs and the background processing framework bgPF
  (`CL_BGMC_PROCESS_FACTORY`) replace aRFC.

## 9. Common mistakes

| Mistake | Fix |
|---|---|
| BDC for Business Partner or material in S/4HANA | Released API, BAPI or migration cockpit |
| BAPI loop with one commit at the end | One LUW per object, check `RETURN` each time |
| `GUI_UPLOAD` in a scheduled job | Upload in dialog, process from the application server in the job |
| `OPEN DATASET` on a path typed by the user | Logical file name or allow-list of directories, plus `S_DATASET` |
| No `CLOSE DATASET` in error paths | Close in all paths; at most 100 open files |
| aRFC without `WAIT` | Results and errors lost |
| aRFC loop ignoring `resource_failure` | Wait and retry, or use `SPBT_INITIALIZE` limits |
| New LSMW project for S/4HANA | Migration cockpit (staging tables or direct transfer) |

## Sources

| Topic | URL |
|---|---|
| `CALL TRANSACTION ... USING` (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapcall_transaction_using.htm |
| `CALL TRANSACTION` (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapcall_transaction.htm |
| `OPEN DATASET` (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapopen_dataset.htm |
| File interface authorizations (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abenfile_interface_authority.htm |
| `CALL FUNCTION ... STARTING NEW TASK` (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapcall_function_starting.htm |
| `RECEIVE RESULTS` (ABAP keyword documentation 7.52) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapreceive.htm |
| Implementing parallel processing (SAP Help, NW 7.31) | https://help.sap.com/doc/saphelp_nw73ehp1/7.31.19/en-US/4d/909309eba36e73e10000000a15822b/content.htm |
| SAP LUW (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/17_SAP_LUW.md |
| bgPF and application jobs (ABAP cheat sheet, released classes) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
| LTMC deprecation, staging vs direct transfer, LTMOM (community article) | https://keyusertraining.com/en/sap-ltmc-legacy-transfer-migration-cockpit/ |
