# RAP — EML Patterns

Complete guide to Entity Manipulation Language (EML): all MODIFY/READ/COMMIT syntax,
component groups (%tky, %cid, %pid, %control), and common patterns in behavior implementations.

> **Read this file when:** there is any question about EML syntax, %tky vs %key,
> `IN LOCAL MODE`, `MODIFY ENTITIES`, `READ ENTITIES`, `COMMIT ENTITIES`,
> `%cid`/`%cid_ref`, `%pid`, `%control`, mapped/failed/reported response.

---

## Table of Contents

1. [EML Overview — Two types of consumer](#1-eml-overview--two-types-of-consumer)
2. [Component Groups — Quick reference](#2-component-groups--quick-reference)
3. [%tky vs %key — When to use which](#3-tky-vs-key--when-to-use-which)
4. [%cid and %cid_ref — Content ID](#4-cid-and-cid_ref--content-id)
5. [%pid — Preliminary ID (Late Numbering)](#5-pid--preliminary-id-late-numbering)
6. [%control — Selective Field Update](#6-control--selective-field-update)
7. [MODIFY ENTITIES — All variants](#7-modify-entities--all-variants)
8. [READ ENTITIES — All variants](#8-read-entities--all-variants)
9. [COMMIT ENTITIES — Patterns](#9-commit-entities--patterns)
10. [IN LOCAL MODE — When it is mandatory](#10-in-local-mode--when-it-is-mandatory)
11. [Response Parameters — mapped / failed / reported](#11-response-parameters--mapped--failed--reported)
12. [EML in handler methods — Real-world patterns](#12-eml-in-handler-methods--real-world-patterns)
13. [EML outside RAP (Consumer pattern)](#13-eml-outside-rap-consumer-pattern)
14. [CONVERT KEY — Late numbering from an external consumer](#14-convert-key--late-numbering-from-an-external-consumer)
15. [Anti-Patterns](#15-anti-patterns)
16. [Sources](#16-sources)

---

## 1. EML Overview — Two types of consumer

EML is used in **two different contexts** with different rules:

```
┌─────────────────────────────────────────────────────────────────┐
│  CONTEXT A: Inside RAP (behavior implementation)                │
│  → Use IN LOCAL MODE                                            │
│  → Access the transactional buffer directly                     │
│  → Do NOT use COMMIT ENTITIES (the framework commits itself)    │
│  → Used in: action, determination, validation handlers          │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│  CONTEXT B: Outside RAP (external consumer)                     │
│  → NO IN LOCAL MODE                                             │
│  → Communicates through the service layer                       │
│  → MUST use COMMIT ENTITIES to trigger the save sequence        │
│  → Used in: report, job, test class, CAP, another class         │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Component Groups — Quick reference

| Component | Type | Meaning | Available in |
|---|---|---|---|
| `%key` | Component group | Primary key fields of the entity | Every BDEF |
| `%tky` | Component group | `%key` + `%is_draft` (transactional key) | Every BDEF (recommended instead of `%key`) |
| `%is_draft` | `ABP_BEHV_FLAG` | Draft instance = `mk-on`; Active = `mk-off` | Draft-enabled BOs |
| `%cid` | `ABP_BEHV_CID` | Content ID — temporary ID within one EML request | CREATE, CREATE BY |
| `%cid_ref` | `ABP_BEHV_CID` | Reference to a `%cid` in the same EML request | UPDATE, DELETE, EXECUTE |
| `%pid` | `ABP_BEHV_PID` | Preliminary ID — exists until save | Late numbering only |
| `%tmp` | Component group | Temporary key fields (late numbering) | Late numbering only |
| `%pky` | Component group | `%pid` + `%tmp` (preliminary transactional key) | Late numbering only |
| `%control` | Structure | Bitmask of which fields are set (mk-on/mk-off) | MODIFY, READ |
| `%op` | Structure | Operation type: `%op-%create`, `%op-%update` | Determination handlers |
| `%param` | Structure | Action parameters | Action handlers |
| `%target` | Table | Child entity records (CREATE BY association) | Association operations |
| `%element` | Structure | Field highlight (marks the field that caused the error) | reported structure |
| `%state_area` | String | Validation message namespace | reported structure |
| `%msg` | `IF_ABAP_BEHV_MESSAGE` | Message instance | reported structure |

---

## 3. %tky vs %key — When to use which

```
Always use %tky instead of %key → be ready for draft later.
The only exception: when the BO will definitely never have draft.
```

```abap
" ✅ CORRECT — %tky: safe for both draft and non-draft
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus )
  WITH CORRESPONDING #( keys )   " keys contain %tky
  RESULT DATA(lt_result).

MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( FOR lt IN lt_result
                ( %tky         = lt-%tky   " ← use %tky
                  OverallStatus = 'A' ) ).

" ❌ WRONG — %key: missing %is_draft, will fail when draft is enabled later
WITH VALUE #( ( TravelId = lv_id   " ← hardcode key, missing %is_draft
               OverallStatus = 'A' ) )
```

### %tky in draft: why it matters

```abap
" The same business key TravelId = '0001' can exist as TWO instances:
" → Draft:  %tky = ( TravelId = '0001', %is_draft = mk-on  )
" → Active: %tky = ( TravelId = '0001', %is_draft = mk-off )

" %key = '0001' → AMBIGUOUS: cannot tell draft from active
" %tky with %is_draft → UNAMBIGUOUS: identifies the exact instance
```

Source: https://sachinartani.com/blog/understanding-tky-in-sap-rap
Source: https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapderived_types_cid.htm

---

## 4. %cid and %cid_ref — Content ID

**`%cid`** = temporary ID within **one EML request** (interaction phase). Used to:
1. Identify a newly created instance that has no final key yet
2. Reference that instance in later operations of the **same** EML statement

**`%cid_ref`** = reference to a `%cid` declared earlier in the same statement.

```abap
" Pattern: CREATE + UPDATE in a single MODIFY statement
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  " Step 1: Create with %cid
  ENTITY Travel
    CREATE FIELDS ( AgencyId BeginDate EndDate )
    WITH VALUE #(
      ( %cid      = 'CID_TRAVEL_001'   " ← set the CID
        AgencyId  = '000001'
        BeginDate = '20250101'
        EndDate   = '20250131' ) )

  " Step 2: Create child, reference parent via %cid_ref
  ENTITY Travel
    CREATE BY \_Booking
    WITH VALUE #(
      ( %cid_ref        = 'CID_TRAVEL_001'   " ← reference parent %cid
        %target = VALUE #(
          ( %cid          = 'CID_BOOKING_001'
            BookingId     = '001'
            FlightDate    = '20250115'
            FlightPrice   = '500' ) ) ) )

  MAPPED   DATA(mapped)
  FAILED   DATA(failed)
  REPORTED DATA(reported).

" ⚠️ %cid scope: only valid within this EML statement
" ⚠️ After MODIFY ends: use mapped-travel to get the real key
```

### strict(2) and %cid

```abap
" strict(2) requires %cid to be filled in CREATE
" ✅ CORRECT — strict(2): %cid mandatory
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE FIELDS ( AgencyId )
  WITH VALUE #( ( %cid     = 'CID_001'   " ← mandatory
                  AgencyId = '000001' ) )
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).

" ✅ ALTERNATIVE — use AUTO FILL CID (when no later reference is needed)
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE AUTO FILL CID
  FIELDS ( AgencyId )
  WITH VALUE #( ( AgencyId = '000001' ) )  " ← no need to fill %cid manually
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).
" ⚠️ AUTO FILL CID: %cid_ref CANNOT be used afterwards
```

Source: https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/abapmodify_entity_entities_fields.htm
Source: https://github.com/SAP-samples/abap-cheat-sheets/blob/main/08_EML_ABAP_for_RAP.md

---

## 5. %pid — Preliminary ID (Late Numbering)

`%pid` differs from `%cid`: it exists **across the save sequence** until `adjust_numbers` assigns the final key.

```
%cid  → valid only within one EML MODIFY request (interaction phase)
%pid  → valid from CREATE until save_modified / adjust_numbers
%tky  → also includes %pid with late numbering: %tky = %pid + %tmp + %key
```

### %pid in a behavior handler (provider side)

```abap
" In the CREATE handler of an unmanaged BO with late numbering:
METHOD create.
  LOOP AT entities INTO DATA(ls_entity).
    " No final key yet → assign %pid as a temporary identifier
    INSERT VALUE #(
      %cid  = ls_entity-%cid
      %pid  = cl_abap_behv=>mk-fresh_pid( )  " generate unique %pid
    ) INTO TABLE mapped-travel.

    " Store in the buffer (no real TravelId yet)
    INSERT VALUE #(
      %pid       = mapped-travel[ %cid = ls_entity-%cid ]-%pid
      AgencyId   = ls_entity-AgencyId
      BeginDate  = ls_entity-BeginDate
    ) INTO TABLE lcl_buffer=>new_entries.
  ENDLOOP.
ENDMETHOD.

" In adjust_numbers (save sequence):
METHOD adjust_numbers.
  " Replace %pid → final key (TravelId from number range)
  LOOP AT mapped-travel INTO DATA(ls_mapped)
    WHERE TravelId IS INITIAL.   " only process instances without a key

    " Get the number range
    cl_numberrange_runtime=>number_get(
      EXPORTING nr_range_nr = '01' object = 'Z_TRAVEL' quantity = 1
      IMPORTING number = DATA(lv_num) ).

    " Assign the final key to the instance
    ls_mapped-TravelId = lv_num.
    MODIFY TABLE mapped-travel FROM ls_mapped.
  ENDLOOP.
ENDMETHOD.
```

Source: https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapderived_types_pid.htm
Source: https://community.sap.com/t5/technology-q-a/abap-rap-late-numbering-how-to-convert-pid-to-draft-uuid/qaq-p/12623310

---

## 6. %control — Selective Field Update

`%control` is a bitmask that identifies which fields the consumer set in the request.
**Always check `%control` in UPDATE** to avoid overwriting fields that were not changed.

```abap
" %control values:
" if_abap_behv=>mk-on  (= 'X') → field was set by the consumer (process it)
" if_abap_behv=>mk-off (= ' ') → field was NOT set (skip it)

" ✅ CORRECT — check %control in determination/action
METHOD recalculatePrice.
  LOOP AT keys INTO DATA(ls_key).

    " Read only the fields that are needed
    READ ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel FIELDS ( BookingFee CurrencyCode Discount )
      WITH CORRESPONDING #( keys )
      RESULT DATA(lt_travels).

    LOOP AT lt_travels INTO DATA(ls_travel).
      DATA(lv_new_price) = ls_travel-BookingFee * ( 1 - ls_travel-Discount / 100 ).

      " Update only the TotalPrice field — explicit FIELDS list
      MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
        ENTITY Travel
        UPDATE FIELDS ( TotalPrice )   " ← update only this field
        WITH VALUE #( ( %tky       = ls_travel-%tky
                        TotalPrice = lv_new_price ) ).
    ENDLOOP.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — check %control when receiving UPDATE entities (unmanaged)
METHOD save_modified.
  LOOP AT update-travel INTO DATA(ls_update).
    " Call the BAPI update only if the field was actually changed
    IF ls_update-%control-OverallStatus = if_abap_behv=>mk-on.
      " OverallStatus changed → update BAPI
      CALL FUNCTION 'BAPI_TRAVEL_UPDATE'
        EXPORTING status = ls_update-OverallStatus.
    ENDIF.
    IF ls_update-%control-EndDate = if_abap_behv=>mk-on.
      " EndDate changed → update BAPI
      CALL FUNCTION 'BAPI_TRAVEL_CHANGE_DATE'
        EXPORTING end_date = ls_update-EndDate.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

### %control in READ — Request specific fields

```abap
" The consumer uses %control to specify which fields to read:
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  FIELDS ( TravelId AgencyId BeginDate )  " ← read only these 3 fields
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_result).

" The provider receives %control with mk-on for the 3 fields, mk-off for the rest
" The provider ONLY needs to populate those 3 fields in RESULT
```

---

## 7. MODIFY ENTITIES — All variants

### 7.1 CREATE

```abap
" Variant 1: FIELDS ... WITH (recommended — explicit field list)
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  CREATE FIELDS ( AgencyId BeginDate EndDate BookingFee CurrencyCode )
  WITH VALUE #(
    ( %cid        = 'CID_001'
      AgencyId    = '000001'
      BeginDate   = '20250101'
      EndDate     = '20250131'
      BookingFee  = '150'
      CurrencyCode = 'VND' ) )
  MAPPED   DATA(mapped)
  FAILED   DATA(failed)
  REPORTED DATA(reported).

" Variant 2: FROM (all fields + %control)
DATA lt_create TYPE TABLE FOR CREATE z_i_travel\\Travel.
lt_create = VALUE #(
  ( %cid                      = 'CID_002'
    AgencyId                  = '000002'
    %control-AgencyId         = if_abap_behv=>mk-on
    BeginDate                 = '20250201'
    %control-BeginDate        = if_abap_behv=>mk-on ) ).

MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE FROM lt_create
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).
```

### 7.2 UPDATE

```abap
" ✅ CORRECT — FIELDS: update only the declared fields
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( FOR key IN keys
                ( %tky         = key-%tky
                  OverallStatus = 'A' ) )
  REPORTED DATA(reported).

" ✅ CORRECT — FROM: use %control to specify which fields are updated
DATA lt_update TYPE TABLE FOR UPDATE z_i_travel\\Travel.
lt_update = VALUE #(
  ( %tky                        = ls_travel-%tky
    OverallStatus                = 'R'
    %control-OverallStatus       = if_abap_behv=>mk-on
    " Fields without mk-on will NOT be overwritten
  ) ).
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FROM lt_update
  REPORTED DATA(reported).
```

### 7.3 DELETE

```abap
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  DELETE FROM VALUE #( FOR key IN keys ( %tky = key-%tky ) )
  REPORTED DATA(reported).
```

### 7.4 EXECUTE (Action)

```abap
" Non-parameter action
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  EXECUTE acceptTravel
  FROM VALUE #( FOR key IN keys ( %tky = key-%tky ) )
  FAILED   DATA(action_failed)
  REPORTED DATA(action_reported).

" Parameterized action
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  EXECUTE changeStatus
  FROM VALUE #( FOR key IN keys
                ( %tky              = key-%tky
                  %param-NewStatus  = 'C' ) )
  RESULT   DATA(result)
  FAILED   DATA(failed)
  REPORTED DATA(reported).
```

### 7.5 CREATE BY association (header + item together)

```abap
" Create header + items together with CREATE BY \_association
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  " 1. Create Travel header
  ENTITY Travel
  CREATE FIELDS ( AgencyId BeginDate EndDate )
  WITH VALUE #(
    ( %cid      = 'CID_TRAVEL_1'
      AgencyId  = '000001'
      BeginDate = '20250101'
      EndDate   = '20250131' ) )

  " 2. Create Booking items — reference the header via %cid_ref
  ENTITY Travel
  CREATE BY \_Booking
  WITH VALUE #(
    ( %cid_ref = 'CID_TRAVEL_1'   " ← link to the header
      %target  = VALUE #(
        ( %cid        = 'CID_BOOK_1'
          BookingId   = '001'
          FlightDate  = '20250115' )
        ( %cid        = 'CID_BOOK_2'
          BookingId   = '002'
          FlightDate  = '20250125' ) ) ) )

  MAPPED   DATA(mapped)
  FAILED   DATA(failed)
  REPORTED DATA(reported).
```

---

## 8. READ ENTITIES — All variants

### 8.1 FIELDS ... WITH CORRESPONDING (most common)

```abap
" ✅ Standard pattern — used in most handler methods
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  FIELDS ( TravelId AgencyId BeginDate EndDate OverallStatus )
  WITH CORRESPONDING #( keys )   " ← keys from the method parameter
  RESULT DATA(lt_travels)
  FAILED DATA(failed).

" Iterate over the result
LOOP AT lt_travels INTO DATA(ls_travel).
  " process...
ENDLOOP.
```

### 8.2 ALL FIELDS

```abap
" Read all fields — use when many fields are needed or they are not known in advance
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel ALL FIELDS
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_travels).
```

### 8.3 BY Association (read children from the parent key)

```abap
" Read Booking items from the Travel key
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  BY \_Booking
  ALL FIELDS
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_bookings)
  FAILED DATA(failed).
```

### 8.4 Reading several entities at once

```abap
" Read Travel + Booking in one READ statement
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel
  FIELDS ( TravelId OverallStatus )
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_travels)

  ENTITY Travel
  BY \_Booking
  FIELDS ( BookingId FlightDate )
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_bookings)

  FAILED DATA(failed).
```

### 8.5 READ with an explicit key (without CORRESPONDING)

```abap
" When a specific instance must be read by a fixed key
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus )
  WITH VALUE #( ( %tky-%key-TravelId = lv_travel_id
                  %is_draft          = if_abap_behv=>mk-off ) )
  RESULT DATA(lt_result).
```

> ⚠️ **Do not use SELECT from the DB in validation/determination**:
> SELECT reads old data from the DB and does not reflect changes in the transactional buffer.
> Always use `READ ENTITIES IN LOCAL MODE` to read the current buffer state.

---

## 9. COMMIT ENTITIES — Patterns

`COMMIT ENTITIES` is used only in **Context B** (external consumer, outside the RAP provider).

### 9.1 Basic COMMIT

```abap
" After MODIFY is done → trigger the save sequence
COMMIT ENTITIES
  RESPONSE OF z_i_travel
  FAILED   DATA(commit_failed)
  REPORTED DATA(commit_reported).

" Always check sy-subrc and failed after commit
IF sy-subrc <> 0 OR commit_failed IS NOT INITIAL.
  " Handle commit failure
  LOOP AT commit_reported-travel INTO DATA(ls_msg).
    " Show error messages
  ENDLOOP.
ENDIF.
```

### 9.2 COMMIT ENTITIES BEGIN/END — Late Numbering (get the final key)

```abap
" Use when the final key is needed after save (late numbering BOs)
COMMIT ENTITIES BEGIN
  RESPONSE OF z_i_travel
  FAILED   DATA(commit_failed)
  REPORTED DATA(commit_reported).

IF sy-subrc = 0 AND commit_failed IS INITIAL.
  " Within the BEGIN/END scope: convert %pid → final key
  LOOP AT mapped-travel ASSIGNING FIELD-SYMBOL(<mapped>).
    CONVERT KEY OF z_i_travel
      FROM <mapped>-%pid     " preliminary ID
      TO DATA(ls_final_key). " final key structure

    " ls_final_key-TravelId = document number assigned by the backend
    DATA(lv_travel_id) = ls_final_key-TravelId.
  ENDLOOP.
ENDIF.

COMMIT ENTITIES END.
```

### 9.3 COMMIT ENTITIES IN SIMULATION MODE

```abap
" Validate the whole save sequence without actually persisting
COMMIT ENTITIES IN SIMULATION MODE
  RESPONSE OF z_i_travel
  FAILED   DATA(sim_failed)
  REPORTED DATA(sim_reported).

IF sim_failed IS INITIAL.
  " No errors → safe to commit for real
  COMMIT ENTITIES
    RESPONSE OF z_i_travel
    FAILED   DATA(failed)
    REPORTED DATA(reported).
ELSE.
  " Errors → show them to the user, do not commit
  ROLLBACK ENTITIES.
ENDIF.
```

### 9.4 ROLLBACK ENTITIES

```abap
" Discard all changes in the transactional buffer
ROLLBACK ENTITIES.
" (use only in an external consumer — Context B)
```

---

## 10. IN LOCAL MODE — When it is mandatory

```
IN LOCAL MODE:
  → Bypass service layer (projection, authorization check)
  → Access the transactional buffer directly
  → MUST be used in behavior implementations (handler/saver)
  → Avoids an infinite loop when the BO calls itself again

WITHOUT IN LOCAL MODE:
  → Goes through the full service stack (authorization, validation, etc.)
  → Use when calling another BO from outside or when the full stack is wanted
  → ESPECIALLY: do NOT use in a handler method of the BO itself
```

```abap
" ✅ CORRECT — IN LOCAL MODE in a handler
METHOD setStatusOnCreate.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE   " ← mandatory
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR key IN keys
                  ( %tky         = key-%tky
                    OverallStatus = 'O' ) )
    REPORTED DATA(reported).
  reported = CORRESPONDING #( DEEP reported ).
ENDMETHOD.

" ❌ WRONG — missing IN LOCAL MODE → infinite loop or authorization failure
METHOD setStatusOnCreate.
  MODIFY ENTITIES OF z_i_travel   " ← missing IN LOCAL MODE → LOOP or DUMP
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( ... ).
ENDMETHOD.

" ❌ WRONG — IN LOCAL MODE in a READ of the saver class
" (the save sequence has no buffer access via IN LOCAL MODE)
METHOD save_modified.
  READ ENTITIES OF z_i_travel IN LOCAL MODE   " ← DUMP in save_modified!
    ENTITY Travel ALL FIELDS WITH CORRESPONDING #( create-travel )
    RESULT DATA(lt_data).
ENDMETHOD.
```

> 🔴 **Critical**: `READ ENTITIES IN LOCAL MODE` in `save_modified` → DUMP.
> If data is needed in `save_modified` → read it from the DB (`SELECT`) or
> use `finalize` (before save) to prepare the data.

---

## 11. Response Parameters — mapped / failed / reported

### 11.1 Meaning

| Parameter | Meaning | When present |
|---|---|---|
| `mapped` | Mapping %cid → real key; or instances processed successfully | After MODIFY CREATE |
| `failed` | Instances with errors — the framework/OData will not persist them | When an operation fails |
| `reported` | Messages attached to instances — shown on the Fiori UI | When the user needs to be informed |

### 11.2 How to read mapped after CREATE

```abap
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE FIELDS ( AgencyId )
  WITH VALUE #( ( %cid = 'CID_001' AgencyId = '000001' ) )
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).

" Get the real key from mapped (early numbering — the key already exists)
DATA(lv_new_key) = mapped-travel[ %cid = 'CID_001' ]-TravelId.

" Get %pid from mapped (late numbering — no final key yet)
DATA(lv_pid) = mapped-travel[ %cid = 'CID_001' ]-%pid.
```

### 11.3 How to build failed + reported correctly

```abap
" Standard pattern: failed + reported must be IN SYNC
" Every entry in failed must have a corresponding entry in reported

LOOP AT lt_travels INTO DATA(ls_travel).
  IF ls_travel-BeginDate IS INITIAL.

    " 1. Add to failed (the instance has an error)
    APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.

    " 2. Add to reported (message for the user)
    APPEND VALUE #(
      %tky               = ls_travel-%tky
      %state_area        = 'VALIDATE_DATES'        " unique per validation
      %element-BeginDate = if_abap_behv=>mk-on      " highlight field
      %msg               = new_message_with_text(
                             severity = if_abap_behv_message=>severity-error
                             text     = 'Begin date must be filled' )
    ) TO reported-travel.
  ENDIF.
ENDLOOP.
```

### 11.4 Propagate reported from a sub-operation

```abap
" When calling an EML sub-operation and wanting to propagate errors upward
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( ... )
  REPORTED DATA(update_reported).

" Propagate with DEEP corresponding (keeps the nested structure)
reported = CORRESPONDING #( DEEP update_reported ).
```

### 11.5 new_message vs new_message_with_text

```abap
" new_message: use when a message class exists in SE91
APPEND VALUE #(
  %tky = ls_travel-%tky
  %msg = new_message(
    id       = 'Z_TRAVEL_MSG'        " message class
    number   = '001'                  " message number
    severity = if_abap_behv_message=>severity-error
    v1       = ls_travel-TravelId    " placeholder &1
    v2       = ''                    " placeholder &2
    v3       = ''                    " placeholder &3
    v4       = '' )                  " placeholder &4
) TO reported-travel.

" new_message_with_text: use when there is no message class yet (prototyping)
APPEND VALUE #(
  %tky = ls_travel-%tky
  %msg = new_message_with_text(
    severity = if_abap_behv_message=>severity-warning
    text     = 'Travel dates overlap with existing booking' )
) TO reported-travel.
```

---

## 12. EML in handler methods — Real-world patterns

### 12.1 Action — standard pattern

```abap
METHOD acceptTravel.
  " Step 1: READ current state from the buffer
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId OverallStatus )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels)
    FAILED DATA(read_failed).

  " Step 2: Validate
  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-OverallStatus = 'A'.
      " Already accepted — report warning, don't fail
      APPEND VALUE #(
        %tky = ls_travel-%tky
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-warning
          text     = 'Travel already accepted' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.

  " Step 3: MODIFY only non-failing instances
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #(
      FOR lt IN lt_travels
      WHERE OverallStatus <> 'A'   " skip already-accepted
      ( %tky         = lt-%tky
        OverallStatus = 'A' ) )
    REPORTED DATA(update_reported).
  reported = CORRESPONDING #( DEEP update_reported ).

  " Step 4: Build result (read updated state back)
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_result).

  result = VALUE #( FOR r IN lt_result
                    ( %tky   = r-%tky
                      %param = r ) ).
ENDMETHOD.
```

### 12.2 Determination — on modify pattern

```abap
METHOD setStatusOnCreate.
  " Determination: on modify { create; }
  " → keys contain only the instances that were just CREATEd

  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( FOR key IN keys
                  ( %tky         = key-%tky
                    OverallStatus = 'O' ) )   " O = Open
    REPORTED DATA(reported).
  reported = CORRESPONDING #( DEEP reported ).
ENDMETHOD.

METHOD setAdminFields.
  " Determination: on modify { create; update; }
  DATA(lv_now)  = cl_abap_context_info=>get_system_time_utclong( ).
  DATA(lv_user) = cl_abap_context_info=>get_user_alias( ).

  " Read to find out the operation type
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS (
      LastChangedAt LocalLastChangedAt LastChangedBy
      CreatedBy CreatedAt )
    WITH VALUE #(
      FOR lt IN lt_travels
      ( %tky               = lt-%tky
        LocalLastChangedAt  = lv_now
        LastChangedAt       = lv_now
        LastChangedBy       = lv_user
        " CreatedBy/At are set only on CREATE:
        CreatedBy           = COND #( WHEN lt-%op-%create = if_abap_behv=>mk-on
                                      THEN lv_user )
        CreatedAt           = COND #( WHEN lt-%op-%create = if_abap_behv=>mk-on
                                      THEN lv_now ) ) )
    REPORTED DATA(reported).
  reported = CORRESPONDING #( DEEP reported ).
ENDMETHOD.
```

### 12.3 Validation — on save pattern

```abap
METHOD validateDates.
  " Step 1: READ from the buffer (do NOT use SELECT!)
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId BeginDate EndDate )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  LOOP AT lt_travels INTO DATA(ls_travel).
    " Step 2: Clear the state area (remove old messages from the previous save)
    APPEND VALUE #(
      %tky        = ls_travel-%tky
      %state_area = 'VALIDATE_DATES'
    ) TO reported-travel.

    " Step 3: Validate and report errors
    IF ls_travel-BeginDate IS INITIAL.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky               = ls_travel-%tky
        %state_area        = 'VALIDATE_DATES'
        %element-BeginDate = if_abap_behv=>mk-on
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'Begin date is mandatory' )
      ) TO reported-travel.
    ELSEIF ls_travel-EndDate < ls_travel-BeginDate.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky             = ls_travel-%tky
        %state_area      = 'VALIDATE_DATES'
        %element-EndDate = if_abap_behv=>mk-on
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'End date must be after begin date' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

---

## 13. EML outside RAP (Consumer pattern)

Used in: report, background job, test class, CAP Node.js (via RFC/OData), helper class.

```abap
" Pattern: Create → Check → Commit → Read final result
CLASS zcl_travel_service DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    METHODS create_travel
      IMPORTING
        iv_agency    TYPE agencyid
        iv_begin     TYPE begindate
        iv_end       TYPE enddate
      EXPORTING
        ev_travel_id TYPE travelid
        ev_success   TYPE abap_bool
        et_messages  TYPE bapiret2_t.
ENDCLASS.

CLASS zcl_travel_service IMPLEMENTATION.
  METHOD create_travel.
    ev_success = abap_false.

    " Step 1: MODIFY (interaction phase)
    MODIFY ENTITIES OF z_i_travel
      ENTITY Travel
      CREATE FIELDS ( AgencyId BeginDate EndDate )
      WITH VALUE #(
        ( %cid      = 'CID_001'
          AgencyId  = iv_agency
          BeginDate = iv_begin
          EndDate   = iv_end ) )
      MAPPED   DATA(mapped)
      FAILED   DATA(failed)
      REPORTED DATA(reported).

    " Step 2: Check interaction phase errors
    IF failed IS NOT INITIAL.
      LOOP AT reported-travel INTO DATA(ls_rep).
        IF ls_rep-%msg IS BOUND.
          APPEND VALUE #(
            type    = SWITCH char1( ls_rep-%msg->if_abap_behv_message~m_severity
                        WHEN if_abap_behv_message=>severity-error   THEN 'E'
                        WHEN if_abap_behv_message=>severity-warning THEN 'W'
                        ELSE 'I' )
            message = ls_rep-%msg->if_t100_message~t100key-msgid  " simplified
          ) TO et_messages.
        ENDIF.
      ENDLOOP.
      RETURN.
    ENDIF.

    " Step 3: COMMIT ENTITIES (trigger save sequence)
    COMMIT ENTITIES
      RESPONSE OF z_i_travel
      FAILED   DATA(commit_failed)
      REPORTED DATA(commit_reported).

    IF sy-subrc <> 0 OR commit_failed IS NOT INITIAL.
      " Commit failed
      RETURN.
    ENDIF.

    " Step 4: Read final key from mapped (early numbering)
    ev_travel_id = mapped-travel[ %cid = 'CID_001' ]-TravelId.
    ev_success   = abap_true.
  ENDMETHOD.
ENDCLASS.
```

---

## 14. CONVERT KEY — Late numbering from an external consumer

Used when calling an SAP standard released BO with late numbering (e.g. `I_PurchaseRequisitionTP`,
`I_PurchaseOrderTP_2`, `R_ServiceEntrySheetTP`).

```abap
" Pattern: Call a standard BO with late numbering → get the document number

" Step 1: CREATE
MODIFY ENTITIES OF i_purchaserequisitiontp
  ENTITY PurchaseRequisition
  CREATE AUTO FILL CID
  FIELDS ( PurchaseRequisitionType )
  WITH VALUE #( ( PurchaseRequisitionType = 'NB' ) )

  " Create items via association
  ENTITY PurchaseRequisition
  CREATE BY \_PurchaseRequisitionItem
  AUTO FILL CID
  FIELDS ( Plant Material RequestedQuantity )
  WITH VALUE #(
    ( %target = VALUE #(
        ( Plant             = '1010'
          Material          = 'ZMAT001'
          RequestedQuantity = 5 ) ) ) )

  MAPPED   DATA(mapped)
  FAILED   DATA(failed)
  REPORTED DATA(reported).

IF failed IS NOT INITIAL.
  ROLLBACK ENTITIES.
  RETURN.
ENDIF.

" Step 2: COMMIT BEGIN/END to get the final key
COMMIT ENTITIES BEGIN
  RESPONSE OF i_purchaserequisitiontp
  FAILED   DATA(commit_failed)
  REPORTED DATA(commit_reported).

IF sy-subrc = 0 AND commit_failed IS INITIAL.
  " Step 3: CONVERT KEY — %pid → final document number
  LOOP AT mapped-purchaserequisition ASSIGNING FIELD-SYMBOL(<pr>).
    CONVERT KEY OF i_purchaserequisitiontp
      FROM TEMPORARY <pr>   " TEMPORARY: uses %tmp when there is no %pid
      TO DATA(ls_final).

    DATA(lv_pr_number) = ls_final-PurchaseRequisition.
  ENDLOOP.
ENDIF.

COMMIT ENTITIES END.
```

> ℹ️ `FROM TEMPORARY` vs `FROM <pid>`:
> - `FROM TEMPORARY <mapped_entry>` → use when the instance was created in the same transaction
> - `FROM <pid>` → use when an explicit %pid is available from mapped
>
> Source: https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapemlcommit_entities_late.htm

---

## 15. Anti-Patterns

### ❌ AP-EML-01: SELECT from the DB instead of READ ENTITIES in a validation

```abap
" ❌ WRONG — reads old data from the DB, does not see changes in the buffer
METHOD validateDates.
  LOOP AT keys INTO DATA(ls_key).
    SELECT SINGLE begindate enddate
      FROM ztravel
      WHERE travel_id = @ls_key-TravelId
      INTO @DATA(ls_data).
    " ls_data may NOT reflect the changes just made!
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( BeginDate EndDate )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).
ENDMETHOD.
```

---

### ❌ AP-EML-02: MODIFY ENTITIES in a READ handler

```abap
" ❌ WRONG — side-effect violation → DUMP
METHOD read.
  LOOP AT keys INTO DATA(ls_key).
    READ ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel ALL FIELDS WITH CORRESPONDING #( keys )
      RESULT DATA(lt_result).

    " Automatically updating the LastRead time? WRONG!
    MODIFY ENTITIES OF z_i_travel IN LOCAL MODE   " ← DUMP
      ENTITY Travel UPDATE FIELDS ( LastReadAt )
      WITH VALUE #( ( %tky = ls_key-%tky LastReadAt = utclong_current( ) ) ).
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-EML-03: Missing IN LOCAL MODE in a handler → Infinite loop

```abap
" ❌ WRONG — calls its own service layer again
METHOD setStatusOnCreate.
  MODIFY ENTITIES OF z_i_travel   " ← missing IN LOCAL MODE
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( ... ).
  " Triggers the whole service stack again → setStatusOnCreate is called again → infinite loop
ENDMETHOD.

" ✅ CORRECT
METHOD setStatusOnCreate.
  MODIFY ENTITIES OF z_i_travel IN LOCAL MODE   " ← mandatory
    ENTITY Travel UPDATE FIELDS ( OverallStatus )
    WITH VALUE #( ... ).
ENDMETHOD.
```

---

### ❌ AP-EML-04: READ ENTITIES IN LOCAL MODE in save_modified

```abap
" ❌ WRONG — the saver class has no buffer access
METHOD save_modified.
  READ ENTITIES OF z_i_travel IN LOCAL MODE   " ← DUMP in save_modified
    ENTITY Travel ALL FIELDS
    WITH CORRESPONDING #( create-travel )
    RESULT DATA(lt_data).
ENDMETHOD.

" ✅ CORRECT — use the data passed into save_modified
METHOD save_modified.
  LOOP AT create-travel INTO DATA(ls_create).
    " ls_create already contains all fields from the transactional buffer
    CALL FUNCTION 'MY_BAPI'
      EXPORTING data = ls_create-...
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-EML-05: Not clearing %state_area → old messages accumulate

```abap
" ❌ WRONG — messages from the previous save are not removed
METHOD validateDates.
  LOOP AT lt_travels INTO DATA(ls_travel).
    IF ls_travel-EndDate < ls_travel-BeginDate.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky        = ls_travel-%tky
        " %state_area MISSING → messages accumulate!
        %msg        = new_message_with_text( ... )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT — clear state_area first, whether or not there is an error
METHOD validateDates.
  LOOP AT lt_travels INTO DATA(ls_travel).
    " Always append state_area clear entry FIRST
    APPEND VALUE #(
      %tky        = ls_travel-%tky
      %state_area = 'VALIDATE_DATES'   " clears previous messages
    ) TO reported-travel.

    IF ls_travel-EndDate < ls_travel-BeginDate.
      APPEND VALUE #( %tky = ls_travel-%tky ) TO failed-travel.
      APPEND VALUE #(
        %tky        = ls_travel-%tky
        %state_area = 'VALIDATE_DATES'
        %msg        = new_message_with_text( ... )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

---

### ❌ AP-EML-06: Using %key instead of %tky in a draft-enabled BO

```abap
" ❌ WRONG — %key does not contain %is_draft → ambiguous in a draft BO
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( ( %key-TravelId = lv_id   " ← ambiguous!
                  OverallStatus  = 'A' ) ).

" ✅ CORRECT
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( FOR key IN keys
                ( %tky         = key-%tky  " ← includes %is_draft
                  OverallStatus = 'A' ) ).
```

---

### ❌ AP-EML-07: AUTO FILL CID followed by %cid_ref

```abap
" ❌ WRONG — AUTO FILL CID does not allow using %cid_ref afterwards
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE AUTO FILL CID
  FIELDS ( AgencyId ) WITH VALUE #( ( AgencyId = '000001' ) )

  ENTITY Travel CREATE BY \_Booking
  WITH VALUE #(
    ( %cid_ref = ???   " ← we do not know what the auto-generated %cid is!
      %target  = VALUE #( ... ) ) )
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).

" ✅ CORRECT — fill %cid manually when %cid_ref is needed
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE FIELDS ( AgencyId )
  WITH VALUE #( ( %cid = 'CID_TRAVEL_1'   " ← manual %cid
                  AgencyId = '000001' ) )

  ENTITY Travel CREATE BY \_Booking
  WITH VALUE #(
    ( %cid_ref = 'CID_TRAVEL_1'   " ← can reference now
      %target  = VALUE #( ... ) ) )
  MAPPED DATA(mapped) FAILED DATA(failed) REPORTED DATA(reported).
```

---

## 16. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — EML Overview | https://help.sap.com/docs/abap-cloud/abap-rap/entity-manipulation-language-eml | EML overview |
| SAP Help — %cid | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapderived_types_cid.htm | %cid, %cid_ref, AUTO FILL CID |
| SAP Help — %pid | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapderived_types_pid.htm | %pid, late numbering |
| SAP Help — MODIFY ENTITY fields | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/abapmodify_entity_entities_fields.htm | MODIFY variants + AUTO FILL CID |
| SAP Help — COMMIT ENTITIES BEGIN/END | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapemlcommit_entities_late.htm | COMMIT + CONVERT KEY |
| SAP Help — IN LOCAL MODE | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abapin_local_mode.htm | IN LOCAL MODE semantics |
| ABAP Cheat Sheets — EML | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/08_EML_ABAP_for_RAP.md | Complete EML reference with examples |
| ABAP Cheat Sheets — BDL | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/36_RAP_Behavior_Definition_Language.md | BDEF syntax reference |
| Sachin Artani — %tky deep dive | https://sachinartani.com/blog/understanding-tky-in-sap-rap | %tky vs %key, draft scenarios |
| abapeur.fr — EML Part I | https://abapeur.fr/en/eml-part-i/ | %cid vs %pid, strict(2) rules |
| sapdev.eu — EML Samples | https://www.sapdev.eu/rap-eml-samples/ | Quick reference snippets |
| SAP Community — %cid vs %pid | https://community.sap.com/t5/technology-q-a/rap-difference-between-cid-and-pid/qaq-p/12766877 | %cid/%pid/late numbering difference |
| SAP Community — CONVERT KEY | https://community.sap.com/t5/technology-blog-posts-by-members/use-of-convert-key-which-is-return-as-a-preliminary-key-pid-from-late/ba-p/14141942 | CONVERT KEY patterns |
| SAP Community — late numbering READ | https://community.sap.com/t5/technology-q-a/abap-rap-late-numbering-how-to-convert-pid-to-draft-uuid/qaq-p/12623310 | READ ENTITIES in adjust_numbers |