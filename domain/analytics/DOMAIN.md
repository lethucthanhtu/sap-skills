# Analytics Domain — Router & Rules

## When to Read This File

Activate when the user mentions: `embedded analytics`, `analytical query`, `define transient view entity`,
`provider contract analytical_query`, `@Analytics.query`, `@Analytics.dataCategory`, `#CUBE`,
`#DIMENSION`, `@AnalyticsDetails`, `KPI`, `Query Browser`, `RSRT`, `InA`, `analytical engine`,
`@Analytics.dataExtraction`, `change data capture`, `CDC`, `ODP`, `ABAP_CDS`, `ODQ`, `BW/4HANA`,
`ADSO`, `CompositeProvider`, `Datasphere`, `replication flow`, `SAP Analytics Cloud`, `SAC`,
`live connection`, `Business Data Cloud`.

Plain CDS aggregation (`GROUP BY`, `HAVING`) without the analytical engine → `domain/cds/references/parameters-aggregation.md`.
HANA calculation views → `domain/hana-sqlscript/DOMAIN.md`.

---

## MANDATORY Rules for ALL Analytics Responses

### Rule R1 — New Queries Are Analytical Projection Views

```
ABAP 7.57+ / S/4HANA 2022+ (verify) / BTP ABAP  → define transient view entity ...
                                                 provider contract analytical_query
                                                 as projection on <cube or dimension view>
Older releases                                 → @Analytics.query: true on a view (deprecated)
```

`@Analytics.query: true` is deprecated in the current keyword documentation. Do not write it for a
release that supports the transient view entity. State which model you use and why.

### Rule R2 — Star Schema First, Query Second

```
Fact / cube view    @Analytics.dataCategory: #CUBE        measures + foreign-key associations
Dimension view      @Analytics.dataCategory: #DIMENSION   master data attributes
Text view           @ObjectModel.dataCategory: #TEXT      language-dependent texts
Query               transient view entity                 layout, formulas, filters, prompts
```

The query may project only a cube or a dimension view. It cannot define or expose associations,
and it is not an SQL object: ABAP SQL cannot read it and no other CDS entity can use it as a source.

### Rule R3 — Authorization Lives on the Cube

The query must carry `@AccessControl.authorizationCheck: #NOT_ALLOWED`; no DCL role may be defined
for it. The access control of the projected cube or dimension view applies. Put the DCL role
(`#CHECK`) on the cube.

### Rule R4 — Establish Consumer and Release Before Answering

Ask (or state your assumption) which consumer reads the model: Fiori analytical apps / Query
Browser, SAP Analytics Cloud (live), BW/4HANA (ODP), Datasphere (replication flow), or a third-party
ETL tool. Each needs different annotations and connections. Also confirm the release: the
transient view entity needs ABAP 7.57 (kernel 7.89) or the corresponding BTP ABAP release.

### Rule R5 — Extraction Uses Released, CDC-Enabled Views

- Extract with `@Analytics.dataExtraction.enabled: true` views, never with reports, RFC table reads or
  direct table replication of SAP tables.
- Delta: `@Analytics.dataExtraction.delta.changeDataCapture.automatic` for simple projections whose
  key fields are the table keys; `...changeDataCapture.mapping` for views with joins;
  `...delta.byElement.*` (timestamp delta) for the classic ODP path.
- In S/4HANA Cloud only C1-released extraction views with visibility *Use in Key User Apps* are exposed.

---

## Domain File Routing

| User asks about... | Read file |
|---|---|
| Cube / dimension / text views, analytical query syntax, axis, totals, formulas, `ratio_of`, currency conversion, parameters, hierarchies, InA, testing, old vs new query model | `references/embedded-analytics.md` |
| `@Analytics.dataExtraction`, CDC mapping, ODP `ABAP_CDS`, delta by element, BW/4HANA source system, ADSO, Datasphere replication flow, `SAP_COM_0532` | `references/extraction-bw-datasphere.md` |
| SAP Analytics Cloud live vs import, choosing embedded analytics vs BW vs Datasphere, authorization end to end, performance anti-patterns | `references/sac-and-consumption.md` |

**Cross-domain routing:**
- Plain CDS aggregation, `$parameters`, `@Aggregation.default` basics → also `domain/cds/references/parameters-aggregation.md`
- CDS hierarchies (`define hierarchy`) → also `domain/cds/references/table-functions-hierarchies.md`
- HANA calculation views, SQLScript → also `domain/hana-sqlscript/DOMAIN.md`
- OData analytical services (`$apply`) → also `domain/odata/DOMAIN.md`
- Communication arrangements, destinations, Cloud Connector → also `domain/btp/DOMAIN.md`
- Fiori analytical list page, overview page cards → also `domain/fiori-sapui5/DOMAIN.md`

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| `@Analytics.query: true` on 7.57+ / BTP ABAP | Deprecated query model, generates an SQL view | `define transient view entity ... provider contract analytical_query` |
| DCL role on the analytical query | Not allowed; query needs `#NOT_ALLOWED` | Role on the cube / dimension view |
| `#NOT_REQUIRED` on the cube with business data | All query consumers see all rows | `#CHECK` + DCL role on the cube |
| Query projecting a plain view entity | Projected entity must be `#CUBE` or `#DIMENSION` | Build the cube view first |
| Query name longer than 28 characters | Engine prefixes `2C`; activation fails | Shorten the name (alias may be 30) |
| `SELECT` from the query in ABAP | Transient: no SQL object | Read the cube, or call the query through InA/OData |
| Measures on different axes | All measures share the first measure's axis | One `@AnalyticsDetails.query.axis` for measures |
| Formula without `@Aggregation.default: #FORMULA` | Computed before aggregation (wrong ratios) | Mark calculated measures as `#FORMULA` |
| Extraction from an unreleased custom join view without CDC mapping | No delta, full loads only | `changeDataCapture.mapping` per table |
| Loading ODP `ABAP_CDS` delta straight into a data mart ADSO | Delta is after-image only (AIM/AIMD) | Standard ADSO with change log in between |

---

## Skeleton — Cube + Query

```abap
" [Environment: ABAP 7.57+ / S/4HANA on-premise or private cloud / BTP ABAP]
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Sales cube'
@Analytics.dataCategory: #CUBE
define view entity ZI_SalesCube
  as select from ZI_SalesItem
  association [0..1] to ZI_CustomerDim as _Customer on $projection.Customer = _Customer.Customer
{
  @ObjectModel.foreignKey.association: '_Customer'
  key Customer,
  key SalesOrder,
  key SalesOrderItem,
      @Semantics.amount.currencyCode: 'Currency'
      @Aggregation.default: #SUM
      NetAmount,
      Currency,
      _Customer
}

@AccessControl.authorizationCheck: #NOT_ALLOWED
@EndUserText.label: 'Sales by customer'
define transient view entity ZC_SalesByCustomerQry
  provider contract analytical_query
  as projection on ZI_SalesCube
{
  @AnalyticsDetails.query.axis: #ROWS
  Customer,
  @AnalyticsDetails.query.axis: #COLUMNS
  NetAmount,
  Currency
}
```

---

## Sources

| Topic | URL |
|---|---|
| ABAP CDS — `DEFINE TRANSIENT VIEW ENTITY` (analytical query) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENCDS_DEFINE_VIEW_AS_ANALYTICAL.html |
| ABAP CDS — analytical projection views | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENCDS_ANALYTICAL_QUERY_APV.html |
| ABAP CDS — measures and dimensions | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/ABENCDS_MEASURE_DIMENSION_APV.html |
| News in ABAP 7.57 (CDS) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENNEWS-757-ABAP_CDS.html |
| `Analytics.query` (deprecated) | https://help.sap.com/docs/ABAP_Cloud/abap-cloud-docs_abap-keyword-documentation_abap-for-cloud-development/abencds_881299780-_anno.html |
| `Analytics.dataExtraction.enabled` | https://help.sap.com/docs/ABAP_Cloud/abap-cloud-docs_abap-keyword-documentation_abap_keyword_documentation_classic/abencds_2140431020_anno.html |
| ODP from ABAP CDS views into BW/4HANA | https://help.sap.com/docs/SAP_BW4HANA/c785be6ce177492a825d45527a2a389d/af11a5cb6d2e4d4f90d344f58fa0fb1d.html |
| Environment matrix | `references/environment-matrix.md` (root, local) |
