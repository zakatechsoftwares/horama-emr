# Combined upgrade promotion checkpoint

Run 48726074054 SUCCESS, artifact 16491374762 inspected. Clinical suite passed 92 assertions, DICOM synthetic parser/serializer and offline mail composition passed, both builds passed. Runtime findings 13 (0 critical, 4 high, 9 moderate), original 31. Remaining high findings are engine.io-client, socket.io-client, ws and xlsx. The first three form a related dependency chain; do not blindly downgrade Socket.IO. XLSX has no automatic fix.

One-time guarded promotion verifies the four exact artifact SHA256 checksums and initial branch revision. It only writes the integration branch, never force-pushes and does not deploy. Remove after verification; trigger normal CI again with a connector commit. Candidate lockfile blob 49c22b4f8ee55e436d9e40741a8c06b9c707a03f. Verify actual branch readback before claiming applied.

Private Railway staging is healthy at e67662e23d265ef41533c1bdcbebd0b5dd512fb9: backend ffab20a7-5e76-4c46-b2f8-07df5e8bee04 SUCCESS, frontend 9ea03288-5326-4237-afb2-22f5aa670b88 SUCCESS, postgres f88a0856-8a74-43e3-a36f-6561b2b7d664 SUCCESS. Baseline and staging smoke passed. Staging currently uses first security lockfile, not combined upgrade. No public endpoints. Node 22 and lockfile-exact Docker build validation needed before deploying Next 16; current Dockerfiles use Node 20 and npm install for builders. Existing customer lineages unchanged.

Open release gates: remaining advisory review/remediation, real scanner and SMTP interoperability, private browser validation, complete clinical regression, legacy upgrade compatibility, patient-level and tenant-level authorization. No production changes.
