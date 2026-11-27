# CAP Remote Services, Messaging, Queues, Multitenancy and Tests

Read for: `cds import`, `cds.connect.to`, destinations and hybrid testing, mocking remote services, events and messaging services, the transactional queue (outbox), MTX multitenancy, `cds.test`.

---

## 1. Importing a remote API

```bash
cds import API_BUSINESS_PARTNER.edmx --as cds   # EDMX (V2/V4), OpenAPI or AsyncAPI
```

- Writes `srv/external/API_BUSINESS_PARTNER.cds` (and copies the input file there) and adds an
  entry under `cds.requires` in `package.json`.
- Kind mapping: OData V2 → `odata-v2`, OData V4 → `odata` (alias `odata-v4`), OpenAPI → `rest`.
- `--force` (only together with `--as`) overwrites an earlier import.
- Calling another CAP app: export its API with `cds compile srv -s OrdersService -2 edmx` and
  import that; don't copy its `.cds` files.
- Get S/4HANA EDMX files from the SAP Business Accelerator Hub (api.sap.com).
- 404s on associations usually mean the model invents foreign keys that the real service lacks;
  re-import with a current `cds import` (it declares empty keys for associations).

Define your own projection on the imported entity, exposing only what the app needs:

```cds
// srv/supplier-service.cds  [CAP CDS]
using { API_BUSINESS_PARTNER as bp } from './external/API_BUSINESS_PARTNER';

service SupplierService {
  @readonly entity Suppliers as projection on bp.A_BusinessPartner {
    key BusinessPartner as ID,
        BusinessPartnerFullName as name,
        BusinessPartnerIsBlocked as isBlocked
  };
}
```

---

## 2. Configuring and calling the remote service

```jsonc
// package.json
{
  "cds": {
    "requires": {
      "API_BUSINESS_PARTNER": {
        "kind": "odata-v2",
        "model": "srv/external/API_BUSINESS_PARTNER",
        "[production]": {
          "credentials": {
            "destination": "S4HANA",                              // BTP destination name
            "path": "/sap/opu/odata/sap/API_BUSINESS_PARTNER"
          }
        }
      }
    }
  }
}
```

```js
// srv/supplier-service.js  [CAP Node.js]
const cds = require('@sap/cds')
module.exports = class SupplierService extends cds.ApplicationService {
  async init() {
    const bp = await cds.connect.to('API_BUSINESS_PARTNER')
    this.on('READ', 'Suppliers', req => bp.run(req.query))   // delegate; errors propagate (R3)
    return super.init()
  }
}
```

- `cds.connect.to()` returns a cached `cds.RemoteService`; projection fields are translated
  back to remote names automatically when the query is delegated.
- Destinations come from the BTP Destination service (plus Connectivity service and Cloud
  Connector for on-premise). Principal propagation: destination of type
  `PrincipalPropagation` / `OAuth2SAMLBearerAssertion`; `forwardAuthToken: true` forwards the
  user's JWT to another app in the same trust (see `domain/btp/references/connectivity-security.md`).
- Recent CAP releases allow `cds.connect.to('https://…')` with a plain URL for quick tests —
  never in production.
- CAP Java: `cds.remote.services` in `application.yaml`, dependency `cds-feature-remote-odata`.

Mashups: CAP cannot join a local and a remote entity in one database query. Read the remote
data in a handler and merge, or replicate (events / scheduled job) into a local table.

---

## 3. Local development without the back end

| Mode | Command | What happens |
|---|---|---|
| Mocked | `cds watch` | Imported services without credentials are served in-process from the model; add `.csv` test data under `srv/external/data` or `db/data` (verify path for your version) |
| Mock in its own process | `cds mock API_BUSINESS_PARTNER` | Runs the mock as a separate server the app connects to |
| Hybrid | `cds bind -2 my-destination,my-xsuaa` then `cds watch --profile hybrid` | Local app, real BTP service bindings (destination, XSUAA, HANA) |
| Java hybrid | `cds bind --exec -- mvn spring-boot:run` | Same for CAP Java |

`cds bind` stores only references to service keys in `.cdsrc-private.json`; the credentials are
fetched at runtime. Keep that file out of Git.

---

## 4. Events and messaging

```cds
service ReviewsService {
  entity Reviews { key ID : UUID; book : UUID; rating : Integer; }
  @topic: 'sap.example.reviews.reviewed.v1'    // default topic is the fully qualified name
  event reviewed { book : UUID; rating : Decimal; }
}
```

```js
// emit — sent after the transaction commits
await this.emit('reviewed', { book, rating })

// consume in another service
const reviews = await cds.connect.to('ReviewsService')
reviews.on('reviewed', async msg => { /* msg.data.book, msg.data.rating */ })

// low-level topic access
const messaging = await cds.connect.to('messaging')
messaging.on('sap/s4/beh/businesspartner/v1/BusinessPartner/Changed/v1', msg => { /* ... */ })
```

`cds.requires.messaging.kind` (Node.js):

| Kind | Broker |
|---|---|
| `local-messaging` | In-process (tests) |
| `file-based-messaging` | Local file (multi-process dev) |
| `enterprise-messaging-shared` | SAP Event Mesh over AMQP |
| `enterprise-messaging` | SAP Event Mesh over HTTP (webhooks) |
| `event-mesh`, `event-mesh-shared` | Event Mesh in SAP Integration Suite |
| `advanced-event-mesh` | SAP Integration Suite, advanced event mesh (plugin `@cap-js/advanced-event-mesh`) |
| `event-broker` | SAP Cloud Application Event Hub (plugin `@cap-js/event-broker`) — S/4HANA business events |
| `redis-messaging` | Redis Pub/Sub (beta) |
| `composite-messaging` | Routes topics to several brokers |

Other options: `format: 'cloudevents'`, `publishPrefix` / `subscribePrefix`, `queue` settings,
`inboxed: true` (store incoming messages before processing). Check the release notes for the
plugin and kind names of your CAP version (R1).

---

## 5. Transactional queue (outbox)

- `cds.queued(srv)` wraps a service: calls are written to `cds.outbox.Messages` in the
  current transaction and executed after commit, with retries. Use it for remote calls that
  must happen exactly when the business transaction commits.
- Messaging and audit log services are queued automatically (persistent queue by default).
- Per service: `cds.requires.<srv>.outboxed: true`; global: `cds.requires.queue`
  (`false` disables).
- Since cds 9, `cds.queued` / `cds.unqueued` and `cds.requires.queue` replace
  `cds.outboxed` / `cds.unboxed` and `cds.requires.outbox`.
- cds 10 changed defaults: `maxAttempts` 10 (was 20), `legacyLocking` false — read the release
  notes before upgrading.
- `srv.schedule('event', data).every('1h')` / `.after(ms)` upserts a singleton task — a light
  replacement for cron jobs (Node.js).
- The queued call returns before the remote operation runs: no return value. React with
  `srv.after('Event/#succeeded' | 'Event/#failed', …)` (alpha, Node.js only).

```js
const s4 = cds.queued(await cds.connect.to('API_BUSINESS_PARTNER'))
await s4.send('POST', '/A_BusinessPartner', payload)   // persisted, retried after commit
```

---

## 6. Multitenancy (MTX) and extensibility

```bash
cds add multitenancy          # adds @sap/cds-mtxs and the mtx/sidecar app
cds add hana,xsuaa,mta        # Cloud Foundry (or: cds add kyma)
cds watch mtx/sidecar         # terminal 1
cds watch --with-mtx          # terminal 2
cds subscribe t1 --to http://localhost:4005
```

- Sidecar handles subscribe / unsubscribe / upgrade; each tenant gets its own HDI container
  (or a HANA tenant with TMS v2, plan `hana-multitenancy` — verify availability).
- Subscription goes through the SaaS Provisioning service (SaaS registry) and needs routes
  for each subscriber subdomain.
- Schema upgrades for all tenants: `cds-mtx upgrade '*'` (as CF task / hook / K8s job).
- Feature toggles and tenant extensions (`cds.requires.extensibility`, `toggles`) are part of
  `@sap/cds-mtxs`; extension projects are pushed with `cds push`.

---

## 7. Testing with `cds.test`

```js
// test/supplier.test.js  (works with jest, mocha, or node --test)
const cds = require('@sap/cds')
const { GET, POST, expect, axios } = cds.test(__dirname + '/..')

describe('SupplierService', () => {
  beforeAll(() => { axios.defaults.auth = { username: 'alice', password: '' } }) // mocked user
  it('lists suppliers', async () => {
    const { status, data } = await GET('/odata/v4/supplier/Suppliers?$top=1')
    expect(status).to.equal(200)
    expect(data.value).to.have.length(1)
  })
  it('rejects unauthorized writes', async () => {
    await expect(POST('/odata/v4/supplier/Suppliers', {}, { auth: { username: 'bob' } }))
      .to.be.rejectedWith(/403/)
  })
})
```

- `cds.test` starts the server in-process on a random port with SQLite in memory and the
  mocked remote services.
- `test.data.reset()` (from `const test = cds.test(...)`) resets the database between tests.
- Mocked users come from `cds.requires.auth.users` (`kind: 'mocked'`); test the `@restrict`
  rules with real role combinations, not only an admin user.

---

## 8. Common mistakes

| Mistake | Fix |
|---|---|
| URL / user / password of S/4HANA in `package.json` | `credentials.destination` in `[production]`, `cds bind` for hybrid |
| Exposing the full imported entity | Own projection with the fields the app needs |
| Join across local and remote entities in one CQL | Read remote in a handler, merge, or replicate |
| Remote POST inside the request without queue | `cds.queued(srv)` so it runs after commit and retries |
| Code still using `cds.outboxed` / `cds.requires.outbox` on cds 9+ | `cds.queued` / `cds.requires.queue` |
| Event payloads with whole entities | Small, versioned events with keys; consumers read details |
| Tests only with an admin mock user | Test each role, including denied access |
