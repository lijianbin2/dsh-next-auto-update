# Changelog

Versions follow semantic versioning and are cut **only when the plugin is published to
the market, on an explicit instruction to publish** — not on every commit and not after
each fix. Between releases, work lands on `main` under the version already in
`package.json`, and one bump covers everything since the last release. The market index
reads this repository's commits, so the published version is simply what `main`
carries at that moment — no npm publish and no Git tag are involved.

## Unreleased (start at sign-in)

- **Start DSH NEXT when I sign in**: a switch in the panel writes or removes one
  per-user value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, with the
  state read back from the registry. The page calls a loopback route on the Host half
  with its own origin (`dsh-app://app/...`), which the desktop shell forwards to the
  Host with the credentials only it can add; the route answers CORS and `OPTIONS` for
  that origin and refuses every other one.
- **Start minimized to the taskbar**: the entry runs a launcher generated under
  `%LOCALAPPDATA%\dsh-next-auto-update`, never from the plugin directory, because a
  plugin kept on a removable drive would otherwise leave a Run entry pointing at a path
  that disappears with the drive. The launcher starts the app with no console window and
  minimizes its main window through `user32!ShowWindow` (`SW_MINIMIZE`) — the desktop app
  has no silent-start flag of its own — so nothing pops up but the taskbar button shows
  the app is running. It does nothing when the app already runs, and it only touches
  processes started from this installation.
- **Wait for the data directory**: before starting anything the launcher resolves the
  data directory DSH NEXT currently uses — the desktop app's recorded choice, then
  `DSH_DESKTOP_NEXT_HOME`, `DSH_HOME`, `~/.dsh` — and waits up to five minutes for it. A
  missing data directory makes DSH NEXT ask which one to use in a native dialog shown
  before any window, which no plugin can suppress; if the directory never appears, that
  launch is skipped quietly.
- Verified in the running app: both switches render and toggle, the state survives a
  reload, the Run value appears and disappears, the silent entry uses the generated
  launcher, the launcher reports `already running` instead of starting a second copy,
  the wait times out and skips, and a changed data directory is followed.
- **Not verified**: the sign-in launch itself at a real sign-in event, which cannot be simulated without
  signing out.

- The launcher checks for the data directory once a second instead of every three, so a
  drive that appears while it is waiting is picked up within about a second, and it logs
  how long the app took to put its window up so the remaining delay is attributable.

- The switch records what it asked for in `%LOCALAPPDATA%\dsh-next-auto-update\autostart.json`,
  and the Host half restores the Startup-folder copy that disappeared between launches.
  Without that, an entry removed by a cleanup tool or a registry edit left the switch
  looking enabled while nothing started at sign-in.

- The generated launcher passes `-Minimize` correctly again; an earlier edit dropped the
  closing quote, so Windows Script Host refused the file with "unterminated string
  constant". The generated file is now parse-checked with `cscript` before a release.
- Start at sign-in uses one entry: a copy of the launcher in the Startup folder. That
  copy names the launcher script by absolute path — it used to resolve the script
  relative to itself, which pointed into the Startup folder where no script exists, so
  Windows Script Host started PowerShell with a missing path and nothing launched. A `Run`
  value written by an earlier build is removed on every start, so the two never coexist,
  and a copy that disappears is restored from the switch record.

- The start-at-sign-in route refuses a state-changing request that carries no `Origin` at
  all, so a form post from another page cannot toggle it; reads stay open, since the
  desktop page itself calls the route from `dsh-app://app`.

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
