# Groovy Scripting in Cloud Integration

Read for: writing or reviewing Groovy script steps in SAP Integration Suite, Cloud
Integration. Covers the Script API (body, headers, properties), MPL attachments and
custom headers, reading credentials from the secure store, streaming XML and JSON,
raising errors for the exception subprocess, local unit testing, and the PII logging rule.
For when to use a script at all, see `references/iflow-design.md` section 4.

---

## 1. When a Script Is Justified

Use a script only when a standard step (Content Modifier, Converter, Router, Message
Mapping, XSLT) cannot do the job. Good reasons:

- JSON restructuring that the converters cannot express.
- Computed values (checksums, date arithmetic, dynamic routing keys).
- Reading security material or secure parameters at runtime.
- Adding searchable custom header properties to the MPL.

Keep each script small and single-purpose. Put shared functions in a Script Collection and
reference it from the iFlow, instead of copying code between iFlows.

## 2. Runtime Versions

| Script step version | Groovy version (per SAP Help "Define a Local Script Step") |
|---|---|
| 1.1 | Groovy 2.4.21 |
| 2.0 | Groovy 4.0.29 |

- SAP Help ("Define a Local Script Step") states that the Java 8 standard libraries can be used; check the current runtime version for your tenant.
- Check the runtime from inside a script: `groovy.lang.GroovySystem.getVersion()`.
- Groovy 4 moved several packages (for example `groovy.util.XmlSlurper` became
  `groovy.xml.XmlSlurper`). Re-test scripts when you raise the step version.
- JavaScript script steps run on Rhino. Prefer Groovy.

## 3. Script Skeleton and the Message API

```groovy
import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    // Body
    String body = message.getBody(String)            // whole payload as String
    // Reader reader = message.getBody(java.io.Reader) // streaming access

    // Headers (may leave the tenant with receiver calls)
    def headers = message.getHeaders()
    String contentType = headers.get('Content-Type')
    message.setHeader('X-Corr-Id', headers.get('SAP_MessageProcessingLogID'))

    // Exchange properties (stay inside the flow)
    def props = message.getProperties()
    String orderId = props.get('orderId')
    message.setProperty('processedAt', new Date().format("yyyy-MM-dd'T'HH:mm:ssXXX"))

    message.setBody(body)
    return message
}
```

Rules:

- The default function name is `processData`. Another name can be set in the script step.
- `getBody(String)` loads the full payload into memory. Use `getBody(java.io.Reader)` or
  `getBody(java.io.InputStream)` for large payloads.
- Put working data in **properties**, not headers. Headers are copied into outbound calls
  unless filtered by *Allowed Header(s)*, and large headers break HTTP receivers.
- Return the same `message` object.

## 4. Message Processing Log (MPL)

`messageLogFactory` is injected into every script, so no import is needed.

```groovy
def Message processData(Message message) {
    def messageLog = messageLogFactory.getMessageLog(message)
    if (messageLog != null) {
        // Searchable in Monitor via custom header properties
        messageLog.addCustomHeaderProperty('OrderNumber', message.getProperty('orderId') as String)
        messageLog.setStringProperty('Step', 'after-mapping')
    }
    return message
}
```

| Method | Use |
|---|---|
| `addCustomHeaderProperty(name, value)` | Business keys you want to search by. Never personal data |
| `setStringProperty(name, value)` | Small diagnostic values shown in the log |
| `addAttachmentAsString(name, text, mimeType)` | Attach text, for example a payload, to the MPL. Expensive; see section 5 |

Always null-check the message log (`messageLogFactory.getMessageLog(message)?.…` or an
explicit `if`). It can be null, for example when logging is reduced.

## 5. The PII and Payload Logging Rule

**Never write a payload to the MPL in production unless it is masked and the logging is
switched on by an externalized parameter.** SAP Help also advises against storing
payloads in the MPL in production because it loads storage and can affect tenant
availability. Use trace for short diagnosis instead.

Pattern: externalized parameter `EnablePayloadLogging` (default `false`) → Content Modifier
sets exchange property `enablePayloadLogging` = `{{EnablePayloadLogging}}` → script:

```groovy
import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    def enabled = (message.getProperty('enablePayloadLogging') ?: 'false').toString().toBoolean()
    if (!enabled) return message

    def messageLog = messageLogFactory.getMessageLog(message)
    if (messageLog == null) return message

    String body = message.getBody(String) ?: ''
    // Mask personal data before attaching (field names are examples)
    String masked = body
        .replaceAll(/(<Email>)[^<]*(<\/Email>)/, '$1***$2')
        .replaceAll(/("iban"\s*:\s*")[^"]*(")/, '$1***$2')
    if (masked.length() > 100_000) masked = masked.take(100_000) + '\n[truncated]'

    messageLog.addAttachmentAsString('Payload-masked', masked, 'text/plain')
    return message
}
```

Further rules:

- Prefer logging only in the exception subprocess, where you need the evidence.
- Regex masking is a minimum. For structured data, parse and mask by field.
- Never attach credentials, tokens, `Authorization` headers or full header maps.
- Attachments inherit the MPL retention. Assume anyone with monitoring access can read them.

## 6. Reading Security Material: SecureStoreService

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.ITApiFactory
import com.sap.it.api.securestore.SecureStoreService
import com.sap.it.api.securestore.UserCredential
import com.sap.it.api.securestore.exception.SecureStoreException

def Message processData(Message message) {
    String alias = message.getProperty('credentialAlias')   // from an externalized parameter
    def secureStore = ITApiFactory.getService(SecureStoreService.class, null)
    if (secureStore == null) throw new IllegalStateException('SecureStoreService not available')

    UserCredential cred
    try {
        cred = secureStore.getUserCredential(alias)
    } catch (SecureStoreException e) {
        throw new IllegalStateException("Cannot read credential '${alias}'", e)
    }
    if (cred == null) throw new IllegalStateException("Credential '${alias}' not found")

    String user = cred.getUsername()
    String password = new String(cred.getPassword())  // getPassword() returns char[]

    String basic = "${user}:${password}".bytes.encodeBase64().toString()
    message.setHeader('Authorization', "Basic ${basic}")
    // NEVER log user/password/basic, not even at debug level
    return message
}
```

Notes:

- The artifact is maintained in *Monitor → Integrations → Manage Security → Security
  Material*. The script refers to it only by alias.
- A **Secure Parameter** artifact is also read with `getUserCredential(alias)`; its value
  comes back from `getPassword()`.
- OAuth2 authorization code credentials use
  `getAccesTokenForOauth2AuthorizationCodeCredential(name)` (SAP's spelling, "Acces"),
  which returns an `AccessTokenAndUser`.
- Older blog posts use `ITApiFactory.getApi(...)`. Current SAP Help shows `getService`.
- Prefer letting the adapter handle authentication (credential name in the HTTP receiver).
  Read credentials in Groovy only when the adapter cannot do it, for example for a custom
  signature.
- If the header is set only for one call, remove it afterwards
  (`message.getHeaders().remove('Authorization')`) so it does not leak to later receivers.

## 7. XML: Streaming vs In-Memory

| API | Memory | Use |
|---|---|---|
| `XmlSlurper` | Lazy GPath, lighter than DOM | Reading and navigating; best default |
| `XmlParser` | Full node tree | Modifying a tree in place on small payloads |
| `StreamingMarkupBuilder` | Writes as it goes | Building large XML output |
| `MarkupBuilder` | Writer-based | Small outputs |
| StAX (`javax.xml.stream`) | True streaming | Very large payloads, one record at a time |

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import groovy.xml.XmlSlurper            // Groovy 4; in Groovy 2.4 use groovy.util.XmlSlurper
import groovy.xml.StreamingMarkupBuilder

def Message processData(Message message) {
    def reader = message.getBody(java.io.Reader)
    def orders = new XmlSlurper().parse(reader)

    def out = new StreamingMarkupBuilder().bind {
        Orders {
            orders.Order.findAll { it.Status.text() == 'OPEN' }.each { o ->
                Order(id: o.@id.text()) { Amount(o.Amount.text()) }
            }
        }
    }
    message.setBody(out.toString())
    return message
}
```

Namespaces: declare them on `XmlSlurper` (`.declareNamespace(...)`) or match by local name.

## 8. JSON

```groovy
import com.sap.gateway.ip.core.customdev.util.Message
import groovy.json.JsonSlurper
import groovy.json.JsonParserType
import groovy.json.JsonOutput

def Message processData(Message message) {
    def reader = message.getBody(java.io.Reader)
    def json = new JsonSlurper().setType(JsonParserType.LAX).parse(reader)

    def result = json.items.collect { [id: it.id, qty: it.quantity as Integer] }
    message.setBody(JsonOutput.toJson([items: result]))
    message.setHeader('Content-Type', 'application/json')
    return message
}
```

- `JsonParserType.LAX` accepts comments, unquoted keys and single quotes. Use it only for
  tolerant input; it can hide malformed data from a partner.
- The default parser is `CHAR_BUFFER`. `INDEX_OVERLAY` is recommended for JSON under 2 MB
  (parsed values may reference the original buffer, so don't cache them). `CHARACTER_SOURCE`
  uses character windows for JSON over 2 MB with constant performance.
- `JsonOutput.toJson` with `JsonOutput.prettyPrint` only for debugging. Pretty printing
  increases payload size.

## 9. Raising Errors for the Exception Subprocess

An uncaught exception in a script fails the message and passes control to the exception
subprocess. The exception text is available there as
`${exception.message}` and the exception object as property `CamelExceptionCaught`.

```groovy
def Message processData(Message message) {
    def body = message.getBody(String)
    if (!body?.trim()) {
        throw new IllegalArgumentException('Empty payload received; nothing to process')
    }
    return message
}
```

- Throw with a clear, data-free message. The message text ends up in the MPL, so do not
  put personal data into it.
- Distinguish business errors (no retry) from technical errors (retry). Set a property such
  as `errorType=BUSINESS` before throwing, and route on it in the exception subprocess.
- Do not swallow exceptions with an empty `catch`. That turns failures into silent data loss.

## 10. Local Unit Testing

Scripts can be tested outside the tenant by giving them a fake `Message`. Two common
approaches:

1. Add the Cloud Integration script API JAR (downloadable from the Using Script API
   section of the Cloud Integration page on SAP Development Tools) and Apache Camel to a Gradle or Maven project, and build a
   `Message` with the SDK classes.
2. Use a small stub class with the same methods (`getBody`, `setBody`, `getHeaders`,
   `setHeader`, `getProperties`, `setProperty`, `getProperty`) and run the script with
   `GroovyShell`, binding `messageLogFactory` to a stub.

```groovy
// test/ScriptSpec.groovy (Spock or plain JUnit both work)
class StubMessage {
    def body; Map headers = [:]; Map properties = [:]
    def getBody(Class c = String) { c == java.io.Reader ? new StringReader(body as String) : body }
    void setBody(b) { body = b }
    Map getHeaders() { headers }; void setHeader(String k, v) { headers[k] = v }
    Map getProperties() { properties }; def getProperty(String k) { properties[k] }
    void setProperty(String k, v) { properties[k] = v }
}

def shell = new GroovyShell(new Binding([messageLogFactory: [getMessageLog: { m -> null }]]))
def script = shell.parse(new File('src/main/resources/script/filterOpen.groovy'))
def msg = new StubMessage(body: '<Orders><Order id="1"><Status>OPEN</Status><Amount>5</Amount></Order></Orders>')
def result = script.processData(msg)
assert result.body.contains('<Order id=\'1\'>')
```

The stub approach needs the script's `import ...Message` to resolve. Put a stub class with
that package name on the test classpath, or use the real JAR. `SecureStoreService` is not
available outside the tenant (or in the Groovy IDE), so wrap credential access in a
function you can replace in tests.

## 11. Review Checklist

- [ ] Could a standard step replace this script?
- [ ] Large payloads read as `Reader` or stream, not `String`?
- [ ] Working data in properties, not headers?
- [ ] No payload, header map, token or password written to the MPL or exception message?
- [ ] Payload logging masked, size-limited and behind an externalized switch?
- [ ] Message log and SecureStoreService null-checked?
- [ ] Exceptions thrown with clear, data-free messages; no empty catch?
- [ ] Imports valid for the script step version (Groovy 2.4 vs 4)?
- [ ] Unit test exists for non-trivial logic?

## 12. Sources

| Topic | URL |
|---|---|
| Read security-related artifacts (SecureStoreService) | https://help.sap.com/docs/integration-suite/sap-integration-suite/read-security-related-artifacts |
| Add information to the MPL | https://help.sap.com/docs/cloud-integration/sap-cloud-integration/add-information-to-message-processing-log |
| Script step to log payload | https://help.sap.com/docs/cloud-integration/sap-cloud-integration/create-script-step-to-log-payload |
| Define a local script step (Groovy versions) | https://help.sap.com/docs/r/368c481cd6954bdfa5d0435479fd4eaf/Cloud/en-US/03b32eb2c5c249f0a59bcd27c44d1e4e.html |
