# FI / CO — Tables, Universal Journal and APIs

Read for: where FI and CO data lives in ECC vs S/4HANA, `ACDOCA` and the compatibility views that
replace index and totals tables, `BSEG` in S/4HANA, CO line items, asset accounting, and which
released CDS views and APIs to read or post journal entries.

---

## 1. ECC vs S/4HANA at a Glance

| Data | ECC 6.0 | S/4HANA on-premise |
|---|---|---|
| Journal entry header | `BKPF` | `BKPF` (unchanged) |
| Entry-view line items | `BSEG` (cluster table) | `BSEG` (transparent table, still written by FI postings) |
| G/L line items for reporting | `FAGLFLEXA` (new G/L) / `BSIS`, `BSAS` | `ACDOCA` — Universal Journal |
| Open / cleared items (G/L, customer, vendor) | `BSIS`/`BSAS`, `BSID`/`BSAD`, `BSIK`/`BSAK` | compatibility views reading `ACDOCA` / `BSEG` |
| G/L totals | `GLT0`, `FAGLFLEXT` | compatibility views, totals computed from `ACDOCA` |
| Customer / vendor totals | `KNC1`, `LFC1` | identically named compatibility views (also `KNC3`, `LFC3`) |
| CO actual line items | `COEP` (+ `COBK` header) | actual postings in `ACDOCA`; `V_COEP` view reproduces the old shape |
| CO totals | `COSP`, `COSS` | compatibility views |
| Asset values | `ANEP`, `ANEA`, `ANLP`, `ANLC` | values in `ACDOCA`; old tables as compatibility views |
| Material ledger | optional | mandatory in S/4HANA (actual costing still optional) |

The exact list of affected tables is in the S/4HANA Simplification List item for FI/CO data
structure changes for your target release. Check it there; the table above is a guide.

## 2. ACDOCA — the Universal Journal

- One row per line item per ledger: key fields `RLDNR` (ledger), `RBUKRS` (company code),
  `GJAHR` (fiscal year), `BELNR` (document), `DOCLN` (6-character line item).
- It holds FI, CO, asset accounting, material ledger and margin-analysis characteristics in one
  record, so most reports that joined FI and CO tables in ECC read one table in S/4HANA.
- `BSEG` and `ACDOCA` coexist: `BSEG` is the entry view (open-item management, clearing),
  `ACDOCA` the reporting view. Do not assume every `BSEG` line has exactly one `ACDOCA` line —
  ledgers and splits change the count.
- Balance carry-forward records are written to `ACDOCA` itself (`BSTAT = 'C'`, period 000);
  released item views may not expose them (verify against the view documentation for your release).
- Custom fields: coding-block extension (`CI_COBL`) or key-user *Custom Fields* with the
  journal-entry business context; do not append to `ACDOCA` directly.

```abap
" [Environment: S/4HANA on-premise, classic ABAP — reading the table is allowed here]
SELECT rbukrs, gjahr, belnr, docln, racct, hsl, rhcur
  FROM acdoca
  WHERE rldnr  = '0L'
    AND rbukrs = @company_code
    AND gjahr  = @fiscal_year
    AND racct  = @gl_account
  INTO TABLE @DATA(items).
```

## 3. Compatibility Views — What Still Works

- `SELECT` on `BSIS`, `BSID`, `GLT0`, `FAGLFLEXT` and similar is redirected to a view over the
  new tables, so old reports compile and return data.
- Writes to those names fail or do nothing: they are no longer update targets.
- Native SQL / `EXEC SQL` against the old physical names bypasses the redirect.
- Performance: the view rebuilds the old aggregate at runtime. For new reports and extraction
  read `ACDOCA` or a released CDS view.
- Custom code check: the ATC S/4HANA readiness checks flag these accesses; see
  `domain/clean-core/DOMAIN.md`.

## 4. Released CDS Views and APIs (S/4HANA Cloud, ABAP Cloud)

Table access is not allowed in ABAP Cloud. Use released views; check the release state first.

| Need | Candidate released object | Status |
|---|---|---|
| Journal entry header | `I_JournalEntry` | released (Public Edition) |
| Universal-journal line items | `I_JournalEntryItem` | released (Public Edition) |
| Entry-view (BSEG-like) items | `I_OperationalAcctgDocItem` | released (Public Edition) |
| G/L line items | `I_GLAccountLineItem` | released (Public Edition) |
| Actual and plan line items | `I_ActualPlanJournalEntryItem` | released (Public Edition); `I_JournalEntryItemCube` is not in the Public Edition released list |
| Post a journal entry | Journal Entry – Post (SOAP, asynchronous and synchronous variants); RAP BO `I_JournalEntryTP` | released (Public Edition) |

On-premise: the SAP Business Accelerator Hub lists S/4HANA Cloud Public Edition views; for
on-premise and Private Edition check *Released Objects* in ADT or the *View Browser* app.

## 5. Posting Interfaces (ECC and S/4HANA On-Premise)

| Purpose | Interface | Notes |
|---|---|---|
| Post a G/L, customer or vendor document | `BAPI_ACC_DOCUMENT_POST` | Test first with `BAPI_ACC_DOCUMENT_CHECK`; commit with `BAPI_TRANSACTION_COMMIT` |
| Reverse a document | `BAPI_ACC_DOCUMENT_REV_POST` | classic API (Private Edition); not available in Public Edition |
| Read G/L balances | `BAPI_GL_GETGLACCBALANCE` | Not to be released; prefer `ACDOCA` / released views on S/4HANA (listed successor `I_GLAccountLineItem`) |

Never `INSERT` into `BKPF`, `BSEG` or `ACDOCA`. On S/4HANA Cloud use the released journal-entry
API; from ABAP Cloud on-premise wrap the BAPI (`domain/rap/references/bapi-wrapper.md`).

## 6. CO Specifics

- Cost elements are G/L accounts in S/4HANA (account type *secondary cost* / *primary cost*,
  maintained in `FS00`); `KA01`/`KA06` are obsolete.
- Margin analysis (account-based CO-PA) posts into `ACDOCA`. Costing-based CO-PA still uses its
  own `CE1xxxx` … `CE4xxxx` tables where it is active (still supported in the 2023 Simplification
  List; verify availability for other releases).
- Internal orders (`AUFK`), cost centers (`CSKS`), profit centers (`CEPC`) keep their master
  data tables.

## 7. Common Answers

| Question | ECC | S/4HANA |
|---|---|---|
| Open items of a customer | `BSID` | `BSID` view works; new code reads `BSEG`/`ACDOCA` or `I_OperationalAcctgDocItem` |
| G/L balance per period | `GLT0` / `FAGLFLEXT` | aggregate `ACDOCA` by `POPER` |
| Cost center actuals | `COEP` / `COSP`/`COSS` | `ACDOCA` filtered on `RCNTR` |
| Who posted a document | `BKPF-USNAM` | `BKPF-USNAM` (unchanged) |
