# Cloud Integration iFlow Design

Read for: building or reviewing an integration flow (iFlow) in SAP Integration Suite, Cloud
Integration: choosing adapters and steps, asynchronous retry with JMS, persistence, logging
levels, security material, on-premise connectivity, transport between tenants, naming and
anti-patterns. Groovy details live in `references/groovy-scripting.md`.

---

## 1. Before You Design

Answer these before drawing the flow. They decide most of the design.

| Question | Why it matters |
|---|---|
| Is there SAP-delivered content on the SAP Business Accelerator Hub (api.sap.com)? | Configure the standard package before you build anything. Copying it and then editing the copy means you stop getting SAP updates |
| Synchronous or asynchronous? | Synchronous needs a timeout on every call and a meaningful error response. Asynchronous needs persistence (JMS) and retry |
| Message size and volume? | Large payloads need streaming, splitting and no payload logging |
| Does any personal data pass through? | Affects MPL logging, trace, data store retention and attachments |
| Where are the endpoints: cloud, on-premise, partner? | On-premise needs Cloud Connector plus a location ID. Partner EDI needs AS2 and possibly Trading Partner Management |
| Is the flow called by another iFlow only? | Use ProcessDirect instead of HTTP between iFlows on the same tenant |
| Which runtime: Cloud Integration on BTP, or Edge Integration Cell? | Feature availability differs. Check the docs for the runtime you are on |

## 2. Adapters

Sender adapters start a flow; receiver adapters call out. Common choices:

| Adapter | Typical use | Key points |
|---|---|---|
| HTTPS (sender) | Inbound REST or webhook calls | Address path under `/http/...`. Authorization by role or client certificate. Configure CSRF protection deliberately |
| HTTP (receiver) | Outbound REST | Set timeout. Credential name references security material. Use the `Location ID` for Cloud Connector |
| SOAP (SOAP 1.x, SAP RM) | Web services, S/4HANA SOAP APIs, PI/PO migration | SAP RM for reliable messaging with ABAP proxies. WS-Security options |
| OData (V2/V4) receiver | Calling S/4HANA or other OData APIs | Built-in query wizard, paging, `$batch`. Watch for ETag (`If-Match`) handling |
| OData sender | Exposing an iFlow as an OData service | Model-driven. Use only when the consumer must have OData |
| IDoc (sender/receiver) | IDoc over SOAP to and from SAP ERP / S/4HANA | IDoc XML. Sender endpoint `/cxf/<address configured in the IDoc sender adapter>`. Partner profile (WE20) and port (WE21) on the backend |
| RFC (receiver) | Calling remote-enabled function modules on-premise | Needs Cloud Connector plus an RFC destination in BTP. Prefer released APIs in S/4HANA (clean core) |
| SFTP / FTP | File-based integration | Use the known-hosts file in security material. Configure post-processing (delete, move, keep) and idempotent processing |
| AS2 | B2B EDI | Message Disposition Notification (MDN), signing and encryption keys in the keystore |
| AMQP | SAP Event Mesh / Advanced Event Mesh, other brokers | Queue or topic subscriptions. Consumer acknowledgement. See `references/apim-events.md` |
| JMS (sender/receiver) | Internal asynchronous decoupling and retry on the same tenant | Limited queue count and storage per tenant. See section 5 |
| ProcessDirect | iFlow-to-iFlow calls on the same tenant | No network hop or authentication. The address must be unique on the tenant |
| SuccessFactors | SAP SuccessFactors OData / SOAP / REST | Entity selection wizard. Paging. Delta via `lastModifiedDateTime` |
| XI | Migrated PI/PO scenarios, ABAP proxy | Quality of service EO/EOIO with JMS or data store as the temporary storage |
| Mail | Sending notifications | Do not send payloads with personal data by mail |

Rule: one adapter per protocol hop. Never call your own tenant over HTTPS to chain flows;
use ProcessDirect.

## 3. Core Steps

| Step | Use for | Notes |
|---|---|---|
| Content Modifier | Set headers, exchange properties, body | Properties stay inside the flow. Headers may leave with the message on receiver calls, so filter them with *Allowed Header(s)* |
| Router | Content-based routing | Non-XML conditions or XPath. Always define a default route |
| Filter | Extract part of an XML payload | XPath |
| General / Iterating Splitter | Split a batch into single messages | Combine with Gather. Choose streaming for large payloads. Set *Stop on Exception* consciously |
| Gather | Merge split results | Strategy: concatenate or merge XML of the same format |
| Aggregator | Collect related messages across executions | Needs correlation expression and completion condition. Uses persistence |
| Request-Reply | Synchronous call inside the flow | Response replaces the body unless you save the body first |
| Content Enricher | Merge a lookup response into the original message | Enrich or combine |
| Local Integration Process | Reusable sub-flow inside the iFlow | Keeps the main process readable |
| Exception Subprocess | Error handling for a process | One per integration process or local process. It must end with an End Event (swallow) or an Error End (propagate) |
| Converter (XML↔JSON, CSV↔XML) | Format conversion | Prefer converters over scripts |
| Encoder / Decoder, Encryptor / Decryptor, Signer / Verifier | Base64, GZIP, PGP, PKCS#7, XML signature | Keys come from the keystore |
| Persist / Write Variables / Data Store Operations | Persistence | See section 6 |
| Idempotent Process Call | Skip duplicates by message ID | Use for at-least-once sources (JMS, SFTP, AS2) |

## 4. Choosing a Mapping

| Option | Choose when | Avoid when |
|---|---|---|
| Message Mapping (graphical) | XML-to-XML with structural mapping, value mapping lookups, functions | Complex lookups or string-heavy JSON processing |
| XSLT mapping | XML transformations best expressed declaratively, grouping, namespaces | Team has no XSLT skills, or for JSON |
| Groovy script | Logic the standard steps cannot express: JSON restructuring, computed values, API calls through Script API | Plain field mapping, which belongs in Message Mapping |
| Value Mapping artifact | Code conversions between systems (e.g. plant codes) | Large dynamic tables. Use a lookup service or Data Store instead |

Groovy is the last resort, not the first. See `references/groovy-scripting.md`.

## 5. Asynchronous Processing and Retry with JMS

Pattern: inbound flow receives, validates and writes to a JMS queue (JMS receiver), returns
202 or an acknowledgement. Outbound flow consumes the queue (JMS sender) and calls the
target. The outbound call failing rolls the message back to the queue and it is retried.

JMS sender retry settings (per SAP Help "Apply the Retry Pattern with JMS Queue"):

| Setting | Meaning |
|---|---|
| Retry Interval | Wait before the first retry (default 1 minute) |
| Exponential Backoff | Doubles the interval after each failed retry. Recommended |
| Maximum Retry Interval | Cap for the backoff (Exponential Backoff only). Default 60 min, minimum 10 min. Exclusive queues allow 10 to 180 min, non-exclusive queues 10 to 43200 min (SAP Help) |
| Dead-Letter Queue | Blocks a message that crashed the worker node twice (e.g. out of memory). It is **not** a business error queue |

There is **no built-in maximum retry count**. Implement one in the exception subprocess:
read header `SAPJMSRetries`. When it exceeds your limit, move the message to an error queue
or data store, raise an alert, and end the exception subprocess normally, so the message
leaves the original queue.

```text
Exception Subprocess
  Router: ${header.SAPJMSRetries} > 5 ?
    yes -> JMS receiver "ERR_<flow>" (or Data Store write) -> alert -> End (consumes message)
    no  -> Error End (rollback, message stays in queue for retry)
```

Other rules:

- Queues and JMS storage are limited per tenant: by default 30 queues and 9.3 GB capacity, up to 100 queues and 30 GB by self-service (SAP Help).
  Do not create one queue per message type without need.
- Use EOIO (exactly once in order) only when the target really needs ordering. It
  serialises processing.
- Retries must be safe to repeat. Make the receiver idempotent, or use Idempotent Process
  Call with a business key.

## 6. Persistence: Data Store, Variables, Persist

| Mechanism | Scope | Use |
|---|---|---|
| Data Store (Write, Get, Select, Delete) | Tenant or iFlow, retention in days | Store-and-forward, error parking, polling patterns |
| Write Variables (local or global) | Integration flow or tenant | Delta tokens such as last run timestamp. Not for payloads |
| Persist step | Stores the message for monitoring | Counts against tenant storage. Avoid in production for large messages |

Set the retention period explicitly. Personal data must not stay longer than needed, so
do not set the maximum retention "just in case".

## 7. Externalized Parameters

Externalize everything that changes between tenants: addresses, credential names, proxy
type, location ID, timeouts, logging switches, cron timers. Syntax in a field:
`{{Receiver_Address}}`. Values are set in *Configure* without editing the iFlow, so the same
artifact moves unchanged from DEV to QAS to PRD.

- Name parameters consistently, for example `<Receiver>_Address`, `<Receiver>_Credential`.
- Never externalize a password. Externalize the *alias* of the security material.
- Add a boolean such as `EnablePayloadLogging` (default `false`). Groovy logging scripts
  read it through an exchange property (see `references/groovy-scripting.md`).

## 8. Monitoring, Log Levels and Trace

- **MPL (message processing log):** every message gets one. The log level is set per
  deployed artifact in *Monitor → Manage Integration Content*: `None`, `Info` (default),
  `Error`, `Debug`, `Trace`.
- **Trace:** captures the payload at every step. It switches back after 10 minutes by
  default. Debug expires after 24 hours in Cloud Foundry; in Neo it is configurable. Use it
  only to diagnose, never as permanent logging.
- **Custom header properties** (`addCustomHeaderProperty` in Groovy) make messages
  searchable by business key, such as an order number, without logging the payload.
- **Alerting:** use SAP Cloud ALM or the Alert Notification service for failed messages.
  Do not rely on someone watching the monitor.

## 9. Security Material and Authentication

| Need | Artifact (Monitor → Manage Security) |
|---|---|
| Basic authentication to a receiver | User Credentials (alias referenced in the adapter) |
| OAuth 2.0 client credentials grant | OAuth2 Client Credentials |
| OAuth 2.0 authorization code (for example Microsoft 365) | OAuth2 Authorization Code |
| Other secrets (API keys, tokens) | Secure Parameter |
| Client certificates, PGP keys, partner certificates | Keystore entries, PGP public or secret keyring |
| SFTP host verification | Known Hosts (SSH) |

Inbound authentication: role-based (process integration role assigned via BTP role
collections) or client certificate. Use a dedicated technical user per sender.

## 10. On-Premise Connectivity

- Install and configure the **SAP Cloud Connector** and expose only the needed paths or
  RFC function modules (allow-list).
- Set the adapter's *Proxy Type* to `On-Premise` and give the `Location ID` if more than one
  Cloud Connector is connected to the subaccount.
- For principal propagation or RFC, configure the destination and trust in the Cloud
  Connector as well. See `domain/btp/DOMAIN.md`.
- For IDoc, RFC, ABAP proxy and PI/PO specifics see `references/onprem-integration.md`.

## 11. Transport Between Tenants

| Option | When |
|---|---|
| SAP Cloud Transport Management service (cTMS) together with the SAP Content Agent service | Recommended for cloud landscapes. Content Agent assembles the package as MTAR and exports it to the transport node |
| CTS+ (enhanced Change and Transport System) | Customers who govern all transports through an on-premise ABAP system. Also uses the Content Agent service |
| MTAR download / manual export-import | Ad hoc. No audit trail, so avoid it for production |

Transport whole packages. Configure externalized parameter values on the target tenant after
the first transport and before deploying. Later transports do not overwrite configured values.

## 12. Naming Conventions (Suggested)

- Package: `<Company>_<Domain>_<SourceSystem>_<TargetSystem>`.
- iFlow: `<Source>_to_<Target>_<Object>_<Sync|Async>`, for example
  `S4_to_CRM_BusinessPartner_Async`.
- Queue: `Q_<iFlowShortName>` and error queue `Q_ERR_<iFlowShortName>`.
- Exchange properties in camelCase, headers in the case the target expects. Prefix custom
  headers, for example `X-Corr-Id`.

Agree the convention once per landscape and keep it in the integration guidelines.

## 13. Anti-Patterns

| Anti-pattern | Problem | Fix |
|---|---|---|
| Large payload or data copied into headers | Headers are kept in memory and may be sent to receivers. Out-of-memory, size errors | Keep data in the body or exchange properties. Filter headers with *Allowed Header(s)* |
| Logging the full payload with personal data to the MPL in production | Data-protection breach, storage exhaustion | Log IDs and status. Payload logging behind an externalized switch, masked, error-only |
| No exception subprocess | Failed messages vanish with a generic error, no alert | Exception subprocess with alert and a defined end |
| Synchronous chains of HTTP calls without timeouts | Hanging threads, cascading failures | Set receiver timeouts. Go asynchronous with JMS where the sender does not need the answer |
| Retrying forever on a business error (for example a validation failure) | Queue clogs, same failure repeats | Distinguish technical vs business errors. Retry only technical ones |
| One huge iFlow doing everything | Hard to test and transport | Split with ProcessDirect and local integration processes |
| HTTP calls between iFlows on the same tenant | Extra hop, credentials needed, slower | ProcessDirect |
| Copying SAP-standard content and editing it | No updates from SAP | Configure the standard content; extend via the documented extension points |
| Hard-coded endpoints or credentials | Breaks transport, leaks secrets | Externalized parameters and security material |
| Persist step or Data Store without retention planning | Tenant storage fills up | Explicit retention and cleanup |

## 14. Sources

| Topic | URL |
|---|---|
| Cloud Integration documentation | https://help.sap.com/docs/cloud-integration/sap-cloud-integration |
| Retry pattern with JMS queue | https://help.sap.com/docs/r/368c481cd6954bdfa5d0435479fd4eaf/Cloud/en-US/da17d2d9ef1e4387b31787cd2b454f63.html |
| Content Agent service with Integration Suite | https://help.sap.com/docs/CONTENT_AGENT_SERVICE/ae1a4f2d150d468d9ff56e13f9898e07/8e274fdd41da45a69ff919c0af8c6127.html |
| Tutorial: transport with cTMS and Content Agent | https://developers.sap.com/tutorials/group-transport-sap-integration-suite-content-using-sap-cloud-transport-management-service-and-sap-content-agent-service/ |
| SAP Business Accelerator Hub | https://api.sap.com/ |
