# SAP Analytics Cloud and Choosing the Analytics Stack

Read for: SAP Analytics Cloud (SAC) live vs import connections to S/4HANA and BTP ABAP, choosing embedded analytics vs BW/4HANA vs Datasphere (and Business Data Cloud), end-to-end authorization, performance anti-patterns in analytical models.

---

## 1. Decision: Where Should the Report Live?

| Requirement | Embedded analytics (S/4HANA / BTP ABAP) | BW/4HANA | SAP Datasphere |
|---|---|---|---|
| Operational, real-time reporting on one S/4HANA system | Best fit | Overkill | Possible (replication delay) |
| History, snapshots, data that S/4HANA archives | Weak | Good | Good |
| Several source systems, non-SAP data | No | Yes (ODP, SDA) | Best fit |
| Heavy calculations over large volumes | Loads the OLTP system | Separate system | Separate system |
| Reuse of existing BW content | — | Yes | Via BW bridge (verify) |
| Planning | SAC planning on live data limited (verify) | BPC / BW planning | SAC planning with Datasphere (verify) |

Recommend embedded analytics first for operational reporting in one system, and a warehouse
(Datasphere or BW/4HANA) when data must be combined, kept historically or offloaded. SAP Business
Data Cloud bundles Datasphere, SAC and SAP-managed data products (verify current packaging and
availability for the customer's contract before recommending it).

---

## 2. SAC Connections

| Aspect | Live data connection | Import data connection |
|---|---|---|
| Where data stays | In S/4HANA / BTP ABAP; SAC sends queries | Copied into SAC models |
| Freshness | Real time | As of last import (scheduled) |
| Source objects | Analytical queries (InA) | Queries / CDS views via import (verify supported objects) |
| Authorization | Source system authorization of the user (SSO) | SAC model data access control |
| Planning | Limited (verify) | Supported |
| Data volume limits | Source performance | Import limits per model (verify) |

### 2.1 Live connection to S/4HANA / BTP ABAP

From the BTP documentation *Configure Live Data Connection* (BTP ABAP environment example):

1. Requires the *BI Admin* role in SAC.
2. *Main Menu → Connection → +*, expand *Connect to Live Data*, select *SAP S/4 HANA*.
3. Connection type *Direct Connection*, host of the ABAP system, HTTPS port `443`, client.
4. Authentication *SAML Single Sign-on (Standard Compliant)*.

Prerequisites on the ABAP side (verify for the release): the query is exposed through a service
binding of type InA; SSO trust between SAC and the system; CORS / same-site cookie settings for the
browser connecting directly; the user has authorization for the query's cube (DCL) and for the
InA service.

### 2.2 Import connection

Use when data must be blended with other sources inside SAC, when the story must work without a
live connection, or for SAC planning on S/4HANA data. Import needs a technical connection (on-premise
through the SAP Analytics Cloud agent / Cloud Connector) (verify for the release).

---

## 3. Authorization End to End

```
SAC user ──SSO──► S/4HANA user
                    │
                    ├─ service / app authorization (business catalog or role) for the InA service
                    ├─ analytical query  (#NOT_ALLOWED — no own DCL)
                    └─ cube view DCL role (#CHECK)  ← row-level restriction applies here
                          └─ PFCG / IAM restrictions referenced in the DCL (e.g. company code)
```

- Row-level security belongs in the cube's DCL role; the query cannot have its own.
- In S/4HANA Cloud and BTP ABAP, business catalogs / IAM apps control who can run the service;
  in on-premise, PFCG roles for the service and the authorization objects used in the DCL (verify
  required S_RS_* or analytics-specific objects for your release).
- With import connections, the source authorization is evaluated for the technical import user only;
  rebuild row-level restrictions in SAC (data access control) or Datasphere (data access controls).
- Datasphere: the S/4HANA connection is shared by all users; restrict access with Datasphere spaces
  and data access controls, not with S/4HANA DCL.

---

## 4. Performance Anti-Patterns

| Pattern | Problem | Fix |
|---|---|---|
| Cube reading many large tables with to-many joins | Row explosion before aggregation | Join dimensions through associations; keep the fact granular and clean |
| Calculations in ABAP (virtual elements) in analytical models | Not pushed down; engine cannot aggregate | CDS expressions or query formulas |
| Ratios computed in the cube and summed | Wrong totals | `#FORMULA` in the query |
| No mandatory filter on large facts | Full scan on every drilldown | Parameters / mandatory prompts (date, company code) |
| Text joins instead of text associations | Duplicated rows, no language handling | `@ObjectModel.text.association` to a `#TEXT` view |
| Many dimensions on rows by default | Huge result sets | Put optional dimensions on `#FREE` |
| One query per tile with nearly identical layouts | Many objects to maintain | One cube, few queries; filters in the consumer |
| Live SAC stories with dozens of widgets on one page | Many parallel InA requests | Fewer widgets per page; linked analysis |
| Extracting the full fact every night | Load on the source | CDC or byElement delta |

Diagnose with the engine tools (on-premise `RSRT` with statistics, verify) and HANA plan
visualisation of the cube's SQL (`domain/hana-sqlscript/DOMAIN.md`).

---

## 5. Consumers Inside S/4HANA and BTP ABAP

| Consumer | Reads | Notes |
|---|---|---|
| Analytical Fiori apps (*Multidimensional Analysis* app) | Analytical query via InA | Generic grid on any released query |
| Fiori elements analytical list page / overview page cards | Analytical OData service on the cube or a projection | Uses `@UI.chart`, `@UI.presentationVariant`; see `domain/fiori-sapui5/DOMAIN.md` |
| KPI tiles (key user app *Manage KPIs and Reports*) | Analytical query | Thresholds and target values defined by key users |
| SAC embedded in S/4HANA (verify edition and scope) | Analytical queries live | Limited compared with a full SAC tenant |
| ABAP code | Cube or underlying view with ABAP SQL | The query itself is transient and cannot be selected |

Rules:

- Pick the consumer first; it decides whether you build an analytical query (InA) or an
  analytical OData service.
- Analytical OData services aggregate with `$apply` on the server; they do not use the
  analytical engine's formulas, so calculated measures may need to be repeated in CDS (verify for
  your release).
- Keep one cube as the single source for both paths so numbers match.

---

## 6. Typical Answer Patterns

**"I need a KPI tile / report on S/4HANA data."** Ask: environment and release, consumer (Fiori
app, SAC), real time or history. Then: cube on released `I_*` views → DCL on the cube → analytical
query → InA service binding → app or SAC live story.

**"Get S/4HANA data into Datasphere."** Ask: Cloud Public Edition or on-premise / private cloud,
which business objects, delta needed. Then: SAP-delivered extraction view if one exists;
otherwise a custom extraction view with CDC annotations → `SAP_COM_0532` (cloud) or connection via
Cloud Connector (on-premise) → replication flow.

**"Should we keep BW?"** Compare existing BW content, history needs, sources, and the target
architecture (Datasphere / Business Data Cloud). State that licensing and roadmap questions need
SAP's current statements (verify), not recalled facts.

---

## 7. Checklist

1. Consumer and connection type decided (live vs import) with reasons.
2. Authorization traced from the SAC user to the cube's DCL role.
3. Mandatory filters and sensible default layout on large models.
4. Calculated measures as formulas in the query.
5. Stack choice (embedded / BW / Datasphere) justified by source count, history and volume.
6. Unconfirmed product packaging and limits marked "(verify)" and checked against SAP Help.

---

## Sources

| Topic | URL |
|---|---|
| Configure live data connection (SAC ↔ BTP ABAP) | https://help.sap.com/docs/BTP/65de2977205c403bbc107264b8eccf4b/e8cfea3dd8564c99b8cc8193ac896fa6.html |
| Integrating CDS views using SAP Datasphere | https://help.sap.com/docs/SAP_S4HANA_CLOUD/0f69f8fb28ac4bf48d2b57b9637e81fa/f509eddda867452db9631dae1ae442a3.html |
| Implementing an analytical query | https://help.sap.com/docs/ABAP_Cloud/67127c83ae1a4917b6b65ec222416894/a208568685a2448abd4b9081e80c8f00.html |
