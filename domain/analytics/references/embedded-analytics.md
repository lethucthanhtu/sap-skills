# Embedded Analytics — Cubes, Dimensions and Analytical Queries

Read for: VDM star schema (`#CUBE`, `#DIMENSION`, `#TEXT`), `define transient view entity ... provider contract analytical_query`, axis and totals, formulas (`#FORMULA`, `ratio_of`, `currency_conversion`), parameters and prompts, hierarchies, InA exposure, testing, old `@Analytics.query` model vs new.

---

## 1. Architecture in One Picture

```
Database tables
   │
I_* basic / composite views         (view entities, released or custom)
   │
Cube view        @Analytics.dataCategory: #CUBE        ← DCL role (#CHECK) lives here
   │  ├─ association → Dimension view  @Analytics.dataCategory: #DIMENSION
   │  │                   └─ association → Text view  @ObjectModel.dataCategory: #TEXT
   │
Analytical query  define transient view entity ... provider contract analytical_query
   │                @AccessControl.authorizationCheck: #NOT_ALLOWED
   │
ABAP Analytical Engine ──► InA protocol ──► SAP Analytics Cloud (live), Fiori analytical apps
```

The analytical engine (not the database alone) evaluates the query: it aggregates, applies
exception aggregation, formulas, currency conversion, hierarchies and totals.

---

## 2. Fields: Measures and Dimensions

The keyword documentation (*ABENCDS_MEASURE_DIMENSION_APV*) classifies the fields of a cube or
dimension view:

| Kind | Meaning | Allowed types (from the docs) |
|---|---|---|
| Dimension field | Used for grouping and filtering (customer, date, region). May have a foreign-key association to a dimension or text view. | `CHAR`, `NUMC`, `DATS`, `TIMS`, `INT1/2/4/8`, `DATN`, `TIMN`, `UNIT`, `CUKY`, `LANG`, `CLNT`, `SSTR`, `RAW(16)`, `UTCLONG` |
| Measure field | Quantifiable value, aggregated with `@Aggregation.default`; may reference a unit or currency key. | `DEC`, `CURR`, `QUAN`, `DECFLOAT16`, `DECFLOAT34`, `FLTP`, and some date/time types |

A field with a type outside the dimension list (for example `STRING`) cannot be a dimension.

---

## 3. Cube View

```abap
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Flight bookings cube'
@Analytics.dataCategory: #CUBE
define view entity ZI_FlightBookingCube
  as select from ZI_FlightBooking
  association [0..1] to ZI_AirlineDim  as _Airline  on $projection.AirlineID = _Airline.AirlineID
  association [0..1] to ZI_CustomerDim as _Customer on $projection.CustomerID = _Customer.CustomerID
{
  @ObjectModel.foreignKey.association: '_Airline'
  key AirlineID,
  key ConnectionID,
  key FlightDate,
  key BookingID,
      @ObjectModel.foreignKey.association: '_Customer'
      CustomerID,

      @Semantics.amount.currencyCode: 'CurrencyCode'
      @Aggregation.default: #SUM
      FlightPrice,
      CurrencyCode,

      @Aggregation.default: #SUM
      cast( 1 as abap.int4 ) as NumberOfBookings,

      _Airline,
      _Customer
}
```

Rules:

- Every measure has `@Aggregation.default` (`#SUM`, `#MIN`, `#MAX`, `#COUNT_DISTINCT` …).
- Amounts and quantities reference their currency or unit field (`@Semantics.amount.currencyCode`,
  `@Semantics.quantity.unitOfMeasure`); otherwise the engine cannot aggregate them correctly.
- Dimension fields point to their dimension view with `@ObjectModel.foreignKey.association` so the
  engine can read attributes and texts.
- The DCL role is defined for the cube; every query on top inherits it (Rule R3).

---

## 4. Dimension and Text Views

```abap
@AccessControl.authorizationCheck: #NOT_REQUIRED
@EndUserText.label: 'Airline'
@Analytics.dataCategory: #DIMENSION
@ObjectModel.representativeKey: 'AirlineID'
define view entity ZI_AirlineDim
  as select from /dmo/carrier
  association [0..*] to ZI_AirlineText as _Text on $projection.AirlineID = _Text.AirlineID
{
      @ObjectModel.text.association: '_Text'
  key carrier_id    as AirlineID,
      currency_code as CurrencyCode,
      _Text
}

@AccessControl.authorizationCheck: #NOT_REQUIRED
@EndUserText.label: 'Airline text'
@ObjectModel.dataCategory: #TEXT
define view entity ZI_AirlineText
  as select from /dmo/carrier
{
      @Semantics.language: true
  key cast( 'E' as spras ) as Language,
  key carrier_id           as AirlineID,
      @Semantics.text: true
      name                 as AirlineName
}
```

`@ObjectModel.representativeKey`, `@ObjectModel.text.association`, `@Semantics.language` and
`@Semantics.text` follow common VDM practice (verify each against the annotation docs of the target
release). A real text view reads a language-dependent text table; the constant language above only
keeps the example short.

---

## 5. Analytical Query (Analytical Projection View)

Syntax from the keyword documentation:

```
[@entity_annot]
@AccessControl.authorizationCheck: #NOT_ALLOWED
[@proj_view_annot]
DEFINE TRANSIENT VIEW ENTITY analytical_query
  PROVIDER CONTRACT ANALYTICAL_QUERY
  [parameter_list]
  AS PROJECTION ON cds_entity [AS alias_name]
  { element_list }
  [WHERE cds_cond]
```

Facts confirmed in the documentation:

| Rule | Detail |
|---|---|
| `TRANSIENT` | Only an ABAP runtime object is generated; no SQL view. ABAP SQL cannot read it, and it cannot be a data source of another CDS entity. |
| Projected entity | Must be an analytical cube view or analytical dimension view. One cube can serve many queries. |
| Access control | `@AccessControl.authorizationCheck: #NOT_ALLOWED` is mandatory; no DCL for the query. The projected entity's access control applies. |
| Name length | Maximum **28 characters**: the engine adds the prefix `2C`. The alias may have 30. |
| Annotations | Header annotations of the projected entity are not inherited. |
| Associations | New associations cannot be defined, and associations cannot be exposed. |
| Runtime | ABAP Analytical Engine; consumed through the InA protocol. |
| Release | New in ABAP 7.57 (*ABENNEWS-757*, section "CDS Analytical Projection Views"). BTP ABAP: available since about 2111 (verify). |

Official example (SAP Help, *Implementing an Analytical Query*, RAP flight model):

```abap
@AccessControl.authorizationCheck: #NOT_ALLOWED
@EndUserText.label: 'Airport Capacity'
@ObjectModel: {
  supportedCapabilities: [ #ANALYTICAL_QUERY, #KEY_USER_COPYING_TEMPLATE ],
  modelingPattern: #ANALYTICAL_QUERY
}
define transient view entity /DMO/ANA_C_AirportCapaQry
  provider contract analytical_query
  as projection on /DMO/ANA_I_FlightCube
{
  @AnalyticsDetails.query.axis: #ROWS
  @AnalyticsDetails.query.totals: #SHOW
  @UI.textArrangement: #TEXT_ONLY
  DepartureAirportID,
  @AnalyticsDetails.query.axis: #ROWS
  @AnalyticsDetails.query.totals: #HIDE
  FlightDate,
  MaximumSeats,
  OccupiedSeats,
  cast( '%' as abap.unit ) as UnitPercent,
  @Aggregation.default: #FORMULA
  @EndUserText.label: 'Utilization'
  @Semantics.quantity.unitOfMeasure: 'UnitPercent'
  ratio_of( portion => OccupiedSeats , total => MaximumSeats ) * 100 as Utlilization,
  @Aggregation.default: #FORMULA
  @EndUserText.label: 'Free Capacity'
  MaximumSeats - OccupiedSeats as FreeCapacity
}
```

(The element name `Utlilization` is spelled this way in the SAP example.)

---

## 6. Layout: Axis, Totals, Texts

| Annotation | Values | Behaviour |
|---|---|---|
| `@AnalyticsDetails.query.axis` | `#ROWS`, `#COLUMNS`, `#FREE` | Initial position in the result. All measures sit on one axis; the first measure's annotation applies to all. Without it: measures → columns, other fields → free axis. |
| `@AnalyticsDetails.query.totals` | `#SHOW`, `#HIDE` | Result (total) rows for a dimension. |
| `@UI.textArrangement` | `#TEXT_FIRST`, `#TEXT_LAST`, `#TEXT_ONLY`, `#TEXT_SEPARATE` | How key and text are shown. |

Fields on the free axis can be dragged into the drilldown by the user; keep the default layout
small and put optional dimensions on `#FREE`.

---

## 7. Formulas and Calculated Measures

- A calculated measure gets `@Aggregation.default: #FORMULA`: the engine calculates it **after**
  aggregation. Without it a ratio is computed per row and then summed — a wrong result.
- `ratio_of( portion => …, total => … )` divides safely and handles units.
- Typed literals: `abap.decfloat34'0.05'`.
- `currency_conversion( amount => …, source_currency => …, target_currency => $parameters.p_targetCurrency, … )`
  converts in the engine; `curr_to_decfloat_amount( )` turns a currency amount into a decfloat.
- A calculated unit can be declared as `virtual X : dd_cds_calculated_unit`.
- CASE has its own rules in analytical queries (*ABENCDS_CASE_EXPRESSION_APV*); a CASE used as a
  formula needs `@Aggregation.default: #FORMULA`.
- Analytical scalar functions are delivered by SAP only; you cannot define your own.
- Exception aggregation and elimination exist as `@AnalyticsDetails.exceptionAggregationSteps`
  and `@AnalyticsDetails.elimination.*` (verify).

---

## 8. Parameters, Filters and Prompts

```abap
define transient view entity ZC_BookingRevenueQry
  provider contract analytical_query
  with parameters
    p_targetCurrency : abap.cuky
  as projection on ZI_FlightBookingCube
{
  @AnalyticsDetails.query.axis: #ROWS
  AirlineID,
  @Semantics.amount.currencyCode: 'TargetCurrency'
  @Aggregation.default: #FORMULA
  currency_conversion( amount             => FlightPrice,
                       source_currency    => CurrencyCode,
                       target_currency    => $parameters.p_targetCurrency,
                       exchange_rate_date => $session.system_date ) as RevenueInTarget,
  $parameters.p_targetCurrency as TargetCurrency
}
where FlightDate >= '20250101'
```

- Query parameters become prompts (variables) in the consumer. The ABAP docs demo
  `DEMO_ANALYTICAL_QUERY` projects `DEMO_CDS_CUBE_VIEW` with the parameter `p_targetCurrency : abap.cuky`.
- `WHERE` restricts the query statically. User-selectable filters come from parameters and
  consumption annotations such as `@Consumption.filter` (`selectionType`, `multipleSelections`, `defaultValue`).
- The exact `currency_conversion` parameter list differs from the SQL function; check
  the keyword docs of your release. `exchange_rate_date` is supported; `client`, `round`,
  `decimal_shift`, `decimal_shift_back` and `error_handling` are not.

---

## 9. Hierarchies

- Parent-child hierarchies are modelled as CDS hierarchies (`define hierarchy`) on top of a
  dimension view and attached to the dimension field; see
  `domain/cds/references/table-functions-hierarchies.md`.
- Older models use `@ObjectModel.dataCategory: #HIERARCHY` with `@Hierarchy.parentChild` (verify).
- The engine handles hierarchy display and node totals; do not flatten hierarchies in SQL.

---

## 10. Exposure and Testing

| Goal | How |
|---|---|
| SAC live connection, analytical Fiori apps | Service definition exposing the query + service binding of type **InA** (verify exact binding label, e.g. *InA - UI*) |
| OData for custom UI | Analytical OData V4 service on the cube or a projection, with `$apply` (see `domain/odata/DOMAIN.md`) |
| Developer test (ADT) | Data preview of the cube; preview of the query in ADT |
| Classic test tools (on-premise) | Transaction `RSRT` with the generated name `2C<QUERYNAME>`, Fiori app *Query Browser* (verify) |
| Key users | *Custom Analytical Queries* app creates queries on released cubes |

---

## 11. Old vs New Query Model

| Aspect | `@Analytics.query: true` (old) | Transient view entity (new) |
|---|---|---|
| Status | Deprecated | Recommended from ABAP 7.57 |
| SQL artefact | Yes (DDIC-based or view entity) | None (transient) |
| Base | `#CUBE` (transient provider) or `#DIMENSION` | Projection on `#CUBE` or `#DIMENSION` |
| Annotations | Many `@AnalyticsDetails.query.*` and `@Consumption.*` | Fewer; typed literals and expressions |
| Syntax check | Weak; errors appear at runtime | Strong; errors at activation |
| Amount / quantity handling | Manual | Improved (`curr_to_decfloat_amount`, calculated units) |

Migrating: create the transient view entity on the same cube, move layout and formulas, compare
results in the consumer, then retire the old view. The generated technical name changes, so
SAC stories and Fiori tiles that point to the old query must be repointed (verify).

---

## 12. Checklist

1. Release ≥ 7.57 (or BTP ABAP) → new model; otherwise old model, stated as such.
2. Cube has `#CUBE`, measures with `@Aggregation.default`, units and currencies, foreign-key associations.
3. Dimension and text views exist for every dimension that needs attributes or texts.
4. DCL role on the cube; query with `#NOT_ALLOWED`.
5. Query name ≤ 28 characters; no associations; layout via axis and totals.
6. Calculated measures use `#FORMULA`.
7. Exposed through an InA service binding for SAC / analytical apps.

---

## Sources

| Topic | URL |
|---|---|
| `DEFINE TRANSIENT VIEW ENTITY` (analytical query) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENCDS_DEFINE_VIEW_AS_ANALYTICAL.html |
| Analytical projection views | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENCDS_ANALYTICAL_QUERY_APV.html |
| Measures and dimensions | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/ABENCDS_MEASURE_DIMENSION_APV.html |
| News in ABAP 7.57 (CDS) | https://help.sap.com/doc/abapdocu_latest_index_htm/latest/en-US/ABENNEWS-757-ABAP_CDS.html |
| `Analytics.query` (deprecated) | https://help.sap.com/docs/ABAP_Cloud/abap-cloud-docs_abap-keyword-documentation_abap-for-cloud-development/abencds_881299780-_anno.html |
| Implementing an analytical query | https://help.sap.com/docs/ABAP_Cloud/67127c83ae1a4917b6b65ec222416894/a208568685a2448abd4b9081e80c8f00.html |
