# Centralized Health Platform — Dummy Login Credentials

> **Universal Password for ALL accounts below:** `12345678`

All accounts listed here are seeded directly in the database (OTP-verified and active) and ready for immediate sign-in across every portal. You can re-sync them non-destructively anytime from the `backend/` directory by running:

```bash
npm run db:seed-dummy
```

---

## 1. Central Registry (DGHS)

Sign in via **Not a Patient? → Central Registry (DGHS)**.

| Role | Email / Login ID | Password | Authority Code |
| :--- | :--- | :--- | :--- |
| Central Registry Admin (DGHS) | `dghs@gmail.com` | `12345678` | `DGHS-BD-CENTRAL-01` |

---

## 2. Patient Accounts (Maintainers, Children & Seniors)

Sign in via the **Patient Sign In** page. Standard adult maintainers can switch into their linked Child and Senior dependent accounts from the header proxy dropdown or the **Family** tab. Child and Senior accounts cannot become maintainers.

### Family Group 1 — Maintainer + Child + Senior

| Role / Account Type | Name | Email / Login ID | Password | Patient ID | Relationship |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Standard (Maintainer)** | Rafiqul Islam | `patient1@gmail.com` | `12345678` | `PAT-2026-810001` | Maintains `child1@gmail.com` & `senior1@gmail.com` |
| **Child** | Ayan Islam (Child) | `child1@gmail.com` | `12345678` | `PAT-2026-810002` | Son of `patient1@gmail.com` |
| **Senior** | Md. Abdur Rahman (Senior) | `senior1@gmail.com` | `12345678` | `PAT-2026-810003` | Father of `patient1@gmail.com` |

### Family Group 2 — Maintainer + Child (With & Without Email) + Senior

| Role / Account Type | Name | Email / Login ID | Password | Patient ID | Relationship |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Standard (Maintainer)** | Farzana Akter | `patient2@gmail.com` | `12345678` | `PAT-2026-810004` | Maintains `child2@gmail.com`, `PAT-2026-810007` & `senior2@gmail.com` |
| **Child** | Zara Akter (Child) | `child2@gmail.com` | `12345678` | `PAT-2026-810005` | Daughter of `patient2@gmail.com` |
| **Child (No Email / No Phone)** | Zayan Akter (Child) | `PAT-2026-810007` *(sign in with Patient ID)* | `12345678` | `PAT-2026-810007` | Son of `patient2@gmail.com` |
| **Senior** | Begum Sufia Khatun (Senior) | `senior2@gmail.com` | `12345678` | `PAT-2026-810006` | Mother of `patient2@gmail.com` |

### Standalone Standard Patient

| Role / Account Type | Name | Email / Login ID | Password | Patient ID | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Standard** | Mahmudul Hasan | `patient3@gmail.com` | `12345678` | `PAT-2026-810008` | Independent adult patient (eligible to be assigned as a Maintainer) |

---

## 3. Doctor Accounts

Sign in via **Not a Patient? → Doctor Portal → Doctor Sign In**. Every doctor also has a linked base Patient account accessible via the header role switcher.

| Name | Email | Password | Doctor ID | Specialty | DGHS Status | Affiliated Facilities |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Dr. Ashraful Alam | `doc1@gmail.com` | `12345678` | `DOC-2026-820001` | Cardiology | `APPROVED` | Dhaka Care Hospital, Dhanmondi Family Care Clinic |
| Dr. Sabina Yasmin | `doc2@gmail.com` | `12345678` | `DOC-2026-820002` | Pediatrics | `APPROVED` | Dhaka Care Hospital, Gulshan Health Clinic |
| Dr. Rezaul Karim | `doc3@gmail.com` | `12345678` | `DOC-2026-820003` | Orthopedics | `APPROVED` | Uttara Specialized Hospital, Dhanmondi Family Care Clinic |
| Dr. Tasnim Chowdhury | `doc4@gmail.com` | `12345678` | `DOC-2026-820004` | Medicine & Diabetology | `PENDING` | Awaiting DGHS Central Registry approval |

---

## 4. Hospital & Clinic Owner Accounts (Workspace Portal)

Sign in via **Not a Patient? → Hospital & Workspace Portal → Hospital Sign In**. Each facility has its own isolated Primary Owner account.

| Facility Type | Facility Name | Email | Password | Workspace Code | DGHS Status | Area |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Hospital** | Dhaka Care Multidisciplinary Hospital | `hospital1@gmail.com` | `12345678` | `WSP-2026-830001` | `APPROVED` | Dhanmondi, Dhaka |
| **Hospital** | Uttara Specialized Hospital | `hospital2@gmail.com` | `12345678` | `WSP-2026-830002` | `APPROVED` | Uttara, Dhaka |
| **Clinic** | Dhanmondi Family Care Clinic | `clinic1@gmail.com` *(alias: `clicnic1@gmail.com`)* | `12345678` | `WSP-2026-830003` | `APPROVED` | Dhanmondi, Dhaka |
| **Clinic** | Gulshan Health & Diagnostic Clinic | `clinic2@gmail.com` | `12345678` | `WSP-2026-830004` | `APPROVED` | Gulshan, Dhaka |

---

## 5. Hospital & Clinic Staff Accounts (Workspace RBAC)

Sign in via **Not a Patient? → Hospital & Workspace Portal → Hospital Sign In** (or switch to Workspace from the header).

| Name | Email | Password | Assigned Facility | Assigned Role(s) |
| :--- | :--- | :--- | :--- | :--- |
| Tahmina Sultana | `admin1@gmail.com` | `12345678` | Dhaka Care Multidisciplinary Hospital | `Admin` (Full operational management) |
| Rakibul Hasan | `staff1@gmail.com` | `12345678` | Dhaka Care Multidisciplinary Hospital | `Receptionist`, `Billing Officer` |
| Tanvir Hossain | `lab1@gmail.com` | `12345678` | Dhaka Care Multidisciplinary Hospital | `Lab Technician` |
| Nusrat Jahan | `staff2@gmail.com` | `12345678` | Dhanmondi Family Care Clinic | `Receptionist`, `Billing Officer` |
| Imran Kabir | `lab2@gmail.com` | `12345678` | Gulshan Health & Diagnostic Clinic | `Lab Technician` |
