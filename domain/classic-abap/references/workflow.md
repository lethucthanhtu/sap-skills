# SAP Business Workflow and Flexible Workflow

Read for: classic SAP Business Workflow (`SWDD`), tasks, containers and bindings, events and
event linkage, agent determination, starting a workflow from ABAP (`SAP_WAPI_*`), administration
transactions, flexible workflow in S/4HANA, and the ABAP Cloud alternatives.

---

## 1. Availability

| Environment | Classic workflow (SWDD) | Flexible workflow | Other |
|---|---|---|---|
| SAP ECC | Available | Not available | - |
| S/4HANA on-premise / private cloud | Available (runtime of flexible workflow too) | Available for the scenarios SAP ships (verify per application and release) | SAP Build Process Automation for side-by-side processes |
| S/4HANA Cloud Public Edition | Not available for customer definitions | Configure SAP-delivered scenarios in the Manage Workflows apps | SAP Build Process Automation |
| BTP ABAP environment | Not available | Not available | SAP Build Process Automation |

Rules:

- New approval process on S/4HANA for a standard business object: first check whether a flexible
  workflow scenario exists for it. Configure it; do not rebuild it in `SWDD`.
- Custom process across systems or with human steps outside S/4HANA: SAP Build Process
  Automation.
- `SWDD` is right for on-premise processes with no SAP scenario, and for maintaining existing
  workflows.
- MDG change-request workflows have their own framework: see `domain/mdg/DOMAIN.md`.

## 2. Building blocks

| Object | Prefix / transaction | Notes |
|---|---|---|
| Workflow template (definition) | `WS` + 8 digits, `SWDD` | Steps, container, bindings, versions |
| Standard task | `TS` + 8 digits, `PFTC` | Wraps one object method; defines possible agents |
| Business object type (BOR) | `SWO1` | Legacy object model; methods, attributes, events |
| ABAP class for workflow | class implementing `IF_WORKFLOW` | Preferred for new development over BOR |
| Rule (agent determination) | `AC` + 8 digits, `PFAC` | Responsibilities or function module based |
| Event linkage | `SWE2` | Event of an object type → receiver (start workflow, or terminate a wait step) |

A workflow container holds the variables; **bindings** move data between the event and the
workflow, the workflow and a task, and the task and the method. Most runtime errors are missing
or wrong bindings.

## 3. Classes instead of BOR

An ABAP class used in workflow implements `IF_WORKFLOW`, which includes `BI_PERSISTENT` and
`BI_OBJECT`. The key methods:

| Method | Purpose |
|---|---|
| `bi_persistent~find_by_lpor` | Rebuild the instance from its persistent key (`SIBFLPOR`) |
| `bi_persistent~lpor` | Return the persistent key of the instance |
| `bi_object~default_attribute_value` | Text shown in the inbox |
| `bi_object~execute_default_method` | What happens when the user clicks the object |

- Keep the key in a public attribute and fill it in the constructor; `find_by_lpor` must return
  an instance for any valid key without a database round trip if possible.
- Methods called by tasks must be public instance or static methods; exceptions declared in the
  method signature can be mapped to workflow error handling (verify the behaviour for class-based
  exceptions in your release).
- Do not `COMMIT WORK` inside a method that a synchronous task calls; the workflow runtime owns the
  LUW (see Rule R3 in `DOMAIN.md`). Background steps run in their own LUW (verify for your
  scenario).

## 4. Events

- Business events are raised by the application (change documents, status management, output,
  or own code). Event linkage (`SWE2`) connects them to receivers.
- From your own code, raise events after the data is saved:
  - BOR events: `SAP_WAPI_CREATE_EVENT` (`OBJECT_TYPE`, `OBJECT_KEY`, `EVENT`, table
    `INPUT_CONTAINER`) or `SWE_EVENT_CREATE`. `SAP_WAPI_CREATE_EVENT` commits by default (`COMMIT_WORK` = `X`); pass
    space if the caller must control the commit.
  - Class events: `CL_SWF_EVT_EVENT=>RAISE` (`im_objcateg`, `im_objtype`, `im_event`, `im_objkey`,
    `im_event_container`).
  `SWE_EVENT_CREATE` and `CL_SWF_EVT_EVENT=>RAISE` need a `COMMIT WORK` by the caller before the event is delivered.
- Start conditions (`SWB_COND`) filter which events start a workflow; use them instead of code
  in a check function module where possible.
- Troubleshooting: switch on the event trace (`SWELS`), reproduce, display it in `SWEL`. Events
  delivered with errors are in the event queue (`SWEQADM`).

## 5. Starting a workflow from ABAP

When no event fits, start the workflow directly with `SAP_WAPI_START_WORKFLOW`:

```abap
DATA: lt_container TYPE STANDARD TABLE OF swr_cont WITH EMPTY KEY,
      lt_messages  TYPE STANDARD TABLE OF swr_messag WITH EMPTY KEY,
      lv_rc        TYPE sy-subrc,
      lv_wi_id     TYPE sww_wiid.

lt_container = VALUE #( ( element = 'DOCUMENTNUMBER' value = lv_docno ) ).

CALL FUNCTION 'SAP_WAPI_START_WORKFLOW'
  EXPORTING
    task            = 'WS90000001'       " workflow template, format WS + 8 digits
    do_commit       = abap_true
  IMPORTING
    return_code     = lv_rc
    workitem_id     = lv_wi_id
  TABLES
    input_container = lt_container
    message_lines   = lt_messages.

IF lv_rc <> 0.
  " evaluate lt_messages, log, do not ignore
ENDIF.
```

- The function module also offers `language`, `user`, `start_asynchronous`, desired start
  date/time and `new_status`; check the full signature in `SE37` for your release.
- `do_commit = abap_true` commits inside the call. Pass `abap_false` when the caller owns the LUW
  and commits itself (Rule R3).
- The `SAP_WAPI_*` family (work item details, decisions, container read/write) is the supported
  API layer for workflow from ABAP; prefer it to direct table access on `SWWWIHEAD` and friends.

## 6. Agent determination

- **Possible agents** are set on the task (`PFTC`: general task, or roles/positions). An agent who
  is not a possible agent never receives the work item, whatever the rule returns.
- **Responsible agents** come from the step: expression, organisational object, or a rule.
- Rules (`PFAC`): responsibilities (maintained values) or a function module with the standard rule
  interface (table parameters `AC_CONTAINER` and `ACTOR_TAB`). Return no agent → the step goes to error or to
  all possible agents, depending on the setting "terminate if rule resolution has no result".
- **Excluded agents** remove someone (for example the requester) from the result.
- Substitution is maintained by users in the inbox (`SBWP`) or centrally.

## 7. Administration

| Transaction | Use |
|---|---|
| `SWU3` | Automatic workflow customising (runtime user, RFC destination, prefixes); run once per system/client and check all green |
| `SBWP` | Business Workplace (classic inbox); in S/4HANA users typically use My Inbox (Fiori) |
| `SWI1` | Work item selection (technical view, by ID, type, date) |
| `SWI2_FREQ`, `SWI5` | Work items per task, workload analysis |
| `SWIA` | Process work item as administrator (forward, complete, restart) |
| `SWPR` | Restart workflows after error |
| `SWI2_DIAG`, `SWI2_DEAD` | Diagnosis of workflows with errors / work items with monitored deadlines |
| `SWEL`, `SWELS`, `SWE2` | Event log display, switch trace on/off, event linkage |
| `SWDD` | Workflow Builder |

Version handling: running instances keep the definition version they started with; activating a
change creates a new version for new instances only.

## 8. Flexible workflow (S/4HANA)

- SAP ships workflow **scenarios** for specific business processes (for example purchase
  requisition, purchase order, supplier invoice, journal entry approval; check the list for your
  release). The administrator configures them in the Fiori apps **Manage Workflows** for that
  area: start conditions, steps, recipients, order and deadlines.
- Recipient determination uses teams and responsibility management or predefined roles, not
  `PFAC` rules (verify per scenario).
- Flexible workflows run on the same workflow runtime; at design time they are built from a
  scenario definition, not from a `SWDD` template, and a classic template cannot be turned into a
  flexible workflow.
- Activation is per scenario and client (verify the activation app or customising step for your
  release). When the flexible workflow for a document type is active, the classic release strategy
  of the same document is usually not used at the same time (verify per application).
- Extensions: SAP provides BAdIs per scenario for extra conditions or agent logic (verify the
  BAdI names per scenario on SAP Help).
- Users approve in **My Inbox** (Fiori).

## 9. ABAP Cloud alternatives

| Classic need | ABAP Cloud / clean-core answer |
|---|---|
| Approval on a standard S/4HANA document | Flexible workflow scenario, configured, not coded |
| Approval on your own RAP BO | Flexible workflow for custom scenarios where your release supports it (verify), or SAP Build Process Automation triggered by a RAP business event |
| Process across SAP and non-SAP systems | SAP Build Process Automation |
| Notify on a business change | RAP business events (`domain/rap/DOMAIN.md`) |

## 10. Common mistakes

| Mistake | Fix |
|---|---|
| Raising an event before the data is committed | Raise in the same LUW; the event is sent with `COMMIT WORK` |
| `COMMIT WORK` inside a task method | Let the workflow runtime commit |
| Rule returns agents who are not possible agents | Maintain possible agents on the task |
| Workflow started with hard-coded user IDs | Rule, organisational object or responsibility |
| Rebuilding an SAP approval process in `SWDD` on S/4HANA | Configure the flexible workflow scenario |
| BOR object type for new development | ABAP class implementing `IF_WORKFLOW` |
| `SWU3` not checked after a system copy | Run `SWU3` and the RFC destination test |

## Sources

| Topic | URL |
|---|---|
| `SAP_WAPI_START_WORKFLOW` signature (SAP Datasheet, community mirror of the DDIC) | https://www.sapdatasheet.org/abap/func/sap_wapi_start_workflow.html |
| SAP LUW and commits (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/17_SAP_LUW.md |
| ABAP for Cloud Development restrictions (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/19_ABAP_for_Cloud_Development.md |
