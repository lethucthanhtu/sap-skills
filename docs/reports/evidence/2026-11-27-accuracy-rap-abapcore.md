# Accuracy fixes: RAP + abap-core (worktree sap-skills-v2)

Date: 2026-11-27. Evidence comes from fetched sources only. ACS means https://github.com/SAP-samples/abap-cheat-sheets/blob/main/ (fetched copy). help.sap.com could not be fetched.

Verdicts:
- C = CONFIRMED-ERROR, fixed.
- N = NOT-AN-ERROR, left as is.
- U = UNVERIFIABLE. The text was left and " (verify)" was added, or an invented name was replaced with a placeholder.

The validator passed with only the 2 known s4-migration errors. Fence counts are unchanged in every edited file, and line endings are kept.

| file | item | verdict | fix (before→after, short) | source URL |
|---|---|---|---|---|
| rap/actions-validations.md | 1 repeatable action | N | — | ACS 36_RAP_Behavior_Definition_Language.md |
| rap/actions-validations.md | 1 static + default factory same name | C | two declarations → `static default factory action` | ACS 36_RAP_Behavior_Definition_Language.md |
| rap/actions-validations.md | 2 deep result selective | N | — | ACS 36_RAP_Behavior_Definition_Language.md |
| rap/actions-validations.md | 3 get_instance_features signature | C | `USING KEYS REQUESTING` → `IMPORTING keys REQUEST requested_features FOR Travel RESULT result` | ACS 08_EML_ABAP_for_RAP.md |
| rap/actions-validations.md | 4 authorization master enables features | C | comment → features come from `( features : instance )` | ACS 36_RAP_Behavior_Definition_Language.md |
| rap/actions-validations.md | 5 fc-o values | U | + (verify) | — |
| rap/actions-validations.md | 5 fc-f-readonly | C | → `fc-f-read_only` (×4), read_only | ACS 08_EML_ABAP_for_RAP.md; SAP-samples fiori-elements showcase 01_general_features.md:359 |
| rap/actions-validations.md | 6 `\\` path | N | long form `root\\entity` is valid | ACS 08_EML_ABAP_for_RAP.md:579-617 |
| rap/actions-validations.md | 6 abap.char(30) for %cid | C | → `abp_behv_cid` | ACS 08_EML_ABAP_for_RAP.md:2811 |
| rap/actions-validations.md | 7 abstract entity snake_case vs %param | C | fields → RejectionReason / NotifyCustomer | ACS 08_EML_ABAP_for_RAP.md |
| rap/actions-validations.md | 8 internal action no result | U | + (verify) | — |
| rap/actions-validations.md | 9 precheck + draft / READ in precheck | U | + (verify) ×4 | — |
| rap/actions-validations.md | 10 determine action with validation (always) | N | — | ACS 36_RAP_Behavior_Definition_Language.md:1090-1095 |
| rap/actions-validations.md | 11 BEHAVIOR_ILLEGAL_STATEMENT | U | + (verify) | — |
| rap/bapi-wrapper.md | 1 `managed with unmanaged save` header | N | — | ACS 36_RAP_Behavior_Definition_Language.md:345-362 |
| rap/bapi-wrapper.md | 2 mapping for without persistent table | N | — | ACS 36_RAP_Behavior_Definition_Language.md:345-362 |
| rap/bapi-wrapper.md | persistent table + unmanaged save | C | `persistent table zsalesorder` → comment "not allowed with unmanaged save" | ACS 36_RAP_Behavior_Definition_Language.md:358 |
| rap/bapi-wrapper.md | draft table without `with draft;` | C | + `with draft;` | ACS 36_RAP_Behavior_Definition_Language.md:408 |
| rap/business-events.md | 1 `"` comments in CDS abstract entity | U | left | — |
| rap/business-events.md | 2/4 full data | C | → `managed with additional save with full data`; bogus entity-body line removed | ACS 36_RAP_Behavior_Definition_Language.md:361-362 |
| rap/business-events.md | 3 draft table without with draft | C | + `with draft;` | ACS 36_RAP_Behavior_Definition_Language.md:408 |
| rap/business-events.md | 5 undeclared travel_created | C | + `event travel_created parameter Z_A_TravelAccepted;` | ACS 36_RAP_Behavior_Definition_Language.md |
| rap/business-events.md | 6 COMMIT WORK in local consumer | C | COMMIT WORK → "not allowed in local event consumption" comment (5 places + note + checklist) | ACS 08_EML_ABAP_for_RAP.md:3025 |
| rap/business-events.md | 7 ECM remote example | U | heading + (verify) | — |
| rap/business-events.md | 8 REPORTED DATA(reported) | C | → `REPORTED DATA(update_reported)` | internal (implicit `reported` parameter) |
| rap/business-events.md | 9 RAISE ENTITY EVENT outside save | U | comment → "only works in the late save" | ACS 36_RAP_Behavior_Definition_Language.md:1139 |
| rap/business-events.md | 10 r_purchaseordertp | U | + (verify BO and event names) | — |
| rap/business-events.md | 11 BALI API | C | `create_with_header` → `create( )` + `set_header( cl_bali_header_setter=>create )`; `cl_bali_free_text_setter`; `get_instance( )->save_log( log = )` | ACS 22_Released_ABAP_Classes.md:3850-3894 |
| rap/business-events.md | 12 Z_A_Travel* naming | C | file comment → Z_A_TravelAccepted (diagram box left) | internal |
| rap/business-events.md | 13 child-node events 2023+, S/4 2022, /IWXBE/EVENT_MONITOR | U | + (verify) ×6; note cites 796/2405 and 816 | ACS 33_ABAP_Release_News.md:587-588, 3241-3242 |
| rap/draft-handling.md | 1 late numbering not supported with draft | C | → works if the draft table has the extra key DRAFTUUID (section 12, wrong example, AP-DFT-05, checklist) | ACS 36_RAP_Behavior_Definition_Language.md:216-224, 533 |
| rap/draft-handling.md | 2 admin include field list | U | header + (verify field list); include name confirmed | ACS 36_RAP_Behavior_Definition_Language.md:534 |
| rap/draft-handling.md | 3 lock timeout 10 min | U | + (verify; configurable) | ACS 36_RAP_Behavior_Definition_Language.md:571 |
| rap/draft-handling.md | 4 total ETag on resume | N | — | ACS 36_RAP_Behavior_Definition_Language.md:571 |
| rap/draft-handling.md | 5 standalone total etag line | N | — | ACS 36_RAP_Behavior_Definition_Language.md:216-221 |
| rap/draft-handling.md | 6 `persistent cds entity` | C | → `persistent table ZTE_Travel` (×2) | ACS 36_RAP_Behavior_Definition_Language.md:528 |
| rap/draft-handling.md | 6 "as of Feb 2026 — ABAP 8.16", draft cds entity | U | + (verify) | — |
| rap/draft-handling.md | 7 Edit action signature | U | left | — |
| rap/draft-handling.md | 7 DELETE + COMMIT WORK in discard handler | C | body → comment: buffer the keys, delete in save_modified, no COMMIT | ACS 08_EML_ABAP_for_RAP.md:3020, 3025 |
| rap/performance.md | 1 `zal_start()` / `create_process` | C | → `cl_bgmc_process_factory=>get_default( )->create( )->set_operation( lo_worker )->save_for_execution( )` | ACS 14_ABAP_Unit_Tests.md:3789-3793 |
| rap/performance.md | 2 `FOR BACKGROUND PROCESSING` / if_serializable_object | C | → `INTERFACES if_bgmc_op_single`, `METHOD if_bgmc_op_single~execute`; "can COMMIT WORK" → no COMMIT (verify COMMIT ENTITIES) | ACS 14_ABAP_Unit_Tests.md:3697-3749; 22_Released_ABAP_Classes.md:4161-4167 |
| rap/performance.md | 3 REPORTED DATA(reported) self-assign | C | → `update_reported` (×3) | internal |
| rap/performance.md | 4 determination (always) in Prepare | N | — | ACS 36_RAP_Behavior_Definition_Language.md:989-993, 1090-1095 |
| rap/performance.md | 5 virtual element dynamic access | U | + "(verify: pseudo-code …)" comment | — |
| rap/performance.md | 6 bgPF release | U | no explicit claim in the file; left | — |
| rap/standard-bo-extension.md | 1 appendStructureName / extend type | U | + (verify annotation name) | — |
| rap/standard-bo-extension.md | 2 mapping … extensible corresponding | U | + (verify keyword order) | — |
| rap/standard-bo-extension.md | 3 entity-level extensible { } | U | left | — |
| rap/standard-bo-extension.md | 4 annotate view vs entity; MDE target | U | + (verify) | ACS 33_ABAP_Release_News.md:2379 (ANNOTATE ENTITY exists) |
| rap/standard-bo-extension.md | 5 auto-added to Prepare | U | + (verify) | — |
| rap/standard-bo-extension.md | 6 `\\` | N | valid long form | ACS 08_EML_ABAP_for_RAP.md:579 |
| rap/standard-bo-extension.md | 6 zz_region on T001W | U | + (verify: custom append field) | — |
| rap/standard-bo-extension.md | 7 I_PurchaseReqTP vs I_PurchaseRequisitionTP | U | + (verify name) | — |
| rap/standard-bo-extension.md | 8 key type ebeln for PR item | U | + (verify: BANFN/BNFPO) | — |
| rap/standard-bo-extension.md | 9 BADI_PR_ITEM_VALIDATION | U | → `<BAdI name: placeholder, …>` | — |
| rap/standard-bo-extension.md | 10 RAP BO extension from 2022 (7.57) | U | + (verify) | — |
| rap/standard-bo-extension.md | 11 SE11 menu path | U | + (verify menu path) | — |
| rap/validation-trigger-guide.md | 1 on-save determination cannot read buffer | C | ❌ NO → ✅ READ ENTITIES IN LOCAL MODE (runs in finalize) | ACS 08_EML_ABAP_for_RAP.md:2972 |
| rap/validation-trigger-guide.md | 2 case-sensitivity "error in ABAP Cloud" | U | + (verify: names not case-sensitive) | — |
| rap/validation-trigger-guide.md | 2 alias vs entity name; identical wrong/correct | C | the signature uses the alias: correct example → `FOR Travel~validateDates` | ACS src/zbp_demo_abap_rap_draft_m.clas.locals_imp.abap:52-53 (`FOR calc~validate`, BDEF `alias calc`) |
| rap/validation-trigger-guide.md | 3 strict(2) → Fiori does not enforce | U | + (verify) | ACS 36_RAP_Behavior_Definition_Language.md:387 |
| rap/validation-trigger-guide.md | 4 state message in action → dump | U | + (verify) ×2 | — |
| rap/validation-trigger-guide.md | 5 Prepare invoked by Activate | N | — | ACS 36_RAP_Behavior_Definition_Language.md:1005 |
| rap/validation-trigger-guide.md | 6 determination (always) in Prepare | N | — | ACS 36_RAP_Behavior_Definition_Language.md:1090-1095 |
| rap/validation-trigger-guide.md | extra: `with draft;` in entity body (×6) | C | → comment "belongs in the BDEF header" | ACS 36_RAP_Behavior_Definition_Language.md:408; src/zdemo_abap_rap_draft_m.bdef.asbdef:3 |
| abap-core/clean-abap.md | 1 undeclared lt_travel_cache | N | illustrative fragment | — |
| abap-core/clean-abap.md | 2 heading "IS NOT INITIAL > IS NOT = abap_false" | C | → "Make conditions positive; prefer IS NOT to NOT IS" | https://github.com/SAP/styleguides/blob/main/clean-abap/CleanABAP.md (lines 1435, 1463) |
| abap-core/clean-abap.md | 3 RANGE TABLE as table category | C | → "RANGES TABLE: not a table category: standard table with SIGN/OPTION/LOW/HIGH" | ACS 01_Internal_Tables.md:112-123, 10846-10855 |
| abap-core/exception-classes.md | 1 RAISE EXCEPTION TYPE cx_root, "tooabstract" | C | comments → syntax error: cx_root is abstract (×3) | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | 2 `RAISE EXCEPTION_TYPE others` | C | → `RAISE system_failure.` | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | 3 cx_sy_* under both dynamic_check and no_check | C | "all cx_sy_*" → "many …"; cx_no_check examples → resource errors (verify) | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | CX_NO_HANDLER | C | → CX_SY_NO_HANDLER | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | cx_no_check "must not be in RAISING" | C | → allowed from 7.55 | ACS 33_ABAP_Release_News.md:4468 |
| abap-core/exception-classes.md | 4 constructor CLEAR textid / t100key | N | — | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | 5 indented `*"` comments | C | moved to column 1 | ACS 27_Exceptions.md |
| abap-core/exception-classes.md | 6 new_message_from_class textid param | C | → `new_message_with_text( text = lx->get_text( ) )` | ACS 08_EML_ABAP_for_RAP.md |
| abap-core/exception-classes.md | 7 failed keyed by travel_id | C | → `%tky = key-%tky` | ACS 08_EML_ABAP_for_RAP.md |
| abap-core/exception-classes.md | THROW 7.54 | U | + (verify) | — |
| abap-core/abap-sql.md | FROM … FIELDS release | C | moved 7.53 → 7.50 | ACS 33_ABAP_Release_News.md:5390 |
| abap-core/abap-sql.md | window functions at 7.51 | C | → OFFSET at 7.51; OVER at 7.54 | ACS 33_ABAP_Release_News.md:4643, 5236 |
| abap-core/abap-sql.md | OFFSET from 7.54 with FETCH | C | → 7.51 (OFFSET) | ACS 33_ABAP_Release_News.md:5236 |
| abap-core/abap-sql.md | OFFSET … FETCH NEXT … ROWS ONLY (×3) | C | → `UP TO n ROWS OFFSET @off` | ACS 03_ABAP_SQL.md:742-751 |
| abap-core/abap-sql.md | CTE (WITH) 7.51 | N | — | ACS 33_ABAP_Release_News.md:5228 |
| abap-core/DOMAIN.md | window functions 7.54 | N | — | ACS 33_ABAP_Release_News.md:4643, 4675 |
| abap-core/DOMAIN.md | FETCH NEXT pagination | C | → `UP TO … OFFSET` | ACS 03_ABAP_SQL.md:742-751 |
| abap-core/DOMAIN.md | cl_abap_testdouble 7.40 SP09 | U | + (verify) | — |
| abap-core/DOMAIN.md | EML test doubles 7.56 | U | + (verify) | — |

Totals: C 39, N 16, U 32 (87 rows).
