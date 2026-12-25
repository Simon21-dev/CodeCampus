# Secure exams

A secure contest needs two devices signed in to the same account:

| Device | What it runs | What it does |
|---|---|---|
| Laptop | **CodeCampus Secure** (`desktop/`) | Locks the laptop from sign-in until log-out |
| Phone | The page `/phone`, opened by scanning a QR code | Must stay on the exam screen, so it cannot be used for Google or AI apps |

The server decides whether a student may work. It refuses to show a problem, run code or accept a
submission unless it heard from both devices in the last 20 seconds and the exam is not locked.

## What a student does

1. Opens CodeCampus Secure. It asks them to close chat, remote-control, recording, browser and AI programs.
2. Signs in. The laptop is now locked.
3. Opens the contest, registers, and presses **Start secure exam** (from 15 minutes before the start).
4. Scans the QR code with the phone and signs in there.
5. Works. **Finish exam**, then **Log out**, releases both devices.

## What faculty do

* **Contests → New contest:** choose the batches, keep **Secure exam** ticked, set how many violations lock an exam.
* **Contests → Live exam monitor:** every student's state, devices and violations, with Unlock, Lock, End, Reopen and Unlink phone.
* **Contests → Marks to Excel:** marks and attendance, plus the full exam log.
* **Contests → Code similarity:** pairs of programs that look copied.
* **Login History:** login time, logout time, device and IP address of every sign-in.

Tables: `LoginActivity`, `ExamSession`, `ProctorEvent`.

## Setting it up

1. **Choose a key.** Run `openssl rand -hex 32` and put the result in `.env` as `SECURE_APP_KEY`.
2. **Give the server an address that phones can reach.** `localhost` only works on the same computer. In a
   classroom, use the server's address on the Wi-Fi, for example `http://192.168.1.20:8080`, and set it as
   `PUBLIC_URL` in `.env`. For real exams use a domain with HTTPS and set `COOKIE_SECURE=true`.
3. **Configure the app.** Unzip the Windows build and edit `codecampus.config.json` next to `CodeCampus Secure.exe`:

   ```json
   {
     "serverUrl": "http://192.168.1.20:8080",
     "appKey": "the same value as SECURE_APP_KEY",
     "allowedHosts": []
   }
   ```

   Put the college's sign-in host (for example `login.microsoftonline.com`) in `allowedHosts` if you use
   single sign-on. Some providers, Google among them, may refuse to sign in inside an embedded app.
4. Copy that folder to the lab computers.

Windows may warn that the program is from an unknown publisher, and antivirus may question `keylock.exe`,
because the build is not signed. For college-wide use, buy a code-signing certificate and sign both files.

### Building the app

```bash
cd desktop && npm install && npm run build:win
```

`bin/keylock.exe` is compiled from `native/keylock.c` with `npm run build:helper` (needs MinGW-w64).

## What is a violation

| Counts | Recorded only |
|---|---|
| Phone left the exam screen | Phone stopped responding (the exam pauses) |
| Another window came to the front | A blocked shortcut was pressed |
| Forbidden program started | App lost contact (the exam pauses) |
| Second screen connected | New sign-in to the same account (compare the device) |
| App closed and opened again, emergency exit | |

A blocked shortcut does not count because it did nothing. In a real emergency, **Ctrl+Alt+Shift+Q** closes the
app after a confirmation. It always works and is always recorded.

## What it cannot do

No software can make cheating impossible. Use it together with an invigilator.

* **A second phone, a friend, or paper** cannot be seen.
* **The phone is watched, not blocked.** A web page cannot stop someone leaving it; it can only notice at
  once, pause the laptop and record it. A partly pulled-down notification panel or a floating window may not be noticed.
* **Ctrl+Alt+Del** belongs to Windows and cannot be blocked. Anything opened from it is pushed behind the exam and recorded.
* **`appKey` is stored on the laptop.** It stops ordinary browsers and casual scripts. A skilled student with
  administrator rights could copy it or run the app in a virtual machine. College-owned lab computers with
  standard user accounts are much safer than students' own laptops.
* **Windows is the supported system.** On macOS and Linux the full-screen lock works, but the operating system's
  own shortcuts are not blocked in the same way.
