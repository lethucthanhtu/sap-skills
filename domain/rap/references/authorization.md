# RAP — Authorization & Feature Control

A complete guide to authorization in RAP: global vs instance authorization,
authorization control vs feature control, declarations in the BDEF, implementing the 4 methods
(`get_global_authorizations`, `get_instance_authorizations`, `get_global_features`,
`get_instance_features`), `AUTHORITY-CHECK` in ABAP Cloud, authorization context /
privileged mode, and precheck. The code in this file is checked directly against the
**ABAP Flight Reference Scenario — branch `ABAP-platform-cloud`** (SAP-samples).

> **Read this file when:** the question is about `authorization master`, `authorization dependent by`,
> `get_global_authorizations`, `get_instance_authorizations`, `get_global_features`,
> `get_instance_features`, `%global`, `if_abap_behv=>auth-allowed`, `fc-o-enabled`,
> `fc-f-read_only`, `AUTHORITY-CHECK` in RAP, `authorization context`, privileged mode,
> `( authorization : update )` on an action/association, precheck, feature control,
> an action that is "greyed out" (disabled) on the UI, dynamic read-only fields, instance-based authorization.

---

## Table of Contents

1. [Overview — The RAP Authorization Model](#1-overview--the-rap-authorization-model)
2. [Declarations in the BDEF](#2-declarations-in-the-bdef)
3. [Global Authorization — `get_global_authorizations`](#3-global-authorization--get_global_authorizations)
4. [Instance Authorization — `get_instance_authorizations`](#4-instance-authorization--get_instance_authorizations)
5. [Feature Control — global vs instance features](#5-feature-control--global-vs-instance-features)
6. [The Real Authorization Check — `AUTHORITY-CHECK` in ABAP Cloud](#6-the-real-authorization-check--authority-check-in-abap-cloud)
7. [Authorization Context & Privileged Mode](#7-authorization-context--privileged-mode)
8. [Precheck — early authorization](#8-precheck--early-authorization)
9. [Projection layer & authorization across the phases](#9-projection-layer--authorization-across-the-phases)
10. [Environment Differences — ECC / On-Prem / Cloud](#10-environment-differences--ecc--on-prem--cloud)
11. [Anti-Patterns](#11-anti-patterns)
12. [Debug Checklist](#12-debug-checklist)
13. [Sources](#13-sources)

---

## 1. Overview — The RAP Authorization Model

RAP splits authorization into **two independent axes** — do not confuse them, because they
are called at different times and return different structures:

```
┌───────────────────────────────────────────────────────────────────┐
│  AXIS 1 — AUTHORIZATION CONTROL  (is the user ALLOWED to?)          │
│                                                                     │
│  get_global_authorizations   → type-level: may the user create /   │
│                                 update / delete this BO at all?     │
│  get_instance_authorizations → instance-level: may the user change │
│                                 THIS very instance?                 │
│  Result: if_abap_behv=>auth-allowed / auth-unauthorized            │
│  Violation → operation is REJECTED + error message                 │
├───────────────────────────────────────────────────────────────────┤
│  AXIS 2 — FEATURE CONTROL  (is the operation/field AVAILABLE?)      │
│                                                                     │
│  get_global_features    → static: action always hidden/shown by    │
│                           configuration                            │
│  get_instance_features  → dynamic: action/field enabled by STATE   │
│                            of the instance (e.g. accepted → locked)│
│  Result: fc-o-enabled / fc-o-disabled  (operation)                 │
│           fc-f-read_only / fc-f-mandatory / fc-f-unrestricted (field)│
│  Violation: button is "greyed out" in Fiori, field is read-only    │
└───────────────────────────────────────────────────────────────────┘
```

**Core distinction:**

| | Authorization Control | Feature Control |
|---|---|---|
| Question | "Is this user ALLOWED?" | "Is this operation AVAILABLE right now?" |
| Based on | The user's role / authorization object | The business state of the instance |
| Global method | `get_global_authorizations` | `get_global_features` |
| Instance method | `get_instance_authorizations` | `get_instance_features` |
| How Fiori shows it | "Not authorized" error on the operation | Greyed-out button, locked field |
| Bypassed when | privileged mode | not bypassed automatically |

⚠️ **The most common mistake**: using feature control for security. Feature control is only
UX (hiding buttons for tidiness) — the user can still call OData directly. **Real security must live in
authorization control** (and, for data writes, in validations in the save sequence).

**Runtime call order** (important for understanding when the code runs):

```
1. Global authorization  → blocks early at type level (user has no role → denied outright)
2. Instance features      → decides which buttons are enabled on each record
3. Instance authorization → when the user actually updates/deletes a specific instance
4. (Precheck)             → if present, runs even before the buffer modification
```

---

## 2. Declarations in the BDEF

Authorization starts with declarations in the behavior definition. There are 3 levels of declaration.

### 2.1 Root-level: `authorization master`

Declared right after `define behavior for ...`:

```abap
" Managed root BO — combines global and instance authorization
define behavior for Z_R_Travel alias Travel
implementation in class zbp_r_travel unique
persistent table ztravel
lock master
authorization master ( global, instance )   " ✅ both axes at once
{
  ...
}
```

Valid values of `authorization master`:

| Declaration | Meaning | Method to implement |
|---|---|---|
| `authorization master ( global )` | Type-level check only | `get_global_authorizations` |
| `authorization master ( instance )` | Per-instance check only | `get_instance_authorizations` |
| `authorization master ( global, instance )` | Both | Both methods |
| `authorization master ( none )` | No check (⚠️ use only when truly public) | none needed |

```abap
" ❌ WRONG — global declared but the method is not implemented
authorization master ( global )
" → runtime: the framework calls get_global_authorizations but the method is empty/missing
"   → every operation is treated as unauthorized or returns inconsistent results

" ✅ CORRECT — implement everything you declare
authorization master ( global )   " + fully implement get_global_authorizations
```

### 2.2 Child entity: `authorization dependent by`

A child (booking, item...) in a composition **usually does not authorize itself** but inherits
from the root via an association:

```abap
" Child entity inherits authorization from root Travel via association _Travel
define behavior for Z_R_Booking alias Booking
implementation in class zbp_r_booking unique
persistent table zbooking
lock dependent by _Travel
authorization dependent by _Travel   " ✅ booking authorization = parent travel authorization
{
  update;
  delete;
  association _Travel;
  ...
}
```

`authorization dependent by _Travel` means: when a user operates on a Booking, the framework
evaluates authorization based on the parent Travel (via association `_Travel`). There is no need to write
`get_*_authorizations` for Booking.

```abap
" ❌ WRONG — child declares authorization master and leaves it empty
define behavior for Z_R_Booking alias Booking
authorization master ( instance )    " must implement it itself, easily drifts from root
{ ... }

" ✅ CORRECT — child uses dependent by, inheriting authorization from root consistently
authorization dependent by _Travel
```

### 2.3 Per-operation: `( authorization : <op> )`

Attach an authorization requirement to individual actions / associations / determine actions. This is the way
to say "this action needs authorization as if it were an update":

```abap
define behavior for Z_R_Travel alias Travel
authorization master ( global, instance )
{
  create;
  update;
  delete;

  " action requires update authorization → when the user calls acceptTravel, the framework checks update authorization
  action ( features : instance, authorization : update ) acceptTravel result [1] $self;
  action ( features : instance, authorization : update ) rejectTravel result [1] $self;

  " association: creating a child booking also requires update authorization on the travel
  association _Booking { create ( features : instance, authorization : update ); }

  " determine action that triggers a validation is also bound to update authorization
  determine action ( authorization : update ) validateDateRange { validation validateDates; }
}
```

If you **do not** declare `authorization : ...` on an action, that action does not trigger its own
instance authorization check — it follows the framework default. For an action that
changes data, you should almost always attach `authorization : update`.

```abap
" ❌ WRONG — action writes data but has no authorization attached
action ( features : instance ) acceptTravel result [1] $self;
" → get_instance_authorizations may not be called for this action

" ✅ CORRECT
action ( features : instance, authorization : update ) acceptTravel result [1] $self;
```

### 2.4 Feature control declaration: `( features : ... )`

Declares that a field/action/association has dynamically controlled availability:

```abap
{
  field ( features : instance ) BookingFee;          " field read-only dynamically per instance
  action ( features : instance ) acceptTravel ...;   " action dynamically enabled/disabled
  action ( features : global   ) resetAllCounters;   " action statically hidden/shown (global)
}
```

- `features : instance` → the framework calls `get_instance_features` for each record.
- `features : global` → the framework calls `get_global_features` once.

---

## 3. Global Authorization — `get_global_authorizations`

**Purpose**: block at type level. For example "a user with a read-only role may not create/update/delete
any Travel". Runs early, without reading any instance.

Signature (verified — flight reference scenario, branch cloud):

```abap
METHODS get_global_authorizations FOR GLOBAL AUTHORIZATION
  IMPORTING REQUEST requested_authorizations FOR Travel
  RESULT result.
```

Standard pattern — read `requested_authorizations`, set `result`, and append a message to
`reported` with `%global = if_abap_behv=>mk-on`:

```abap
METHOD get_global_authorizations.
  " create ---------------------------------------------------------
  IF requested_authorizations-%create EQ if_abap_behv=>mk-on.
    IF is_create_granted( ) = abap_true.
      result-%create = if_abap_behv=>auth-allowed.
    ELSE.
      result-%create = if_abap_behv=>auth-unauthorized.
      APPEND VALUE #( %msg    = NEW zcm_travel(
                                    textid   = zcm_travel=>not_authorized
                                    severity = if_abap_behv_message=>severity-error )
                      %global = if_abap_behv=>mk-on ) TO reported-travel.
    ENDIF.
  ENDIF.

  " update (Edit on a draft is treated as update) --------------------
  IF requested_authorizations-%update      = if_abap_behv=>mk-on OR
     requested_authorizations-%action-Edit = if_abap_behv=>mk-on.
    IF is_update_granted( ) = abap_true.
      result-%update      = if_abap_behv=>auth-allowed.
      result-%action-Edit = if_abap_behv=>auth-allowed.
    ELSE.
      result-%update      = if_abap_behv=>auth-unauthorized.
      result-%action-Edit = if_abap_behv=>auth-unauthorized.
      APPEND VALUE #( %msg    = NEW zcm_travel(
                                    textid   = zcm_travel=>not_authorized
                                    severity = if_abap_behv_message=>severity-error )
                      %global = if_abap_behv=>mk-on ) TO reported-travel.
    ENDIF.
  ENDIF.

  " delete ---------------------------------------------------------
  IF requested_authorizations-%delete = if_abap_behv=>mk-on.
    IF is_delete_granted( ) = abap_true.
      result-%delete = if_abap_behv=>auth-allowed.
    ELSE.
      result-%delete = if_abap_behv=>auth-unauthorized.
      APPEND VALUE #( %msg    = NEW zcm_travel(
                                    textid   = zcm_travel=>not_authorized
                                    severity = if_abap_behv_message=>severity-error )
                      %global = if_abap_behv=>mk-on ) TO reported-travel.
    ENDIF.
  ENDIF.
ENDMETHOD.
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#bp_travel_d.clas.locals_imp.abap` — adapted to the `Z_` namespace.

> **About message class `zcm_travel`:** this is a class you create yourself; it must implement the interface
> `if_abap_behv_message` (usually by inheriting `cx_static_check` + implementing that interface)
> before it can be assigned to `%msg`. The reference scenario uses `/dmo/cm_flight_messages` for this
> role. In addition, the behavior pool has a ready-made helper `new_message_with_text(
> severity = ... text = ... )` to quickly create a message from free text (used in Section 5.3).
> Both approaches (`NEW zcm_...( )` and `new_message_with_text( )`) are verified in SAP-samples.

**Key points:**

- Only set `result-%create/%update/%delete` for what was **requested** (`requested_authorizations`).
  Answer whatever the framework asks — there is no need to set everything.
- For a draft-enabled BO, the `Edit` action is handled **as an update** (`%action-Edit`).
- The message uses `%global = if_abap_behv=>mk-on` (not `%tky`) because this is a type-level error,
  not tied to a specific instance.
- Global authorization **must not** read any instance — no `READ ENTITIES`. If instance data is
  needed to decide → that is **instance** authorization.

```abap
" ❌ WRONG — sets every result, including ones that were not requested
result-%create = if_abap_behv=>auth-allowed.
result-%update = if_abap_behv=>auth-allowed.   " the user did not request %update
result-%delete = if_abap_behv=>auth-allowed.
" → redundant, and easily returns allowed by mistake for an operation that was not checked

" ✅ CORRECT — answer only what was requested (see the IF pattern above)
```

---

## 4. Instance Authorization — `get_instance_authorizations`

**Purpose**: authorization per **individual instance**. For example "a user may only edit Travels belonging to
an agency in a country they manage". The instance must be read to get its attributes (agency, country...).

Signature (verified):

```abap
METHODS get_instance_authorizations FOR INSTANCE AUTHORIZATION
  IMPORTING keys REQUEST requested_authorizations FOR Travel
  RESULT result.
```

Standard pattern — **always `READ ENTITIES ... IN LOCAL MODE`** to get instance attributes from the
transactional buffer, then (if a before-image is needed) SELECT from the active table, and distinguish
**an active instance (persisted)** from **a draft/newly created instance**:

```abap
METHOD get_instance_authorizations.
  DATA: update_requested TYPE abap_bool,
        delete_requested TYPE abap_bool,
        update_granted   TYPE abap_bool,
        delete_granted   TYPE abap_bool.

  " (1) Read the fields needed for auth from the transactional buffer — do NOT SELECT from the DB directly
  READ ENTITIES OF Z_R_Travel IN LOCAL MODE
    ENTITY Travel
      FIELDS ( AgencyID )
      WITH CORRESPONDING #( keys )
      RESULT DATA(travels)
    FAILED failed.

  CHECK travels IS NOT INITIAL.

  " (2) Get the before-image from the active table (only persisted instances have one)
  "     auth by the agency country_code → need to join to the agency table
  SELECT FROM ztravel      AS travel
    INNER JOIN zagency     AS agency ON travel~agency_id = agency~agency_id
    FIELDS travel~travel_uuid, travel~agency_id, agency~country_code
    FOR ALL ENTRIES IN @travels
    WHERE travel_uuid = @travels-TravelUUID
    INTO TABLE @DATA(travel_agency_country).

  update_requested = COND #( WHEN requested_authorizations-%update      = if_abap_behv=>mk-on
                               OR requested_authorizations-%action-Edit = if_abap_behv=>mk-on
                             THEN abap_true ELSE abap_false ).
  delete_requested = COND #( WHEN requested_authorizations-%delete = if_abap_behv=>mk-on
                             THEN abap_true ELSE abap_false ).

  LOOP AT travels INTO DATA(travel).
    READ TABLE travel_agency_country WITH KEY travel_uuid = travel-TravelUUID
      ASSIGNING FIELD-SYMBOL(<country>).

    IF sy-subrc = 0.
      " (3a) ACTIVE instance (has before-image) → check against persisted data
      IF update_requested = abap_true.
        update_granted = is_update_granted( <country>-country_code ).
        IF update_granted = abap_false.
          APPEND VALUE #( %tky              = travel-%tky
                          %msg              = NEW zcm_travel(
                                                textid    = zcm_travel=>not_authorized_for_agency
                                                agency_id = travel-AgencyID
                                                severity  = if_abap_behv_message=>severity-error )
                          %element-AgencyID = if_abap_behv=>mk-on ) TO reported-travel.
        ENDIF.
      ENDIF.
      IF delete_requested = abap_true.
        delete_granted = is_delete_granted( <country>-country_code ).
        IF delete_granted = abap_false.
          APPEND VALUE #( %tky              = travel-%tky
                          %msg              = NEW zcm_travel(
                                                textid    = zcm_travel=>not_authorized_for_agency
                                                agency_id = travel-AgencyID
                                                severity  = if_abap_behv_message=>severity-error )
                          %element-AgencyID = if_abap_behv=>mk-on ) TO reported-travel.
        ENDIF.
      ENDIF.
    ELSE.
      " (3b) DRAFT or NEWLY CREATED instance (no before-image yet)
      "      → check create authorization instead of update/delete
      update_granted = delete_granted = is_create_granted( ).
      IF update_granted = abap_false.
        APPEND VALUE #( %tky              = travel-%tky
                        %msg              = NEW zcm_travel(
                                              textid   = zcm_travel=>not_authorized
                                              severity = if_abap_behv_message=>severity-error )
                        %element-AgencyID = if_abap_behv=>mk-on ) TO reported-travel.
      ENDIF.
    ENDIF.

    " (4) Write the result for each instance via %tky
    APPEND VALUE #( LET upd = COND #( WHEN update_granted = abap_true
                                      THEN if_abap_behv=>auth-allowed
                                      ELSE if_abap_behv=>auth-unauthorized )
                        del = COND #( WHEN delete_granted = abap_true
                                      THEN if_abap_behv=>auth-allowed
                                      ELSE if_abap_behv=>auth-unauthorized )
                    IN  %tky           = travel-%tky
                        %update        = upd
                        %action-Edit   = upd
                        %delete        = del ) TO result.
  ENDLOOP.
ENDMETHOD.
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#bp_travel_d.clas.locals_imp.abap` — adapted to `Z_`.

**Key points:**

- **`READ ENTITIES ... IN LOCAL MODE`** to get attributes from the buffer. Do not `SELECT` that
  field from the DB (the buffer may have changed relative to the DB).
- If you need a **before-image** (the persisted value, e.g. the old agency to match authorization) → SELECT from
  the active table is valid, because the before-image exists only in the active table, not in the buffer.
- **You must distinguish** an active instance (has a record on the active table) from a
  draft/newly created instance (does not). A new instance → use the **create** authorization instead of update/delete.
- The result is keyed by `%tky` (draft-safe). The message is tied to `%element-<field>` so Fiori highlights
  the right field.

```abap
" ❌ WRONG — reads the auth field with SELECT from the DB inside instance auth
SELECT SINGLE agency_id FROM ztravel WHERE travel_uuid = @lv_uuid INTO @DATA(lv_agency).
" → reads stale data, ignores changes currently in the buffer

" ✅ CORRECT — READ ENTITIES IN LOCAL MODE for buffer data
READ ENTITIES OF Z_R_Travel IN LOCAL MODE ENTITY Travel FIELDS ( AgencyID ) ...
```

```abap
" ❌ WRONG — uses %key in a draft-enabled BO
APPEND VALUE #( %key = travel-%key %update = ... ) TO result.

" ✅ CORRECT — always %tky (contains %key + %is_draft) in a draft BO
APPEND VALUE #( %tky = travel-%tky %update = ... ) TO result.
```

---

## 5. Feature Control — global vs instance features

Feature control **is not security** (see Section 1) — it controls the **availability** of
actions/fields on the UI based on business state.

### 5.1 Instance features — `get_instance_features`

Most common: enable/disable an action by status, lock a field when the record is "closed".

Signature (verified):

```abap
METHODS get_instance_features FOR INSTANCE FEATURES
  IMPORTING keys REQUEST requested_features FOR Travel
  RESULT result.
```

Standard pattern (verified):

```abap
METHOD get_instance_features.
  READ ENTITIES OF Z_R_Travel IN LOCAL MODE
    ENTITY Travel
      FIELDS ( OverallStatus )
      WITH CORRESPONDING #( keys )
    RESULT DATA(travels)
    FAILED failed.

  result = VALUE #( FOR ls_travel IN travels
    ( %tky = ls_travel-%tky

      " field: lock BookingFee when the travel is already accepted
      %field-BookingFee    = COND #( WHEN ls_travel-OverallStatus = travel_status-accepted
                                     THEN if_abap_behv=>fc-f-read_only
                                     ELSE if_abap_behv=>fc-f-unrestricted )

      " action: disable acceptTravel if already accepted
      %action-acceptTravel = COND #( WHEN ls_travel-OverallStatus = travel_status-accepted
                                     THEN if_abap_behv=>fc-o-disabled
                                     ELSE if_abap_behv=>fc-o-enabled )

      " action: disable rejectTravel if already rejected
      %action-rejectTravel = COND #( WHEN ls_travel-OverallStatus = travel_status-rejected
                                     THEN if_abap_behv=>fc-o-disabled
                                     ELSE if_abap_behv=>fc-o-enabled )

      " association: disable creating Booking when the travel is already rejected
      %assoc-_Booking      = COND #( WHEN ls_travel-OverallStatus = travel_status-rejected
                                     THEN if_abap_behv=>fc-o-disabled
                                     ELSE if_abap_behv=>fc-o-enabled ) ) ).
ENDMETHOD.
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#bp_travel_d.clas.locals_imp.abap` — adapted to `Z_`.

### 5.2 Feature control constants (verified — do not mix them up)

```abap
" Operation (action, create, update, delete, association):
if_abap_behv=>fc-o-enabled      " available (default)
if_abap_behv=>fc-o-disabled     " locked / greyed out

" Field:
if_abap_behv=>fc-f-unrestricted " editable (default)
if_abap_behv=>fc-f-read_only    " ⚠️ has an underscore: read_only, NOT readonly
if_abap_behv=>fc-f-mandatory    " input required
```

⚠️ **Naming note**: the field constant is `fc-f-read_only` (with an underscore), exactly as in the code
in the reference scenario. Writing `fc-f-readonly` (no underscore) will **not compile**.

### 5.3 Global features — `get_global_features`

Use when an action is shown/hidden **statically** (independent of a specific instance) — for example an action that is only
available in a time window, or depending on system configuration.

Signature (verified):

```abap
METHODS get_global_features FOR GLOBAL FEATURES
  IMPORTING REQUEST requested_features FOR Travel
  RESULT result.
```

Standard pattern (verified — enable/disable an action by time window):

```abap
METHOD get_global_features.
  DATA(time1) = CONV t( '070000' ).
  DATA(time2) = CONV t( '120000' ).

  result = VALUE #(
    %action-setStatus = COND #( WHEN cl_abap_context_info=>get_system_time( ) BETWEEN time1 AND time2
                                THEN if_abap_behv=>fc-o-enabled
                                ELSE if_abap_behv=>fc-o-disabled ) ).

  IF result-%action-setStatus = if_abap_behv=>fc-o-disabled.
    APPEND VALUE #( %msg    = new_message_with_text(
                                text     = 'Execution of action currently not allowed.'
                                severity = if_abap_behv_message=>severity-error )
                    %global = if_abap_behv=>mk-on ) TO reported-travel.
  ENDIF.
ENDMETHOD.
```
Source: SAP-samples/abap-cheat-sheets, `src/zbp_demo_abap_rap_ro_u.clas.locals_imp.abap`
(`get_global_features`) — adapted to `Z_`.

Note: global features use `%action-...` with `fc-o-enabled/disabled`, and the message is tied to
`%global = mk-on` (not `%tky`, since it is not tied to an instance). A field-level global
feature (`%field-...`) is also valid if a field is read-only/mandatory by static configuration.

---

## 6. The Real Authorization Check — `AUTHORITY-CHECK` in ABAP Cloud

This is the easiest point to get wrong. Many documents say "ABAP Cloud does not allow `AUTHORITY-CHECK`".
**That is not true for the `AUTHORITY-CHECK OBJECT` statement.**

The reference scenario branch `ABAP-platform-cloud` uses `AUTHORITY-CHECK OBJECT` directly in
the behavior pool helpers:

```abap
METHOD is_update_granted.
  " Instance auth: pass country_code to check against the data
  IF country_code IS SUPPLIED.
    AUTHORITY-CHECK OBJECT 'ZTRVL'                 " ✅ valid in ABAP Cloud
      ID 'ZCNTRY' FIELD country_code
      ID 'ACTVT'  FIELD '02'.                       " 02 = Change
    update_granted = COND #( WHEN sy-subrc = 0 THEN abap_true ELSE abap_false ).
  ELSE.
    " Global auth: no specific country → use DUMMY
    AUTHORITY-CHECK OBJECT 'ZTRVL'
      ID 'ZCNTRY' DUMMY
      ID 'ACTVT'  FIELD '02'.
    update_granted = COND #( WHEN sy-subrc = 0 THEN abap_true ELSE abap_false ).
  ENDIF.
ENDMETHOD.
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#bp_travel_d.clas.locals_imp.abap`.

**Commonly used ACTVT values:**

| ACTVT | Meaning | Maps to RAP op |
|---|---|---|
| `01` | Create / Add | `%create` |
| `02` | Change | `%update`, `%action-Edit` |
| `03` | Display | (read — usually via DCL) |
| `06` | Delete | `%delete` |

**Key points:**

- `AUTHORITY-CHECK OBJECT '<obj>'` is a **released** part of the ABAP for Cloud
  Development language — used officially in the cloud reference scenario. What is *forbidden* in
  ABAP Cloud are the other classic authorization mechanisms (for example checking directly via
  transaction / some old APIs), not `AUTHORITY-CHECK OBJECT` itself.
- `DUMMY` is used for a global check when there is no specific value for an ID yet.
- The **authorization object** (SU21) must exist. In Public Cloud, create it via ADT
  (Authorization Object + Authorization Field). Read access (display) is usually handled
  by **DCL / Access Control** on CDS, not in `get_*_authorizations`.

⚠️ **Correction to the matrix in the current `SKILL.md`**: the "Environment Compatibility" table
in `SKILL.md` marks `AUTHORITY-CHECK = ❌ use IAM` for Cloud/BTP. The cloud reference scenario
shows that `AUTHORITY-CHECK OBJECT` **does** work in ABAP Cloud. That row should be updated
(proposal: change to ✅ for both Cloud Public and BTP for `AUTHORITY-CHECK OBJECT`).

```abap
" ❌ WRONG (incorrect assumption) — avoid AUTHORITY-CHECK, query the role table directly
SELECT ... FROM agr_users WHERE ...  " old table, not released in Cloud

" ✅ CORRECT — use AUTHORITY-CHECK OBJECT with your own authorization object
AUTHORITY-CHECK OBJECT 'ZTRVL' ID 'ZCNTRY' FIELD lv_country ID 'ACTVT' FIELD '02'.
```

---

## 7. Authorization Context & Privileged Mode

Sometimes the authorization check must be **bypassed** — for example when another BO reads/writes this BO in an
internal call (it should not be blocked by the end user's authorization), or in tests.

### 7.1 Declaration in the BDEF (verified)

```abap
" At the top of the BDEF file, before define behavior:
define authorization context NoCheckWhenPrivileged { 'ZTRVL'; }
define own authorization context by privileged mode;
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#r_travel_d.bdef.asbdef`.

- `define authorization context NoCheckWhenPrivileged { 'ZTRVL'; }` — names the context and
  lists the related authorization objects.
- `define own authorization context by privileged mode;` — allows the BO to run in privileged
  mode (skipping auth) when called from a privileged context.

### 7.2 Bypassing auth in an internal call — `IN LOCAL MODE`

In a behavior implementation, the mechanism **confirmed** for skipping checks is the
`IN LOCAL MODE` addition on EML `READ`/`MODIFY`:

> "Using the `IN LOCAL MODE` addition to ABAP EML `READ` and `MODIFY` statements can be
> used to suppress feature controls, authorization checks, and prechecks."
> — SAP-samples/abap-cheat-sheets, `08_EML_ABAP_for_RAP.md`

```abap
" In the behavior pool: internal read/write, skipping feature control + auth + precheck
READ ENTITIES OF Z_R_Travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus )
  WITH CORRESPONDING #( keys )
  RESULT DATA(travels).

MODIFY ENTITIES OF Z_R_Travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( ( %tky = ... OverallStatus = 'A' ) )
  REPORTED DATA(reported).
```

This is why every EML **inside** a determination/validation/action uses `IN LOCAL MODE`:
besides avoiding re-entering the service layer (a loop), it also skips auth/feature/precheck —
as intended, since internal phases should not be blocked by the end user's authorization.

⚠️ **About the `PRIVILEGED` addition (used outside the behavior pool):** the documentation confirms EML has
a `PRIVILEGED` addition (and `FORWARDING PRIVILEGED` to pass the privileged context on to the
next EML request) for flows that call a RAP BO from external code (a job, another service) with elevated
authorization. **The exact syntax of the `PRIVILEGED` statement could not be verified from the sources reachable
in this session** — it is not shown here to avoid giving incorrect syntax. When needed, look it up
in ADT (F1 on `READ ENTITIES`) or SAP Help "EML in behavior pools". The invariant rule:
privileged/local mode is **for internal/system calls only**, never opened to end-user flows.

```abap
" ❌ WRONG — uses IN LOCAL MODE in a flow so that an end user deliberately exceeds their authorization
" (local mode skips auth → valid only for internal processing, not for "working around authorization")

" ✅ CORRECT — the end user goes through normal auth; IN LOCAL MODE only in internal logic
```

---

## 8. Precheck — early authorization

`precheck` allows checking **before** data enters the transactional buffer, blocking invalid input /
unauthorized input early and avoiding the cost of buffer processing.

### 8.1 Declaration in the BDEF (verified)

Precheck is an **operation specification** — placed in parentheses after the operation, not a
separate statement:

```abap
define behavior for Z_R_Travel alias Travel
{
  create ( precheck );        " ✅ verified: precheck is an operation spec
  update ( precheck );
  " action ( precheck ) approveTravel result [1] $self;   " precheck on an action is also valid
}
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#r_travel_d.bdef.asbdef`; the `( precheck )` syntax is also described in
`abap-cheat-sheets/36_RAP_Behavior_Definition_Language.md`.

```abap
" ❌ WRONG — precheck is NOT a standalone statement
precheck update;
precheck delete;

" ✅ CORRECT — precheck is a spec in the parentheses of the operation
update ( precheck );
```

### 8.2 Implement (verified)

The signature uses `FOR PRECHECK IMPORTING entities FOR <OP>` — verified:

```abap
METHODS precheck_create FOR PRECHECK IMPORTING entities FOR CREATE travel.
METHODS precheck_update FOR PRECHECK IMPORTING entities FOR UPDATE travel.
```

In the reference scenario, both delegate to a shared helper; the key point: `entities`
contains the **raw payload the user sent** (before it enters the buffer), create/update are distinguished via
`if_abap_behv=>op-m-create` / `op-m-update`, and failure is reported with `%cid` (create) + `%tky`:

```abap
METHOD precheck_update.
  " entities = raw update payload; check authorization before it enters the buffer
  " (the reference scenario calls a shared precheck_auth helper for create + update)
  DATA(agencies) = CORRESPONDING #( entities DISCARDING DUPLICATES
                     MAPPING agency_id = AgencyID EXCEPT * ).
  CHECK agencies IS NOT INITIAL.

  SELECT FROM zagency FIELDS agency_id, country_code
    FOR ALL ENTRIES IN @agencies WHERE agency_id = @agencies-agency_id
    INTO TABLE @DATA(agency_country).

  LOOP AT entities INTO DATA(entity).
    READ TABLE agency_country WITH KEY agency_id = entity-AgencyID
      ASSIGNING FIELD-SYMBOL(<country>).
    CHECK sy-subrc = 0.                       " empty/wrong AgencyID → leave it to the validation

    IF is_update_granted( <country>-country_code ) = abap_false.
      APPEND VALUE #( %tky = entity-%tky ) TO failed-travel.
      APPEND VALUE #( %tky = entity-%tky
                      %msg = NEW zcm_travel(
                               textid    = zcm_travel=>not_authorized_for_agency
                               agency_id = entity-AgencyID
                               severity  = if_abap_behv_message=>severity-error ) ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```
Source: SAP-samples/abap-platform-refscen-flight (branch `ABAP-platform-cloud`),
`src/draft/#dmo#bp_travel_d.clas.locals_imp.abap` (`precheck_create` / `precheck_update` /
`precheck_auth`) — shortened and adapted to `Z_`.

For create, use `%cid` / `%cid_ref` (the instance has no real key yet) instead of `%tky`.

**Availability** (verified by comparing the reference scenario branches):

- `precheck` appears in branch **`ABAP-platform-cloud`** (`create ( precheck ); update ( precheck );`).
- Branches **`ABAP-platform-2020`** and **`ABAP-platform-2021`** of the reference scenario do **not**
  use `precheck` in the BDEF.
- ⚠️ Its absence in the 2020/2021 samples is **not enough to conclude** the exact minimum release
  for on-prem. **A specific version cutoff could not be verified in this session** (no access to
  help.sap.com). Before committing to a version, check ADT / the system release notes.
- ECC has no RAP → not applicable.

**Precheck vs instance authorization**: precheck sees the **raw payload** and blocks **before**
it enters the buffer; instance auth evaluates authorization on the buffer/instance. Note that `IN LOCAL MODE` **skips
precheck too** (Section 7.2) — so precheck does not run for internal EML.

---

## 9. Projection layer & authorization across the phases

RAP has two BDEF layers: the **base BDEF** (interface) and the **projection BDEF** (used for the service).
Authorization is **defined and implemented in the base BDEF**. The projection only uses (`use`) it:

```abap
" Projection BDEF:
projection;
strict ( 2 );
use draft;

define behavior for Z_C_Travel alias Travel
{
  use create;
  use update;
  use delete;

  use action acceptTravel;
  use action rejectTravel;
  " Do NOT redeclare get_*_authorizations in the projection — inherited from the base
}
```

- **Authorization + feature control are implemented once in the base**; the projection inherits them.
- If an action/field is not `use`d in the projection, the UI does not see it → that is not a security
  mechanism, only exposure.

```abap
" ❌ WRONG — trying to implement get_instance_authorizations in the projection behavior pool
" → the projection has no behavior implementation for auth; wrong architecture

" ✅ CORRECT — auth in the base BO; the projection only uses it
```

**Combined phase sequence** (when the user clicks a button in Fiori):

```
UI action → Projection (use) → Base BO
   ├─ get_global_authorizations   (blocks if the user has no role)
   ├─ get_instance_features       (is the button enabled?)
   ├─ (precheck)                  (valid payload + early authorization?)
   ├─ get_instance_authorizations (may the user edit THIS record?)
   ├─ validation (on save)        (is the data valid?)
   └─ save sequence               (persist)
```

---

## 10. Environment Differences — ECC / On-Prem / Cloud

The most honest way to talk about environment differences is to rely on **direct evidence**:
compare the same BO (travel) across the branches of the flight reference scenario. The table below shows
what is **actually in the code** of each branch (verified by grepping the source):

| Evidence in the reference scenario | Branch 2020 | Branch 2021 | Branch Cloud |
|---|---|---|---|
| `get_global_authorizations` implemented | no (comment only) | ✅ (many places) | ✅ |
| `get_instance_authorizations` implemented | no | ✅ | ✅ |
| `AUTHORITY-CHECK OBJECT` in behavior pool | no | ✅ | ✅ |
| `precheck` in BDEF (`create ( precheck )`) | no | no | ✅ |
| `authorization context` / privileged mode | — | — | ✅ |

From this evidence, the things that are **verifiable**:

- **RAP authorization + `AUTHORITY-CHECK OBJECT` in the behavior pool**: present in the 2021 branch
  and Cloud (the 2020 branch has it only as comments). → On sufficiently recent S/4 On-Prem and Cloud,
  the pattern in this file works; `AUTHORITY-CHECK OBJECT` is valid in ABAP Cloud.
- **`precheck`**: seen only in the Cloud branch among the branches checked.
- **`IN LOCAL MODE`** (skips feature/auth/precheck — Section 7.2): a core addition of RAP
  EML, available everywhere there is a behavior pool.

Things that are **NOT verifiable in this session** (no access to help.sap.com) — check
in ADT / release notes before committing:

- The minimum on-prem release for `precheck` (its absence in the 2020/2021 samples is not enough
  to conclude a specific release).
- The exact ABAP release / SP numbers for each feature (for example "7.56").
- The exact syntax of the EML `PRIVILEGED` statement (see Section 7.2).

See also `environment-diff.md` (once that file is created) for the full version matrix.

**ECC note**: ECC **has no RAP** → this entire file does not apply. ECC authorization uses
classic `AUTHORITY-CHECK` directly in reports/module pools + PFCG roles.

**Read-access note**: `get_*_authorizations` authorize **write operations** (create/update/
delete/action). **Read** authorization (who sees which record) is usually done with **DCL / Access
Control** (`@AccessControl.authorizationCheck`) on the CDS view, not in the behavior
pool — this is general RAP knowledge; confirm the DCL syntax in the `cds` domain when available.
Do not try to block reads with instance authorization.

---

## 11. Anti-Patterns

**1. Using feature control as security**

```abap
" ❌ WRONG — hide the delete button to "block" the user
%action-delete = if_abap_behv=>fc-o-disabled.   " only hides it on the UI

" ✅ CORRECT — security belongs in authorization control
" get_global_authorizations / get_instance_authorizations return auth-unauthorized
```
Feature control is UX. A user can still call OData `$batch` directly if you rely only on a greyed-out button.

**2. SELECT from the DB in instance authorization instead of READ ENTITIES**

```abap
" ❌ WRONG
SELECT SINGLE agency_id FROM ztravel WHERE ... INTO @DATA(lv).  " stale data

" ✅ CORRECT
READ ENTITIES OF Z_R_Travel IN LOCAL MODE ENTITY Travel FIELDS ( AgencyID ) ...
```
The only valid exception: get the **before-image** from the active table (the persisted value) to match
authorization — as in Section 4.

**3. Forgetting `%global` in the global authorization message**

```abap
" ❌ WRONG — uses %tky in global auth (there is no instance)
APPEND VALUE #( %tky = ... %msg = ... ) TO reported-travel.

" ✅ CORRECT
APPEND VALUE #( %global = if_abap_behv=>mk-on %msg = ... ) TO reported-travel.
```

**4. Not handling draft / newly created instances in instance authorization**

```abap
" ❌ WRONG — always assumes a before-image exists
READ TABLE before_image WITH KEY ... .
delete_granted = is_delete_granted( <row>-country ).  " dumps if the row is not persisted

" ✅ CORRECT — IF sy-subrc = 0 (active) ELSE (draft/new) → check create authorization
```

**5. Hardcoding `auth-allowed` in production code**

```abap
" ❌ WRONG — leaves the demo simulation line in
create_granted = abap_true.   " "Simulation for full authorization"

" ✅ CORRECT — remove the simulation line, let AUTHORITY-CHECK decide
```
The reference scenario deliberately leaves `create_granted = abap_true` for the demo and **states clearly**
"not to be used in productive code". Do not copy it as-is to production.

**6. Action writes data but has no `authorization : update` attached**

```abap
" ❌ WRONG
action ( features : instance ) approveTravel result [1] $self;

" ✅ CORRECT
action ( features : instance, authorization : update ) approveTravel result [1] $self;
```

**7. Using `%key` instead of `%tky` in a draft-enabled BO**

```abap
" ❌ WRONG
APPEND VALUE #( %key = ... %update = ... ) TO result.

" ✅ CORRECT
APPEND VALUE #( %tky = ... %update = ... ) TO result.
```

**8. Child entity implements authorization itself instead of `dependent by`**

```abap
" ❌ WRONG — child declares authorization master ( instance ) and copies the root logic
" → authorization easily drifts between parent and child

" ✅ CORRECT
authorization dependent by _Travel
```

**9. Trying to block read access with get_instance_authorizations**

```abap
" ❌ WRONG — there is no "read authorization" in the behavior pool
" ✅ CORRECT — read authorization via DCL (@AccessControl.authorizationCheck) on CDS
```

---

## 12. Debug Checklist

**Symptom: an operation is not blocked even though the user has no authorization**

```
1. Does the BDEF declare authorization master ( global / instance )?
   → missing declaration = the framework does not call get_*_authorizations

2. Does the data-writing action have ( authorization : update )?
   → missing = instance auth does not run for that action

3. Is there still a simulation line "granted = abap_true" in is_*_granted?
   → remove the demo line, let AUTHORITY-CHECK decide

4. Is the authorization object (SU21/ADT) assigned to the test user's role?
   → AUTHORITY-CHECK always returns sy-subrc <> 0 if the object is not assigned

5. Is PRIVILEGED mode running / did a test double accidentally enable privileged mode?
```

**Symptom: a button is greyed out / a field is locked when it should be open**

```
1. Does get_instance_features read the right field state? (READ ENTITIES IN LOCAL MODE)
2. Does COND # have an ELSE branch returning fc-o-enabled / fc-f-unrestricted?
   → missing ELSE = defaults to initial → unpredictable behavior
3. Is the field/action declared ( features : instance ) in the BDEF?
4. Does the projection use that action/field?
5. Is the constant spelled correctly as fc-f-read_only (underscore)?
```

**Symptom: the auth error message does not appear in Fiori**

```
1. Is there an APPEND to reported-<entity>? (not just failed)
2. Global auth uses %global = mk-on; instance auth uses %tky
3. severity = if_abap_behv_message=>severity-error?
4. Does the message class / textid exist?
```

---

## 13. Sources

### Verified live in this session (fetched directly from GitHub)

All code in this file was checked against the files below:

| Source | URL | Content |
|---|---|---|
| Flight Ref Scenario — branch ABAP-platform-cloud | https://github.com/SAP-samples/abap-platform-refscen-flight/tree/ABAP-platform-cloud | Code verified: get_global/instance_authorizations, get_instance_features, is_*_granted, AUTHORITY-CHECK, authorization context |
| Flight Ref Scenario — bp_travel_d locals_imp | https://github.com/SAP-samples/abap-platform-refscen-flight/blob/ABAP-platform-cloud/src/draft/%23dmo%23bp_travel_d.clas.locals_imp.abap | Direct source: the 4 auth/feature methods + is_*_granted + precheck_create/update/auth |
| Flight Ref Scenario — r_travel_d BDEF | https://github.com/SAP-samples/abap-platform-refscen-flight/blob/ABAP-platform-cloud/src/draft/%23dmo%23r_travel_d.bdef.asbdef | authorization master ( global, instance ), dependent by, authorization context, `create ( precheck )` |
| Flight Ref Scenario — branch 2020 vs 2021 | https://github.com/SAP-samples/abap-platform-refscen-flight/branches | Branch comparison to verify which feature exists in which release (auth methods, AUTHORITY-CHECK, precheck) |
| ABAP Cheat Sheets — RAP BDL (`36`) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/36_RAP_Behavior_Definition_Language.md | `( precheck )` syntax, authorization/feature spec in the BDEF |
| ABAP Cheat Sheets — EML for RAP (`08`) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/08_EML_ABAP_for_RAP.md | `IN LOCAL MODE` suppresses feature/auth/precheck; %tky/%global; PRIVILEGED exists |
| ABAP Cheat Sheets — demo class ro_u | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/src/zbp_demo_abap_rap_ro_u.clas.locals_imp.abap | `get_global_features` signature + impl (time-based enable/disable) |
| ABAP Cheat Sheets — Authorization Checks (`25`) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/25_Authorization_Checks.md | RAP BO precheck for authorization on incoming values |

### Official references — not fetched in this session

⚠️ The URLs below point to official SAP documentation but are **not reachable from this session's
environment** (the network can only reach GitHub). They are listed based on knowledge of where the
standard documentation lives — **open and cross-check them yourself** before treating them as an authoritative source, especially
for version-specific facts and the `PRIVILEGED` syntax.

| Source (not verified in this session) | URL |
|---|---|
| SAP Help — RAP Authorization Control | https://help.sap.com/docs/abap-cloud/abap-rap/authorization-control |
| SAP Help — Feature Control | https://help.sap.com/docs/abap-cloud/abap-rap/feature-control |
| SAP Help — BDL authorization | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_authorization.htm |
| SAP Help — RAP BO Precheck | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_precheck.htm |
| SAP Help — IN LOCAL MODE | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapin_local_mode.htm |
| SAP Learning — RAP Authorization | https://learning.sap.com/courses/building-transactional-apps-with-the-abap-restful-application-programming-model |