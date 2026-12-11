# SD — Order-to-Cash Tables, Pricing and APIs

Read for: sales, delivery and billing tables, document flow, the removal of `VBUK`/`VBUP`,
pricing results in `PRCD_ELEMENTS` instead of `KONV`, condition records, credit and output
management changes, and the sales order APIs.

---

## 1. Order-to-Cash Tables

| Object | Header | Item | Other |
|---|---|---|---|
| Sales document (inquiry, quotation, order, contract) | `VBAK` | `VBAP` | schedule lines `VBEP`, partners `VBPA`, business data `VBKD` |
| Outbound delivery | `LIKP` | `LIPS` | |
| Billing document | `VBRK` | `VBRP` | |
| Document flow | `VBFA` | | predecessor → successor links |
| Pricing result | `KONV` (ECC) / `PRCD_ELEMENTS` (S/4HANA) | | |
| Condition records | `KONH` (header), `KONP` (item), `Annnn` access tables | | unchanged in S/4HANA |

These master and document tables keep their names in S/4HANA. The changes are in section 2.

## 2. What S/4HANA Changed in SD

From SAP Learning, *Identifying Data Model Simplifications in SAP S/4HANA* (sales course):

| ECC | S/4HANA |
|---|---|
| `VBUK` (header status), `VBUP` (item status) | removed; status fields moved into `VBAK`, `VBAP`, `LIKP`, `LIPS`, `VBRK` |
| `VBOX` (rebate index) | removed (rebates move to settlement management) |
| `VAKPA`, `VAPMA`, `VLKPA`, `VLPMA`, `VRKPA`, `VRPMA` (SD index tables) | removed |
| `KONV` pricing result | `PRCD_ELEMENTS` |
| `VBTYP` document category (1 character) | `VBTYPL` (4 characters) |

Code impact:

```abap
" ECC
SELECT SINGLE gbstk FROM vbuk WHERE vbeln = @order INTO @DATA(status).

" S/4HANA on-premise — status is on the header table
SELECT SINGLE gbstk FROM vbak WHERE vbeln = @order INTO @DATA(status).
```

## 3. Pricing: KONV vs PRCD_ELEMENTS

- In S/4HANA pricing results are stored in the transparent table `PRCD_ELEMENTS` (since
  release 1511 — verify). `KONV` remains as a structure used in code, not as the persistence.
- Read-only fallback: the CDS view `V_KONV_CDS` presents `PRCD_ELEMENTS` in the old `KONV`
  shape (SAP Learning). Community sources also name `V_KONV` (verify which name exists in your
  release).
- The pricing result is still keyed by the document condition number (`KNUMV`), item, step and
  counter; several amount and rate fields were lengthened (verify field lengths in SE11).
- Writes go through the pricing API — for example the class `CL_PRC_RESULT_FACTORY` (not released
  for ABAP Cloud) — never a direct `UPDATE prcd_elements`.
- Customer fields on `KONV` must be moved to an append on the include structure of
  `PRCD_ELEMENTS` (`PRCS_ELEMENTS_DATA`, per the Simplification List).

```abap
" [Environment: S/4HANA on-premise] read the pricing result of a sales order
SELECT kposn, kschl, kbetr, kwert, waerk
  FROM prcd_elements
  WHERE knumv = @order_header-knumv
  INTO TABLE @DATA(conditions).
```

## 4. Credit and Output Management

| Area | ECC | S/4HANA |
|---|---|---|
| Credit management | SD credit management (`KNKK`, `S066`/`S067`) | SAP Credit Management (FSCM, transaction `UKM_BP`) |
| Output | NAST condition technique (`NACE`) | S/4HANA output management (BRF+ output determination; transaction `OPD` — verify); NAST still supported, e.g. for purchase orders |
| Rebates | `VBOX`-based rebate agreements | Settlement management / condition contracts |

## 5. Posting and Reading Interfaces

| Need | ECC / S/4HANA on-premise | S/4HANA Cloud / ABAP Cloud |
|---|---|---|
| Create sales order | `BAPI_SALESORDER_CREATEFROMDAT2` | released Sales Order API or RAP BO `I_SalesOrderTP` |
| Change sales order | `BAPI_SALESORDER_CHANGE` | same |
| Read sales order | tables above or `BAPI_SALESORDER_GETLIST` | `I_SalesOrder`, `I_SalesOrderItem` |
| OData V2 | `API_SALES_ORDER_SRV` (verify state on api.sap.com) | |
| OData V4 | Sales Order (A2X, OData V4), API ID `API_SalesOrder` in S/4HANA on-premise; `CE_SALESORDER_0001` on Public Edition (verify) | |

Do not post sales documents with `CALL TRANSACTION 'VA01'` when a BAPI or API exists.

## 6. Common Answers

| Question | ECC | S/4HANA |
|---|---|---|
| Overall status of an order | `VBUK-GBSTK` | `VBAK-GBSTK` |
| Delivery for an order item | `VBFA` (`VBTYP_N = 'J'`) | `VBFA` (category field extended, verify field name) |
| Net value of a condition type | `KONV` by `KNUMV` + `KSCHL` | `PRCD_ELEMENTS` by `KNUMV` + `KSCHL` |
| Customer of an order | `VBAK-KUNNR` / `VBPA` | same; customer is a business partner role (see `references/business-partner-pp.md`) |
