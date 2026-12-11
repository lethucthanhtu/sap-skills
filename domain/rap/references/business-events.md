# RAP — Business Events

Complete guide to RAP Business Events: define, raise, consume (local + remote),
event binding, event parameter, and practical patterns.

> **Read this file when:** the question is about RAP business events, `RAISE ENTITY EVENT`,
> the `event` keyword in BDEF, event binding, local event handler,
> event consumption model, event mesh, event-driven architecture in RAP.

---

## Table of Contents

1. [Business Events — Overview](#1-business-events--overview)
2. [Architecture — Provider vs Consumer](#2-architecture--provider-vs-consumer)
3. [Environment Availability](#3-environment-availability)
4. [Step 1: Define Event Parameter (Abstract Entity)](#4-step-1-define-event-parameter-abstract-entity)
5. [Step 2: Define Event in BDEF](#5-step-2-define-event-in-bdef)
6. [Step 3: Enable Additional Save](#6-step-3-enable-additional-save)
7. [Step 4: Raise Event in save_modified](#7-step-4-raise-event-in-save_modified)
8. [Step 5: Create Event Binding (for remote consumption)](#8-step-5-create-event-binding-for-remote-consumption)
9. [Local Event Consumption — Handler Class](#9-local-event-consumption--handler-class)
10. [Remote Event Consumption — Event Consumption Model](#10-remote-event-consumption--event-consumption-model)
11. [Pattern: Raise from an Action (wrapper method)](#11-pattern-raise-from-an-action-wrapper-method)
12. [Pattern: Consume Standard SAP Events + Raise Custom](#12-pattern-consume-standard-sap-events--raise-custom)
13. [Event Payload — Notification vs Data Event](#13-event-payload--notification-vs-data-event)
14. [Monitor and Debug Events](#14-monitor-and-debug-events)
15. [Anti-Patterns](#15-anti-patterns)
16. [Checklist](#16-checklist)
17. [Sources](#17-sources)

---

## 1. Business Events — Overview

**RAP Business Events** = an event-driven, asynchronous, decoupled mechanism.
When a BO changes state → raise an event → consumers process it independently.

```
Key characteristics:
  ✅ Asynchronous — consumer does not block provider
  ✅ Decoupled — provider does not know the consumer
  ✅ Stable API — event definition versioned, upgrade-safe
  ✅ Native RAP — defined in BDEF, raised via EML
  ✅ Dual consumption — local (same system) + remote (Event Mesh, BTP)
  ✅ Available since S/4HANA 2022 On-Prem and BTP ABAP Environment

When to use:
  → Trigger a follow-up process after the BO state changes
    (e.g. Travel accepted → send email, update downstream system)
  → Integration between systems (S/4 → BTP → CAP → third party)
  → Replace RFC/BAPI calls with an event-driven pattern
  → Decouple business logic from the core transaction
```

---

## 2. Architecture — Provider vs Consumer

```
┌─────────────────────────────────────────────────────────────────────┐
│  EVENT PROVIDER (RAP BO)                                             │
│                                                                      │
│  BDEF:  event travel_accepted parameter Z_A_Travel;                 │
│  Code:  RAISE ENTITY EVENT Z_Travel~travel_accepted FROM ...        │
│  When:  In the save sequence (after point of no return)             │
└──────────────────────────┬──────────────────────────────────────────┘
                           │ Event raised
                           ▼
┌─────────────────────────────────────────────────────────────────────┐
│  SAP EVENT INFRASTRUCTURE                                            │
│  (Event stored, routed asynchronously)                               │
└──────────────┬───────────────────────────────┬──────────────────────┘
               │                               │
               ▼                               ▼
┌──────────────────────────┐   ┌───────────────────────────────────┐
│  LOCAL CONSUMER          │   │  REMOTE CONSUMER                  │
│  (same S/4HANA system)   │   │  (BTP, Event Mesh, CAP, etc.)     │
│                          │   │                                   │
│  Event handler class:    │   │  Event Binding → publish topic    │
│  FOR EVENTS OF <bdef>    │   │  Event Consumption Model (ECM)    │
│  FOR ENTITY EVENT        │   │  → Class implementing handler     │
│  Processed async         │   │  Processed async via queue        │
└──────────────────────────┘   └───────────────────────────────────┘
```

---

## 3. Environment Availability

| Feature | ECC | S/4HANA On-Prem < 2022 | S/4HANA On-Prem 2022+ | S/4HANA Cloud Private | S/4HANA Cloud Public / BTP |
|---|---|---|---|---|---|
| Define event in BDEF | ❌ | ❌ | ✅ | ✅ | ✅ |
| Raise entity event | ❌ | ❌ | ✅ | ✅ | ✅ |
| Local consumption | ❌ | ❌ | ✅ | ✅ | ✅ |
| Remote (Event Mesh) | ❌ | ❌ | ✅ (SAP Event Mesh) | ✅ | ✅ |
| Event in child node | ❌ | ❌ | ✅ (ABAP 7.96+; check On-Prem release) | ✅ | ✅ |
| Event in extension | ❌ | ❌ | ✅ | ✅ | ✅ |

> ⚠️ **Pre-2023 On-Prem**: Events can only be declared on the **root node** of the BDEF.
> From ABAP release 7.96 (BTP ABAP Environment 2405; ABAP release news ABENNEWS-796): events can be declared on **any entity** in the composition tree (child entities). The matching S/4HANA On-Prem release is not stated in the ABAP docs; check the release news of your system.
> Source: https://community.sap.com/t5/technology-blog-posts-by-sap/step-by-step-implementation-of-customer-defined-events-in-business-event/ba-p/14056091

---

## 4. Step 1: Define Event Parameter (Abstract Entity)

Event parameter = payload sent along with the event (in addition to the entity key).
Modeled with a **CDS Abstract Entity** — no DB table is created.

```cds
// File: Z_A_TravelAccepted (Data Definition → Abstract Entity)
@EndUserText.label: 'Event Parameter for Travel Accepted'
define abstract entity Z_A_TravelAccepted {
  " The entity key is added to the payload automatically → no need to declare it again
  " Declare only the EXTRA fields you want to send
  AgencyId       : /dmo/agency_id;
  CustomerId     : /dmo/customer_id;
  OverallStatus  : /dmo/overall_status;
  Description    : /dmo/description;
  @Semantics.amount.currencyCode: 'CurrencyCode'
  TotalPrice     : /dmo/total_price;
  CurrencyCode   : /dmo/currency_code;
  BeginDate      : /dmo/begin_date;
  EndDate        : /dmo/end_date;
  EmailAddress   : /dmo/email_address;   " ← extra field not present in the entity
}
```

> ℹ️ **Notification event** = event WITHOUT a parameter → sends only the entity key
> **Data event** = event WITH a parameter → sends key + extra fields
> If the consumer needs data beyond the key → use a data event with an abstract entity

---

## 5. Step 2: Define Event in BDEF

```abap
" Interface BDEF — add the event to the behavior body of the entity
managed with additional save
  implementation in class zbp_i_z_travel unique;
strict ( 2 );
with draft;

define behavior for Z_I_Travel alias Travel
  persistent table ztravel
  draft table ztravel_d
  lock master total etag LastChangedAt
  etag master LocalLastChangedAt
  authorization master ( global )
{
  field ( readonly ) TravelId;
  field ( mandatory ) AgencyId, CustomerId;

  create; update; delete;

  " Actions
  action acceptTravel result [1] $self;
  action rejectTravel result [1] $self;

  " Side effects
  side effects {
    field OverallStatus affects field LocalLastChangedAt;
  }

  " Business Events — declare after side effects
  event travel_accepted parameter Z_A_TravelAccepted;   " ← data event (with parameter)
  event travel_rejected;                                  " ← notification event (no parameter)
  event travel_created parameter Z_A_TravelAccepted;     " ← raised on create

  " Mapping
  mapping for ztravel { ... }
}
```

### Syntax variants

```abap
" Notification event (sends key only)
event OrderCreated;

" Data event (sends key + extra fields from the abstract entity)
event OrderStatusChanged parameter Z_A_OrderStatusParam;

" Event in a child entity (ABAP 7.96+ / BTP 2405; check On-Prem release)
define behavior for Z_I_OrderItem alias OrderItem ... {
  ...
  " Event on a child → raised with the child's key
  event ItemCancelled parameter Z_A_OrderItemParam;
}
```

---

## 6. Step 3: Enable Additional Save

**Business events must be raised in the save sequence** — `with additional save` is required
in a managed BO (because a managed BO has no custom `save_modified` by default).

```abap
" ✅ CORRECT — add "with additional save" to the BDEF header
managed with additional save        " ← required to get a custom save_modified
  implementation in class zbp_i_z_travel unique;
strict ( 2 );

" Or with full data (to access all fields in save_modified):
managed with additional save with full data
  implementation in class zbp_i_z_travel unique;
" or per entity (instead of in the header):
define behavior for Z_I_Travel ... with additional save with full data
{
  ...
}
```

> ℹ️ `with additional save` vs `with unmanaged save`:
> - `with additional save` → the framework still persists; you add logic AFTER persisting
> - `with unmanaged save` → you implement the whole save yourself (used for BAPI wrappers)
>
> For business events in a managed BO → always use `with additional save`

---

## 7. Step 4: Raise Event in save_modified

```abap
" Local saver class — additional save implementation
CLASS lsc_z_i_travel DEFINITION
  INHERITING FROM cl_abap_behavior_saver.    " ← base class (no _failed needed)
  PROTECTED SECTION.
    METHODS save_modified REDEFINITION.
    METHODS cleanup_finalize REDEFINITION.
ENDCLASS.

CLASS lsc_z_i_travel IMPLEMENTATION.

  METHOD save_modified.
    " ✅ Raise event when Travel is accepted
    " Only raise when OverallStatus changes to 'A' (Accepted)

    " Pattern 1: Raise with parameter (data event)
    IF update-travel IS NOT INITIAL.
      DATA lt_accepted TYPE TABLE FOR EVENT Z_I_Travel~travel_accepted.
      DATA lt_rejected TYPE TABLE FOR EVENT Z_I_Travel~travel_rejected.

      LOOP AT update-travel INTO DATA(ls_update).
        " Only raise when OverallStatus has really changed
        CHECK ls_update-%control-OverallStatus = if_abap_behv=>mk-on.

        CASE ls_update-OverallStatus.
          WHEN 'A'.   " Accepted
            " Build event payload — key is included automatically, add extra fields
            APPEND VALUE #(
              %key         = ls_update-%key    " key of the entity
              " Extra parameter fields:
              %param-AgencyId      = ls_update-AgencyId
              %param-CustomerId    = ls_update-CustomerId
              %param-OverallStatus = ls_update-OverallStatus
              %param-TotalPrice    = ls_update-TotalPrice
              %param-CurrencyCode  = ls_update-CurrencyCode
              %param-EmailAddress  = ls_update-EmailAddress
            ) TO lt_accepted.

          WHEN 'R'.   " Rejected
            " Notification event — only the key is needed
            APPEND VALUE #(
              %key = ls_update-%key
            ) TO lt_rejected.
        ENDCASE.
      ENDLOOP.

      " Raise accepted events
      IF lt_accepted IS NOT INITIAL.
        RAISE ENTITY EVENT Z_I_Travel~travel_accepted
          FROM lt_accepted.
      ENDIF.

      " Raise rejected events (notification — no %param)
      IF lt_rejected IS NOT INITIAL.
        RAISE ENTITY EVENT Z_I_Travel~travel_rejected
          FROM lt_rejected.
      ENDIF.
    ENDIF.

    " Pattern 2: Raise when the entity is CREATED
    IF create-travel IS NOT INITIAL.
      DATA lt_created TYPE TABLE FOR EVENT Z_I_Travel~travel_created.
      lt_created = VALUE #(
        FOR ls_create IN create-travel
        ( %key                   = ls_create-%key
          %param-AgencyId        = ls_create-AgencyId
          %param-CustomerId      = ls_create-CustomerId ) ).

      IF lt_created IS NOT INITIAL.
        RAISE ENTITY EVENT Z_I_Travel~travel_created
          FROM lt_created.
      ENDIF.
    ENDIF.
  ENDMETHOD.

  METHOD cleanup_finalize.
    " Cleanup if needed — optional
  ENDMETHOD.

ENDCLASS.
```

### Raise with `with full data` (access all fields without reading)

```abap
" BDEF header:
managed with additional save with full data   " ← full data available in save_modified
  implementation in class zbp_i_z_travel unique;

" Entity:
define behavior for Z_I_Travel ... {
  ...
  event travel_accepted parameter Z_A_TravelAccepted;
}

" save_modified with full data:
METHOD save_modified.
  IF update-travel IS NOT INITIAL.
    DATA lt_accepted TYPE TABLE FOR EVENT Z_I_Travel~travel_accepted.

    LOOP AT update-travel INTO DATA(ls_update).
      " With full data: all fields are available in ls_update
      " No additional READ ENTITIES needed
      CHECK ls_update-%control-OverallStatus = if_abap_behv=>mk-on
        AND ls_update-OverallStatus = 'A'.

      APPEND VALUE #(
        %key              = ls_update-%key
        %param-AgencyId   = ls_update-AgencyId     " ← directly from the update data
        %param-TotalPrice = ls_update-TotalPrice
      ) TO lt_accepted.
    ENDLOOP.

    IF lt_accepted IS NOT INITIAL.
      RAISE ENTITY EVENT Z_I_Travel~travel_accepted FROM lt_accepted.
    ENDIF.
  ENDIF.
ENDMETHOD.
```

> ⚠️ **RAISE ENTITY EVENT can only be used in a behavior pool** (global class or local class).
> It CANNOT be raised from an external class, report, or job.
> If you need to raise from outside → use a wrapper method (Section 11).

---

## 8. Step 5: Create Event Binding (for remote consumption)

Event Binding = mapping of RAP event → SAP Object Type → Event Mesh topic.
**Needed only for remote consumption** (BTP, Event Mesh). Local consumption does not need an Event Binding.

```
ADT: Right-click package → New → Other ABAP Repository Object
     → Business Services → Event Binding

Event Binding fields:
  Name:        ZEVENT_TRAVEL_ACCEPTED
  Description: Event Binding for Travel Accepted

Editor — Add events:
  Entity name:       Z_I_Travel           ← BDEF root entity name (not the alias)
  Entity event name: travel_accepted      ← event name from the BDEF
  Version:           1                   ← semantic versioning

Auto-generated Topic (Type field):
  Format: <namespace>.<SAPObjectType>.<operation>.v<version>
  e.g.:   Z.Travel.Accepted.v1

→ Activate Event Binding
→ SAP Object Type (SOT) must be created/linked if it does not exist yet
```

### SAP Object Type (SOT) Setup

```
ADT: New → SAP Object Node Type (if it does not exist yet)
  Name:        ZTravel
  Description: Travel BO

New → SAP Object Type:
  Name:           ZTravel
  Root Node Type: ZTravel (link to the SOT above)
  → Map to CDS root view: Z_I_Travel

In Event Binding → link SAP Object Type = ZTravel
```

> Source: https://help.sap.com/docs/abap-cloud/abap-rap/event-binding

---

## 9. Local Event Consumption — Handler Class

Local consumption = the event is processed **within the same S/4HANA system**, asynchronously.
No Event Binding needed. Used to trigger local follow-up logic.

```abap
" Event handler class — FOR EVENTS OF <bdef>
CLASS zcl_travel_event_handler DEFINITION
  PUBLIC FINAL
  CREATE PUBLIC
  FOR EVENTS OF Z_I_Travel.    " ← linked to the BDEF

  PUBLIC SECTION.
    " Method signature: FOR ENTITY EVENT ... FOR <entity>~<event>
    METHODS handle_travel_accepted
      FOR ENTITY EVENT
      IMPORTING events FOR Z_I_Travel~travel_accepted.   " ← entity~event

    METHODS handle_travel_rejected
      FOR ENTITY EVENT
      IMPORTING events FOR Z_I_Travel~travel_rejected.

ENDCLASS.

CLASS zcl_travel_event_handler IMPLEMENTATION.

  METHOD handle_travel_accepted.
    " 'events' = TABLE FOR EVENT Z_I_Travel~travel_accepted
    " Contains all instances of this event raised in the transaction

    CHECK events IS NOT INITIAL.

    " Process each event instance
    LOOP AT events INTO DATA(ls_event).
      DATA(lv_travel_id)   = ls_event-%key-TravelId.
      DATA(lv_customer_id) = ls_event-%param-CustomerId.
      DATA(lv_email)       = ls_event-%param-EmailAddress.

      " Trigger follow-up logic — for example: write to a log table
      INSERT INTO zevent_log VALUES @(
        VALUE #(
          event_id   = cl_system_uuid=>create_uuid_c22_static( )
          event_type = 'TRAVEL_ACCEPTED'
          entity_key = lv_travel_id
          event_time = utclong_current( )
          payload    = |Customer: { lv_customer_id }, Email: { lv_email }|
        ) ).

      " Or: trigger bgPF to send email async
      " zcl_bgpf_send_email=>run_via_bgpf( iv_email = lv_email ).

      " no COMMIT WORK: not allowed in local event consumption (RAP is the transaction owner)
    ENDLOOP.
  ENDMETHOD.

  METHOD handle_travel_rejected.
    CHECK events IS NOT INITIAL.

    LOOP AT events INTO DATA(ls_event).
      " Notification event — only the key, no %param
      DATA(lv_travel_id) = ls_event-%key-TravelId.

      " Log rejection
      INSERT INTO zevent_log VALUES @(
        VALUE #(
          event_id   = cl_system_uuid=>create_uuid_c22_static( )
          event_type = 'TRAVEL_REJECTED'
          entity_key = lv_travel_id
          event_time = utclong_current( )
        ) ).
      " no COMMIT WORK: not allowed in local event consumption (RAP is the transaction owner)
    ENDLOOP.
  ENDMETHOD.

ENDCLASS.
```

> ❌ **COMMIT WORK / ROLLBACK WORK** are not allowed in local event consumption (RAP is the transaction owner).
> ✅ You can use `SELECT`, `INSERT`, `UPDATE` directly.
> ✅ You can raise other events from the handler.
> ⚠️ The handler is called **asynchronously** — it does not block the provider transaction.

---

## 10. Remote Event Consumption — Event Consumption Model (verify)

Remote consumption via Event Mesh / BTP — requires an **Event Consumption Model (ECM)**.

```
ADT: New → Event Consumption Model
  Name:        ZCM_TRAVEL_EVENTS
  Description: Consumption model for Travel events

Editor:
  Topic:   Z.Travel.Accepted.v1   ← from the Event Binding (copy the exact topic)
  Handler: ZCL_TRAVEL_REMOTE_HANDLER → method to call when event arrives
```

```abap
" Remote event handler class
CLASS zcl_travel_remote_handler DEFINITION
  PUBLIC FINAL
  CREATE PUBLIC.

  PUBLIC SECTION.
    " Interface from the Event Consumption Model
    INTERFACES if_amdp_marker_hdb.   " ← if AMDP processing is needed

    CLASS-METHODS handle_travel_accepted
      IMPORTING
        !event_data TYPE string   " ← JSON payload from Event Mesh
      RAISING
        cx_static_check.
ENDCLASS.

CLASS zcl_travel_remote_handler IMPLEMENTATION.
  METHOD handle_travel_accepted.
    " Parse JSON payload
    DATA(lo_json) = cl_abap_codepage=>convert_to( event_data ).
    " ... process event ...
  ENDMETHOD.
ENDCLASS.
```

> ℹ️ Remote consumption details depend on the Event Mesh channel setup.
> Refer: https://help.sap.com/docs/abap-cloud/abap-rap/business-event-consumption

---

## 11. Pattern: Raise from an Action (wrapper method)

`RAISE ENTITY EVENT` only works in a behavior pool context.
If you need to raise from an action handler (interaction phase) → **you cannot raise directly**
because events must be raised in the save sequence.

**Correct pattern: the action sets a flag → save_modified raises the event**

```abap
" ❌ WRONG — raise in an action handler (interaction phase)
METHOD acceptTravel.
  ...
  RAISE ENTITY EVENT Z_I_Travel~travel_accepted   " ← ERROR: not in the save sequence
    FROM VALUE #( ... ).
ENDMETHOD.

" ✅ CORRECT — Pattern: the action updates status → save_modified raises the event
METHOD acceptTravel.
  " Only update OverallStatus → save_modified will detect it and raise the event
  MODIFY ENTITIES OF Z_I_Travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR key IN keys
                  ( %tky = key-%tky OverallStatus = 'A' ) )
    REPORTED DATA(update_reported).
  reported = CORRESPONDING #( DEEP update_reported ).

  READ ENTITIES OF Z_I_Travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).
  result = VALUE #( FOR r IN lt_result ( %tky = r-%tky %param = r ) ).
ENDMETHOD.

" save_modified detects OverallStatus = 'A' → raise event
METHOD save_modified.
  LOOP AT update-travel INTO DATA(ls_update).
    CHECK ls_update-%control-OverallStatus = if_abap_behv=>mk-on
      AND ls_update-OverallStatus = 'A'.
    " ... raise event ...
  ENDLOOP.
ENDMETHOD.
```

### Wrapper method pattern (raise from the global class pool)

To raise an event from outside the behavior pool (e.g. from a bgPF worker):

```abap
" Global class ZBP_I_Z_TRAVEL — add a static method
CLASS zbp_i_z_travel DEFINITION
  PUBLIC ABSTRACT FINAL
  FOR BEHAVIOR OF z_i_travel.

  " Static method wrapper — RAISE ENTITY EVENT still only works in the late save (save_modified)
  CLASS-METHODS raise_travel_accepted
    IMPORTING it_events TYPE TABLE FOR EVENT z_i_travel~travel_accepted.
ENDCLASS.

CLASS zbp_i_z_travel IMPLEMENTATION.
  METHOD raise_travel_accepted.
    RAISE ENTITY EVENT z_i_travel~travel_accepted
      FROM it_events.
  ENDMETHOD.
ENDCLASS.

" Caller (from outside the behavior pool):
zbp_i_z_travel=>raise_travel_accepted(
  it_events = VALUE #(
    ( %key-TravelId        = lv_travel_id
      %param-CustomerId    = lv_customer_id
      %param-EmailAddress  = lv_email ) ) ).
```

> ⚠️ **Important**: The wrapper method must still be called within the **save sequence context**
> (it cannot be called from the normal interaction phase).
> If called from bgPF → OK because bgPF has its own LUW.
> Source: https://community.sap.com/t5/technology-blog-posts-by-sap/rap-business-events-with-advanced-event-mesh-2-creating-custom-business/ba-p/13914171

---

## 12. Pattern: Consume Standard SAP Events + Raise Custom

When you need to extend the payload of a standard SAP event (e.g. a Purchase Order event only has the PO number,
and you want to add the PO type to the payload):

```
Approach:
  1. Consume the standard SAP event locally (Event Consumption Model)
  2. In the handler: call a BAPI/FM or EML to get more data
  3. Raise a custom RAP event with the enriched payload

Use case from SAP Community: the r_purchaseordertp event only has the PO number (verify BO and event names)
→ workaround: consume locally → raise a custom event with PO number + PO type
```

```abap
" Local handler for the standard SAP PO event
CLASS zcl_po_event_handler DEFINITION
  PUBLIC FINAL CREATE PUBLIC
  FOR EVENTS OF i_purchaseordertp.   " ← standard BO

  PUBLIC SECTION.
    METHODS handle_po_changed
      FOR ENTITY EVENT
      IMPORTING events FOR i_purchaseordertp~PurchaseOrderChanged.
ENDCLASS.

CLASS zcl_po_event_handler IMPLEMENTATION.
  METHOD handle_po_changed.
    CHECK events IS NOT INITIAL.

    LOOP AT events INTO DATA(ls_event).
      DATA(lv_po) = ls_event-%key-PurchaseOrder.

      " Read additional data not in standard payload
      SELECT SINGLE purchaseordertype
        FROM i_purchaseorder
        WHERE purchaseorder = @lv_po
        INTO @DATA(lv_po_type).

      " Raise custom event with enriched payload
      zbp_i_z_po_enriched=>raise_po_changed(
        it_events = VALUE #(
          ( %key-PoNumber     = lv_po
            %param-PoType     = lv_po_type
            %param-ChangedAt  = utclong_current( ) ) ) ).

      " no COMMIT WORK: not allowed in local event consumption (RAP is the transaction owner)
    ENDLOOP.
  ENDMETHOD.
ENDCLASS.
```

> Source: https://community.sap.com/t5/technology-blog-posts-by-sap/rap-event-consume-sap-standard-event-and-trigger-custom-rap-event/ba-p/14241235

---

## 13. Event Payload — Notification vs Data Event

```
NOTIFICATION EVENT (no parameter):
  → Payload: entity key only
  → Consumer knows WHAT happened (event type) and WHO (key)
  → Consumer must call an API itself to get data if needed
  → Lighter, suitable when the consumer does not need extra data

  BDEF:  event OrderCreated;
  Raise: RAISE ENTITY EVENT Z_I_Order~OrderCreated
           FROM VALUE #( ( %key-OrderId = lv_order_id ) ).

DATA EVENT (with parameter — abstract entity):
  → Payload: entity key + extra fields from the abstract entity
  → Consumer receives full data, no need to call the API again
  → Heavier, suitable when the consumer needs many fields immediately

  BDEF:  event OrderStatusChanged parameter Z_A_OrderPayload;
  Raise: RAISE ENTITY EVENT Z_I_Order~OrderStatusChanged
           FROM VALUE #( ( %key-OrderId      = lv_id
                            %param-Status     = lv_status
                            %param-CustomerEmail = lv_email ) ).
```

**When to choose which:**

| Criteria | Notification | Data |
|---|---|---|
| Consumer needs to call an API to get data | ✅ Suitable | Not needed |
| Many consumers with different data needs | ✅ Flexible | Fixed payload |
| Small payload, bandwidth matters | ✅ | — |
| Consumer needs data as of the time of raise | — | ✅ |
| Data may change after the event is raised | — | ✅ (snapshot) |
| Tracing/audit needs a snapshot | — | ✅ |

---

## 14. Monitor and Debug Events

### On-Premise: `/IWXBE/EVENT_MONITOR`

```
Transaction: /IWXBE/EVENT_MONITOR
  → Shows all events that have been raised
  → Status: Pending / Sent / Error
  → Payload content
  → Timestamp, consumer info

Used to:
  - Verify the event was raised correctly
  - Check payload content
  - Debug delivery failures
```

### BTP ABAP Environment: Event Monitor in ADT

```
ADT → Window → Show View → Others → Event Monitor
  → Filter by: event type, time range, status
  → Click an event to view its payload
```

### Debug with a local event handler

```abap
" Add logging in the event handler for debugging
METHOD handle_travel_accepted.
  CHECK events IS NOT INITIAL.

  " Log to SLG1 (Application Log)
  DATA(lo_log) = cl_bali_log=>create( ).
  lo_log->set_header( header = cl_bali_header_setter=>create(
    object = 'ZEV' subobject = 'TRAVEL' ) ).

  LOOP AT events INTO DATA(ls_event).
    lo_log->add_item( item = cl_bali_free_text_setter=>create(
      severity = if_bali_constants=>c_severity_status
      text     = |Travel { ls_event-%key-TravelId } accepted| ) ).

    " ... process event ...
  ENDLOOP.

  cl_bali_log_db=>get_instance( )->save_log( log = lo_log ).
  " no COMMIT WORK: not allowed in local event consumption (RAP is the transaction owner)
ENDMETHOD.
```

### SLG1 — Application Log

```
Transaction: SLG1
  Object: ZEV (custom log object)
  SubObject: TRAVEL
  → Shows the event processing log
  → Error tracking
```

---

## 15. Anti-Patterns

### ❌ AP-EVT-01: RAISE ENTITY EVENT in the interaction phase

```abap
" ❌ WRONG — the event must be raised in the save sequence
METHOD acceptTravel.
  ...
  RAISE ENTITY EVENT Z_I_Travel~travel_accepted   " ← ERROR or silently ignored
    FROM VALUE #( ... ).
ENDMETHOD.

" ✅ CORRECT — raise in save_modified (additional save)
METHOD save_modified.   " ← save sequence
  IF update-travel IS NOT INITIAL.
    ...
    RAISE ENTITY EVENT Z_I_Travel~travel_accepted FROM lt_events.
  ENDIF.
ENDMETHOD.
```

---

### ❌ AP-EVT-02: RAISE ENTITY EVENT but missing `with additional save`

```abap
" ❌ WRONG — a managed BO has no custom save_modified by default
managed implementation in class zbp_i_z_travel unique;   " ← missing "with additional save"
strict ( 2 );

" There will be no save_modified to raise the event

" ✅ CORRECT
managed with additional save   " ← required
  implementation in class zbp_i_z_travel unique;
strict ( 2 );
```

---

### ❌ AP-EVT-03: Raising an event on every save (no field-change check)

```abap
" ❌ WRONG — raises the event even though OverallStatus did not change
METHOD save_modified.
  LOOP AT update-travel INTO DATA(ls_update).
    " Raises the event regardless of which field changed → event spam
    RAISE ENTITY EVENT Z_I_Travel~travel_accepted
      FROM VALUE #( ( %key = ls_update-%key ) ).
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — only raise when the relevant field changes
METHOD save_modified.
  LOOP AT update-travel INTO DATA(ls_update).
    " Check: did OverallStatus change?
    CHECK ls_update-%control-OverallStatus = if_abap_behv=>mk-on
      AND ls_update-OverallStatus = 'A'.   " and it has the required value
    " ... raise event ...
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-EVT-04: COMMIT WORK in the event provider (save_modified)

```abap
" ❌ WRONG — COMMIT WORK in the provider's save_modified
METHOD save_modified.
  ...
  RAISE ENTITY EVENT Z_I_Travel~travel_accepted FROM lt_events.
  COMMIT WORK.   " ← DUMP in save_modified
ENDMETHOD.

" ✅ CORRECT — the framework commits by itself after the save sequence
" COMMIT WORK is not allowed in the provider nor in a local event consumer (handler)
```

---

### ❌ AP-EVT-05: Declaring an event on a child entity before ABAP 7.96 / BTP 2405

```abap
" ❌ WRONG — before ABAP 7.96 (BTP ABAP Environment 2405) events on a child node are not supported; check your On-Prem release
define behavior for Z_I_BookingItem alias BookingItem ... {
  event ItemCancelled;   " ← does not compile before ABAP 7.96 / BTP 2405
}

" ✅ CORRECT — before ABAP 7.96 / BTP 2405: declare all events on the ROOT node
define behavior for Z_I_Travel alias Travel ... {
  " Events for child entities must be declared on the root before ABAP 7.96 / BTP 2405
  event ItemCancelled parameter Z_A_ItemCancel;   " ← workaround
}
```

---

### ❌ AP-EVT-06: Local handler with side effects in the provider LUW

```abap
" ❌ WRONG — wrongly assuming the local handler runs synchronously in the provider transaction
" The local handler does NOT run in the provider LUW — it runs asynchronously afterwards
" Do NOT rely on the handler to complete the provider transaction

METHOD handle_travel_accepted.
  " ❌ Assumption: handler fails → provider transaction rolls back
  " REALITY: a handler failure only affects the handler LUW; the provider has already committed
  RAISE EXCEPTION TYPE cx_some_error.   " ← only rolls back the handler LUW
ENDMETHOD.

" ✅ CORRECT — handle errors inside the handler, independently
METHOD handle_travel_accepted.
  TRY.
    " ... process ...
    " no COMMIT WORK: not allowed in local event consumption (RAP is the transaction owner)
  CATCH cx_root INTO DATA(lx_err).
    " Log error — provider already committed, cannot be rolled back
    " Implement retry / dead letter queue if needed
  ENDTRY.
ENDMETHOD.
```

---

## 16. Checklist

```
DEFINE PHASE:
[ ] Does the abstract entity (event parameter) have the correct fields?
[ ] BDEF: is the event keyword in the behavior body of the correct entity?
[ ] BDEF header: has "with additional save" been added?
[ ] Is the Event Binding created and activated? (needed only for remote)
[ ] Is the SAP Object Type linked to the Event Binding? (remote only)

RAISE PHASE:
[ ] RAISE ENTITY EVENT ONLY in save_modified (save sequence)
[ ] %control check before raising (raise only when the field changed)
[ ] %param fields fully filled according to the abstract entity structure
[ ] No COMMIT WORK after RAISE in save_modified

LOCAL CONSUMPTION:
[ ] Handler class: FOR EVENTS OF <bdef> in the class definition
[ ] Method: FOR ENTITY EVENT IMPORTING events FOR <entity>~<event>
[ ] CHECK events IS NOT INITIAL at the start of the method
[ ] No COMMIT WORK in the handler (not allowed in local event consumption)
[ ] Error handling in the handler is independent of the provider

ENVIRONMENT:
[ ] S/4HANA 2022+ On-Prem or BTP ABAP Environment
[ ] Events on a child entity: only from ABAP 7.96 / BTP 2405 (check your On-Prem release)
[ ] Monitor: /IWXBE/EVENT_MONITOR (On-Prem) after testing
```

---

## 17. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — Business Events | https://help.sap.com/docs/abap-cloud/abap-rap/business-events | Official overview |
| SAP Help — Develop Business Events | https://help.sap.com/docs/abap-cloud/abap-rap/develop-business-events | BDEF syntax, RAISE EML |
| SAP Help — Business Event Consumption | https://help.sap.com/docs/abap-cloud/abap-rap/business-event-consumption | Local + remote consumption |
| SAP Help — Event Binding | https://help.sap.com/docs/abap-cloud/abap-rap/event-binding | Event Binding creation |
| SAP Tutorial — RAP Events on BTP | https://developers.sap.com/tutorials/abap-environment-create-rap-business-events.html | Step-by-step BTP tutorial |
| SAP Tutorial — RAP Events On-Premise | https://developers.sap.com/tutorials/abap-environment-create-s4hana-rap-business-events.html | Step-by-step On-Prem tutorial |
| GitHub — RAP110 Exercise 11 | https://github.com/SAP-samples/abap-platform-rap110/blob/main/exercises/ex11/README.md | Full hands-on: define + raise + local consume |
| SAP Community — Create RAP Events BTP | https://blogs.sap.com/2022/09/19/how-to-create-rap-business-events-in-sap-btp-abap-environment/ | Detailed BTP guide |
| SAP Community — Create RAP Events On-Prem 2022 | https://community.sap.com/t5/technology-blog-posts-by-sap/how-to-create-rap-business-events-in-sap-s-4hana-on-premise-2022/ba-p/13553312 | On-Prem guide |
| SAP Community — BEL + customer events | https://community.sap.com/t5/technology-blog-posts-by-sap/step-by-step-implementation-of-customer-defined-events-in-business-event/ba-p/14056091 | Events on child node, BEL integration |
| SAP Community — Consume standard + raise custom | https://community.sap.com/t5/technology-blog-posts-by-sap/rap-event-consume-sap-standard-event-and-trigger-custom-rap-event/ba-p/14241235 | Standard event consumption + re-raise pattern |
| SAP Community — Event Mesh blog series [2] | https://community.sap.com/t5/technology-blog-posts-by-sap/rap-business-events-with-advanced-event-mesh-2-creating-custom-business/ba-p/13914171 | Event Binding, wrapper method pattern |
| SAP Community — Custom payload fields | https://community.sap.com/t5/technology-blog-posts-by-members/enhancing-sap-business-events-with-custom-payload-fields-using-rap/ba-p/14241341 | Derived events, payload enhancement |
| SAP Community — Local consumption On-Prem | https://community.sap.com/t5/technology-q-a/local-rap-business-event-consumption-in-s-4hana-2023-op/qaq-p/13939478 | Local handler syntax, FOR ENTITY EVENT |
| SAP Learning — Raising and Handling Events | https://learning.sap.com/courses/building-transactional-apps-with-the-abap-restful-application-programming-model/raising-and-handling-business-events | Official SAP learning course |