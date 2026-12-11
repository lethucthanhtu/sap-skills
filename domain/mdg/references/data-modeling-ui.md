# MDG Data Modeling, UI, Change Request Types and Replication

Read for: entity types and storage/use types, reuse vs flex mode, extending a data model with a
custom field or entity, generated tables, UI configuration (Web Dynpro / FPM and Fiori),
CR type set-up, editions, key and value mapping, and DRF replication design.

Scope: MDG on S/4HANA in **classic mode**, and MDG 9.x on ECC where noted. MDG, cloud edition and
cloud-ready mode do not use MDGIMG data-model Customizing; see section 9. Every transaction,
view cluster and class name below is a search hint (DOMAIN.md Rule R2): confirm it in your
system and release.

---

## 1. Data Model Building Blocks

| Object | What it is | Where to look |
|---|---|---|
| Data model | Container of entity types, attributes, relationships and hierarchies (e.g. `BP`, `MM`, `0G`) | MDGIMG → General Settings → Data Modeling → Edit Data Model |
| Entity type | One governed object or sub-object (e.g. `MATERIAL`, `MARAPLANT`, `BP_HEADER`) | Same view cluster |
| Attribute | A field of an entity type, typed by a data element | Same |
| Relationship | Leading, qualifying, referencing or foreign-key link between entity types | Same |
| Reuse active area | ERP tables that hold active data in reuse mode (e.g. `MATERIAL`) | Entity type or data-model level |
| Generated tables | Staging (and, in flex mode, active) tables MDG generates per entity type | Generate Data-Model-Specific Structures |

After any change: **activate the data model**, then regenerate the data-model-specific structures.
The workflow, UI and BRF+ objects that reference new fields are separate steps.

---

## 2. Storage and Use Types

| Type | Changeable | Generated tables | Edition / staging | Typical use |
|---|---|---|---|---|
| 1 | Via change request | Yes | Yes | Main governed entity (e.g. `MATERIAL` in `MM`) |
| 2 | Without CR (check-table style) | Yes (check/text) | No | Small value lists governed inside MDG |
| 3 | Not changeable in MDG | No | No | Reuse of existing check tables as value sources |
| 4 | Via another entity type | Yes | Follows its type-1 parent | Dependent data; must be the to-entity of a leading relationship from a type 1 entity |

Rules that commonly bite:
- A type 4 entity cannot be assigned to a data element; it is reached through its leading
  relationship.
- Type 3 entity types are for values only. Do not expect MDG to create or govern them.
- Changing the storage type of an entity type with existing data is a migration, not a
  Customizing tweak. Test it in a sandbox first (verify the supported path for your release).

---

## 3. Reuse Mode vs Flex Mode

| | Reuse mode | Flex mode |
|---|---|---|
| Active data | ERP tables (`MARA`, `BUT000`, `LFA1` …) | MDG-generated tables (`USMD_ACTIVE = 1`) |
| Inactive (staging) data | MDG-generated tables | MDG-generated tables (`USMD_ACTIVE = 0`) |
| Set by | Reuse active area on the data model or entity type | Reuse active area `MDG`, or none |
| Allowed for | Storage types 1, 2 and 4 | Any generated type |
| Typical domains | BP, material, finance objects that ERP must use | Custom objects, data used only for governance or distribution |
| Write to ERP | Access class maps staging → ERP on activation | None: you replicate if ERP needs it |

Constraints:
- If a type 1 entity has no reuse active area, its dependent type 4 entities cannot have one.
- In reuse mode an **access class** reads and writes the ERP tables. Standard data models ship
  one; custom reuse entities need a custom access class (verify the interface name in SE24
  for your release, for example by searching `IF_USMD_PP_ACCESS`).
- A field added in reuse mode must exist in the ERP table first (append or customer include)
  and must be mapped in the access class or the SMT mapping, otherwise it is never activated.

Pick flex mode when the data does not have to exist as ERP master data in the hub, and reuse
mode when the hub's own business processes post with it.

---

## 4. Adding a Custom Field (Classic Mode, Reuse Entity)

Ordered checklist:

1. **ERP table**: add the field to the reuse table through an append or customer include (for
   material, the `MARA` / `MARC` customer include; confirm the include name in SE11).
2. **Data model**: add the attribute to the entity type in MDGIMG → Data Modeling → Edit Data
   Model. Use a data element with the same domain as the ERP field.
3. **Activate** the data model and **generate** the data-model-specific structures.
4. **Mapping**: for reuse entities, extend the SMT mapping or access class so staging maps to
   ERP and back (check the standard mapping in MDGIMG → Data Modeling → Define Mapping
   (verify node name)).
5. **UI**: add the field to the UIBB in the FPM configuration (section 5) or to the Fiori app
   through extensibility.
6. **Rules**: add BRF+ checks and derivations if needed (`references/brfplus-validations.md`).
7. **Replication**: extend the outbound interface (IDoc segment or SOA service enhancement) and
   the receiver mapping (section 8).
8. **Search and duplicate check**: add the field to the search view and match profile if users
   search on it.
9. **Transport**: data model, generated objects, UI configuration, BRF+ and DRF Customizing go in
   one consistent set. Generated tables are rebuilt in the target system after import.

Common mistakes: activating the data model without regenerating structures, which produces
runtime short dumps in the UI; and forgetting step 4, where the field shows in the CR but
never reaches `MARA`.

---

## 5. User Interface

| UI type | When | Configure with |
|---|---|---|
| Web Dynpro ABAP + FPM (single-object maintenance) | Classic mode, all domains | FPM application configuration, UIBBs, context-based adaptation (CBA) |
| Fiori apps for MDG (BP, product) | S/4HANA classic mode where shipped | Fiori launchpad + app extensibility (verify per domain/release) |
| Fiori apps for cloud-ready mode | Cloud-ready mode | Key-user extensibility; no FPM |

FPM guidance:
- Copy SAP's application configuration into the customer namespace. Do not modify SAP's
  configuration in place. Register the copy as the UI for the CR type and entity type in
  MDGIMG → UI Modeling → Define UI for... (verify exact node names per release).
- Use **context-based adaptation** to show or hide fields per CR type, workflow step or
  user role instead of building many separate UIs.
- Field properties (mandatory, read-only, hidden) are best set per CR step in
  MDGIMG → Process Modeling → Change Requests → Configure Properties of Change Request Step,
  not hard-coded in a feeder class.
- Custom feeder classes are a last resort. They are fragile across upgrades.

---

## 6. Change Request Types

A CR type ties together a data model, main entity type, single or multiple object processing,
a workflow template, and step properties.

Design guidance:
- **One CR type per business event**: create, change, block or mark for deletion. Do not use one
  CR type with branching logic.
- For a rule-based workflow, the CR type uses workflow template `WS60800086`. Decision tables are
  generated per CR type in `USMD_SSW_RULE` (see `references/brfplus-validations.md` §6).
- Name CR types in the customer namespace (`Z...`) and keep SAP's sample CR types as reference.
- Set the **entity types** that the CR type may change. Fewer entities means a smaller
  lock scope and simpler validations.
- Single object vs multiple objects: mass changes use multiple-object CR types or mass
  processing, not many single CRs.

---

## 7. Editions and Hierarchies

- **Editions** apply to time-dependent financial objects (e.g. `0G` data model: cost center,
  profit center, GL account). An edition has a validity start date. CRs are assigned to
  an edition, and replication can be timed by edition.
- Only entity types whose edition setting is on in the data model are edition-dependent.
  Business partner and material are not edition-based.
- Hierarchies (e.g. cost center groups) are maintained in a CR like any other entity type.
  Decide early whether hierarchy changes need their own CR type.

---

## 8. Key Mapping, Value Mapping and DRF Replication

| Topic | Purpose | Where |
|---|---|---|
| Key mapping | Links the hub ID to the receiver ID when they differ | MDGIMG → General Settings → Key Mapping; UI: key mapping search |
| Value mapping | Translates code lists (e.g. region, unit) per receiver | MDGIMG → General Settings → Value Mapping |
| Business system | Logical receiver; tied to a logical system / RFC destination | `DRFIMG` → Define Business Systems |
| Replication model | Which objects go to which systems via which outbound implementation | `DRFIMG` → Define Replication Models |
| Outbound implementation | The channel (IDoc, SOA service, RFC) for one object type | Delivered by SAP; custom via an outbound class implementing `IF_DRF_OUTBOUND`, registered in `DRFIMG` → Define Outbound Implementations |
| Filters | Restrict what each receiver gets (explicit, segment) | Replication model → filter objects |
| Manual replication | Re-send by selection | `DRFOUT` |
| Monitoring | Logs per run | `DRFLOG`; IDocs in `WE02`/`BD87`; SOA in `SRT_MONI` |

Design guidance:
- **One replication model per receiver group** with the same object scope. Too many active
  models make it hard to see why something was sent twice.
- Use **filters** instead of receiver-side rejection.
- For BP, customer and supplier, prefer the SOA or IDoc implementations SAP delivers for your
  release. Confirm which ones are supported or deprecated (verify on help.sap.com).
- Key mapping is mandatory when the receiver numbers objects independently. Plan it before
  go-live; filling it in afterwards is a data migration.
- Replication is triggered on CR activation. A failed replication does **not** roll back the
  CR. Monitor `DRFLOG` and define who reprocesses errors.

---

## 9. MDG Cloud Edition and Cloud-Ready Mode

- **Cloud-ready mode** was introduced in MDG on S/4HANA 2023 as an alternative to classic mode.
  It is built on ABAP Cloud and Fiori. At introduction it covered business partner data
  (verify the current scope for your release). It is switched on in Customizing under the new
  node "Cloud-Ready Mode in SAP MDG", and the earlier settings move under "Classic Mode in
  SAP MDG".
- **SAP MDG, cloud edition** runs only in cloud-ready mode.
- What does **not** carry over from classic mode: MDGIMG data-model editing, FPM UIs,
  `USMD_SSW_RULE` rule-based workflow and USMD BAdIs. Processes use SAP-delivered apps,
  key-user extensibility and, optionally, SAP Build Process Automation (verify each item for
  your release).
- Mixed operation: a domain switched to cloud-ready mode follows the cloud-ready apps. Do not
  design a custom process that needs to finish a cloud-ready process in a classic-mode app.

---

## 10. Review Checklist

| Check | Pass when |
|---|---|
| Deployment and mode stated | S/4HANA vs ECC vs cloud edition, release, classic vs cloud-ready |
| Storage type justified | Type per entity explained; no type 3 entity expected to be maintained |
| Reuse field has ERP field + mapping | Steps 1 and 4 in §4 done |
| UI change uses a customer copy + CBA | No SAP configuration modified in place |
| CR type per business event | No catch-all CR type |
| Replication | Model, filters, key mapping and error owner defined |
| Transport set complete | Data model, UI, BRF+, DRF and workflow Customizing together |

Related: `references/concepts.md`, `references/tasks-design.md`,
`references/brfplus-validations.md`, `domain/abap-core/DOMAIN.md` (BAdI and access-class code),
`domain/fiori-sapui5/DOMAIN.md` (Fiori app extension).
