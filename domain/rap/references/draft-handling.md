# RAP — Draft Handling

Complete guide to RAP Draft: draft table setup, draft actions, ETag/locking,
Prepare action, `with additional implementation`, projection BDEF, and debug patterns.

> **Read this file when:** the question is about draft, `with draft`, draft table, `total etag`,
> `draft action Edit/Activate/Discard/Resume`, `draft determine action Prepare`,
> `use draft` in a projection, ETag validation, lock expired, draft concurrency,
> `with additional implementation`, draft + late numbering.

---

## Table of Contents

1. [Draft Concept — Overview](#1-draft-concept--overview)
2. [Draft Lifecycle — From Edit to Activate](#2-draft-lifecycle--from-edit-to-activate)
3. [Draft Table — Required Structure](#3-draft-table--required-structure)
4. [BDEF — Full Syntax for a Draft-Enabled BO](#4-bdef--full-syntax-for-a-draft-enabled-bo)
5. [ETag and Total ETag — Concurrency Control](#5-etag-and-total-etag--concurrency-control)
6. [Draft Actions — Details of Each Action](#6-draft-actions--details-of-each-action)
7. [draft determine action Prepare](#7-draft-determine-action-prepare)
8. [with additional implementation — Custom draft logic](#8-with-additional-implementation--custom-draft-logic)
9. [Projection BDEF — use draft](#9-projection-bdef--use-draft)
10. [EML with Draft Instances — %is_draft](#10-eml-with-draft-instances--is_draft)
11. [Draft + Composition (Parent-Child)](#11-draft--composition-parent-child)
12. [Draft + Late Numbering](#12-draft--late-numbering)
13. [Draft + CDS Table Entity (ABAP 8.16+)](#13-draft--cds-table-entity-abap-816)
14. [Draft Lock — Pessimistic vs Optimistic](#14-draft-lock--pessimistic-vs-optimistic)
15. [Debug Patterns](#15-debug-patterns)
16. [Anti-Patterns](#16-anti-patterns)
17. [Checklist — Draft Setup](#17-checklist--draft-setup)
18. [Sources](#18-sources)

---

## 1. Draft Concept — Overview

**Draft** = a temporary version of a BO instance that has not yet been persisted to the active (production) table.
The user can edit and save the draft multiple times, and only then Activate it (turn it into the active version).

```
When to use draft:
  ✅ Fiori transactional apps (Create/Edit object page with auto-save)
  ✅ Applications that need a multi-step workflow before confirmation
  ✅ When the user needs to close the browser midway and resume later
  ✅ When the user must review before commit (Prepare → validate before save)

When draft is NOT needed:
  ❌ Simple list report or read-only app
  ❌ Immediate-save scenarios (no "Save" button concept)
  ❌ Background processing / batch jobs

Draft = SAP-standard feature of Fiori Elements OData V4 apps.
Most Fiori transactional apps use draft.
```

---

## 2. Draft Lifecycle — From Edit to Activate

```
┌─────────────────────────────────────────────────────────────────────┐
│                       DRAFT LIFECYCLE                                │
├─────────────────────────────────────────────────────────────────────┤
│                                                                      │
│  [Active Instance]                                                   │
│       │                                                              │
│       │  User clicks "Edit"                                          │
│       ▼                                                              │
│  draft action Edit ────────────────────────────────────────────┐    │
│       │  copies active → draft table                            │    │
│       │  sets exclusive lock on active                          │    │
│       ▼                                                         │    │
│  [Draft Instance] (%is_draft = mk-on)                           │    │
│       │                                                         │    │
│       │  User modifies fields                                   │    │
│       │  → Auto-saved to draft table periodically              │    │
│       │                                                         │    │
│       ├──── User navigates away ──────────────────────────────►│    │
│       │     Lock EXPIRES (default: 10 min inactivity)           │    │
│       │     Draft remains in draft table                        │    │
│       │                                                         │    │
│       │  User comes back → "Resume" button shown               │    │
│       │                                                         │    │
│  draft action Resume ◄──────────────────────────────────────────    │
│       │  re-acquires lock (if ETag still valid)                      │
│       │  if ETag mismatch → active was changed → show conflict       │
│       │                                                              │
│       ▼                                                              │
│  [Draft Instance — editing continues]                                │
│       │                                                              │
│       │  User clicks "Save" (= Activate)                            │
│       ▼                                                              │
│  draft determine action Prepare ─────────────────────────────────►  │
│       │  runs validations + determinations                           │
│       │  if errors → show on UI, stay in draft                      │
│       │  if OK → proceed to Activate                                │
│       ▼                                                              │
│  draft action Activate [optimized]                                   │
│       │  copies draft → active table                                 │
│       │  deletes draft table entry                                   │
│       │  releases lock                                               │
│       ▼                                                              │
│  [Active Instance — updated]                                         │
│                                                                      │
│  OR: User clicks "Discard"                                           │
│  draft action Discard ───────────────────────────────────────────►  │
│       │  deletes draft table entries                                 │
│       │  releases lock                                               │
│       ▼                                                              │
│  [Active Instance — unchanged]                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. Draft Table — Required Structure

The draft table must have the **same fields as the CDS entity** + the **draft admin include**.

```abap
" Active table (example)
@EndUserText.label: 'Travel'
define table ztravel {
  key client         : abap.clnt not null;
  key travel_id      : /dmo/travel_id not null;
  agency_id          : /dmo/agency_id;
  customer_id        : /dmo/customer_id;
  begin_date         : /dmo/begin_date;
  end_date           : /dmo/end_date;
  overall_status     : /dmo/overall_status;
  last_changed_at    : timestampl;
  local_last_changed_at : timestampl;
}

" Draft table — same fields + SYCH_BDL_DRAFT_ADMIN_INC
@EndUserText.label: 'Travel Draft'
define table ztravel_d {
  key client         : abap.clnt not null;
  key travel_id      : /dmo/travel_id not null;   " ← same key
  agency_id          : /dmo/agency_id;
  customer_id        : /dmo/customer_id;
  begin_date         : /dmo/begin_date;
  end_date           : /dmo/end_date;
  overall_status     : /dmo/overall_status;
  last_changed_at    : timestampl;
  local_last_changed_at : timestampl;
  " ⚠️ Draft admin fields — required
  include SYCH_BDL_DRAFT_ADMIN_INC;
}
```

**Draft admin include `SYCH_BDL_DRAFT_ADMIN_INC` contains:**

| Field | Type | Meaning |
|---|---|---|
| `draftentitycreationdatetime` | `sych_bdl_draft_created_at` | When the draft was created |
| `draftentitylastchangedatetime` | `sych_bdl_draft_last_changed_at` | When the draft was last modified |
| `draftadministrativedatauuid` | `sych_bdl_draft_admin_uuid` | UUID identifying the draft entry |
| `hasactiveentity` | `sych_bdl_draft_hasactive` | Whether the draft has a corresponding active instance |
| `draftentityoperationcode` | `sych_bdl_draft_operation_code` | Operation code maintained by the draft framework |
| `draftfieldchanges` | `sych_bdl_draft_field_changes` | Field-change information maintained by the draft framework |

> ✅ **Quick fix**: In ADT, after declaring `draft table ztravel_d` in the BDEF,
> if the table does not exist yet → Quick Fix (Ctrl+1) → **Generate Draft Table** →
> ADT creates the correct structure with the draft admin include.
>
> Source: SAP Learning — the draft table is generated automatically by Quick Fix in ADT after declaring `draft table` in the BDEF

---

## 4. BDEF — Full Syntax for a Draft-Enabled BO

```abap
" Interface BDEF — full draft syntax
managed implementation in class zbp_i_z_travel unique;
strict ( 2 );
with draft;                        " ← 1: Enable draft for the whole BO

define behavior for Z_I_Travel alias Travel
  persistent table ztravel
  draft table ztravel_d            " ← 2: Draft table
  lock master
  total etag LastChangedAt         " ← 3: Total ETag (required for draft)
  etag master LocalLastChangedAt  " ← 4: Instance ETag
  authorization master ( global )
{
  field ( readonly )            TravelId;
  field ( readonly : update,
          mandatory : create )  AgencyId, CustomerId;
  field ( readonly )            CreatedBy, CreatedAt,
                                LastChangedBy, LastChangedAt,
                                LocalLastChangedAt;

  create;
  update;
  delete;

  association _Booking { create; with draft; }   " ← 5: child must also be "with draft"

  " ── Draft Actions ──────────────────────────────────
  draft action Edit;                             " ← 6: Copy active → draft, set lock
  draft action Activate optimized;              " ← 7: Draft → active (skip unchanged)
  draft action Discard;                          " ← 8: Delete draft, release lock
  draft action Resume;                           " ← 9: Re-acquire lock, check ETag

  " ── draft determine action ──────────────────────────
  draft determine action Prepare {              " ← 10: Pre-save validate/determine
    validation ( always ) validateMandatory;
    validation validateDates;
    determination ( always ) setAdminFields;
  }

  " ── Regular operations ──────────────────────────────
  action ( features : instance ) acceptTravel result [1] $self;

  validation validateMandatory on save { create; update; }
  validation validateDates     on save { create; field BeginDate, EndDate; }
  determination setAdminFields on save { create; update; }
  determination setStatus      on modify { create; }

  side effects {
    field BeginDate affects field TotalPrice;
    action acceptTravel affects field OverallStatus;
  }

  mapping for ztravel {
    TravelId           = travel_id;
    AgencyId           = agency_id;
    CustomerId         = customer_id;
    BeginDate          = begin_date;
    EndDate            = end_date;
    OverallStatus      = overall_status;
    LastChangedAt      = last_changed_at;
    LocalLastChangedAt = local_last_changed_at;
  }
}

" Child entity must have its own draft table
define behavior for Z_I_Booking alias Booking
  persistent table zbooking
  draft table zbooking_d           " ← separate child draft table
  lock dependent by _Travel        " ← lock from parent
  etag dependent by _Travel        " ← ETag from parent
  authorization dependent by _Travel
{
  field ( readonly ) BookingId, TravelId;
  update;
  delete;

  validation validateFlightDate on save { create; update; field FlightDate; }
  mapping for zbooking { ... }
}
```

---

## 5. ETag and Total ETag — Concurrency Control

RAP draft uses **two kinds of ETag** with different purposes:

```
etag master <field>       = Optimistic concurrency for an ENTITY instance
total etag <field>        = Concurrency between the ACTIVE and DRAFT versions
```

### Total ETag — why it is required

Total ETag is a designated field in a draft-enabled BO used to detect changes between the active version and the draft version. If the Total ETag in the active instance differs from the value when the draft was created → the active instance was changed after the draft was created → the draft is invalid → Resume is rejected.

```abap
" Total ETag requirements:
" 1. The value in the ACTIVE version ALWAYS changes when the active instance is modified
" 2. The value in the DRAFT instance does NOT change during the draft lifetime

" ✅ CORRECT — use LastChangedAt (timestamp) as the total etag
lock master total etag LastChangedAt   " ← changes every time the active instance is saved
etag master LocalLastChangedAt         " ← entity-level ETag

" ❌ WRONG — use a field that does not change on update
lock master total etag TravelId        " ← never changes → ETag cannot detect conflicts
```

### ETag flow in a conflict scenario

```
Timeline:
  T1: User A starts Edit → Draft created, total_etag_saved = '2024-01-01 10:00'
  T2: User B modifies active record → active LastChangedAt = '2024-01-01 10:05'
  T3: User A tries to Resume after lock expired

Resume check:
  saved total etag (in draft) = '2024-01-01 10:00'
  current active total etag   = '2024-01-01 10:05'
  → MISMATCH → Resume rejected → Fiori shows "Record changed by another user"
  → User A must reload active and redo changes
```

---

## 6. Draft Actions — Details of Each Action

### `draft action Edit`

```abap
" Copies active instance → draft table
" Sets exclusive lock on active record
" Returns draft instance to UI

" Optional: custom logic with additional implementation
draft action Edit with additional implementation;

" Custom handler:
METHOD draft_action_edit.
  " Called BEFORE framework copies active → draft
  " Use for: checking prerequisites, custom lock logic
  LOOP AT keys INTO DATA(ls_key).
    " Check if edit is allowed
    READ ENTITIES OF z_i_travel IN LOCAL MODE
      ENTITY Travel FIELDS ( OverallStatus )
      WITH VALUE #( ( %key = ls_key-%key ) )
      RESULT DATA(lt_travels).

    " Block edit if status is 'Closed'
    IF lt_travels[ 1 ]-OverallStatus = 'C'.
      APPEND VALUE #( %key = ls_key-%key ) TO failed-travel.
      APPEND VALUE #(
        %key = ls_key-%key
        %msg = new_message_with_text(
          severity = if_abap_behv_message=>severity-error
          text     = 'Closed travels cannot be edited' )
      ) TO reported-travel.
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

> ℹ️ `draft action Edit` with `with additional implementation` allows adding custom logic. The method is called BEFORE the framework copies active → draft.

### `draft action Activate [optimized]`

```abap
" Copies draft → active table
" Deletes draft table entries
" Releases lock
" Triggers save sequence (validations, determinations on save, save_modified)

" Activate vs Activate optimized:
draft action Activate;            " ← re-saves all entities (including unchanged ones)
draft action Activate optimized;  " ← saves only CHANGED entities → performance

" Best practice for production: use "optimized"
" Combine with (always) in Prepare for critical validations
draft action Activate optimized;
draft determine action Prepare {
  validation ( always ) validateMandatory;   " ← force check even if unchanged
  determination ( always ) setAdminFields;
}
```

### `draft action Discard`

```abap
" Deletes all draft table entries for this BO instance
" Releases exclusive lock
" Active instance unchanged

draft action Discard with additional implementation;

" Custom handler — used to clean up custom data on discard
METHOD draft_action_discard.
  LOOP AT keys INTO DATA(ls_key).
    " e.g. delete temporary attachments
    DELETE FROM zattachment_temp
      WHERE travel_id = @ls_key-%key-TravelId.
  ENDLOOP.
ENDMETHOD.
```

### `draft action Resume`

```abap
" Re-acquires lock for an existing draft instance
" Triggered when user returns to draft after lock expired
" Checks Total ETag: active unchanged? → OK; active changed? → reject

" Resume is also triggered automatically when:
" - User modifies a draft instance whose lock has expired
" - For new draft instances (no active yet): same feature control as Create
" - For existing: same feature control as Edit

draft action Resume;

" Note: Resume does NOT need a custom implementation in most cases
" The framework handles the ETag check and lock re-acquisition automatically
```

> Source: `draft action Resume` sets a lock for an entity instance on the persistent database table. It is executed automatically whenever there is a modification on a draft instance whose exclusive lock has expired.

---

## 7. draft determine action Prepare

Prepare is the draft equivalent of determine actions for active instances.
It runs when the user clicks **Save** (before Activate) — pre-save validation & determination.

```abap
" Full syntax
draft determine action Prepare {
  " Validation: fires only if the entity has changes (default)
  validation validateDates;

  " Validation with (always): ALWAYS fires, even if the entity has no changes
  validation ( always ) validateMandatory;

  " Determination with (always): ALWAYS recalculates
  determination ( always ) setAdminFields;
  determination ( always ) calculateTotalPrice;

  " Child entity validation
  validation Booking~validateFlightDate;   " ← Alias~method
}

" Relationship between Prepare and validation on save:
" A validation declared on save → must be listed in Prepare to fire on draft Save
" If a validation is NOT in Prepare → it only fires on active edit (non-draft flow)
```

### (always) — when it is required

```abap
" ❌ WRONG — validateMandatory not marked (always)
" Scenario: User opens draft → changes nothing → clicks Save
" → Prepare fires but validateMandatory is skipped (no changes)
" → Mandatory field check is missed!
draft determine action Prepare {
  validation validateMandatory;   " ← fires only if entity changed
}

" ✅ CORRECT
draft determine action Prepare {
  validation ( always ) validateMandatory;   " ← always check mandatory
  validation validateDates;                  " ← only if dates changed: OK
}
```

---

## 8. with additional implementation — Custom draft logic

```abap
" Add custom logic to draft actions — all 4 actions support this
draft action Edit     with additional implementation;
draft action Activate optimized with additional implementation;
draft action Discard  with additional implementation;
draft action Resume   with additional implementation;
```

### Method signatures in the behavior pool

```abap
" Behavior pool local handler
CLASS lhc_travel DEFINITION INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS:
      " Edit with additional implementation
      draft_action_edit FOR MODIFY
        IMPORTING keys FOR ACTION Travel~Edit RESULT result,

      " Activate with additional implementation
      draft_action_activate FOR MODIFY
        IMPORTING keys FOR ACTION Travel~Activate RESULT result,

      " Discard with additional implementation
      draft_action_discard FOR MODIFY
        IMPORTING keys FOR ACTION Travel~Discard RESULT result,

      " Resume with additional implementation
      draft_action_resume FOR MODIFY
        IMPORTING keys FOR ACTION Travel~Resume RESULT result.
ENDCLASS.

CLASS lhc_travel IMPLEMENTATION.

  METHOD draft_action_edit.
    " Custom pre-edit logic
    " keys = instances user wants to edit
    LOOP AT keys INTO DATA(ls_key).
      " ... custom check ...
    ENDLOOP.
    " result = updated instances (framework fills if not customized)
  ENDMETHOD.

  METHOD draft_action_activate.
    " Custom post-activate logic (rare use case)
    " Most logic should be in validations/determinations in Prepare
    " or in save_modified
  ENDMETHOD.

  METHOD draft_action_discard.
    " Custom cleanup on discard
    " No DELETE / COMMIT WORK here: DB changes only in the late save,
    " COMMIT WORK is not allowed in RAP handler methods.
    " Buffer the keys and delete from ztmp_draft_attach in save_modified.
  ENDMETHOD.

  METHOD draft_action_resume.
    " Custom post-resume logic (very rare)
    " Usually not needed
  ENDMETHOD.

ENDCLASS.
```

> ⚠️ **Use sparingly**: `with additional implementation` adds complexity.
> Most logic should live in validations/determinations (inside Prepare),
> or in `save_modified`. Use a custom draft action implementation only when
> you truly need to intercept the draft lifecycle (e.g. cleaning up temp data on Discard).

---

## 9. Projection BDEF — use draft

In the projection BDEF, you must use `use draft` and expose all draft actions with `use action`.

```abap
" Projection BDEF — standard syntax
projection;
strict ( 2 );
use draft;                " ← required to enable draft in the projection

define behavior for Z_C_Travel alias Travel
  use etag                " ← inherit ETag from the interface BDEF
{
  use create;
  use update;
  use delete;

  use association _Booking { create; with draft; }

  " ── Expose draft actions ─────────────────────────────
  use action Edit;        " ← must expose all 4 draft actions
  use action Activate;
  use action Discard;
  use action Resume;
  use action Prepare;     " ← expose Prepare (= expose validation/determination)

  " ── Expose regular actions ───────────────────────────
  use action acceptTravel;

  " ── Expose validations (if you need to override behavior) ──
  use validation validateDates;
  use validation validateMandatory;
}
```

> ⚠️ **Most common mistake**: forgetting `use action Prepare` in the projection.
> When Prepare is missing → validations inside Prepare are not exposed via the UI
> → the user clicks Save without seeing validation errors.

---

## 10. EML with Draft Instances — %is_draft

```abap
" %is_draft distinguishes a draft instance from an active instance:
" if_abap_behv=>mk-on  → draft instance
" if_abap_behv=>mk-off → active instance (default)

" READ draft instance (inside a handler — IN LOCAL MODE)
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus BeginDate )
  WITH VALUE #( ( %key-TravelId = lv_id
                  %is_draft     = if_abap_behv=>mk-on ) )  " ← explicit draft
  RESULT DATA(lt_draft).

" READ active instance
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus )
  WITH VALUE #( ( %key-TravelId = lv_id
                  %is_draft     = if_abap_behv=>mk-off ) )  " ← explicit active
  RESULT DATA(lt_active).

" ✅ Best practice: use CORRESPONDING #( keys ) — keys already have %is_draft set correctly
READ ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel FIELDS ( OverallStatus )
  WITH CORRESPONDING #( keys )   " ← %tky = %key + %is_draft already set correctly
  RESULT DATA(lt_result).

" ✅ Always use %tky in MODIFY for a draft BO (do not use %key directly)
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel UPDATE FIELDS ( OverallStatus )
  WITH VALUE #( FOR key IN keys
                ( %tky         = key-%tky   " ← %tky includes %is_draft
                  OverallStatus = 'A' ) ).
```

### Check inside handler: draft or active?

```abap
" Check whether the handler is processing a draft or an active instance
METHOD validateDates.
  READ ENTITIES OF z_i_travel IN LOCAL MODE
    ENTITY Travel FIELDS ( TravelId BeginDate EndDate )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_travels).

  LOOP AT lt_travels INTO DATA(ls_travel).
    " If draft and active need different handling:
    IF ls_travel-%is_draft = if_abap_behv=>mk-on.
      " This is a draft instance (inside Prepare)
      " Validation can be less strict (allow partial saves)
    ELSE.
      " This is an active instance (non-draft save)
      " Full validation
    ENDIF.
  ENDLOOP.
ENDMETHOD.
```

---

## 11. Draft + Composition (Parent-Child)

When a BO has a composition hierarchy, **every entity in the composition tree must have its own draft table**.
Draft actions are declared only on the **root entity** (lock master).

```abap
" Correct structure for Travel → Booking → BookingSupplements
managed implementation in class zbp_i_z_travel unique;
strict ( 2 );
with draft;

" ROOT entity
define behavior for Z_I_Travel alias Travel
  persistent table ztravel
  draft table ztravel_d
  lock master total etag LastChangedAt
  etag master LocalLastChangedAt
  authorization master ( global )
{
  ...
  draft action Edit;
  draft action Activate optimized;
  draft action Discard;
  draft action Resume;
  draft determine action Prepare {
    validation ( always ) validateMandatory;
    validation validateDates;
    validation Booking~validateFlight;       " ← child validation
  }
  association _Booking { create; with draft; }   " ← "with draft" required
  ...
}

" CHILD entity — lock/auth dependent on parent
define behavior for Z_I_Booking alias Booking
  persistent table zbooking
  draft table zbooking_d         " ← separate
  lock dependent by _Travel      " ← parent lock
  etag dependent by _Travel      " ← parent ETag
  authorization dependent by _Travel
{
  update;
  delete;
  validation validateFlight on save { create; field FlightDate; }
  association _BookingSuppl { create; with draft; }
  ...
}

" GRANDCHILD entity
define behavior for Z_I_BookingSuppl alias BookingSuppl
  persistent table zbookingsupp
  draft table zbookingsupp_d     " ← separate
  lock dependent by _Booking
  etag dependent by _Booking
  authorization dependent by _Booking
{
  update;
  delete;
  ...
}
```

> ⚠️ **Do not create a child directly** in a draft BO from an external consumer.
> Direct create operations on child instances (the BDL syntax is OK, but a short dump occurs at runtime).
> → Always create the child through the parent association: `CREATE BY \_Booking`.

---

## 12. Draft + Late Numbering

Late numbering works with draft-enabled BOs only if the draft table has the additional key field `DRAFTUUID` (raw 16).
Otherwise use **early numbering** or **managed numbering**.

```abap
" ✅ CORRECT for draft: managed numbering (the framework assigns the UUID automatically)
define behavior for Z_I_Travel alias Travel
  persistent table ztravel
  draft table ztravel_d
  lock master total etag LastChangedAt
{
  field ( numbering : managed, readonly ) TravelId;  " ← managed numbering
  ...
}

" ✅ CORRECT for draft: early numbering (assign the key in the create handler)
define behavior for Z_I_Travel alias Travel ... {
  field ( readonly ) TravelId;   " ← readonly, key set in the create handler

  " In the CREATE handler:
  " LOOP AT entities → assign TravelId from number range
  " Key available IMMEDIATELY → no late numbering needed
}

" ⚠️ late numbering with draft — the draft table needs the extra key field DRAFTUUID
" late numbering      " ← only with DRAFTUUID key in the draft table
" etag master LastChangedAt  " ← late numbering BDEF header
```

---

## 13. Draft + CDS Table Entity (ABAP 8.16+)

CDS Table Entities have no syntax that lets draft persistence be handled directly. You cannot use the `draft table` directive with a CDS Table Entity as the persistence. In addition, CDS Table Entities do not support extensions.

```abap
" ⚠️ Limitation (the RAP draft table must be a DDIC database table, per ABAP Keyword Documentation):
" CDS Table Entity as persistence → still needs a separate classic DDIC draft table

" ❌ This syntax does NOT exist:
define behavior for Z_I_Travel alias Travel
  persistent table ZTE_Travel          " ← CDS Table Entity (persistent table accepts it)
  draft cds entity ZTE_Travel_D        " ← does NOT exist

" ✅ WORKAROUND (still use a classic DDIC draft table):
define behavior for Z_I_Travel alias Travel
  persistent table ZTE_Travel          " ← CDS Table Entity as active persistence
  draft table ztravel_d                " ← classic DDIC table as draft table
  lock master total etag LastChangedAt
{
  ...
}
```

---

## 14. Draft Lock — Pessimistic vs Optimistic

```
PESSIMISTIC LOCK (exclusive draft lock):
  → When the user clicks Edit: the active record is locked
  → No one else can Edit at the same time
  → Lock timeout: 10 minutes of inactivity by default (verify; configurable)
  → After timeout: the lock expires, the draft remains, the user needs to Resume

OPTIMISTIC LOCK (Total ETag):
  → Detects conflicts on Resume after the lock expired
  → Compare Total ETag: draft (at creation) vs active (current)
  → Match → OK, Resume succeeds
  → Mismatch → Conflict, the user must reload
```

```abap
" Lock configuration in the BDEF:
lock master                   " ← pessimistic: exclusive lock per user
total etag LastChangedAt      " ← optimistic: ETag for conflict detection

" ❌ WRONG — missing total etag when using draft
define behavior for Z_I_Travel alias Travel
  draft table ztravel_d
  lock master                  " ← missing total etag → activation error
{
  ...
}

" ✅ CORRECT
define behavior for Z_I_Travel alias Travel
  draft table ztravel_d
  lock master total etag LastChangedAt   " ← mandatory for draft
{
  ...
}
```

---

## 15. Debug Patterns

### Problem: "Draft entry still exists after Activate"

```
Symptom: After the user clicks Save, the draft entry still exists in the draft table
Root cause: Validation failed → Activate is blocked → draft not deleted
Debug:
  1. Check the Fiori Network tab → POST request to Prepare:
     does the response contain "target" fields with error messages?
  2. Check: is the validation listed in Prepare?
  3. Check: does the validation fire on the right trigger (create/field)?
  4. SE16 → draft table → check whether the record is still there
```

### Problem: "Resume rejected — ETag mismatch"

```
Symptom: User reopens a draft after the lock expired → "Record changed by another user"
Root cause: The active record was changed after the draft was created
Debug:
  1. SE16 → draft table → field draftentitylastchangedatetime
  2. SE16 → active table → field last_changed_at
  3. Compare: was the active record modified after T(draft created)?
     YES → expected behavior
     NO  → the total etag field is not updated correctly when the active record is modified
Fix:
  → Make sure the total etag field (e.g. LastChangedAt) is updated
    in EVERY MODIFY operation on the active record
```

### Problem: "Validation not firing on draft Save"

```
Root causes (in order of checking):
  1. The validation is not in Prepare → add it
  2. The validation is not marked (always) → mandatory check is skipped if there are no changes
  3. Projection BDEF is missing "use action Prepare" → Prepare is not exposed
  4. Wrong trigger (field name, missing create) → see validation-trigger-guide.md
```

### SE16 / Draft Table Monitoring

```abap
" Check draft entries in the system:
" SE16 → table name = BDEF draft table name (e.g. ZTRAVEL_D)
" Important columns:
"   INPROCESSBYUSER     → user holding the lock
"   ENQUEUESTARTTIMESTAMP → lock start time
"   HASDRAFTENTITY      → 'X' = active record has a draft, ' ' = new entity
"   DRAFTENTITYOPERATIONCODE → 'C' = new draft (no active), 'U' = edit draft
```

---

## 16. Anti-Patterns

### ❌ AP-DFT-01: Missing `total etag` in a draft-enabled BO

```abap
" ❌ WRONG — compile/activation error
define behavior for Z_I_Travel alias Travel
  draft table ztravel_d
  lock master                     " ← missing total etag → ERROR
{
  draft action Edit; ...
}

" ✅ CORRECT
define behavior for Z_I_Travel alias Travel
  draft table ztravel_d
  lock master total etag LastChangedAt   " ← required
{
  ...
}
```

---

### ❌ AP-DFT-02: Child entity has no draft table

```abap
" ❌ WRONG — child is missing a draft table → runtime error on Edit
define behavior for Z_I_Booking alias Booking
  persistent table zbooking
  " draft table zbooking_d ← MISSING
  lock dependent by _Travel
{
  ...
}

" ✅ CORRECT
define behavior for Z_I_Booking alias Booking
  persistent table zbooking
  draft table zbooking_d      " ← required
  lock dependent by _Travel
{
  ...
}
```

---

### ❌ AP-DFT-03: Child association is missing `with draft`

```abap
" ❌ WRONG — child is not draft-enabled from parent
define behavior for Z_I_Travel alias Travel ... {
  association _Booking { create; }     " ← missing "with draft"
  draft action Edit; ...
}

" ✅ CORRECT
define behavior for Z_I_Travel alias Travel ... {
  association _Booking { create; with draft; }   " ← required
  draft action Edit; ...
}
```

---

### ❌ AP-DFT-04: Projection is missing `use draft` or `use action Prepare`

```abap
" ❌ WRONG
projection; strict ( 2 );
" use draft;  ← MISSING → draft does not work from the UI

define behavior for Z_C_Travel alias Travel {
  use create; use update; use delete;
  use action Edit; use action Activate;
  use action Discard; use action Resume;
  " use action Prepare; ← MISSING → validations do not show errors on Save
}

" ✅ CORRECT
projection; strict ( 2 );
use draft;   " ← required

define behavior for Z_C_Travel alias Travel {
  use create; use update; use delete;
  use action Edit;
  use action Activate;
  use action Discard;
  use action Resume;
  use action Prepare;   " ← required to expose validations
}
```

---

### ❌ AP-DFT-05: Late numbering with draft without DRAFTUUID key

```abap
" ❌ WRONG — late numbering with draft, but the draft table has no DRAFTUUID key field
managed with draft;
late numbering   " ← needs DRAFTUUID as additional key in the draft table

" ✅ CORRECT — use managed numbering or early numbering
managed with draft;
field ( numbering : managed, readonly ) TravelId;   " ← managed numbering: OK
```

---

### ❌ AP-DFT-06: Mandatory validation does not have `(always)` in Prepare

```abap
" ❌ WRONG — mandatory check is skipped when the user changes nothing
draft determine action Prepare {
  validation validateMandatory;   " ← skipped if no changes!
}

" ✅ CORRECT
draft determine action Prepare {
  validation ( always ) validateMandatory;   " ← always checked
}
```

---

### ❌ AP-DFT-07: Direct create child instance via EML (not via association)

```abap
" ❌ WRONG — compiles OK but runtime DUMP in draft-enabled BO
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Booking CREATE FIELDS ( ... )   " ← direct create child = DUMP
  WITH VALUE #( ... ).

" ✅ CORRECT — create via parent association
MODIFY ENTITIES OF z_i_travel IN LOCAL MODE
  ENTITY Travel CREATE BY \_Booking
  WITH VALUE #(
    ( %cid_ref = 'CID_TRAVEL_1'
      %target  = VALUE #( ( %cid = 'CID_BOOK_1' FlightDate = ... ) ) ) ).
```

---

## 17. Checklist — Draft Setup

```
BDEF INTERFACE:
[ ] "with draft;" in BDEF header
[ ] "draft table <name>" declared for ROOT entity
[ ] "draft table <name>" declared for EVERY child entity in the composition
[ ] "lock master total etag <field>" — total etag field is required
[ ] All 4 draft actions declared: Edit, Activate, Discard, Resume
[ ] "draft determine action Prepare" declared with validations/determinations
[ ] Mandatory validations use "(always)" in Prepare
[ ] Child entity validations use "Alias~method" syntax in Prepare
[ ] Child associations have the "with draft;" keyword

DRAFT TABLE:
[ ] Draft table fields = active table fields (exact match)
[ ] Draft table has "include SYCH_BDL_DRAFT_ADMIN_INC"
[ ] Field names use CDS alias names (not DB column names)
[ ] Quick Fix in ADT to generate draft table (recommended)

PROJECTION BDEF:
[ ] "use draft;" in projection header
[ ] "use etag" in entity definition
[ ] All 4 draft actions exposed: use action Edit/Activate/Discard/Resume
[ ] "use action Prepare;" exposed

NUMBERING:
[ ] Late numbering + draft: the draft table needs the DRAFTUUID key field
[ ] Use managed numbering or early numbering

TESTING:
[ ] Test Edit → modify → Save → verify active record updated
[ ] Test Edit → navigate away → Resume → verify ETag check
[ ] Test Edit → navigate away → another user modifies active → Resume → verify conflict
[ ] Test Discard → verify draft table empty
[ ] Test validation in Prepare fires correctly (mandatory + field-specific)
```

---

## 18. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — with draft | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_with_draft.htm | Syntax, rules, limitations |
| SAP Help — draft action | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_draft_action.htm | Edit/Activate/Discard/Resume detail |
| SAP Help — draft determine action Prepare extensible | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_draft_action_ext.htm | Prepare extensible, (always) keyword |
| SAP Help — Draft Database Table | https://help.sap.com/docs/abap-cloud/abap-rap/draft-database-table | Draft table structure, SYCH_BDL_DRAFT_ADMIN_INC |
| SAP Help — Adding Draft to Managed BO | https://help.sap.com/docs/abap-cloud/abap-rap/adding-draft-capabilities-to-managed-business-object | Step-by-step managed draft |
| SAP Learning — Understanding Draft | https://learning.sap.com/courses/building-transactional-apps-with-the-abap-restful-application-programming-model/understanding-the-draft-concept | Total ETag concept, ADT quick fix |
| SAP Community — Draft Actions detail | https://community.sap.com/t5/technology-blog-posts-by-members/rap-draft-actions/ba-p/13988688 | with additional implementation, projection |
| SAP Community — Customizing Draft Behavior | https://community.sap.com/t5/technology-blog-posts-by-members/abap-rap-customizing-draft-behavior-in-a-fiori-application/ba-p/13575424 | Edit with additional implementation pattern |
| SAP Community — Draft Table Guide | https://community.sap.com/t5/application-development-and-automation-blog-posts/understanding-and-using-draft-tables-in-sap-s-rap-model/ba-p/13882473 | Draft table structure, field explanations |
| Sachin Artani — Enabling Draft | https://sachinartani.com/blog/enabling-draft-in-a-rap-app | Full step-by-step managed draft guide |
| Sachin Artani — Draft on CDS Table Entity | https://sachinartani.com/blog/enabling-draft-in-app-on-cds-table-entity | CDS Table Entity + draft limitations (Feb 2026) |
| software-heroes.com — RAP Draft | https://software-heroes.com/en/blog/abap-rap-draft-en | Draft concepts, ETag, lock explained |
| ABAP Cheat Sheets — Draft Late Numbering | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/src/zcl_demo_abap_rap_draft_ln_m.clas.abap | Code sample: draft + managed numbering |