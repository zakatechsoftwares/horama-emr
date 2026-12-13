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

   **On Windows**, pick **one** of the three options below (A is the most
   reliable). Never run more than one at the same time: two copies of the
   relay fight over port 11112, and the second one crashes with `TCP
   Initialization Error` (see Troubleshooting).

   ### Option A (recommended): NSSM, runs the relay as a Windows service

   Starts at boot even before anyone signs into Windows (so it also works on
   PCs that have no password / sign in automatically), restarts itself if it
   crashes, and has no window that someone can close by accident. Needs one
   small free download.

   1. Stop any other way you've been running the relay (a terminal running
      `npm start`, a scheduled task, a Startup-folder shortcut).
   2. Download NSSM from https://nssm.cc and unzip it. Open **Command
      Prompt as administrator** and `cd` into NSSM's `win64` folder.
   3. Find where Node is installed: run `where node` (usually
      `C:\Program Files\nodejs\node.exe`).
   4. Run `nssm install VolusonRelay`. A window opens:
      - **Application** tab: **Path** = the `node.exe` path from step 3;
        **Startup directory** = the full path of this `voluson-relay`
        folder; **Arguments** = `dist\index.js`.
      - **I/O** tab: set both **Output (stdout)** and **Error (stderr)** to
        `relay.log` inside this folder (full path), so you can see what the
        relay is doing.
      - **Details** tab: set **Startup type** to **Automatic**.
   5. Click **Install service**, then run `nssm start VolusonRelay`. Open
      `relay.log` and confirm you see `Logged in to EMR as ...` and `DICOM
      listener active on port 11112`, and check Task Manager → Details for
      `storescp.exe` and `node.exe`.

   Later, manage it with `nssm restart VolusonRelay`, `nssm stop
   VolusonRelay`, `nssm remove VolusonRelay confirm`, or the Windows
   **Services** app.

   **A service can't see your personal PATH.** DCMTK's `bin` folder (where
   `storescp.exe` lives) must be on the **System** PATH (Start → "Edit the
   system environment variables" → Environment Variables → *System*
   variables → Path), not only your user PATH. If `relay.log` says
   `storescp not found on PATH`, fix that and run `nssm restart
   VolusonRelay`.

   ### Option B: Startup folder shortcut (no extra software, simplest)

   Starts the relay when Windows signs in to a user account (automatic
   sign-in counts). Trade-offs: it doesn't restart itself after a crash, and
   closing its minimized window stops the relay.

   1. Create `start-relay.bat` as described in Option C, step 1 below.
   2. Press `Win + R`, type `shell:startup`, press Enter.
   3. Right-click an empty area → **New → Shortcut** → **Browse** → pick
      `start-relay.bat` → **Next** → **Finish**.
   4. Right-click the shortcut → **Properties** → set **Run** to
      **Minimized** → **OK**.

   ### Option C: Task Scheduler (no extra software, but fiddly)

   This is the most common source of "the relay doesn't start by itself".
   Known pitfalls:

   - **PCs with no Windows password:** "Run whether user is logged on or
     not" cannot work (Windows blocks background tasks for blank-password
     accounts), so the task never runs. Use **"Run only when user is logged
     on"** together with an **At log on** trigger instead.
   - **Fast Startup:** after a normal *Shut down*, an **At startup** trigger
     can be skipped. Turn Fast Startup off (Control Panel → Power Options →
     Choose what the power buttons do → Change settings that are currently
     unavailable → untick "Turn on fast startup"), and/or add an **At log
     on** trigger as a second trigger.
   - A **Last Run Result of `0x41306`** means the last run was terminated
     (shutdown, the "stop the task after 3 days" setting, or someone clicking
     End). If **Last Run Time** is days old, the trigger isn't firing at all.

   Use the full "Create Task" dialog (a plain "Create Basic Task" can't set
   restart-on-crash):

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
        nobody's logged into Windows). **Exception:** if this PC has no
        Windows password, choose "Run only when user is logged on" instead
        and use an **At log on** trigger in step 4 (see the pitfalls above).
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
   thing. `pm2` (`pm2 start dist/index.js --name voluson-relay`, then `pm2
   save` + a startup hook) also works on Linux/Mac; on Windows it can't
   start itself at boot without an extra wrapper (`pm2 startup` isn't
   supported there), so NSSM (Option A) is the simpler choice.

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
  --version` works from a plain terminal, then restart the relay. If the
  relay runs as a Windows service (Option A), the folder must be on the
  **System** PATH, not just your user PATH.
- **`storescp` fails with "TCP Initialization Error: The operation completed
  successfully" (exit code 1), repeating in `relay.log`** — despite the
  wording, this means port 11112 is already in use, usually by a leftover
  `storescp.exe` from an earlier run, or by a second copy of the relay. Run
  `netstat -ano | findstr :11112` to get the PID holding the port, then
  `Get-Process -Id <PID>` to see what it is, and `Stop-Process -Id <PID>
  -Force` to stop it. Then restart the relay.
- **The relay doesn't start by itself after the PC is powered on** — check
  which start-up option you're using (see step 6). Quick test: restart the
  PC, wait 2 minutes without opening anything, then look in Task Manager →
  Details for `storescp.exe` and `node.exe`. If they're missing with Task
  Scheduler, see the pitfalls listed under Option C (blank-password
  accounts, Fast Startup, `0x41306`), or switch to Option A.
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


## Zakatech EMR Cloud (multi-hospital) mode

Cloud hospitals do not use a staff login for the relay. The hospital administrator opens **Scanner relay** in Zakatech EMR Cloud,
creates a relay key for this PC and copies it once. Then set, in `.env`:

```
EMR_MODE=cloud
CLOUD_INGEST_URL=https://<your-cloud-address>/api/cloud/imaging/ingest
CLOUD_DEVICE_KEY=zkd_...   # shown once; revoke it in Scanner relay if the PC is lost
```

Each received scan is sent over HTTPS (up to 25 MB per file). Images are matched automatically when the scan's
accession number is the request's IMG- number, or when the patient ID on the scan is the hospital number of a patient with
exactly one open paid imaging request. Otherwise they wait in the radiologist's "Unmatched images" list. Failed uploads stay
in `INCOMING_DIR` and are retried every 5 minutes. A file already received is not stored twice.
