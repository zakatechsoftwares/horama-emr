# Zakatech EMR Cloud — parity status (13 Dec 2026)

Branch `ops/cloud-staging-google-invite` (frontend and server), staging migrations installed through `ops/cloud-staging-init-a492418`.
Staging only. Fictional records. No production deployment. `client-horama` and the live Horama database were not touched.

## Added in this round (migrations 088–095)

| Area | Screen | What it does |
|---|---|---|
| Doctor outpatient | `/doctor` | Open encounters with patient name, age, sex and one-click tasks (lab, prescribe, imaging, billing, results, complete, admit, ANC, theatre) |
| Department tools | `/departments` | Tasks open with the record filled in from a worklist row or link; results have a Print button |
| Laboratory, pharmacy, ward nursing, cashier | `/worklist` | Named queues per role with the next step for each row |
| Reception | `/reception` | Partial name / number / phone search, 7-day appointments, check-in links |
| Finance (admin) | `/finance` | Collections today and 30 days, by service and method, outstanding bills, daily totals |
| Maternity | `/maternity` | Labour ward with partograph chart, babies born in 14 days, ANC bookings |
| Theatre | `/theatre` | Theatre list and per-case steps from pre-op to billing |
| Ward rounds (doctor) | `/rounds` | Doctor's inpatients by ward with round, charts, transfer and discharge |
| Hospital setup (admin) | `/setup` | Price list, wards and beds, nurse ward assignments, theatre rooms, drug catalogue, stock receiving with batch and expiry |
| Drugs and stock (pharmacist) | `/setup` | Drug catalogue and stock receiving only |
| HMO desk | `/hmo` | Enrolments with eligibility and validity, authorizations, claims; cashier sees claims |
| Navigation | all screens | Role menu |

## Security notes

- All new database functions are `SECURITY DEFINER` with a fixed `search_path`, not executable by `PUBLIC`; runtime grants on clinical tables are unchanged.
- Patient names for lab and pharmacy staff are limited to patients with an open order in that department (089, made cheap in 093).
- Finance (090) and setup (092/094) table policies apply only while those functions run, via the transaction-local `zakatech.view` flag, and still require an active hospital administrator (or pharmacist for drugs and stock). The flag is not an identity: it narrows, never grants, access on its own.
- Setup writes are audited (`CLOUD_SETUP_*` in `audit_logs`) and replay-safe on the request key.
- Department SQL errors now map to 400/403/404/409 instead of 500.
- Performance: 089 had made every patient read about 15x slower (3.5 s instead of 0.24 s on an empty CI copy); fixed in 093. The remaining ~0.2 s baseline for a doctor workspace read comes from earlier policies and should be profiled before a pilot.

## Not yet at parity with client-horama

These need new data models or outside parties, not only screens:

1. Pen-to-text consultation notes, DICOM ultrasound link, WhatsApp reports and reminders.
2. Duty roster and shift handover, payroll and expenses, accountant role.
3. Medical reports, birth and death certificates, consent document templates.
4. In-house radiology worklist (Cloud imaging is external-only), lab report templates with reference ranges.
5. Hospital profile and branding editing by the hospital (operator-only today).
6. Visual design matched to client-horama (Cloud has its own layout and role menu).

## Pilot readiness (cloud/pilot-readiness.json — all still UNMET)

Real Google OAuth on staging, operator MFA, real payment gateway testing, independent security and load review,
encrypted backup with tested restore, complete clinical export, and a named pilot hospital with written approval.
These require people and accounts outside this repository.
