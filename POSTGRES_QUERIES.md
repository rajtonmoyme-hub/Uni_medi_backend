# PostgreSQL Query Cheat Sheet — `unified_medi`

Quick copy-paste PostgreSQL reference tailored to `backend/prisma/schema.prisma` (database: `unified_medi`, port: `5432`, schema: `public`).

---

## Essential Rules (PostgreSQL vs MySQL)

- **No `USE` command:** PostgreSQL binds each connection directly to `unified_medi`. Run queries directly without `USE unified_medi;` (in terminal `psql` only, use `\c unified_medi`).
- **Double quotes `"..."` = Table & column names (identifiers):** Unquoted names are automatically lowercased in PostgreSQL.
  - **Need double quotes:** Any capital letter (`"PatientUser"`, `"appointmentCode"`, `"serialNumber"`), reserved keywords (`"user"`, `"order"`), spaces/hyphens, or starting with a digit.
  - **No quotes needed:** All-lowercase non-keyword names (`id`, `name`, `email`, `phone`, `status`, `area`, `title`, `reason`, `notes`).
- **Single quotes `'...'` = Text values:** Always use single quotes for values (e.g. `WHERE status = 'APPROVED'`).
- **Case-insensitive search:** Use `ILIKE` instead of `LIKE`.

---

## 0. Database & Schema Inspection

```sql
-- Check current database & schema
SELECT current_database(), current_schema();

-- List all tables in public schema
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- Describe columns of a table (PostgreSQL equivalent of MySQL DESCRIBE)
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'Appointment';

-- Estimated row count for every table
SELECT relname AS table_name, n_live_tup AS estimated_rows
FROM pg_stat_user_tables
ORDER BY n_live_tup DESC;
```

---

## 1. Filtering, Sorting & Pagination (`WHERE`, `ORDER BY`, `LIMIT`, `OFFSET`)

```sql
-- Show all approved doctors ordered by lowest consultation fee (10 rows per page)
SELECT
  d."doctorIdCode",
  u.name AS doctor_name,
  d.specialty,
  d.area,
  d."defaultConsultationFee"
FROM "DoctorProfile" d
JOIN "PatientUser" u ON u.id = d."patientUserId"
WHERE d."approvalStatus" = 'APPROVED'
  AND d."defaultConsultationFee" <= 1500
ORDER BY d."defaultConsultationFee" ASC
LIMIT 10 OFFSET 0;
```

---

## 2. Case-Insensitive Search (`ILIKE`)

```sql
-- Find all hospitals or diagnostic centers in Dhaka
SELECT "workspaceCode", name, type, area, "approvalStatus"
FROM "Workspace"
WHERE area ILIKE '%dhaka%'
  AND type IN ('HOSPITAL', 'DIAGNOSTIC_CENTER')
ORDER BY name ASC;
```

---

## 3. Multi-Table Join (`INNER JOIN` + `LEFT JOIN`)

```sql
-- Appointments with Patient name, Doctor name, Hospital (or Independent Chamber), Serial # and Arrival Time
SELECT
  a."appointmentCode",
  p.name AS patient_name,
  du.name AS doctor_name,
  COALESCE(w.name, 'Independent Chamber') AS hospital_name,
  a."appointmentDate",
  a."timeSlot",
  a."serialNumber",
  a.status
FROM "Appointment" a
JOIN "PatientUser" p    ON p.id = a."patientId"
JOIN "DoctorProfile" d  ON d.id = a."doctorId"
JOIN "PatientUser" du   ON du.id = d."patientUserId"
LEFT JOIN "Workspace" w ON w.id = a."workspaceId"
ORDER BY a."createdAt" DESC;
```

---

## 4. Many-to-Many Relationship (`DoctorWorkspaceAffiliation`)

```sql
-- Doctors and their active hospital affiliations with per-hospital fees & chamber schedules
SELECT
  du.name AS doctor_name,
  d.specialty,
  w.name AS hospital_name,
  aff."consultationFee",
  aff.schedule,
  aff."roomNumber",
  aff.status
FROM "DoctorWorkspaceAffiliation" aff
JOIN "DoctorProfile" d ON d.id = aff."doctorId"
JOIN "PatientUser" du  ON du.id = d."patientUserId"
JOIN "Workspace" w     ON w.id = aff."workspaceId"
WHERE aff.status = 'ACTIVE'
ORDER BY du.name, w.name;
```

---

## 5. Self-Join on `PatientUser` (`FamilyRelationship`)

```sql
-- Maintainer (guardian) accounts and their linked Child / Senior dependent accounts
SELECT
  m.name AS maintainer_name,
  m."uniqueId" AS maintainer_id,
  f."relationshipLabel",
  dep.name AS dependent_name,
  dep."accountType",
  f.status
FROM "FamilyRelationship" f
JOIN "PatientUser" m   ON m.id = f."maintainerId"
JOIN "PatientUser" dep ON dep.id = f."dependentId"
WHERE f.status = 'ACTIVE';
```

---

## 6. Aggregation (`COUNT`, `SUM`, `AVG`, `GROUP BY`, `HAVING`)

```sql
-- Appointment count and fee summary per hospital (only hospitals with >= 1 appointment)
SELECT
  w.name AS hospital_name,
  COUNT(a.id) AS total_appointments,
  SUM(a."consultationFee") AS total_fee_bdt,
  ROUND(AVG(a."consultationFee")::numeric, 2) AS avg_fee_bdt
FROM "Workspace" w
JOIN "Appointment" a ON a."workspaceId" = w.id
GROUP BY w.id, w.name
HAVING COUNT(a.id) >= 1
ORDER BY total_appointments DESC;

-- Appointment counts grouped by status
SELECT status, COUNT(*) AS total
FROM "Appointment"
GROUP BY status
ORDER BY total DESC;
```

---

## 7. Subqueries (`>` Average & `NOT EXISTS`)

```sql
-- Doctors whose default consultation fee is above the overall average
SELECT u.name, d.specialty, d."defaultConsultationFee"
FROM "DoctorProfile" d
JOIN "PatientUser" u ON u.id = d."patientUserId"
WHERE d."defaultConsultationFee" > (
  SELECT AVG("defaultConsultationFee") FROM "DoctorProfile"
);

-- Patients who have never booked an appointment
SELECT p."uniqueId", p.name, p.email
FROM "PatientUser" p
WHERE NOT EXISTS (
  SELECT 1 FROM "Appointment" a WHERE a."patientId" = p.id
);
```

---

## 8. Dynamic RBAC Roles & Permissions (4-Table Join)

```sql
-- Every accepted hospital staff member with their assigned role names & permissions
SELECT
  w.name AS hospital_name,
  u.name AS staff_name,
  wm."staffTitle",
  r.name AS role_name,
  r.permissions
FROM "WorkspaceMember" wm
JOIN "Workspace" w                  ON w.id = wm."workspaceId"
JOIN "PatientUser" u                ON u.id = wm."patientUserId"
LEFT JOIN "WorkspaceMemberRole" wmr ON wmr."memberId" = wm.id
LEFT JOIN "WorkspaceRole" r         ON r.id = wmr."roleId"
WHERE wm."invitationStatus" = 'ACCEPTED'
ORDER BY w.name, u.name;
```

---

## 9. Window Function (`RANK() OVER PARTITION BY`)

```sql
-- Rank approved doctors by years of experience within each specialty
SELECT
  u.name AS doctor_name,
  d.specialty,
  d."experienceYears",
  d."defaultConsultationFee",
  RANK() OVER (
    PARTITION BY d.specialty
    ORDER BY d."experienceYears" DESC
  ) AS specialty_rank
FROM "DoctorProfile" d
JOIN "PatientUser" u ON u.id = d."patientUserId"
WHERE d."approvalStatus" = 'APPROVED';
```

---

## 10. PostgreSQL Arrays & JSONB (`ANY()`, `cardinality()`, `->>`)

```sql
-- Doctors who hold an MBBS degree (searching text[] array)
SELECT "doctorIdCode", specialty, degrees
FROM "DoctorProfile"
WHERE 'MBBS' = ANY(degrees);

-- Active health packages under 10,000 Tk with included test count
SELECT
  p."packageCode",
  w.name AS hospital_name,
  p.title,
  p.price,
  cardinality(p."includedTests") AS test_count
FROM "HealthPackage" p
JOIN "Workspace" w ON w.id = p."workspaceId"
WHERE p."isActive" = true
  AND p.price <= 10000
ORDER BY p.price ASC;

-- Extract diagnosis from Prescription JSONB structuredData
SELECT
  "documentCode",
  title,
  "structuredData"->>'diagnosis' AS diagnosis,
  "isImmutable",
  "createdAt"
FROM "VaultDocument"
WHERE type = 'PRESCRIPTION'
ORDER BY "createdAt" DESC;
```

---

## 11. Safe `UPDATE ... RETURNING` Inside a Transaction

```sql
BEGIN;

UPDATE "Appointment"
SET status = 'APPROVED',
    "serialNumber" = 4,
    "timeSlot" = '4:00 PM - 5:00 PM'
WHERE status = 'PENDING'
  AND id = (SELECT id FROM "Appointment" WHERE status = 'PENDING' LIMIT 1)
RETURNING "appointmentCode", "appointmentDate", "timeSlot", "serialNumber", status;

ROLLBACK; -- Change to COMMIT; to save permanently
```

---

## 12. Inspect All Foreign Keys (Schema Relationships)

```sql
-- Show every foreign key constraint across the unified_medi database
SELECT
  tc.table_name AS from_table,
  kcu.column_name AS from_column,
  ccu.table_name AS references_table,
  ccu.column_name AS references_column
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
WHERE tc.constraint_type = 'FOREIGN KEY'
ORDER BY tc.table_name, kcu.column_name;
```

---

## Quick MySQL -> PostgreSQL Reference

| Task | MySQL | PostgreSQL |
| :--- | :--- | :--- |
| Switch database | `USE unified_medi;` | Connect directly (or `\c unified_medi` in `psql`) |
| Quote column/table | `` `PatientUser` `` | `"PatientUser"` |
| Quote text value | `'text'` or `"text"` | `'text'` only |
| Case-insensitive match | `LIKE` | `ILIKE` |
| Return modified rows | Not supported | `RETURNING *` |
| Pagination | `LIMIT 20, 10` | `LIMIT 10 OFFSET 20` |
| Array column match | N/A | `'MBBS' = ANY(degrees)` |
| JSON field as text | `JSON_UNQUOTE(JSON_EXTRACT(...))` | `"structuredData"->>'diagnosis'` |
