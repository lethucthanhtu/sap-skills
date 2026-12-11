# Simplification Items and Compatibility Scope

Read for: what the Simplification List is, how simplification items are checked, the
compatibility scope, and a short list of the items that affect custom code most often.
Each item has its own SAP Note ("S4TWL - ..."); the note for the target release is the
source of truth. Note numbers marked (verify) were not confirmed.

## 1. Concepts

| Term | Meaning |
|---|---|
| Simplification List | Per-release document of functional and technical changes from SAP ERP to S/4HANA |
| Simplification item | One change, with a business impact note (S4TWL) and often a check class |
| SI check framework | Report `/SDF/RC_START_CHECK` runs the checks for relevant items (SAP Note 2399707) |
| Relevance | An item is relevant if the source system uses the affected function (table entries, Customizing) |
| Compatibility scope | ECC functions that still run in S/4HANA on-premise with limited usage rights; listed in SAP Note 2269324 |

Some simplification checks block SUM until they are resolved; others are informational.
The check result lists the item, its note and whether it blocks.

## 2. Common Data-Model Items

| Area | ECC | S/4HANA | Impact on custom code | Item note |
|---|---|---|---|---|
| Finance | `BSIS`, `BSAS`, `GLT0`, `FAGLFLEXT`, `COEP`, … | Universal Journal `ACDOCA`; old tables as compatibility views | Reads still work through views; writes must use the APIs | 2270333 |
| Inventory management | `MKPF` / `MSEG`, aggregate tables `MARD`, `MCHB`, … | `MATDOC`; old tables via `NSDM_*` compatibility views | Reads work through views; inserts into old tables are wrong | 2206980 |
| Pricing | `KONV` | `PRCD_ELEMENTS` | `SELECT FROM konv` returns no data; read `PRCD_ELEMENTS` | 2267308 (custom code cookbook: 2220005) |
| Sales status | `VBUK` / `VBUP` | Status fields moved into `VBAK`, `VBAP`, `LIKP`, `LIPS`, `VBRK` | Replace reads of `VBUK`/`VBUP` with the header/item tables | 2267306 (custom code cookbook: 2198647) |
| Business partner | Customer / vendor master as leading objects | Business partner leading, customer / vendor via CVI | Use BP transaction and APIs; `XD01` / `XK01` are redirected | 2265093 |
| Material number | `MATNR` 18 characters | 40 characters | Fix fixed-length types, offsets and interfaces | 2267140 |
| Credit management | FI-AR credit management (`F.28`, `FD32`) | SAP Credit Management (FSCM) | Rework credit checks and reports | 2270544 |

Table-by-table details per module are in `domain/functional/references/fi-co.md`,
`domain/functional/references/mm.md` and `domain/functional/references/sd.md`.

## 3. How to Answer a "Was X Removed?" Question

1. Identify the target release.
2. Search the Simplification List for that release (or the SAP Notes search for "S4TWL" and
   the object name).
3. Check whether the object is in the compatibility scope (SAP Note 2269324) and until when.
4. Answer with the note, the successor and whether existing custom code still compiles,
   still returns data, or must change.

If the list cannot be checked, say so and mark the answer (verify).
