# Dynpro Dialog Programming, Locking and SAP LUW

> **Scope & ABAP Cloud availability.** Module pools, screens (dynpros), GUI status, table controls and
> the `ENQUEUE_*`/`DEQUEUE_*` pattern with `COMMIT WORK` exist only in ECC and S/4HANA on-premise /
> private cloud. They are NOT available in ABAP Cloud (S/4HANA Cloud Public Edition, BTP ABAP
> environment). Cloud alternative: a RAP business object with Fiori elements UI; locking is declared in
> the behavior definition (`lock master`) and the save sequence replaces `COMMIT WORK`
> (see `domain/rap/DOMAIN.md`). Modern language features: `domain/abap-core/DOMAIN.md`.

## 1. Module pool anatomy

A module pool is a program of type `M` (executable only through a transaction code, `SE93`). Screens are
created in Screen Painter (`SE51`), GUI statuses and titles in Menu Painter (`SE41`).

```abap
PROGRAM zdemo_order_dialog.            " type M

INCLUDE zdemo_order_dialog_top.        " global data, class definitions
INCLUDE zdemo_order_dialog_o01.        " PBO modules
INCLUDE zdemo_order_dialog_i01.        " PAI modules
INCLUDE zdemo_order_dialog_f01.        " helper forms (prefer classes)
```

Keep modules thin and delegate to a class (testable, see `domain/abap-core/DOMAIN.md`):

```abap
CLASS lcl_controller DEFINITION FINAL.
  PUBLIC SECTION.
    CLASS-METHODS:
      pbo_0100,
      pai_0100 IMPORTING iv_ucomm TYPE sy-ucomm.
ENDCLASS.

" PBO include
MODULE status_0100 OUTPUT.
  SET PF-STATUS 'MAIN'.
  SET TITLEBAR 'T100' WITH sy-uname.
  lcl_controller=>pbo_0100( ).
ENDMODULE.

" PAI include
MODULE user_command_0100 INPUT.
  DATA(gv_ok_code) = ok_code.          " screen field OK_CODE declared in the dynpro element list
  CLEAR ok_code.
  lcl_controller=>pai_0100( gv_ok_code ).
ENDMODULE.

MODULE exit_command INPUT.             " flow logic: MODULE exit_command AT EXIT-COMMAND
  LEAVE PROGRAM.
ENDMODULE.
```

## 2. Screen flow logic

```
PROCESS BEFORE OUTPUT.
  MODULE status_0100.
  LOOP AT gt_items INTO gs_item WITH CONTROL tc_items CURSOR tc_items-current_line.
    MODULE tc_items_move_to_screen.
  ENDLOOP.

PROCESS AFTER INPUT.
  MODULE exit_command AT EXIT-COMMAND.
  CHAIN.
    FIELD: gs_header-customer, gs_header-order_date.
    MODULE check_header ON CHAIN-REQUEST.   " both fields stay input-ready on error
  ENDCHAIN.
  FIELD gs_header-currency MODULE check_currency ON INPUT.
  LOOP AT gt_items.
    MODULE tc_items_modify_from_screen.
  ENDLOOP.
  MODULE user_command_0100.
```

| Statement | Effect |
|---|---|
| `FIELD f MODULE m` | Runs `m` after the field was transported; an `E` message re-opens only `f` |
| `CHAIN ... ENDCHAIN` | Groups fields so a message re-opens all of them |
| `MODULE ... AT EXIT-COMMAND` | Runs for function type `E` (Cancel/Exit) before any input check |
| `CALL SCREEN 200 [STARTING AT x y]` | Nested screen sequence, returns on `LEAVE SCREEN` / `SET SCREEN 0` |
| `LEAVE TO SCREEN n` | Replaces the current sequence |

Use `MESSAGE ... TYPE 'S' DISPLAY LIKE 'E'` plus `LEAVE SCREEN` carefully: dialog messages with
type `I`/`W`/`E` trigger a screen send and can cause an implicit database commit in the PAI.

## 3. Table control vs ALV

| | Table control (`TABLEVIEW`) | `CL_GUI_ALV_GRID` in a container |
|---|---|---|
| Declaration | `CONTROLS tc_items TYPE TABLEVIEW USING SCREEN 0100.` | custom container on the screen |
| Editing | Native, per-column step loop, scroll bar managed by ABAP | Editable via field catalog, events |
| Sorting, filter, export | Hand coded | Built in |
| Recommendation | Existing code only; small fixed-layout input | New work (see `references/alv-reports.md`) |

Table control essentials: set `tc_items-lines` in PBO (`DESCRIBE TABLE gt_items LINES tc_items-lines`)
so the scroll range is correct, and in PAI copy the screen row back with
`MODIFY gt_items FROM gs_item INDEX tc_items-current_line`.

## 4. GUI status and title

`SET PF-STATUS 'MAIN' [EXCLUDING gt_excluded_codes]` activates a status from `SE41` (menu bar, toolbar,
function keys). `SET TITLEBAR 'T100' WITH ...` sets the title. Function codes reach PAI in `OK_CODE`.
Hide functions dynamically with the `EXCLUDING` table instead of creating many statuses:

```abap
DATA(lt_excl) = VALUE ui_functions( ( 'SAVE' ) ).
SET PF-STATUS 'MAIN' EXCLUDING lt_excl.
```

## 5. F4 input help

| Mechanism | Use |
|---|---|
| DDIC search help (`SE11`), attached to a data element or to the screen field | Preferred, reusable, no ABAP |
| `PROCESS ON VALUE-REQUEST. FIELD f MODULE f4_f.` (dynpro) | Dynamic values for one screen field |
| `AT SELECTION-SCREEN ON VALUE-REQUEST FOR p_f` (report) | Same for a selection screen |
| `F4IF_INT_TABLE_VALUE_REQUEST` | Function module that shows an internal table as an F4 list |

```abap
MODULE f4_customer INPUT.
  SELECT kunnr, name1 FROM kna1 INTO TABLE @DATA(lt_help) UP TO 500 ROWS.
  CALL FUNCTION 'F4IF_INT_TABLE_VALUE_REQUEST'
    EXPORTING
      retfield    = 'KUNNR'
      dynpprog    = sy-repid
      dynpnr      = sy-dynnr
      dynprofield = 'GS_HEADER-CUSTOMER'
      value_org   = 'S'
    TABLES
      value_tab   = lt_help
    EXCEPTIONS
      OTHERS      = 1.
  IF sy-subrc <> 0.
    MESSAGE 'No input help available' TYPE 'S' DISPLAY LIKE 'W'.
  ENDIF.
ENDMODULE.
```

## 6. Lock objects (ENQUEUE / DEQUEUE)

A lock object is created in `SE11` (name starts with `E`, e.g. `EZORDER`), listing the table, lock
arguments (key fields) and the lock mode. Activation generates the function modules
`ENQUEUE_EZORDER` and `DEQUEUE_EZORDER`; lock entries are visible in `SM12`.

| Lock mode | Meaning |
|---|---|
| `E` | Write lock, exclusive for other users, same user may re-lock in same program |
| `S` | Shared read lock, blocks write locks |
| `X` | Exclusive, also blocks a second lock request by the same transaction |
| `O` | Optimistic, convertible to exclusive before the update |

Generated parameters include `mode_<table>`, the key arguments, `_scope`, `_wait`, `_collect`; the
exception `foreign_lock` signals a conflict, `system_failure` a missing enqueue server.

```abap
CALL FUNCTION 'ENQUEUE_EZORDER'
  EXPORTING
    mode_zorder    = 'E'
    vbeln          = iv_order
    _scope         = '2'       " 2 = lock survives until the update task finishes
    _wait          = abap_true
  EXCEPTIONS
    foreign_lock   = 1
    system_failure = 2
    OTHERS         = 3.
CASE sy-subrc.
  WHEN 0.
  WHEN 1.
    MESSAGE |Order { iv_order } is locked by { sy-msgv1 }| TYPE 'E'.
  WHEN OTHERS.
    MESSAGE 'Lock service failed' TYPE 'E'.
ENDCASE.
```

`_scope` values: `1` = released at the end of the program (dialog), `2` = (default) passed to the update
task and released when it ends, `3` = both. Release explicitly with `DEQUEUE_EZORDER` on cancel paths;
dialog locks also end with the logon session. Always lock before reading data you will change, and
check authorization before locking.

## 7. SAP LUW, update task and COMMIT WORK

A dialog transaction spans many database LUWs (each screen change can end one) but business changes
must be atomic. The SAP LUW bundles changes by *registering* them and executing them together at
`COMMIT WORK`.

```abap
" In the dialog (PAI) - only register, do not write yet
CALL FUNCTION 'Z_ORDER_UPDATE' IN UPDATE TASK
  EXPORTING is_header = gs_header
            it_items  = gt_items.        " pass values; no reference variables

PERFORM post_audit ON COMMIT.            " runs in the dialog process after commit
PERFORM undo_buffer ON ROLLBACK.

COMMIT WORK.                             " or COMMIT WORK AND WAIT to wait for the update
```

Rules (verified against the keyword documentation, see Sources):
- `CALL FUNCTION ... IN UPDATE TASK` is stored and executed only by `COMMIT WORK`. `ROLLBACK WORK`
  discards the registered calls.
- Only `EXPORTING`/`TABLES` values are saved; `IMPORTING`, `CHANGING` and `EXCEPTIONS` are ignored,
  and `EXPORTING` must not contain reference variables.
- The function module must be flagged *Update Module* in `SE37` (start timing *Immediate Start, no
  restart* = V1 critical; *Delayed start* = V2 non-critical, runs after V1 succeeds). Never call
  `COMMIT WORK` or `ROLLBACK WORK` inside an update function module.
- `COMMIT WORK AND WAIT` returns after the update finished and sets `sy-subrc` (0 success, else the
  update failed). Use it when the next step reads the result.
- `SET UPDATE TASK LOCAL` runs the update in the same work process (debugging, background steps).
- Update task failures show in `SM13`.

Implicit database commits that split the SAP LUW (avoid between register and `COMMIT WORK`): screen
change with `CALL SCREEN`/`LEAVE TO SCREEN` to a new dialog step, dialog messages of type `I`/`W`/`E`
(they send a screen), synchronous RFC (`CALL FUNCTION ... DESTINATION`), `WAIT UP TO`,
`CALL FUNCTION ... STARTING NEW TASK`. Locks with scope 2 survive these; registered update calls
registered before an implicit commit may be lost or executed separately, so register late and commit
once (Rule R3 in `domain/classic-abap/DOMAIN.md`).

## 8. Checklist

- [ ] Modules delegate to a class; no `SELECT` in PBO loops
- [ ] Authority check, then `ENQUEUE`, then read, change, register update, `COMMIT WORK`, `DEQUEUE`
- [ ] Every exit path (Back, Cancel, error) releases locks
- [ ] `foreign_lock` handled with the lock owner's name from `sy-msgv1`
- [ ] No `COMMIT WORK` in reusable methods, BAdIs or update modules

## Sources

- https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapcall_function_update.htm
