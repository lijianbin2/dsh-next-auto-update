# Changelog

Versions follow semantic versioning and are cut **only when the plugin is published to
the market, on an explicit instruction to publish** — not on every commit and not after
each fix. Between releases, work lands on `main` under the version already in
`package.json`, and one bump covers everything since the last release. The market index
reads this repository's commits, so the published version is simply what `main`
carries at that moment — no npm publish and no Git tag are involved.

## 1.5.3

- The launcher resolves the data directory **at run time** instead of carrying a path
  captured when the switch was turned on: it reads the desktop app's recorded choice,
  then `DSH_DESKTOP_NEXT_HOME`, then `DSH_HOME`, then `~/.dsh`. Moving the data directory
  no longer leaves the wait watching a stale path.
## 1.5.2

- The sign-in launcher waits up to five minutes for the data directory recorded by the
  desktop app before starting anything. With a removable drive absent, DSH NEXT would
  otherwise ask which data directory to use in a native dialog — shown before any window
  and impossible to suppress from a plugin — so the launcher simply does not start the
  app until the directory is back, and gives up quietly when it does not appear.
- The window-hiding loop only touches processes started from this installation; it used
  to match any process named `DSH NEXT`, so another build's window could be hidden.
## 1.5.1

- The sign-in launcher is written to `%LOCALAPPDATA%\dsh-next-auto-update` instead of
  being run from the plugin directory. A plugin kept on a removable drive left a Run
  entry pointing at a path that disappears with the drive, which would have broken
  start at sign-in exactly when it mattered.
- Already-written entries that point into the plugin directory are rewritten on the
  next start, and the launcher is regenerated on every enable so a moved installation
  still resolves.
## 1.5.0

- **Start DSH NEXT when I sign in**: a switch in the panel writes or removes one
  per-user value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, with the
  state read back from the registry. The page calls a loopback route on the Host half
  with its own origin (`dsh-app://app/...`), which the desktop shell forwards to the
  Host with the credentials only it can add; the route answers CORS and `OPTIONS` for
  that origin and refuses every other one.
- **Start silently (tray only)**: with this switch on, the entry runs
  `scripts/start-silent.vbs`, which launches the app and hides its main window through
  `user32!ShowWindow` — the desktop app has no silent-start flag of its own — leaving
  only the tray icon. Off registers the executable directly.
- Verified in the running app: both switches render and toggle, the state survives a
  reload, the Run value becomes `wscript.exe "...\start-silent.vbs"` when silent and
  the plain executable when not, turning it off removes the value, and the launcher
  reports `already running` instead of starting a second copy.
- **Not verified**: the hide itself at a real sign-in, which cannot be simulated
  without signing out.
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
