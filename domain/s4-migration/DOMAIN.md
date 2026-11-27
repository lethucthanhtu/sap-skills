# S/4HANA Migration Domain — Router & Rules

## When to Read This File

Activate when the user mentions: `S/4HANA conversion`, `system conversion`, `brownfield`,
`greenfield`, `new implementation`, `selective data transition`, `SDT`, `bluefield`, `SUM`,
`Software Update Manager`, `DMO`, `Maintenance Planner`, `simplification list`,
`simplification item`, `SI check`, `/SDF/RC_START_CHECK`, `Readiness Check`,
`custom code migration`, `S4HANA_READINESS`, `remote ATC`, `SCMON`, `SUSG`, `SPDD`, `SPAU`,
`Migration Cockpit`, `Migrate Your Data`, `LTMC`, `LTMOM`, `FINS_MIG_STATUS`, `CVI conversion`,
`ECC end of maintenance`, `compatibility scope`.

Table-level ECC vs S/4HANA differences per module (ACDOCA, MATDOC, PRCD_ELEMENTS, BP) →
`domain/functional/DOMAIN.md`. Moving custom code toward ABAP Cloud (tier model, wrappers) →
`domain/clean-core/references/wrappers-migration.md`.

---

## MANDATORY Rules for ALL S/4HANA Migration Responses

### Rule R1 — Name the Transition Path and the Target Release

The answer depends on the path and the target release. Establish both first.

```
Path                         Starting point                     Target
New implementation           fresh system, data migrated        S/4HANA on-premise / private cloud / public cloud
  (greenfield)               with the Migration Cockpit
System conversion            existing SAP ERP 6.0 (any EHP)     S/4HANA on-premise / private cloud
  (brownfield)               converted in place with SUM
Selective data transition    shell copy or new system, then     S/4HANA on-premise / private cloud
  (SDT)                      selected data / org units moved     (partner or SAP service tooling)
```

S/4HANA Cloud Public Edition is reached only by a new implementation. If the user does not
say the path or the target release, ask.

### Rule R2 — Release-Specific Facts Come From the Release's Documents

Simplification items, check variants, minimum source releases and compatibility-scope
items change with every S/4HANA release. Cite the Simplification List and the conversion
guide for the target release, or the SAP Note, and mark anything recalled as (verify).
Never present a note number or a deadline from memory as certain.

### Rule R3 — Pre-Checks Before SUM

A system conversion has mandatory preparation: Maintenance Planner (stack file, add-on and
business function compatibility), simplification item checks, customer/vendor → business
partner conversion (CVI), custom code analysis, and finance data consistency checks. Do not
describe the SUM run as the first step.

### Rule R4 — Custom Code: Measure Usage, Then Adapt

Scope custom code with usage data (SCMON / SUSG) before adapting it, retire unused code, and
run the S/4HANA readiness ATC checks remotely from a central check system. Mandatory fixes
(simplification findings) come before optional modernization.

### Rule R5 — Do Not Invent Simplification Items

Do not claim a table, transaction or function was removed, renamed or kept unless the
Simplification List, a referenced SAP Note or the compatibility-scope matrix says so.
`BSEG`, `MARA` and most ECC tables still exist in S/4HANA.

---

## Domain File Routing

| User asks about... | Read file |
|---|---|
| Greenfield vs brownfield vs SDT, Maintenance Planner, SUM / DMO, conversion phases, finance migration, CVI, Readiness Check, Migration Cockpit | `references/conversion-paths.md` |
| Custom code scoping (SCMON, SUSG), remote ATC with `S4HANA_READINESS_*`, Custom Code Migration app, SPDD / SPAU, typical fixes | `references/custom-code-migration.md` |
| Simplification List, SI check framework, compatibility scope, common simplification items and their data-model changes | `references/simplification-items.md` |

**Cross-domain routing:**
- Module tables in ECC vs S/4HANA (`ACDOCA`, `MATDOC`, `PRCD_ELEMENTS`, `VBUK`) → `domain/functional/DOMAIN.md`
- Business partner and CVI link tables → `domain/functional/references/business-partner-pp.md`
- Clean core, ABAP Cloud readiness, wrappers → `domain/clean-core/DOMAIN.md`
- ATC and modern ABAP syntax → `domain/abap-core/DOMAIN.md`
- Transports and SPDD/SPAU transport handling → `domain/basis-operations/references/transports-change-management.md`
- BW / extraction after conversion → `domain/analytics/references/extraction-bw-datasphere.md`

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| "Convert ECC to S/4HANA Cloud Public Edition" | Not a supported path | New implementation + Migration Cockpit |
| Starting SUM before CVI is complete | Conversion stops at the pre-checks | Finish BP/CVI synchronization first |
| Fixing every custom object found by ATC | Effort spent on dead code | Scope with SCMON / SUSG, decommission unused objects |
| Running readiness checks locally in each old system | Old check content, no central results | Remote ATC from a central check system with current content |
| "KONV / MSEG / VBUK still has the data" | Data model changed | Read `domain/s4-migration/references/simplification-items.md` |
| Treating a compatibility-scope item as permanent | Usage rights end on a fixed date | Plan the successor; cite the compatibility-scope note |
| Note numbers or end-of-maintenance dates quoted from memory | Often wrong or outdated | Cite the SAP Note or SAP's maintenance page |

---

## Sources

| Topic | URL |
|---|---|
| SAP S/4HANA conversion and upgrade (help portal entry) | https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE |
| ABAP custom code migration (SAP Community) | https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-sap/custom-code-migration-guide-for-sap-s-4hana/ba-p/13366385 |
| Software Update Manager (SUM) | https://support.sap.com/en/tools/software-logistics-tools/software-update-manager.html |
| Maintenance Planner | https://help.sap.com/docs/MAINTENANCE_PLANNER |
| SAP Readiness Check | https://help.sap.com/docs/SAP_READINESS_CHECK |
