# ABAP Core — Modern Syntax

> **Read this file when:** the user asks about inline declarations, constructor expressions (VALUE, COND, SWITCH,
> REDUCE, FILTER, CORRESPONDING, NEW, CAST, CONV, REF), string templates, table expressions,
> LOOP AT … WHERE, LOOP AT … GROUP BY, ASSIGNING FIELD-SYMBOL, shorthand assignments (`+=`, `&&=`),
> or any "how do I write X in modern ABAP / clean ABAP" question.

> **Availability:** Most syntax in this file is available from **ABAP 7.40+** (S/4HANA 1809+).
> Some features (REDUCE, GROUP BY) from **7.50+**. See each section for the exact version.
> Classic ABAP (ECC ≤ 7.52) supports most of it, but check each feature.

---

## Table of Contents

1. [Inline Declarations](#1-inline-declarations)
2. [Constructor Expressions — VALUE and NEW](#2-constructor-expressions--value-and-new)
3. [Constructor Expressions — COND and SWITCH](#3-constructor-expressions--cond-and-switch)
4. [Constructor Expressions — REDUCE](#4-constructor-expressions--reduce)
5. [Constructor Expressions — FILTER](#5-constructor-expressions--filter)
6. [Constructor Expressions — CORRESPONDING](#6-constructor-expressions--corresponding)
7. [Constructor Expressions — CAST, CONV, REF](#7-constructor-expressions--cast-conv-ref)
8. [String Templates](#8-string-templates)
9. [Table Expressions](#9-table-expressions)
10. [LOOP AT — Modern Variants](#10-loop-at--modern-variants)
11. [Shorthand Assignments](#11-shorthand-assignments)
12. [Predicative Method Calls](#12-predicative-method-calls)
13. [Anti-Patterns](#13-anti-patterns)
14. [Sources](#14-sources)

---

## 1. Inline Declarations

**Available from:** ABAP 7.40

Declare a variable where it is used — no `DATA` block at the top of the method.

```abap
" ✅ Inline declaration with DATA(...)
LOOP AT lt_travels INTO DATA(ls_travel).
  " ls_travel is declared and typed automatically from lt_travels
ENDLOOP.

" ✅ Inline with SELECT
SELECT travel_id, agency_id, status
  FROM ztravel
  WHERE status = 'O'
  INTO TABLE @DATA(lt_open_travels).

" ✅ Inline with method call
DATA(lv_user) = cl_abap_context_info=>get_user_alias( ).

" ✅ Inline field symbol
LOOP AT lt_travels ASSIGNING FIELD-SYMBOL(<ls_travel>).
  <ls_travel>-status = 'X'.   " modify in-place, no MODIFY needed
ENDLOOP.

" ✅ Inline with READ TABLE
READ TABLE lt_travels ASSIGNING FIELD-SYMBOL(<ls>)
  WITH KEY travel_id = lv_id.
IF sy-subrc = 0.
  <ls>-status = 'A'.
ENDIF.
```

```abap
" ❌ Classic — verbose, declared far from where it is used
DATA ls_travel TYPE zs_travel.
DATA lt_open_travels TYPE TABLE OF zs_travel.
DATA lv_user TYPE syuname.

LOOP AT lt_travels INTO ls_travel.
  ...
ENDLOOP.

SELECT travel_id, agency_id, status
  FROM ztravel
  INTO TABLE lt_open_travels.

lv_user = sy-uname.
```

> ⚠️ **Note:** An inline-declared variable is visible from the declaration to the end of the enclosing block (method/loop).
> You cannot redeclare the same name in the same scope.

---

## 2. Constructor Expressions — VALUE and NEW

**Available from:** ABAP 7.40

### VALUE — build a structure or internal table inline

```abap
" ✅ Build a structure
DATA(ls_travel) = VALUE zs_travel(
  travel_id  = '000001'
  agency_id  = 'AG001'
  begin_date = '20250101'
  end_date   = '20250110'
  status     = 'O'
).

" ✅ Build an internal table with several rows
DATA(lt_travels) = VALUE ztt_travel(
  ( travel_id = '000001' agency_id = 'AG001' status = 'O' )
  ( travel_id = '000002' agency_id = 'AG002' status = 'A' )
).

" ✅ Common factor (factor hoist) — shared fields written once
DATA(lt_range) = VALUE RANGE OF s_travel_id(
  sign   = 'I'
  option = 'EQ'
  ( low = '000001' )
  ( low = '000002' )
  ( low = '000003' )
).

" ✅ BASE — append to an existing table/structure
DATA(lt_more) = VALUE ztt_travel(
  BASE lt_travels                           " keep existing rows
  ( travel_id = '000003' status = 'X' )    " add a new row
).

" ✅ BASE for a structure — override one field only
DATA(ls_updated) = VALUE zs_travel(
  BASE ls_travel
  status = 'A'             " only status changes, other fields keep their values
).

" ✅ VALUE with a FOR loop
DATA(lt_ids) = VALUE ztt_travel_id(
  FOR ls IN lt_travels
  ( travel_id = ls-travel_id )
).
```

### NEW — create an object reference inline

```abap
" ✅ Create an object without a helper variable
DATA(lo_processor) = NEW zcl_travel_processor(
  travel_repository = lo_repo
).

" ✅ Chain right after NEW (no DATA variable needed if used once)
NEW zcl_travel_processor( lo_repo )->process( ls_travel ).

" ✅ NEW instead of CREATE OBJECT (ABAP Cloud: CREATE OBJECT raises a warning)
" ❌ Classic:
" CREATE OBJECT lo_processor EXPORTING travel_repository = lo_repo.
```

---

## 3. Constructor Expressions — COND and SWITCH

**Available from:** ABAP 7.40

### COND — complex conditions (several different conditions)

```abap
" ✅ COND instead of IF/ELSEIF/ENDIF
DATA(lv_priority_text) = COND string(
  WHEN ls_travel-priority > 3 AND ls_travel-due_date <= sy-datum THEN 'Critical'
  WHEN ls_travel-priority > 2                                     THEN 'Medium'
  ELSE                                                                 'Low'
).

" ✅ Inside a string template
out->write( |Status: { COND #(
  WHEN ls_travel-status = 'O' THEN 'Open'
  WHEN ls_travel-status = 'A' THEN 'Accepted'
  WHEN ls_travel-status = 'X' THEN 'Cancelled'
  ELSE                              'Unknown'
) }| ).

" ✅ COND with abap_true / abap_false
DATA(lv_is_overdue) = COND abap_bool(
  WHEN ls_travel-end_date < sy-datum
   AND ls_travel-status  <> 'X'  THEN abap_true
  ELSE                                 abap_false
).
```

```abap
" ❌ Classic — verbose
DATA lv_priority_text TYPE string.
IF ls_travel-priority > 3 AND ls_travel-due_date <= sy-datum.
  lv_priority_text = 'Critical'.
ELSEIF ls_travel-priority > 2.
  lv_priority_text = 'Medium'.
ELSE.
  lv_priority_text = 'Low'.
ENDIF.
```

### SWITCH — map one field to several values

```abap
" ✅ SWITCH instead of CASE/ENDCASE when mapping one variable → one value
DATA(lv_status_text) = SWITCH string( ls_travel-status
  WHEN 'O' THEN 'Open'
  WHEN 'A' THEN 'Accepted'
  WHEN 'X' THEN 'Cancelled'
  ELSE          'Unknown'
).

" ✅ SWITCH directly in a method call
notify_agency(
  agency_id = ls_travel-agency_id
  message   = SWITCH #( ls_travel-status
                WHEN 'A' THEN 'Your travel was accepted'
                WHEN 'X' THEN 'Your travel was cancelled'
                ELSE          'Travel status changed' )
).
```

> **COND vs SWITCH:**
> - `COND` → several independent conditions; each WHEN can check a different field
> - `SWITCH` → map one field/variable to several values (cleaner when the source is a single field)

---

## 4. Constructor Expressions — REDUCE

**Available from:** ABAP 7.50

Compute one aggregate value from the contents of an internal table.

```abap
" ✅ Sum — compute a total
DATA(lv_total_price) = REDUCE p_length_10_dec2(
  INIT total = CONV p( '0.00' )
  FOR ls IN lt_bookings
  NEXT total += ls-flight_price
).

" ✅ String concatenation — join values
DATA(lv_agency_list) = REDUCE string(
  INIT result TYPE string
       sep    TYPE string
  FOR ls IN lt_travels
  NEXT result &&= sep && ls-agency_id
       sep     = ', '
).
" Result: 'AG001, AG002, AG003'

" ✅ Count with a WHERE filter
DATA(lv_open_count) = REDUCE i(
  INIT count = 0
  FOR ls IN lt_travels WHERE ( status = 'O' )
  NEXT count += 1
).

" ✅ REDUCE building an internal table (accumulator pattern)
DATA(lt_duplicates) = REDUCE ztt_travel(
  INIT result = VALUE ztt_travel( )
  FOR GROUPS grp OF ls IN lt_travels
    GROUP BY ls-agency_id
  NEXT result = COND #(
    WHEN GROUP SIZE > 1
    THEN VALUE #( BASE result ( agency_id = grp ) )
    ELSE result )
).
```

> ⚠️ **Readability note:** REDUCE is powerful, but complex nested REDUCE makes code
> hard to read and impossible to debug in ADT. If the logic needs more than 2-3 NEXT statements,
> consider LOOP AT instead of REDUCE.

---

## 5. Constructor Expressions — FILTER

**Available from:** ABAP 7.40 (needs a sorted/hashed table)

Build a new internal table from an existing one based on a condition.

```abap
" ✅ FILTER with WHERE — requires sorted/hashed table key
TYPES ztt_travel_sorted TYPE SORTED TABLE OF zs_travel
  WITH UNIQUE KEY travel_id
  WITH NON-UNIQUE SORTED KEY key_status COMPONENTS status.

SELECT travel_id, agency_id, status
  FROM ztravel
  INTO TABLE @DATA(lt_sorted_travels)
  ORDER BY travel_id.

" Filter to 'Open' travels only
DATA(lt_open) = FILTER ztt_travel_sorted(
  lt_sorted_travels USING KEY key_status WHERE status = 'O'
).

" ✅ FILTER with IN ... WHERE — filter by a lookup table (like INNER JOIN)
DATA(lt_agency_filter) = VALUE RANGE OF zagency_id(
  ( sign = 'I' option = 'EQ' low = 'AG001' )
  ( sign = 'I' option = 'EQ' low = 'AG002' )
).
DATA(lt_filtered) = FILTER #( lt_sorted_travels
  IN lt_agency_filter
  WHERE agency_id = low     " join condition: agency_id = low field in range
).

" ✅ FILTER EXCEPT — take rows that do NOT match the condition
DATA(lt_non_open) = FILTER ztt_travel_sorted(
  lt_sorted_travels USING KEY key_status
  EXCEPT WHERE status = 'O'
).
```

```abap
" ❌ Classic — create an empty table, then loop/append
DATA lt_open TYPE TABLE OF zs_travel.
LOOP AT lt_travels INTO DATA(ls).
  IF ls-status = 'O'.
    APPEND ls TO lt_open.
  ENDIF.
ENDLOOP.
```

> ⚠️ **Constraint:** `FILTER` **requires** the source table to have a sorted or hashed key
> matching the WHERE condition. Using `FILTER` on a standard table without a matching key
> → **syntax error**; it does not compile.

---

## 6. Constructor Expressions — CORRESPONDING

**Available from:** ABAP 7.40

Copy same-named fields between two different structures or tables.

```abap
" ✅ Basic — copy same-named fields
DATA(ls_target) = CORRESPONDING zs_travel_display( ls_travel_db ).
" Only same-named fields are copied; other fields keep their initial value

" ✅ BASE — copy + override existing values
DATA(ls_merged) = CORRESPONDING zs_travel_display(
  BASE ls_existing_display   " start from existing values
  ls_travel_db               " override with same-named fields from the source
).

" ✅ MAPPING — map fields with different names
DATA(ls_mapped) = CORRESPONDING zs_travel_display(
  ls_travel_db
  MAPPING display_id   = travel_id    " display_id ← travel_id
          agency_name  = agency_id    " agency_name ← agency_id
).

" ✅ EXCEPT — skip specific fields when copying
DATA(ls_no_price) = CORRESPONDING zs_travel_display(
  ls_travel_db
  EXCEPT total_price booking_count    " do not copy these 2 fields
).

" ✅ MAPPING + EXCEPT combined
DATA(ls_complex) = CORRESPONDING zs_travel_api(
  ls_travel_db
  MAPPING external_id = travel_id
  EXCEPT  internal_note audit_log     " sensitive fields excluded
).

" ✅ CORRESPONDING for an internal table
DATA(lt_display) = CORRESPONDING ztt_travel_display( lt_travels ).

" ✅ CORRESPONDING with a lookup table (LEFT OUTER JOIN pattern) — 7.54+
DATA lt_lookup TYPE HASHED TABLE OF zs_agency WITH UNIQUE KEY agency_id.
SELECT agency_id, agency_name FROM zagency INTO TABLE @lt_lookup.

DATA(lt_with_agency) = CORRESPONDING ztt_travel_with_name(
  lt_travels FROM lt_lookup
  USING agency_id = agency_id
  MAPPING agency_name = agency_name
).
```

```abap
" ❌ Classic MOVE-CORRESPONDING
MOVE-CORRESPONDING ls_travel_db TO ls_target.
" No MAPPING/EXCEPT — each field must be assigned by hand
```

---

## 7. Constructor Expressions — CAST, CONV, REF

**Available from:** ABAP 7.40

### CAST — inline downcast (instead of `?=`)

```abap
" ✅ CAST — downcast without a helper variable
DATA(lt_components) = CAST cl_abap_structdescr(
  cl_abap_typedescr=>describe_by_data( ls_travel )
)->get_components( ).

" ✅ CAST in a method chain
DATA(lo_handler) = CAST zif_travel_handler(
  lo_factory->get_handler( ls_travel-status )
).

" ❌ Classic downcast — needs a helper variable
DATA lo_struct_descr TYPE REF TO cl_abap_structdescr.
DATA(lo_type_descr) = cl_abap_typedescr=>describe_by_data( ls_travel ).
lo_struct_descr ?= lo_type_descr.   " ?= = downcast operator
DATA(lt_components) = lo_struct_descr->get_components( ).
```

### CONV — type conversion inline

```abap
" ✅ CONV — avoid a helper variable just to convert the type
my_method( iv_date = CONV d( sy-datum ) ).

" ✅ CONV for ALPHA conversion (instead of CALL FUNCTION 'CONVERSION_EXIT_ALPHA_INPUT')
" Note: in ABAP Cloud — see released-classes.md for the alternative
DATA(lv_matnr_padded) = CONV matnr( lv_matnr_ext ).
" Or use a string template:
DATA(lv_display) = |{ lv_matnr ALPHA = OUT }|.   " ← preferred in Cloud

" ❌ Classic
DATA lv_date_char TYPE d.
lv_date_char = sy-datum.
my_method( iv_date = lv_date_char ).
```

### REF — create a data reference

```abap
" ✅ REF — get a reference to a variable
DATA(lr_travel) = REF #( ls_travel ).
" lr_travel->travel_id = '000001'.  " modify through the reference

" ✅ REF instead of GET REFERENCE OF
" ❌ Classic: GET REFERENCE OF ls_travel INTO lr_travel.
```

---

## 8. String Templates

**Available from:** ABAP 7.0 (basic), formatting options from **7.40+**

String templates use `|...|` with embedded expressions in `{ }`.

### Basic Usage

```abap
" ✅ Basic interpolation — instead of CONCATENATE
DATA(lv_msg) = |Travel { ls_travel-travel_id } created by { lv_user }|.

" ✅ Arithmetic in a template
DATA(lv_summary) = |Total: { lv_count } bookings, price: { lv_price }|.

" ✅ Method call in a template
DATA(lv_info) = |User: { cl_abap_context_info=>get_user_alias( ) }|.

" ✅ COND/SWITCH in a template
DATA(lv_label) = |Status: { SWITCH #( ls_travel-status
  WHEN 'O' THEN 'Open'
  WHEN 'A' THEN 'Accepted'
  ELSE          'Unknown' ) }|.
```

### Formatting Options

```abap
" ✅ Number formatting
DATA(lv_price_str) = |Price: { lv_price DECIMALS = 2 }|.           " 2 decimal places
DATA(lv_aligned)   = |{ lv_text WIDTH = 20 ALIGN = LEFT PAD = '.' }|. " padding

" ✅ Date/Time formatting
DATA(lv_date_str)  = |Date: { sy-datum DATE = USER }|.     " user locale format
DATA(lv_time_str)  = |Time: { sy-uzeit TIME = USER }|.     " user locale format
DATA(lv_ts_str)    = |TS: { lv_timestamp TIMESTAMP = USER }|.

" ✅ ALPHA conversion in a template (preferred over CALL FUNCTION in Cloud)
DATA(lv_kunnr_ext) = |{ lv_kunnr ALPHA = OUT }|.   " internal → external (remove leading zeros)
DATA(lv_kunnr_int) = |{ lv_kunnr_raw ALPHA = IN }|. " external → internal (add leading zeros)

" ✅ Multiline text (instead of CL_ABAP_CHAR_UTILS=>CR_LF)
DATA(lv_multiline) = |Line 1\nLine 2\nLine 3|.     " \n = LF
DATA(lv_windows)   = |Line 1\r\nLine 2|.           " \r\n = CRLF

" ✅ Escape special characters
DATA(lv_escaped) = |Use \{ and \} for curly braces; \| for pipe|.
```

```abap
" ❌ Classic — verbose string building
DATA lv_msg TYPE string.
DATA lv_id_c TYPE c LENGTH 6.
lv_id_c = ls_travel-travel_id.
CONCATENATE 'Travel' lv_id_c 'created by' lv_user INTO lv_msg SEPARATED BY ' '.
```

---

## 9. Table Expressions

**Available from:** ABAP 7.40

Access a row directly by key — instead of `READ TABLE`.

```abap
" ✅ Table expression — read a row by key (raises cx_sy_itab_line_not_found if not found!)
DATA(ls_travel)  = lt_travels[ travel_id = '000001' ].
DATA(lv_status)  = lt_travels[ travel_id = '000001' ]-status.  " read single field
DATA(lv_agency)  = lt_travels[ 1 ]-agency_id.                  " read by index

" ✅ Safe access with OPTIONAL — returns initial if not found
DATA(lv_status_safe) = VALUE #( lt_travels[ travel_id = '000001' ]-status OPTIONAL ).
" or with a default value:
DATA(lv_status_def) = VALUE #( lt_travels[ travel_id = '000001' ]-status DEFAULT 'U' ).

" ✅ Modify a row in place through a table expression
lt_travels[ travel_id = '000001' ]-status = 'A'.
" (works if status is not a key field; for example, lt_travels is not a SORTED table keyed on status)

" ✅ Check existence with line_exists( )
IF line_exists( lt_travels[ travel_id = '000001' ] ).
  ...
ENDIF.

" ✅ line_index( ) — get the row index
DATA(lv_idx) = line_index( lt_travels[ travel_id = '000001' ] ).
" Returns 0 if not found (no exception)

" ✅ Use a secondary key
DATA(ls_by_agency) = lt_sorted_travels[ KEY key_agency agency_id = 'AG001' ].
```

```abap
" ❌ Classic READ TABLE
READ TABLE lt_travels INTO DATA(ls_travel) WITH KEY travel_id = '000001'.
IF sy-subrc = 0.
  ...
ENDIF.
```

> ⚠️ **Exception handling:** Table expression `lt_tab[ ... ]` raises `cx_sy_itab_line_not_found`
> if the row does not exist. Always use `VALUE #( ... OPTIONAL )` or a `line_exists( )` guard
> when you are not sure the row exists.

---

## 10. LOOP AT — Modern Variants

### ASSIGNING FIELD-SYMBOL — modify in-place (no copy)

```abap
" ✅ Modify rows in place — faster than LOOP INTO because nothing is copied
LOOP AT lt_travels ASSIGNING FIELD-SYMBOL(<ls_travel>).
  <ls_travel>-status = 'X'.
  <ls_travel>-last_changed = sy-datum.
ENDLOOP.

" ✅ WHERE filter — process only matching rows (more efficient than an IF inside the loop)
LOOP AT lt_travels ASSIGNING FIELD-SYMBOL(<ls>)
  WHERE status = 'O' AND begin_date < sy-datum.
  <ls>-status = 'X'.  " close overdue travels
ENDLOOP.

" ✅ Use a secondary key to iterate in key order
LOOP AT lt_travels INTO DATA(ls) USING KEY key_agency.
  " iterates in key_agency sort order
ENDLOOP.
```

### LOOP AT GROUP BY — grouping

**Available from:** ABAP 7.50

```abap
" ✅ GROUP BY — aggregate by key
LOOP AT lt_travels INTO DATA(ls_travel)
  GROUP BY ( agency_id = ls_travel-agency_id
             size      = GROUP SIZE          " number of rows in group
             index     = GROUP INDEX )       " group sequential index
  ASSIGNING FIELD-SYMBOL(<grp>).

  DATA(lv_total) = REDUCE p( INIT s = CONV p( '0' )
                              FOR <m> IN GROUP <grp>
                              NEXT s += <m>-total_price ).

  out->write( |Agency { <grp>-agency_id }: { <grp>-size } travels, total { lv_total }| ).
ENDLOOP.

" ✅ LOOP AT GROUP — member loop
LOOP AT lt_bookings INTO DATA(ls_booking)
  GROUP BY ls_booking-travel_id
  INTO DATA(grp_key).

  " Iterate members of this group
  LOOP AT GROUP grp_key ASSIGNING FIELD-SYMBOL(<member>).
    " process each booking in this travel group
  ENDLOOP.
ENDLOOP.
```

```abap
" ❌ Classic grouping — manual tracking
DATA lv_prev_agency TYPE zagency_id.
SORT lt_travels BY agency_id.
LOOP AT lt_travels INTO DATA(ls).
  IF ls-agency_id <> lv_prev_agency.
    " new group — process group header
    lv_prev_agency = ls-agency_id.
  ENDIF.
  " process member
ENDLOOP.
```

---

## 11. Shorthand Assignments

**Available from:** ABAP 7.54 (S/4HANA 1909+)

```abap
" ✅ Arithmetic shorthand
lv_count += 1.          " lv_count = lv_count + 1.
lv_total -= lv_discount." lv_total = lv_total - lv_discount.
lv_price *= 1.1.        " lv_price = lv_price * 1.1.
lv_rate  /= 100.        " lv_rate  = lv_rate  / 100.

" ✅ String concatenation shorthand
lv_html &&= |<br>{ lv_line }|.  " lv_html = lv_html && |<br>{ lv_line }|.

" ✅ Combined with expressions
DATA(lv_total) = CONV p( '0.00' ).
LOOP AT lt_bookings INTO DATA(ls).
  lv_total += ls-price * ls-seats.
ENDLOOP.
```

---

## 12. Predicative Method Calls

**Available from:** ABAP 7.40

A method that returns a non-initial value counts as TRUE in an IF statement.

```abap
" ✅ Predicative call — cleaner boolean check
IF is_valid_travel( ls_travel ).     " TRUE if the RETURNING value IS NOT INITIAL
  ...
ENDIF.

IF has_open_bookings( lv_travel_id ).
  ...
ENDIF.

" ✅ Negation
IF NOT is_cancelled( ls_travel ).
  ...
ENDIF.

" ❌ Verbose alternative (equivalently correct, just longer)
IF is_valid_travel( ls_travel ) = abap_true.
  ...
ENDIF.
```

> **Rule:** The method must have a `RETURNING` parameter. Return value IS INITIAL → FALSE; IS NOT INITIAL → TRUE.
> Best practice: return type `abap_bool` for clarity.

---

## 13. Anti-Patterns

### MS-AP-01 🟠 — Overly complex nested constructor expressions

```abap
" ❌ WRONG — hard to read, hard to debug (cannot be debugged in ADT!)
DATA(lt_result) = REDUCE ztt_result(
  INIT r = VALUE ztt_result( )
  FOR GROUPS grp OF ls IN FILTER #( lt_orders WHERE status = 'O' )
    GROUP BY ls-customer_id
  NEXT r = VALUE #( BASE r
    ( customer_id = grp
      total = REDUCE p( INIT s = CONV p( '0' )
                        FOR <m> IN GROUP grp
                        NEXT s += <m>-amount * CONV p( <m>-qty ) ) ) ) ).

" ✅ CORRECT — split into clear steps
DATA(lt_open_orders) = FILTER #( lt_orders WHERE status = 'O' ).  " step 1

LOOP AT lt_open_orders INTO DATA(ls_order)                         " step 2
  GROUP BY ls_order-customer_id INTO DATA(lv_customer).
  DATA(lv_total) = REDUCE p(                                       " step 3
    INIT s = CONV p( '0' )
    FOR <m> IN GROUP lv_customer
    NEXT s += <m>-amount * CONV p( <m>-qty ) ).
  APPEND VALUE zs_result(                                          " step 4
    customer_id = lv_customer total = lv_total ) TO lt_result.
ENDLOOP.
```

---

### MS-AP-02 🔴 — Table expression without an exception guard

```abap
" ❌ WRONG — raises cx_sy_itab_line_not_found if not found → DUMP
DATA(ls_travel) = lt_travels[ travel_id = lv_id ].
DATA(lv_status) = lt_travels[ travel_id = lv_id ]-status.

" ✅ CORRECT — option A: OPTIONAL/DEFAULT
DATA(lv_status) = VALUE #( lt_travels[ travel_id = lv_id ]-status OPTIONAL ).
                          " → returns '' if not found

DATA(lv_status) = VALUE #( lt_travels[ travel_id = lv_id ]-status DEFAULT 'U' ).
                          " → returns 'U' if not found

" ✅ CORRECT — option B: check first
IF line_exists( lt_travels[ travel_id = lv_id ] ).
  DATA(ls) = lt_travels[ travel_id = lv_id ].
ENDIF.

" ✅ CORRECT — option C: TRY/CATCH (when you need to handle the not-found case explicitly)
TRY.
    DATA(ls_travel) = lt_travels[ travel_id = lv_id ].
  CATCH cx_sy_itab_line_not_found.
    " handle not found
ENDTRY.
```

---

### MS-AP-03 🟠 — FILTER on a standard table without a key

```abap
" ❌ WRONG — FILTER needs a sorted/hashed key → syntax error
TYPES ztt_standard TYPE STANDARD TABLE OF zs_travel WITH EMPTY KEY.
DATA(lt_open) = FILTER #( lt_standard_table WHERE status = 'O' ).
"                                              ↑ syntax error: key not found for WHERE

" ✅ CORRECT — Option A: use a sorted/hashed table with a matching key
TYPES ztt_sorted TYPE SORTED TABLE OF zs_travel
  WITH NON-UNIQUE SORTED KEY key_status COMPONENTS status.

DATA(lt_open) = FILTER ztt_sorted( lt_sorted WHERE status = 'O' ).

" ✅ CORRECT — Option B: with only a standard table, use LOOP WHERE instead
LOOP AT lt_standard_table INTO DATA(ls) WHERE status = 'O'.
  APPEND ls TO lt_open.
ENDLOOP.
```

---

### MS-AP-04 🟡 — CORRESPONDING without controlled field mapping

```abap
" ❌ RISKY — CORRESPONDING copies ALL same-named fields, including sensitive ones
DATA(ls_api_output) = CORRESPONDING zs_travel_api( ls_travel_db ).
" → may copy by accident: internal_note, audit_log, system_key ...

" ✅ CORRECT — use EXCEPT to exclude sensitive fields
DATA(ls_api_output) = CORRESPONDING zs_travel_api(
  ls_travel_db
  EXCEPT internal_note audit_log system_key
).
```

---

### MS-AP-05 🟡 — Using CONV instead of string template ALPHA

```abap
" ⚠️ CAUTION (ABAP Cloud) — CONV matnr( ) relies on DDIC domain conversion
" In ABAP Cloud, use a released API instead of implicit domain conversion
DATA(lv_matnr_padded) = CONV matnr( lv_matnr_raw ).

" ✅ PREFERRED in ABAP Cloud — string template ALPHA (available everywhere)
DATA(lv_kunnr_ext) = |{ lv_kunnr ALPHA = OUT }|.   " remove leading zeros
DATA(lv_kunnr_int) = |{ lv_kunnr_raw ALPHA = IN }|. " add leading zeros
```

---

### MS-AP-06 🟢 — Overusing COND/SWITCH hurts readability

```abap
" ❌ WRONG — too complex for one expression; extract a method
DATA(lv_result) = COND string(
  WHEN a > 0 AND b < c AND d = e AND strlen( f ) > 3 THEN
    SWITCH #( g WHEN 1 THEN 'X' WHEN 2 THEN 'Y' ELSE 'Z' )
  WHEN h IS NOT INITIAL AND i = abap_true THEN
    COND #( WHEN j > k THEN 'P' ELSE 'Q' )
  ELSE 'N/A'
).

" ✅ CORRECT — extract a method with a meaningful name
DATA(lv_result) = determine_result_code(
  a = lv_a b = lv_b status = ls_status
).
```

---

## 14. Sources

| Topic | URL |
|---|---|
| Constructor Expressions (SAP Help) | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expressions.htm |
| VALUE operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expression_value.htm |
| COND operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconditional_expression_cond.htm |
| SWITCH operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconditional_expression_switch.htm |
| REDUCE operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expression_reduce.htm |
| FILTER operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expression_filter.htm |
| CORRESPONDING operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expr_corresponding.htm |
| CAST operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expression_cast.htm |
| CONV operator | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenconstructor_expression_conv.htm |
| String Templates | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenstring_templates.htm |
| String Template Format Options | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abapcompute_string_format_options.htm |
| Inline Declarations | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abeninline_declarations.htm |
| LOOP AT GROUP BY (SAP Help) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abaploop_at_group.htm |
| LOOP AT GROUP BY (Examples) | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abenloop_group_by_method_abexa.htm |
| Predicative Method Calls | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenpredicative_method_calls.htm |
| ABAP Cheat Sheet — Constructor Expressions | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/05_Constructor_Expressions.md |
| ABAP Cheat Sheet — Internal Tables | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/01_Internal_Tables.md |
| Clean ABAP — Modern Language Elements | https://github.com/SAP/styleguides/blob/main/clean-abap/sub-sections/ModernABAPLanguageElements.md |
| Brandeis Modern ABAP Cheat Sheet | https://www.brandeis.de/en/blog/cheat-sheet-modern-abap-en/ |