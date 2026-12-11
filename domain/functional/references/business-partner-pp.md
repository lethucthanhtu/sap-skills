# Business Partner, CVI and Production Planning

Read for: the business partner model, customer/vendor integration (CVI) and its link tables,
reading a customer or supplier through `BUT000`, the BP APIs, and the PP tables for planned
orders, production orders, BOMs, routings, reservations and MRP.

---

## 1. Business Partner vs Customer / Vendor

| Aspect | ECC 6.0 | S/4HANA |
|---|---|---|
| Leading object | customer (`KNA1`…) and vendor (`LFA1`…) | business partner (`BUT000`…) with roles |
| Maintenance | `XD01`/`XK01`, `FD01`/`FK01`, `VD01`/`MK01` | transaction `BP` |
| Customer / vendor tables | primary | still filled by CVI synchronization |
| CVI | optional | mandatory before and after conversion |

The customer (`KNA1`, `KNB1`, `KNVV`) and vendor (`LFA1`, `LFB1`, `LFM1`) tables remain and are
read by SD, MM and FI. In S/4HANA they are created through the BP roles and synchronized by CVI.

## 2. CVI Link Tables

| Table | Links |
|---|---|
| `CVI_CUST_LINK` | customer (`KUNNR`) ↔ business partner (`PARTNER_GUID`) |
| `CVI_VEND_LINK` | vendor (`LIFNR`) ↔ business partner (`PARTNER_GUID`) |
| `CVI_CUST_CT_LINK` / `CVI_VEND_CT_LINK` | customer/vendor contact person (`PARNR`) ↔ main BP (`PARTNER_GUID`) and contact-person BP (`PERSON_GUID`) |

`BUT000` carries both `PARTNER` (BP number) and `PARTNER_GUID`; join on the GUID.

```abap
" [Environment: S/4HANA on-premise] BP number for a customer
SELECT SINGLE b~partner
  FROM cvi_cust_link AS l
  INNER JOIN but000 AS b ON b~partner_guid = l~partner_guid
  WHERE l~customer = @customer
  INTO @DATA(bp_number).
```

Before conversion, every customer and vendor must have a link entry. Synchronization is set up
customer/vendor → BP before the conversion and BP → customer/vendor after it.

| Transaction | Use |
|---|---|
| `CVI_COCKPIT` | guides the CVI conversion: preparation, synchronization, status |
| `MDS_LOAD_COCKPIT` | mass synchronization of customers/vendors into business partners |
| `MDS_PPO2` | post-processing of synchronization errors |
| `BP` | business partner maintenance |

## 3. Business Partner Tables

| Table | Content |
|---|---|
| `BUT000` | central data (category, name, grouping) |
| `BUT020` / `BUT021_FS` | addresses (`BUT020`) and address usages (`BUT021_FS`) |
| `ADRC` | address data (shared address management) |
| `BUT100` | BP roles |
| `BUT0ID` | identification numbers |
| `BUT050` | BP relationships, e.g. contact person |
| `DFKKBPTAXNUM` | tax numbers |

## 4. BP Interfaces

| Need | ECC / S/4HANA on-premise | S/4HANA Cloud / ABAP Cloud |
|---|---|---|
| Create / change BP with customer/vendor data | `CL_MD_BP_MAINTAIN` (CVI-aware) or BP BAPIs `BAPI_BUPA_*` (BP part only) | Business Partner API (`API_BUSINESS_PARTNER`, OData V2) — verify state and V4 successor on api.sap.com |
| Read BP | tables above | `I_BusinessPartner`, `I_Customer`, `I_Supplier` |
| Governed creation with approval | SAP MDG change request | see `domain/mdg/DOMAIN.md` |

Do not create customers with `BAPI_CUSTOMER_CREATEFROMDATA1` in S/4HANA — it bypasses the BP
(verify for your release).

## 5. Production Planning Tables

| Object | Tables |
|---|---|
| Planned order | `PLAF` |
| Production order | `AUFK` (order master), `AFKO` (header), `AFPO` (item), `AFVC`/`AFVV` (operations) |
| Reservations / dependent requirements | `RESB` |
| Bill of material | `MAST` (material ↔ BOM), `STKO` (header), `STPO` (item) |
| Routing | `PLKO` (header), `PLPO` (operations), `MAPL` (material ↔ routing) |
| Work center | `CRHD` |
| Confirmations | `AFRU` |
| MRP results | computed; MRP list `MDKP`/`MDTB` in ECC; MRP Live does not write MRP lists |

These tables keep their names in S/4HANA. Changes are in the process:

- MRP Live (`MD01N`) runs MRP in HANA; classic MRP (`MD01`/`MD02`/`MD03`) is still
  available; classic MRP lists are compatibility scope (SAP Note 2269324).
- Embedded PP/DS is part of S/4HANA (licensing applies, verify).
- MRP areas replace MRP at storage-location level (not available in S/4HANA).

## 6. PP Interfaces

| Need | ECC / S/4HANA on-premise | Cloud |
|---|---|---|
| Create production order | `BAPI_PRODORD_CREATE` | released RAP BO `I_ProductionOrderTP` |
| Confirm operation | `BAPI_PRODORDCONF_CREATE_TT` | released RAP BO `I_ProductionOrdConfirmationTP` |
| Planned order | `BAPI_PLANNEDORDER_CREATE` | released RAP BO `I_PlannedOrderTP` |
