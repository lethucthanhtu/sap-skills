# Authorizations & Security

Read for: PFCG roles, authorization objects and fields, SU24 authorization proposals, SU53,
STAUTHTRACE and ST01 traces, `AUTHORITY-CHECK` statements, `SAP_ALL` and `SAP_NEW` policy,
ABAP Cloud IAM apps, business catalogs and business roles, and linking to RAP authorization.

---

## 1. Traditional Authorization Model (ECC / S/4HANA On-Premise)

```
User (SU01)  →  PFCG Role  →  Profiles  →  Authorizations  →  Authorization Objects  →  Fields & Values
```

- **PFCG**: role maintenance. Builds menus, derives authorizations from transaction codes and
  SU24 default values, generates the runtime profile (mass generation with `SUPC`).
  Never edit generated profiles manually.
- **Single role vs. composite role**: single roles hold authorization data; composite roles group
  single roles for assignment to users.
- **Derived roles**: the parent role holds the menu and standard authorizations; child roles
  inherit and override organizational values (plant, company code).
- Build roles in DEV, test in QA, transport to PRD. Do not change roles directly in production.

### SU24 — Authorization Proposals

- SU24 maintains the proposal values for transactions, Web Dynpro applications and services.
- Check indicator in SU24: *Check / Maintain* means the check is active and the proposal values
  flow into the role; *Do Not Check* switches the check off for that application (SAP recommends
  this only for specific cases, verify per object).
- **Rule**: adjust SU24 proposals instead of inserting authorization objects manually in PFCG.
  A fix in SU24 reaches every role built for that transaction, and upgrades stay maintainable.
- **SU22** shows the SAP-delivered proposals; **SU24** holds the customer copy.
- **SU25**: upgrade post-processing of the proposals. It compares customer SU24 data with new
  SAP defaults (steps 2a/2b) and adjusts roles (step 2c).

---

## 2. Troubleshooting Missing Authorizations

### SU53 — Display Authorization Data

- Run `/nSU53` immediately after the "No authorization" message, in the user's session.
- Shows the last failed check: object, fields, values tested, and the values the user has.
- Limitations:
  - It shows only the last failed check; earlier failed checks are not shown.
  - It does not show successful checks.
  - It cannot help for background jobs or remote (RFC) calls, because the failure is not in
    the dialog session.
  - A program may handle `sy-subrc <> 0` silently; the user sees a different symptom.

### STAUTHTRACE vs. ST01

When SU53 is not enough, run an authorization trace.

| Property | STAUTHTRACE | ST01 |
|---|---|---|
| Scope | System-wide (all application servers from one screen) | Single application server, started on each |
| Content | Authorization checks only | System trace: authorization, kernel, RFC, DB, buffer |
| Output | Filterable ALV, duplicates removed | Raw trace list |
| Passed checks (RC 0) | Shown | Shown |
| Best for | End-to-end trace of a user across servers | Deep check on one known server |

Procedure (STAUTHTRACE, see SAP Note 2577291):
1. Open `STAUTHTRACE`, enter the user name, activate the trace.
2. Have the user reproduce the failing step once.
3. Deactivate the trace immediately (never leave it running; it costs performance).
4. Evaluate with the user and time filter.
5. Read the return codes: `RC = 0` check passed, `RC = 4` check failed for the value tested,
   `RC = 12` the user has no authorization for the object at all.
6. Fix SU24 proposals (so all roles inherit it) and the PFCG role, then test in QA.

Importing a trace into a PFCG role menu brings in only the transaction codes; the SU24 defaults
apply unless you separately import the authorization data from the trace.

---

## 3. The `AUTHORITY-CHECK` Statement

```abap
AUTHORITY-CHECK OBJECT 'Z_TRVL_SO'
  ID 'ACTVT'   FIELD '03'
  ID 'COMP_CD' FIELD company_code.

IF sy-subrc <> 0.
  " 0  = authorized
  " 4  = not authorized for the values tested (or incorrect fields / too many fields)
  " 12 = no authorization for the object at all
  " 24 = no longer set by the runtime; 40 = invalid user name in FOR USER
  RAISE EXCEPTION NEW zcx_no_authorization( ).
ENDIF.
```

Rules:
- Always check `sy-subrc` explicitly.
- Supply every field of the authorization object, or use `ID 'FIELD' DUMMY` for a field that
  should not be checked.
- Check before reading or changing data, not after the commit.
- Available in ABAP Cloud for your own or released authorization objects.
- In RAP, put the check in the authorization handler methods, not scattered through the
  behavior implementation (section 6).

---

## 4. Policy: No SAP_ALL / SAP_NEW in Production

| Profile | What it does | Production policy |
|---|---|---|
| `SAP_ALL` | All authorizations for all objects | Never for dialog or service users. Only an emergency (firefighter) user with approval, logging and short validity |
| `SAP_NEW` | Authorizations for checks that are new in a release | Temporary bridge during an upgrade (SU25) only; remove it as soon as the roles are adjusted. Never keep it in production |

Why it matters:
- It gives access to finance, HR, and system configuration; this is an audit finding in
  almost every framework (SOX, ISO 27001).
- It hides the real missing authorization, so the role is never fixed.

Do this instead: capture the failure with SU53 / STAUTHTRACE, correct the SU24 proposal, extend
the PFCG role in DEV, test in QA, transport to PRD.

---

## 5. ABAP Cloud: IAM Apps, Business Catalogs, Roles

In S/4HANA Cloud Public Edition and BTP ABAP Environment there is no PFCG or SU24 for custom
development. Access is modeled with IAM objects (created in ADT) and maintained in Fiori apps.

```
CDS access control (DCL) / authorization object / service binding
   → Authorization default values (ADT)
   → IAM app            (ADT; use type MBC, not IBS, outside DEV, verify)
   → Business catalog   (groups IAM apps; contains the restriction types)
   → Business role      (Fiori app "Maintain Business Roles"; restriction values per catalog)
   → Business user      (assigned the business role)
```

- **Authorization default values**: maintained from the service binding or the IAM app in ADT;
  they are derived from the access control and the authorization objects used. They replace
  SU24 proposals. Values can be overridden in the IAM app or restricted in the business role.
- **IAM app**: represents the app or service (OData, UI, outbound). Create separate IAM apps
  for display and for change activities when the access must be granted separately.
- **Restriction type / field**: the cloud view of an authorization object and its fields; an
  administrator maintains values in the business role (*Maintain Restrictions*).
- **Business catalog**: grouping of IAM apps; published, transported to the target tenant.
- **Business role**: assigns catalogs to users; an app can be switched off per role in the
  role maintenance without editing the catalog.
- Custom authorization objects are created in ADT (not SU21) and are used by
  `AUTHORITY-CHECK` and the DCL access control.
- A missing business role or catalog is the usual reason an app "does not show up" or returns 403
  for a user in a cloud system: check roles before debugging code.

---

## 6. RAP Authorization

For `authorization master`, `authorization dependent by`, `get_global_authorizations`,
`get_instance_authorizations`, privileged mode and precheck, follow
`domain/rap/references/authorization.md` instead of duplicating it here.

---

## Sources

| Topic | URL |
|---|---|
| SU53 and STAUTHTRACE for Fiori authorization errors | https://www.heflo.com/guides/sap-fiori/admin-troubleshooting/su53 |
| Authorization trace with STAUTHTRACE | https://www.daniel-berlin.de/security/sap-sec/authorization-trace-comfort-function-stauthtrace/ |
| SAP Authorizations Explained: Objects, PFCG Roles, SU53 | https://smartgrc.eu/blog/authorizations-in-sap-a-comprehensive-guide-to-effective-security-management/ |
| Create authorization model and IAM app (SAP tutorial) | https://developers.sap.com/tutorials/abap-environment-authorization |
| Editing authorization default values (SAP Help) | https://help.sap.com/docs/SAP_S4HANA_CLOUD/6aa39f1ac05441e5a23f484f31e477e7/266999e6b9244e728583e10dbbffc8bd.html |
| What's new in IAM in S/4HANA Cloud Public Edition | https://community.sap.com/t5/technology-blog-posts-by-sap/what-s-new-in-identity-and-access-management-in-sap-s-4hana-cloud-public/ba-p/14509036 |
| Role design strategy for S/4HANA Public Cloud | https://community.sap.com/t5/technology-blog-posts-by-members/role-design-strategy-for-sap-s-4-hana-public-cloud/ba-p/13795629 |
| `AUTHORITY-CHECK` in ABAP Cloud | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/ABAPAUTHORITY-CHECK.html |
