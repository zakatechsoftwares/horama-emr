# Integration security and legacy migration review — verified findings

Source: Actions run 48656468404, audit job 149545509752; artifact 16460872381. The audit completed successfully; this means collection succeeded, not that the code is secure. Baseline checksum matched Railway's validated candidate.

## Legacy migration review
66 historical migrations scanned. Five were flagged by the heuristic and all five SQL files were read directly.

| Migration | Finding | Fresh baseline / upgrade disposition |
| --- | --- | --- |
| 20260905120000_anaesthesia_event_type_to_string | Cast event enum to text and drop obsolete enum | AnaesthesiaEvent.type is String in frozen schema; conversion needed only on legacy upgrades |
| 20260906210000_add_staff_kpi_actor_fields | Idempotent columns and foreign keys for visit check-in and invoice clearance | Fields and relations represented in schema; verify legacy constraints per database |
| 20260912152352_add_invoice_visit_link | Unique visit link and nullable FK | Invoice.visitId is unique with Visit relation; ordinary unique index, not partial |
| 20260915185946_add_insurance_claim_lines | Relational claim lines with unique invoiceLineId; backfill from existing JSON | Structure represented in InsuranceClaimLine; preserve and test backfill for existing claims to avoid double billing |
| 20261203120000_investigation_images | Extract inline image data into separate table and rewrite JSON references | InvestigationImage fields and index represented; preserve and test data conversion for existing investigations to avoid broken scans |

None of these five requires an additional data backfill for an empty installation. The scanner did not flag triggers, routines, extensions or RLS, but is heuristic and cannot prove absence or full schema equivalence. Preserve original migrations. Before legacy upgrade, test both backfills on sanitized representative fixtures and reconcile migration ledgers and checksums. Do not mark old migrations applied without verified SQL effects.

## Dependency audit results
Full graph: 40 findings (4 critical, 20 high, 16 moderate).
Runtime graph: 31 findings (3 critical, 18 high, 10 moderate).
Critical runtime packages: next, cross-spawn, proxy-addr.
High direct runtime packages include axios, nodemailer, socket.io-client, ws and xlsx. dcmjs and node-cron also require review. npm suggests breaking upgrades or downgrades for some dependencies and no automatic fix for xlsx. Do not blindly downgrade sockets or replace clinical DICOM/PDF/spreadsheet dependencies without workflow validation.

## Remediation candidate
A read-only CI workflow runs non-forced npm audit fix --package-lock-only --ignore-scripts in a disposable checkout. It saves the proposed lockfile and diff as artifacts, installs using npm ci, records before/after advisory evidence (before from run above), builds backend and frontend and checks baseline checksum. It cannot push changes, use production secrets or deploy. The candidate is not applied to integration or production until reviewed; remaining critical/high runtime findings block public staging access and release. Node 22 used in CI to satisfy concurrently engine requirements; existing deployment Dockerfiles remain unchanged until compatible builds are confirmed.
