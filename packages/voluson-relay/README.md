# Voluson EMR Relay

Lets a GE Voluson ultrasound scanner push DICOM images to a **cloud-hosted**
EMR (Railway, in this deployment). Run this on any PC on the same local
network as the scanner — not on the EMR server itself, and not on the
scanner.

## Why this exists

A Voluson pushes DICOM over the local network it's plugged into. The EMR's
own DICOM listener runs inside a cloud container (Railway), which has no
address the scanner's local network can ever reach — pointing the scanner
directly at the EMR fails with "Ping: Failed" before DICOM even gets a
chance to matter. This relay is the piece that actually sits on the
scanner's own network: it receives the DICOM push locally, then forwards
each scan to the cloud EMR over ordinary HTTPS (the same
`POST /api/voluson/auto-import` endpoint the EMR's "Import from Voluson USB
/ Folder" screen already uses).

```
GE Voluson  --DICOM (LAN)-->  this relay  --HTTPS-->  cloud EMR
```

## Requirements

- **Node.js** 18+ on the relay PC.
- **DCMTK** (provides `storescp`, the program that actually speaks the DICOM
  network protocol) — download from https://dcmtk.org and make sure
  `storescp` is on the system PATH (test by running `storescp --version` in
  a terminal). Windows and Linux builds are both available.
- A dedicated EMR staff login for the relay to authenticate as (see below).
- The relay PC and the Voluson must be able to reach each other — normally
  true if they're both on the hospital's regular network, but check with IT
  if the scanner sits on an isolated clinical VLAN.

## Getting this onto the relay PC

This folder is self-contained — it doesn't depend on the rest of the EMR
monorepo (no shared internal packages) — so you don't need the whole repo on
the relay PC, though you can use it if that's more convenient. Either:

- **Copy just this `voluson-relay` folder** onto the relay PC (USB drive,
  zip + transfer, network share, whatever's easiest), or
- **Clone/pull the whole repo** onto the relay PC instead, if you'd like to
  be able to pull future updates with `git pull`.

The commands below are written to run **from inside this folder** on the
relay PC either way (not from the repo root — that's only relevant if you're
building this as part of the main EMR checkout for some other reason).

## Setup

1. In the EMR (as an Admin), create a staff account for the relay to use —
   any role that already has access to scan import works: Radiologist, Lab
   Scientist, Doctor, or Admin. A dedicated account (not a real staff
   member's own login) is recommended so it isn't affected by password
   changes or account deactivation for an actual employee.

2. From inside this folder, on the relay PC:
   ```bash
   npm install
   npm run build
   ```

3. Copy the env file and fill it in:
   ```bash
   cp .env.example .env
   ```
   Set `EMR_API_URL` to the EMR's API base URL, and `RELAY_EMAIL` /
   `RELAY_PASSWORD` to the account from step 1.

4. Start the relay:
   ```bash
   npm start
   ```
   It logs in to the EMR, then starts listening for DICOM on port 11112
   (or whatever `DICOM_PORT` is set to).

5. Find this PC's own IP address (`ipconfig` on Windows, `ifconfig` or
   `ip addr` on Linux/Mac) — that's what goes into the Voluson console, not
   anything shown in the EMR itself. On the Voluson: **Utility → System
   Setup → Connectivity → DICOM Configuration → Add New Service → DICOM
   Store**, with:
   - AE Title: `HORAMA_EMR` (or whatever `AE_TITLE` is set to)
   - IP Address: this relay PC's own IP
   - Port: `11112` (or whatever `DICOM_PORT` is set to)

   Then run the scanner's own **Verify / Echo Test** — it should now
   succeed, since it's reaching a program running on the same local network
   instead of a cloud address.

6. Keep the relay running so it's always up when the scanner needs it — it
   reconnects/re-authenticates to the EMR automatically if its session
   expires, so it never needs to be manually restarted for that, only kept
   alive across reboots/crashes.

   **On Windows** (no extra software needed), use Task Scheduler set up to
   restart on crash — a plain "Create Basic Task" doesn't do that, so use
   the full "Create Task" dialog:

   1. In this folder, create a file named `start-relay.bat` containing:
      ```bat
      @echo off
      cd /d "%~dp0"
      node dist\index.js >> relay.log 2>>&1
      ```
      (Redirecting to `relay.log` matters because Task Scheduler hides the
      console window — that log is how you'll confirm it's actually running.)

      **This is the file's contents, not something to type or paste into a
      terminal prompt** — `.bat` syntax (`@echo off`, `%~dp0`) is CMD batch
      syntax, and PowerShell doesn't understand it; pasting it directly into
      a PowerShell prompt produces a wall of parser errors. Either paste it
      into Notepad and use **File → Save As**, with "Save as type" set to
      **All Files** and the name typed as `start-relay.bat` exactly
      (Notepad otherwise silently appends `.txt`) — or, from inside this
      folder in PowerShell, create it with these three separate commands
      (each is a complete command on its own, so there's no multi-line
      paste to go wrong):
      ```powershell
      Set-Content -Path start-relay.bat -Value '@echo off' -Encoding ascii
      Add-Content -Path start-relay.bat -Value 'cd /d "%~dp0"' -Encoding ascii
      Add-Content -Path start-relay.bat -Value 'node dist\index.js >> relay.log 2>>&1' -Encoding ascii
      ```
      Confirm it worked with `Get-Content start-relay.bat` — it should echo
      those same three lines back.
   2. Press `Win`, type **Task Scheduler**, open it. In the right-hand
      **Actions** pane, click **Create Task...** — not "Create Basic
      Task...", which doesn't expose the restart-on-failure option used in
      step 6 below.

   3. **General** tab (the first tab, selected by default):
      - **Name**: `Voluson EMR Relay`.
      - Near the bottom, under "Security options", select the radio button
        **"Run whether user is logged on or not"** (the default,
        "Run only when user is logged on", would stop the relay the moment
        nobody's logged into Windows).
      - Check **"Run with highest privileges"** (avoids permission issues
        binding the DICOM network port).

   4. **Triggers** tab → click **New...** → in the "Begin the task:"
      dropdown, choose **"At startup"** → **OK**.

   5. **Actions** tab → click **New...**:
      - Action: leave as **"Start a program"**.
      - **Program/script**: click **Browse...** and select `start-relay.bat`.
      - **Start in (optional)**: also browse to (or paste) the full path of
        this `voluson-relay` folder itself — belt-and-suspenders alongside
        the `cd /d "%~dp0"` the batch file already does.
      - **OK**.

   6. **Settings** tab:
      - Check **"If the task fails, restart every:"** and set it to
        **1 minute**.
      - Set **"Attempt to restart up to:"** to a high number like **999** —
        this is what gives you auto-restart if the relay ever crashes.
      - Find **"Stop the task if it runs longer than:"** and **uncheck**
        it — Task Scheduler kills any task still running after 3 days by
        default otherwise, which would silently take the relay down.

   7. Click **OK** to save the whole task. Windows will prompt for **your
      Windows account password** (required because of "run whether logged
      on or not" in step 3) — enter it and confirm.

      Back in Task Scheduler's main window (click **Task Scheduler
      Library** on the left if you don't see the task list), find
      "Voluson EMR Relay", right-click → **Run**. Then open `relay.log`
      inside this folder (plain text — Notepad is fine) and confirm you see
      lines like `Logged in to EMR as ...` and `DICOM listener active on
      port 11112`. Once those show up, it's working, and Windows will keep
      it running automatically from every reboot onward.

   **On Linux**, a `systemd` unit with `Restart=always` achieves the same
   thing; on any OS, `pm2` (`pm2 start dist/index.js --name voluson-relay`,
   then `pm2 save` + a startup hook for your platform) is a common
   alternative if it's already part of your toolkit.

## Troubleshooting

- **PowerShell prompt is stuck showing `>>` and won't accept new commands**
  — this happens if you paste multi-line text that PowerShell interprets as
  an unclosed string or block (for example, a here-string whose closing
  `'@` didn't land as the very first characters on its own line — pasting
  can introduce leading whitespace that breaks this). Press `Ctrl+C` to
  cancel and get back to a normal prompt, then retry using the line-by-line
  `Set-Content`/`Add-Content` commands above instead of a multi-line paste.
- **"storescp not found on PATH"** — DCMTK isn't installed, or its `bin`
  folder isn't on the system PATH. Reinstall and confirm `storescp
  --version` works from a plain terminal, then restart the relay.
- **Voluson's Verify/Echo test still fails** — confirm the relay is running
  (check its terminal output), and that nothing (a firewall, a different
  VLAN) blocks the Voluson from reaching the relay PC's IP on the configured
  port. Ping the relay PC's IP from the Voluson's own network diagnostics
  first, before touching DICOM settings at all.
- **A scan uploaded but never shows up on a patient's record** — the relay
  only relays the file; matching it to a patient/investigation happens on
  the EMR side and needs a recognizable hospital number or accession number
  in the scan (same as manual import). Check the "Live Scanner Feeds" tab in
  the EMR's Voluson integration screen — an unmatched scan still lands there
  and can be attached manually.
- **Upload errors in the relay's log** — the file is kept in the local
  incoming folder (not deleted) whenever an upload fails, so nothing is
  lost. Fix the underlying issue (EMR unreachable, credentials revoked,
  etc.) and use "Import from Voluson USB / Folder" in the EMR to bring that
  file in manually in the meantime.
