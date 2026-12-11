# MDG Validations, Derivations, Rule-Based Workflow and Duplicate Check

Read for: BRF+ checks and derivations in MDG, the `USMD_RULE_SERVICE` BAdIs, when each check
runs, choosing BRF+ vs BAdI, rule-based workflow (RBWF) decision tables in `USMD_SSW_RULE`,
agent determination, parallel steps and sub-workflows, and the HANA-based search and duplicate check.

Scope: MDG on S/4HANA in **classic mode** and MDG 9.x on ECC. In cloud-ready mode and MDG,
cloud edition, these BAdIs and `USMD_SSW_RULE` do not apply (see
`references/data-modeling-ui.md` §9). Names are search hints (DOMAIN.md Rule R2).

---

## 1. Where Rules Can Live

| Mechanism | Good for | Limits |
|---|---|---|
| Data model checks (field type, check table, mandatory flag) | Basic format and value checks | No cross-field logic |
| BRF+ rules (validation and derivation) | Business-owned rules: field combinations, defaults, simple lookups | Cannot create new entities; limited referenced fields per rule; slower with very large decision tables |
| BAdI `USMD_RULE_SERVICE` | Single-entity checks and derivations in ABAP, with filters on data model and entity type | Developer-owned; must be fast (runs on round-trips) |
| BAdI `USMD_RULE_SERVICE_CROSS_ET` | Checks and derivations across entity types, creating or deleting dependent entities | Documented in SAP Help (Enhanced Data Model MM); availability from MDG on EhP6 (verify for MDG 9.x); more complex |
| Backend (ERP) checks | Run when reuse-mode data is written to ERP | Their messages may not surface in the MDG UI. Do not rely on them for user feedback |
| Workflow step check (CR step properties) | Make fields mandatory per step | UI-level only |

Rule of thumb: **BRF+ for rules the business maintains, BAdI for logic that needs code,
other entities or performance**. Do not split one rule across both mechanisms.

---

## 2. BRF+ Validation and Derivation Set-Up

Path (classic mode): MDGIMG → General Settings → Data Quality and Search → Define Validation and
Derivation Rules (in 2023+ releases under "Classic Mode in SAP MDG").

Steps:
1. Choose the data model and entity type. MDG generates or opens the BRF+ application for that
   data model and entity type (names follow an `FMDM_MODEL_<data model>` pattern, e.g. `FMDM_MODEL_BP`).
2. Create the rule in the **check** (validation) or **derivation** trigger function of the entity.
3. For a validation, raise a message with the right type (E = blocks, W = informs) and a
   message text the user understands.
4. For a derivation, assign the target attribute. Keep derivations **idempotent**: running them
   again must not change the result.
5. Test with the BRF+ simulation, then in a real CR.
6. Transport the BRF+ application with the data model Customizing.

Tips:
- Use **decision tables** for value-dependent rules (e.g. material type + plant → profit center)
  so business owners can maintain them.
- Prefer **lookups** through BRF+ database lookup expressions over custom ABAP function calls.
- Do not derive **units of measure** in BRF+. The referenced-field limits make it unreliable;
  use the BAdI.

---

## 3. When Checks and Derivations Run

| Event | Entity checks | CR-level checks | Derivations |
|---|---|---|---|
| UI round-trip (Enter, field change) | — | — | Yes |
| **Check** button | Yes | — | Yes |
| **Validate** (submit) | Yes | Yes | Yes |
| Save draft | Yes (messages, not always blocking; verify) | — | Yes |
| **Activate** (final approval) | Yes | Yes | Yes |

Consequences:
- Derivations run on **every** round-trip, so expensive lookups slow the UI. Cache or move them
  to a later step.
- Approvers who change data trigger the checks again on activation. A rule that depends on
  time ("valid until today") can fail at activation even if it passed at submit.

---

## 4. BAdI `USMD_RULE_SERVICE`

Enhancement spot `USMD_RULE_SERVICE` (verify in SE18 or ADT) contains:

| BAdI | Interface | Filter | Use |
|---|---|---|---|
| `USMD_RULE_SERVICE` | `IF_EX_USMD_RULE_SERVICE` | Data model, entity type | Checks and derivations for one entity type |
| `USMD_RULE_SERVICE_CROSS_ET` | `IF_EX_USMD_RULE_SERVICE2` | Data model | Cross-entity checks, creating or deleting dependent entities |

Implementation guidance:
- Always set the **filter** to your data model (and entity type). An unfiltered implementation
  runs for every MDG object.
- Read CR data through the MDG API (`IF_USMD_MODEL_EXT` methods or `CL_USMD_GOV_API`, verify for
  your release). Do not read the staging tables with `SELECT`, and do not read ERP tables
  expecting the new values.
- Return messages through the provided message structure. Do not use `MESSAGE` statements, which
  break the UI.
- Write ABAP Unit tests around the decision logic by extracting it into a separate class
  (see `domain/abap-core/DOMAIN.md`).

---

## 5. Rule-Based Workflow (RBWF): Concepts

RBWF lets you describe the CR approval chain in BRF+ decision tables instead of building a
Business Workflow per process.

Prerequisites:
- The CR type is assigned to workflow template **`WS60800086`**.
- Edit the rules with transaction **`USMD_SSW_RULE`** or MDGIMG → General Settings → Process
  Modeling → Workflow → Rule-Based Workflow → Configure Rule-Based Workflow.

Each CR type gets three decision tables:

| Decision table | Role |
|---|---|
| `DT_SINGLE_VAL_<CR type>` | **Single value** table: from the previous step and action, determine the next step, CR status and a **condition alias** |
| `DT_USER_AGT_GRP_<CR type>` | **User agent** table: for a condition alias, the agent group(s) and agents (users, org units, positions, jobs, roles) |
| `DT_NON_USER_AGT_GRP_<CR type>` | **Non-user agent** table: for a condition alias, background steps (activation, system method, sub-workflow) |

Processing order: the engine starts at previous step `00` (CR creation), reads the single-value
table, then reads the user-agent or non-user-agent table through the condition alias it got.
Every condition alias in the single-value table needs a matching row in one of the two agent
tables. A missing row is the most common cause of a CR that gets "stuck".

---

## 6. RBWF Decision Table Design

Single-value table columns (typical; verify in your release):
previous step, previous action, CR priority / reason / other conditions → new step, new CR status,
condition alias, hours to completion (deadline).

User-agent table: condition alias, agent group, **step type** (approve, process, revise…),
**agent type**, agent value.

| Agent type | Meaning |
|---|---|
| `US` | User |
| `O` | Organizational unit |
| `C` | Job |
| `S` | Position |
| `AG` | Role |
| `SU` | Special user (initiator `INIT` or last-step user `LAST`) |

Non-user-agent table: condition alias, agent group, **process pattern**, service name.

| Process pattern | Meaning |
|---|---|
| `05` / `06` | Activation (05 does not bypass the snapshot, 06 bypasses it) |
| `02` | Call a synchronous system method (BAdI for rule-based workflow) |
| `03` | Start a **sub-workflow** named in the Service Name column |

Design rules:
- Start from SAP's sample decision tables for the delivered CR type and change them
  minimally.
- **Parallel approval**: put several agent groups under one condition alias. Merge their
  results with a result handler (BAdI `USMD_SSW_PARA_RESULT_HANDLER`, Customizing activity
  "BAdI: Handling of Parallel Results in Rule-Based Workflow"); in the single-value row that
  leads to the parent step set Merge Type `B` and the handler's service name as Merge Parameter.
  End each sub-process with process pattern `99`.
- Use **org units or positions**, never hard-coded user IDs, and keep a fallback agent for
  each step.
- Keep conditions coarse: CR type, priority, reason, country. Do not put field-level logic
  in workflow conditions. Derive a classification field in BRF+ and route on it instead.
- Export the decision tables to Excel for review with process owners, then import them.
  Transport the BRF+ objects as Customizing.

Troubleshooting a stuck CR:
1. CR display → workflow log (or `SWI6` with the CR's work item): which step and which condition alias?
2. Check that the alias has a row in an agent table and that the agent resolves to a person
   (org assignment valid today).
3. Check the deadline / escalation configuration if CRs time out.
4. Rerun after the fix by using restart or forward on the work item. Do not change the CR status in tables.

---

## 7. Search and Duplicate Check

| Search provider | Typical use |
|---|---|
| SAP HANA search (HA) | Fuzzy search and duplicate check on HANA (default for S/4HANA) |
| Database search | Exact search without HANA |
| Enterprise Search (ES) | Older set-ups; as duplicate-check provider only for material |
| Address search, remote key search | Special cases |

HANA-based duplicate check set-up (MDGIMG → General Settings → Data Quality and Search →
Search and Duplicate Check; verify path):
1. Define the **search view** (the SAP HANA view used for searching).
2. Define a **match profile** with fields and weights. Fuzziness `1.00` means an exact match.
   SAP HANA search is fuzzy by default. Fields marked Mandatory must be filled before the
   check runs. Attribute-only fields show in the hit list but do not count toward the score.
3. Optionally reference a **rule set**. If one is set, it replaces the attribute-view logic.
4. **Configure Duplicate Check for Entity Types**: set the thresholds (duplicate vs possible
   duplicate), the match profile ID and the search view. Turn on Match-Profile-Based UI if needed.
5. Copy SAP's profile (e.g. `MATCH_MM_MATERIAL` for material) to a `Z*` profile rather than
   changing the delivered one.

Tune the thresholds with real data. If they are too low, users ignore the popup. If they are
too high, duplicates get through.

---

## 8. Review Checklist

| Check | Pass when |
|---|---|
| Mode stated | Classic mode, so BAdIs and RBWF apply |
| Mechanism choice justified | BRF+ for business rules, BAdI for code, cross-entity or performance |
| BAdI filtered | Filter on data model (and entity type) |
| No direct table reads for CR data | Uses the MDG API |
| Derivations cheap and idempotent | Safe on every round-trip |
| Every condition alias has an agent row | No stuck CRs |
| No hard-coded users | Org objects plus a fallback agent |
| Duplicate-check thresholds tested | Tuned with production-like data |

Related: `references/concepts.md`, `references/tasks-design.md`,
`references/data-modeling-ui.md`, `domain/abap-core/DOMAIN.md`.
