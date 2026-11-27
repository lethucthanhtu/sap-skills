# Forms and Output Management

Read for: SAPscript, Smart Forms, Adobe Forms (transaction `SFP`) and how to call them,
NACE/NAST output determination, S/4HANA output management (BRFplus), Forms Service by Adobe,
and what to use in ABAP Cloud.

---

## 1. Availability and choice

| Technology | ECC | S/4HANA on-premise / private cloud | ABAP Cloud / S/4HANA Cloud Public Edition |
|---|---|---|---|
| SAPscript (`SE71`) | Available, legacy | Available, legacy; maintain only | Not available |
| Smart Forms (`SMARTFORMS`) | Available | Available; maintain, do not start new forms | Not available |
| Adobe Forms / Interactive Forms by Adobe (`SFP`) | Available (needs Adobe Document Services) | Available; preferred form technology | Adobe form templates through the cloud output management and Forms Service by Adobe (verify the exact maintenance apps for your release) |
| NACE / NAST output determination | Standard | Still available for many applications | Not available |
| S/4HANA output management (output control, BRFplus) | No | Available; recommended for new implementations | Standard |

Decision for new work:

1. S/4HANA (any edition): use S/4HANA output management for applications that support it, with
   an Adobe form. SAP Learning describes the S/4HANA output control as the recommended option
   for greenfield implementations, with NAST-based output kept for compatibility.
2. ECC or an S/4HANA application that still uses NAST: NACE condition technique with an Adobe
   form (or an existing Smart Form).
3. Never start a new SAPscript form. Copy SAP forms into the customer namespace (`Z*`/`Y*`)
   before changing them.

ABAP Cloud: no classic form APIs. Output goes through released output management and form
template APIs; check the released objects list (`domain/clean-core/references/released-classes.md`)
before naming a class.

## 2. SAPscript (legacy)

- Layout set in `SE71`, styles in `SE72`, standard texts in `SO10`; driver program calls
  `OPEN_FORM`, `START_FORM`, `WRITE_FORM` (text element per window), `END_FORM`, `CLOSE_FORM`.
- Only maintain. Typical tasks: add a field to a window (`&STRUCT-FIELD&`), add a text element,
  or call a subroutine with `PERFORM ... IN PROGRAM ... USING ... CHANGING` from the form.
- Migration path: Smart Forms can import a SAPscript form (migration function in `SMARTFORMS`,
  verify), but for a redesign go to Adobe Forms.

## 3. Smart Forms

- Form designed in transaction `SMARTFORMS`; activation generates a function module whose name
  differs per system. Never call the generated name directly: resolve it at runtime.

```abap
DATA lv_fm TYPE rs38l_fnam.

CALL FUNCTION 'SSF_FUNCTION_MODULE_NAME'            " (verify signature in your system)
  EXPORTING  formname           = 'ZSF_INVOICE'
  IMPORTING  fm_name            = lv_fm
  EXCEPTIONS no_form            = 1
             no_function_module = 2
             OTHERS             = 3.
IF sy-subrc <> 0.
  " message: form not active
  RETURN.
ENDIF.

CALL FUNCTION lv_fm
  EXPORTING  control_parameters = ls_control        " SSFCTRLOP: no_dialog, preview, getotf (verify)
             output_options     = ls_options        " SSFCOMPOP: tddest (printer), tdimmed ... (verify)
             is_header          = ls_header         " your own form interface parameters
  IMPORTING  job_output_info    = ls_job_info       " SSFCRESCL, contains OTF when getotf is set (verify)
  EXCEPTIONS formatting_error   = 1
             internal_error     = 2
             send_error         = 3
             user_canceled      = 4
             OTHERS             = 5.
```

- Form logic (program lines in the form) must stay small: read data in the driver program or a
  class, pass it through the form interface.
- PDF from a Smart Form: request OTF (`getotf`) and convert with `CONVERT_OTF`, or move
  the form to Adobe Forms.

## 4. Adobe Forms (`SFP`)

Building blocks:

- **Form interface** (in `SFP`): import parameters, global data, initialisation code. Can be
  ABAP-dictionary based or XML-schema based (the latter for cloud and Gateway scenarios).
- **Form**: context (which interface data reaches the layout) and layout (Adobe LiveCycle
  Designer, integrated in `SFP` on Windows).
- **Adobe Document Services (ADS)**: renders the PDF. On-premise it runs on an AS Java (or is
  consumed from the cloud as Forms Service by Adobe); without a working ADS connection every call
  fails. The connection test report `FP_TEST_00` is the usual first check (verify).

Call sequence (verified against SAP Help, NW 7.31):

```abap
DATA: ls_outparams TYPE sfpoutputparams,
      ls_docparams TYPE sfpdocparams,
      lv_fm        TYPE rs38l_fnam.

ls_outparams-nodialog = abap_true.     " (verify field names: nodialog, preview, getpdf, dest, reqnew)
ls_outparams-getpdf   = abap_true.

CALL FUNCTION 'FP_JOB_OPEN'
  CHANGING   ie_outputparams = ls_outparams
  EXCEPTIONS cancel          = 1
             usage_error     = 2
             system_error    = 3
             internal_error  = 4
             OTHERS          = 5.
IF sy-subrc <> 0. RETURN. ENDIF.

TRY.
    CALL FUNCTION 'FP_FUNCTION_MODULE_NAME'
      EXPORTING i_name     = 'ZAF_INVOICE'           " TYPE fpname
      IMPORTING e_funcname = lv_fm.
  CATCH cx_fp_api_repository cx_fp_api_usage cx_fp_api_internal.
    RETURN.
ENDTRY.

ls_docparams-langu   = 'E'.
ls_docparams-country = 'US'.

CALL FUNCTION lv_fm
  EXPORTING  /1bcdwb/docparams  = ls_docparams
             is_header          = ls_header           " your interface parameters
  IMPORTING  /1bcdwb/formoutput = ls_formoutput       " FPFORMOUTPUT, field PDF (verify)
  EXCEPTIONS usage_error        = 1
             system_error       = 2
             internal_error     = 3
             OTHERS             = 4.

CALL FUNCTION 'FP_JOB_CLOSE'
  EXCEPTIONS usage_error    = 1
             system_error   = 2
             internal_error = 3
             OTHERS         = 4.
```

Rules:

- One `FP_JOB_OPEN` / `FP_JOB_CLOSE` pair can surround several form calls (mass print into one
  spool request).
- Resolve the generated function module with `FP_FUNCTION_MODULE_NAME` every time; it differs
  per system.
- Pass `/1BCDWB/DOCPARAMS` with language and country; they drive texts and formats.
- Keep data retrieval outside the form (driver class); the interface code should only format.
- Interactive (fillable) PDF forms need a separate licence check with SAP (verify for your
  contract).

## 5. NACE / NAST output determination (classic)

- `NACE` maintains output types per application (for example V1 sales, V2 shipping, V3 billing,
  EF purchasing): condition tables, access sequences, output type, partner function, medium
  (print, email, EDI) and the **processing routine**: program + FORM routine + form name.
- Condition records (`VV11`, `MN04` and similar per application) decide when an output is
  proposed. Each proposal becomes an entry in table `NAST`.
- The processing program reads `NAST`, selects the data, and calls the form (Smart Forms or
  Adobe). Copy the standard driver program before changing it; do not modify SAP programs.
- Output with time "send with periodically scheduled job" is processed by report `RSNAST00`
  scheduled as a job.
- Errors are logged in the processing log of the output (per document) and in `NAST-VSTAT`.

## 6. S/4HANA output management (output control)

- Output parameter determination uses **BRFplus** decision tables (transaction `OPD`, or the Fiori
  app for output parameter determination) instead of NACE condition records. Customising: output
  types, channels (print, email, XML, IDoc), form templates.
- Not every application uses it: some still run on NAST in S/4HANA on-premise; SAP notes per
  application describe which framework is active and whether you can switch (verify per
  application before you design).
- Form templates are Adobe forms; S/4HANA output control supports form templates with
  fragment-based content (master form + content form) (verify for your release).
- Extensions: custom fields reach the form through the extensibility of the form data provider
  (key user extensibility) rather than by changing SAP programs.
- Runtime monitoring: the output request item of the business document, and the output
  management monitoring apps (verify app names for your release).

## 7. ABAP Cloud and Forms Service by Adobe

- In ABAP Cloud you cannot call `FP_JOB_OPEN`, Smart Forms or SAPscript. Form rendering uses
  Forms Service by Adobe (BTP service) through released APIs, and business documents use the
  S/4HANA Cloud output management.
- Before naming any rendering class, check the released objects (cheat sheet "Released ABAP
  Classes" or the released objects list in ADT). Mark any unreleased name as not usable.
- For a BTP ABAP environment app that must print: Forms Service by Adobe + a released rendering
  API + print queue (verify the current API and service plan names on SAP Help before you
  answer).

## 8. Common mistakes

| Mistake | Fix |
|---|---|
| Calling `/1BCDWB/SF00000123` directly | Resolve with `SSF_FUNCTION_MODULE_NAME` / `FP_FUNCTION_MODULE_NAME` |
| Changing the SAP standard form or driver program | Copy to `Z*`, assign the copy in NACE / output customising |
| `SELECT` statements in form program lines / interface code | Read in the driver class, pass data through the interface |
| New SAPscript form | Adobe form; output management on S/4HANA |
| No ADS check when the call raises `system_error` | Test ADS connection first (`FP_TEST_00`, verify) |
| Adding NACE output types on S/4HANA where output control is active | Use BRFplus output parameter determination |
| Proposing Smart Forms for S/4HANA Cloud Public Edition | Not available: cloud output management with Adobe form templates |

## Sources

| Topic | URL |
|---|---|
| Adobe form call example (SAP Help, NW 7.31) | https://help.sap.com/doc/saphelp_nw73ehp1/7.31.19/en-US/4a/a193feacd5007fe10000000a42189c/content.htm |
| S/4HANA output solutions (SAP Learning) | https://learning.sap.com/courses/discovering-native-integration-to-sap-business-network-for-sap-s-4hana-cloud-private-edition/introducing-s-4-hana-output-solutions |
| ABAP for Cloud Development restrictions (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/19_ABAP_for_Cloud_Development.md |
| Released ABAP classes (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
