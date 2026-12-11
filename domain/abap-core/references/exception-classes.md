# ABAP Core — Exception Classes

> **Read this file when:** the user asks about exception handling, cx_root, cx_static_check,
> cx_dynamic_check, cx_no_check, RAISE EXCEPTION TYPE, TRY/CATCH/CLEANUP/ENDTRY,
> resumable exceptions, CATCH BEFORE UNWIND, RESUME, if_t100_message, if_t100_dyn_msg,
> creating a custom exception class (ZCX_*), exception chaining (PREVIOUS), RAISE SHORTDUMP,
> or any question about error handling in ABAP OO.

---

## Table of Contents

1. [Exception Class Hierarchy](#1-exception-class-hierarchy)
2. [Which Category to Use When](#2-which-category-to-use-when)
3. [Creating a Custom Exception Class](#3-creating-a-custom-exception-class)
4. [Exception Texts — if_t100_message](#4-exception-texts--if_t100_message)
5. [RAISE EXCEPTION — All Patterns](#5-raise-exception--all-patterns)
6. [TRY / CATCH / CLEANUP / ENDTRY](#6-try--catch--cleanup--endtry)
7. [Exception Chaining — PREVIOUS](#7-exception-chaining--previous)
8. [Resumable Exceptions](#8-resumable-exceptions)
9. [RAISE SHORTDUMP — ABAP Cloud](#9-raise-shortdump--abap-cloud)
10. [Exception Handling at the Boundary Layer](#10-exception-handling-at-the-boundary-layer)
11. [Anti-Patterns](#11-anti-patterns)
12. [Sources](#12-sources)

---

## 1. Exception Class Hierarchy

```
cx_root  (abstract — superclass of all exception classes)
  │
  ├── cx_static_check
  │     ├── Caller MUST handle it or declare it in RAISING
  │     ├── Syntax check warns if the RAISING declaration is missing
  │     ├── Use for: recoverable business errors
  │     └── Custom examples: ZCX_VALIDATION_ERROR, ZCX_BUSINESS_ERROR, ZCX_NOT_FOUND
  │
  ├── cx_dynamic_check
  │     ├── Caller does NOT have to declare it — but SHOULD handle it
  │     ├── ⚠️ Quirk: if it is neither handled NOR declared in RAISING at every level
  │     │         → converted to CX_SY_NO_HANDLER at runtime → ST22 dump
  │     ├── SAP recommends: use CX_STATIC_CHECK instead of CX_DYNAMIC_CHECK
  │     ├── many cx_sy_* runtime exceptions (e.g. cx_sy_zerodivide) inherit from here
  │     └── Custom example: ZCX_INVALID_PARAMETER (if needed)
  │
  └── cx_no_check
        ├── Implicitly declared; explicit RAISING declaration allowed from 7.55
        ├── Propagates automatically through the whole call stack
        ├── Use for: fatal, system-level errors that cannot be recovered
        ├── some cx_sy_* system exceptions (e.g. cx_sy_export_buffer_no_memory, cx_sy_too_many_files)
        └── Do NOT create custom subclasses of cx_no_check except in special cases

Key methods inherited from cx_root (callable on every exception object):
  get_text( )       → RETURNING VALUE(result) TYPE string  — exception message text
  get_longtext( )   → long text (if any)
  get_source_position( ) → program, include, line number where it was raised
  previous          → TYPE REF TO cx_root — chained previous exception (if any)
  is_resumable      → TYPE abap_bool — abap_true if it is a resumable exception
```

> **Practical advice from Clean ABAP:**
> Use only `cx_static_check` and `cx_no_check`. Avoid `cx_dynamic_check`: the
> "converted to cx_sy_no_handler" behavior is hard to debug and brings no clear benefit.

---

## 2. Which Category to Use When

```
cx_static_check  — use when:
  ✅ The caller CAN recover in a meaningful way (business logic error)
  ✅ The caller SHOULD know about the exception to handle it correctly
  ✅ The exception is an expected part of the flow (validation fails, not found, ...)
  Examples: ZCX_VALIDATION_ERROR, ZCX_NOT_FOUND, ZCX_BOOKING_CONFLICT

cx_no_check  — use when:
  ✅ The caller CANNOT recover — program state is no longer trustworthy
  ✅ It is a programming error (null pointer, array out of bounds)
  ✅ It is a system/infrastructure error (out of memory, DB unavailable)
  ✅ The exception will propagate through many layers with no sensible handler
  Examples: system resource errors
            ZCX_CONFIGURATION_ERROR (missing mandatory config)

cx_dynamic_check  — avoid because:
  ⚠️ No mandatory declaration → easily overlooked → silent ST22 dump
  ⚠️ The CX_NO_HANDLER quirk causes confusion
  ⚠️ No clear benefit over cx_static_check or cx_no_check
  If really needed: use only for "programming errors the caller should prevent"
  (example: division by zero in a public method when the input can be validated first)
```

---

## 3. Creating a Custom Exception Class

### Creation steps in ADT (recommended) or SE24

```
ADT: New → ABAP Class → Class Kind: Exception Class
     Superclass: ZCX_BASE_ERROR (custom base) → CX_STATIC_CHECK
SE24: Class Type = Exception Class, Superclass = CX_STATIC_CHECK
```

### Structure of a custom exception class

```abap
"! <p class="shorttext synchronized" lang="en">Validation error for travel data</p>
CLASS zcx_travel_validation DEFINITION
  PUBLIC
  INHERITING FROM cx_static_check
  CREATE PUBLIC.

  PUBLIC SECTION.
    INTERFACES if_t100_message.  " ← implements SAP T100 message interface

    " Constants for each error text (generated by SE24/ADT when exception texts are defined)
    CONSTANTS:
      BEGIN OF begin_date_required,
        msgid TYPE symsgid VALUE 'ZTR',  " message class
        msgno TYPE symsgno VALUE '001',  " message number
        attr1 TYPE scx_attrname VALUE '',
        attr2 TYPE scx_attrname VALUE '',
        attr3 TYPE scx_attrname VALUE '',
        attr4 TYPE scx_attrname VALUE '',
      END OF begin_date_required,

      BEGIN OF end_date_before_begin,
        msgid TYPE symsgid VALUE 'ZTR',
        msgno TYPE symsgno VALUE '002',
        attr1 TYPE scx_attrname VALUE 'TRAVEL_ID',  " maps to attribute below
        attr2 TYPE scx_attrname VALUE '',
        attr3 TYPE scx_attrname VALUE '',
        attr4 TYPE scx_attrname VALUE '',
      END OF end_date_before_begin.

    " Custom attributes for message placeholders
    DATA travel_id TYPE /dmo/travel_id.

    METHODS constructor
      IMPORTING
        !textid   LIKE if_t100_message=>t100key OPTIONAL
        !previous LIKE previous                 OPTIONAL
        !travel_id TYPE /dmo/travel_id          OPTIONAL.

  PROTECTED SECTION.
  PRIVATE SECTION.
ENDCLASS.

CLASS zcx_travel_validation IMPLEMENTATION.

  METHOD constructor.
    " Chain: call superclass constructor
    CALL METHOD super->constructor
      EXPORTING
        previous = previous.

    me->travel_id = travel_id.

    " Set T100 key: default to the class-level constant if no textid is passed
    CLEAR me->textid.
    IF textid IS INITIAL.
      if_t100_message~t100key = begin_date_required.  " default text
    ELSE.
      if_t100_message~t100key = textid.
    ENDIF.
  ENDMETHOD.

ENDCLASS.
```

### Production hierarchy — abstract base exception

```abap
" ✅ Pattern: create an abstract base class per domain and inherit from it
" → lets you CATCH all domain errors with a single CATCH statement

" Base class — abstract
CLASS zcx_travel_error DEFINITION PUBLIC ABSTRACT
  INHERITING FROM cx_static_check.
ENDCLASS.

" Specific exceptions inherit from the domain base
CLASS zcx_travel_validation DEFINITION PUBLIC
  INHERITING FROM zcx_travel_error.   " ← inherit from the domain base, not directly from cx_static_check
  ...

CLASS zcx_travel_not_found DEFINITION PUBLIC
  INHERITING FROM zcx_travel_error.
  ...

CLASS zcx_travel_conflict DEFINITION PUBLIC
  INHERITING FROM zcx_travel_error.
  ...

" The caller can catch a specific one or catch all travel errors
TRY.
    travel_service->create_booking( booking ).
  CATCH zcx_travel_validation INTO DATA(lx_val).   " specific
    handle_validation( lx_val ).
  CATCH zcx_travel_error INTO DATA(lx_travel).     " catch all domain errors
    handle_travel_error( lx_travel ).
ENDTRY.
```

---

## 4. Exception Texts — if_t100_message

SAP uses table **T100** to store translatable message texts (transaction SE91).
The interface `if_t100_message` lets an exception class integrate with T100.

### The two related interfaces

```
if_t100_message   — static message texts (defined when the exception class is created in SE24)
                    Attributes: T100KEY (msgid + msgno + attr1..4)
                    get_text( ) → resolves T100 message → returns string

if_t100_dyn_msg   — dynamic message texts (set T100 info at runtime, no predefined constant needed)
                    Typically used when wrapping FM/BAPI errors into an exception
```

### Raise with a predefined text constant

```abap
" ✅ Use a constant defined in the exception class (recommended)
RAISE EXCEPTION TYPE zcx_travel_validation
  EXPORTING
    textid    = zcx_travel_validation=>end_date_before_begin
    travel_id = ls_travel-travel_id.
" → get_text( ) returns: "End date must be after begin date for travel &1"
"   with &1 = travel_id value

" ✅ Use the default text (no textid passed)
RAISE EXCEPTION TYPE zcx_travel_validation.
" → the constructor uses the default constant (begin_date_required in the example above)
```

### Raise with T100 message syntax (7.50+)

```abap
" ✅ RAISE EXCEPTION TYPE ... MESSAGE — shorthand, takes the message from T100 inline
RAISE EXCEPTION TYPE zcx_travel_validation
  MESSAGE e001(ztr)                    " e=error, 001=msg number, ztr=msg class
  WITH ls_travel-travel_id.            " placeholder &1

" ✅ Wrap sy-msg* after a MESSAGE statement (useful when converting a classic message)
MESSAGE e002(ztr) WITH ls_travel-travel_id INTO DATA(lv_dummy).  " fills sy-msg*
RAISE EXCEPTION TYPE zcx_travel_validation
  EXPORTING
    textid    = VALUE scx_t100key(
      msgid = sy-msgid
      msgno = sy-msgno
      attr1 = 'TRAVEL_ID' )
    travel_id = ls_travel-travel_id.
```

### Reading the exception text

```abap
CATCH zcx_travel_validation INTO DATA(lx_val).
  DATA(lv_text)   = lx_val->get_text( ).          " short text from T100
  DATA(lv_detail) = lx_val->get_longtext( ).       " long text (if any)
  DATA(lv_id)     = lx_val->travel_id.             " custom attribute

  " Log or display
  log_error( lv_text ).
```

---

## 5. RAISE EXCEPTION — All Patterns

```abap
" ✅ Pattern 1 — Basic raise
RAISE EXCEPTION TYPE zcx_not_found.

" ✅ Pattern 2 — With EXPORTING (pass attributes and textid)
RAISE EXCEPTION TYPE zcx_travel_validation
  EXPORTING
    textid    = zcx_travel_validation=>end_date_before_begin
    travel_id = lv_travel_id.

" ✅ Pattern 3 — MESSAGE shorthand (7.50+)
RAISE EXCEPTION TYPE zcx_travel_validation
  MESSAGE e001(ztr) WITH lv_travel_id.

" ✅ Pattern 4 — Chaining (wrap existing exception)
RAISE EXCEPTION TYPE zcx_business_error
  EXPORTING
    textid   = zcx_business_error=>processing_failed
    previous = lx_previous.            " ← chain previous exception

" ✅ Pattern 5 — Re-raise current exception (inside CATCH)
TRY.
    do_something( ).
  CATCH zcx_technical_error INTO DATA(lx).
    log_error( lx ).
    RAISE EXCEPTION lx.    " ← re-raise the same object (not TYPE)
ENDTRY.

" ✅ Pattern 6 — RESUMABLE (see Section 8)
RAISE RESUMABLE EXCEPTION TYPE zcx_resumable_warning
  EXPORTING textid = zcx_resumable_warning=>non_critical_issue.

" ✅ Pattern 7 — THROW in a conditional expression (7.54+, verify)
DATA(result) = COND string(
  WHEN lv_value > 0 THEN lv_value
  ELSE THROW zcx_invalid_parameter( )    " ← raise exception inline
).

" ❌ NEVER use cx_root directly
RAISE EXCEPTION TYPE cx_root.   " ← syntax error: cx_root is abstract; also too generic
```

---

## 6. TRY / CATCH / CLEANUP / ENDTRY

### Full structure

```abap
TRY.
    " Protected code — exceptions raised here are handled by the CATCH blocks below
    DATA(travel) = travel_repository->get_by_id( lv_travel_id ).
    DATA(price)  = price_calculator->calculate( travel ).

  CATCH zcx_travel_not_found INTO DATA(lx_not_found).
    " Specific handler — catch it before the parent
    log_warning( |Travel { lv_travel_id } not found: { lx_not_found->get_text( ) }| ).
    RETURN.   " or set a default

  CATCH zcx_travel_validation INTO DATA(lx_val).
    " Another specific handler
    RAISE EXCEPTION TYPE zcx_travel_processing_failed
      EXPORTING
        textid   = zcx_travel_processing_failed=>validation_failed
        previous = lx_val.    " chain original exception

  CATCH cx_root INTO DATA(lx_any).
    " Last resort — catch all (use only at the top-level boundary!)
    log_fatal( lx_any ).
    RAISE EXCEPTION lx_any.   " re-raise — do not swallow the exception

  CLEANUP.
    " Always runs when an exception is NOT handled in this TRY block
    " (runs before the exception propagates to the caller)
    " Use it to: release resources, close file handles, roll back
    IF lo_db_connection IS BOUND.
      lo_db_connection->close( ).
    ENDIF.

ENDTRY.
```

### Catching several exception types in one CATCH

```abap
" ✅ Catch multiple types — handled the same way
CATCH zcx_travel_not_found zcx_booking_not_found INTO DATA(lx).
  log_not_found( lx->get_text( ) ).

" ✅ Catch the parent class — catches all subclasses
CATCH zcx_travel_error INTO DATA(lx_travel).   " catches validation, not_found, conflict, ...
```

### CATCH order — specific first, parent after

```abap
" ✅ Correct order — specific → general
TRY.
    ...
  CATCH zcx_travel_validation.    " specific child
  CATCH zcx_travel_error.         " parent (catches remaining children)
  CATCH cx_root.                  " last resort
ENDTRY.

" ❌ Wrong order — the parent catches everything, the specific one is never reached
TRY.
    ...
  CATCH cx_root.                  " catches everything right here
  CATCH zcx_travel_validation.    " DEAD CODE — never reached
ENDTRY.
```

### CLEANUP — keep it clean

```abap
" ✅ CLEANUP runs when an exception propagates out of the TRY block
" It does not run when the exception is CAUGHT inside the same TRY block
TRY.
    lo_file = open_file( lv_path ).
    process_file( lo_file ).
    lo_file->close( ).   " runs only when there is no exception

  CLEANUP.
    " Make sure the file is always closed, even when an exception occurs
    IF lo_file IS BOUND.
      TRY.
          lo_file->close( ).
        CATCH cx_root.   " ignore errors in cleanup
      ENDTRY.
    ENDIF.
ENDTRY.
```

---

## 7. Exception Chaining — PREVIOUS

Chain exceptions across call layers → keep the root cause when wrapping.

```abap
" Layer 1: DB layer — raise technical exception
CLASS zcl_db_travel_repository IMPLEMENTATION.
  METHOD get_by_id.
    SELECT SINGLE travel_id, status FROM ztravel
      WHERE travel_id = @travel_id
      INTO @DATA(ls).
    IF sy-subrc <> 0.
      RAISE EXCEPTION TYPE zcx_db_read_error    " technical exception
        EXPORTING
          textid    = zcx_db_read_error=>record_not_found
          travel_id = travel_id.
    ENDIF.
    result = ls.
  ENDMETHOD.
ENDCLASS.

" Layer 2: Service layer — wrap into a business exception, chain previous
CLASS zcl_travel_service IMPLEMENTATION.
  METHOD get_travel.
    TRY.
        result = repository->get_by_id( travel_id ).
      CATCH zcx_db_read_error INTO DATA(lx_db).
        RAISE EXCEPTION TYPE zcx_travel_not_found   " business exception
          EXPORTING
            textid    = zcx_travel_not_found=>travel_does_not_exist
            travel_id = travel_id
            previous  = lx_db.   " ← chain: keep the root cause!
    ENDTRY.
  ENDMETHOD.
ENDCLASS.

" Layer 3: Handler — read the full exception chain
CLASS zcl_travel_handler IMPLEMENTATION.
  METHOD handle_get_travel.
    TRY.
        result = travel_service->get_travel( lv_id ).
      CATCH zcx_travel_not_found INTO DATA(lx).
        " Read the chain
        DATA(lv_msg)  = lx->get_text( ).           " business message
        DATA(lo_root) = lx->previous.              " TYPE REF TO cx_root
        IF lo_root IS BOUND.
          DATA(lv_root_msg) = lo_root->get_text( ). " root cause message
        ENDIF.
        log_error( |{ lv_msg } (caused by: { lv_root_msg })| ).
    ENDTRY.
  ENDMETHOD.
ENDCLASS.
```

---

## 8. Resumable Exceptions

Lets the caller "fix" the situation and **continue** processing from the raise point instead of aborting.
Useful for: validation warnings, batch processing with non-fatal errors.

```abap
" ✅ Raiser: declare RESUMABLE in the RAISING clause
CLASS zcl_batch_processor DEFINITION.
  PUBLIC SECTION.
    METHODS process_item
      IMPORTING item          TYPE zs_item
      RAISING   RESUMABLE( zcx_item_warning ).   " ← RESUMABLE in RAISING
ENDCLASS.

CLASS zcl_batch_processor IMPLEMENTATION.
  METHOD process_item.
    " Validate
    IF item-quantity < 0.
      RAISE RESUMABLE EXCEPTION TYPE zcx_item_warning   " ← RESUMABLE
        EXPORTING textid = zcx_item_warning=>negative_quantity.
      " ← if the caller calls RESUME, execution continues from here
    ENDIF.

    " Normal processing — reached only if nothing was raised or the caller called RESUME
    process_valid_item( item ).
  ENDMETHOD.
ENDCLASS.

" ✅ Caller: CATCH BEFORE UNWIND → decide whether to RESUME
CLASS zcl_main IMPLEMENTATION.
  METHOD process_all_items.
    DATA lt_warnings TYPE TABLE OF string.

    LOOP AT lt_items INTO DATA(item).
      TRY.
          batch_processor->process_item( item ).

        CATCH BEFORE UNWIND zcx_item_warning INTO DATA(lx_warn).
          " BEFORE UNWIND: the context is not deleted yet → RESUME is possible
          APPEND lx_warn->get_text( ) TO lt_warnings.

          IF lx_warn->is_resumable = abap_true.   " check that it really is resumable
            RESUME.   " ← continue processing after RAISE RESUMABLE
          ENDIF.
          " Without RESUME → the exception propagates normally
      ENDTRY.
    ENDLOOP.

    " Log all warnings
    log_warnings( lt_warnings ).
  ENDMETHOD.
ENDCLASS.
```

> **Technical notes:**
> - `RESUMABLE` is not a property of the exception class but of the **RAISE statement**
> - Any exception class can be raised with RAISE RESUMABLE
> - `CATCH BEFORE UNWIND` is required to be able to RESUME (keeps the call stack context)
> - If you CATCH BEFORE UNWIND without calling RESUME → the exception propagates as usual
> - `lx->is_resumable = abap_true` is set only when INTO + BEFORE UNWIND are used

---

## 9. RAISE SHORTDUMP — ABAP Cloud

In ABAP Cloud, `MESSAGE TYPE 'A'` (abort) is forbidden. Use `RAISE SHORTDUMP` instead.

```abap
" ✅ ABAP Cloud — RAISE SHORTDUMP instead of MESSAGE TYPE 'A'
" Use when: program state is completely corrupt and cannot continue

RAISE SHORTDUMP TYPE zcx_fatal_config_error
  EXPORTING
    textid = zcx_fatal_config_error=>system_config_missing.
" → creates an ST22 dump with the exception class info → traceable

" ❌ Classic — forbidden in ABAP Cloud
MESSAGE 'System configuration missing' TYPE 'A'.   " forbidden in Cloud
RAISE EXCEPTION TYPE cx_root.   " do not — syntax error: cx_root is abstract

" ✅ On-premise — both ways work
" But RAISE SHORTDUMP is preferred because the stack trace is clearer than a plain MESSAGE
```

---

## 10. Exception Handling at the Boundary Layer

### Patterns for the boundary points

```abap
" Boundary 1: RAP Handler (DO handler)
" → Use the RAP FAILED / REPORTED tables, do not raise exceptions to the outside
METHOD validate.
  LOOP AT keys INTO DATA(key).
    TRY.
        validate_travel( key-travel_id ).
      CATCH zcx_travel_validation INTO DATA(lx).
        APPEND VALUE #( %tky = key-%tky ) TO failed-travel.
        APPEND VALUE #(
          %tky      = key-%tky
          %msg      = new_message_with_text(
            severity  = if_abap_behv_message=>severity-error
            text      = lx->get_text( )
          )
        ) TO reported-travel.
    ENDTRY.
  ENDLOOP.
ENDMETHOD.

" Boundary 2: RFC-enabled function module wrapper
" → Use the EXCEPTIONS parameter or a BAPIRET2 return table
FUNCTION z_travel_get_details.
*"--- IMPORTING: iv_travel_id
*"--- EXPORTING: es_travel
*"--- EXCEPTIONS: not_found system_failure
  TRY.
      es_travel = travel_service->get_travel( iv_travel_id ).
    CATCH zcx_travel_not_found.
      RAISE not_found.
    CATCH cx_root INTO DATA(lx).
      MESSAGE lx TYPE 'I' DISPLAY LIKE 'E'.
      RAISE system_failure.
  ENDTRY.
ENDFUNCTION.

" Boundary 3: ADT run (if_oo_adt_classrun)
METHOD if_oo_adt_classrun~main.
  TRY.
      DATA(result) = travel_service->process( ls_input ).
      out->write( result ).
    CATCH cx_root INTO DATA(lx).
      out->write( |Error: { lx->get_text( ) }| ).
      out->write( lx->get_source_position( ) ).
  ENDTRY.
ENDMETHOD.
```

---

## 11. Anti-Patterns

### EX-AP-01 🔴 — Empty CATCH block (exception swallowing)

```abap
" ❌ WRONG — the exception is swallowed completely → silent failure, undefined state
TRY.
    result = get_data( lv_id ).
  CATCH cx_root.
    " nothing                 " ← a developer will spend hours debugging why there is no data
ENDTRY.

" ✅ CORRECT — at least log, re-raise, or set an explicit fallback
TRY.
    result = get_data( lv_id ).
  CATCH zcx_not_found.
    result = default_value( ).   " explicit fallback — intentional
  CATCH cx_root INTO DATA(lx).
    log_error( lx ).
    RAISE EXCEPTION lx.          " re-raise if it cannot be recovered
ENDTRY.
```

---

### EX-AP-02 🔴 — CATCH cx_root everywhere (Pokemon exception: "gotta catch 'em all")

```abap
" ❌ WRONG — catch all everywhere hides real errors
METHOD process.
  TRY.
      step_a( ).
    CATCH cx_root.   " ← step_a can fail for many reasons — all hidden
  ENDTRY.
  TRY.
      step_b( ).
    CATCH cx_root.   " ← same problem
  ENDTRY.
ENDMETHOD.

" ✅ CORRECT — catch specific, let unexpected propagate
METHOD process.
  TRY.
      step_a( ).
      step_b( ).
    CATCH zcx_validation_error INTO DATA(lx_val).
      handle_validation( lx_val ).
    CATCH zcx_not_found INTO DATA(lx_nf).
      handle_not_found( lx_nf ).
    " no cx_root here → propagates to the caller
    " (add a cx_root handler only at the true boundary)
  ENDTRY.
ENDMETHOD.
```

---

### EX-AP-03 🟠 — Using exceptions for normal control flow

```abap
" ❌ WRONG — exception for a normal case (not an error)
METHOD get_first_open_travel.
  TRY.
      result = lt_travels[ status = 'O' ].  " raises cx_sy_itab_line_not_found
    CATCH cx_sy_itab_line_not_found.
      result = VALUE #( ).   " empty = no open travel
  ENDTRY.

" ✅ CORRECT — use VALUE OPTIONAL for a normal case (not an error)
METHOD get_first_open_travel.
  result = VALUE #( lt_travels[ status = 'O' ] OPTIONAL ).
  " returns the initial value if nothing is found — no TRY/CATCH needed
```

---

### EX-AP-04 🟠 — RAISE EXCEPTION TYPE cx_root directly

```abap
" ❌ WRONG — syntax error (cx_root is abstract); also too generic for the caller
IF lv_id IS INITIAL.
  RAISE EXCEPTION TYPE cx_root.
ENDIF.

" ✅ CORRECT — use a specific exception class
IF lv_id IS INITIAL.
  RAISE EXCEPTION TYPE zcx_invalid_parameter
    EXPORTING textid = zcx_invalid_parameter=>travel_id_empty.
ENDIF.
```

---

### EX-AP-05 🟠 — Not chaining the exception when wrapping (root cause lost)

```abap
" ❌ WRONG — the root cause is lost when wrapping
TRY.
    lo_db->read( lv_id ).
  CATCH zcx_db_error INTO DATA(lx_db).
    RAISE EXCEPTION TYPE zcx_business_error.   " ← lx_db is lost!
ENDTRY.

" ✅ CORRECT — chain with PREVIOUS
TRY.
    lo_db->read( lv_id ).
  CATCH zcx_db_error INTO DATA(lx_db).
    RAISE EXCEPTION TYPE zcx_business_error
      EXPORTING previous = lx_db.    " ← root cause preserved
ENDTRY.
```

---

### EX-AP-06 🟡 — CATCH in the wrong order (parent before specific)

```abap
" ❌ WRONG — zcx_validation is unreachable because cx_root catches everything first
TRY.
    validate_travel( ls_travel ).
  CATCH cx_root INTO DATA(lx).         " catches EVERYTHING
    log_error( lx ).
  CATCH zcx_travel_validation.         " DEAD CODE — never reached
    " specific handling...
ENDTRY.

" ✅ CORRECT — specific first, general after
TRY.
    validate_travel( ls_travel ).
  CATCH zcx_travel_validation INTO DATA(lx_val).   " specific first
    handle_validation( lx_val ).
  CATCH cx_root INTO DATA(lx_any).                 " general after
    log_unexpected( lx_any ).
    RAISE EXCEPTION lx_any.
ENDTRY.
```

---

### EX-AP-07 🟡 — Exception class with the wrong prefix or a name that is too generic

```abap
" ❌ WRONG — does not follow the naming convention
CLASS zcl_error DEFINITION ...        " ← prefix ZCL_, not ZCX_
CLASS zcx_error DEFINITION ...        " ← too generic, says nothing
CLASS zcx_my_exception DEFINITION ... " ← 'my' carries no meaning

" ✅ CORRECT — ZCX_ prefix, name describes the domain + error type
CLASS zcx_travel_validation   DEFINITION ... " domain: travel, type: validation
CLASS zcx_booking_not_found   DEFINITION ... " domain: booking, type: not_found
CLASS zcx_payment_timeout     DEFINITION ... " domain: payment, type: timeout
CLASS zcx_config_missing      DEFINITION ... " domain: config, type: missing
```

---

## 12. Sources

| Topic | URL |
|---|---|
| Exception Categories (SAP Help) | https://help.sap.com/doc/abapdocu_750_index_htm/7.50/en-US/abenexception_categories.htm |
| RAISE EXCEPTION — SAP Help | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapraise_exception_class.htm |
| TRY / CATCH / CLEANUP — SAP Help | https://eduardocopat.github.io/abap-docs/7.54/abapcatch_try/ |
| RESUME — SAP Help | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapresume.htm |
| RESUME — ABAP Docs | https://eduardocopat.github.io/abap-docs/7.54/abapresume/ |
| RAISE RESUMABLE — ABAP Docs | https://eduardocopat.github.io/abap-docs/7.54/abapraise_exception_class/ |
| Exception Chaining (PREVIOUS) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapraise_exception_class.htm |
| if_t100_message Usage | https://help.sap.com/doc/abapdocu_750_index_htm/7.50/en-US/abenexception_texts_t100.htm |
| if_t100_message Example | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abenmessage_interface_abexa.htm |
| ABAP Cheat Sheet — Exceptions | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/27_Exceptions.md |
| Exception Pitfalls (blog) | https://thinkingsideways.net/code/abap-exceptions.html |
| TRY and RETRY, CATCH and RESUME | https://blogs.sap.com/2016/07/07/try-and-retry-catch-and-resume/ |
| Exception Class with T100 | http://zevolving.com/2013/04/exception-class-to-use-messages-from-t100/ |
| Handling old-style errors via exceptions | https://blogs.sap.com/2017/01/24/handling-old-style-errors-via-class-based-exceptions/ |
| software-heroes — Exception Classes | https://software-heroes.com/en/blog/abap-oo-exception-classes |
| Clean ABAP — Error Handling | https://github.com/SAP/styleguides/blob/main/clean-abap/CleanABAP.md#error-handling |