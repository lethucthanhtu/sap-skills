# SAP BTP ABAP Environment

Read for: provisioning an ABAP Environment system, communication scenarios / systems / arrangements, outbound HTTP calls, application jobs, application logs, IAM (business catalogs and roles), software components and gCTS transports.

---

## 1. What the ABAP Environment is

- A Cloud Foundry service instance (service `abap`) that gives you an ABAP system restricted to
  **ABAP Cloud**: released APIs only, RAP for transactional apps, CDS for data models, ADT as
  the only IDE (no SAP GUI, no SE80 / SE38 / SM59 / SM36).
- Same language version and release contract as developer extensibility in S/4HANA Cloud and
  "embedded Steampunk" on S/4HANA on-premise / private cloud; the difference is the platform
  around it (BTP subaccount, CF space, BTP cockpit, Fiori admin apps in the system itself).
- Released objects are checked with the *Released Objects* view in ADT or the Cloudification
  Repository (`domain/clean-core/references/released-classes.md`).

| Classic tool | ABAP Environment replacement |
|---|---|
| SE38 report | Class implementing `IF_OO_ADT_CLASSRUN` (console) or an application job |
| SM36 / SM37 | Application jobs (Fiori app *Application Jobs*) |
| SLG1 | Application logs (`CL_BALI_*`), Fiori app *Application Logs* (`nw.core.applogs`) |
| SM59 | Communication scenario + communication system + communication arrangement |
| PFCG / SU01 | IAM apps, business catalogs, business roles, *Maintain Business Users* |
| STMS | Software components + gCTS (*Manage Software Components*) or CTMS |

---

## 2. Provisioning

Options: BTP cockpit (create service instance `abap`), BTP CLI / Terraform, or the CF CLI.
Project Piper step `abapEnvironmentCreateSystem` documents the parameters a pipeline passes:

| Piper parameter | Meaning |
|---|---|
| `cfService` / `cfServicePlan` | Service and plan (example manifest uses `abap` / `standard`) |
| `abapSystemAdminEmail` | E-mail of the initial administrator |
| `abapSystemDescription` | System description |
| `abapSystemID` | Three-character system name (maps to `sapSystemName`), default `H02` |
| `abapSystemIsDevelopmentAllowed` | `true` for dev systems, `false` for test/prod |
| `abapSystemSizeOfPersistence` / `abapSystemSizeOfRuntime` | Sizing (HANA persistence / ABAP runtime units) |

```bash
# CF CLI equivalent (parameter names follow the service's JSON schema — verify for your plan)
cf create-service abap standard my-abap-dev -c '{
  "admin_email": "admin@example.com",
  "description": "Dev system",
  "is_development_allowed": true,
  "sapsystemname": "DEV",
  "size_of_persistence": 4,
  "size_of_runtime": 1
}'
```

The exact JSON parameter names, plans (`standard`, `free`, `saas_oem`, …) and minimum sizes
differ by region and contract: check the service's parameter schema in the cockpit and the
Discovery Center before quoting them (verify).

Landscape rules:

- One system per role (DEV with `is_development_allowed=true`, TEST/PROD with `false`).
- Development happens only in DEV; other systems receive code through software components.
- System hibernation / start-stop and the free tier have their own limits — check the
  Discovery Center entry for the service.

---

## 3. Communication management (inbound and outbound integration)

| Object | Created where | Purpose |
|---|---|---|
| **Communication scenario** | ADT (developer, transported) or SAP-delivered (`SAP_COM_xxxx`) | Template: which inbound services / outbound services, which auth methods |
| **Communication system** | Fiori app *Communication Systems* (admin, per system) | The partner: host, port, Cloud Connector location, inbound and outbound users |
| **Communication arrangement** | Fiori app *Communication Arrangements* (admin) | Binds one scenario to one communication system and activates it |
| **Communication user** | Fiori app *Maintain Communication Users* | Technical user for inbound calls (basic or certificate) |

Inbound: expose a RAP service binding through an inbound service in a communication scenario;
callers authenticate with the communication user or OAuth.

Outbound HTTP:

```abap
" [ABAP Cloud] outbound HTTP via a communication arrangement — no host, no credentials in code
TRY.
    DATA(destination) = cl_http_destination_provider=>create_by_comm_arrangement(
                          comm_scenario  = 'ZCS_SUPPLIER_API'        " custom scenario (ADT)
                          service_id     = 'ZOS_SUPPLIER_API_REST'   " outbound service ID
                          comm_system_id = 'SUPPLIER_PROD' ).        " only if several systems
    DATA(client)  = cl_web_http_client_manager=>create_by_http_destination( destination ).
    DATA(request) = client->get_http_request( ).
    request->set_uri_path( '/api/v1/suppliers' ).
    request->set_header_field( i_name = 'Accept' i_value = 'application/json' ).
    DATA(response) = client->execute( if_web_http_client=>get ).
    DATA(status)   = response->get_status( ).
    DATA(body)     = response->get_text( ).
    client->close( ).
  CATCH cx_http_dest_provider_error cx_web_http_client_error INTO DATA(error).
    " log via CL_BALI_* (section 5) and raise a business exception — never swallow
ENDTRY.
```

- `create_by_cloud_destination( i_name = ... i_authn_mode = if_a4c_cp_service=>service_specific )`
  reads a destination from the BTP Destination service instead (SAP Help marks this direct
  in-code call as not recommended; prefer a communication system / outbound service).
- On S/4HANA on-premise ABAP Cloud code, `create_by_destination( 'SM59_NAME' )` is used for
  RFC-style HTTP destinations; prefer communication arrangements when available (verify the
  release state of each method in the Released Objects view).
- OData consumption: generate a **service consumption model** in ADT from the EDMX and use the
  client proxy (`/iwbep/if_cp_client_proxy`) on top of the HTTP client.
- On-premise targets go through the Cloud Connector: set the Cloud Connector location in the
  communication system.

---

## 4. Application jobs (replacement for SM36 reports)

Three objects:

1. **Job class** implementing `IF_APJ_DT_EXEC_OBJECT` (design time: `get_parameters` declares
   parameters and select options, like a selection screen) and `IF_APJ_RT_EXEC_OBJECT`
   (runtime: `execute` receives the parameter values).
2. **Job catalog entry**: points to the class.
3. **Job template**: default values on top of a catalog entry; users schedule templates in the
   *Application Jobs* Fiori app.

Create catalog entry and template in ADT (current recommendation). Programmatic creation uses
`cl_apj_dt_create_content=>get_instance( )` with `create_job_cat_entry` /
`create_job_template_entry` (released API in the ABAP environment; verify on-premise availability, the class does
not exist on older on-premise releases). Scheduling from code: `cl_apj_rt_api=>schedule_job`.

```abap
CLASS zcl_supplier_sync_job DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES if_apj_dt_exec_object.
    INTERFACES if_apj_rt_exec_object.
ENDCLASS.

CLASS zcl_supplier_sync_job IMPLEMENTATION.
  METHOD if_apj_dt_exec_object~get_parameters.
    et_parameter_def = VALUE #(
      ( selname = 'P_TEST' kind = if_apj_dt_exec_object=>parameter datatype = 'C' length = 1
        param_text = 'Test run' checkbox_ind = abap_true changeable_ind = abap_true ) ).
    et_parameter_val = VALUE #(
      ( selname = 'P_TEST' kind = if_apj_dt_exec_object=>parameter sign = 'I' option = 'EQ' low = abap_true ) ).
  ENDMETHOD.

  METHOD if_apj_rt_exec_object~execute.
    DATA(test_run) = VALUE #( it_parameters[ selname = 'P_TEST' ]-low OPTIONAL ).
    " ... business logic; write an application log assigned to this job (section 5)
  ENDMETHOD.
ENDCLASS.
```

(Field names of `et_parameter_def` follow the sample repo SAP-samples/abap-platform-application-jobs;
check them against the interface in your system.)

Users need a business role that contains the catalog generated for the job template (S/4HANA
Cloud generates an IAM app with the template; without it the template is not visible).

---

## 5. Application logs (`CL_BALI_*`)

Create the log **object** and **subobject** first (ADT: *Application Log Object*); a typo or a
missing object raises `CX_BALI_INVALID_PARAMETER` / `CX_BALI_RUNTIME`.

```abap
TRY.
    DATA(log) = cl_bali_log=>create_with_header(
                  header = cl_bali_header_setter=>create( object      = 'ZSUPPLIER'
                                                          subobject   = 'SYNC'
                                                          external_id = |Run { sy-datum }| ) ).
    log->add_item( item = cl_bali_free_text_setter=>create(
                            severity = if_bali_constants=>c_severity_status
                            text     = 'Supplier sync started' ) ).
    log->add_item( item = cl_bali_message_setter=>create(
                            severity   = if_bali_constants=>c_severity_error
                            id         = 'ZSUPPLIER'
                            number     = '001'
                            variable_1 = 'S100' ) ).
    log->add_item( item = cl_bali_exception_setter=>create(
                            severity  = if_bali_constants=>c_severity_error
                            exception = error ) ).        " any CX_ instance
    cl_bali_log_db=>get_instance( )->save_log(
      log                        = log
      assign_to_current_appl_job = abap_true ).           " shows the log in the job's detail
  CATCH cx_bali_runtime INTO DATA(bali_error).
    " logging must not hide the original error
ENDTRY.
```

- `save_log` uses the caller's LUW: the log is committed only with the application's
  `COMMIT WORK` / RAP save. `save_log_2nd_db_connection` commits immediately (use it when the
  main LUW may roll back but the log must survive).
- In RAP, write logs in the save sequence (`save_modified`) or with the 2nd DB connection —
  never `COMMIT WORK` in a behavior implementation.
- Read logs: `cl_bali_log_db=>get_instance( )->load_log( handle = ... )`, `->get_all_items( )`.

---

## 6. Identity and access management

| Object | Who creates it | Notes |
|---|---|---|
| IAM app | Developer (ADT), linked to a service binding / job template | Declares the authorization objects and values the app needs |
| Business catalog | Developer (ADT) | Groups IAM apps; transported with the software component |
| Business role template | Developer (optional) | Ready-made role for customers |
| Business role | Administrator (*Maintain Business Roles*) | Catalogs + restrictions (read/write, value restrictions) |
| Business user | Administrator / IAS federation | Assigned business roles |

- Authorization checks in code: `AUTHORITY-CHECK` on custom authorization objects declared in
  the IAM app, or RAP `authorization master ( global, instance )` with
  `domain/rap/DOMAIN.md` rules.
- Users log on through IAS (trusted IdP); BTP role collections control the cockpit, business
  roles control the ABAP system.

---

## 7. Software components, gCTS and transports

- A **software component** is a Git repository managed by SAP; it becomes a structure package
  in each system after **Clone**. Create, clone, pull and branch in the Fiori app
  *Manage Software Components* (business catalog `SAP_A4C_BC_MSCL_PC`).
- Release a transport request in DEV → it becomes a commit; **Pull** in TEST/PROD imports and
  activates it. A system holds one branch of a component at a time; open transports block a
  pull or branch switch.
- gCTS transports work between systems in **one global account**. Across global accounts or
  for add-on delivery (multitenant SaaS), use the add-on build pipeline (Piper
  `abapEnvironmentPipeline`) and the Landscape Portal.
- Automation: Piper steps (`abapEnvironmentCloneGitRepo`, `abapEnvironmentPullGitRepo`,
  `abapEnvironmentRunATCCheck`, `abapEnvironmentRunAUnitTest`), or the
  Manage Software Components OData API (`a4c_mswc_api`).
- Bring your own Git (GitHub, GitLab, …) is supported for software components since release
  2402.
- ATC: run with the `ABAP_CLOUD_DEVELOPMENT_DEFAULT` check variant (the default variant per SAP Help) in CI before
  releasing transports.

---

## 8. Common mistakes

| Mistake | Fix |
|---|---|
| Host names and passwords in ABAP code | Communication arrangement + `create_by_comm_arrangement` |
| `WRITE` / SE38 report expectations | `IF_OO_ADT_CLASSRUN` for ad-hoc, application job for scheduled work |
| Swallowing HTTP errors | Log with `CL_BALI_*`, raise a typed exception, let the job fail visibly |
| Developing in TEST/PROD | `is_development_allowed = false`; changes only through software components |
| Using non-released objects (`cl_http_client`, `BAPI_*` without wrapper) | Released successor or a wrapper on the S/4HANA side (`domain/clean-core/DOMAIN.md`) |
| Job template not visible to users | Add the generated IAM app / catalog to a business role |
