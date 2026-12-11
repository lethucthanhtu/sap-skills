# RAP — Actions & Feature Control

Complete guide to RAP Actions (all types), Feature Control (instance/global),
Precheck, Determine Actions, and practical patterns.

> **Read this file when:** the question is about action, `FOR MODIFY FOR ACTION`, static action,
> factory action, copy action, feature control, `get_instance_features`,
> `get_global_features`, `fc-o-disabled`, `fc-f-mandatory`, precheck,
> `FOR PRECHECK`, determine action, `%param`, `result [1] $self`.
>
> *Validations and determinations: see `validation-trigger-guide.md` and `eml-patterns.md`.*

---

## Table of Contents

1. [Action Types — Overview](#1-action-types--overview)
2. [BDEF Syntax — All variants](#2-bdef-syntax--all-variants)
3. [Instance Non-Factory Action — Standard pattern](#3-instance-non-factory-action--standard-pattern)
4. [Static Non-Factory Action — Bulk operations](#4-static-non-factory-action--bulk-operations)
5. [Instance Factory Action — Copy pattern](#5-instance-factory-action--copy-pattern)
6. [Static Factory Action — Create with defaults](#6-static-factory-action--create-with-defaults)
7. [Action with Parameter (Abstract Entity)](#7-action-with-parameter-abstract-entity)
8. [Internal Action — Only usable inside the behavior pool](#8-internal-action--only-usable-inside-the-behavior-pool)
9. [Repeatable Action](#9-repeatable-action)
10. [Instance Feature Control — get_instance_features](#10-instance-feature-control--get_instance_features)
11. [Global Feature Control — get_global_features](#11-global-feature-control--get_global_features)
12. [Field Feature Control — %field in instance FC](#12-field-feature-control--field-in-instance-fc)
13. [Precheck — Gatekeeper before the buffer](#13-precheck--gatekeeper-before-the-buffer)
14. [Determine Action — On-demand trigger](#14-determine-action--on-demand-trigger)
15. [Projection BDEF — Expose actions](#15-projection-bdef--expose-actions)
16. [Action Result — $self vs deep result vs abstract entity](#16-action-result--self-vs-deep-result-vs-abstract-entity)
17. [Anti-Patterns](#17-anti-patterns)
18. [Checklist](#18-checklist)
19. [Sources](#19-sources)

---

## 1. Action Types — Overview

```
NON-FACTORY ACTIONS — change the state of an existing instance
│
├── Instance action (default)
│   → Operates on the selected instance
│   → `action acceptTravel result [1] $self`
│   → Button on the Object Page or List Report (when rows are selected)
│
├── Static action
│   → Operates on the entire entity (not bound to a specific instance)
│   → `static action clearAllDrafts`
│   → Button on the List Report (no row selection needed)
│
└── Internal action
    → Can only be called from inside the behavior pool
    → `internal action recalculate`

FACTORY ACTIONS — create a new instance
│
├── Instance factory action (copy action)
│   → Copies values from an existing instance and creates a new instance
│   → `factory action copyTravel [1]`
│   → "Copy" button on Object Page/List Report
│
└── Static factory action
    → Creates a new instance with default values (no base instance needed)
    → `static factory action createFromTemplate [1]`
    → Can be set as the `default factory action` for OData CREATE
```

---

## 2. BDEF Syntax — All variants

```abap
" Interface BDEF — all action syntax variants

define behavior for Z_I_Travel alias Travel ... {

  " ── Non-factory instance actions ──────────────────────────
  " Basic instance action
  action acceptTravel result [1] $self;

  " Instance action with feature control
  action ( features : instance ) rejectTravel result [1] $self;

  " Instance action with global feature control
  action ( features : global ) bulkApprove result [1] $self;

  " Instance action with parameter input
  action rejectWithReason
    parameter Z_A_RejectParam
    result [1] $self;

  " Instance action with deep result (S/4HANA 2022+)
  action deepAction deep result selective [1] Z_A_DeepResult;

  " Instance action with precheck
  action ( precheck ) deleteWithCheck;

  " Repeatable action (can be called multiple times on same instance)
  repeatable action recalculate result [1] $self;

  " Internal action (only callable from within behavior pool)
  internal action syncStatus;

  " ── Factory actions ──────────────────────────────────────
  " Instance factory action (copy)
  factory action copyTravel [1];

  " Static default factory action (create with defaults; used by OData as default CREATE)
  static default factory action createFromTemplate [1];

  " ── Static non-factory actions ───────────────────────────
  " Static action (no instance binding)
  static action clearExpiredDrafts;

  " Static action with parameter
  static action massUpdate parameter Z_A_MassUpdateParam;

  " ── Determine actions ────────────────────────────────────
  determine action triggerRecalc {
    determination ( always ) calculateTotal;
  }
}
```

---

## 3. Instance Non-Factory Action — Standard pattern

```abap
" BDEF:
action ( features : instance ) acceptTravel result [1] $self;

" Method signature — generated by Quick Fix (Ctrl+1)
METHODS acceptTravel FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~acceptTravel
  RESULT result.

" Implementation — standard 4 steps
METHOD acceptTravel.
  " Step 1: READ current state from buffer
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel
    FIELDS ( TravelId AgencyId OverallStatus )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels)
    FAILED DATA(read_failed).

  " Step 2: Filter + validate
  DATA lt_update TYPE TABLE FOR UPDATE z_i_travel\\Travel.
  LOOP AT lt_travels INTO DATA(ls_travel).
    " Skip already accepted
    IF ls_travel-OverallStatus = 'A'.
      APPEND VALUE #(
        %tky = ls_travel-%tky
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-warning
          text     = 'Travel already accepted' )
      ) TO reported-travel.
      CONTINUE.
    ENDIF.

    APPEND VALUE #(
      %tky          = ls_travel-%tky
      OverallStatus = 'A'
    ) TO lt_update.
  ENDLOOP.

  " Step 3: MODIFY buffer
  IF lt_update IS NOT INITIAL.
    MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel
      UPDATE FIELDS ( OverallStatus )
      WITH lt_update
      REPORTED DATA(update_reported).
    reported = CORRESPONDING #( DEEP update_reported ).
  ENDIF.

  " Step 4: Build result — READ updated state
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result
                    ( %tky   = r-%tky
                      %param = r ) ).
ENDMETHOD.
```

---

## 4. Static Non-Factory Action — Bulk operations

A static action is not bound to a specific instance — it receives a list of keys or nothing at all.

```abap
" BDEF:
static action clearExpiredTravels;
static action massReject parameter Z_A_MassRejectParam;

" Method signature — static: no keys parameter in the usual way
METHODS clearExpiredTravels FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~clearExpiredTravels.

METHODS massReject FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~massReject.

" Implementation
METHOD clearExpiredTravels.
  " Static action: keys may be empty (not bound to an instance)
  " Logic applies to the whole entity

  " Find all expired travels directly from the buffer or DB
  SELECT FROM ztravel
    FIELDS travel_id
    WHERE overall_status = 'O'
      AND end_date < @sy-datum
    INTO TABLE @DATA(lt_expired).

  " Modify all expired via EML
  IF lt_expired IS NOT INITIAL.
    MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel
      UPDATE FIELDS ( OverallStatus )
      WITH VALUE #( FOR lt IN lt_expired
                    ( %key-TravelId = lt-travel_id
                      OverallStatus  = 'X' ) )   " X = Expired
      REPORTED DATA(reported_inner).
    reported = CORRESPONDING #( DEEP reported_inner ).
  ENDIF.
ENDMETHOD.

METHOD massReject.
  " Parameter from user input (e.g. rejection reason text)
  " keys[1]-%param contains the parameter (static action: use the first entry)
  DATA(lv_reason) = keys[ 1 ]-%param-RejectionReason.

  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId OverallStatus )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR lt IN lt_travels
                  ( %tky = lt-%tky OverallStatus = 'R' ) )
    REPORTED DATA(rep).
  reported = CORRESPONDING #( DEEP rep ).
ENDMETHOD.
```

---

## 5. Instance Factory Action — Copy pattern

An instance factory action creates a NEW instance based on the values of the selected instance.

```abap
" BDEF:
factory action copyTravel [1];   " [1] = cardinality: creates 1 new instance

" Method signature — factory action has NO RESULT parameter
" (the result is returned via MAPPED, not RESULT)
METHODS copyTravel FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~copyTravel
  MAPPED mapped.

" Implementation
METHOD copyTravel.
  " Step 1: READ source instance
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_source).

  " Step 2: BUILD new instances — copy fields, assign new key/CID
  DATA lt_creates TYPE TABLE FOR CREATE z_i_travel\\Travel.
  LOOP AT lt_source INTO DATA(ls_source).
    " Generate new key
    DATA(lv_new_id) = cl_system_uuid=>create_uuid_x16_static( ).

    APPEND VALUE #(
      %cid          = |COPY_{ ls_source-TravelId }|   " unique CID per copy
      TravelId      = lv_new_id
      AgencyId      = ls_source-AgencyId
      CustomerId    = ls_source-CustomerId
      BeginDate     = ls_source-BeginDate
      EndDate       = ls_source-EndDate
      BookingFee    = ls_source-BookingFee
      CurrencyCode  = ls_source-CurrencyCode
      OverallStatus = 'O'    " reset status to Open for new copy
      %control = VALUE #(
        TravelId      = if_abap_behv=>mk-on
        AgencyId      = if_abap_behv=>mk-on
        CustomerId    = if_abap_behv=>mk-on
        BeginDate     = if_abap_behv=>mk-on
        EndDate       = if_abap_behv=>mk-on
        BookingFee    = if_abap_behv=>mk-on
        CurrencyCode  = if_abap_behv=>mk-on
        OverallStatus = if_abap_behv=>mk-on )
    ) TO lt_creates.
  ENDLOOP.

  " Step 3: CREATE new instances
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel CREATE FROM lt_creates
    MAPPED   DATA(mapped_inner)
    FAILED   DATA(failed_inner)
    REPORTED DATA(reported_inner).

  " Step 4: Propagate — mapped is critical for factory action result
  mapped    = CORRESPONDING #( DEEP mapped_inner ).
  failed    = CORRESPONDING #( DEEP failed_inner ).
  reported  = CORRESPONDING #( DEEP reported_inner ).
ENDMETHOD.
```

> ⚠️ **Factory action result**: you must populate `mapped` (not `result`).
> `mapped-travel[ %cid = 'COPY_...' ]-TravelId` = key of the new instance.
> The consumer (Fiori) uses mapped to navigate to the newly created record.
> Source: https://developers.sap.com/tutorials/abap-environment-rap100-factory-action.html

---

## 6. Static Factory Action — Create with defaults

```abap
" BDEF:
static default factory action createFromTemplate [1];   " ← OData uses this as the default CREATE

" Method signature
METHODS createFromTemplate FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~createFromTemplate
  MAPPED mapped.

" Implementation
METHOD createFromTemplate.
  " Static factory: keys are usually empty or have 1 entry with %param
  DATA lv_cid TYPE abp_behv_cid.

  DATA lt_creates TYPE TABLE FOR CREATE z_i_travel\\Travel.

  " There can be multiple creates in 1 call (batch)
  IF keys IS INITIAL.
    " Create 1 new instance with hardcoded defaults
    APPEND VALUE #(
      %cid         = cl_system_uuid=>create_uuid_c22_static( )
      OverallStatus = 'O'
      BeginDate     = sy-datum
      EndDate       = sy-datum + 30
      %control = VALUE #(
        OverallStatus = if_abap_behv=>mk-on
        BeginDate     = if_abap_behv=>mk-on
        EndDate       = if_abap_behv=>mk-on )
    ) TO lt_creates.
  ELSE.
    " Parameter-driven create
    LOOP AT keys INTO DATA(ls_key).
      APPEND VALUE #(
        %cid          = cl_system_uuid=>create_uuid_c22_static( )
        AgencyId      = ls_key-%param-AgencyId   " from parameter
        OverallStatus = 'O'
        %control = VALUE #(
          AgencyId      = if_abap_behv=>mk-on
          OverallStatus = if_abap_behv=>mk-on )
      ) TO lt_creates.
    ENDLOOP.
  ENDIF.

  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel CREATE FROM lt_creates
    MAPPED   DATA(mapped_inner)
    FAILED   DATA(failed_inner)
    REPORTED DATA(reported_inner).

  mapped   = CORRESPONDING #( DEEP mapped_inner ).
  failed   = CORRESPONDING #( DEEP failed_inner ).
  reported = CORRESPONDING #( DEEP reported_inner ).
ENDMETHOD.
```

---

## 7. Action with Parameter (Abstract Entity)

```abap
" Step 1: Define parameter entity (abstract — no DB table)
@EndUserText.label: 'Reject Parameter'
define abstract entity Z_A_RejectParam {
  RejectionReason  : abap.char(256);
  NotifyCustomer   : abap_boolean;
}

" Step 2: BDEF
action rejectWithReason
  parameter Z_A_RejectParam   " ← input parameter
  result [1] $self;            " ← output: updated instance

" Step 3: Implementation
METHODS rejectWithReason FOR MODIFY
  IMPORTING keys FOR ACTION Z_I_Travel~rejectWithReason
  RESULT result.

METHOD rejectWithReason.
  LOOP AT keys INTO DATA(ls_key).
    " Access parameter via %param
    DATA(lv_reason)   = ls_key-%param-RejectionReason.
    DATA(lv_notify)   = ls_key-%param-NotifyCustomer.

    " Validate parameter
    IF lv_reason IS INITIAL.
      APPEND VALUE #( %tky = ls_key-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky = ls_key-%tky
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'Rejection reason is required' )
      ) TO reported-travel.
      CONTINUE.
    ENDIF.

    " Update status + reason
    MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel UPDATE FIELDS ( OverallStatus RejectionReason )
      WITH VALUE #(
        ( %tky            = ls_key-%tky
          OverallStatus   = 'R'
          RejectionReason = lv_reason ) )
      REPORTED DATA(rep).
    reported = CORRESPONDING #( DEEP rep ).

    " Trigger email if requested (via flag, actual sending in additional save)
    IF lv_notify = abap_true.
      MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
        ENTITY Travel UPDATE FIELDS ( NotifyFlag )
        WITH VALUE #( ( %tky = ls_key-%tky NotifyFlag = abap_true ) )
        REPORTED DATA(rep2).
    ENDIF.
  ENDLOOP.

  " Build result
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result
                    ( %tky = r-%tky %param = r ) ).
ENDMETHOD.
```

---

## 8. Internal Action — Only usable inside the behavior pool

```abap
" BDEF:
internal action syncExternalStatus;   " ← can only be called from the behavior pool

" Used in another handler (e.g. a determination calling the action)
METHOD setStatusOnActivate.
  " Call the internal action to sync the external system
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel
    EXECUTE syncExternalStatus
    FROM VALUE #( FOR key IN keys ( %tky = key-%tky ) )
    FAILED   DATA(failed_inner)
    REPORTED DATA(reported_inner).
  reported = CORRESPONDING #( DEEP reported_inner ).
ENDMETHOD.

METHOD syncExternalStatus.
  " Implementation of the internal action
  LOOP AT keys INTO DATA(ls_key).
    " Custom sync logic — only accessible from the behavior pool
    zcl_external_sync=>sync( lv_id = ls_key-%key-TravelId ).
  ENDLOOP.
ENDMETHOD.
```

> ℹ️ An `internal action` can only be called from within the BO's own behavior pool (not externally, so not exposed to OData).
> Precheck can NOT be used with `internal` actions.

---

## 9. Repeatable Action

By default, an action can only be called **once** on the same instance within 1 request (non-repeatable).
`repeatable` allows multiple calls — used for recalculation and refresh actions.

```abap
" BDEF:
repeatable action recalculateTotals result [1] $self;
" ← can be called multiple times on the same TravelId within 1 request

" Non-repeatable (default):
action acceptTravel result [1] $self;
" ← can be called only once on TravelId = '001' within the same request
```

---

## 10. Instance Feature Control — get_instance_features

Dynamic feature control based on the **data of each instance** — each instance can differ.

```abap
" BDEF: declare the actions/fields that need instance-level feature control
define behavior for Z_I_Travel alias Travel ... {
  " Operations with instance feature control
  action ( features : instance ) acceptTravel result [1] $self;
  action ( features : instance ) rejectTravel result [1] $self;
  delete ( features : instance );
  update ( features : instance );

  " Fields with instance feature control
  field ( features : instance ) OverallStatus;

  " get_instance_features is enabled by ( features : instance ) above; authorization master is for authorization
  authorization master ( global, instance )
}

" Method signature — generated by Quick Fix
METHODS get_instance_features FOR INSTANCE FEATURES
  IMPORTING keys REQUEST requested_features FOR Travel
  RESULT result.

" Implementation
METHOD get_instance_features.
  " READ current state from buffer
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel
    FIELDS ( TravelId OverallStatus )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels)
    FAILED DATA(failed_inner).

  " Build result: set feature per instance
  result = VALUE #(
    FOR ls_travel IN lt_travels
    LET
      " acceptTravel: disabled if already Accepted
      lv_accept  = COND #(
        WHEN ls_travel-OverallStatus = 'A'
        THEN if_abap_behv=>fc-o-disabled
        ELSE if_abap_behv=>fc-o-enabled )

      " rejectTravel: disabled if already Rejected or Accepted
      lv_reject  = COND #(
        WHEN ls_travel-OverallStatus = 'R' OR ls_travel-OverallStatus = 'A'
        THEN if_abap_behv=>fc-o-disabled
        ELSE if_abap_behv=>fc-o-enabled )

      " delete: only allow if status is Open
      lv_delete  = COND #(
        WHEN ls_travel-OverallStatus = 'O'
        THEN if_abap_behv=>fc-o-enabled
        ELSE if_abap_behv=>fc-o-disabled )

      " update: disabled if Accepted
      lv_update  = COND #(
        WHEN ls_travel-OverallStatus = 'A'
        THEN if_abap_behv=>fc-o-disabled
        ELSE if_abap_behv=>fc-o-enabled )
    IN
    ( %tky                    = ls_travel-%tky
      %features-%delete       = lv_delete
      %features-%update       = lv_update
      %action-acceptTravel    = lv_accept
      %action-rejectTravel    = lv_reject ) ).
ENDMETHOD.
```

### fc-o-* constants (operations)

| Constant | Value | Meaning |
|---|---|---|
| `if_abap_behv=>fc-o-enabled` | initial (verify) | ✅ Enabled (default — no need to set explicitly) |
| `if_abap_behv=>fc-o-disabled` | `'1'` (verify) | ❌ Disabled (button hidden/greyed out in the UI) |

> Source: Note: `if_abap_behv=>fc-o-enabled` is used for operations (actions), not fields. For fields use `if_abap_behv=>fc-f-mandatory` (or read_only, unrestricted).

---

## 11. Global Feature Control — get_global_features

Feature control based on **system-wide conditions** — applies identically to all instances.
Does not read instance data — based only on config, user role, and system state.

```abap
" BDEF: declare actions with global feature control
define behavior for Z_I_Travel alias Travel ... {
  action ( features : global ) bulkApprove result [1] $self;
  delete ( features : global );
}

" Method signature
METHODS get_global_features FOR GLOBAL FEATURES
  REQUESTING requested_features
  RESULT result.

" Implementation — does not read instance data
METHOD get_global_features.
  " Check: delete enabled only for the admin role
  IF requested_features-%delete = if_abap_behv=>mk-on.
    result-%delete = COND #(
      WHEN cl_abap_context_info=>get_user_alias( ) = 'ADMIN'
      THEN if_abap_behv=>fc-o-enabled
      ELSE if_abap_behv=>fc-o-disabled ).
  ENDIF.

  " Check: bulkApprove enabled according to system config
  IF requested_features-%action-bulkApprove = if_abap_behv=>mk-on.
    SELECT SINGLE enabled FROM zsystem_config
      WHERE feature = 'BULK_APPROVE'
      INTO @DATA(lv_enabled).
    result-%action-bulkApprove = COND #(
      WHEN lv_enabled = abap_true
      THEN if_abap_behv=>fc-o-enabled
      ELSE if_abap_behv=>fc-o-disabled ).
  ENDIF.
ENDMETHOD.
```

### Global vs Instance Feature Control — when to use which

| Scenario | Global FC | Instance FC |
|---|---|---|
| Disable action by user role | ✅ | ❌ |
| Disable action by system config/customizing | ✅ | ❌ |
| Disable action by the status of this record | ❌ | ✅ |
| Hide "Delete" button for non-owner | ❌ | ✅ (check CreatedBy) |
| Maintenance window — disable all writes | ✅ | ❌ |
| Enable action only when the order has not been confirmed | ❌ | ✅ |

---

## 12. Field Feature Control — %field in instance FC

```abap
" BDEF:
define behavior for Z_I_Travel alias Travel ... {
  field ( features : instance ) AgencyId;    " ← field-level feature control
  field ( features : instance ) CustomerId;
  authorization master ( global, instance )
}

" Implementation in get_instance_features
METHOD get_instance_features.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( OverallStatus )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  result = VALUE #(
    FOR ls_travel IN lt_travels
    LET
      " AgencyId: readonly after the travel has been confirmed
      lv_agency = COND #(
        WHEN ls_travel-OverallStatus = 'A' OR ls_travel-OverallStatus = 'R'
        THEN if_abap_behv=>fc-f-read_only
        ELSE if_abap_behv=>fc-f-unrestricted )

      " CustomerId: mandatory if BeginDate is in the future
      lv_cust = COND #(
        WHEN ls_travel-OverallStatus = 'O'
        THEN if_abap_behv=>fc-f-mandatory
        ELSE if_abap_behv=>fc-f-unrestricted )
    IN
    ( %tky              = ls_travel-%tky
      %field-AgencyId   = lv_agency
      %field-CustomerId = lv_cust ) ).
ENDMETHOD.
```

### fc-f-* constants (fields)

| Constant | Meaning |
|---|---|
| `if_abap_behv=>fc-f-unrestricted` | ✅ Editable (default) |
| `if_abap_behv=>fc-f-read_only` | 🔒 Read-only for this instance |
| `if_abap_behv=>fc-f-mandatory` | ⚠️ Mandatory (must be filled in) |

---

## 13. Precheck — Gatekeeper before the buffer

**Precheck** runs **before** the operation reaches the transactional buffer.
Faster than validation (no buffer read needed), but has limitations.

```
Precheck vs Validation:
  Precheck  = runs BEFORE entering the buffer → lightweight, early check
              READ ENTITIES IN LOCAL MODE is allowed, but returns the state before the incoming change (use the entities input for new values)
              Can use: SELECT from DB
              ℹ️ Supported with draft-enabled BO (create/update precheck). Draft action Resume needs "with additional implementation" to re-trigger it; update prechecks only see the changed fields (%control) (verify in RAP dev guide: Operation Precheck)

  Validation = runs AFTER entering the buffer (on save) → full access to the buffer
               Can use: READ ENTITIES IN LOCAL MODE
               Works with draft
```

```abap
" BDEF:
create ( precheck );        " ← precheck for create
action ( precheck ) deleteWithCheck;

" Method signature — FOR PRECHECK
METHODS precheck_create FOR PRECHECK
  IMPORTING entities FOR CREATE Z_I_Travel.

METHODS precheck_deleteWithCheck FOR PRECHECK
  IMPORTING keys FOR ACTION Z_I_Travel~deleteWithCheck.

" Implementation — precheck create: check customer exists
METHOD precheck_create.
  " Precheck: SELECT is allowed; READ ENTITIES IN LOCAL MODE is also allowed but returns the state before the incoming change
  DATA lt_custs TYPE SORTED TABLE OF zdmocustomer WITH UNIQUE KEY customer_id.

  " Collect all customer IDs
  lt_custs = CORRESPONDING #(
    entities
    DISCARDING DUPLICATES
    MAPPING customer_id = CustomerId EXCEPT * ).
  DELETE lt_custs WHERE customer_id IS INITIAL.

  " FAE check: all customers exist?
  DATA lt_valid TYPE SORTED TABLE OF zdmocustomer WITH UNIQUE KEY customer_id.
  IF lt_custs IS NOT INITIAL.
    SELECT FROM zdmocustomer FIELDS customer_id
      FOR ALL ENTRIES IN @lt_custs
      WHERE customer_id = @lt_custs-customer_id
      INTO TABLE @lt_valid.
  ENDIF.

  " Mark invalid as failed
  LOOP AT entities INTO DATA(ls_entity).
    APPEND VALUE #( %tky = ls_entity-%tky %state_area = 'PRECHECK_CUSTOMER' )
      TO reported-travel.

    IF NOT line_exists( lt_valid[ customer_id = ls_entity-CustomerId ] ).
      APPEND VALUE #( %tky = ls_entity-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky               = ls_entity-%tky
        %state_area        = 'PRECHECK_CUSTOMER'
        %element-CustomerId = if_abap_behv=>mk-on
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'Customer does not exist' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

> ℹ️ **Draft**: Precheck is supported with draft-enabled BO (SAP's own `/DMO/R_Travel_D` uses `create ( precheck ); update ( precheck );`). An edit-draft scenario is treated as an update for the precheck, and `draft action Resume with additional implementation` is needed to re-trigger it. (verify in RAP dev guide: Operation Precheck)
> ⚠️ **Not called for `IN LOCAL MODE`**: when an operation is accessed with EML `IN LOCAL MODE`, the precheck method is **not** called (ABAP docs ABENBDL_PRECHECK). Prechecks only guard consumer/external requests; never rely on them for calls from your own behavior pool. Precheck also cannot be used for `internal` operations.
> → To check the full instance state (not only the changed fields), additionally use a validation on save (in Prepare).

---

## 14. Determine Action — On-demand trigger

**Determine action** = trigger determinations/validations on-demand (not automatic like on modify/on save).
Used to recalculate when the user explicitly requests it.

```abap
" BDEF:
determine action triggerRecalc {
  determination ( always ) calculateTotal;
  determination ( always ) setAdminFields;
}

determine action triggerValidation {
  validation ( always ) validateDates;
  validation ( always ) validateMandatory;
}

" Projection BDEF:
use action triggerRecalc;

" Call from EML (external consumer):
MODIFY ENTITIES OF z_i_travel
  ENTITY Travel
  EXECUTE triggerRecalc
  FROM VALUE #( FOR key IN keys ( %tky = key-%tky ) )
  FAILED   DATA(failed)
  REPORTED DATA(reported).
```

---

## 15. Projection BDEF — Expose actions

```abap
projection;
strict ( 2 );
use draft;

define behavior for Z_C_Travel alias Travel {
  use create;
  use update;
  use delete;

  " Expose instance actions from the interface
  use action acceptTravel;
  use action rejectTravel;
  use action rejectWithReason;

  " Expose factory actions
  use action copyTravel;
  use action createFromTemplate;

  " Expose determine actions
  use action triggerRecalc;

  " Projection-layer precheck (in addition to the base precheck)
  " create ( precheck );   ← uncomment if an additional projection precheck is needed

  " Expose feature control (no need to declare — automatic from the interface)
}
```

> ✅ Feature control (`get_instance_features`, `get_global_features`) is automatically inherited from the interface BDEF — no need to declare it again in the projection.

---

## 16. Action Result — $self vs deep result vs abstract entity

```abap
" Option 1: $self — returns the instance after modification (most common)
action acceptTravel result [1] $self;
" → Fiori automatically reloads the object page with updated data

" Option 2: Abstract entity — returns a custom structure
action calculateSummary result [1] Z_A_TravelSummary;
" → Use when you want to return data different from the entity structure

" Option 3: deep result selective — returns entity + children (S/4HANA 2022+)
action deepProcess deep result selective [1] Z_I_Travel;
" → Returns Travel + Bookings in 1 response

" Option 4: No result — the action only modifies, no return needed
action discardExpired;
" → Do not populate result

" Cardinality variants:
result [1] $self      " ← always 1 instance
result [0..1] $self   " ← 0 or 1 instance (nullable)
result [0..*] $self   " ← multiple instances (batch result)
```

### Result must be populated when declared

```abap
" ❌ WRONG — result declared but not populated
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE ...
  " result is not filled → Fiori shows blank / does not reload
ENDMETHOD.

" ✅ CORRECT — always populate result if it is declared
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE ...

  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result
                    ( %tky = r-%tky %param = r ) ).   " ← required
ENDMETHOD.
```

---

## 17. Anti-Patterns

### ❌ AP-ACT-01: COMMIT WORK in an action handler

```abap
" ❌ WRONG — COMMIT WORK is not allowed in RAP handler methods (syntax error, or runtime error BEHAVIOR_ILLEGAL_STATEMENT when reached via called code)
METHOD acceptTravel.
  ...
  CALL FUNCTION 'BAPI_TRANSACTION_COMMIT'.   " ← DUMP!
ENDMETHOD.

" ✅ CORRECT — the action only modifies the buffer; the save sequence handles commit
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus ) ...
  " No commit here
ENDMETHOD.
```

---

### ❌ AP-ACT-02: Forgetting to populate result when declared

```abap
" ❌ WRONG — result declared but not filled
" BDEF: action acceptTravel result [1] $self;
METHOD acceptTravel.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE ...
  " result = ? ← not filled → Fiori blank after the action
ENDMETHOD.

" ✅ CORRECT
METHOD acceptTravel.
  MODIFY ENTITIES ...
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).
  result = VALUE #( FOR r IN lt_result ( %tky = r-%tky %param = r ) ).
ENDMETHOD.
```

---

### ❌ AP-ACT-03: Factory action uses RESULT instead of MAPPED

```abap
" ❌ WRONG — factory action has no RESULT parameter
METHOD copyTravel.
  ...
  result = VALUE #( ... ).   " ← compile error! factory has no result
ENDMETHOD.

" ✅ CORRECT — factory action uses MAPPED
METHOD copyTravel.
  ...
  MODIFY ENTITIES ... MAPPED DATA(mapped_inner) ...
  mapped = CORRESPONDING #( DEEP mapped_inner ).   " ← correct
ENDMETHOD.
```

---

### ⚠️ AP-ACT-04: Relying on precheck alone to validate draft-enabled BO

```abap
" ❌ WRONG — precheck alone is not enough: it only sees changed fields, not the full draft instance (verify in RAP dev guide: Operation Precheck)
" BDEF: create ( precheck );   with draft-enabled BO
METHOD precheck_create.
  " Check customer in the DB — but draft data is in the draft table
  " → incomplete checks for draft (unchanged fields, Resume not re-triggering)
ENDMETHOD.

" ✅ CORRECT — use validation on save with (always) in Prepare
validation validateCustomer on save { create; field CustomerId; }
draft determine action Prepare {
  validation ( always ) validateCustomer;
}
```

---

### ❌ AP-ACT-05: fc-o-disabled for all instances (should use global FC)

```abap
" ❌ WRONG — instance FC but the logic does not depend on instance data
METHOD get_instance_features.
  READ ENTITIES OF z_i_travel IN LOCAL MODE ...
  RESULT DATA(lt_travels).

  " Condition only checks the user, does not depend on instance data
  result = VALUE #(
    FOR ls IN lt_travels
    ( %tky = ls-%tky
      %action-bulkApprove = COND #(
        WHEN cl_abap_context_info=>get_user_alias( ) <> 'ADMIN'
        THEN if_abap_behv=>fc-o-disabled ) ) ).
  " ← reads N instances just to check the user → waste

" ✅ CORRECT — use global FC if the condition does not depend on the instance
" BDEF: action ( features : global ) bulkApprove result [1] $self;
METHOD get_global_features.
  IF requested_features-%action-bulkApprove = if_abap_behv=>mk-on.
    result-%action-bulkApprove = COND #(
      WHEN cl_abap_context_info=>get_user_alias( ) = 'ADMIN'
      THEN if_abap_behv=>fc-o-enabled
      ELSE if_abap_behv=>fc-o-disabled ).
  ENDIF.
ENDMETHOD.
```

---

### ❌ AP-ACT-06: Using READ ENTITIES in precheck to get the incoming values

```abap
" ❌ WRONG — precheck runs BEFORE the change is applied, so READ ENTITIES returns the state before the incoming change
METHOD precheck_create.
  READ ENTITIES OF z_i_travel IN LOCAL MODE   " ← old state, not the new values from the request
    ENTITY Travel FIELDS ( CustomerId )
    WITH CORRESPONDING #( entities )
    RESULT DATA(lt_travels).
ENDMETHOD.

" ✅ CORRECT — precheck uses the entities input for new values and SELECT from the DB for reference data
METHOD precheck_create.
  LOOP AT entities INTO DATA(ls_entity).
    " entities = incoming data from the request (new values, not the buffer state)
    DATA(lv_customer) = ls_entity-CustomerId.
    SELECT SINGLE customer_id FROM zdmocustomer
      WHERE customer_id = @lv_customer
      INTO @DATA(lv_found).
    IF sy-subrc <> 0.
      APPEND VALUE #( %tky = ls_entity-%tky ) TO failed-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-ACT-07: Using fc-f-* for operations or fc-o-* for fields

```abap
" ❌ WRONG — mix up constants
result = VALUE #(
  FOR ls IN lt_travels
  ( %tky = ls-%tky
    %action-acceptTravel = if_abap_behv=>fc-f-read_only    " ← fc-f is for fields!
    %field-AgencyId      = if_abap_behv=>fc-o-disabled ) " ← fc-o is for operations!
).

" ✅ CORRECT
result = VALUE #(
  FOR ls IN lt_travels
  ( %tky = ls-%tky
    %action-acceptTravel = if_abap_behv=>fc-o-disabled    " ← fc-o for action
    %field-AgencyId      = if_abap_behv=>fc-f-read_only )  " ← fc-f for field
).
```

---

## 18. Checklist

```
BDEF:
[ ] Action type identified correctly: instance/static/factory/internal/repeatable
[ ] Factory action has no "result" — only a cardinality [1] or [0..*]
[ ] Non-factory action has "result [1] $self" if Fiori needs to reload
[ ] Correct feature control type: (features: instance) vs (features: global)
[ ] "authorization master ( global, instance )" if using instance feature control
[ ] Draft-enabled BO: precheck is supported, but also add a validation on save (Prepare) for full-instance checks
[ ] Internal action is not exposed in the projection

IMPLEMENTATION:
[ ] result is always populated if declared
[ ] Factory action uses mapped (not result)
[ ] get_instance_features: check requested_features before READ (performance)
[ ] get_global_features: does not READ instance data — only a system/config check
[ ] Precheck: use the entities/keys input for new values and SELECT from the DB for reference data (READ ENTITIES only returns the state before the change)
[ ] fc-o-* for operations; fc-f-* for fields — do not mix
[ ] No COMMIT WORK in the action handler

PROJECTION:
[ ] All actions that need to be exposed have "use action <name>"
[ ] Factory actions also need to be exposed: "use action copyTravel"
[ ] Feature control is inherited automatically — no need to declare it again

TESTING:
[ ] Test feature control: select instance with different statuses → verify button states
[ ] Test factory action: verify the new instance is created and navigated to
[ ] Test action with parameter: verify %param values are received correctly
[ ] Test precheck (also with draft): verify invalid instances are blocked before the buffer
```

---

## 19. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — action BDEF syntax | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/abenbdl_action.htm | Full syntax: non-factory, factory, static, internal, repeatable |
| SAP Help — factory action | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/abenbdl_action_factory.htm | Factory action variants, AUTO FILL CID |
| SAP Help — precheck BDEF | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_precheck.htm | Precheck syntax, limitations |
| SAP Help — FOR PRECHECK handler | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abaphandler_meth_precheck.htm | Method signature, CHANGING failed/reported |
| SAP Help — Instance Feature Control | https://help.sap.com/docs/abap-cloud/abap-rap/instance-feature-control | fc-o-*, fc-f-*, get_instance_features |
| SAP Help — Global Feature Control | https://help.sap.com/docs/abap-cloud/abap-rap/global-feature-control | get_global_features, global vs instance |
| SAP Tutorial — Instance Action | https://developers.sap.com/tutorials/abap-environment-rap100-instance-action.html | Step-by-step instance action guide |
| SAP Tutorial — Factory Action | https://developers.sap.com/tutorials/abap-environment-rap100-factory-action.html | Copy action, static factory action |
| SAP Tutorial — Dynamic Feature Control | https://developers.sap.com/tutorials/abap-environment-rap100-dynamic-feature-control.html | get_instance_features full example |
| SAP Learning — Defining Actions | https://learning.sap.com/courses/building-transactional-apps-with-the-abap-restful-application-programming-model/defining-actions-and-messages | Actions + feature control concepts |
| SAP Learning — Implementing Feature Control | https://learning.sap.com/courses/building-transactional-apps-with-the-abap-restful-application-programming-model/implementing-dynamic-feature-control | fc-o-disabled/enabled, result parameter |
| Sachin Artani — Validation & Precheck | https://sachinartani.com/blog/sap-rap-validation-and-precheck | Precheck vs validation |
| SAP Community — Global Feature Control | https://community.sap.com/t5/application-development-and-automation-blog-posts/global-feature-contron-in-rap-feature-control-in-rap/ba-p/14056926 | get_global_features implementation |
| SAP Community — Dynamic Feature Control | https://community.sap.com/t5/application-development-and-automation-blog-posts/feature-control-in-rap-dynamic-feature-control-part-2/ba-p/13997487 | Instance feature control patterns |
| discoveringabap.com — Actions & Feature Control | https://discoveringabap.com/2023/02/27/abap-restful-application-programming-23-actions-and-feature-control/ | Factory/static/internal actions explained |
| ABAP Cheat Sheets — BDL | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/36_RAP_Behavior_Definition_Language.md | All action syntax variants reference |