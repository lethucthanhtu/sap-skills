# RAP — Standard BO Extension (Developer Extensibility)

Complete guide to extending SAP standard RAP Business Objects:
adding custom fields, validations, determinations, actions, and child nodes —
upgrade-stable, without modifying standard code.

> **Read this file when:** you need to extend a standard app (e.g. Purchase Requisition, Sales Order,
> Reservation), add a custom ZZ field to an SAP standard BO, add a validation/action
> to a released BDEF, or have questions about C0/C1 release, `extend behavior for`, `extension using interface`.

---

## Table of Contents

1. [Extensibility Types — Overview](#1-extensibility-types--overview)
2. [Decision Matrix — Which Extension Type?](#2-decision-matrix--which-extension-type)
3. [Prerequisites — Checks Before You Start](#3-prerequisites--checks-before-you-start)
4. [Environment Availability](#4-environment-availability)
5. [Step-by-Step: Field Extension (add a custom field)](#5-step-by-step-field-extension-add-a-custom-field)
6. [Step-by-Step: Behavior Extension (validation/determination)](#6-step-by-step-behavior-extension-validationdetermination)
7. [Step-by-Step: Action Extension (add a custom action)](#7-step-by-step-action-extension-add-a-custom-action)
8. [Step-by-Step: Node Extension (add a child entity)](#8-step-by-step-node-extension-add-a-child-entity)
9. [BAdI Extension Pattern (alternative)](#9-badi-extension-pattern-alternative)
10. [EML in Extension — Read/Modify standard BO](#10-eml-in-extension--readmodify-standard-bo)
11. [Package Setup for Developer Extensibility](#11-package-setup-for-developer-extensibility)
12. [Anti-Patterns](#12-anti-patterns)
13. [Checklist Before Go-Live](#13-checklist-before-go-live)
14. [Sources](#14-sources)

---

## 1. Extensibility Types — Overview

SAP RAP provides 3 main types of developer extensibility:

```
┌─────────────────────────────────────────────────────────────────────┐
│  TYPE 1: FIELD EXTENSIBILITY                                         │
│  Add custom fields (ZZ prefix) to a standard BO entity              │
│  Objects: Append Structure → Extend CDS View → Extend BDEF          │
│  Keyword: "extend view entity", "extend behavior for"               │
├─────────────────────────────────────────────────────────────────────┤
│  TYPE 2: BEHAVIOR EXTENSIBILITY                                      │
│  Add validations, determinations, additional save to a standard BO  │
│  Objects: BDEF Extension (extension ... using interface ...)         │
│  Keyword: "extension using interface", "extend behavior for"        │
├─────────────────────────────────────────────────────────────────────┤
│  TYPE 3: NODE EXTENSIBILITY                                          │
│  Add a new child entity to the BO composition hierarchy             │
│  Objects: New DB table + CDS + BDEF Extension with "define behavior"│
│  Keyword: "define behavior for ExtNode ... dependent"               │
└─────────────────────────────────────────────────────────────────────┘

IN ADDITION: BAdI Extension — inject custom logic into a released BAdI point
  Simpler, no CDS/BDEF extension needed
  Use when the SAP standard BO already exposes a BAdI definition
```

**Related release contracts:**

| Contract | Meaning | What the developer does |
|---|---|---|
| **C0** | SAP enables extensibility — the BO CAN be extended | This is the necessary condition. Check the `extensible` keyword in the BDEF |
| **C1** | Released for use — customers can CALL this object | Factory class, interface → must be C1 to use in Tier-1 |
| **C0 + C1** | Both — can be extended and can be called | Standard released RAP BOs usually have both |

---

## 2. Decision Matrix — Which Extension Type?

```
What do you want to do?
│
├── Add a custom data field to a standard entity (e.g. ZZ_REGION to Sales Order)
│   └── → TYPE 1: Field Extension (Section 5)
│
├── Add a validation / determination to a standard BO
│   ├── Does the standard BDEF have the "extensible" keyword + "with validations on save"?
│   │   └── YES → TYPE 2: Behavior Extension (Section 6)
│   └── Standard BO expose BAdI definition?
│       └── YES → BAdI Extension (Section 9) ← simpler
│
├── Add a custom action / button to a standard Fiori app
│   ├── Does the standard BDEF have "extensible" + action extension allowed?
│   │   └── YES → TYPE 2: Action Extension (Section 7)
│   └── No → Only UI Adaptation (Key User Extensibility) or a custom app
│
└── Add a new child entity to a standard BO (e.g. add Attachment to PR)
    ├── Does the standard BDEF have "node extensibility" enabled?
    │   └── YES → TYPE 3: Node Extension (Section 8)
    └── No → Cannot extend, a custom standalone BO is needed
```

---

## 3. Prerequisites — Checks Before You Start

### Step 1: Check extensibility in Fiori Apps Library

```
1. Open https://fioriappslibrary.hana.ondemand.com
2. Search by App ID or App Name (e.g. "F2284" = Manage Purchase Requisitions)
3. Select the correct release (e.g. S/4HANA 2023 On-Premise)
4. Open tab: Implementation Information → Extensibility
5. Check sections:
   - "Customer Fields and Logic" → Key User Extensibility is available
   - "Developer Extensibility" → Developer Extensibility is available
     → If present: lists the allowed extension types
```

### Step 2: Check BDEF in ADT

```
1. ADT → Ctrl+Shift+A → find the BDEF (filter: type:bdef api:released)
   e.g. I_PurchaseRequisitionTP, R_SalesOrderTP, I_ReservationDocumentTP
2. Open the BDEF → check the header:
```

```abap
" ✅ BDEF extensible — can be extended
managed; strict ( 2 ); extensible {
  with validations on save;       " ← validation extension allowed
  with determinations on modify;  " ← determination on modify allowed
  with determinations on save;    " ← determination on save allowed
  with additional save;           " ← additional save allowed
}
define behavior for I_PurchaseRequisitionTP alias PurchaseRequisition
  extensible {                    " ← entity-level extensible
    field (readonly) PurchaseRequisition;
    ...
  }

" ❌ BDEF not extensible — cannot be extended with a BDEF extension
managed; strict ( 2 );           " ← no extensible keyword
define behavior for I_SomeBO ... {
  ...
}
```

### Step 3: Check DB table extension category

```
1. SE11 → find the DB table of the standard BO (e.g. EBAN for PR items)
2. Technical Settings → Enhancement Category (verify menu path)
   → "Can Be Enhanced (Deep)" or "Can Be Enhanced (Character-Like Fields)"
   → If "Cannot Be Enhanced" → fields cannot be added
3. Check whether Include Structure EBAN_INCL exists (required for append)
```

---

## 4. Environment Availability

| Feature | ECC | S/4HANA On-Prem 2020/2021 | S/4HANA On-Prem 2022+ | S/4HANA Cloud Private | S/4HANA Cloud Public |
|---|---|---|---|---|---|
| Field Extensibility (ZZ fields) | ✅ (classic) | Limited | ✅ | ✅ | ✅ |
| Behavior Extension (BDEF ext) | ❌ | ❌ | ✅ (ABAP 7.57+) | ✅ | ✅ |
| Node Extension | ❌ | ❌ | ✅ | ✅ | ✅ |
| BAdI Extension | ✅ (classic BAdI) | ✅ | ✅ | ✅ | ✅ |
| C0 Developer Extensibility | ❌ | ❌ | ✅ | ✅ | ✅ |

> Source: https://community.sap.com/t5/technology-q-a/extend-standard-s4hana-app-using-rap-bo-extension/qaq-p/12670571
> **RAP BO Behavior Extension is only available from S/4HANA On-Premise 2022 (ABAP 7.57) (verify).**

---

## 5. Step-by-Step: Field Extension (add a custom field)

**Use case:** Add field ZZ_CUSTOM_REGION to the Purchase Requisition Item entity.

### Step 1: Extend DB table (Append Structure)

```abap
" Create the Append Structure in ADT or SE11
@EndUserText.label : 'PR item extension'
@AbapCatalog.enhancement.category : #EXTENSIBLE_CHARACTER_NUMERIC
extend type eban with zs_pr_item_ext {
  " Custom field with ZZ prefix (mandatory for standard extension)
  zz_custom_region : land1;          " ← use a standard domain if available
  zz_risk_level    : /dmo/risk_level;
}
```

> ⚠️ **ZZ prefix convention**: SAP recommends using `ZZ_` for extension fields in standard objects.
> Your fields will automatically be present in the DB table after activation.

### Step 2: Extend CDS Interface View

```cds
// Extend standard interface CDS view
// Target: same name as the standard interface view (not the projection)
extend view entity I_PurchaseReqnItemTP with ZX_I_PR_ITEM_EXT {
  // Map DB extension field → CDS field name
  Eban.zz_custom_region as ZzCustomRegion,
  Eban.zz_risk_level    as ZzRiskLevel
}
```

> ℹ️ `extend view entity` (not `extend view`) — used for CDS View Entities (RAP).
> Extension file name: the prefix `ZX_` is commonly used to distinguish it.

### Step 3: Extend BDEF (field characteristics)

```abap
" BDEF Extension file (New → Other → BDEF Extension in ADT)
extension using interface I_PurchaseRequisitionTP    " ← released BDEF (root). The item is a child entity of this BDEF: CDS view I_PurchaseReqnItemTP, alias PurchaseRequisitionItem
  implementation in class zbp_x_i_pr_item unique;

extend behavior for PurchaseRequisitionItem {
  " Declare the new field in the behavior extension
  field ( mandatory : create ) ZzCustomRegion;   " ← mandatory on create
  field ( readonly )           ZzRiskLevel;      " ← read-only

  " Mapping extension fields (if the DB field name differs from the CDS field name)
  mapping for EBAN extensible corresponding   " (verify keyword order)
  {
    ZzCustomRegion = zz_custom_region;
    ZzRiskLevel    = zz_risk_level;
  }
}
```

### Step 4: Metadata Extension (display on Fiori)

```cds
// Extend the metadata extension so the field appears on the UI
@Metadata.layer: #CUSTOMER
annotate view I_PurchaseReqnItemTP with {   // (verify: annotate entity vs view; MDE target is usually the projection)
  @UI: {
    lineItem:       [{ position: 200, importance: #HIGH }],
    identification: [{ position: 200 }],
    selectionField: [{ position: 200 }]
  }
  @EndUserText.label: 'Region'
  ZzCustomRegion;

  @UI.hidden: true
  ZzRiskLevel;
}
```

---

## 6. Step-by-Step: Behavior Extension (validation/determination)

**Use case:** Add a validation that checks `ZzCustomRegion` when saving a Purchase Requisition.

### BDEF Extension — declare the validation

```abap
" Prerequisite: Standard BDEF must have "with validations on save" in the header
" (checked in Step 3 above)

extension using interface I_PurchaseRequisitionTP
  implementation in class zbp_x_i_pr_item unique;

" Extend in the SAME BDEF extension file as the field extension (or create a separate one)
extend behavior for PurchaseRequisitionItem {

  " Add validation
  validation validateCustomRegion on save {
    field ZzCustomRegion;    " ← fires when ZzCustomRegion changes
    create;                  " ← and on create
  }

  " Add determination (if needed)
  determination setDefaultRegion on modify {
    create;                  " ← fires on create
  }
}
```

> ⚠️ **Projection extension**: A validation declared in the interface extension is automatically available in the projection.
> No need to declare it again in the projection BDEF extension —
> but check whether the projection has the `extensible` keyword so that Fiori picks it up.

### Behavior Implementation Class

```abap
" Extension implementation class
" (not the standard behavior pool — this is your own class)
CLASS zbp_x_i_pr_item DEFINITION
  PUBLIC ABSTRACT FINAL
  FOR BEHAVIOR OF i_purchaserequisitiontp.
ENDCLASS.

CLASS zbp_x_i_pr_item IMPLEMENTATION.
ENDCLASS.

" Local handler
CLASS lhc_purchaserequisitionitem DEFINITION
  INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS:
      validateCustomRegion FOR VALIDATE ON SAVE
        IMPORTING keys FOR PurchaseRequisitionItem~validateCustomRegion,

      setDefaultRegion FOR DETERMINE ON MODIFY
        IMPORTING keys FOR PurchaseRequisitionItem~setDefaultRegion.
ENDCLASS.

CLASS lhc_purchaserequisitionitem IMPLEMENTATION.

  METHOD validateCustomRegion.
    " ✅ READ standard BO IN LOCAL MODE — same pattern as custom BO
    READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisitionItem
      FIELDS ( PurchaseRequisitionItem ZzCustomRegion )
      WITH CORRESPONDING #( keys )
      RESULT DATA(lt_items)
      FAILED DATA(read_failed).

    LOOP AT lt_items INTO DATA(ls_item).
      " Clear state area
      APPEND VALUE #(
        %tky        = ls_item-%tky
        %state_area = 'Z_VALIDATE_REGION'
      ) TO reported-purchaserequisitionitem.

      " Validate custom field
      IF ls_item-ZzCustomRegion IS INITIAL.
        APPEND VALUE #( %tky = ls_item-%tky ) TO failed-purchaserequisitionitem.
        APPEND VALUE #(
          %tky               = ls_item-%tky
          %state_area        = 'Z_VALIDATE_REGION'
          %element-ZzCustomRegion = if_abap_behv=>mk-on
          %msg = new_message_with_text(
            severity = if_abap_behv_message=>severity-error
            text     = 'Custom Region is required for procurement items' )
        ) TO reported-purchaserequisitionitem.
      ELSE.
        " Check region exists in Z-table
        SELECT SINGLE FROM zregion_config
          FIELDS region_id
          WHERE region_id = @ls_item-ZzCustomRegion
          INTO @DATA(lv_region).
        IF sy-subrc <> 0.
          APPEND VALUE #( %tky = ls_item-%tky ) TO failed-purchaserequisitionitem.
          APPEND VALUE #(
            %tky               = ls_item-%tky
            %state_area        = 'Z_VALIDATE_REGION'
            %element-ZzCustomRegion = if_abap_behv=>mk-on
            %msg = new_message_with_text(
              severity = if_abap_behv_message=>severity-error
              text     = |Region { ls_item-ZzCustomRegion } does not exist| )
          ) TO reported-purchaserequisitionitem.
        ENDIF.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.

  METHOD setDefaultRegion.
    READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisitionItem
      FIELDS ( PurchaseRequisitionItem Plant ZzCustomRegion )
      WITH CORRESPONDING #( keys )
      RESULT DATA(lt_items).

    " Set default region based on Plant if not filled
    DATA lt_update TYPE TABLE FOR UPDATE i_purchaserequisitiontp\PurchaseRequisitionItem.
    LOOP AT lt_items INTO DATA(ls_item).
      CHECK ls_item-ZzCustomRegion IS INITIAL.
      " Derive region from plant
      SELECT SINGLE zz_region FROM t001w   " (verify: zz_region is a custom append field, not standard T001W)
        WHERE werks = @ls_item-Plant
        INTO @DATA(lv_default_region).
      IF sy-subrc = 0.
        APPEND VALUE #(
          %tky           = ls_item-%tky
          ZzCustomRegion = lv_default_region
        ) TO lt_update.
      ENDIF.
    ENDLOOP.

    CHECK lt_update IS NOT INITIAL.
    MODIFY ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisitionItem
      UPDATE FIELDS ( ZzCustomRegion )
      WITH lt_update
      REPORTED DATA(reported_inner).
    reported = CORRESPONDING #( DEEP reported_inner ).
  ENDMETHOD.

ENDCLASS.
```

### Adding to Prepare (draft-enabled standard BOs)

```abap
" If the standard BO is draft-enabled and the Prepare action is 'extensible':
" extension validations/determinations are NOT added to Prepare automatically —
" list them explicitly in the extension BDEF:
"   extend draft determine action Prepare { validation zz_checkX; }
" This is only allowed IF the standard BDEF has:
"   draft determine action Prepare extensible { ... }
" (ABAP keyword docs: ABENBDL_DRAFT_ACTION_EXT)
"
" ⚠️ Verify in the standard BDEF — if Prepare is not extensible →
"    your validation will NOT fire when the user presses Save in the draft app
```

---

## 7. Step-by-Step: Action Extension (add a custom action)

**Use case:** Add the action "Approve Custom" to Purchase Requisition.

```abap
" Prerequisite: The standard BDEF entity body must have the "extensible" keyword
" Verify: define behavior for I_PurchaseRequisitionTP ... extensible { ... }

extension using interface I_PurchaseRequisitionTP
  implementation in class zbp_x_i_purchasereq unique;

extend behavior for PurchaseRequisition {
  " Action returns $self (the current instance after the action)
  action approveCustom result [1] $self;

  " Or an action with a parameter
  action rejectWithReason
    parameter ZS_PurchaseReq_RejectParam   " ← Z-structure for parameters
    result [1] $self;
}
```

```abap
" Implementation
CLASS lhc_purchasereq DEFINITION
  INHERITING FROM cl_abap_behavior_handler.
  PRIVATE SECTION.
    METHODS:
      approveCustom FOR MODIFY
        IMPORTING keys FOR ACTION i_purchaserequisitiontp~approveCustom RESULT result,

      rejectWithReason FOR MODIFY
        IMPORTING keys FOR ACTION i_purchaserequisitiontp~rejectWithReason RESULT result.
ENDCLASS.

CLASS lhc_purchasereq IMPLEMENTATION.

  METHOD approveCustom.
    " Read current state
    READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisition
      FIELDS ( PurchaseRequisition PurchaseRequisitionType ZzApprovalStatus )
      WITH CORRESPONDING #( keys )
      RESULT DATA(lt_prs).

    " Update custom approval status field
    MODIFY ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisition
      UPDATE FIELDS ( ZzApprovalStatus )
      WITH VALUE #( FOR pr IN lt_prs
                    ( %tky           = pr-%tky
                      ZzApprovalStatus = 'A' ) )   " A = Approved
      REPORTED DATA(reported_mod).
    reported = CORRESPONDING #( DEEP reported_mod ).

    " Build result
    READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
      ENTITY PurchaseRequisition ALL FIELDS
      WITH CORRESPONDING #( keys )
      RESULT DATA(lt_result).

    result = VALUE #( FOR r IN lt_result
                      ( %tky = r-%tky %param = r ) ).
  ENDMETHOD.

  METHOD rejectWithReason.
    LOOP AT keys INTO DATA(ls_key).
      DATA(lv_reason) = ls_key-%param-RejectionReason.
      " ... custom reject logic ...
    ENDLOOP.
  ENDMETHOD.

ENDCLASS.
```

---

## 8. Step-by-Step: Node Extension (add a child entity)

**Use case:** Add an Attachment entity to Purchase Requisition.

> ⚠️ **Node Extension is the most complex** — the standard BO must allow node extensibility.
> Check in the standard BDEF: entity body `extensible` + association target extensible.

### Create DB table + CDS + BDEF for the extension node

```abap
" Step 1: Create the DB table for the new child entity
@EndUserText.label: 'PR Item Attachment'
define table zpritm_attach {
  key client     : abap.clnt not null;
  key pr_number  : banfn not null;    " FK to parent PR (BANFN; EBELN would be the PO number)
  key pr_item    : bnfpo not null;    " FK to PR item (BNFPO) — the EBAN key is BANFN + BNFPO
  key attach_id  : sysuuid_x16 not null;
  file_name      : string;
  mime_type      : string;
  content        : rawstring;
  @Semantics.systemDateTime.lastChangedAt: true
  last_changed   : utclong;
}
```

```cds
// Step 2: CDS View Entity for the child node
define view entity ZI_PrItemAttachment
  as select from zpritm_attach
{
  key pr_number   as PurchaseRequisition,
  key pr_item     as PurchaseRequisitionItem,
  key attach_id   as AttachId,
      file_name   as FileName,
      mime_type   as MimeType,
      last_changed as LastChanged
}
```

```abap
" Step 3: BDEF Extension — define new child node + behavior-enable association
extension using interface I_PurchaseRequisitionTP
  implementation in class zbp_x_i_pritem_node unique;

" Extend parent to add association to new child
extend behavior for PurchaseRequisitionItem {
  " Behavior-enable association to new child node
  association _ZAttachments { create; with draft; }
}

" Define behavior for the new child entity
define behavior for ZI_PrItemAttachment alias PrAttachment
  persistent table zpritm_attach
  draft table zpritm_attach_d      " ← if parent is draft-enabled
  lock dependent by _PurchaseRequisitionItem
  authorization dependent by _PurchaseRequisitionItem
  etag dependent by _PurchaseRequisitionItem
{
  field ( readonly ) PurchaseRequisition, PurchaseRequisitionItem, AttachId;
  field ( mandatory ) FileName, MimeType;

  update;
  delete;

  " No create here — created via parent association _ZAttachments
}
```

---

## 9. BAdI Extension Pattern (alternative)

When the standard BO exposes a BAdI definition — **this is the simplest approach**, no BDEF extension needed.

```abap
" Step 1: Find the BAdI in ADT
" Ctrl+Shift+A → search "BADI_*" or see the documentation of the standard app
" e.g. <BAdI name: placeholder, look it up in the released-objects list of the app>

" Step 2: Create the BAdI Implementation
CLASS zcl_badi_pr_validation DEFINITION
  PUBLIC FINAL
  CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES zbadi_pr_item_validation.   " ← the BAdI interface
ENDCLASS.

CLASS zcl_badi_pr_validation IMPLEMENTATION.

  METHOD zbadi_pr_item_validation~validate.
    " BAdI method parameters depend on BAdI definition
    " Typically receives entity data and returns failed/reported
    LOOP AT it_pr_items INTO DATA(ls_item).
      IF ls_item-ZzCustomRegion IS INITIAL.
        APPEND VALUE #(
          purchase_req_item = ls_item-PurchaseRequisitionItem
          message           = 'Region required'
          severity          = 'E'
        ) TO et_messages.
      ENDIF.
    ENDLOOP.
  ENDMETHOD.

ENDCLASS.

" Step 3: Register BAdI implementation in Enhancement Spot
" ADT → Enhancement Spot of the BAdI → New Implementation → assign the class above
```

---

## 10. EML in Extension — Read/Modify standard BO

In an extension, use EML with the **name of the standard interface BO** — not the name of a custom view.

```abap
" ✅ CORRECT — use the standard BO name in EML
READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE   " ← standard BO interface name
  ENTITY PurchaseRequisitionItem
  FIELDS ( PurchaseRequisitionItem Plant ZzCustomRegion )
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_items).

" ✅ CORRECT — MODIFY standard BO IN LOCAL MODE
MODIFY ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
  ENTITY PurchaseRequisitionItem
  UPDATE FIELDS ( ZzCustomRegion )
  WITH VALUE #( ( %tky = ls_item-%tky ZzCustomRegion = 'EU' ) )
  REPORTED DATA(reported).

" ❌ WRONG — do not use the custom extension view name
READ ENTITIES OF zx_i_pr_item_ext IN LOCAL MODE ...   " ← extension view, not a BO
```

### Reading a child entity of a standard BO

```abap
" Read Schedule Lines of a PR Item (child entity of the standard BO)
READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
  ENTITY PurchaseRequisitionItem
  BY \_ScheduleLine                " ← standard association name (see BDEF)
  FIELDS ( ScheduleLine DeliveryDate OrderQuantity )
  WITH CORRESPONDING #( keys )
  RESULT DATA(lt_schedule_lines).
```

### EML with %tky in an extension (draft-enabled standard BO)

```abap
" Standard BO is draft-enabled → always use %tky (not %key)
MODIFY ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
  ENTITY PurchaseRequisitionItem
  UPDATE FIELDS ( ZzCustomRegion )
  WITH VALUE #( FOR key IN keys
                ( %tky           = key-%tky   " ← %tky includes %is_draft
                  ZzCustomRegion = lv_region ) )
  REPORTED DATA(reported).
```

---

## 11. Package Setup for Developer Extensibility

On On-Premise S/4HANA, a separate package is needed for extension objects:

```
Recommended package structure:
│
├── ZEXT_SOFT_COMP          ← Software Component (product-level)
│   └── ZEXT_MAIN_PKG       ← Main package (structure package)
│       ├── ZEXT_DATA_PKG   ← DB tables, structures (Data tier)
│       ├── ZEXT_CDS_PKG    ← CDS Views, Metadata Extensions (CDS tier)
│       ├── ZEXT_BEH_PKG    ← BDEF Extensions, Implementation Classes (Behavior tier)
│       └── ZEXT_SRV_PKG    ← Service definitions (Service tier)
```

```
Package properties for extension objects:
  - Package Type: Development Package
  - Application Component: matching the standard BO (e.g. MM-PUR for PR)
  - Software Component: Z_CUST or a custom software component

⚠️ Do NOT create extension objects in $TMP (local workbench) —
   Extension objects must be transportable to reach Production.
```

---

## 12. Anti-Patterns

### ❌ AP-EXT-01: Modify standard BDEF/CDS directly

```
" ❌ NEVER modify SAP standard objects directly
" SE80/ADT → open I_PurchaseRequisitionTP → Add validation → WRONG

" ✅ CORRECT: Create a separate BDEF Extension
extension using interface I_PurchaseRequisitionTP
  implementation in class zbp_x_my_ext unique;
extend behavior for PurchaseRequisition { ... }
```

---

### ❌ AP-EXT-02: Extending when the standard BDEF has no `extensible`

```abap
" Situation: Standard BDEF has no extensible keyword
" ❌ WRONG — creating a BDEF extension but the standard BDEF does not allow it
extension using interface I_SomeNonExtensibleBO ...
extend behavior for SomeEntity {
  validation myValidation on save { create; }   " ← activation error!
}

" ✅ CORRECT — check before you start (Section 3)
" If not extensible → consider a BAdI if available, or
" contact SAP to request extensibility enablement
```

---

### ❌ AP-EXT-03: Using SELECT instead of READ ENTITIES in extension validation

```abap
" ❌ WRONG — SELECT does not see buffer changes
METHOD validateCustomRegion.
  LOOP AT keys INTO DATA(ls_key).
    SELECT SINGLE zz_custom_region FROM eban
      WHERE banfn = @ls_key-PurchaseRequisition
      INTO @DATA(lv_region).
    " ls_region may be stale!
  ENDLOOP.
ENDMETHOD.

" ✅ CORRECT
METHOD validateCustomRegion.
  READ ENTITIES OF i_purchaserequisitiontp IN LOCAL MODE
    ENTITY PurchaseRequisitionItem
    FIELDS ( ZzCustomRegion )
    WITH CORRESPONDING #( keys )
    RESULT DATA(lt_items).
  " lt_items reflects the buffer state
ENDMETHOD.
```

---

### ❌ AP-EXT-04: Using the wrong BO name in EML

```abap
" ❌ WRONG — the extension view name is not the BO transactional interface
READ ENTITIES OF zx_i_pr_item_ext ...     " ← extension view
MODIFY ENTITIES OF z_my_ext_view ...      " ← custom view

" ✅ CORRECT — use the standard interface BO name
READ ENTITIES OF i_purchaserequisitiontp ...  " ← standard BO
```

---

### ❌ AP-EXT-05: Extension objects in $TMP package

```
" ❌ WRONG
Package: $TMP (local workbench)
→ Not transportable → lost after a system refresh → will not exist in Production!

" ✅ CORRECT
Package: ZEXT_BEH_PKG (custom development package)
→ Transportable via CTS → available in QA and Production
```

---

### ❌ AP-EXT-06: Adding a validation but not having it in Prepare

```abap
" Situation: Standard BO is draft-enabled

" ❌ WRONG — validation extension is declared but the standard Prepare
" is not extensible → the validation does not fire when the user presses Save
extend behavior for PurchaseRequisitionItem {
  validation validateCustomRegion on save { create; field ZzCustomRegion; }
}
" → check standard BDEF: draft determine action Prepare extensible { ... }
" → if there is NO extensible in Prepare → the validation does not fire on save!

" ✅ VERIFY: Does the standard BDEF Prepare have extensible?
" draft determine action Prepare extensible {   " ← must have extensible
"   validation validateSomething;
" }
" If not → report an issue / SAP Note / BAdI alternative
```

---

## 13. Checklist Before Go-Live

```
PRE-DEVELOPMENT:
[ ] Fiori Apps Library → confirm extensibility type supported
[ ] Standard BDEF: keyword "extensible" present in the header AND entity body
[ ] "with validations on save" / "with determinations on modify" present if needed
[ ] DB table enhancement category: "Can Be Enhanced"
[ ] Environment: S/4HANA On-Prem 2022+ or Cloud (ABAP 7.57+)
[ ] Package structure: transportable packages set up, do NOT use $TMP

DEVELOPMENT:
[ ] Append Structure: ZZ prefix for all custom fields
[ ] extend view entity (not extend view): use the correct syntax
[ ] BDEF Extension: "extension using interface" (not "extend behavior" standalone)
[ ] Implementation class: inherits from cl_abap_behavior_handler
[ ] EML uses the standard BO name (I_*TP), not the extension view name
[ ] READ ENTITIES IN LOCAL MODE in validation (no SELECT from DB)
[ ] %tky used in EML (not %key) if the BO is draft-enabled
[ ] %state_area unique per validation method
[ ] Metadata Extension: @Metadata.layer: #CUSTOMER (not #CORE)

TESTING:
[ ] Test from the standard Fiori app (not a direct OData call) — via the projection
[ ] Test CREATE + UPDATE + DELETE for validation behavior
[ ] Test draft: Prepare fires validation when the user presses Save
[ ] Transport: extension objects are in the correct transport request
[ ] Regression: standard BO behavior is not affected
```

---

## 14. Sources

| Source | URL | Content |
|---|---|---|
| SAP Help — RAP Extensibility Overview | https://help.sap.com/docs/abap-cloud/abap-rap/extend | Official overview, all extension types |
| SAP Help — BDEF Extension Syntax | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_define_beh_extend.htm | Extension entity behavior definition |
| SAP Help — Extensibility Enabling (Base) | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/ABENBDL_EXT_ENABL_EXT_BASE.html | `extensible` keyword, with validations/determinations |
| SAP Community — C0 Dev Extensibility BDEF | https://community.sap.com/t5/technology-blog-posts-by-sap/c0-developer-extensibility-for-cds-behavior-definitions/ba-p/13530605 | C0 extensibility for BDEFs (by SAP) |
| SAP Community — Behavior Extension example | https://community.sap.com/t5/technology-blog-posts-by-members/behavior-extension-an-example-of-developer-extensibility/ba-p/13573867 | Real example: I_ReservationDocumentTP extension |
| SAP Community — RAP Extension basic | https://community.sap.com/t5/application-development-and-automation-blog-posts/rap-extension-for-manage-scenario-in-sap-abap/ba-p/13986068 | Field + behavior extension step-by-step |
| SAP Community — RAP Extension advanced | https://community.sap.com/t5/application-development-and-automation-blog-posts/rap-extension-advance-level-for-manage-scenario-in-sap-abap/ba-p/14049827 | Node extension, advanced patterns |
| SAP Community — RAP Validation Extension guide | https://community.sap.com/t5/technology-blog-posts-by-members/rap-validation-extension-in-sap-step-by-step-guide/ba-p/14370511 | Step-by-step validation extension (Apr 2026) |
| SAP Community — Extend standard S/4 app | https://community.sap.com/t5/technology-q-a/extend-standard-s4hana-app-using-rap-bo-extension/qaq-p/12670571 | Version availability (2022+ On-Prem) |
| Sachin Artani — Check extensibility options | https://sachinartani.com/blog/check-extensibility-options-for-standard-rap-app | Fiori Apps Library + BDEF check guide |
| SAP Fiori Apps Library | https://fioriappslibrary.hana.ondemand.com | Check extensibility options per app |
| SAP Help — determine action extensible | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/abenbdl_determine_action.htm | Prepare extensible, draft determine action |