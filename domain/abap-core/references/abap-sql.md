# ABAP Core — ABAP SQL (Open SQL)

> **Read this file when:** the user asks about the SELECT statement, FOR ALL ENTRIES, JOIN, CTE (WITH...AS),
> UNION, GROUP BY, HAVING, UP TO n ROWS OFFSET (pagination), SQL expressions (CASE/COALESCE/CAST),
> database cursor, buffering, AMDP, the N+1 query problem, DB access performance,
> or any question about reading/writing data from the database in ABAP.

> **Version notes:**
> - **ABAP 7.40+**: `@host_variable`, `INTO @DATA(...)`, inline declarations in SELECT
> - **ABAP 7.50+**: `UNION`, `UNION ALL`, `UNION DISTINCT`, host expressions `@( expr )`, `FROM ... FIELDS ...` syntax
> - **ABAP 7.51+**: CTE (`WITH +name AS (...)`), cross join, `OFFSET` in SELECT (window expressions `OVER`: 7.54+)
> - **ABAP 7.53+**: Renamed "Open SQL" → "ABAP SQL" officially
> - **ABAP Cloud**: `@` escape mandatory, `SELECT *` → ATC warning, direct DB write outside RAP = forbidden

---

## Table of Contents

1. [SELECT Basics — Right and Wrong](#1-select-basics--right-and-wrong)
2. [JOIN Patterns](#2-join-patterns)
3. [FOR ALL ENTRIES (FAE)](#3-for-all-entries-fae)
4. [Common Table Expressions — WITH...AS](#4-common-table-expressions--withas)
5. [UNION and UNION ALL](#5-union-and-union-all)
6. [GROUP BY, HAVING, Aggregate Functions](#6-group-by-having-aggregate-functions)
7. [SQL Expressions — CASE, COALESCE, CAST](#7-sql-expressions--case-coalesce-cast)
8. [Pagination — UP TO / OFFSET](#8-pagination--up-to--offset)
9. [Database Cursor — OPEN CURSOR / FETCH](#9-database-cursor--open-cursor--fetch)
10. [Subqueries](#10-subqueries)
11. [Table Buffering](#11-table-buffering)
12. [AMDP — When to Use](#12-amdp--when-to-use)
13. [Performance Decision Tree](#13-performance-decision-tree)
14. [Anti-Patterns](#14-anti-patterns)
15. [Sources](#15-sources)

---

## 1. SELECT Basics — Right and Wrong

### Select only the fields you need — never `SELECT *`

```abap
" ✅ SELECT specific fields
SELECT travel_id,
       agency_id,
       begin_date,
       end_date,
       status,
       total_price
  FROM ztravel
  WHERE status = @lv_status
    AND begin_date >= @lv_date_from
  ORDER BY begin_date
  INTO TABLE @DATA(lt_travels).

" ✅ SELECT SINGLE — read 1 row by full key
SELECT SINGLE travel_id, agency_id, status
  FROM ztravel
  WHERE travel_id = @lv_travel_id
  INTO @DATA(ls_travel).
IF sy-subrc <> 0.
  RAISE EXCEPTION TYPE zcx_not_found.
ENDIF.

" ❌ SELECT * — loads all fields even if unused
SELECT * FROM ztravel
  WHERE status = @lv_status
  INTO TABLE @DATA(lt_travels).
" → wastes network bandwidth, memory, HANA processing

" ❌ Classic syntax without @ escape (ECC legacy, but triggers an ATC warning in Cloud)
SELECT travel_id agency_id
  FROM ztravel
  WHERE status = lv_status     " ← missing @ prefix
  INTO TABLE lt_travels.
```

### INTO TABLE vs APPENDING TABLE

```abap
" ✅ INTO TABLE — resets the target table before filling it (most common)
SELECT travel_id, status
  FROM ztravel
  WHERE agency_id = @lv_agency
  INTO TABLE @DATA(lt_travels).

" ✅ APPENDING TABLE — keeps existing data, appends more (use in LOOP with pagination)
DATA lt_all_travels TYPE TABLE OF zs_travel.
DATA(lv_offset) = 0.
DO.
  SELECT travel_id, status
    FROM ztravel
    ORDER BY travel_id
    APPENDING TABLE @lt_all_travels
    UP TO 1000 ROWS
    OFFSET @lv_offset.   " ← APPENDING, not INTO
  IF sy-subrc <> 0 OR lines( lt_all_travels ) = 0. EXIT. ENDIF.
  lv_offset += 1000.
ENDDO.

" ✅ INTO CORRESPONDING FIELDS OF TABLE — when SELECT field names ≠ structure field names
SELECT travel_id AS id, agency_id AS agency
  FROM ztravel
  INTO CORRESPONDING FIELDS OF TABLE lt_mapped.
```

### Host variables and expressions

```abap
" ✅ Host variable — @variable
DATA lv_status TYPE /dmo/overall_status VALUE 'O'.
SELECT travel_id FROM ztravel WHERE status = @lv_status INTO TABLE @DATA(lt).

" ✅ Host expression — @( expr ) (from 7.50+)
SELECT travel_id FROM ztravel
  WHERE begin_date >= @( sy-datum - 30 )    " 30 days ago
  INTO TABLE @DATA(lt).

" ✅ Inline host table (join with an internal table — FDA feature, HANA only)
" Not for production ABAP Cloud because it depends on the HANA FDA setting
" Use FOR ALL ENTRIES instead (see section 3)
```

---

## 2. JOIN Patterns

JOIN is processed entirely on the database → fewest roundtrips → **preferred when possible**.

```abap
" ✅ INNER JOIN — only rows that match in both tables
SELECT t~travel_id,
       t~agency_id,
       t~begin_date,
       t~total_price,
       a~agency_name,
       a~country_code
  FROM ztravel AS t
  INNER JOIN zagency AS a ON a~agency_id = t~agency_id
  WHERE t~status = @lv_status
    AND t~begin_date >= @lv_date_from
  ORDER BY t~begin_date
  INTO TABLE @DATA(lt_result).

" ✅ LEFT OUTER JOIN — keeps all left rows even without a match
SELECT t~travel_id,
       t~status,
       b~booking_id,          " NULL if there is no booking
       b~flight_date
  FROM ztravel AS t
  LEFT OUTER JOIN zbooking AS b ON  b~travel_id = t~travel_id
                                AND b~status <> 'X'
  WHERE t~agency_id = @lv_agency
  INTO TABLE @DATA(lt_with_bookings).

" ✅ JOIN across multiple tables
SELECT t~travel_id,
       t~begin_date,
       c~customer_name,
       a~agency_name,
       COUNT( b~booking_id ) AS booking_count
  FROM ztravel AS t
  INNER JOIN zcustomer AS c ON c~customer_id = t~customer_id
  INNER JOIN zagency   AS a ON a~agency_id   = t~agency_id
  LEFT OUTER JOIN zbooking AS b ON b~travel_id = t~travel_id
  WHERE t~status = 'O'
  GROUP BY t~travel_id, t~begin_date, c~customer_name, a~agency_name
  INTO TABLE @DATA(lt_summary).
```

### JOIN vs FOR ALL ENTRIES — when to use which?

```
JOIN:
  ✅ When both tables are DB tables/CDS views
  ✅ When you need aggregates (COUNT, SUM) across several tables
  ✅ When the result set is small to medium
  ✅ ABAP Cloud preferred (1 roundtrip, HANA optimized)
  ⚠️ Not usable when the "driving table" is an internal table from ABAP logic

FOR ALL ENTRIES:
  ✅ When the driving data is already in an internal table (from ABAP logic)
  ✅ When you need to mix ABAP-computed keys with a DB lookup
  ⚠️ The IS NOT INITIAL check is mandatory
  ⚠️ FAE deduplicates the driving table keys automatically → careful with duplicates
  ❌ On HANA with FDA disabled → falls back to multiple IN queries → slow
```

---

## 3. FOR ALL ENTRIES (FAE)

### Standard pattern — IS NOT INITIAL is mandatory

```abap
" ✅ Standard — check IS NOT INITIAL before FAE
" Step 1: Get driving keys from ABAP logic / EML / FM result
DATA(lt_travel_keys) = get_relevant_travel_ids( ).  " returns SORTED TABLE

" Step 2: Guard — IS NOT INITIAL is mandatory!
IF lt_travel_keys IS NOT INITIAL.
  SELECT travel_id, agency_id, status, total_price
    FROM ztravel
    FOR ALL ENTRIES IN @lt_travel_keys
    WHERE travel_id = @lt_travel_keys-travel_id
    INTO TABLE @DATA(lt_travels).
ENDIF.

" ❌ FAE without an IS NOT INITIAL check → FULL TABLE SCAN!
" If lt_travel_keys is INITIAL (empty) → the WHERE clause is ignored entirely
" → SELECTs ALL rows in the table → may cause timeout or memory overflow
SELECT travel_id, status FROM ztravel
  FOR ALL ENTRIES IN @lt_travel_keys        " ← DANGEROUS if lt_travel_keys is empty
  WHERE travel_id = @lt_travel_keys-travel_id
  INTO TABLE @DATA(lt_travels).
```

### FAE and duplicate handling

```abap
" ⚠️ FAE deduplicates keys in the driving table automatically
" If lt_keys has duplicate travel_id → FAE queries only once
" But the result table has only 1 row per travel_id (not multiplied by duplicates)

DATA lt_keys TYPE TABLE OF zs_travel_key.
APPEND VALUE #( travel_id = '000001' ) TO lt_keys.
APPEND VALUE #( travel_id = '000001' ) TO lt_keys.  " duplicate
APPEND VALUE #( travel_id = '000002' ) TO lt_keys.

" FAE will query with effective keys: '000001', '000002' (automatic dedup)
IF lt_keys IS NOT INITIAL.
  SELECT travel_id, status FROM ztravel
    FOR ALL ENTRIES IN @lt_keys
    WHERE travel_id = @lt_keys-travel_id
    INTO TABLE @DATA(lt_result).
ENDIF.
" lt_result: 2 rows (travel_id 000001 and 000002), not 3

" ✅ If you need to deduplicate the driving table first (to match counts):
SORT lt_keys BY travel_id.
DELETE ADJACENT DUPLICATES FROM lt_keys COMPARING travel_id.
```

### FAE with multiple key fields

```abap
" ✅ FAE with composite key — all key fields must be mapped
TYPES: BEGIN OF ty_booking_key,
         travel_id  TYPE /dmo/travel_id,
         booking_id TYPE /dmo/booking_id,
       END OF ty_booking_key.
DATA lt_booking_keys TYPE TABLE OF ty_booking_key.

IF lt_booking_keys IS NOT INITIAL.
  SELECT travel_id, booking_id, flight_date, seat_class
    FROM zbooking
    FOR ALL ENTRIES IN @lt_booking_keys
    WHERE travel_id  = @lt_booking_keys-travel_id
      AND booking_id = @lt_booking_keys-booking_id  " both key fields
    INTO TABLE @DATA(lt_bookings).
ENDIF.
```

---

## 4. Common Table Expressions — WITH...AS

**Available from: ABAP 7.51**

CTE lets you define temporary "virtual tables" inside a query → avoids complex nested subqueries.

```abap
" ✅ Basic CTE — CTE names must start with +
WITH
  +open_travels AS (
    SELECT travel_id,
           agency_id,
           begin_date,
           total_price
      FROM ztravel
     WHERE status = 'O'
  ),
  +booking_counts AS (
    SELECT travel_id,
           COUNT( * )       AS booking_cnt,
           SUM( seat_price ) AS booking_total
      FROM zbooking
     WHERE status <> 'X'
     GROUP BY travel_id
  )
SELECT ot~travel_id,
       ot~agency_id,
       ot~begin_date,
       ot~total_price,
       bc~booking_cnt,
       bc~booking_total
  FROM +open_travels AS ot
  LEFT OUTER JOIN +booking_counts AS bc
    ON bc~travel_id = ot~travel_id
  ORDER BY ot~begin_date
  INTO TABLE @DATA(lt_result).

" ✅ CTE with UNION inside
WITH
  +all_locations AS (
    SELECT city_from AS city, country_from AS country FROM zflight
    UNION DISTINCT
    SELECT city_to   AS city, country_to   AS country FROM zflight
  )
SELECT city, country
  FROM +all_locations
  ORDER BY country, city
  INTO TABLE @DATA(lt_cities).

" ✅ CTE with column renaming — ( name1, name2, ... )
WITH
  +travel_summary( tid, cnt, total ) AS (
    SELECT travel_id,
           COUNT( * ),
           SUM( seat_price )
      FROM zbooking
     GROUP BY travel_id
  )
SELECT tid, cnt, total
  FROM +travel_summary
  WHERE cnt > 1
  INTO TABLE @DATA(lt_multi).

" ✅ CTE with loop (SELECT loop → use ENDWITH)
WITH
  +open_travels AS (
    SELECT travel_id, agency_id FROM ztravel WHERE status = 'O'
  )
SELECT travel_id, agency_id
  FROM +open_travels
  INTO @DATA(ls_travel).
  " ... process each row
ENDWITH.
```

> **When to use a CTE instead of a JOIN?**
> - Complex queries that reference the same subquery several times → a CTE avoids duplication
> - Multi-stage data analysis (aggregation → filter → join) → a CTE is clearer than nested queries
> - UNION inside a subquery → a CTE is the cleanest way in ABAP SQL

---

## 5. UNION and UNION ALL

**Available from: ABAP 7.50**

```abap
" ✅ UNION DISTINCT — removes duplicate rows (default when UNION is used without a keyword)
SELECT travel_id, agency_id, 'TRAVEL'  AS record_type FROM ztravel  WHERE status = 'O'
UNION DISTINCT
SELECT travel_id, agency_id, 'ARCHIVE' AS record_type FROM ztravel_archive WHERE year = '2024'
ORDER BY travel_id
INTO TABLE @DATA(lt_combined).

" ✅ UNION ALL — keeps all rows including duplicates (faster than DISTINCT because no sort/dedup)
SELECT travel_id FROM ztravel   WHERE status = 'O'
UNION ALL
SELECT travel_id FROM ztravel_2 WHERE status = 'O'
INTO TABLE @DATA(lt_all).

" ✅ UNION in a CTE (see Section 4)

" ⚠️ Important constraints:
" - The number of columns and data types must match across SELECTs
" - Column names come from the first (left) SELECT
" - Use CAST to unify types when needed
" - OFFSET/UP TO cannot be used directly with UNION → wrap in a CTE

" ✅ UNION + ORDER BY
SELECT carrid, connid, cityfrom, cityto FROM spfli WHERE carrid = 'LH'
UNION ALL
SELECT carrid, connid, cityfrom, cityto FROM spfli WHERE carrid = 'AA'
ORDER BY carrid, connid   " ORDER BY only on the last SELECT
INTO TABLE @DATA(lt_flights).

" ✅ CAST to sync types when needed
SELECT FROM scarr
  FIELDS carrname,
         CAST( '-' AS CHAR( 4 ) ) AS connid   " scarr has no connid → fake column
WHERE carrid = 'LH'
UNION ALL
SELECT FROM spfli
  FIELDS '-' AS carrname,
         CAST( connid AS CHAR( 4 ) ) AS connid
WHERE carrid = 'LH'
INTO TABLE @DATA(lt_union_result).
```

---

## 6. GROUP BY, HAVING, Aggregate Functions

```abap
" ✅ GROUP BY with aggregate functions
SELECT agency_id,
       COUNT( * )            AS travel_count,
       SUM( total_price )    AS revenue,
       AVG( total_price )    AS avg_price,
       MAX( begin_date )     AS latest_travel,
       MIN( total_price )    AS min_price
  FROM ztravel
  WHERE status = 'O'
  GROUP BY agency_id
  ORDER BY revenue DESCENDING
  INTO TABLE @DATA(lt_by_agency).

" ✅ HAVING — filter on aggregate result (WHERE cannot be used for aggregates)
SELECT agency_id,
       COUNT( * )         AS travel_count,
       SUM( total_price ) AS revenue
  FROM ztravel
  GROUP BY agency_id
  HAVING COUNT( * ) > 5             " only agencies with > 5 travels
     AND SUM( total_price ) > 10000 " VÀ revenue > 10000
  INTO TABLE @DATA(lt_active_agencies).

" ✅ GROUP BY + JOIN
SELECT t~agency_id,
       a~agency_name,
       COUNT( t~travel_id ) AS travel_count
  FROM ztravel AS t
  INNER JOIN zagency AS a ON a~agency_id = t~agency_id
  WHERE t~begin_date BETWEEN @lv_from AND @lv_to
  GROUP BY t~agency_id, a~agency_name
  HAVING COUNT( t~travel_id ) >= @lv_min_count
  ORDER BY travel_count DESCENDING
  INTO TABLE @DATA(lt_agency_stats).

" ⚠️ Available aggregate functions:
"   COUNT( * ), COUNT( DISTINCT field )
"   SUM( field ), AVG( field ), MAX( field ), MIN( field )
"   STRING_AGG ( field, separator ) — HANA specific, 7.54+
```

---

## 7. SQL Expressions — CASE, COALESCE, CAST

Push logic down to the HANA layer — avoids post-processing in ABAP.

```abap
" ✅ CASE WHEN — conditional in SELECT
SELECT travel_id,
       total_price,
       CASE status
         WHEN 'O' THEN 'Open'
         WHEN 'A' THEN 'Accepted'
         WHEN 'X' THEN 'Cancelled'
         ELSE          'Unknown'
       END AS status_text,
       CASE
         WHEN total_price > 5000 THEN 'Premium'
         WHEN total_price > 1000 THEN 'Standard'
         ELSE                         'Budget'
       END AS price_tier
  FROM ztravel
  INTO TABLE @DATA(lt_enriched).

" ✅ COALESCE — first non-null value (null-safe)
SELECT travel_id,
       COALESCE( description, memo, 'No description' ) AS display_text,
       COALESCE( confirmed_price, estimated_price, 0 ) AS price
  FROM ztravel
  INTO TABLE @DATA(lt).

" ✅ CAST — explicit type conversion in SQL
SELECT travel_id,
       CAST( total_price AS CHAR( 15 ) )  AS price_text,
       CAST( begin_date  AS CHAR( 8 ) )   AS date_char,
       CAST( '2024'      AS NUMC( 4 ) )   AS year_num
  FROM ztravel
  INTO TABLE @DATA(lt_cast).

" ✅ Arithmetic expressions in SELECT
SELECT travel_id,
       base_price,
       surcharge_pct,
       base_price * ( 1 + surcharge_pct / 100 ) AS total_price,
       end_date - begin_date                     AS duration_days
  FROM ztravel
  INTO TABLE @DATA(lt_calculated).

" ✅ String functions (HANA-specific, available via ABAP SQL)
SELECT travel_id,
       UPPER( agency_name )                AS agency_upper,
       LOWER( description )                AS desc_lower,
       LENGTH( description )               AS desc_len,
       SUBSTRING( travel_id, 1, 3 )        AS id_prefix,
       CONCAT( agency_id, '-', travel_id ) AS combined_key
  FROM ztravel AS t
  INNER JOIN zagency AS a ON a~agency_id = t~agency_id
  INTO TABLE @DATA(lt_strings).
```

---

## 8. Pagination — UP TO / OFFSET

**Available from: ABAP 7.51** (OFFSET); `UP TO n ROWS` is older

```abap
" ✅ UP TO + OFFSET — proper pagination (from 7.51)
" ORDER BY is mandatory when using OFFSET
METHODS get_travels_page
  IMPORTING page_number   TYPE i
            page_size     TYPE i DEFAULT 50
  RETURNING VALUE(result) TYPE ztt_travel.

METHOD get_travels_page.
  DATA(lv_offset) = ( page_number - 1 ) * page_size.

  SELECT travel_id, agency_id, begin_date, total_price, status
    FROM ztravel
    WHERE status <> 'X'
    ORDER BY begin_date DESCENDING, travel_id
    INTO TABLE @result
    UP TO @page_size ROWS
    OFFSET @lv_offset.
ENDMETHOD.

" ✅ UP TO n ROWS — simpler, older (ORDER BY not needed in old versions)
SELECT travel_id, begin_date
  FROM ztravel
  WHERE status = 'O'
  ORDER BY begin_date
  UP TO 100 ROWS          " take at most the first 100 rows
  INTO TABLE @DATA(lt_top100).

" ⚠️ OFFSET constraints:
" - ORDER BY must come before OFFSET
" - Cannot be used directly with UNION
" - Cannot be used with FOR ALL ENTRIES
" - Cannot be used with SINGLE
```

---

## 9. Database Cursor — OPEN CURSOR / FETCH

Use when you need to process results **batch by batch** to avoid loading everything into memory.

```abap
" ✅ Database cursor pattern — process a large result set in packages
DATA: db_cursor TYPE cursor,
      lt_batch  TYPE TABLE OF zs_travel.

OPEN CURSOR @db_cursor FOR
  SELECT travel_id, agency_id, total_price
    FROM ztravel
    WHERE status = 'O'
    ORDER BY travel_id.

DO.
  FETCH NEXT CURSOR @db_cursor
    INTO TABLE @lt_batch
    PACKAGE SIZE 500.     " read 500 rows at a time

  IF sy-subrc <> 0.
    EXIT.   " no more data
  ENDIF.

  " Process batch
  process_travel_batch( lt_batch ).
  CLEAR lt_batch.
ENDDO.

CLOSE CURSOR @db_cursor.

" ⚠️ Notes:
" - Max 17 cursors open at the same time in one program
" - DB COMMIT or ROLLBACK closes the cursor automatically!
" - In ABAP Cloud (RAP): COMMIT ENTITIES instead of COMMIT WORK → cursor is closed
" - Use a cursor when: > 100.000 rows, or batch processing needs DB roundtrips to avoid memory pressure
```

---

## 10. Subqueries

```abap
" ✅ Subquery in WHERE — IN operator
SELECT travel_id, agency_id
  FROM ztravel
  WHERE agency_id IN (
    SELECT agency_id FROM zagency WHERE country_code = 'DE'
  )
  INTO TABLE @DATA(lt_german).

" ✅ Subquery EXISTS — check existence (does not fetch data)
SELECT travel_id, total_price
  FROM ztravel AS t
  WHERE EXISTS (
    SELECT * FROM zbooking AS b
    WHERE b~travel_id = t~travel_id
      AND b~status <> 'X'
  )
  INTO TABLE @DATA(lt_with_bookings).

" ✅ Subquery in HAVING
SELECT agency_id, COUNT( * ) AS cnt
  FROM ztravel
  GROUP BY agency_id
  HAVING COUNT( * ) > (
    SELECT AVG( cnt ) FROM (
      SELECT agency_id, COUNT( * ) AS cnt
        FROM ztravel GROUP BY agency_id
    )
  )
  INTO TABLE @DATA(lt_above_avg).

" ⚠️ Correlated subquery — executes once per outer row → can be slow
" Prefer JOIN or CTE over a correlated subquery when possible
SELECT travel_id,
       ( SELECT MAX( flight_date ) FROM zbooking b
         WHERE b~travel_id = t~travel_id ) AS latest_flight  " correlated — runs per row!
  FROM ztravel AS t
  INTO TABLE @DATA(lt_with_latest).
" → Better: LEFT JOIN with a subquery or CTE aggregation
```

---

## 11. Table Buffering

ABAP SQL can read from the **SAP buffer** (AS ABAP memory) instead of hitting the HANA DB. Important for the performance of customizing tables.

```abap
" Table buffering config in SE11 (ABAP Dictionary):
"   Buffering Type:
"     Not Buffered   → always read from DB (e.g. transactional tables: MARA, EKPO)
"     Full Buffering → the whole table is loaded into the buffer (e.g. T001 — company codes)
"     Generic Area   → buffer by key prefix (e.g. TSTC by PGMNA prefix)

" ✅ Reading from a buffered table — automatic (no special code needed)
" T005T (countries), T001 (company codes), NRIV (number ranges) → fully buffered
SELECT land1, landx FROM t005t WHERE spras = @sy_langu
  INTO TABLE @DATA(lt_countries).    " → read from buffer, no DB hit

" ✅ BYPASS BUFFER — force a direct DB read (skips the buffer)
" Use when you need real-time data, e.g. right after a direct UPDATE/INSERT
SELECT land1, landx FROM t005t
  BYPASS BUFFER
  WHERE spras = @sy_langu
  INTO TABLE @DATA(lt_fresh).

" ⚠️ What automatically BYPASSES the buffer:
"   - JOIN queries (JOIN bypasses the buffer for both tables)
"   - UNION queries
"   - ORDER BY on a non-key field
"   - GROUP BY
"   - SELECT *  (no, SELECT * still uses the buffer if available)
"   - Aggregate functions
" → For buffered config tables: SELECT SINGLE with full key → always uses the buffer
```

---

## 12. AMDP — When to Use

AMDP (ABAP Managed Database Procedures) = write SQLScript that runs directly on HANA.

```
Use AMDP only when:
  ✅ You need a HANA-specific function not available in ABAP SQL (fuzzy search, complex window functions)
  ✅ The logic processes very large data volumes — repeated ABAP↔DB data transfer is too expensive
  ✅ Complex statistical/ML operations on the DB layer

Do NOT use AMDP when:
  ❌ ABAP SQL (CTE, JOIN, CASE) can solve it → always prefer ABAP SQL
  ❌ Simple logic implemented with AMDP → over-engineering, harder to test
  ❌ You need portability (AMDP runs only on HANA)
  ❌ Public ABAP Cloud (restrictions apply — OPTIONS READ-ONLY mandatory, client-safe)
```

```abap
" ✅ AMDP class skeleton — HANA only
CLASS zcl_travel_analytics DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES if_amdp_marker_hana.   " ← mandatory marker interface

    CLASS-METHODS get_revenue_by_month
      IMPORTING iv_year      TYPE c
      EXPORTING et_result    TYPE ztt_revenue_by_month
      RAISING   cx_amdp_error.

ENDCLASS.

CLASS zcl_travel_analytics IMPLEMENTATION.

  METHOD get_revenue_by_month
    BY DATABASE PROCEDURE
    FOR HDB                           " HDB = SAP HANA Database
    LANGUAGE SQLSCRIPT
    OPTIONS READ-ONLY                 " ← mandatory in ABAP Cloud
    USING ztravel zbooking.           " ← declared DB objects

    et_result = SELECT
      MONTH( begin_date ) AS month_num,
      SUM( total_price )  AS revenue
    FROM ztravel
    WHERE YEAR( begin_date ) = :iv_year
      AND status = 'A'
    GROUP BY MONTH( begin_date )
    ORDER BY month_num;

  ENDMETHOD.

ENDCLASS.
" ⚠️ AMDP can only be edited in ADT (Eclipse) — SE24/SE80 cannot be used
```

---

## 13. Performance Decision Tree

```
Need to read data from the DB?
│
├─ Can it be expressed as 1 SQL statement (JOIN, CTE)?
│  → ✅ Use SELECT with JOIN / CTE (1 DB roundtrip, HANA optimized)
│
├─ Is the driving data already in an internal table (from ABAP logic)?
│  → ✅ Use FOR ALL ENTRIES (after the IS NOT INITIAL check)
│  → If HANA + FDA enabled: best option
│  → If you need to join on many fields: use JOIN with a CTE instead of FAE
│
├─ Need to process batch by batch (> 100k rows, processing needs roundtrips)?
│  → ✅ Use Database Cursor (OPEN CURSOR / FETCH PACKAGE SIZE n)
│
├─ Need complex analysis, multi-step logic?
│  → ✅ Use CTE (WITH +name AS (...))
│
├─ Need a HANA-specific function or ultra-large data processing?
│  → ✅ Use AMDP (last resort)
│
└─ ABSOLUTELY AVOID:
   ❌ SELECT inside LOOP (N+1 = many roundtrips)
   ❌ SELECT * (wastes bandwidth + memory)
   ❌ FAE without an IS NOT INITIAL check (full table scan!)
   ❌ ORDER BY a non-indexed field on a large table
```

---

## 14. Anti-Patterns

### SQL-AP-01 🔴 — SELECT inside LOOP (N+1 problem)

```abap
" ❌ WRONG — N+1 queries: 1 SELECT to fetch travels + N SELECTs, one per agency
SELECT travel_id, agency_id, total_price FROM ztravel
  WHERE status = 'O'
  INTO TABLE @DATA(lt_travels).

LOOP AT lt_travels INTO DATA(ls_travel).
  SELECT SINGLE agency_name, country_code   " ← N queries!
    FROM zagency
    WHERE agency_id = @ls_travel-agency_id
    INTO @DATA(ls_agency).
  " ...
ENDLOOP.

" ✅ CORRECT — a single JOIN in 1 SELECT
SELECT t~travel_id, t~total_price,
       a~agency_name, a~country_code
  FROM ztravel AS t
  INNER JOIN zagency AS a ON a~agency_id = t~agency_id
  WHERE t~status = 'O'
  INTO TABLE @DATA(lt_enriched).
```

---

### SQL-AP-02 🔴 — FOR ALL ENTRIES without IS NOT INITIAL

```abap
" ❌ WRONG — if lt_travel_keys is empty → FULL TABLE SCAN → timeout / dump
SELECT travel_id, total_price FROM ztravel
  FOR ALL ENTRIES IN @lt_travel_keys
  WHERE travel_id = @lt_travel_keys-travel_id
  INTO TABLE @DATA(lt).

" ✅ CORRECT
IF lt_travel_keys IS NOT INITIAL.
  SELECT travel_id, total_price FROM ztravel
    FOR ALL ENTRIES IN @lt_travel_keys
    WHERE travel_id = @lt_travel_keys-travel_id
    INTO TABLE @DATA(lt).
ENDIF.
```

---

### SQL-AP-03 🔴 — SELECT * on a large table

```abap
" ❌ WRONG — loads all 50+ fields although only 4 are needed
SELECT * FROM mara WHERE mtart = 'FERT' INTO TABLE @DATA(lt_mara).
" MARA has ~150 fields — wastes network, memory, HANA I/O

" ✅ CORRECT
SELECT matnr, mtart, meins, matkl
  FROM mara WHERE mtart = 'FERT'
  INTO TABLE @DATA(lt_mara).
```

---

### SQL-AP-04 🟠 — ORDER BY a non-indexed field on large data

```abap
" ❌ RISKY — ORDER BY description (not an index) on a large ZTRAVEL
SELECT travel_id, description FROM ztravel
  WHERE status = 'O'
  ORDER BY description      " ← full table sort, no index benefit
  INTO TABLE @DATA(lt).

" ✅ Option A: ORDER BY indexed field
SELECT travel_id, description FROM ztravel
  WHERE status = 'O'
  ORDER BY begin_date, travel_id   " ← primary key fields, indexed
  INTO TABLE @DATA(lt).

" ✅ Option B: Sort in ABAP after the SELECT (if the result set is small)
SELECT travel_id, description FROM ztravel
  WHERE status = 'O'
  INTO TABLE @DATA(lt).
SORT lt BY description.   " ← sort in ABAP, no DB cost
```

---

### SQL-AP-05 🟠 — Correlated subquery instead of JOIN/CTE

```abap
" ❌ SLOW — correlated subquery runs once per outer row
SELECT travel_id,
       ( SELECT agency_name FROM zagency WHERE agency_id = t~agency_id ) AS name
  FROM ztravel AS t
  WHERE status = 'O'
  INTO TABLE @DATA(lt).
" → N subquery executions for N travel rows

" ✅ CORRECT — JOIN once
SELECT t~travel_id, a~agency_name
  FROM ztravel AS t
  INNER JOIN zagency AS a ON a~agency_id = t~agency_id
  WHERE t~status = 'O'
  INTO TABLE @DATA(lt).
```

---

### SQL-AP-06 🟠 — Missing WHERE clause on a large table

```abap
" ❌ WRONG — SELECT without WHERE → full table scan
SELECT travel_id, status FROM ztravel
  INTO TABLE @DATA(lt_all).
" → may be millions of rows

" ✅ CORRECT — always have a WHERE, or use UP TO if you deliberately want everything
SELECT travel_id, status FROM ztravel
  WHERE mandt = @sy-mandt    " ← at least filter by client
    AND begin_date >= @lv_cutoff_date
  INTO TABLE @DATA(lt).

" Or pagination if you need all the data
SELECT travel_id, status FROM ztravel
  ORDER BY travel_id
  INTO TABLE @DATA(lt_page)
  UP TO 1000 ROWS
  OFFSET @lv_offset.
```

---

### SQL-AP-07 🟡 — Using LIKE instead of CONTAINS (fuzzy search)

```abap
" ⚠️ CAUTION — LIKE '%keyword%' → full scan, cannot use an index
SELECT travel_id, description FROM ztravel
  WHERE description LIKE '%Paris%'    " ← leading wildcard = no index
  INTO TABLE @DATA(lt).

" ✅ HANA Fuzzy Search — if you need full-text search (HANA only)
" Note: the syntax below is HANA native SQL, not standard ABAP SQL
" Use a CDS view with the @Search.searchable annotation instead in ABAP Cloud

" ✅ ABAP Cloud preferred: CDS Text Search with the @Search annotation
" or use ABAP SQL LIKE with a leading literal (an index can be used):
SELECT travel_id, description FROM ztravel
  WHERE description LIKE 'Paris%'    " ← leading literal → index can be used
  INTO TABLE @DATA(lt).
```

---

### SQL-AP-08 🟡 — MANDT field in WHERE (redundant in modern ABAP)

```abap
" ⚠️ Explicit MANDT is not needed in ABAP SQL — added automatically
SELECT travel_id FROM ztravel
  WHERE mandt = @sy-mandt    " ← redundant, ABAP SQL handles it
    AND status = 'O'
  INTO TABLE @DATA(lt).

" ✅ CORRECT — drop MANDT, ABAP SQL injects it
SELECT travel_id FROM ztravel
  WHERE status = 'O'
  INTO TABLE @DATA(lt).

" Exception: with AMDP / Native SQL → MANDT must be filtered explicitly
```

---

## 15. Sources

| Topic | URL |
|---|---|
| ABAP SQL Overview (SAP Help) | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abenabap_sql.htm |
| SELECT Statement | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abapselect.htm |
| FOR ALL ENTRIES | https://help.sap.com/doc/abapdocu_cp_index_htm/CLOUD/en-US/index.htm?file=abapselect_for_all_entries.htm |
| WITH (CTE) — SAP Help | https://help.sap.com/doc/abapdocu_753_index_htm/7.53/en-US/abapwith.htm |
| UNION — SAP Help | https://help.sap.com/doc/abapdocu_752_index_htm/7.52/en-US/abapunion.htm |
| UP TO / OFFSET | https://help.sap.com/doc/abapdocu_753_index_htm/7.53/en-US/abapselect_up_to_offset.htm |
| CTE Blog (ABAP 7.51 release) | https://blogs.sap.com/2016/10/18/abap-news-release-7.51-common-table-expressions-cte-open-sql/ |
| Open SQL in 7.50 (UNION, host expr) | https://help.sap.com/doc/abapdocu_751_index_htm/7.51/en-US/abennews-750-open_sql.htm |
| AMDP — SAP Help | https://help.sap.com/doc/abapdocu_751_index_htm/7.51/en-US/abenamdp.htm |
| AMDP — DeepWiki Cheat Sheet | https://deepwiki.com/SAP-samples/abap-cheat-sheets/4.2-abap-managed-database-procedures |
| FAE Performance vs JOIN | https://blogs.sap.com/2019/03/31/compare-performance-between-select-for-all-entries-and-amdp/ |
| ABAP Best Practices — DB | https://ilyakaznacheev.github.io/abap-best-practice/ |
| ABAP SQL Cheat Sheet (SAP GitHub) | https://github.com/SAP-samples/abap-cheat-sheets/blob/main/04_ABAP_Object_Orientation.md |
| Performance Tuning Guide | https://www.s4pedia.com/post/boosting-your-abap-code-performance-a-brief-guide-to-performance-tuning |