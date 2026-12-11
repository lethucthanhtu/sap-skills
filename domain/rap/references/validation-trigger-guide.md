# RAP — Validation & Determination Trigger Guide

Debugging guide for when a validation/determination **does not fire** or **fires incorrectly**.
This file is a practical checklist — read it top-to-bottom when you hit a problem.

> **Read this file when:** a validation does not run, a determination does not trigger,
> a message does not show on Fiori, a validation runs but does not block save,
> or a determination runs but the field is not updated.

---

## Table of Contents

1. [Validation vs Determination — Core Differences](#1-validation-vs-determination--core-differences)
2. [Trigger Conditions — Full Syntax](#2-trigger-conditions--full-syntax)
3. [Debug Checklist — 10 Steps in Order](#3-debug-checklist--10-steps-in-order)
4. [Root Cause A — BDEF Interface Missing Trigger](#4-root-cause-a--bdef-interface-missing-trigger)
5. [Root Cause B — Projection BDEF Missing `use validation`](#5-root-cause-b--projection-bdef-missing-use-validation)
6. [Root Cause C — Draft: Validation Requires `Prepare`](#6-root-cause-c--draft-validation-requires-prepare)
7. [Root Cause D — Field Trigger Does Not Match CDS Field Name](#7-root-cause-d--field-trigger-does-not-match-cds-field-name)
8. [Root Cause E — READ ENTITIES Reads the DB Instead of the Buffer](#8-root-cause-e--read-entities-reads-the-db-instead-of-the-buffer)
9. [Root Cause F — `%state_area` Is Not Cleared](#9-root-cause-f--state_area-is-not-cleared)
10. [Root Cause G — Validation Reports `failed` but Save Still Happens](#10-root-cause-g--validation-reports-failed-but-save-still-happens)
11. [Root Cause H — Determination on Modify: Field Does Not Change](#11-root-cause-h--determination-on-modify-field-does-not-change)
12. [Root Cause I — Wrong Method Signature](#12-root-cause-i--wrong-method-signature)
13. [Draft `(always)` — Force Trigger Regardless of Field Changes](#13-draft-always--force-trigger-regardless-of-field-changes)
14. [Validation on Child Entity in Prepare](#14-validation-on-child-entity-in-prepare)
15. [Execution Order and Priority](#15-execution-order-and-priority)
16. [State Messages — When to Use and When Not To](#16-state-messages--when-to-use-and-when-not-to)
17. [Anti-Patterns](#17-anti-patterns)
18. [Sources](#18-sources)

---

## 1. Validation vs Determination — Core Differences

| | Validation | Determination |
|---|---|---|
| **Purpose** | Check validity, **block save** on error | Compute/derive values automatically |
| **When it runs** | `on save` (save sequence) | `on modify` or `on save` |
| **Can MODIFY?** | ❌ Read-only — MODIFY ENTITIES is not allowed | ✅ MODIFY ENTITIES IN LOCAL MODE is allowed |
| **Result on error** | Populate `failed` + `reported` → save is blocked | Does not block — only updates the buffer |
| **Suited for** | Date ranges, mandatory fields, business rules | Admin fields, calculated totals, derived status |

```
Rule: If you need MODIFY ENTITIES in the method → use a determination, not a validation.
      If you need to block save when data is wrong → use a validation, not a determination.
```

---

## 2. Trigger Conditions — Full Syntax

```abap
" VALIDATION — on save only
validation ValidateName on save { create; }
validation ValidateDates on save { create; update; }
validation ValidateStatus on save { create; update; delete; }
validation ValidateAmount on save { field NetAmount, Currency; }          " field trigger
validation ValidateAll on save { create; update; field NetAmount; }       " mixed: CUD + field
validation ValidateChild on save { create; update; }                      " in child entity

" DETERMINATION — on modify or on save
determination SetStatus on modify { create; }                             " on CREATE
determination CalcTotal on modify { field LineItems; }                    " when the field changes
determination SetAdminFields on modify { create; update; }
determination PostProcess on save { create; update; }                     " save sequence
```

### Trigger semantics

| Trigger | When it fires |
|---|---|
| `create` | A new instance is created in the buffer |
| `update` | An existing instance is updated |
| `delete` | An instance is deleted (**do not use in Prepare**) |
| `field FieldName` | That field has a new value in the buffer — even if the value does not change in meaning |
| `create; field X` | OR logic: create **or** field X changes |

> ⚠️ **Field trigger semantics**: `field X` fires when X is **set in the request**,
> not when X actually changes in value. If the user sets X = 'A' and X is already 'A'
> → it still fires.

---

## 3. Debug Checklist — 10 Steps in Order

When a validation/determination does not fire, check **in exactly this order**:

```
□ Step 1: Interface BDEF — is the validation/determination declared?
          → See Section 4

□ Step 2: Projection BDEF — is there a "use validation ValidateName"?
          → See Section 5

□ Step 3: Draft enabled? → Is the validation listed in "draft determine action Prepare"?
          → See Section 6

□ Step 4: Field trigger? → Does the field name in the BDEF exactly match the CDS field name?
          → See Section 7

□ Step 5: Method implementation — does READ ENTITIES use IN LOCAL MODE?
          → See Section 8

□ Step 6: State area — is %state_area cleared at the start of the method?
          → See Section 9

□ Step 7: Validation fires but save still happens → is failed populated?
          → See Section 10

□ Step 8: Determination on modify — does the field actually change in the request?
          → See Section 11

□ Step 9: Method name — does it exactly match the BDEF declaration?
          → See Section 12

□ Step 10: Check the activation log in ADT → any syntax errors or warnings?
           → Window → ABAP → Activation Log after activating the behavior pool
```

---

## 4. Root Cause A — BDEF Interface Missing Trigger

**Symptom:** The validation is never called, no message appears.

```abap
" ❌ WRONG — validation declared but trigger condition missing
define behavior for Z_I_Travel alias Travel ... {
  validation validateDates;   " ← missing "on save { ... }" → syntax error or does not fire
}

" ❌ WRONG — field trigger but no CUD trigger
define behavior for Z_I_Travel alias Travel ... {
  validation validateAmount on save { field NetAmount; }
  " ← only fires when NetAmount changes, does NOT fire on a new create
  " If a new create does not set NetAmount → does not fire → validation is missed
}

" ✅ CORRECT — explicit triggers
define behavior for Z_I_Travel alias Travel ... {
  validation validateDates  on save { create; update; field BeginDate, EndDate; }
  validation validateAmount on save { create; field NetAmount; }
  " ← "create" ensures validation runs even when field is not explicitly set
}
```

**Fix checklist:**
- Open the interface BDEF in ADT
- Check that every validation has a complete `on save { ... }`
- For mandatory field validations: always add `create;` to the trigger

---

## 5. Root Cause B — Projection BDEF Missing `use validation`

**Symptom:** The validation is declared and implemented correctly in the interface, but does not fire from the Fiori UI.

```abap
" ❌ WRONG — projection does not expose the validation
projection;
strict ( 2 );
use draft;

define behavior for Z_C_Travel alias Travel
{
  use create;
  use update;
  use delete;

  use action acceptTravel;
  " validation validateDates is NOT here → Fiori does not trigger it
}

" ✅ CORRECT — explicitly expose validations
projection;
strict ( 2 );
use draft;

define behavior for Z_C_Travel alias Travel
{
  use create;
  use update;
  use delete;

  use action acceptTravel;

  use validation validateDates;     " ← required
  use validation validateAgency;    " ← every validation must be exposed
  use validation validateAmount;
}
```

> 🔴 **This is the most common root cause (#1).** The validation is implemented in the interface
> but exposing it in the projection is forgotten → testing directly from the service binding works,
> but through the Fiori app (which uses the projection) it does not fire.

**Quick verify:** Open the Projection BDEF → Ctrl+F search `use validation` → if there is none → this is the problem.

---

## 6. Root Cause C — Draft: Validation Requires `Prepare`

**Symptom:** The validation does not fire when the user presses Save in a draft-enabled app.

### Why?

In a draft BO, the flow is:
```
User presses Save
  → draftActivate (not an on-save validation!)
  → Prepare action (this is where validations actually run)
  → Activate
```

An `on save` validation **does NOT run automatically** on `draftActivate` unless it is declared in `Prepare`.

```abap
" ❌ WRONG — validation declared but not in Prepare
define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body

  draft action Activate optimized;
  draft action Discard;
  draft action Edit;
  draft action Resume;
  draft determine action Prepare;   " ← empty Prepare = no validation runs

  validation validateDates on save { create; update; field BeginDate; }
}

" ✅ CORRECT — the validation must be declared in Prepare
define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body

  draft action Activate optimized;
  draft action Discard;
  draft action Edit;
  draft action Resume;
  draft determine action Prepare {
    validation validateDates;        " ← required to fire on save
    validation validateAgency;
    validation validateAmount;
    determination setAdminFields;    " determinations are also needed here if they should fire on save
  }

  validation validateDates  on save { create; update; field BeginDate, EndDate; }
  validation validateAgency on save { create; field AgencyId; }
  validation validateAmount on save { create; field NetAmount; }
}
```

### `draft determine action Prepare` vs `draft action Activate optimized`

| | `Prepare` | `Activate optimized` |
|---|---|---|
| **When it runs** | User clicks Save → check button → before Activate | When Activate skips unchanged entities |
| **Validation here** | ✅ Runs validations/determinations | ⚠️ `optimized` skips entities that are not changed |
| **Use when** | Pre-save feedback (validate before commit) | Performance optimization |

> ⚠️ **`Activate optimized` + validation**: If an entity has not changed since the previous save,
> `optimized` skips that entity → the validation does not run → old errors are not re-checked.
> Use `(always)` in Prepare to force it: see Section 13.

---

## 7. Root Cause D — Field Trigger Does Not Match CDS Field Name

**Symptom:** The validation only fires on CREATE, but does not fire when a specific field is updated.

```abap
" DDIC table field: begin_date
" CDS view field:   BeginDate  (alias or CamelCase mapping)

" ❌ WRONG — uses the DB table field name
validation validateDates on save { create; field begin_date; }
"                                          ↑ DB name → syntax error or does not fire

" ✅ CORRECT — use the CDS field name (CamelCase as in the CDS view)
validation validateDates on save { create; field BeginDate, EndDate; }
"                                          ↑ CDS field name

" Check the correct name: open the CDS interface view → look at the field name
" Or: BDEF → hover over the field name → ADT highlights it if wrong
```

**Common field name mismatches:**

| DB field | ❌ Wrong in BDEF | ✅ Correct in BDEF |
|---|---|---|
| `begin_date` | `begin_date` | `BeginDate` |
| `overall_status` | `overall_status` | `OverallStatus` |
| `net_amount` | `net_amount` | `NetAmount` |
| `booking_fee` | `booking_fee` | `BookingFee` |

---

## 8. Root Cause E — READ ENTITIES Reads the DB Instead of the Buffer

**Symptom:** The validation fires but checks the wrong data — it does not see the value just entered.

```abap
" ❌ WRONG — SELECT reads old data from the DB, does not see uncommitted changes
METHOD validateDates.
  LOOP AT keys INTO DATA(ls_key).
    SELECT SINGLE begin_date end_date
      FROM ztravel
      WHERE travel_id = @ls_key-TravelId
      INTO @DATA(ls_db).
    " ls_db-begin_date = value in the DB (old), not the value the user just entered!

    IF ls_db-begin_date IS INITIAL.
      " → will NOT catch the error if begin_date is initial only in the buffer
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — READ ENTITIES IN LOCAL MODE reads from the transactional buffer
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel
    FIELDS ( TravelId BeginDate EndDate )
    WITH CORRESPONDING #( keys )   " ← keys parameter from the method signature
    RESULT DATA(lt_travels)
    FAILED DATA(read_failed).

  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-BeginDate IS INITIAL.
      " Reads from the buffer → sees the value the user is currently entering
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

> ℹ️ **Exception**: If a validation needs data from another DB table (cross-entity check,
> e.g. check that an Agency exists in table ZAgency) → `SELECT` from the DB is valid for that data.
> But for the data of the entity being validated → you must use `READ ENTITIES IN LOCAL MODE`.

---

## 9. Root Cause F — `%state_area` Is Not Cleared

**Symptom:** Error messages from the previous save are still shown even though the error was fixed.
Or: messages are duplicated after each save.

```abap
" ❌ WRONG — state_area is not cleared → old messages accumulate
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( BeginDate EndDate )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-EndDate < ls_travel-BeginDate.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky = ls_travel-%tky
        " %state_area MISSING → persists indefinitely in draft!
        %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                      text     = 'End date before begin date' )
      ) TO reported-travel.
    ENDIF.
    " If the error was fixed and the IF is not entered → there is no entry in reported
    " → old state messages from the draft remain!
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — always clear state_area FIRST, whether or not there is an error
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( BeginDate EndDate )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  LOOP AT lt_travels INTO DATA(ls_travel).
    " Step 1: ALWAYS append clear entry for this state_area
    APPEND VALUE #(
      %tky        = ls_travel-%tky
      %state_area = 'VALIDATE_DATES'   " unique name per validation method
    ) TO reported-travel.

    " Step 2: Check and add error messages
    IF ls_travel-EndDate < ls_travel-BeginDate.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky        = ls_travel-%tky
        %state_area = 'VALIDATE_DATES'  " same state_area
        %element-EndDate = if_abap_behv=>mk-on
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'End date must be after begin date' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

**`%state_area` naming rules:**
- Must be unique per validation method across the whole BO
- String constant, uppercase convention: `'VALIDATE_DATES'`, `'VALIDATE_AGENCY'`
- Two validations using the same `%state_area` will clear each other's messages

---

## 10. Root Cause G — Validation Reports `failed` but Save Still Happens

**Symptom:** The message is shown but in yellow (warning), and the data is still saved.

**Cause 1: `failed` is not populated** — only `reported`, no `failed`

```abap
" ❌ WRONG — only reports a message, does not populate failed → save is not blocked
METHOD validateDates.
  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-BeginDate IS INITIAL.
      " Only reported, NO failed:
      APPEND VALUE #(
        %tky = ls_travel-%tky
        %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                      text = 'Begin date required' )
      ) TO reported-travel.
      " ← missing: APPEND VALUE #( %tky = ... ) TO failed-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — both failed AND reported must be populated to block save
METHOD validateDates.
  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-BeginDate IS INITIAL.
      " Populate BOTH:
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.   " ← blocks save
      APPEND VALUE #(
        %tky = ls_travel-%tky
        %state_area = 'VALIDATE_DATES'
        %element-BeginDate = if_abap_behv=>mk-on
        %msg = new_message_with_text( severity = if_abap_behv_message=>severity-error
                                      text = 'Begin date required' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

**Cause 2: `severity` is not `-error`**

```abap
" ❌ WRONG — a warning does not block save even if failed is populated
%msg = new_message_with_text(
  severity = if_abap_behv_message=>severity-warning   " ← warning = does not block!
  text     = 'Begin date required' )

" ✅ CORRECT
severity = if_abap_behv_message=>severity-error   " ← error = blocks save
```

**Cause 3: strict(2) mode missing → stricter syntax and RAP contract checks are not active**

```abap
" Strict mode adds syntax checks; strict(2) also turns RAP BO contract violations into runtime errors
" ✅ Make sure the BDEF uses strict(2):
managed implementation in class zbp_z_i_travel unique;
strict ( 2 );   " ← required for production
```

---

## 11. Root Cause H — Determination on Modify: Field Does Not Change

**Symptom:** A determination `on modify { field X; }` does not fire when expected.

```abap
" BDEF:
determination setTotalPrice on modify { field UnitPrice, Quantity; }

" Situations where it does not fire:
" 1. The user does not change UnitPrice or Quantity in this request
" 2. The user sets UnitPrice = same value as before (e.g. 100 → 100)
"    → RAP still fires because the field WAS SET in the request (old/new values are not compared)
" 3. Determination on modify = only fires in the interaction phase
"    If you test through direct EML without setting the field → it does not fire
```

**Solution when you need to force it to fire regardless of field change:**

```abap
" Option 1: Add a create trigger
determination setTotalPrice on modify { create; field UnitPrice, Quantity; }
" → fires on a new create OR when UnitPrice/Quantity is set

" Option 2: Use on save instead of on modify
determination setTotalPrice on save { create; update; }
" → fires on every save, regardless of which field changed

" Option 3: Use a determine action with (always) in Prepare
draft determine action Prepare {
  determination ( always ) setTotalPrice;   " ← force fire on every Prepare
}
determination setTotalPrice on save { create; update; }
```

**Determination on save vs on modify:**

| | `on modify` | `on save` |
|---|---|---|
| **Timing** | Right in the interaction phase | Save sequence — after the interaction phase |
| **Can read buffer?** | ✅ READ ENTITIES IN LOCAL MODE | ✅ READ ENTITIES IN LOCAL MODE (runs in `finalize`, not in `save_modified`) |
| **When to use** | Real-time field derivation (totals, status) | Post-processing after all changes are done |
| **Side effects** | Can trigger other determinations | Does not trigger determination on modify |

---

## 12. Root Cause I — Wrong Method Signature

**Symptom:** Activation error, or the method exists but is never called.

```abap
" BDEF:
validation validateDates on save { create; field BeginDate; }

" ❌ WRONG — the validation name after ~ is not in the BDEF (case alone is not a problem: ABAP names are case-insensitive)
METHODS:
  ValidateDates FOR VALIDATE ON SAVE    " ← capital V is fine (case-insensitive)
    IMPORTING keys FOR z_i_travel~ValidateDate.   " ← typo: the BDEF validation is validateDates

" ❌ WRONG — missing FOR VALIDATE ON SAVE keyword
METHODS:
  validateDates                          " ← does not declare this as a validation method
    IMPORTING keys FOR z_i_travel~validateDates.

" ❌ WRONG — wrong entity name in signature (alias vs view name)
METHODS:
  validateDates FOR VALIDATE ON SAVE
    IMPORTING keys FOR z_i_travel~validateDates.    " ← z_i_travel = view name
    " but the BDEF uses alias Travel → must use Travel~validateDates
    " (entity name in the signature = the alias if one is declared)

" ✅ CORRECT — standard method signature
METHODS:
  validateDates FOR VALIDATE ON SAVE
    IMPORTING keys FOR Travel~validateDates.
"             ↑ method name must exactly match the BDEF declaration
"                              ↑ alias (if declared, else entity name) ~ validation name
```

**Quick check:** In ADT, after activating the BDEF → Quick Fix (Ctrl+1) on the class definition will auto-generate the correct signature. Use Quick Fix instead of writing it by hand.

---

## 13. Draft `(always)` — Force Trigger Regardless of Field Changes

Use `(always)` in `Prepare` when a validation/determination must always run,
regardless of whether any field changed.

```abap
" Use case: User opens a draft → changes nothing → presses Save
" Normally: the validation only fires for changed fields → mandatory fields are not checked!
" Fix: (always) in Prepare

define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body

  draft action Activate optimized;
  draft action Discard;
  draft action Edit;
  draft action Resume;

  draft determine action Prepare {
    " WITHOUT (always): only fires for changed entities
    validation validateDates;

    " WITH (always): always fires for all instances, whether or not there are changes
    validation ( always ) validateMandatory;    " ← mandatory field check: use (always)
    determination ( always ) setAdminFields;   " ← admin fields: use (always) to always refresh
  }

  validation validateDates     on save { create; update; field BeginDate, EndDate; }
  validation validateMandatory on save { create; update; }
  determination setAdminFields on save { create; update; }
}
```

**When to use `(always)`:**

| Scenario | Use `(always)`? |
|---|---|
| Mandatory field validation | ✅ Yes — must be checked even if the user does not touch the field |
| Date range validation | Depends — if you want to re-validate on every save → Yes |
| Admin fields (CreatedAt/ChangedAt) | ✅ Yes — always update |
| Calculated total | ✅ Yes — re-calculate on every save to ensure consistency |
| Complex business rule | ✅ Yes if the rule can be invalidated when other related data changes |
| Performance-sensitive check (BAPI call) | ❌ No — only fire when the relevant field changes |

> Source: https://community.sap.com/t5/technology-q-a/sap-rap-trigger-determination-on-save-without-field-changes/qaq-p/13707003

---

## 14. Validation on Child Entity in Prepare

When a BO has a composition (parent → child), a validation on the child needs a special declaration.

```abap
" Interface BDEF — child entity
define behavior for Z_I_Booking alias Booking ... {
  " in the child entity:
  validation validateFlightDate on save { create; update; field FlightDate; }
}

" Interface BDEF — parent entity
define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body

  draft determine action Prepare {
    validation validateDates;              " ← parent validation
    validation Booking~validateFlightDate; " ← child validation with syntax: Alias~method
    "           ↑ alias of the child entity = Booking (from "alias Booking" in the child BDEF)
  }

  validation validateDates on save { create; update; }
}

" ⚠️ Note:
" - the delete trigger must NOT be used in a child validation when in Prepare
" - The alias must match the "alias" keyword in the child BDEF declaration
```

---

## 15. Execution Order and Priority

```
SAVE SEQUENCE order:
  1. finalize()           — final derivations (saver class)
  2. check_before_save()  — unmanaged only: last validation (saver class)
  3. Validations          — all validations run (order not guaranteed)
  4. save_modified()      — persist (if there is no failed)
  5. cleanup_finalize()

In the INTERACTION PHASE:
  Determinations on modify → fire immediately when a field changes in the buffer
  There is no guaranteed order between determinations → do not depend on order!
```

```abap
" ⚠️ Do NOT write code that depends on validation order:
" validation A must run BEFORE validation B → NOT guaranteed
" Solution: merge into one validation method, or do not depend on order
```

---

## 16. State Messages — When to Use and When Not To

```
Use state messages (%state_area):
  ✅ Validation on save in a managed BO
  ✅ Validation/determination in Prepare (draft)
  ✅ Unmanaged: check_before_save / finalize

DO NOT use state messages:
  ❌ Actions (a state message in an action or function added at projection level causes a short dump)
  ❌ Determination on modify (not a state context)
  ❌ Transition messages (e.g. "Order submitted successfully")
     → Use instead: new_message_with_text without %state_area
```

```abap
" State message = tied to the STATE of the entity, persists until the state changes
" Use in a validation:
APPEND VALUE #(
  %tky        = ls_travel-%tky
  %state_area = 'VALIDATE_DATES'   " ← state message
  %msg        = new_message_with_text( severity = ... text = '...' )
) TO reported-travel.

" Transition message = tied to the CURRENT request, lost after the request completes
" Use in an action or general feedback:
APPEND VALUE #(
  %tky = ls_travel-%tky
  " NO %state_area ← transition message
  %msg = new_message_with_text( severity = ... text = '...' )
) TO reported-travel.
```

> Source: https://community.sap.com/t5/abap-blog-posts/validation-in-draft-with-state-messages-in-rap/ba-p/14228996

---

## 17. Anti-Patterns

### ❌ AP-VAL-01: MODIFY ENTITIES in a validation

```abap
" ❌ WRONG — a validation must NOT modify the buffer
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE ...
  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-BeginDate IS INITIAL.
      " "Fix" the date automatically? WRONG!
      MODIFY ENTITIES OF z_i_travel IN LOCAL MODE   " ← FORBIDDEN in validation
        ENTITY Travel UPDATE FIELDS ( BeginDate )
        WITH VALUE #( ( %tky = ls_travel-%tky BeginDate = sy-datum ) ).
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — a validation only CHECKS, it does not fix
" If you need auto-fix → use a determination on save instead of a validation
```

---

### ❌ AP-VAL-02: Validation not exposed in the projection

```abap
" ❌ WRONG — the validation is "missing" because the developer forgot to expose it
projection; strict ( 2 ); use draft;
define behavior for Z_C_Travel alias Travel {
  use create; use update; use delete;
  " validation is not exposed → does not fire from the UI
}

" ✅ CORRECT
projection; strict ( 2 ); use draft;
define behavior for Z_C_Travel alias Travel {
  use create; use update; use delete;
  use validation validateDates;
  use validation validateMandatory;
}
```

---

### ❌ AP-VAL-03: Skipping Prepare in a draft BO

```abap
" ❌ WRONG — validation declared but not in Prepare
define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body
  draft determine action Prepare;  " ← empty Prepare
  validation validateDates on save { create; update; }
}

" ✅ CORRECT
define behavior for Z_I_Travel alias Travel ... {
  " with draft; belongs in the BDEF header, not in the entity body
  draft determine action Prepare {
    validation validateDates;   " ← the validation must be here to fire on save
  }
  validation validateDates on save { create; update; }
}
```

---

### ❌ AP-VAL-04: Using a state message in an action

```abap
" ❌ WRONG — state message in an action (not a state context; short dump if the action is added at projection level)
METHOD acceptTravel.
  ...
  APPEND VALUE #(
    %tky        = ls_travel-%tky
    %state_area = 'ACCEPT_ACTION'   " ← FORBIDDEN in action!
    %msg        = new_message_with_text( ... )
  ) TO reported-travel.
ENDMETHOD.

" ✅ CORRECT — use a transition message (no %state_area) in an action
METHOD acceptTravel.
  ...
  APPEND VALUE #(
    %tky = ls_travel-%tky   " no %state_area
    %msg = new_message_with_text( severity = if_abap_behv_message=>severity-success
                                  text     = 'Travel accepted' )
  ) TO reported-travel.
ENDMETHOD.
```

---

### ❌ AP-VAL-05: Field trigger uses a DB column name

```abap
" ❌ WRONG
validation validateBegin on save { field begin_date; }   " DB column name

" ✅ CORRECT
validation validateBegin on save { field BeginDate; }    " CDS field name
```

---

### ❌ AP-VAL-06: Determination on modify for admin fields — not using (always) in Prepare

```abap
" ❌ WRONG — admin fields are not updated if the user changes nothing
draft determine action Prepare {
  determination setAdminFields;   " ← WITHOUT (always): skipped if there are no changes
}
determination setAdminFields on save { create; update; }

" ✅ CORRECT
draft determine action Prepare {
  determination ( always ) setAdminFields;  " ← always update timestamps
}
determination setAdminFields on save { create; update; }
```

---

## 18. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — Validations | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/abenbdl_validations.htm | Syntax, trigger conditions |
| SAP Help — Determinations | https://help.sap.com/docs/abap-cloud/abap-rap/determinations | Determination syntax, on modify vs on save |
| SAP Help — draft action Prepare | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_draft_action.htm | Prepare, (always), Activate optimized |
| SAP Help — determine action | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_determine_action.htm | determine action, child~validation syntax |
| SAP Community — State messages | https://community.sap.com/t5/abap-blog-posts/validation-in-draft-with-state-messages-in-rap/ba-p/14228996 | State vs transition messages, %state_area |
| SAP Community — Trigger on save without field change | https://community.sap.com/t5/technology-q-a/sap-rap-trigger-determination-on-save-without-field-changes/qaq-p/13707003 | (always) keyword usage |
| SAP Community — Validation not triggering (unmanaged) | https://community.sap.com/t5/technology-q-a/validation-not-triggering-abap-rap-unmanaged/qaq-p/12770407 | Unmanaged + draft validation patterns |
| devdiary.ch — Register validation event | https://devdiary.ch/2024/01/15/how-to-register-a-validation-event-in-sap-rap-for-create-and-update/ | Prepare + validation step-by-step |
| discoveringabap.com — Determine Actions | https://discoveringabap.com/2023/03/30/determine-actions-in-abap-restful-application-programming-model/ | Determine action, child~method syntax |
| SAP Community — Precheck, Validation, Determination | https://community.sap.com/t5/technology-blog-posts-by-members/precheck-methods-validations-determinations-read-and-modify-eml-statements/ba-p/14032642 | Combined patterns, (always) in Prepare |
| sachinartani.com — Validation & Precheck | https://sachinartani.com/blog/sap-rap-validation-and-precheck | Practical validation + precheck guide |