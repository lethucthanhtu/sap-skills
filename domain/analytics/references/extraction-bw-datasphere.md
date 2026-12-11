# Extraction — CDS Views to BW/4HANA, Datasphere and ETL Tools

Read for: `@Analytics.dataExtraction.enabled`, change data capture (`changeDataCapture.automatic` / `.mapping`), timestamp delta (`delta.byElement.*`), ODP context `ABAP_CDS`, delta queue (ODQ), BW/4HANA source system and ADSO design, Datasphere replication flows and `SAP_COM_0532`, S/4HANA Cloud allowlists.

---

## 1. Two Delta Mechanisms

| Mechanism | Annotations | How deltas are found | Typical consumers |
|---|---|---|---|
| Timestamp delta (ODP) | `@Analytics.dataExtraction.delta.byElement.*` | A date/time element of the view is compared with the last extraction | BW/4HANA, BW via ODP `ABAP_CDS` |
| Change data capture (CDC) | `@Analytics.dataExtraction.delta.changeDataCapture.*` | Database triggers record changes in the tables under the view | Datasphere replication flows, SAP Data Intelligence, SLT, BW (verify for your release) |

The keyword documentation describes CDS extraction as "a technical mean to calculate delta tuple
on an ABAP Core Data Service" that "can be picked up by different ETL tools". Applications only
mark the view as extraction-enabled and tell CDC which tables and columns to watch.

---

## 2. `@Analytics.dataExtraction.enabled`

| Property | Value (keyword docs, S/4HANA 2025) |
|---|---|
| Scope | `#VIEW`, `#TABLE_FUNCTION`, `#HIERARCHY` |
| Type / default | Boolean, default `true` |
| API state | `RELEASED_FOR_KEY_USER_APPS` |

Rules from the documentation:

- Do not add the annotation to arbitrary views — only to views explicitly released for extraction.
- Design extraction views by simplification principles, not as one-to-one copies of classic extractors.
- Extraction views should be released with contract **C1** (or created by and released for key user
  apps), so upgrades do not break consumers. When releasing with C1 under *Properties → API State*,
  choose visibility **Use in Key User Apps**: only C1-released extraction views with this visibility
  are exposed in S/4HANA Cloud.

List extraction-enabled views in a system by reading the CDS view `I_DataExtractionEnabledView`
(SAP Data Intelligence documentation).

---

## 3. Change Data Capture (CDC)

### 3.1 Automatic

For simple views (for example projections) whose key fields are the key fields of the underlying
table:

```abap
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Sales order header for extraction'
@Analytics.dataCategory: #FACT
@Analytics.dataExtraction.enabled: true
@Analytics.dataExtraction.delta.changeDataCapture.automatic: true
define view entity ZI_SalesOrderExtr
  as select from zsales_hdr
{
  key sales_order  as SalesOrder,
      customer     as Customer,
      created_on   as CreatedOn,
      @Semantics.amount.currencyCode: 'Currency'
      net_amount   as NetAmount,
      currency     as Currency
}
```

### 3.2 Mapping (views with joins)

For views with joins, every underlying table's key fields must be mapped to view fields. Annotation
definition as published by SAP:

```
dataExtraction: {
  enabled : Boolean default true;
  delta : {
    changeDataCapture : {
      automatic : Boolean default true;
      mapping : {
        role         : String(30) enum { MAIN; LEFT_OUTER_JOIN_TO_ONE_JOIN; };
        table        : String(30);
        viewElement  : array of ElementRef;
        tableElement : array of ElementRef;
        filter : {
          tableElement : ElementRef;
          operator     : String(11) enum { EQ; NOT_EQ; GT; GE; LT; LE; BETWEEN; NOT_BETWEEN; } default #EQ;
          value        : String(45);
          highValue    : String(45);
        };
      };
    };
  };
};
```

Example (header + item; the mapping is an array, one entry per table):

```abap
@Analytics.dataCategory: #FACT
@Analytics.dataExtraction.enabled: true
@Analytics.dataExtraction.delta.changeDataCapture.mapping: [
  { table: 'ZSALES_ITM', role: #MAIN,
    viewElement:  [ 'SalesOrder', 'SalesOrderItem' ],
    tableElement: [ 'sales_order', 'item' ] },
  { table: 'ZSALES_HDR', role: #LEFT_OUTER_JOIN_TO_ONE_JOIN,
    viewElement:  [ 'SalesOrder' ],
    tableElement: [ 'sales_order' ] }
]
define view entity ZI_SalesItemExtr
  as select from zsales_itm as i
    left outer to one join zsales_hdr as h on h.sales_order = i.sales_order
{
  key i.sales_order as SalesOrder,
  key i.item        as SalesOrderItem,
      h.customer    as Customer,
      i.net_amount  as NetAmount,
      i.currency    as Currency
}
```

- `#MAIN` is the table that defines the view's granularity; `#LEFT_OUTER_JOIN_TO_ONE_JOIN` covers
  to-one joined tables whose changes must also produce a delta.
- `filter` restricts which table rows are relevant (for example a document category).
- The array-of-objects notation above follows the annotation definition; check the exact syntax
  against an SAP-delivered extraction view in your system (verify).
- Triggers are created when the first subscriber starts a CDC extraction; several subscribers share
  one extraction process (Datasphere documentation).

---

## 4. Timestamp Delta for ODP (`delta.byElement`)

| Annotation | Purpose |
|---|---|
| `Analytics.dataExtraction.delta.byElement.name` | Element (date/time stamp) that identifies changed records |
| `Analytics.dataExtraction.delta.byElement.maxDelayInSeconds` | Safety interval for records committed late |
| `Analytics.dataExtraction.delta.byElement.detectDeletedRecords` | Detects deletions; SAP recommends it only if no other way exists and after performance tests |
| `Analytics.dataExtraction.delta.byElement.ignoreDeletionAfterDays` | Limits how far back deletions are detected |

```abap
@Analytics.dataCategory: #FACT
@Analytics.dataExtraction.enabled: true
@Analytics.dataExtraction.delta.byElement.name: 'LastChangedAt'
@Analytics.dataExtraction.delta.byElement.maxDelayInSeconds: 1800
define view entity ZI_DocumentExtr ...
```

The delta element must be a reliable change timestamp of every relevant table; a creation date
misses changes. Prefer CDC when the source tables have no such field.

---

## 5. BW/4HANA via ODP (`ABAP_CDS` context)

From the BW/4HANA documentation:

- The ODP context `ABAP_CDS` provides annotated CDS views from S/4HANA and S/4HANA Cloud to BW/4HANA.
- Full extraction and direct access need `@Analytics.dataCategory` and
  `@Analytics.dataExtraction.enabled`. Delta needs the `delta.byElement.*` annotations.
- Minimum source releases: full extraction from SAP NetWeaver 7.4 SPS08 / 7.5 (SPS02 recommended) /
  BW/4HANA 1.0; delta extraction from SAP NetWeaver 7.5 SPS05 / BW/4HANA 1.0 SPS01.
- `ABAP_CDS` supports only after-image deltas (delta processes AIM and AIMD). These cannot be loaded
  directly into a data mart DataStore object; put a **standard DataStore object with change log**
  in between.
- With full loads and physical deletions in the source, select **Snapshot Support** on the ADSO to
  avoid inconsistencies.
- Delta can run as real-time replication in streaming mode when the DTP is in a streaming process
  chain, triggered by the delta queue (ODQ).

Typical BW/4HANA flow:

```
S/4HANA CDS view (extraction-enabled)
  → ODP source system, context ABAP_CDS → DataSource
  → DTP → standard ADSO (change log) → DTP → data mart ADSO / CompositeProvider → BW query
```

Monitor the delta queue in the source with transaction `ODQMON` (Delta Queue Monitor).

---

## 6. SAP Datasphere

### 6.1 From S/4HANA Cloud Public Edition (`SAP_COM_0532`)

From the S/4HANA Cloud documentation *Integrating CDS Views Using SAP Datasphere*:

- Communication scenario **SAP_COM_0532**; Datasphere subscribes to public CDS views and consumes
  full and delta data through the CDC component (also used by the CDI API).
- Annotations required:
  - simple projection views: `@Analytics.dataExtraction.enabled` + `...changeDataCapture.automatic`
  - views with joins: `@Analytics.dataCategory` + `@Analytics.dataExtraction.enabled` + `...changeDataCapture.mapping`
- Create at least one authorization group with a CDS view allowlist (configuration activity
  *Define Allowlists for CDS View Extraction*). Views outside the group are not visible in the
  `CDS_EXTRACTION` folder used to add sources to a replication flow. Not needed when subscribing
  through the ABAP SQL service.
- Steps: communication user → communication system (*Inbound Only*) → communication arrangement
  for `SAP_COM_0532` → Datasphere connection of type SAP ABAP.
- The connection is shared by all Datasphere users; Datasphere controls access through its own
  policy management.

### 6.2 From S/4HANA on-premise / private cloud

- Datasphere connects with an SAP S/4HANA On-Premise or SAP ABAP connection through the Cloud
  Connector, and replication flows read extraction-enabled CDS views via CDC (verify connection
  type names and required DMIS / SP level for your release).
- Datasphere can also consume BW/4HANA content (BW bridge / BW Modernization) (verify).

### 6.3 Replication flow vs remote table

| Need | Choose |
|---|---|
| Persisted copy with delta | Replication flow from `CDS_EXTRACTION` |
| Small, rarely used data, always current | Remote table (federation; CDS view entities exposed via ABAP SQL service) |
| Harmonised model across sources | Replicate, then model in Datasphere views / analytic models |

---

## 7. Other Consumers

- SAP Data Intelligence and SLT use the same CDC annotations (*Loading and Replicating Data from
  ABAP CDS Views*); the Data Intelligence page states this applies to S/4HANA, not S/4HANA Cloud.
- Third-party tools should use released ODP/CDC paths. SAP restricts ODP RFC use by third-party
  applications — check the current SAP policy before recommending it (verify; do not quote a note
  number from memory).

---

## 8. Anti-Patterns

| Pattern | Problem | Fix |
|---|---|---|
| `dataExtraction.enabled` on every view | Uncontrolled extraction surface | Only dedicated, C1-released extraction views |
| Extraction view with joins but only `automatic` | Changes in joined tables are missed | `changeDataCapture.mapping` per table |
| Creation date as `byElement.name` | Changes never extracted | Change timestamp or CDC |
| `detectDeletedRecords` by default | Expensive | Use only when deletions cannot be found otherwise |
| ODP `ABAP_CDS` delta straight into a data mart ADSO | After-image delta not supported there | Standard ADSO with change log first |
| Replicating SAP tables directly in S/4HANA Cloud | Not allowed / not upgrade-stable | Released extraction views |
| Extracting the analytical query | Query is transient, not extractable | Extract the cube or a dedicated extraction view |

---

## 9. Checklist

1. Target consumer known (BW/4HANA, Datasphere, other) → delta mechanism chosen.
2. View: `@Analytics.dataCategory`, `@Analytics.dataExtraction.enabled: true`, CDC or byElement annotations.
3. Join views: one mapping entry per table with key mapping.
4. Released (C1, *Use in Key User Apps*) when consumers depend on it across upgrades.
5. Cloud: allowlist + `SAP_COM_0532`; on-premise: connection and Cloud Connector.
6. BW: standard ADSO with change log before data mart; snapshot support for full loads with deletions.

---

## Sources

| Topic | URL |
|---|---|
| `ODQMON` delta queue monitor (SAP Help) | https://help.sap.com/docs/ABAP_PLATFORM/621bb4e3951b4a8ca633ca7ed1c0aba2/a2d154fc45c6402d9a524a5b85c0e91d.html |
| `Analytics.dataExtraction.enabled` | https://help.sap.com/docs/ABAP_Cloud/abap-cloud-docs_abap-keyword-documentation_abap_keyword_documentation_classic/abencds_2140431020_anno.html |
| Transferring data via ODP (ABAP CDS views) — BW/4HANA | https://help.sap.com/docs/SAP_BW4HANA/c785be6ce177492a825d45527a2a389d/af11a5cb6d2e4d4f90d344f58fa0fb1d.html |
| Integrating CDS views using SAP Datasphere | https://help.sap.com/docs/SAP_S4HANA_CLOUD/0f69f8fb28ac4bf48d2b57b9637e81fa/f509eddda867452db9631dae1ae442a3.html |
| Loading and replicating data from ABAP CDS views (CDC annotation definition) | https://help.sap.com/docs/SAP_DATA_INTELLIGENCE/3a65df0ce7cd40d3a61225b7d3c86703/55b2a17f987744cba62903e97dd99aae.html |
