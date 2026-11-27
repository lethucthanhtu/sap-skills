# Annotations That Drive Fiori Elements

Read for: which UI/Common vocabulary term produces which UI element, and the same List Report / Object Page written as an ABAP CDS metadata extension and as CAP CDS annotations.

---

## 1. Where annotations go

Put UI annotations in a **metadata extension** (ABAP: `.ddlx`, see `domain/cds/references/metadata-extensions.md`) or CAP
`annotations.cds` / `app/<app>/annotations.cds`, not in the base view or the domain model.

- ABAP CDS annotations (`@UI.lineItem: [{ position: 10 }]`) are translated into the OData
  vocabulary terms when the service is published. You never write `UI.LineItem` in ABAP.
- CAP writes the vocabulary terms directly (`@UI.LineItem: [...]`) in `annotate … with`.
- Annotate the **projection / service entity** the app consumes (RAP: `C_*` / `ZC_*`
  projection; CAP: the service entity), not the interface view or the DB entity.

---

## 2. Term → UI element

| Annotation (term) | Effect |
|---|---|
| `UI.HeaderInfo` | Object type name, title, description in the object page header |
| `UI.LineItem` | Table columns (use `position`/order, `importance`) |
| `UI.SelectionFields` | Filter bar fields |
| `UI.Facets` / `UI.FieldGroup` | Object page sections and field groups |
| `UI.Identification` | Header/identification fields and actions |
| `UI.DataPoint`, `UI.Chart` | KPIs, micro charts, ALP charts |
| `UI.PresentationVariant`, `UI.SelectionPresentationVariant` | Default sort, grouping, visualisation; tabs in the list report |
| `Common.ValueList` (`@Consumption.valueHelpDefinition` in ABAP CDS) | Value help |
| `Common.Text` + `UI.TextArrangement` | Show text next to/instead of an ID |
| `UI.Hidden`, `Core.Computed`, `Common.FieldControl` | Visibility / read-only / mandatory |
| `Common.SideEffects` | Refresh fields after a change (RAP: `side effects` in BDEF) |
| `UI.DataFieldForAction` (in `LineItem` / `Identification`) | Button for a bound action |
| `UI.Criticality` / `criticality` on a data field | Semantic colour (0 neutral, 1 negative, 2 critical, 3 positive) |

---

## 3. The same app in ABAP CDS (RAP projection)

```abap
" ZC_TRAVEL_M.ddlx  [ABAP Cloud / S/4HANA on-prem]  metadata extension
@Metadata.layer: #CUSTOMER
@UI.headerInfo: { typeName:       'Travel',
                  typeNamePlural: 'Travels',
                  title:          { type: #STANDARD, value: 'TravelID' },
                  description:    { value: 'Description' } }
@UI.presentationVariant: [{ sortOrder: [{ by: 'BeginDate', direction: #DESC }] }]
annotate entity ZC_Travel_M with
{
  @UI.facet: [
    { id: 'Travel',   purpose: #STANDARD, type: #IDENTIFICATION_REFERENCE,
      label: 'Travel', position: 10 },
    { id: 'Dates',    purpose: #STANDARD, type: #FIELDGROUP_REFERENCE,
      targetQualifier: 'Dates', label: 'Dates', position: 20 },
    { id: 'Booking',  purpose: #STANDARD, type: #LINEITEM_REFERENCE,
      targetElement: '_Booking', label: 'Bookings', position: 30 } ]

  @UI: { lineItem:       [{ position: 10, importance: #HIGH }],
         identification: [{ position: 10 }],
         selectionField: [{ position: 10 }] }
  TravelID;

  @UI: { lineItem:       [{ position: 20 }],
         selectionField: [{ position: 20 }] }
  @Consumption.valueHelpDefinition: [{ entity: { name: '/DMO/I_Agency', element: 'AgencyID' } }]
  AgencyID;

  @UI.fieldGroup: [{ qualifier: 'Dates', position: 10 }]
  BeginDate;

  @UI.fieldGroup: [{ qualifier: 'Dates', position: 20 }]
  EndDate;

  @UI: { lineItem:       [{ position: 30, criticality: 'StatusCriticality' },
                          { type: #FOR_ACTION, dataAction: 'acceptTravel', label: 'Accept' }],
         identification: [{ type: #FOR_ACTION, dataAction: 'acceptTravel', label: 'Accept' }] }
  OverallStatus;

  @UI.hidden: true
  StatusCriticality;
}
```

- `@Metadata.layer` is required (`#CORE`, `#LOCALIZATION`, `#INDUSTRY`, `#PARTNER`,
  `#CUSTOMER`; later layers win). The projection needs `@Metadata.allowExtensions: true`.
- Text for an ID: in the projection view, `@ObjectModel.text.element: ['AgencyName']` and
  `@UI.textArrangement: #TEXT_FIRST` (or the association-based text, release-dependent —
  see `domain/cds/references/metadata-extensions.md`).
- `@Consumption.valueHelpDefinition` belongs on the projection or in the extension; the value
  help entity must be exposed in the service definition.

---

## 4. The same app in CAP CDS

```cds
// app/travels/annotations.cds  [CAP CDS]
using TravelService as service from '../../srv/travel-service';

annotate service.Travels with @(
  UI: {
    HeaderInfo: {
      TypeName: 'Travel', TypeNamePlural: 'Travels',
      Title: { Value: travelID }, Description: { Value: description }
    },
    SelectionFields: [ travelID, agency_ID ],
    LineItem: [
      { Value: travelID },
      { Value: agency_ID },
      { Value: status_code, Criticality: status.criticality },
      { $Type: 'UI.DataFieldForAction', Action: 'TravelService.acceptTravel', Label: 'Accept' }
    ],
    Facets: [
      { $Type: 'UI.ReferenceFacet', ID: 'Dates',    Label: 'Dates',    Target: '@UI.FieldGroup#Dates' },
      { $Type: 'UI.ReferenceFacet', ID: 'Bookings', Label: 'Bookings', Target: 'bookings/@UI.LineItem' }
    ],
    FieldGroup #Dates: { Data: [ { Value: beginDate }, { Value: endDate } ] }
  }
);

annotate service.Travels with {
  agency @(
    Common.Text: agency.name,
    Common.TextArrangement: #TextFirst,
    Common.ValueList: {
      CollectionPath: 'Agencies',
      Parameters: [
        { $Type: 'Common.ValueListParameterInOut',       LocalDataProperty: agency_ID, ValueListProperty: 'ID' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' }
      ]
    }
  );
  description @UI.MultiLineText;
};
```

- Shortcut: `@cds.odata.valuelist` on the target entity generates a simple value list for every
  association to it.
- Field labels come from `@title` / `@Common.Label` on the element (use `{i18n>key}`).
- Draft: `@odata.draft.enabled` on the service entity — see `domain/cap/DOMAIN.md`.
- Check the result in `$metadata` or with the Fiori tools annotation language server; typos in
  paths are silently ignored at runtime.

---

## 5. ABAP ↔ CAP quick map

| ABAP CDS | CAP CDS (OData term) |
|---|---|
| `@UI.headerInfo` (entity) | `@UI.HeaderInfo` |
| `@UI.lineItem: [{ position }]` (element) | `@UI.LineItem: [ { Value: x } ]` (entity, order = position) |
| `@UI.selectionField` | `@UI.SelectionFields: [ … ]` |
| `@UI.facet: [{ type: #FIELDGROUP_REFERENCE, targetQualifier }]` | `@UI.Facets: [ { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Q' } ]` |
| `@UI.fieldGroup: [{ qualifier }]` | `@UI.FieldGroup #Q: { Data: [ … ] }` |
| `@UI.identification` | `@UI.Identification` |
| `type: #FOR_ACTION, dataAction` | `$Type: 'UI.DataFieldForAction', Action: 'Service.action'` |
| `@Consumption.valueHelpDefinition` | `@Common.ValueList` (or `@cds.odata.valuelist`) |
| `@ObjectModel.text.element` + `@UI.textArrangement` | `@Common.Text` + `@Common.TextArrangement` |
| `@UI.hidden` | `@UI.Hidden` |
| Feature control in BDEF | `@Common.FieldControl`, `@readonly`, `@mandatory` |

---

## 6. Common mistakes

| Mistake | Fix |
|---|---|
| UI annotations in the interface view / DB entity | Metadata extension or `annotations.cds` on the consumed entity |
| Writing `@UI.LineItem` in ABAP CDS (or `@UI.lineItem` in CAP) | ABAP uses camelCase element annotations; CAP uses the vocabulary terms |
| Missing `@Metadata.allowExtensions: true` | `.ddlx` is ignored; add it to the projection |
| Facet target qualifier doesn't match the field group | Same qualifier string in both (`Dates` / `#Dates`) |
| Value help entity not in the service | Expose it in the service definition / CAP service |
| Read-only / mandatory only via `UI.Hidden` or UI code | Back-end feature control (RAP BDEF, CAP `@readonly` / `@mandatory` / `FieldControl`) |
