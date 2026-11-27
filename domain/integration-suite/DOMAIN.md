# Integration Suite Domain — Router & Rules

## When to Read This File

Activate when the user mentions: `Integration Suite`, `Cloud Integration`, `CPI`, `HCI`,
`iFlow`, `integration flow`, `integration package`, `adapter`, `SOAP adapter`,
`IDoc adapter`, `OData adapter`, `HTTP adapter`, `SFTP`, `AS2`, `message mapping`,
`XSLT mapping`, `Groovy script`, `content modifier`, `router`, `splitter`,
`exception subprocess`, `JMS queue`, `data store`, `message monitoring`, `MPL`,
`API Management`, `API proxy`, `policy`, `Event Mesh`, `Advanced Event Mesh`,
`Integration Advisor`, `Trading Partner Management`, `Edge Integration Cell`,
`PI/PO migration`, `migration assessment`.

This domain sets the rules and routes to four local references (iFlow design, Groovy,
API Management and events, on-premise IDoc/RFC/proxy). Facts marked "(verify)" there, and any
release-specific detail not covered, go through `references/research-workflow.md` first.

---

## MANDATORY Rules for ALL Integration Suite Responses

### Rule R1 — Choose the Right Integration Style

| Need | Choose |
|---|---|
| Process-to-process mediation, mapping, protocol conversion | Cloud Integration (iFlow) |
| Expose / secure / throttle / monetise APIs | API Management (API proxy + policies) |
| Asynchronous, decoupled notifications (business events) | Event Mesh / Advanced Event Mesh |
| B2B / EDI message implementation guidelines | Integration Advisor + Trading Partner Management |
| Data must stay in the customer's own runtime | Edge Integration Cell (check the licence and sizing) |
| Simple point-to-point call from a CAP or RAP app | Direct consumption via destination — no iFlow needed |

Prefer SAP-delivered integration content from the SAP Business Accelerator Hub over
building flows from scratch.

### Rule R2 — Credentials and Keys Live in the Tenant, Never in the Flow

Use security material (user credentials, OAuth2 client credentials, keystore entries) and
reference it by alias. Never hard-code passwords, tokens or private keys in iFlows, Groovy
scripts, externalised parameters or Git.

### Rule R3 — Design for Failure

Every flow handles errors explicitly: exception subprocess, meaningful error responses,
retry with JMS / data store for asynchronous scenarios, idempotency for re-delivered
messages. Do not log full payloads with personal data in the message processing log
(MPL) or attachments in production.

### Rule R4 — Keep Groovy Small and Testable

Use standard steps (content modifier, mapping, converter, router) first. Groovy only for
logic the standard steps cannot express; keep scripts short, null-safe, and free of
blocking calls. Check the supported Groovy and Java versions of the tenant.

---

## Domain File Routing

| User asks about... | Read |
|---|---|
| iFlow design: adapters, steps, JMS retry, data store, externalized parameters, MPL, transport | `references/iflow-design.md` |
| Groovy scripts: Script API, MPL attachments, SecureStoreService, streaming, testing | `references/groovy-scripting.md` |
| API Management (proxies, products, policies, PreFlow/PostFlow), Event Mesh vs Advanced Event Mesh, `/IWXBE/CONFIG`, CAP messaging, CloudEvents | `references/apim-events.md` |
| IDoc/ALE (WE20, WE21, BD64, BD87, status codes), RFC flavors (tRFC, qRFC, bgRFC), SM59, SOAMANAGER, ABAP proxies, Cloud Connector, ABAP Cloud outbound HTTP, PI/PO migration assessment | `references/onprem-integration.md` |
| Destinations, Cloud Connector, XSUAA/IAS, BTP subaccount setup | `domain/btp/DOMAIN.md` |
| OData service behaviour consumed by an iFlow (ETag, `$batch`, errors) | `domain/odata/DOMAIN.md` |
| RAP business events consumed via Event Mesh | `domain/rap/references/business-events.md` |
| MDG replication (DRF) vs middleware | `domain/mdg/DOMAIN.md` |
| Released APIs and clean-core integration choices | `domain/clean-core/DOMAIN.md` |
| Finding current adapter/policy docs | `references/research-workflow.md` |

---

## Quick Anti-Pattern Guard

| Pattern found | Problem | Fix |
|---|---|---|
| Passwords / tokens in iFlow properties or Groovy | Secret leak | Security material, referenced by alias |
| No exception subprocess | Silent failures, lost messages | Explicit error handling + alerting |
| Full payload logging in production | Personal data in logs, storage limits | Log IDs and status; trace only temporarily |
| Large Groovy scripts duplicating standard steps | Hard to maintain | Standard steps; small scripts |
| iFlow for a single synchronous call between two BTP apps | Extra hop, cost | Destination-based direct call |
| Accessing S/4HANA via unreleased RFCs from the cloud | Clean-core violation | Released OData/SOAP APIs or events |
| Copying SAP-delivered content and editing it | Loses updates | Configure / extend via the supported options |
| API proxy without key/OAuth check and threat protection first in PreFlow | Unauthenticated traffic consumes quota; payload attacks reach the backend | `VerifyAPIKey`/`OAuthV2`, then JSON/XML threat protection, then SpikeArrest/Quota |
| Full business documents pushed through Event Mesh | Hits the 1 MB message limit; couples consumers to the payload | Notification event with the key; consumer reads details via API |
| Reposting IDocs in status 51 without fixing the cause | Same error again, duplicate attempts | Read the status message, fix data/config, then `BD87` |
| `CALL FUNCTION ... STARTING NEW TASK` (aRFC) for must-deliver calls | No delivery guarantee | bgRFC (or tRFC/qRFC on older releases) |

---

## Sources

| Topic | URL |
|---|---|
| SAP Integration Suite documentation | https://help.sap.com/docs/integration-suite |
| SAP Business Accelerator Hub (APIs, integration content) | https://api.sap.com/ |
| SAP Discovery Center (service availability, plans) | https://discovery-center.cloud.sap/ |
| CAP messaging (kinds, CloudEvents format) | https://cap.cloud.sap/docs/node.js/messaging |
| Event Mesh capability limits | https://help.sap.com/docs/integration-suite/isuite-event-mesh/event-mesh-scope |
| SAP Event Mesh default plan constraints | https://help.sap.com/docs/event-mesh/event-mesh/sap-event-mesh-default-plan-technical-constraints |
| API Management: Concurrent Rate Limit decommissioned | https://help.sap.com/docs/sap-api-management/sap-api-management/replace-concurrent-rate-limit-policy-with-alternative-policies |
| Enterprise Event Enablement on-premise (tutorial) | https://developers.sap.com/tutorials/abap-environment-event-processing-s4h-onpremise |
| ABAP Cloud HTTP via communication arrangements | https://help.sap.com/docs/abap-cloud/abap-integration-connectivity/http-communication-via-communication-arrangements |
| bgRFC configuration | https://help.sap.com/docs/SAP_NETWEAVER_700/109c9fd96c53101484f0ceb38844e91e/489709f255493987e10000000a421937.html |
| PI/PO Migration Assessment (SAP Community) | https://community.sap.com/t5/integration-blog-posts/using-migration-assessment-to-plan-your-sap-process-orchestration-to-sap/ba-p/14309843 |
