# On-Premise Integration: IDoc/ALE, RFC, Proxies, Outbound HTTP, PI/PO Migration

Read for: IDoc and ALE setup, monitoring and reprocessing; IDoc status codes; RFC flavors
(sRFC, aRFC, tRFC, qRFC, bgRFC) and their monitors; SM59, SOAMANAGER, ABAP proxies; Cloud
Connector; outbound HTTP from ABAP Cloud via communication arrangements; PI/PO to
Integration Suite migration.

---

## 1. Choosing the on-premise technique

| Need | Use | Avoid |
|---|---|---|
| Asynchronous business document exchange (orders, invoices, master data) with partners or between SAP systems | IDoc via ALE/EDI | Custom RFC-enabled function modules that re-implement IDoc semantics |
| Synchronous call between ABAP systems | sRFC (or OData/SOAP if the caller is not ABAP) | sRFC chains across many systems |
| Asynchronous, exactly-once call | bgRFC (preferred) or tRFC | Plain aRFC, which gives no delivery guarantee |
| Exactly-once **in order** | bgRFC with queues, or qRFC | tRFC (no ordering) |
| Typed SOAP interface designed in ESR or as a service | ABAP proxy (SPROXY) + SOAMANAGER | Hand-built XML in an HTTP client |
| ABAP Cloud / S/4HANA Cloud calling out | Communication arrangement + `cl_http_destination_provider` | `create_by_url` with hardcoded hosts and credentials |
| BTP / Integration Suite reaching an on-premise system | Cloud Connector + BTP destination | Opening inbound firewall ports to the SAP system |

In S/4HANA Cloud Public Edition and BTP ABAP environment, IDoc and classic RFC
configuration transactions are not available to customers; use released APIs, SOAP/OData
services and communication arrangements (see `domain/clean-core/DOMAIN.md`).

## 2. IDoc and ALE: configuration

| Transaction | Purpose |
|---|---|
| `SALE` | ALE customizing menu (logical systems, distribution model, partner profiles) |
| `BD54` | Define logical systems |
| `SCC4` | Assign the logical system to the client |
| `BD64` | Distribution model: which message types flow from which sender to which receiver, with filters; distribute the model to partners |
| `WE21` | Ports (XML-HTTP port for Cloud Integration; tRFC port pointing to an SM59 RFC destination for classic ALE / PI only; file port) |
| `WE20` | Partner profiles: per partner and message type, inbound process code or outbound port, basic type, and "transfer immediately" vs "collect" |
| `WE30` / `WE31` | IDoc types and segments (custom extensions) |
| `WE81` / `WE82` | Message types and their link to basic types |
| `WE42` / `WE41` | Inbound / outbound process codes |
| `BD87` | Status monitor and reprocessing for ALE messages |

Cloud Integration receives IDocs via a WE21 XML HTTP port (content type
`application/x-sap.idoc`, SOAP Protocol checked) pointing to an SM59 type G destination.
RFC-based IDoc packaging is not supported. Through the Cloud Connector, the IDoc adapter
(SOAP over HTTP) sends and receives IDocs.

Rules:

- Use **output determination / change pointers** (`BD50`, `BD61`, report `RBDMIDOC`) for
  master data replication instead of custom triggers.
- Set partner profiles to **collect** and schedule `RSEOUT00` for high volumes; "transfer
  immediately" for low-latency, low-volume flows.
- Extend IDocs with extension types (`WE30`) and user exits / BAdIs; never modify SAP
  basic types.

## 3. IDoc monitoring and testing

| Transaction / report | Use |
|---|---|
| `WE02` / `WE05` | Display IDocs, filter by status, partner, message type; read segments and status history |
| `WE19` | Test tool: copy an existing IDoc, edit segments, and process it inbound or outbound |
| `BD87` | Reprocess IDocs in error or waiting status, grouped by message type |
| `RBDAPP01` | Background job that posts inbound IDocs in status 64 (and can repost 51 / 66) |
| `RSEOUT00` | Background job that sends outbound IDocs in status 30 |
| `RBDMANI2` | Repost inbound IDocs in status 51 or 63 in batch (SAP Help: Error Handling) |
| `SM58` | tRFC errors for IDocs sent through a tRFC port (classic ALE / PI only, not Cloud Integration) |

Never reprocess a 51 blindly: fix the master data or configuration that caused the error
first, then repost with `BD87` or `RBDMANI2`.

## 4. IDoc status codes

Outbound IDocs use statuses 01–49, inbound IDocs 50 and above. Meanings below are the
standard status texts from SAP Help.

| Status | Direction | Meaning | Typical action |
|---|---|---|---|
| 30 | Outbound | IDoc ready for dispatch (ALE service) | Wait for or run `RSEOUT00`; check partner profile "collect" setting |
| 03 | Outbound | Data passed to port OK | Handed to the port; not proof of receipt |
| 12 | Outbound | Dispatch OK | Sent; still not proof the receiver posted it |
| 64 | Inbound | IDoc ready to be transferred to application | Run `RBDAPP01` or `BD87`; stuck 64s usually mean the job is not scheduled |
| 51 | Inbound | Application document not posted | Read the status message, fix data/config, repost |
| 53 | Inbound | Application document posted | Success |
| 68 | Inbound | Error, no further processing | Terminal: the IDoc was deliberately closed; it is not archived (archived has its own status) |

End-to-end confirmation for outbound needs the receiver's acknowledgement (ALEAUD /
status 39–41) or monitoring on the receiver side, not status 12 (verify that ALEAUD is
configured in your landscape).

## 5. RFC flavors

| Flavor | Call | Guarantee | Monitor |
|---|---|---|---|
| sRFC | `CALL FUNCTION ... DESTINATION dest` | Synchronous; caller waits | Caller's own error handling; `SM59` connection test |
| aRFC | `CALL FUNCTION ... STARTING NEW TASK ... DESTINATION dest` | Asynchronous, parallel; no delivery guarantee | None built in; use `RECEIVE RESULTS` |
| tRFC | `CALL FUNCTION ... IN BACKGROUND TASK DESTINATION dest` + `COMMIT WORK` | Exactly once, no order | `SM58` |
| qRFC | tRFC + `TRFC_SET_QUEUE_NAME` before the call | Exactly once, in order per queue | `SMQ1` (outbound), `SMQ2` (inbound), `SMQR` / `SMQS` (schedulers) |
| bgRFC | `CALL FUNCTION ... IN BACKGROUND UNIT lo_unit` with a unit from `CL_BGRFC_DESTINATION_OUTBOUND` / `CL_BGRFC_DESTINATION_INBOUND` | Exactly once (type T) or exactly once in order (type Q) | `SBGRFCMON`; configure in `SBGRFCCONF` |

bgRFC is SAP's successor to tRFC/qRFC: better performance, units instead of LUWs, and
local inbound destinations to process work asynchronously in the same system.

bgRFC setup in `SBGRFCCONF`:

1. Define the **supervisor destination** (an SM59 ABAP or logical connection without load
   balancing). bgRFC does not run without it; SM59 locks the destination afterwards.
2. Define **inbound destinations** per application to separate load; assign queue prefixes
   and logon/server groups.
3. Set **scheduler** parameters per destination where defaults are too low.

Other monitors: `SBGRFCHIST` (unit history), `SBGRFCPERFMON` (performance).

## 6. Destinations, services and proxies

| Transaction | Use |
|---|---|
| `SM59` | RFC and HTTP destinations (type 3 ABAP, G external HTTP, H internal HTTP, T TCP/IP). Use technical users with minimal authorizations; prefer SNC / TLS and certificate logon over stored passwords |
| `SOAMANAGER` | Configure SOAP service endpoints (provider) and logical ports (consumer), authentication, WS-RM |
| `SPROXY` | Generate ABAP proxies from ESR or WSDL (consumer proxy = outbound call, provider proxy = inbound implementation) |
| `SXMB_MONI` / `SRT_MONI` | Monitor proxy and Web service messages (XI protocol vs SOAP runtime) |
| `STRUST` | Certificates for SSL client/server and SNC |

ABAP proxies communicating with Integration Suite usually use the SOAP (WS) protocol via
SOAMANAGER logical ports, or the XI protocol via the local Integration Engine; choose one
per landscape and document it (Cloud Integration offers SOAP and XI adapters).

## 7. Cloud Connector

The Cloud Connector is a reverse-invoke proxy installed in the customer network. It opens
an outbound TLS tunnel to the BTP subaccount, so no inbound firewall port is needed.

- **Access control** lists each exposed backend (virtual host:port → internal host:port)
  and whitelists URL paths or RFC function-module prefixes. Expose the minimum paths.
- BTP destinations use `ProxyType: OnPremise` and the virtual host; add the **Location ID**
  when several connectors serve one subaccount.
- Principal propagation maps the BTP user to an on-premise user via short-lived X.509
  certificates; use it instead of shared technical users when user context matters.
- Cloud Integration reaches IDoc, RFC, SOAP and OData endpoints through the same tunnel.

Details: `domain/btp/DOMAIN.md` (connectivity).

## 8. Outbound HTTP from ABAP Cloud

In ABAP Cloud (BTP ABAP environment, S/4HANA Cloud Public Edition, developer extensibility
on-premise) the destination comes from a communication arrangement, not from SM59 or a URL.

Setup: create a custom **communication scenario** with an **outbound service**, publish it,
then create a **communication system** and **communication arrangement** in the Fiori apps
with host and credentials.

```abap
TRY.
    DATA(lo_dest) = cl_http_destination_provider=>create_by_comm_arrangement(
                      comm_scenario  = 'ZMY_OUTBOUND_CS'      " mandatory
                      service_id     = 'ZMY_OUTBOUND_REST'    " optional
                      comm_system_id = 'ZMY_TARGET_SYSTEM' ). " optional
    DATA(lo_client) = cl_web_http_client_manager=>create_by_http_destination( lo_dest ).
    DATA(lo_request) = lo_client->get_http_request( ).
    lo_request->set_uri_path( i_uri_path = '/api/v1/orders' ).
    lo_request->set_header_field( i_name = 'Accept' i_value = 'application/json' ).
    DATA(lo_response) = lo_client->execute( if_web_http_client=>get ).
    DATA(lv_body) = lo_response->get_text( ).
    lo_client->close( ).
  CATCH cx_http_dest_provider_error cx_web_http_client_error INTO DATA(lx).
    " log and map to a business error
ENDTRY.
```

- SAP Help: `create_by_comm_arrangement` cannot be used for **SAP-delivered** communication
  scenarios; it is for custom scenarios.
- `cl_http_destination_provider=>create_by_url` is for quick tests only; it bypasses the
  arrangement and its credential handling.
- On classic on-premise ABAP, the equivalent is an SM59 destination with
  `cl_http_destination_provider=>create_by_destination( )` (verify for your release).

## 9. PI/PO to Integration Suite migration

SAP Process Orchestration 7.5 mainstream maintenance ends 31 December 2027; optional
extended maintenance (separately contracted) runs until 31 December 2030. Plan against 2027
and confirm in the Product Availability Matrix.

**Migration Assessment** (capability of Integration Suite):

- Connects to the PO system through the Cloud Connector and a BTP destination and reads
  ESR and Integration Directory content (the PO must expose a set of read services; see
  SAP Help for the list).
- Classifies each integration scenario as **Ready to Migrate**, **Adjustment Required** or
  **Evaluation Required**, based on weighted rules.
- Estimates effort in T-shirt sizes (S, M, L, XL) and person days, exportable to Excel or
  PDF. SAP calls this a rough technical estimate; testing is a large share of the real effort.
- It does not migrate anything.

**Migration tooling** (in Cloud Integration, "migrate from SAP Process Orchestration"):
creates iFlows from supported PO integrated configurations using templates. Unsupported
patterns (custom adapter modules, Java mappings without a conversion path, ccBPM/BPM)
need redesign (verify the current list of supported templates on SAP Help).

Migration rules:

- Inventory first, migrate second: run the assessment, retire unused interfaces, then plan
  waves by category.
- Prefer redesigning to standard patterns (events, APIs, prepackaged content) over a 1:1
  copy of legacy point-to-point flows.
- Plan cutover per interface with parallel run or replay, and keep PO monitoring until the
  last interface is moved.

## 10. Checklist

- [ ] IDoc flows: logical systems, BD64 model distributed, WE21 port, WE20 partner profile per message type
- [ ] Jobs scheduled for `RSEOUT00` (status 30) and `RBDAPP01` (status 64)
- [ ] 51s fixed at the cause before reposting; 68 used deliberately
- [ ] Async exactly-once calls use bgRFC, monitored in `SBGRFCMON`; supervisor destination configured
- [ ] SM59 destinations use technical users with least privilege, TLS/SNC
- [ ] Cloud Connector exposes only the needed paths and function-module prefixes
- [ ] ABAP Cloud outbound uses a custom communication scenario + arrangement, not `create_by_url`
- [ ] PI/PO: Migration Assessment run, categories reviewed, waves planned
