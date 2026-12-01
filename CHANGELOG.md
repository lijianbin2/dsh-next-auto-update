# Changelog

Versions follow semantic versioning and are cut **when a batch is published to the
market**, not on every commit: ordinary work lands on `main` with `package.json`
unchanged, and one bump covers everything since the last release. The market index
reads this repository's commits, so the published version is simply what `main`
carries at that moment — no npm publish and no Git tag are involved.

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
