# HANA Cloud, HDI Containers and Federation

Read for: HANA Cloud vs HANA 2.0 differences, HDI containers and the deploy model,
`.hdiconfig`, `.hdbgrants`, `.hdbsynonym`, cross-container and cross-schema access, undeploy,
Database Explorer and HANA Cloud Central, data lake, and remote data through Smart Data Access /
virtual tables.

Not for data owned by an ABAP application (S/4HANA tables): use ABAP SQL, CDS or AMDP
(DOMAIN.md Rule R1). Plug-in, procedure and option names below are search hints. Confirm them in
the HDI reference for your HANA Cloud QRC or HANA 2.0 SPS.

---

## 1. HANA Cloud vs HANA 2.0: What Changes for a Developer

| Topic | SAP HANA Cloud | SAP HANA 2.0 (on-prem / private) |
|---|---|---|
| Release cadence | Quarterly release cycles (QRC), managed upgrades | Support package stacks (SPS) that you install |
| Provisioning | BTP subaccount → instance; managed in HANA Cloud Central | Your own hardware or hyperscaler VM |
| Tenancy | One database per instance (each instance is equivalent to a single tenant database; create several instances for several databases) | System DB + tenant databases (MDC) |
| App deployment | HDI containers via BTP (Cloud Foundry / Kyma), CAP | HDI on XS advanced, or catalog objects; legacy XS classic repository |
| XS classic / `.xsjs` / repository objects | Not available | Deprecated, still present on older systems |
| Scripted calculation views | Not supported | Deprecated |
| Admin tools | HANA Cloud Central, Database Explorer, SQL console | HANA Cockpit, Database Explorer, HANA Studio (legacy) |
| Storage tiers | In-memory, NSE (page-loadable), data lake (relational and files) | In-memory, NSE, extension node / dynamic tiering |
| OS access, file system | None | Customer-managed |

Migration of XS classic / repository content to HANA Cloud means re-modelling as HDI artifacts.
SAP provides the "SAP HANA Application Migration" extension for Visual Studio Code (XS classic to HANA native or CAP). It converts attribute, analytic and scripted calculation views to graphical calculation views; AFL models and decision tables need manual conversion.

---

## 2. HDI in One Picture

```text
BTP service instance (hana, plan hdi-shared)
  └─ HDI container  = runtime schema  MYAPP_HDI_DB_1
                    + hidden #DI schema (build metadata)
                    + object owner     MYAPP_HDI_DB_1#OO      (owns all objects)
                    + runtime users    (bound to the app via the service binding)
db module (in the MTA or CAP project)
  ├─ src/.hdiconfig            suffix → build plug-in map
  ├─ src/*.hdbtable, *.hdbview, *.hdbprocedure, *.hdbcalculationview, *.hdbrole …
  ├─ cfg/*.hdbgrants, *.hdbsynonymconfig   (deployment-time configuration)
  ├─ undeploy.json             allow-list of artifacts that may be deleted
  └─ package.json              start script runs @sap/hdi-deploy
```

Principles:
- Artifacts are **declarative**. The deployer computes the difference and creates, alters or
  drops objects. Do not run `CREATE TABLE` by hand in a container schema.
- The container schema name is **generated**. Code must never hard-code it. Use unqualified
  names inside the container and synonyms for anything outside it.
- Objects are owned by `#OO`. Application users get access through roles (`.hdbrole`) that are
  granted on binding or through `.hdbgrants`.

---

## 3. `.hdiconfig` and Common Artifact Types

`.hdiconfig` maps file suffixes to build plug-ins. All suffixes starting with `hdi` are reserved.

| Suffix | Plug-in | Creates |
|---|---|---|
| `.hdbtable` | `com.sap.hana.di.table` | Table |
| `.hdbview` | `com.sap.hana.di.view` | SQL view |
| `.hdbprocedure` | `com.sap.hana.di.procedure` | SQLScript procedure |
| `.hdbfunction` | `com.sap.hana.di.function` | Scalar or table function |
| `.hdbcalculationview` | `com.sap.hana.di.calculationview` | Calculation view |
| `.hdbrole` | `com.sap.hana.di.role` | Container role |
| `.hdbsynonym` | `com.sap.hana.di.synonym` | Synonym |
| `.hdbsynonymconfig` | `com.sap.hana.di.synonym.config` | Synonym target configuration |
| `.hdbgrants` | Read by the deployer, not a build plug-in | Grants from outside the container |
| `.hdbtabledata` + CSV | `com.sap.hana.di.tabledata` | Initial or configuration data |
| `.hdbanalyticprivilege` | `com.sap.hana.di.analyticprivilege` | Row-level security for calculation views |

Typical `.hdiconfig` excerpt:

```json
{
  "file_suffixes": {
    "hdbtable":     { "plugin_name": "com.sap.hana.di.table" },
    "hdbprocedure": { "plugin_name": "com.sap.hana.di.procedure" },
    "hdbsynonym":   { "plugin_name": "com.sap.hana.di.synonym" }
  }
}
```

Pin `plugin_version` only if your team must stay on an older build. CAP generates `.hdiconfig`
for you through `cds build`.

---

## 4. Access Outside the Container: Grants and Synonyms

Cross-schema or cross-container access always takes three pieces:

1. A **service** that can grant privileges: another HDI container's service, or a
   **user-provided service (UPS)** whose user holds the needed privileges WITH GRANT OPTION.
2. A **`.hdbgrants`** file that names that service and grants privileges or roles to the
   container's object owner (to build views on top) and to the application user (to read at runtime).
3. A **`.hdbsynonym`** (plus `.hdbsynonymconfig` for the schema) so container code can use a stable
   local name.

`.hdbgrants` (shape as in SAP's collaborative development tutorial; role names are examples):

```json
{
  "UPS_GENERIC": {
    "object_owner":     { "roles": ["genericRoleForOO"] },
    "application_user": { "roles": ["genericRoleForAP"] }
  }
}
```

Other keys in the same structure: `schema_privileges`,
`object_privileges`, `schema_roles`, `system_privileges`, `global_roles`, `global_object_privileges`. In current
deployer versions `schema_roles` supersedes `container_roles`. `.hdbrevokes` (deployer 3.8+)
removes grants.

`.hdbsynonym` with configuration:

```json
// src/inventory.hdbsynonym
{ "SInventory": { "target": { "object": "INVENTORY" } } }

// cfg/inventory.hdbsynonymconfig
{ "SInventory": { "target": { "object": "INVENTORY", "schema.configure": "UPS_GENERIC/schema" } } }
```

Rules:
- The object owner needs privileges **WITH GRANT OPTION** if container views built on the
  external object are themselves granted to application users. A missing grant option is the
  classic "insufficient privilege" error at deploy time.
- Grant **roles**, not long lists of object privileges. A role in the source container that
  carries a grant option must be named with a trailing `#`; such a role can only be granted to the container object owner (`<container>#OO`).
- Keep the UPS credentials in the BTP service instance, never in the repository. Map the UPS
  name per landscape through MTA `SERVICE_REPLACEMENTS` (an MTA resource group) instead of renaming files.

---

## 5. Deploying with `@sap/hdi-deploy`

- The db module's `package.json` starts the deployer (`node node_modules/@sap/hdi-deploy/deploy.js`).
  In an MTA it runs as a task-like app or deployer module and stops after deploying.
- Locally, bind with a `default-env.json` or `cds bind` and run `npm start` in the db module.
  The binding file holds credentials, so keep it out of git.
- **Undeploy**: removing a file does not drop the object unless it is listed in `undeploy.json`
  (or the deployer runs with `--auto-undeploy`). Use `undeploy.json` so a
  deleted file cannot silently drop a table with data.
- Table changes: the table plug-in alters in place where it can. For incompatible changes
  (type narrowing, key change) it may copy data or fail. Test against a copy of production-like
  data. Use `.hdbmigrationtable` for explicit versioned migrations
  of large tables.
- CAP projects: `cds build --production` generates `gen/db` with HDI artifacts, then deploy with
  `cf deploy` (MTA) or `cds deploy --to hana`. Do not hand-edit generated artifacts.

---

## 6. Tooling

| Tool | Use |
|---|---|
| HANA Cloud Central | Create, start or stop instances, sizing, allowed IPs, alerts |
| SAP HANA Database Explorer | Browse catalog and HDI containers, SQL console, debug procedures, import/export |
| SQL Analyzer (VS Code / BAS extension) | Visualize plans; replaces the PlanViz perspective of the deprecated HANA studio |
| `EXPLAIN PLAN`, `M_SQL_PLAN_CACHE`, `M_EXPENSIVE_STATEMENTS` | Plan and runtime analysis; see `references/calcviews-performance.md` |
| BAS / VS Code with SAP HANA extensions | HDI project editing, build and deploy |
| hana-cli (community) | Scripting container inspection (SAP-samples project `hana-developer-cli-tool-example`, published on npm) |

Allowed connections: new HANA Cloud instances may restrict inbound IPs. Configure "allowed
connections" before connecting from local tools or other clouds.

---

## 7. Data Lake and Tiering

| Tier | What | When |
|---|---|---|
| In-memory column store | Default | Hot data, interactive analytics |
| NSE (page loadable) | Columns or partitions loaded on demand from disk | Warm data in the same table, lower memory cost |
| Data lake, relational engine | SQL analysis of large storage volumes, based on SAP IQ; integrated with the HANA database ("SAP HANA DB-Managed") or standalone | Large cold or historical data, still queried with SQL |
| Data lake Files | Object storage for files (Parquet, CSV …) | Raw or staging files, sharing with other engines |

Access to the relational data lake from HANA is through remote tables or virtual tables. Measure
query patterns before tiering. Joins across tiers move data and can be slow.

---

## 8. Smart Data Access and Virtual Tables

- **Remote source**: a connection definition (`CREATE REMOTE SOURCE … ADAPTER "hanaodbc"`
  for HANA-to-HANA; other adapters for other databases). On-prem sources are reached through
  Cloud Connector (SDA, for example HANA on-premise) or the Data Provisioning Agent (SDI, required for SDI connections).
- **Virtual table**: a local name for a remote object that is queried at runtime:
  `CREATE VIRTUAL TABLE "V_ORDERS" AT "REMOTE_SRC"."<NULL>"."SCHEMA"."ORDERS";`.
  In HDI, use `.hdbvirtualtable` and its config file `.hdbvirtualtableconfig`.
- **Replication** of remote data (SDI flowgraphs, remote subscriptions, or replica tables) is
  for when remote latency or load is unacceptable.
- Filters and aggregations are pushed to the remote source only when the adapter supports them.
  Check the plan for "remote row scan" with a large row count.
- Credentials of remote sources belong to a technical user with least privilege, and
  remote-source privileges are granted through roles.

---

## 9. Security Basics

- Applications connect with the HDI **runtime user** from the binding. Never use `DBADMIN` or a
  personal user from an app.
- Restrict `DBADMIN` usage to administration, and create named admin users with specific
  privileges.
- Row-level security: analytic privileges for calculation views, or filter in the app
  layer (CAP `@restrict`), but do not mix both without a reason.
- Audit policies and encryption are configured per instance. Confirm what HANA Cloud enables by
  default for your QRC before stating it.

---

## 10. Review Checklist

| Check | Pass when |
|---|---|
| Product stated | HANA Cloud (QRC) vs HANA 2.0 (SPS) vs HANA under S/4HANA |
| Ownership | Not HDI/native objects for ABAP-owned data |
| No hard-coded schema | Unqualified names inside container; synonyms outside |
| Grants | `.hdbgrants` via a service; grant option where views are re-granted |
| Undeploy controlled | `undeploy.json` used; no silent drops |
| Credentials | Bindings and UPS, none in git |
| Federation measured | Plan checked for pushdown before choosing virtual tables |

Related: `references/sqlscript-amdp.md`, `references/calcviews-performance.md`,
`domain/cap/DOMAIN.md`, `domain/btp/DOMAIN.md`.
