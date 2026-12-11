# ABAP Core Domain — Router & Rules

## When to Read This File

Activate when the user mentions any of the following keywords:

**Language & Syntax:** `ABAP`, `class`, `interface`, `method`, `DATA`, `TYPES`, `CONSTANTS`,
`FIELD-SYMBOL`, `ASSIGN`, `CAST`, `inline declaration`, `VALUE #`, `COND #`, `SWITCH #`,
`REDUCE #`, `FILTER #`, `CORRESPONDING #`, `LOOP AT`, `READ TABLE`, `SORT`, `COLLECT`,
`string template`, `constructor expression`, `NEW`, `REF #`, `table expression`

**SQL:** `SELECT`, `Open SQL`, `ABAP SQL`, `FOR ALL ENTRIES`, `CTE`, `WITH ... AS`,
`UNION`, `JOIN`, `GROUP BY`, `HAVING`, `OFFSET`, `UP TO n ROWS`, `INTO @DATA`

**Error Handling:** `exception`, `cx_`, `cx_root`, `cx_static_check`, `cx_dynamic_check`,
`cx_no_check`, `RAISE EXCEPTION`, `TRY CATCH`, `CLEANUP`, `RESUMABLE`, `RAISE SHORTDUMP`

**Code Quality:** `clean ABAP`, `Clean Core`, `Hungarian notation`, `naming convention`,
`single responsibility`, `method length`, `ABAP Unit`, `test double`, `CUT`, `FOR TESTING`,
`RISK LEVEL`, `DURATION SHORT`, `cl_abap_unit_assert`

**Enhancement:** `BAdI`, `enhancement spot`, `enhancement point`, `GET BADI`, `CALL BADI`,
`SE18`, `SE19`, `kernel BAdI`, `filter BAdI`, `implicit enhancement`, `explicit enhancement`

**Released APIs & Cloud:** `released class`, `cl_abap_context_info`, `cl_system_uuid`,
`xco_cp`, `cl_bali_log`, `ABAP Cloud`, `ABAP for Cloud Development`, `forbidden keyword`,
`C1 release`, `C0 release`, `ATC`, `ABAP_CLOUD_READINESS`, `tier-1`, `tier-2`,
`COMMIT WORK forbidden`, `WRITE forbidden`, `released API`, `Steampunk`

---

## MANDATORY Rules for All ABAP Core Responses

### Rule R1 — Mandatory Environment Check

Before writing any code, identify the environment:

```
ECC (≤ ABAP 7.52):
  ✅ Full classic ABAP syntax
  ✅ WRITE, SUBMIT, CALL TRANSACTION, AUTHORITY-CHECK
  ✅ Unreleased Function Modules
  ⚠️ INTO @DATA(...), @host escaping: from 7.40 SP08 — check SY-SAPRL / SP level
  ⚠️ CTE (WITH ... AS): from 7.51 (not on ECC) — window expressions (OVER) are newer than 7.54: verify in the ABAP keyword docs for your release
  ⚠️ cl_abap_testdouble: from 7.40 SP10 — older systems need hand-written test doubles

S/4HANA On-Premise 2020/21 (ABAP 7.55/7.56):
  ✅ Full modern ABAP syntax (inline, VALUE, COND, REDUCE, FILTER)
  ✅ CTE, INTO @DATA
  ⚠️ Window expressions (OVER): do not assume; verify per release
  ✅ cl_abap_testdouble
  ⚠️ EML (transactional buffer) test doubles: from 7.57, not yet in 7.55/7.56
  ✅ Both classic and Cloud syntax are allowed
  ⚠️ ABAP Cloud restrictions are not mandatory but recommended

S/4HANA Cloud Public / BTP Steampunk:
  ✅ Modern ABAP syntax
  ✅ Released APIs (C1 contract) only
  ✅ ABAP SQL with @host variables is mandatory
  ❌ COMMIT WORK, ROLLBACK WORK → use COMMIT ENTITIES
  ❌ WRITE, SUBMIT, CALL TRANSACTION, CALL SCREEN
  ✅ AUTHORITY-CHECK OBJECT — allowed, with released/own auth objects (IAM app + business role grant them)
  ❌ SELECT * → ATC warning/error
  ❌ Unreleased FM/class
  ❌ Classic BAdI (SE18/SE19) → use Kernel BAdI with C1 release
  ❌ Direct DB INSERT/UPDATE/DELETE (outside the RAP save sequence)
  ❌ OPEN DATASET (file I/O)
```

If the user does not state the environment → **ask immediately** before answering.

---

### Rule R2 — Clean ABAP First

Apply Clean ABAP principles by default in every code example:

```
Naming (independent of environment):
  ✅ Classes:   ZCL_ORDER_PROCESSOR (not ZCL_HELPER, ZCL_UTIL, ZCL_MANAGER)
  ✅ Methods:   get_travel( ), create_booking( ), validate_dates( )
  ✅ Variables: travel_id, travels, booking (not lv_travel_id, lt_tab, ls_struct)
  ⚠️ Exception: the lv_/lt_/ls_ prefixes are still common on ECC/On-Prem — acceptable if the codebase already uses them
  ✅ Constants: MAX_TRAVEL_COUNT, STATUS_OPEN (ALL_CAPS SNAKE_CASE)
  ✅ Interfaces: ZIF_TRAVEL_PROCESSOR (not ZIF_INTF)

Methods:
  ✅ Single responsibility — one method does one thing
  ✅ Max ~20 ABAP statements per method (guideline from Clean ABAP)
  ✅ RETURNING for a single output instead of EXPORTING when possible
  ✅ Avoid CHANGING unless the parameter really needs to be mutated

Booleans:
  ✅ abap_true / abap_false (not 'X' / ' ')
  ✅ IF lv_flag = abap_true (not IF lv_flag = 'X')
  ✅ XSDBOOL( condition ) to convert a condition → boolean

Comments:
  ✅ A comment explains "why", not "what"
  ❌ Avoid commented-out code
  ❌ Avoid comments that explain obvious code (self-documenting code)
```

---

### Rule R3 — ABAP SQL Pushdown

Before writing any SELECT, check:

```
1. Is there a SELECT *? → Replace with SELECT field1, field2, ...
2. Is the SELECT inside a LOOP? → N+1 problem → use FAE or JOIN
3. Does FOR ALL ENTRIES IN check IS NOT INITIAL? → Mandatory!
4. Can a CTE (WITH...AS) simplify a complex subquery?
5. ORDER BY on a non-indexed field with large data? → Add a secondary index
6. Can logic be pushed down to HANA with CASE/COALESCE in the SELECT?
```

Preferred patterns (best → worst):
```
1. Direct JOIN in the SELECT (best — 1 roundtrip)
2. FOR ALL ENTRIES IN (good for large lookup tables)
3. CTE WITH...AS (good for complex data analysis)
4. Subquery (be careful with correlated subqueries)
5. LOOP AT + SELECT SINGLE (avoid — N+1 problem)
```

---

### Rule R4 — Exception Handling Standards

```
Hierarchy rule:
  cx_static_check  → recoverable error, caller MUST handle (declare RAISING)
  cx_dynamic_check → programming error, RAISING optional (caller should handle)
  cx_no_check      → fatal system error, do NOT declare in RAISING

Custom exception rule (Z_ prefix):
  ZCX_BUSINESS_ERROR  → business rule violation (inherits cx_static_check)
  ZCX_VALIDATION_ERROR → input validation fail (inherits cx_static_check)
  ZCX_TECHNICAL_ERROR  → technical/system error (inherits cx_dynamic_check)

Mandatory pattern:
  ✅ RAISE EXCEPTION TYPE zcx_my_error (never use cx_root directly)
  ✅ TRY...CATCH cx_specific (catch specific first, parent after)
  ✅ CATCH cx_root only at a boundary (top-level handler)
  ❌ CATCH cx_root and then ignoring it (empty CATCH block)
  ❌ RAISE EXCEPTION TYPE cx_root directly
```

---

### Rule R5 — Released API Check for ABAP Cloud

Before using any class/FM/table in an ABAP Cloud context:

```
Checklist:
  1. Check in ADT: you must see a "Released" contract C1 or C2
  2. No release info visible → DO NOT USE, find an alternative
  3. Use the XCO library (xco_cp_*) when possible — this is the recommended Cloud API
  4. Check ABAP Cheat Sheet 22: Released ABAP Classes
     https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md

Tier concept:
  Tier-1 (ABAP Cloud): released APIs only → release contract C1/C2
  Tier-2 (Standard ABAP): classic APIs OK, but must NOT be called directly from Tier-1
  Pattern: Tier-1 class → calls Tier-2 wrapper class (C1 released interface) → Tier-2 logic
```

---

## Domain File Routing

| User asks about... | Read file |
|---|---|
| Modern syntax, inline decl, VALUE #, COND #, REDUCE, FILTER, CORRESPONDING | `references/modern-syntax.md` |
| Clean ABAP, naming, method design, boolean, comments, SOLID | `references/clean-abap.md` |
| SELECT, Open SQL, CTE, FAE, JOIN, GROUP BY, pagination, HANA functions | `references/abap-sql.md` |
| Exception class, cx_*, RAISE EXCEPTION, TRY/CATCH, resume | `references/exception-classes.md` |
| BAdI, enhancement spot, GET BADI, CALL BADI, implicit/explicit enhancement | `references/badi-enhancement.md` |
| Released class, cl_abap_context_info, cl_system_uuid, xco_cp, XCO library | `domain/clean-core/references/released-classes.md` |
| ABAP Cloud restriction, forbidden keyword, COMMIT WORK, WRITE, tier-1/2 | `domain/clean-core/references/abap-cloud-rules.md` |
| ABAP Unit test, FOR TESTING, cl_abap_unit_assert, test double, CUT | `references/unit-testing.md` |

**Cross-domain routing:**
- ABAP + RAP → also read `domain/rap/DOMAIN.md` (EML, behavior implementation)
- ABAP + CDS → also read `domain/cds/DOMAIN.md` (annotation, VDM)
- Released classes in a RAP handler → read both `domain/clean-core/references/released-classes.md` and the RAP domain
- Clean core / extension style / ABAP Cloud rules → `domain/clean-core/DOMAIN.md`

---

## Quick Anti-Pattern Guard

Scan before answering ABAP code questions — flag immediately if detected:

| Detected Pattern | Violation | Fix |
|---|---|---|
| `SELECT * FROM` | AP-ABAP-01 🔴 | List the required fields |
| `FOR ALL ENTRIES` without an `IS NOT INITIAL` check | AP-ABAP-02 🔴 | Add an `IF lt_keys IS NOT INITIAL` guard |
| `MODIFY lt_table FROM ls_row` inside a LOOP | AP-ABAP-03 🟠 | Use `ASSIGNING FIELD-SYMBOL(<fs>)` |
| `COMMIT WORK` in an ABAP Cloud context | AP-CLOUD/RAP 🔴 | `COMMIT ENTITIES` (RAP) or wrong phase |
| `AUTHORITY-CHECK` on an unreleased SAP auth object in ABAP Cloud | AP-CLOUD-02 🔴 | Own/released auth object, checked in RAP authorization handlers |
| `CALL FUNCTION` without verifying C1 release | AP-CLOUD-03 🟠 | Check the release contract in ADT |
| `WRITE:` statement in a Cloud context | AP-CLOUD-04 🟠 | `if_oo_adt_classrun~main` / `out->write` |
| Direct `INSERT/UPDATE/DELETE` on a table in Cloud | AP-CLOUD-05 🟠 | Use EML (MODIFY ENTITIES) |
| Hungarian notation `lv_`, `lt_`, `ls_` in ABAP Cloud | AP-ABAP-05 🟡 | Intent-revealing names |
| Method longer than 50 statements | AP-ABAP-06 🟡 | Split into single-responsibility methods |
| `IF lv_flag = 'X'` | Clean ABAP 🟡 | `IF lv_flag = abap_true` |
| `RAISE EXCEPTION TYPE cx_root` | R4 🟠 | Use a cx_static_check/cx_dynamic_check subclass |
| `CATCH cx_root.` (empty / catch all) | R4 🟠 | Catch specific exception, log, re-raise |
| Classic BAdI `SE18/SE19` in Cloud | R1 🔴 | Kernel BAdI with C1 release |
| `READ TABLE lt_tab WITH KEY` (linear search on a sorted table) | Perf 🟡 | Use a table expression `lt_tab[ key = val ]` or BINARY SEARCH |

---

## ABAP Core Lifecycle Visual

```
┌───────────────────────────────────────────────────────────────┐
│                    ABAP DEVELOPMENT FLOW                      │
│                                                               │
│  1. DESIGN                                                    │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │  Define Interface (ZIF_*)                               │  │
│  │  → Declare methods with IMPORTING/RETURNING/RAISING     │  │
│  │  → Keep methods focused (single responsibility)         │  │
│  └────────────────────────┬────────────────────────────────┘  │
│                           ▼                                   │
│  2. IMPLEMENT                                                 │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │  ZCL_* implements ZIF_*                                 │  │
│  │  → Inline declarations (DATA(x) = ...)                  │  │
│  │  → Constructor expressions (VALUE #, COND #, REDUCE #)  │  │
│  │  → ABAP SQL pushdown (no SELECT inside LOOP)            │  │
│  │  → Exception classes (TRY / CATCH cx_* / ENDTRY)        │  │
│  └────────────────────────┬────────────────────────────────┘  │
│                           ▼                                   │
│  3. EXTEND (Enhancement Framework)                            │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │  Kernel BAdI (C1 released) ← ABAP Cloud                 │  │
│  │  Classic BAdI (SE18/SE19)  ← ECC/On-Prem only           │  │
│  │  Enhancement Spot          ← implicit/explicit points   │  │
│  └────────────────────────┬────────────────────────────────┘  │
│                           ▼                                   │
│  4. TEST                                                      │
│  ┌─────────────────────────────────────────────────────────┐  │
│  │  ABAP Unit (FOR TESTING)                                │  │
│  │  → ltc_* test class (RISK LEVEL HARMLESS)               │  │
│  │  → GIVEN / WHEN / THEN pattern                          │  │
│  │  → Test doubles (CL_ABAP_TESTDOUBLE)                    │  │
│  │  → cl_abap_unit_assert=>assert_equals / assert_true     │  │
│  └─────────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────────┘

Exception Class Hierarchy:
  cx_root
    ├── cx_static_check   ← recoverable; RAISING mandatory
    │     └── ZCX_BUSINESS_ERROR, ZCX_VALIDATION_ERROR
    ├── cx_dynamic_check  ← programming error; RAISING optional
    │     └── ZCX_INVALID_PARAMETER
    └── cx_no_check       ← fatal; do NOT declare in RAISING
          └── cx_sy_* (system exceptions)

ABAP SQL Pushdown Priority:
  HANA DB Layer  ←── Best: JOIN, CTE, CASE/COALESCE in SELECT
       │
       ▼
  ABAP Buffer   ←── Internal table ops (VALUE, FILTER, REDUCE)
       │
       ▼
  ABAP Loop     ←── AVOID: SELECT inside LOOP = N+1 queries
```

---

## Code Skeleton Templates

### Template 1 — Clean ABAP Class with Interface

```abap
"! <p class="shorttext synchronized" lang="en">Travel Processor — processes travel requests</p>
CLASS zcl_travel_processor DEFINITION
  PUBLIC FINAL
  CREATE PUBLIC.

  PUBLIC SECTION.
    INTERFACES zif_travel_processor.

    " Dependency injection: the repository is passed in (test doubles in unit tests)
    METHODS constructor
      IMPORTING travel_repository TYPE REF TO zif_travel_repository.

  PRIVATE SECTION.
    DATA travel_repository TYPE REF TO zif_travel_repository.

    METHODS validate_travel
      IMPORTING travel        TYPE zs_travel_data
      RAISING   zcx_validation_error.

    METHODS calculate_price
      IMPORTING travel        TYPE zs_travel_data
      RETURNING VALUE(result) TYPE p LENGTH 10 DECIMALS 2.

ENDCLASS.

CLASS zcl_travel_processor IMPLEMENTATION.

  METHOD constructor.
    me->travel_repository = travel_repository.
  ENDMETHOD.

  METHOD zif_travel_processor~create_travel.
    " Validate input
    validate_travel( travel ).

    " Calculate derived fields
    DATA(price) = calculate_price( travel ).

    " Persist via repository (not direct DB)
    result = travel_repository->save(
      VALUE zs_travel_data( BASE travel
        total_price = price
        status      = zcl_travel_constants=>status_open
      )
    ).
  ENDMETHOD.

  METHOD validate_travel.
    IF travel-begin_date IS INITIAL.
      RAISE EXCEPTION TYPE zcx_validation_error
        EXPORTING textid = zcx_validation_error=>begin_date_required.
    ENDIF.

    IF travel-end_date < travel-begin_date.
      RAISE EXCEPTION TYPE zcx_validation_error
        EXPORTING textid = zcx_validation_error=>end_date_before_begin.
    ENDIF.
  ENDMETHOD.

  METHOD calculate_price.
    " Single-responsibility: only price logic here
    result = travel-base_price * ( 1 + travel-surcharge_pct / 100 ).
  ENDMETHOD.

ENDCLASS.
```

---

### Template 2 — Modern ABAP SQL Patterns

```abap
" ✅ CTE with JOIN — complex query in 1 roundtrip
WITH
  +bookings_summary AS (
    SELECT booking~travel_id,
           COUNT( * )          AS booking_count,
           SUM( booking~price ) AS total_price
      FROM zbooking AS booking
     GROUP BY booking~travel_id
  )
SELECT travel~travel_id,
       travel~agency_id,
       travel~begin_date,
       travel~end_date,
       bs~booking_count,
       bs~total_price
  FROM ztravel AS travel
  LEFT OUTER JOIN +bookings_summary AS bs
    ON bs~travel_id = travel~travel_id
 WHERE travel~status   = @status
   AND travel~begin_date >= @date_from
 ORDER BY travel~begin_date
  INTO TABLE @DATA(lt_result).

" ✅ FOR ALL ENTRIES — with mandatory IS NOT INITIAL guard
IF lt_travel_keys IS NOT INITIAL.
  SELECT travel_id, agency_id, status
    FROM ztravel
    FOR ALL ENTRIES IN @lt_travel_keys
    WHERE travel_id = @lt_travel_keys-travel_id
    INTO TABLE @DATA(lt_travels).
ENDIF.

" ✅ Pagination with OFFSET/FETCH
SELECT travel_id, agency_id, begin_date
  FROM ztravel
 ORDER BY begin_date DESCENDING
  INTO TABLE @DATA(lt_page)
  UP TO @lv_page_size ROWS
  OFFSET @lv_offset.
```

---

### Template 3 — ABAP Unit Test (GIVEN / WHEN / THEN)

```abap
CLASS ltc_travel_processor DEFINITION FINAL FOR TESTING
  RISK LEVEL HARMLESS
  DURATION SHORT.

  PRIVATE SECTION.
    DATA cut TYPE REF TO zcl_travel_processor.  " Class Under Test
    DATA mock_repository TYPE REF TO zif_travel_repository.  " typed as the interface

    METHODS setup.         " runs before EACH test
    METHODS teardown.      " runs after EACH test

    METHODS valid_travel_creates_record     FOR TESTING.
    METHODS missing_begin_date_raises_error FOR TESTING.

ENDCLASS.

CLASS ltc_travel_processor IMPLEMENTATION.

  METHOD setup.
    " Create mock for repository dependency
    mock_repository ?= cl_abap_testdouble=>create( 'ZIF_TRAVEL_REPOSITORY' ).

    " Inject mock into CUT (constructor injection)
    cut = NEW zcl_travel_processor( travel_repository = mock_repository ).
  ENDMETHOD.

  METHOD teardown.
    CLEAR: cut, mock_repository.
  ENDMETHOD.

  METHOD valid_travel_creates_record.
    " GIVEN — valid travel data
    DATA(travel) = VALUE zs_travel_data(
      begin_date  = '20250101'
      end_date    = '20250110'
      agency_id   = 'AG001'
      base_price  = '1000.00'
    ).

    " Set up mock expectation: configure_call, then the call to configure
    " (ignore_all_parameters because the CUT passes an enriched structure)
    cl_abap_testdouble=>configure_call( mock_repository
      )->returning( VALUE zs_travel_data( BASE travel travel_id = '000001' )
      )->ignore_all_parameters( ).
    mock_repository->save( travel ).

    " WHEN — call method under test
    TRY.
        DATA(result) = cut->zif_travel_processor~create_travel( travel ).

        " THEN — verify result
        cl_abap_unit_assert=>assert_not_initial(
          act  = result-travel_id
          msg  = 'Travel ID should be assigned after creation' ).

      CATCH zcx_validation_error INTO DATA(lx_err).
        cl_abap_unit_assert=>fail(
          msg = |Unexpected error: { lx_err->get_text( ) }| ).
    ENDTRY.
  ENDMETHOD.

  METHOD missing_begin_date_raises_error.
    " GIVEN — travel with missing begin_date
    DATA(travel) = VALUE zs_travel_data(
      end_date   = '20250110'
      agency_id  = 'AG001'
      " begin_date intentionally left empty
    ).

    " WHEN / THEN — expect exception
    TRY.
        cut->zif_travel_processor~create_travel( travel ).
        cl_abap_unit_assert=>fail(
          msg = 'Expected zcx_validation_error to be raised' ).

      CATCH zcx_validation_error.
        " ✅ Expected — test passes
    ENDTRY.
  ENDMETHOD.

ENDCLASS.
```

---

## Sources

| Topic | URL |
|---|---|
| ABAP Keyword Documentation | https://help.sap.com/doc/abapdocu/latest/en-US/index.htm |
| ABAP Cheat Sheets (GitHub) | https://github.com/SAP-samples/abap-cheat-sheets |
| Clean ABAP Style Guide | https://github.com/SAP/styleguides/blob/main/clean-abap/CleanABAP.md |
| Released ABAP Classes (Cheat Sheet 22) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
| ABAP for Cloud Development | https://help.sap.com/docs/abap-cloud/abap-concepts/abap-for-cloud-development |
| ABAP SQL (Open SQL) | https://help.sap.com/doc/abapdocu/latest/en-US/index.htm?file=abenabap_sql.htm |
| Exception Classes | https://help.sap.com/doc/abapdocu/latest/en-US/index.htm?file=abenexception_classes.htm |
| ABAP Unit Testing | https://help.sap.com/doc/abapdocu/latest/en-US/index.htm?file=abenabap_unit.htm |
| BAdI Concept | https://help.sap.com/docs/ABAP_PLATFORM_NEW/b5670aaaa2364a29935f40b16499972d/5cd7d1a6a4ad1b78e10000000a174cb4.html |
| Environment Matrix | `references/environment-matrix.md` (local) |
| Anti-Patterns Reference | `references/anti-patterns.md` (local) |