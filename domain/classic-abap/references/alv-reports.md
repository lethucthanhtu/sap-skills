# Classic Reports and ALV

Read for: executable report structure, report events, selection screens, SALV (`CL_SALV_TABLE`),
editable grids (`CL_GUI_ALV_GRID`), SALV with IDA on HANA, and background behaviour.

---

## 1. Availability

| Environment | Reports, selection screens, ALV |
|---|---|
| SAP ECC | Available (all ALV variants) |
| S/4HANA on-premise / private cloud, classic ABAP | Available; SALV IDA is the choice for large HANA tables |
| ABAP Cloud (BTP ABAP environment, S/4HANA Cloud Public Edition, tier 1 on-premise) | **Not available**: no `REPORT` with selection screen, no dynpro, no ALV, no `WRITE` |

ABAP Cloud replacement: a Fiori elements list report on a RAP BO or a CDS view
(`domain/rap/DOMAIN.md`, `domain/fiori-sapui5/DOMAIN.md`) for interactive output, and an
application job (class implementing `IF_APJ_RT_RUN`, plus a job catalog entry and job template)
for mass processing. On S/4HANA, check whether a standard Fiori app or a CDS analytical query
already covers the report before you write a new one.

## 2. Report skeleton

Keep the report a thin shell. Put the logic in a local class (or a global class) so it can be
unit tested; the events only read the selection screen and delegate.

```abap
REPORT zr_flight_overview.

TABLES sscrfields.                       " only if you use function keys on the selection screen
DATA gv_carrid TYPE s_carr_id.

SELECTION-SCREEN BEGIN OF BLOCK b1 WITH FRAME TITLE TEXT-b01.
  SELECT-OPTIONS s_carrid FOR gv_carrid.
  PARAMETERS p_max TYPE i DEFAULT 500 OBLIGATORY.
SELECTION-SCREEN END OF BLOCK b1.

CLASS lcl_report DEFINITION FINAL.
  PUBLIC SECTION.
    TYPES tt_flights TYPE STANDARD TABLE OF sflight WITH EMPTY KEY.
    METHODS run.
  PRIVATE SECTION.
    DATA mt_flights TYPE tt_flights.
    METHODS select_data.
    METHODS display.
ENDCLASS.

CLASS lcl_report IMPLEMENTATION.
  METHOD run.
    select_data( ).
    display( ).
  ENDMETHOD.
  ...
ENDCLASS.

INITIALIZATION.
  " defaults that depend on the user or date

AT SELECTION-SCREEN.
  " input checks and AUTHORITY-CHECK; MESSAGE ... TYPE 'E' keeps the user on the screen

START-OF-SELECTION.
  NEW lcl_report( )->run( ).
```

Event order for an executable program:

| Event | Use |
|---|---|
| `LOAD-OF-PROGRAM` | One-time initialisation when the program is loaded |
| `INITIALIZATION` | Default values for parameters before the selection screen is shown |
| `AT SELECTION-SCREEN OUTPUT` | Change screen attributes (`LOOP AT SCREEN ... MODIFY SCREEN`) |
| `AT SELECTION-SCREEN ON VALUE-REQUEST FOR p` | Own F4 help for a field |
| `AT SELECTION-SCREEN` / `... ON p` / `... ON BLOCK b` | Validation; an error message re-displays the screen |
| `START-OF-SELECTION` | Main processing; delegate to the class |
| `END-OF-SELECTION` | Only for logical databases (obsolete); avoid in new code |
| `TOP-OF-PAGE`, `END-OF-PAGE` | Classic list output only (`WRITE`) |

## 3. Selection screen rules

- `PARAMETERS` for single values, `SELECT-OPTIONS ... FOR` for ranges; use the range table
  directly in `WHERE field IN @s_carrid`. An empty range selects everything, so cap the result
  (`UP TO @p_max ROWS`) or require a value for large tables.
- Group fields with `SELECTION-SCREEN BEGIN OF BLOCK ... WITH FRAME TITLE`. Texts come from text
  elements and selection texts (translate them; do not hard-code labels).
- Check authorization in `AT SELECTION-SCREEN` (or at the start of processing) with
  `AUTHORITY-CHECK OBJECT` on a suitable object and handle `sy-subrc <> 0`.
- Variants (`SE38` > Variants, or the save button on the selection screen) are the way to
  schedule a report in a background job (`SM36`) with fixed values.
- Since a selection screen is a dynpro, the dynpro rules apply: see `references/dynpro-dialog.md`.

## 4. SALV: `CL_SALV_TABLE`

`CL_SALV_TABLE` is the default list for new classic reports. It is read-only (no cell editing).

```abap
METHOD display.
  TRY.
      cl_salv_table=>factory(
        IMPORTING r_salv_table = DATA(lo_alv)
        CHANGING  t_table      = mt_flights ).
    CATCH cx_salv_msg INTO DATA(lx_msg).
      MESSAGE lx_msg TYPE 'I' DISPLAY LIKE 'E'.
      RETURN.
  ENDTRY.

  lo_alv->get_functions( )->set_all( abap_true ).          " standard toolbar
  lo_alv->get_display_settings( )->set_striped_pattern( abap_true ).

  DATA(lo_columns) = lo_alv->get_columns( ).
  lo_columns->set_optimize( abap_true ).
  TRY.
      DATA(lo_col) = CAST cl_salv_column_table( lo_columns->get_column( 'PRICE' ) ).
      lo_col->set_long_text( 'Ticket price' ).
      lo_columns->get_column( 'MANDT' )->set_technical( abap_true ).
    CATCH cx_salv_not_found.
      " column name typo: fail visibly in development
  ENDTRY.

  " user layouts
  DATA(lo_layout) = lo_alv->get_layout( ).
  lo_layout->set_key( VALUE salv_s_layout_key( report = sy-repid ) ).
  lo_layout->set_save_restriction( if_salv_c_layout=>restrict_none ).

  lo_alv->display( ).
ENDMETHOD.
```

Useful parts of the API:

| Need | Call |
|---|---|
| Sort / subtotal | `get_sorts( )->add_sort( columnname = 'CARRID' subtotal = abap_true )` |
| Total | `get_aggregations( )->add_aggregation( columnname = 'PRICE' )` |
| Hotspot column | `CAST cl_salv_column_table( ... )->set_cell_type( if_salv_c_cell_type=>hotspot )` |
| Row selection | `get_selections( )->set_selection_mode( if_salv_c_selection_mode=>multiple )`, then `get_selected_rows( )` |
| Events | `SET HANDLER on_double_click FOR lo_alv->get_event( )` with `FOR EVENT double_click OF cl_salv_events_table IMPORTING row column`; also `link_click` and `added_function` |
| Popup display | `lo_alv->set_screen_popup( start_column = 5 end_column = 120 start_line = 2 end_line = 20 )` before `display( )` |
| Own GUI status buttons | Full-screen: `set_screen_status( pfstatus = ... report = ... )` with a copied status (verify the status template your release ships) |

Pass the internal table by reference (`CHANGING t_table`) and keep it alive as long as the ALV
lives: an attribute of the class, not a local variable of a method that returns before the user
leaves the list (for full-screen display, `display( )` blocks until the user leaves, so a local
variable works there but not in containers).

Do not create new code with `REUSE_ALV_GRID_DISPLAY` / `REUSE_ALV_LIST_DISPLAY`; maintain it
only. The ABAP cheat sheets also recommend not calling `CL_GUI_ALV_GRID` directly for new
developments; it stays the tool for editable grids (section 5).

## 5. Editable grid: `CL_GUI_ALV_GRID`

SALV cannot edit cells. When the user must change data in a grid, use `CL_GUI_ALV_GRID` in a
container on your own dynpro (or `cl_gui_container=>default_screen`):

```abap
DATA(lo_grid) = NEW cl_gui_alv_grid( i_parent = cl_gui_container=>default_screen ).

DATA(lt_fcat) = VALUE lvc_t_fcat(
  ( fieldname = 'CARRID' ref_table = 'SFLIGHT' )
  ( fieldname = 'SEATSMAX' ref_table = 'SFLIGHT' edit = abap_true ) ).

lo_grid->set_table_for_first_display(
  EXPORTING is_layout       = VALUE lvc_s_layo( zebra = abap_true cwidth_opt = abap_true )
  CHANGING  it_outtab       = mt_flights
            it_fieldcatalog = lt_fcat ).

lo_grid->register_edit_event( i_event_id = cl_gui_alv_grid=>mc_evt_modified ).
SET HANDLER lo_handler->on_data_changed FOR lo_grid.   " event DATA_CHANGED
```

Rules:

- Before saving, call `lo_grid->check_changed_data( )` so the last typed cell reaches the
  internal table.
- Validate in the `data_changed` handler with the `er_data_changed` protocol object
  (`add_protocol_entry`), not by rereading the screen.
- Save with a lock (`ENQUEUE_*`) taken before the user edits, and one `COMMIT WORK` at the end
  of the save (Rule R3); see `references/dynpro-dialog.md`.
- Build the field catalog from the DDIC (`ref_table` / `ref_field` or `LVC_FIELDCATALOG_MERGE`)
  so texts, F4 and conversion exits come from the dictionary.

## 6. SALV with IDA (`CL_SALV_GUI_TABLE_IDA`)

SALV IDA (integrated data access) lets the database do paging, sorting, filtering and
aggregation, so the application server never holds the full result. Use it on HANA when the
result can be very large; SAP Help states that the benefit appears with large volumes (it names
more than 100,000 rows), and for small tables plain SALV is fine.

```abap
cl_salv_gui_table_ida=>create( iv_table_name = 'SFLIGHT' )->fullscreen( )->display( ).
```

- `create( )` returns `IF_SALV_GUI_TABLE_IDA`; it works on a DDIC table or view. For CDS views
  there is `create_for_cds_view( iv_cds_view_name = ... )` (verify the method name and parameter
  in your release).
- Restrict the data with the selection-screen ranges on the IDA object (select options /
  condition factory) instead of selecting into an internal table first (for example
  `set_select_options`).
- Demo program: `SALV_IDA_DISPLAY_DATA_SIMPLE` (and other `SALV_IDA_*` demos in the system).
- IDA is read-only. It also runs on non-HANA databases, but then the data is loaded to the ABAP
  server and paging and services run there, so check `CL_SALV_GUI_TABLE_IDA=>db_capabilities` and
  cap the rows with `set_maximum_number_of_rows`.

## 7. Background execution

- A report scheduled in `SM36` (or with `SUBMIT ... VIA JOB`) has no frontend: no
  `GUI_UPLOAD`/`GUI_DOWNLOAD`, no popups, no `cl_gui_*` controls. Check `sy-batch` and branch.
- `CL_SALV_TABLE` in the background writes the list to the spool, which is the usual way to
  produce a job result list.
- Controls (`CL_GUI_ALV_GRID`, IDA full screen) need a SAP GUI session; in a job, output via SALV
  or write a file with `OPEN DATASET` (`references/data-load-batch.md`).
- Long-running reports: use package-wise processing (`SELECT ... PACKAGE SIZE` or keyset
  paging), and parallel processing only with resource checks (`references/data-load-batch.md`).

## 8. Common mistakes

| Mistake | Fix |
|---|---|
| Logic in `START-OF-SELECTION`, hundreds of lines | Local class with `run( )`, testable methods |
| `SELECT *` into the ALV table with no limit | Select only the needed columns; `UP TO n ROWS` or IDA |
| Column texts typed in code | DDIC data elements, text symbols, translated |
| `get_column( )` without `CATCH cx_salv_not_found` | Wrap in `TRY`, or rely on DDIC names |
| SALV chosen for an editable list | `CL_GUI_ALV_GRID` with field catalog `edit` |
| `CL_GUI_ALV_GRID` used in a job | SALV to spool, or a file |
| ALV report written for S/4HANA Cloud Public Edition | Not possible: Fiori elements on RAP/CDS, application job |

## Sources

| Topic | URL |
|---|---|
| Selection screens and classic lists (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/20_Selection_Screens_Lists.md |
| Dynpro (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/18_Dynpro.md |
| ABAP for Cloud Development restrictions (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/19_ABAP_for_Cloud_Development.md |
| Released ABAP classes, application jobs (ABAP cheat sheet) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/22_Released_ABAP_Classes.md |
| ALV with Integrated Data Access (SAP Help, NW 7.4) | https://help.sap.com/doc/saphelp_nw74/7.4.16/en-us/ef/eb734c8e6f41939c39fa15ce51eb4e/content.htm |
