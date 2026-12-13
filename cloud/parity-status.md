# Zakatech EMR Cloud — parity status (13 Dec 2026, updated evening)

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

## Added in the second round (migrations 096–102)

| Area | Screen | What it does |
|---|---|---|
| Staff roles | hospital workspace | Accountant and Radiologist can be invited and sign in |
| Medical reports and certificates | `/documents` | Numbered medical reports, sick-leave notes, fitness and referral letters, birth and death certificates on the hospital letterhead; void with reason; reception prints |
| Duty roster and handover | `/office` | Weekly roster (administrators edit), My shifts for every staff member, shift handover notes taken over by the next shift |
| Payroll and expenses | `/accounts` | Accountant prepares, administrator or proprietor approves, payment recorded; staff see own payslips; accountant sees the finance overview |
| In-house radiology and ultrasound | `/radiology` | Imaging ordered with the consultation and paid before work; radiologist worklist, start, images, signed report that verifies the result for the doctor; lab no longer sees imaging |
| Voluson / DICOM link | `/radiology` (admin) and `packages/voluson-relay` | Per-hospital relay keys (hash stored, shown once, revocable); relay `EMR_MODE=cloud` posts scans over HTTPS; auto-match by IMG- accession or hospital number; DICOM tags and biometrics (BPD, HC, AC, FL, EFW, GA, EDD, AFI, CRL) extracted; browser preview from embedded JPEG or uncompressed 8-bit images |
| WhatsApp | `/messages` | Per-hospital WhatsApp Business settings with encrypted token; messages to the patient's recorded number; next-day appointment reminders once per appointment; outbox with status |
| Pen-to-text notes | consultation and document forms | client-horama relies on the device's own handwriting-to-text input (Windows Ink, iPad Scribble, Android stylus keyboards); Cloud's note fields are standard text boxes that accept it. No server-side handwriting recognition exists in either system |

Known limits of these modules:
- Document issuance is independent of billing. Admins can issue an optional invoice using an active OTHER price-list service with code `ZC-DOCUMENT-REPORT`, `ZC-DOCUMENT-BIRTH` or `ZC-DOCUMENT-DEATH`. Cashiers record payment against this separate invoice.
- HMO imaging uses the attested investigation workflow. Start the released imaging order before signing the report. Same-day billing requires verified eligibility, the applicable tariff and authorization when required.
- New staging uploads and relay scans use a private object bucket (25 MB per file). Earlier scans remain readable from PostgreSQL.
- DICOM previews cover JPEG-compressed and uncompressed 8-bit images; JPEG-LS, JPEG 2000 and 16-bit studies can be downloaded but not previewed in the browser.
- The relay change has only been compiled and exercised with synthetic DICOM over HTTPS on staging; it has not been run against a real Voluson.
- WhatsApp sends text only (no PDF attachments) and sends only when `CLOUD_WHATSAPP_SEND=on` and the hospital enabled it; it has not been tested against Meta's live API. Staging records every message as NOT_SENT_STAGING.

## Not yet at parity with client-horama

1. Visual design matched to client-horama (Cloud has its own layout and role menu).
2. Full manual acceptance of the role screens and final print layouts.

## December 13 staging acceptance

- Hospital administrators can revise their own profile, brand colour and logo. Document letterheads use the profile.
- Lab templates are versioned by hospital and service. Approved age intervals are selected at specimen collection. Unavailable or estimated birth dates have no automatically selected range. Review compares the exact structured result text before release.
- The deployed rehearsal covered adult and paediatric results, independent verification, HMO imaging through copayment and claim draft, and optional document-fee settlement and receipt replay. It used fictional records and two hospital scopes. WhatsApp stayed in staging mode.
- Authenticated worklist smoke test ran 24 reads with four concurrent requests and rejected attempts to select the other hospital. The measured p95 was 268 ms in that run.
- The private `cloud-imaging-staging` bucket serves new scans on staging. The fictional workflow verified relay retries, uploads, exact downloads, preview, legacy PostgreSQL downloads and cross-hospital denial. Database restores recover metadata and legacy bytes. Object backup and a rehearsal of combined recovery are still needed.
- Earlier staging rehearsals verified Google Sign-In, platform operator MFA, Monnify sandbox activation and isolated database recovery. A named pilot and written agreement are still needed, along with physical Voluson testing with a non-patient study, independent security review, representative load testing and clinical export validation.

The post-change logical restore into a disposable PostgreSQL instance matched ten dataset counts, including templates, document invoices and HMO bills. This rehearsal did not restore over staging or any production volume.

## Imaging storage operation

The server looks up the image through the existing tenant and role checks before signing any object request. Objects use an opaque file ID. When object storage fails, the upload transaction rolls back, and the scanner relay can retry. If the object write succeeds but the database commit is uncertain, an unreferenced object can remain private until reconciliation. No automatic object deletion is enabled.

To suspend bucket writes, set `CLOUD_IMAGE_WRITE_BUCKET=off` on the staging frontend while retaining the bucket configuration. Earlier bucket objects still require a bucket-aware application revision. Database-only releases cannot read bucket-backed files.

Staging release `fd6a6d366f57591f8bce5ef8f06d0b5a1ac96378` passed the synthetic relay and staff-upload rehearsal in setup commit `f235741be46525000fd304b7c19d29f4f85eff6d`. All temporary test credentials were disabled at the end.
