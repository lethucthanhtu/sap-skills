# Accuracy review: new domains (worktree sap-skills-v2, no commits)

SL2023 = https://help.sap.com/doc/c34b5ef72430484cb4d8895d5edd12af/2023/en-US/SIMPL_OP2023.pdf
CR = https://github.com/SAP/abap-atc-cr-cv-s4hc (via sap-docs MCP `sap_get_object_details`)

| file | claim | verdict | change | source URL |
|---|---|---|---|---|
| functional/references/fi-co.md | KNC1/LFC1, COSP/COSS, V_COEP, asset tables, material ledger, KA01/KA06 changes | VERIFIED | (verify) removed | SL2023 |
| functional/references/fi-co.md | carry-forward balances location | WRONG | now "written to ACDOCA (BSTAT = 'C', period 000)" | SL2023 |
| functional/references/fi-co.md | I_JournalEntry, I_JournalEntryItem, I_OperationalAcctgDocItem, I_GLAccountLineItem release | VERIFIED | stated released | CR |
| functional/references/fi-co.md | I_JournalEntryItemCube as released view | WRONG | replaced by I_ActualPlanJournalEntryItem | CR |
| functional/references/fi-co.md | Journal Entry Post SOAP / I_JournalEntryTP | VERIFIED | async + sync variants, I_JournalEntryTP added | CR |
| functional/references/fi-co.md | BAPI_ACC_DOCUMENT_REV_POST, BAPI_GL_GETGLACCBALANCE state | VERIFIED | classicAPI / notToBeReleased + successor | CR |
| functional/references/fi-co.md | CE1-CE4 costing-based CO-PA | VERIFIED | marked still supported | SL2023 |
| functional/references/mm.md | hybrid tables, MATNR 40, VIEWREF, MIGO, NSDM_S_HEADER/ITEM | VERIFIED | (verify) removed | SL2023 |
| functional/references/mm.md | I_MaterialStock as released stock view | WRONG | I_MaterialStock_2; I_MaterialStock deprecated | CR |
| functional/references/mm.md | RAP BO successors | VERIFIED | I_MaterialDocumentTP, I_PurchaseOrderTP_2, I_SupplierInvoiceTP | CR |
| functional/references/sd.md | VBOX/settlement mgmt, KONV to PRCD_ELEMENTS, credit mgmt, rebates, BAPI_SALESORDER_GETLIST, I_SalesOrder | VERIFIED | (verify) removed | SL2023, CR |
| functional/references/sd.md | CL_PRC_RESULT_FACTORY | VERIFIED (not released) | reworded "not released for ABAP Cloud" | CR |
| functional/references/sd.md | output management: NAST obsolete | WRONG (partial) | NAST still supported for POs; OPD kept (verify) | SL2023 |
| functional/references/sd.md | I_SalesOrderTP | VERIFIED | added | CR |
| functional/references/business-partner-pp.md | BUT100, BUT0ID, CL_MD_BP_MAINTAIN, I_BusinessPartner | VERIFIED | (verify) removed | SL2023, CR |
| functional/references/business-partner-pp.md | MRP lists / classic MRP removed | WRONG | classic MRP still available; MRP lists compatibility scope (Note 2269324); MRP Live writes no MRP lists | SL2023 |
| functional/references/business-partner-pp.md | storage-location MRP | VERIFIED | MRP areas replace it | SL2023 |
| functional/references/business-partner-pp.md | I_ProductionOrderTP | VERIFIED | added | CR |
| functional/DOMAIN.md | Sources | n/a | added SL2023 + CR rows | n/a |
| classic-abap/references/forms-output.md | CONVERT_OTF; cx_fp_api_* exceptions | VERIFIED (exist, classicAPI) | (verify) removed x2 | CR |
| basis-operations/references/background-jobs-logging.md | Application Jobs app ID F2159 | WRONG | F2058 | https://help.sap.com/docs/BTP/65de2977205c403bbc107264b8eccf4b/9c930d50f09e45f8b7f516bde4a8e96d.html |
| basis-operations/references/background-jobs-logging.md | F1487 | UNVERIFIABLE | kept (verify); Sources row added | n/a |
| btp/references/abap-environment.md | ABAP_CLOUD_DEVELOPMENT_DEFAULT default ATC variant | VERIFIED | (verify) removed | https://help.sap.com/docs/BTP/65de2977205c403bbc107264b8eccf4b/22dcdf6c7cb54a19908056f2e257df42.html |
| cap/references/remote-services-messaging.md | `cds push` | VERIFIED | (verify) removed | https://cap.cloud.sap/docs/guides/extensibility/customization |
| fiori-sapui5/references/ui5-modern-tooling.md | PageController | VERIFIED | (verify) removed | https://help.sap.com/docs/SAPUI5/b2f662dd9d7a4ec680056733050b4d34/6314fcd2510648fbaad3cee8a421030d.html |
| hana-sqlscript/references/hana-cloud-hdi.md | SERVICE_REPLACEMENTS | VERIFIED | (verify) removed | https://help.sap.com/docs/HANA_CLOUD_DATABASE/319d36de4fd64ac3afbf91b1fb3ce8de/call_pal_in_cf_mta.html |
| hana-sqlscript/references/hana-cloud-hdi.md | .hdbmigrationtable | VERIFIED | (verify) removed | https://help.sap.com/docs/HANA_CLOUD_DATABASE_CN/d6709f3cfac943968fb75c7d637062b2/52d1f5acfa754a7887e21226641eb261.html |
| hana-sqlscript/references/hana-cloud-hdi.md | .hdbvirtualtable / .hdbvirtualtableconfig | VERIFIED | (verify) removed | https://help.sap.com/docs/HANA_CLOUD_DATABASE/c2cc2e43458d4abda6788049c58143dc/08191144d5804c86af9395b110ac37be.html |
| analytics/references/extraction-bw-datasphere.md | ODQMON | VERIFIED | (verify) removed; Sources row | https://help.sap.com/docs/ABAP_PLATFORM/621bb4e3951b4a8ca633ca7ed1c0aba2/a2d154fc45c6402d9a524a5b85c0e91d.html |
| integration-suite/references/groovy-scripting.md | runtime is Java 17 (community sources) | WRONG / unsupported | replaced by SAP Help statement "Java 8 standard libraries can be used"; (verify) kept for the runtime version | https://help.sap.com/docs/CLOUD_INTEGRATION/368c481cd6954bdfa5d0435479fd4eaf/03b32eb2c5c249f0a59bcd27c44d1e4e.html |
| integration-suite/references/apim-events.md | /IWXBE/EVENT_MONITOR | VERIFIED (S/4HANA on-premise) | report /IWXBE/R_EVENT_MONITOR named; (verify) removed | https://help.sap.com/docs/SAP_S4HANA_ON-PREMISE/810dfd34f2cc4f39aa8d946b5204fd9c/d847fc396adb4e27b0c6577a43b0eece.html |
| mdg/references/brfplus-validations.md | BAdI USMD_RULE_SERVICE_CROSS_ET exists | VERIFIED (existence only) | noted SAP Help; release (verify) kept | https://help.sap.com/docs/SAP_ERP/8a5dfa9c04104324996b6d759e4ab82f/a1c69b252e16439d887cc95770a74fed.html |
| mdg/references/brfplus-validations.md | WS60800086 as rule-based WF template | UNVERIFIABLE | kept (verify); page only shows it for CR type BPCC2 | https://help.sap.com/docs/SAP_ERP/d6bbe43b03894e4f817c8b939d532744/11bccc52ba0f5721e10000000a423f68.html |
| classic-abap, mdg (various) | CL_SWF_EVT_EVENT, SWE_EVENT_CREATE, CTU_PARAMS, SSF*/FP* structures, SPBT_INITIALIZE, CL_HTTP_DESTINATION_PROVIDER, IF_EX_USMD_RULE_SERVICE, USMD_SSW_PARA_RESULT_HANDLER | UNVERIFIABLE (MCP found:false) | kept (verify) | n/a |

## (verify) markers in in-scope files (before → after)

| domain | before | after |
|---|---|---|
| functional | 55 | 15 (2 are DOMAIN.md instructions) |
| integration-suite | 17 | 16 |
| mdg (data-modeling-ui, brfplus-validations) | 18 | 18 |
| classic-abap | 30 | 28 |
| basis-operations | 15 | 14 |
| analytics | 30 | 29 |
| hana-sqlscript (hana-cloud-hdi) | 14 | 11 |
| btp (abap-environment) | 5 | 4 |
| cap (remote-services-messaging) | 2 | 1 |
| fiori-sapui5 (ui5-modern-tooling, annotations-ui) | 4 | 3 |
| **total** | **190** | **139** |

The Groovy line is a net change of zero: the old (verify) was replaced by a new one.

`node scripts/validate.mjs`: only the 2 expected errors (SKILL.md routes to missing `domain/s4-migration/DOMAIN.md`; `domain/s4-migration` has no DOMAIN.md).
