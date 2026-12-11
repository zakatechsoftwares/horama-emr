# Hospital-independent documents

Legacy matrix 48745236771 passed both schema transitions, repeat backfill and record preservation. Committed audit 48745443286: 9 moderate and zero high/critical. Clinical run 48745442997: 92 passed. Browser still running when checked.

Nine clinical/financial document renderers, settings and public verification now use configured name and deployment logo; removed fabricated contact/address defaults. Birth certificate entry explicitly requires actual place of birth, and missing historic place is not guessed. Official documents must be reviewed and actual identity configured before use. Build-time fallback applies only to single-hospital deployments. No stored settings changed. Backend outbound message branding, payment identifiers, DICOM AE title, QR privacy, browser validation, tenant isolation and restored production backup dry runs remain open. No production changes.
