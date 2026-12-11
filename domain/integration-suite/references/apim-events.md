# API Management and Event-Driven Integration

Read for: API Management proxies, products, policies and policy flow; SAP Event Mesh vs
Advanced Event Mesh; S/4HANA Enterprise Event Enablement (`/IWXBE/*`); RAP business events
from the integration side; CAP messaging; CloudEvents.

---

## 1. Pick the pattern first

| Need | Use | Not |
|---|---|---|
| Expose a backend API to partners or apps, with keys, quotas and analytics | API Management proxy + product | A raw Cloud Integration HTTP endpoint with no throttling |
| Transform, route, orchestrate between systems | Cloud Integration iFlow (see `references/iflow-design.md`) | API Management policies doing mapping logic |
| Tell many consumers "something happened" without coupling | Events: Event Mesh / Advanced Event Mesh | Polling an OData service every minute |
| Guaranteed, ordered point-to-point delivery inside ABAP | bgRFC / qRFC (see `references/onprem-integration.md`) | Events, which do not guarantee consumer order across subscribers |

API Management fronts **synchronous** request/response APIs. Events are **asynchronous** and
fire-and-forget from the producer's view. Many landscapes use both: an event carries a key
("BusinessPartner 4711 changed") and the consumer calls a managed API to read the details.

## 2. API Management building blocks

| Object | What it is |
|---|---|
| API provider | Connection to a backend system (on-premise via Cloud Connector, internet, Cloud Integration, or an SAP system) |
| API proxy | The managed facade: a proxy endpoint (what clients call) and a target endpoint (the backend) plus attached policies |
| Product | A bundle of one or more proxies published for consumption; the unit an application subscribes to |
| Application | A developer's subscription to a product; holds the API key / client credentials |
| Developer Hub / API Business Hub Enterprise | The developer portal where products are discovered and applications are created |

Design rules:

- One proxy per backend resource family, versioned in the base path (`/v1/...`). Do not
  publish the backend URL; clients only ever see the proxy host.
- Quotas and plans are defined per **product**, not per proxy, so the same proxy can be sold
  in a "free" and a "premium" product with different limits.
- Credentials for the backend live in the API provider or a key value map, never in a policy
  script. Do not paste client secrets into `AssignMessage` payloads.

## 3. Policy flow

Each proxy has a request path and a response path through two endpoints:

```text
Client → ProxyEndpoint PreFlow → Conditional Flows → ProxyEndpoint PostFlow
       → TargetEndpoint PreFlow → Conditional Flows → TargetEndpoint PostFlow → Backend
Backend → TargetEndpoint (response) → ProxyEndpoint (response) → Client
```

- **PreFlow** runs for every request before any conditional flow: put authentication and
  traffic protection here.
- **Conditional flows** run only when their condition matches, for example
  `(proxy.pathsuffix MatchesPath "/orders/*") and (request.verb = "POST")`. Use them for
  per-operation rules.
- **PostFlow** runs after the conditional flows: logging, header cleanup, response shaping.
- **Fault rules** handle policy failures; return a clean error body instead of the default.

Order inside the ProxyEndpoint request PreFlow (a widely used SAP Community recommendation):

1. `VerifyAPIKey` or `OAuthV2` (VerifyAccessToken): reject unknown callers first.
2. `JSONThreatProtection` / `XMLThreatProtection`: reject malicious payloads before parsing.
3. `SpikeArrest`, then `Quota`: count only authenticated traffic.
4. `ResponseCache` lookup, if the resource is cacheable.

Putting `SpikeArrest` before key verification counts unauthenticated noise against the limit.

## 4. Policy reference

| Policy | Purpose | Notes |
|---|---|---|
| `SpikeArrest` | Smooths bursts over short intervals (rate per second/minute) | Protects the backend; not a per-client business limit |
| `Quota` | Counts calls per time unit (minute, hour, day, week, month) | Business consumption limit, usually per application/product; not burst protection |
| `ConcurrentRatelimit` | Limits concurrent connections to the target | SAP Help marks it **decommissioned**; replace with SpikeArrest or Quota |
| `ResponseCache` | Caches responses for a key and TTL | Only for safe, idempotent GETs; key on everything that changes the result (path, query, user if personalized) |
| `VerifyAPIKey` | Validates an API key against an application and product | Simplest app identification; not user authentication |
| `OAuthV2` | Issues or verifies OAuth access tokens | Use for user or client-credential flows; prefer over plain API keys for anything sensitive |
| `JSONThreatProtection` / `XMLThreatProtection` | Limits depth, array/element counts, string lengths | Cheap; add to every proxy that accepts a body |
| `AssignMessage` | Sets or removes headers, query params, payload, verb | Strip internal headers on the response path |
| `ExtractVariables` | Pulls values from path, headers, query or payload into flow variables | Feed them into conditions and other policies |
| `KeyValueMapOperations` | Reads or writes a key value map (encrypted KVMs for secrets) | Store backend secrets in an encrypted KVM, not in policy XML |
| `ServiceCallout` | Calls another service mid-flow | Adds latency to every call; set timeouts; avoid chaining |

SpikeArrest and Quota are complementary: SpikeArrest stops bursts, Quota enforces the
longer-term allowance. SAP's API Management policies follow the Apigee policy model, so the
Apigee policy docs explain attribute details when SAP Help is thin (verify each attribute
against SAP Help for your tenant).

## 5. Event Mesh vs Advanced Event Mesh

| Aspect | Event Mesh (Integration Suite capability / BTP service) | Advanced Event Mesh (AEM) |
|---|---|---|
| Positioning | Simple pub/sub for SAP-to-SAP and side-by-side extensions | Enterprise-grade, distributed broker mesh (Solace-based), multi-region, high volume |
| Max message size | 1 MB (SAP Help: Event Mesh scope; default plan constraints) | Larger and tier-dependent; SAP release notes add 30 MB Guaranteed messaging for the Broker 1K class (rolling version 10.25.8.3179-20), smaller classes are lower (verify the per-class limit for your broker class) |
| Storage | 2 GB spool across all queues for the Integration Suite capability (SAP Help) | Tier-dependent spool by broker class (25 GB for broker-100 up to 1000 GB for broker-100k; spooling add-on of +500 GB) (SAP Help data sheet) |
| Resource limits | Integration Suite capability: 200 connections, 250 queues, 3000 topic subscriptions (SAP Help) | Sized by broker service class, for example 100 to 100,000 client connections (SAP Help data sheet) |
| Throughput | Default plan: 250 KB/s per subaccount (SAP Help) | Much higher, sized per broker (verify) |
| Protocols | AMQP 1.0 over WebSocket, MQTT 3.1.1 over WebSocket, REST | Also SMF, JMS, native AMQP/MQTT, REST |

Choose Event Mesh for moderate volumes and standard SAP events. Choose AEM for high volume,
large payloads, event routing across regions or hybrid brokers, or when you need replay and
fine-grained queue control. SAP states that one-to-one feature parity between the two Event
Mesh offerings (BTP service vs Integration Suite capability) is not in scope, so check the
capability page for the exact product you have.

Design rules:

- Keep events small: a notification event (key + type) plus an API read is the default.
  The standard S/4HANA topics send only the key, not the full data set.
- Use queues with topic subscriptions for durable consumption; a direct topic subscription
  loses messages while the consumer is offline.
- Make consumers idempotent: deliveries are at-least-once, so the same event can arrive twice.

## 6. S/4HANA Enterprise Event Enablement

Enterprise Event Enablement (package `/IWXBE/`) connects S/4HANA on-premise or private
cloud to an event broker.

| Step | Transaction / object | What happens |
|---|---|---|
| 1. Channel | `/IWXBE/CONFIG` → "via Service Key" | Paste the Event Mesh service key; the RFC and OAuth 2.0 destinations are generated and assigned. Activate the channel and use **Check Connection** |
| 2. Outbound binding | `/IWXBE/OUTBOUND_CFG` (or "Outbound Bindings" in the channel UI) | Bind topics (wildcards allowed) the channel publishes |
| 3. Inbound binding | `/IWXBE/INBOUND_CFG` | Topics the system consumes |
| 4. Monitor | `/IWXBE/EVENT_MONITOR` (report `/IWXBE/R_EVENT_MONITOR`, S/4HANA on-premise) | Sent and failed events |

Roles named in SAP tutorials: `SAP_IWXBE_RT_XBE_ADM` (channel configuration),
`SAP_IWXBE_RT_XBE_BUSI` (topic maintenance) and `SAP_IWXBE_RT_XBE_DAEMON` (the technical
daemon user). On RISE / private cloud, channel activation fails with a connection error
when outbound traffic to BTP is not opened, however correct SM59 and OAuth look (verify
with your network team).

S/4HANA Cloud Public Edition does not use `/IWXBE/CONFIG`; there you use the Enterprise
Event Enablement Fiori apps and a communication arrangement (verify the app names for your
release).

## 7. RAP business events

Custom events from your own RAP business objects are defined in the behavior definition
(`event ... parameter ...`), raised with `RAISE ENTITY EVENT` in the save sequence, and
exposed through an event binding that maps the event to a topic. The ABAP side is covered
in `domain/rap/references/business-events.md`. On the integration side:

- The event binding's topic is what you bind in `/IWXBE/OUTBOUND_CFG` on-premise.
- Raise events only in the save phase so a rolled-back LUW does not publish a phantom event.
- Consumers receive the event in CloudEvents format.

## 8. CAP messaging

CAP abstracts the broker behind a `messaging` service (source: cap.cloud.sap Node.js
messaging docs).

```js
const messaging = await cds.connect.to('messaging');

// emit
await messaging.emit('my/custom/topic', { ID, rating });

// receive
messaging.on('my/custom/topic', async (msg) => {
  const { ID } = msg.data;
  // idempotent handling here
});
```

Configuration in `package.json` / `.cdsrc.json`:

```json
{
  "cds": {
    "requires": {
      "messaging": {
        "kind": "enterprise-messaging-shared",
        "format": "cloudevents"
      }
    }
  }
}
```

| `kind` | Use |
|---|---|
| `local-messaging`, `file-based-messaging` | Local development and tests |
| `enterprise-messaging-shared` | SAP Event Mesh via AMQP, shared queue; good default for a single app |
| `enterprise-messaging` | SAP Event Mesh over HTTP; incoming messages arrive through a webhook (CAP docs) |
| `event-mesh`, `event-mesh-shared` | Connect to an Event Mesh instance in SAP Integration Suite (beta): `event-mesh` over HTTP/webhooks, `event-mesh-shared` over AMQP; add with `cds add event-mesh` or `cds add event-mesh-shared` |
| `advanced-event-mesh` | SAP Integration Suite, advanced event mesh |
| `event-broker` | SAP Cloud Application Event Hub |
| `redis-messaging` | Redis pub/sub |
| `composite-messaging` | Routes topics to different brokers by glob pattern |

- `format: 'cloudevents'` sets CloudEvents-style prefixes (`publishPrefix: '$namespace/ce/'`,
  `subscribePrefix: '+/+/+/ce/'`).
- Events declared in CDS (`event reviewed { ... }`) can carry `@topic: 'my.custom.topic'`.
- For S/4HANA standard events, CAP can import the AsyncAPI description and subscribe with
  `srv.on('EventName', ...)` on the connected service.

## 9. CloudEvents

SAP standard and RAP events use the CloudEvents 1.0 envelope (the example below is illustrative; copy real `source`/`type` values from api.sap.com). Required attributes:
`specversion`, `id`, `source`, `type`. Common optional ones: `time`, `datacontenttype`,
`subject`. The business payload is in `data`.

```json
{
  "specversion": "1.0",
  "id": "a823e884-5edc-4194-a81a-f19296f5d45c",
  "source": "/default/sap.s4.beh/<system id>",
  "type": "sap.s4.beh.businesspartner.v1.BusinessPartner.Changed.v1",
  "time": "2026-11-26T10:00:00Z",
  "datacontenttype": "application/json",
  "data": { "BusinessPartner": "4711" }
}
```

- Use `id` + `source` for deduplication in consumers.
- `type` encodes object, operation and version. A new major version is a new type; subscribe
  explicitly instead of with a wildcard that silently picks it up.
- The SAP Business Accelerator Hub (api.sap.com) lists the standard S/4HANA events with
  their AsyncAPI specs; search there before modeling a custom event.

## 10. Checklist

- [ ] Sync API with external consumers → API Management proxy + product, key or OAuth first in PreFlow
- [ ] Every body-accepting proxy has JSON/XML threat protection
- [ ] SpikeArrest protects the backend, Quota enforces the plan; no ConcurrentRatelimit in new proxies
- [ ] Event payload under the broker's limit (1 MB for Event Mesh); large data fetched via API
- [ ] Durable queues, idempotent consumers, dedup on CloudEvents `id`
- [ ] On-premise S/4HANA: channel active in `/IWXBE/CONFIG`, outbound binding present
- [ ] CAP: `kind` matches the broker, `format: 'cloudevents'` when talking to SAP events
