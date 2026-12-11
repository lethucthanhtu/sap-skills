# MM — Inventory, Purchasing and Invoice Verification

Read for: `MATDOC` vs `MKPF`/`MSEG`, the `NSDM_*` compatibility views, stock tables, material
master, purchasing (`EBAN`, `EKKO`, `EKPO`, `EKBE`), logistics invoice verification, and the
APIs for goods movements and purchase orders.

---

## 1. ECC vs S/4HANA at a Glance

| Data | ECC 6.0 | S/4HANA on-premise |
|---|---|---|
| Material document header / item | `MKPF` / `MSEG` | `MATDOC` (one denormalized table) |
| Old names | — | compatibility views: `MKPF` → `NSDM_V_MKPF`, `MSEG` → `NSDM_V_MSEG` |
| Stock per storage location / batch / special stock | `MARD`, `MCHB`, `MSKA`, … (stored quantities) | master data still in these tables; stock quantities derived from `MATDOC` |
| Material master | `MARA`, `MARC`, `MARD`, `MAKT`, `MBEW` | same tables; `MATNR` extended to 40 characters |
| Purchasing | `EBAN`, `EKKO`, `EKPO`, `EKET`, `EKBE` | unchanged |
| Invoice verification | `RBKP`, `RSEG` | unchanged |

## 2. MATDOC and the Compatibility Views

- `MATDOC` stores header and item data of every goods movement in one row per item.
- A `SELECT` on `MSEG` is redirected: `MSEG` → SQL view `NSDM_V_MSEG` → CDS entity
  `NSDM_E_MSEG` → `MATDOC`. `MKPF` works the same way through `NSDM_V_MKPF` / `NSDM_E_MKPF`.
- Old reports keep working; new code should read `MATDOC` (on-premise) or a released
  material-document view (cloud).
- Customer appends on `MKPF`/`MSEG` must be added to the `MATDOC` header and item
  sub-structures `NSDM_S_HEADER` (from `MKPF`) and `NSDM_S_ITEM` (from `MSEG`), per the
  Simplification List; do this before the MM-IM conversion program runs.
- To find which compatibility view replaces a table: `SE16N` on `DD02L` with
  `TABCLASS = 'VIEW'` and a non-empty `VIEWREF`.

```abap
" [Environment: S/4HANA on-premise] goods receipts for a purchase order
SELECT mblnr, mjahr, zeile, bwart, matnr, werks, menge, meins
  FROM matdoc
  WHERE ebeln = @po_number
    AND bwart = '101'
  INTO TABLE @DATA(receipts).
```

## 3. Stock

- Do not read stock by summing `MSEG`/`MATDOC` yourself in reports that need current stock —
  use the standard stock tables/views or the released stock view.
- Released stock view for cloud: `I_MaterialStock_2` (`I_MaterialStock` is deprecated).
- Transactions: `MMBE` (stock overview), `MB52` (warehouse stock), `MB51` (material document
  list), `MIGO` (goods movements). `MB1A`/`MB1B`/`MB1C`/`MB31` are replaced by `MIGO` in S/4HANA
  (or `BAPI_GOODSMVT_CREATE` in code).

## 4. Purchasing

| Object | Tables | Notes |
|---|---|---|
| Purchase requisition | `EBAN` (item), `EBKN` (account assignment) | |
| Purchase order | `EKKO` (header), `EKPO` (item), `EKET` (schedule lines), `EKKN` (account assignment) | |
| PO history (GR, IR) | `EKBE` | one row per follow-on document |
| Contracts / scheduling agreements | `EKKO`/`EKPO` with document category | |
| Source list / info record | `EORD` / `EINA`, `EINE` | |
| Vendor | `LFA1`, `LFB1`, `LFM1` | vendor is a business partner in S/4HANA (`references/business-partner-pp.md`) |

## 5. Interfaces

| Need | ECC / S/4HANA on-premise | S/4HANA Cloud / ABAP Cloud |
|---|---|---|
| Post goods movement | `BAPI_GOODSMVT_CREATE` | released RAP BO `I_MaterialDocumentTP` |
| Create purchase order | `BAPI_PO_CREATE1` | RAP BO `I_PurchaseOrderTP_2` or the Purchase Order API; the OData V2 version is marked deprecated in SAP Help with an OData V4 successor (deprecated with S/4HANA Cloud 2308 and on-premise 2023) |
| Change purchase order | `BAPI_PO_CHANGE` | same |
| Create invoice (LIV) | `BAPI_INCOMINGINVOICE_CREATE1` | RAP BO `I_SupplierInvoiceTP` or the Supplier Invoice API |
| Read material documents | `MATDOC` | `I_MaterialDocumentHeader_2`, `I_MaterialDocumentItem_2` |

## 6. Common Answers

| Question | ECC | S/4HANA |
|---|---|---|
| All goods receipts of a PO | `MSEG` by `EBELN` or `EKBE` | `MATDOC` by `EBELN` or `EKBE` |
| Header text of a material document | `MKPF-BKTXT` | `MATDOC-BKTXT` |
| Why does `SELECT FROM mseg` work in S/4HANA? | — | compatibility view `NSDM_V_MSEG` over `MATDOC` |
| Can I `UPDATE mseg`? | never | never — and it is a view now |
