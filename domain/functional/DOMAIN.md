# Functional Domain — Router & Rules

## When to Read This File

Activate when the user mentions application tables or processes rather than development
technology: `ACDOCA`, `Universal Journal`, `BKPF`, `BSEG`, `BSIS` / `BSAS` / `BSID` / `BSAD` /
`BSIK` / `BSAK`, `GLT0`, `FAGLFLEXT`, `COEP`, `CO-PA`, `ANLA`, `MATDOC`, `MKPF`, `MSEG`, `MARD`,
`EKKO` / `EKPO`, `EBAN`, `RBKP` / `RSEG`, `VBAK` / `VBAP`, `VBUK` / `VBUP`, `LIKP` / `LIPS`,
`VBRK` / `VBRP`, `KONV`, `PRCD_ELEMENTS`, pricing, condition technique, `KNA1` / `LFA1`,
`BUT000`, business partner, `CVI`, `PLAF`, `AFKO` / `AFPO`, `RESB`, `STKO` / `STPO`,
`PLKO` / `PLPO`, MRP, order-to-cash, procure-to-pay, record-to-report, plan-to-produce,
"which table holds …", "where is … stored in S/4HANA".

This domain answers **where data lives and how the process posts it**. How to read it in code
(CDS, ABAP SQL, released APIs) is in the technology domains listed under cross-domain routing.

---

## MANDATORY Rules for ALL Functional Responses

### Rule R1 — State ECC vs S/4HANA Before Naming a Table

The same question has different answers per environment:

```
ECC 6.0               → classic tables: BSEG + index tables, MKPF/MSEG, KONV, VBUK/VBUP, KNA1/LFA1
S/4HANA on-premise    → ACDOCA, MATDOC, PRCD_ELEMENTS, status in VBAK/VBAP, BP + CVI;
                        old names often still readable as compatibility views
S/4HANA Cloud / BTP   → no table access at all: released CDS views (I_*) and released APIs only
```

If the environment is unknown, give both columns or ask.

### Rule R2 — Compatibility Views Are Read-Only Shims

In S/4HANA many ECC tables (FI index and totals tables, MKPF/MSEG, CO line items) are redirected
to views over the new table. Existing `SELECT`s keep working, but:

- never `INSERT` / `UPDATE` / `MODIFY` them — post through the business API (BAPI, released API, RAP BO);
- do not build new reports or extractions on them — they rebuild the old shape at runtime and can
  be slow; read the new table or a released CDS view instead;
- native SQL against the old physical table name does not get the redirect.

### Rule R3 — Never Write Application Tables Directly

No `UPDATE vbak`, `INSERT bseg`, `MODIFY matdoc` in any environment. Use the posting interface:
BAPI / function module on ECC and S/4HANA on-premise, released RAP BO / EML or released API
on S/4HANA Cloud and ABAP Cloud. Wrapping a BAPI for ABAP Cloud → `domain/rap/references/bapi-wrapper.md`.

### Rule R4 — Released Names Must Be Checked, Not Recalled

Released CDS view and API names (`I_JournalEntryItem`, `I_SalesOrder`, `API_SALES_ORDER_SRV`,
`API_BUSINESS_PARTNER`, …) and their successors change between releases. Before recommending
one, check the release state (ADT *Properties → API State*, the *View Browser* app, or
api.sap.com for S/4HANA Cloud Public Edition). Mark anything not checked as "(verify)".

### Rule R5 — Custom Fields Go Where the New Model Expects Them

Appends on old tables do not move by themselves. Examples: pricing customer fields go on the
include structure of `PRCD_ELEMENTS`, not on `KONV`; MKPF/MSEG appends must be appended to the
`MATDOC` sub-structures. On S/4HANA Cloud use key-user extensibility (*Custom Fields* app).
Extension options → `domain/clean-core/DOMAIN.md`.

---

## Domain File Routing

| User asks about... | Read file |
|---|---|
| FI/CO tables, ACDOCA, BSEG, index and totals tables, CO line items, asset accounting, journal-entry CDS views and APIs | `references/fi-co.md` |
| SD tables, order/delivery/billing, document flow, VBUK/VBUP removal, pricing, KONV vs PRCD_ELEMENTS, sales order APIs | `references/sd.md` |
| MM tables, MATDOC vs MKPF/MSEG, stock tables, purchasing, invoice verification, material number length | `references/mm.md` |
| Business partner, CVI, customer/vendor link tables, PP tables (planned/production orders, BOM, routing), MRP | `references/business-partner-pp.md` |

**Cross-domain routing:**
- Reading these tables through CDS views, VDM layers → also `domain/cds/DOMAIN.md`
- Released APIs, clean core, what ABAP Cloud may access → also `domain/clean-core/DOMAIN.md`
- Consuming a business API as OData → also `domain/odata/DOMAIN.md`
- Governed master data (BP, material) with change requests → also `domain/mdg/DOMAIN.md`
- Posting through a BAPI from a RAP BO → also `domain/rap/references/bapi-wrapper.md`

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| `SELECT … FROM bsis` / `bsid` in new S/4HANA code | Compatibility view, rebuilt at runtime | Read `ACDOCA` (on-premise) or a released `I_*` journal-entry view |
| `SELECT … FROM mseg` / `mkpf` in new S/4HANA code | Compatibility view over `MATDOC` | Read `MATDOC` or a released material-document view |
| `SELECT … FROM konv` on S/4HANA | Pricing results live in `PRCD_ELEMENTS` | `PRCD_ELEMENTS`, or the pricing result API |
| `SELECT … FROM vbuk` / `vbup` on S/4HANA | Tables removed, status fields moved | Status fields on `VBAK` / `VBAP` / `LIKP` / `LIPS` / `VBRK` |
| `UPDATE` / `INSERT` on any application table | Bypasses checks, follow-on postings, change documents | BAPI, released API or RAP BO |
| `XD01` / `XK01` / `FD01` in S/4HANA instructions | Customer/vendor maintenance goes through the business partner | Transaction `BP` |
| Any table `SELECT` in S/4HANA Cloud / ABAP Cloud | SAP tables are not released | Released `I_*` CDS view or released API |
| Appending a customer field to `KONV` | Not persisted in S/4HANA | Append on the `PRCD_ELEMENTS` include structure |

---

## Sources

| Topic | URL |
|---|---|
| SD data model simplifications (SAP Learning) | https://learning.sap.com/courses/functions-innovations-in-sap-s-4hana-sales/identifying-data-model-simplifications-in-sap-s-4hana_fd1c3867-7016-40f1-9e98-3d44a5e81f25 |
| Inventory management tables in S/4HANA (third-party) | https://www.dvwanalytics.com/blog/the-most-important-sap-inventory-management-tables-for-alteryx-users |
| ECC → S/4HANA table mapping (third-party) | https://queryviz.io/blog/sap-s4hana-migration-tables-acdoca-matdoc |
| Simplification List for SAP S/4HANA 2023 FPS3 (SAP) | https://help.sap.com/doc/c34b5ef72430484cb4d8895d5edd12af/2023/en-US/SIMPL_OP2023.pdf |
| Release state of CDS views, BAPIs and RAP BOs (SAP cloudification repository, read via the sap-docs MCP) | https://github.com/SAP/abap-atc-cr-cv-s4hc |
| CVI link tables and cockpits (third-party) | https://sapmdg.com/knowledge/02-data-model-ui-bp-extension-guides-sap-s4hana-customer-vendor-integr-7b9f6129.html |

Third-party sources were cross-checked against each other only. Claims marked "(verify)" in the
references were not confirmed on an opened page. Check them against the SAP Simplification List
and the SAP Help Portal for your release.
