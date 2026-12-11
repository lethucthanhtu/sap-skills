# RAP — Performance Guide

Performance optimization guide for RAP Business Objects: from the behavior pool,
CDS pushdown, to bgPF for long-running tasks.

> **Read this file when:** a RAP app runs slowly, validation/determination times out,
> a Fiori list page loads slowly, an action that processes many records lags,
> or the question is about N+1, FAE, pushdown, bgPF, side effects.

---

## Table of Contents

1. [Performance Layers — Overview](#1-performance-layers--overview)
2. [Layer 1 — Behavior Pool: Bulk EML instead of LOOP](#2-layer-1--behavior-pool-bulk-eml-instead-of-loop)
3. [Layer 2 — DB Access: FAE and Optimized SELECT](#3-layer-2--db-access-fae-and-optimized-select)
4. [Layer 3 — CDS Pushdown: Logic on HANA](#4-layer-3--cds-pushdown-logic-on-hana)
5. [Layer 4 — Virtual Elements: Hidden Cost](#5-layer-4--virtual-elements-hidden-cost)
6. [Layer 5 — OData Payload: $select and $top](#6-layer-5--odata-payload-select-and-top)
7. [Layer 6 — bgPF: Long-running tasks async](#7-layer-6--bgpf-long-running-tasks-async)
8. [Layer 7 — Side Effects: Fewer UI Round-Trips](#8-layer-7--side-effects-fewer-ui-round-trips)
9. [Layer 8 — Draft Activate optimized](#9-layer-8--draft-activate-optimized)
10. [Layer 9 — Entity Buffer for config data](#10-layer-9--entity-buffer-for-config-data)
11. [Profiling Tools — SAT, ST05, ATC](#11-profiling-tools--sat-st05-atc)
12. [Anti-Patterns](#12-anti-patterns)
13. [Performance Checklist](#13-performance-checklist)
14. [Sources](#14-sources)

---

## 1. Performance Layers — Overview

RAP performance problems usually come from one of the following layers — check them in this order:

```
┌──────────────────────────────────────────────────────────────┐
│ LAYER 1: Behavior Pool — EML bulk vs loop                    │
│ Cause: MODIFY/READ ENTITIES inside a LOOP                    │
│ Impact: ★★★★★ Very high                                      │
├──────────────────────────────────────────────────────────────┤
│ LAYER 2: DB Access — SELECT/FAE patterns                     │
│ Cause: SELECT inside loop, SELECT *, cross-buffer read       │
│ Impact: ★★★★★ Very high                                      │
├──────────────────────────────────────────────────────────────┤
│ LAYER 3: CDS Pushdown — logic in AS ABAP instead of HANA     │
│ Cause: calculations in ABAP that CDS could do                │
│ Impact: ★★★★☆ High                                           │
├──────────────────────────────────────────────────────────────┤
│ LAYER 4: Virtual Elements — each row calls an ABAP method    │
│ Cause: virtual element used for a list with many rows        │
│ Impact: ★★★★☆ High with a large list                         │
├──────────────────────────────────────────────────────────────┤
│ LAYER 5: OData Payload — missing $select, $top not used      │
│ Cause: loading all fields, loading all rows                  │
│ Impact: ★★★☆☆ Medium                                         │
├──────────────────────────────────────────────────────────────┤
│ LAYER 6: bgPF — blocking tasks run synchronously in save     │
│ Cause: heavy processing in save_modified                     │
│ Impact: ★★★☆☆ Medium — high UX impact                        │
├──────────────────────────────────────────────────────────────┤
│ LAYER 7: Side Effects — UI reloads all, not selectively      │
│ Cause: side effects are not declared                         │
│ Impact: ★★☆☆☆ Low-medium                                     │
└──────────────────────────────────────────────────────────────┘
```

---

## 2. Layer 1 — Behavior Pool: Bulk EML instead of LOOP

**The most common problem and the easiest to fix.**

### Anti-pattern: EML inside a LOOP

```abap
" ❌ WRONG — N+1 problem: each key = 1 EML call = 1 DB roundtrip
METHOD setStatusOnCreate.
  LOOP AT keys INTO DATA(ls_key).
    " EML inside LOOP → N roundtrips to the transactional buffer
    READ ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel FIELDS ( TravelId OverallStatus )
      WITH VALUE #( ( %tky = ls_key-%tky ) )   " ← only 1 record per call
      RESULT DATA(lt_result).

    IF lt_result[ 1 ]-OverallStatus IS INITIAL.
      MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
        ENTITY Travel UPDATE FIELDS ( OverallStatus )
        WITH VALUE #( ( %tky = ls_key-%tky OverallStatus = 'O' ) ).
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — 1 bulk EML call for all keys
METHOD setStatusOnCreate.
  " Step 1: Read all keys in 1 call
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId OverallStatus )
    WITH CORRESPONDING #( keys )   " ← all keys at once
    RESULT DATA(lt_travels).

  " Step 2: Filter in ABAP (no extra EML needed)
  DATA lt_update TYPE TABLE FOR UPDATE z_i_travel\\Travel.
  lt_update = VALUE #(
    FOR lt IN lt_travels
    WHERE OverallStatus IS INITIAL
    ( %tky         = lt-%tky
      OverallStatus = 'O' ) ).

  " Step 3: Modify everything at once
  CHECK lt_update IS NOT INITIAL.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH lt_update
    REPORTED DATA(update_reported).
  reported = CORRESPONDING #( DEEP update_reported ).
ENDMETHOD.
```

### Anti-pattern: Bulk MODIFY but RESULT handled record by record

```abap
" ❌ WRONG — action result is populated in a LOOP instead of a bulk READ
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR key IN keys ( %tky = key-%tky OverallStatus = 'A' ) )
    REPORTED DATA(reported).

  " READ inside LOOP to build the result — N roundtrips
  LOOP AT keys INTO DATA(ls_key).
    READ ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel ALL FIELDS
      WITH VALUE #( ( %tky = ls_key-%tky ) )
      RESULT DATA(lt_one).
    APPEND VALUE #( %tky = ls_key-%tky %param = lt_one[ 1 ] ) TO result.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — 1 bulk READ after MODIFY
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR key IN keys ( %tky = key-%tky OverallStatus = 'A' ) )
    REPORTED DATA(update_reported).
  reported = CORRESPONDING #( DEEP update_reported ).

  " 1 bulk READ for all
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result
                    ( %tky = r-%tky %param = r ) ).
ENDMETHOD.
```

---

## 3. Layer 2 — DB Access: FAE and Optimized SELECT

### Pattern: Cross-entity validation with FAE

When a validation needs to check existence in a DB table (not the buffer):

```abap
" ❌ WRONG — SELECT inside loop: N queries for N records
METHOD validateCustomer.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId CustomerNumber )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  LOOP AT lt_travels INTO DATA(ls_travel).
    SELECT SINGLE customer_id FROM zcustomer
      WHERE customer_id = @ls_travel-CustomerNumber
      INTO @DATA(lv_cust).
    IF sy-subrc <> 0.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      " ...
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — 1 FAE query for all distinct customer IDs
METHOD validateCustomer.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId CustomerNumber )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  " Step 1: Build distinct customer list
  DATA lt_customers TYPE SORTED TABLE OF zcustomer
    WITH UNIQUE KEY customer_id.
  lt_customers = CORRESPONDING #(
    lt_travels DISCARDING DUPLICATES
    MAPPING customer_id = CustomerNumber EXCEPT * ).
  DELETE lt_customers WHERE customer_id IS INITIAL.

  " Step 2: 1 FAE query
  IF lt_customers IS NOT INITIAL.
    SELECT FROM zcustomer FIELDS customer_id
      FOR ALL ENTRIES IN @lt_customers
      WHERE customer_id = @lt_customers-customer_id
      INTO TABLE @DATA(lt_valid_customers).
  ENDIF.

  " Step 3: Check in ABAP
  LOOP AT lt_travels INTO DATA(ls_travel).
    APPEND VALUE #( %tky = ls_travel-%tky %state_area = 'VALIDATE_CUSTOMER' )
      TO reported-travel.

    IF ls_travel-CustomerNumber IS INITIAL
    OR NOT line_exists( lt_valid_customers[ customer_id = ls_travel-CustomerNumber ] ).
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky               = ls_travel-%tky
        %state_area        = 'VALIDATE_CUSTOMER'
        %element-CustomerNumber = if_abap_behv=>mk-on
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'Customer does not exist' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

### SELECT best practices in a RAP context

```abap
" ✅ Select only the needed fields (no SELECT *)
SELECT FROM zcustomer
  FIELDS customer_id, customer_name   " ← only the fields that are used
  FOR ALL ENTRIES IN @lt_customers
  WHERE customer_id = @lt_customers-customer_id
  INTO TABLE @DATA(lt_result).

" ✅ Use a SORTED TABLE for lookups to get binary search
DATA lt_lookup TYPE SORTED TABLE OF zcustomer
  WITH UNIQUE KEY customer_id.

" ✅ line_exists() instead of READ TABLE + sy-subrc
IF line_exists( lt_lookup[ customer_id = lv_id ] ).

" ✅ CORRESPONDING #( ... DISCARDING DUPLICATES ) to build the FAE table
DATA lt_fae_input TYPE SORTED TABLE OF ty_key WITH UNIQUE KEY id.
lt_fae_input = CORRESPONDING #(
  lt_source DISCARDING DUPLICATES
  MAPPING id = SourceId EXCEPT * ).
DELETE lt_fae_input WHERE id IS INITIAL.  " FAE cannot be used with empty check values
```

---

## 4. Layer 3 — CDS Pushdown: Logic on HANA

**Principle:** do every aggregation, join, filter and calculation in CDS, not in ABAP.

```abap
" ❌ WRONG — aggregate in ABAP after loading all records
SELECT FROM zbooking FIELDS travel_id, flight_price
  INTO TABLE @DATA(lt_bookings).

DATA lv_total TYPE decfloat34.
LOOP AT lt_bookings INTO DATA(ls_b) WHERE travel_id = lv_travel_id.
  lv_total += ls_b-flight_price.
ENDLOOP.
```

```cds
// ✅ CORRECT — aggregate in CDS (executed on HANA)
define view entity Z_I_TravelTotal
  as select from ztravel as t
    inner join zbooking as b on b.travel_id = t.travel_id
{
  key t.travel_id         as TravelId,
      sum(b.flight_price) as TotalBookingPrice,
      count(*)            as NumberOfBookings
}
group by t.travel_id
```

### Calculations that should be pushed down to CDS/HANA

| Instead of ABAP | Use CDS/SQL |
|---|---|
| LOOP + conditional sum | `SUM( CASE WHEN ... THEN ... END )` |
| LOOP + count | `COUNT(*)` or `COUNT( DISTINCT field )` |
| Multi-table lookup | `INNER/LEFT OUTER JOIN` in CDS |
| String concat | `CONCAT( field1, field2 )` in CDS |
| Date arithmetic | `DATS_ADD_DAYS()`, `DATS_DAYS_BETWEEN()` |
| Null handling | `COALESCE( field, default_value )` |
| Conditional field | `CASE WHEN ... THEN ... ELSE ... END` |

---

## 5. Layer 4 — Virtual Elements: Hidden Cost

Virtual elements in CDS call an ABAP method for **each row** in the result set.
With a list page of 100+ rows → 100+ ABAP method calls.

```cds
// ⚠️ Virtual element — calls ABAP for each row
define view entity Z_I_Travel
  as select from ztravel
{
  key travel_id          as TravelId,
      overall_status     as OverallStatus,
      // Virtual element: DaysUntilFlight calls an ABAP method per row
      @ObjectModel.virtualElement: true
      @ObjectModel.virtualElementCalculatedBy: 'ABAP:ZCL_TRAVEL_VE'
      cast( 0 as abap.int4 ) as DaysUntilFlight
}
```

```abap
CLASS zcl_travel_ve DEFINITION PUBLIC FINAL.
  PUBLIC SECTION.
    INTERFACES if_sadl_exit_calc_element_read.
ENDCLASS.

CLASS zcl_travel_ve IMPLEMENTATION.
  METHOD if_sadl_exit_calc_element_read~calculate.
    " ⚠️ Called N times for N rows — avoid heavy logic!
    LOOP AT in_business_data ASSIGNING FIELD-SYMBOL(<row>).
      DATA(lr_travel) = CAST ztravel( <row>-data ).
      " Pseudo-code: the next statement is not valid ABAP access syntax, adapt to your result type
      <row>-data->( zcl_travel_ve_result )->DaysUntilFlight =
        cl_abap_context_info=>get_system_date( ) - lr_travel->begin_date.
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
```

**Rules for virtual elements:**

```
✅ Use a virtual element when:
  - The calculation is simple (date diff, string concat)
  - The result does NOT need to be used for filtering or sorting in OData
  - It is only shown on the object page (1 record), not on the list

❌ Avoid a virtual element when:
  - The logic calls the DB or EML
  - The field is used to sort/filter the list page
  - The list can have hundreds of rows
  - The calculation can be done in CDS SQL

→ If the logic can be expressed in CDS SQL → always prefer CDS over a virtual element
```

Source: https://community.sap.com/t5/application-development-and-automation-blog-posts/enhancing-rap-performance-the-impact-of-virtual-elements-on-key-metrics/ba-p/14005353

---

## 6. Layer 5 — OData Payload: $select and $top

Fiori Elements optimizes this automatically, but custom OData calls need attention:

```
// ✅ Use $select to limit fields
GET /sap/opu/odata4/.../Travel?$select=TravelId,OverallStatus,AgencyId

// ✅ Use $top and $skip for pagination
GET /sap/opu/odata4/.../Travel?$top=50&$skip=0

// ✅ Server-side filter instead of loading everything and filtering client-side
GET /sap/opu/odata4/.../Travel?$filter=OverallStatus eq 'O'

// ❌ AVOID — loads all fields, all records
GET /sap/opu/odata4/.../Travel
```

### CDS annotations to control OData behavior

```cds
// Limit the default page size
@Capabilities.TopSupported: true
@Capabilities.SkipSupported: true
@Capabilities.SearchRestrictions.Searchable: true

define view entity Z_C_Travel as projection on Z_I_Travel {
  // Mark fields that do not need to be loaded on the list page
  @UI.hidden: true    // ← does not appear in the list, only in the detail
  LongDescription,

  // Annotate searchable fields so HANA can optimize
  @Search.defaultSearchElement: true
  @Search.fuzzinessThreshold: 0.8
  AgencyName
}
```

---

## 7. Layer 6 — bgPF: Long-running tasks async

Use the **Background Processing Framework (bgPF)** when an action/save needs heavy processing (>2 seconds),
to avoid blocking the UI and timeouts.

**Prerequisites:**
- S/4HANA 2023 On-Premise or BTP ABAP Environment
- The class must implement `IF_SERIALIZABLE_OBJECT`

### Pattern: Action triggers bgPF, save_modified starts it

```abap
" BDEF:
action calculateInventory result [1] $self;
" (No bgPF keyword in BDEF — bgPF is started programmatically in save_modified)

" Step 1: Action handler — set flag in buffer
METHOD calculateInventory.
  MODIFY ENTITIES OF z_i_inventory IN LOCAL MODE
    ENTITY Inventory UPDATE FIELDS ( BgpfStatus )
    WITH VALUE #( FOR key IN keys
                  ( %tky      = key-%tky
                    BgpfStatus = 'P' ) )  " P = Pending
    REPORTED DATA(update_reported).
  reported = CORRESPONDING #( DEEP update_reported ).

  READ ENTITIES OF z_i_inventory IN LOCAL MODE
    ENTITY Inventory ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result ( %tky = r-%tky %param = r ) ).
ENDMETHOD.

" Step 2: save_modified — check flag, start bgPF
METHOD save_modified.
  " Only start bgPF for records with BgpfStatus = 'P'
  LOOP AT update-inventory INTO DATA(ls_update).
    CHECK ls_update-%control-BgpfStatus = if_abap_behv=>mk-on
      AND ls_update-BgpfStatus = 'P'.

    " Start bgPF — executes AFTER COMMIT WORK
    DATA(lo_bgpf) = zcl_bgpf_calc_inventory=>run_via_bgpf(
      i_inventory_id = ls_update-InventoryId ).
    " lo_bgpf is registered → executes after framework COMMIT
  ENDLOOP.
ENDMETHOD.
```

```abap
" bgPF worker class
CLASS zcl_bgpf_calc_inventory DEFINITION PUBLIC FINAL
  CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES if_bgmc_op_single.   " ← transactionally controlled bgPF operation

    CLASS-METHODS run_via_bgpf
      IMPORTING i_inventory_id TYPE z_inventory_id
      RETURNING VALUE(result) TYPE REF TO zcl_bgpf_calc_inventory.

    " execute comes from if_bgmc_op_single (if_bgmc_op_single~execute)

  PRIVATE SECTION.
    DATA mv_inventory_id TYPE z_inventory_id.
ENDCLASS.

CLASS zcl_bgpf_calc_inventory IMPLEMENTATION.
  METHOD run_via_bgpf.
    DATA(lo_worker) = NEW zcl_bgpf_calc_inventory( ).
    lo_worker->mv_inventory_id = i_inventory_id.

    " Register with bgPF framework
    " raises cx_bgmc; the process starts after the commit (RAP does it in a RAP context)
    cl_bgmc_process_factory=>get_default( )->create( )->set_operation( lo_worker )->save_for_execution( ).
    result = lo_worker.
  ENDMETHOD.

  METHOD if_bgmc_op_single~execute.
    " ✅ Heavy processing here — separate ABAP session
    " Transactionally controlled: no COMMIT WORK (bgPF commits); verify COMMIT ENTITIES below
    DATA(lv_total) = zcl_inventory_calc=>calculate_total(
      iv_inventory_id = mv_inventory_id ).

    " Update result via EML (external consumer pattern)
    MODIFY ENTITIES OF z_i_inventory
      ENTITY Inventory UPDATE FIELDS ( TotalQuantity BgpfStatus )
      WITH VALUE #( ( InventoryId = mv_inventory_id
                      TotalQuantity = lv_total
                      BgpfStatus   = 'D' ) )  " D = Done
      MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).

    COMMIT ENTITIES
      RESPONSE OF z_i_inventory
      FAILED DATA(commit_failed)
      REPORTED DATA(commit_reported).
  ENDMETHOD.
ENDCLASS.
```

Source: https://community.sap.com/t5/technology-blog-posts-by-sap/introducing-the-background-processing-framework/ba-p/13579056
Source: https://github.com/SAP-samples/abap-platform-bgpf-appl-log-events-side-effects

---

## 8. Layer 7 — Side Effects: Fewer UI Round-Trips

**Without side effects** → Fiori reloads the **entire** entity after every field change.
**With side effects** → Fiori reloads only the **related fields** → fewer requests.

```abap
" BDEF — declare side effects
define behavior for Z_I_Travel alias Travel ... {

  side effects {
    " When BeginDate changes → refresh TotalPrice (because the calculation depends on it)
    field BeginDate  affects field TotalPrice, field DurationDays;

    " When EndDate changes → refresh TotalPrice
    field EndDate    affects field TotalPrice, field DurationDays;

    " When action acceptTravel runs → refresh OverallStatus and buttons
    action acceptTravel affects field OverallStatus,
                                field LocalLastChangedAt;

    " When child Booking changes → refresh parent TotalBookings
    entity _Booking   affects field TotalBookings;
  }
}
```

**The most important side effects to declare:**

| Trigger | Affects | Reason |
|---|---|---|
| Determination field | Derived field | Fiori will reload the new field automatically |
| Action | Fields changed after the action | Avoids reloading the entire entity |
| Child entity change | Parent aggregate fields | e.g. TotalItems, TotalPrice |
| `_association` | Related entity | When association data changes |

Source: https://abapeur.fr/en/side-effects-what-is-this-spell/

---

## 9. Layer 8 — Draft Activate optimized

```abap
" ❌ draft action Activate — re-validates and re-saves ALL entities even if unchanged
draft action Activate;

" ✅ draft action Activate optimized — skip unchanged entities
draft action Activate optimized;
```

**`Activate optimized` trade-off:**

| | `Activate` | `Activate optimized` |
|---|---|---|
| **Performance** | Slower with large BOs | ✅ Faster — skips unchanged |
| **Validation coverage** | All entities | Only changed entities |
| **When to use** | Need to validate everything on every save | Large BO with many entities |
| **Combination** | N/A | Use `(always)` in Prepare to force critical validations |

```abap
" ✅ Best practice: Activate optimized + (always) for critical validations
draft action Activate optimized;
draft determine action Prepare {
  validation ( always ) validateMandatory;    " ← always check mandatory
  determination ( always ) setAdminFields;   " ← always update timestamps
  validation validateDates;                  " ← fires only when dates change (OK)
}
```

---

## 10. Layer 9 — Entity Buffer for config data

Config/customizing data read many times in handler methods → enable entity buffer.

```cds
// CDS view with entity buffer
@AbapCatalog.entityBuffer.definitionAllowed: true
define view entity Z_I_AgencyConfig
  as select from zagency_config
{
  key agency_id   as AgencyId,
      max_booking as MaxBooking,
      is_active   as IsActive
}
```

```abap
" Create the buffer definition in ADT:
" Right-click CDS view → New → Other ABAP Repository Object → Entity Buffer

" After enabling the buffer: SELECT from Z_I_AgencyConfig reads from ABAP Shared Memory
" No code change needed — the buffer is transparent to SELECT

" ⚠️ The buffer is suitable for:
"   - Config/customizing tables (rarely change)
"   - Reference data (currencies, country codes)
"   - NOT for transactional data (orders, inventory)
```

Source: https://community.sap.com/t5/technology-blog-posts-by-sap/sap-hana-and-abap-performance-tuning-a-guide-to-caches-and-buffers/ba-p/14318925

---

## 11. Profiling Tools — SAT, ST05, ATC

### ST05 — SQL Trace (most important)

```
Transaction: ST05
1. Turn on SQL trace: "Activate Trace" button
2. Run the action to be measured in Fiori
3. ST05 → "Deactivate Trace"
4. "Display Trace" → filter by program = behavior pool class name

Look for:
  - The same SELECT executed many times → N+1 problem
  - SELECT * (all fields) → needs narrowing
  - SELECT without index fields in WHERE → full table scan
  - Execution time > 100ms → bottleneck
```

### SAT — Runtime Analysis

```
Transaction: SAT
1. "New Trace" → choose program = Z_*_BP (behavior pool class)
   or trace by user
2. "Activate" → run the action → "Deactivate"
3. Analyze:
   - Hit list: sorted by gross time → top 10 most expensive methods
   - Call hierarchy: view nested calls
   - ABAP statements: view LOOP and SELECT hot spots
```

### ATC — ABAP Test Cockpit (automatic checks)

```
Transaction: ATC
Check variants for RAP:
  - "ABAP_CLOUD_READINESS" → checks clean core compliance
  - "PERFORMANCE" → finds SELECT *, FAE issues, nested loops
  
ADT: Right-click behavior pool → Run As → ABAP Test Cockpit
```

### Quick diagnostic pattern

```abap
" Add GET_RUN_TIME logging in the handler to measure
DATA: lv_start TYPE i,
      lv_end   TYPE i.

GET RUN TIME FIELD lv_start.

" ... your logic ...

GET RUN TIME FIELD lv_end.
DATA(lv_ms) = ( lv_end - lv_start ) / 1000.

" Log if slow (> 200ms)
IF lv_ms > 200.
  MESSAGE |validateDates took { lv_ms } ms for { lines( keys ) } keys|
    TYPE 'W'.
ENDIF.
```

---

## 12. Anti-Patterns

### ❌ AP-PERF-01: EML inside a LOOP

```abap
" ❌ WRONG — N calls instead of 1
LOOP AT keys INTO DATA(ls_key).
  READ ENTITIES OF z_i_travel IN LOCAL MODE ...
    WITH VALUE #( ( %tky = ls_key-%tky ) )  " ← 1 key/call
    RESULT DATA(lt_one).
ENDLOOP.

" ✅ CORRECT — 1 bulk call
READ ENTITIES OF z_i_travel IN LOCAL MODE ...
  WITH CORRESPONDING #( keys )   " ← all keys
  RESULT DATA(lt_all).
```

---

### ❌ AP-PERF-02: SELECT inside LOOP

```abap
" ❌ WRONG — N queries
LOOP AT lt_travels INTO DATA(ls_travel).
  SELECT SINGLE * FROM zcustomer
    WHERE customer_id = @ls_travel-CustomerNumber
    INTO @DATA(ls_cust).
ENDLOOP.

" ✅ CORRECT — 1 FAE query
SELECT FROM zcustomer FIELDS customer_id, customer_name
  FOR ALL ENTRIES IN @lt_customers_fae
  WHERE customer_id = @lt_customers_fae-customer_id
  INTO TABLE @DATA(lt_customers).
```

---

### ❌ AP-PERF-03: Virtual element with DB call

```abap
" ❌ WRONG — DB call in a virtual element = N queries for N rows
METHOD if_sadl_exit_calc_element_read~calculate.
  LOOP AT in_business_data ASSIGNING FIELD-SYMBOL(<row>).
    SELECT SINGLE price FROM zrates    " ← DB call per row!
      WHERE currency = @<row>-currency
      INTO @DATA(lv_rate).
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — pre-load all rates before the LOOP
METHOD if_sadl_exit_calc_element_read~calculate.
  " Extract all currencies first
  DATA lt_currencies TYPE SORTED TABLE OF zrates WITH UNIQUE KEY currency.
  LOOP AT in_business_data ASSIGNING FIELD-SYMBOL(<pre>).
    INSERT VALUE #( currency = CAST ztravel( <pre>-data )->currency )
      INTO TABLE lt_currencies.
  ENDLOOP.

  " 1 FAE query for all currencies
  SELECT FROM zrates FIELDS currency, rate
    FOR ALL ENTRIES IN @lt_currencies
    WHERE currency = @lt_currencies-currency
    INTO TABLE @DATA(lt_rates).

  " Apply in LOOP (no DB)
  LOOP AT in_business_data ASSIGNING FIELD-SYMBOL(<row>).
    DATA(lr) = CAST ztravel( <row>-data ).
    DATA(ls_rate) = lt_rates[ currency = lr->currency ].
    " calculate...
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-PERF-04: Heavy sync processing in save_modified

```abap
" ❌ WRONG — blocking logic in save_modified, user waits
METHOD save_modified.
  LOOP AT update-inventory INTO DATA(ls_update).
    " Complex calculation: 5-30 seconds
    DATA(lv_result) = zcl_heavy_calc=>run_complex_report(
      iv_id = ls_update-InventoryId ).   " ← user blocked!
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — async via bgPF
METHOD save_modified.
  LOOP AT update-inventory INTO DATA(ls_update).
    CHECK ls_update-TriggerCalc = 'X'.
    zcl_bgpf_calc=>run_via_bgpf(
      i_id = ls_update-InventoryId ).   " ← non-blocking, runs after commit
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-PERF-05: Missing side effects → Fiori reloads the whole entity

```abap
" ❌ WRONG — side effects not declared
define behavior for Z_I_Travel ... {
  determination setTotalPrice on modify { field BookingFee; }
  " Side effects not declared → Fiori does not know TotalPrice changed
  " → Fiori reloads the whole entity after every change → many round-trips
}

" ✅ CORRECT
define behavior for Z_I_Travel ... {
  determination setTotalPrice on modify { field BookingFee; }

  side effects {
    field BookingFee affects field TotalPrice;   " ← Fiori reloads only TotalPrice
  }
}
```

---

### ❌ AP-PERF-06: SELECT ALL FIELDS in validation with large tables

```abap
" ❌ WRONG — loads all fields, only 1 is needed
SELECT FROM zcustomer
  FIELDS *              " ← loads all columns
  FOR ALL ENTRIES IN @lt_fae
  WHERE customer_id = @lt_fae-customer_id
  INTO TABLE @DATA(lt_custs).

" ✅ CORRECT
SELECT FROM zcustomer
  FIELDS customer_id    " ← only the field needed to check existence
  FOR ALL ENTRIES IN @lt_fae
  WHERE customer_id = @lt_fae-customer_id
  INTO TABLE @DATA(lt_custs).
```

---

## 13. Performance Checklist

```
BEHAVIOR POOL:
[ ] No EML (READ/MODIFY ENTITIES) inside a LOOP
[ ] Action result: 1 bulk READ after MODIFY, no READ inside a LOOP
[ ] Validation DB check: use the FAE pattern, no SELECT in a LOOP
[ ] FAE input: DISCARDING DUPLICATES + DELETE IS INITIAL before FAE
[ ] Lookup tables: use a SORTED TABLE with a binary search key
[ ] field_symbols or DATA(...) instead of work area copy in large LOOP

CDS:
[ ] Aggregation (SUM, COUNT) → in CDS, not in an ABAP LOOP
[ ] Multi-table join → CDS join, not an ABAP nested loop
[ ] Virtual elements only for simple calculations, no DB call inside
[ ] List page fields: no heavy virtual elements

DRAFT:
[ ] Use Activate optimized instead of Activate (large BOs)
[ ] Side effects declared for all determination outputs
[ ] (always) in Prepare only for critical validations

BACKGROUND:
[ ] Long-running tasks (>2s) → bgPF in save_modified
[ ] bgPF class implement IF_SERIALIZABLE_OBJECT
[ ] bgPF result is updated via EML (external consumer) after commit

TOOLS:
[ ] ST05 trace run to verify there are no N+1 queries
[ ] SAT run to identify the most time-consuming methods
[ ] ATC PERFORMANCE checks pass
```

---

## 14. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — bgPF | https://help.sap.com/docs/abap-cloud/abap-concepts/background-processing-framework | bgPF API, IF_SERIALIZABLE_OBJECT |
| SAP Community — bgPF intro | https://community.sap.com/t5/technology-blog-posts-by-sap/introducing-the-background-processing-framework/ba-p/13579056 | bgPF concepts, use cases |
| GitHub — bgPF + Side Effects sample | https://github.com/SAP-samples/abap-platform-bgpf-appl-log-events-side-effects | Full code sample with bgPF |
| SAP Community — Virtual Elements performance | https://community.sap.com/t5/application-development-and-automation-blog-posts/enhancing-rap-performance-the-impact-of-virtual-elements-on-key-metrics/ba-p/14005353 | Virtual element impact analysis |
| SAP Community — HANA tuning & Entity Buffer | https://community.sap.com/t5/technology-blog-posts-by-sap/sap-hana-and-abap-performance-tuning-a-guide-to-caches-and-buffers/ba-p/14318925 | Entity buffer, propagated buffer (S/4 2025) |
| SAP Community — Entity Buffer for config | https://community.sap.com/t5/technology-blog-posts-by-sap/how-to-enable-buffering-for-the-rap-bo-of-a-customizing-table/ba-p/14121303 | How to enable entity buffer |
| abapeur.fr — Side Effects | https://abapeur.fr/en/side-effects-what-is-this-spell/ | Side effects, UI round-trip reduction |
| abapeur.fr — bgPF guide | https://abapeur.fr/en/background-process-framework-bgpf-whats-it-all-about/ | bgPF practical guide |
| SAP Tutorial — FAE in validation | https://developers.sap.com/tutorials/abap-environment-rap100-validation.html | FAE pattern in validateCustomer |
| elearningsolutions.co.in — RAP perf tips | https://www.elearningsolutions.co.in/performance-optimization-tips-for-rap/ | General RAP performance overview |