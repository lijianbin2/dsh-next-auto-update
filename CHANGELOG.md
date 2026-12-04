# Changelog

Versions follow semantic versioning and are cut **when a batch is published to the
market**, not on every commit: ordinary work lands on `main` with `package.json`
unchanged, and one bump covers everything since the last release. The market index
reads this repository's commits, so the published version is simply what `main`
carries at that moment — no npm publish and no Git tag are involved.

## Unreleased (start at sign-in)

- **Start DSH NEXT when I sign in**: a switch in the panel writes or removes one
  per-user value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, with the
  state read back from the registry. The page reaches it through a loopback route on
  the Host half, which the Host answers only for an authenticated Peer. An earlier
  build injected a per-process token into the served page for this; the desktop window
  serves its own index, so that injection never ran there.
- **Start silently (tray only)**: with this switch on, the entry runs
  `scripts/start-silent.vbs`, which launches the app and hides its main window through
  `user32!ShowWindow` — the desktop app has no silent-start flag of its own — leaving
  only the tray icon. Off registers the executable directly.
- Verified so far, through the real module with a mock Host context: the registry
  add/query/delete round trip, both entry shapes (`wscript.exe` and the plain path),
  the route's token guard (403 without it), GET state, POST enable/disable, and a
  rejected malformed body.
- The page calls the route through its own origin (`dsh-app://app/...`), which the shell
  forwards to the Host with the desktop credentials it alone can add; a direct call to
  the loopback port carries no credentials and is refused. The route also answers CORS
  and `OPTIONS` for the shell origin and refuses every other origin.
- **Not yet verified**: the switches themselves in the running app, which needs a Host
  restart to load the new Host half, and the tray-only launch at sign-in.
## 1.4.2

- The installer watcher stays off non-Windows hosts instead of trying to start a
  launcher that cannot exist there, and logs the platform it saw.

## 1.4.1

- The install launcher starts with an absolute `powershell.exe` path and records its
  `Win32_Process.Create` result, because the Host process has no guaranteed `PATH`
  and a failed spawn used to be silent.

## 1.4.0

- The automatic-install switch now gates the *download*: with it off, the app half
  only checks and the panel offers an explicit **Download and install** button.
- The install wrapper asks the app to close before terminating it, so Electron
  flushes the session log.

## 1.3.1

- The desktop app is detected by files (`DSH NEXT.exe`, `resources/app.asar`,
  `electron-user-data`) rather than `DSH_INSTALL_DIR`, which the Host process does
  not reliably carry; the watcher logs its decision before any early return.

## 1.3.0

- DSH NEXT updates install without closing Chrome: the Host half watches the shell's
  download directory and runs `scripts/desktop-install.ps1`, which takes the
  chrome-bridge native-messaging launcher out of service, ends the app, installs
  silently, restores the launcher and reopens the app.
- `-DryRun` proves the launcher handling without closing the app.

## 1.2.0

- A version the app already runs is never reinstalled.
- A release whose install did not take effect is not retried automatically; the
  panel keeps it visible with **Install again** and the folder-lock hint.

## 1.1.0

- Renamed to `dsh-next-auto-update` and published as a standalone repository.

## 1.0.0

- First version: left-sidebar page that updates every registry-installed plugin on
  launch and drives the desktop shell's updater for DSH NEXT itself, with four
  preferences and the last report kept in the window's local storage.
