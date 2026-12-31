# Changelog

Versions follow semantic versioning and are cut **only when the plugin is published to
the market, on an explicit instruction to publish** 闂?not on every commit and not after
each fix. Between releases, work lands on `main` under the version already in
`package.json`, and one bump covers everything since the last release. The market index
reads this repository's commits, so the published version is simply what `main`
carries at that moment 闂?no npm publish and no Git tag are involved.

## Unreleased

- **Manual app install**: app updates download to the shell's own update directory,
  then a standalone script ends DSH NEXT and its supervisor/helper processes, waits for
  the install folder to unlock, and opens the installer window for you to complete by
  hand — no silent /S install. Update labels and docs to match.
- **Clean install shutdown**: before running Setup, the wrapper also ends the
  Agents Anywhere / meshcall-router / dsh-cua-windows supervisor family and verifies
  the install folder is free by probing DSH NEXT.exe and app.asar exclusively.
- **Hold DSH NEXT down during Setup**: a background supervisor can restart the
  app seconds after the install wrapper ends it, re-locking the install folder while
  Setup renames it (three "Stopped leftover processes" retries in one install). While
  Setup runs, suppress restarts by process name with taskkill, without opening any
  file under the install folder.
- **Install wrapper arguments**: expand `$argsPath` in the launcher's command
  line (single-quoted PowerShell strings do not interpolate variables), so the wrapper
  receives the real config path instead of a literal `$argsPath`.
- **Install wrapper arguments**: pass installer/app/log paths through
  `install-args.json` (`-ConfigPath`) instead of putting the installation directory
  in the wrapper's command line, which the installer's lock check reported as a
  referencing process.
- **Install wrapper CWD**: set the wrapper's `CurrentDirectory` to the System32
  directory rather than `$env:TEMP` (which can be empty in the Host environment),
  and log its actual working directory at start for diagnosis.
- **Windows PowerShell 5.1 compatibility**: replace the `??` operator in the
  install wrapper's working-directory change; the wrapper runs under Windows
  PowerShell 5.1, where `??` is a parse error that stopped it before it logged anything.
- **Install-folder lock by the wrapper itself**: the install wrapper inherited
  the Host's working directory (the install folder), which Windows refuses to rename.
  It now switches to the Windows directory at start, the launcher creates the wrapper
  with `CurrentDirectory = $env:TEMP`, and Setup runs hidden.
- **Detached install launcher**: drop `detached: true` from the launcher spawn;
  in this Host environment it made PowerShell fail silently before it could start
  the wrapper. The wrapper is already created independently via Win32_Process.Create.
- **Detached install launcher**: write a standalone `run-install.ps1` under
  the launcher directory and start it with `powershell -File`, replacing the long
  `-Command` string that silently failed to launch the install wrapper from the Host.
- **Reliable app installs**: the panel now asks the plugin's Host half to install
  downloaded updates through `POST /auto-update/install` instead of falling through to
  DSH's own installer, which fails with Win32 error 5 while helpers such as
  dsh-cua-windows.exe or meshcall-router.exe run from the install folder. The install
  wrapper ends every executable in that folder before running Setup.
## 1.6.6
- **Reconcile refused updates**: at the end of a market pass, any row left failed or
  deferred is checked against the market's installed version. A drain-queued operation
  that finished in the background while the request was refused now shows up to date
  instead of a false failure; genuine refusals keep the market's reason.
## 1.6.5
- **Preference labels**: the plugin and app toggle labels no longer say "on launch",
  matching the fixed eight-hour automatic check schedule.
- **Compact update notes**: the announcement preview is capped at 120 px instead of
  420 px, with the Expand all button offered for anything over 240 characters.
- **Market refusal diagnostics**: when the market rejects an update request,
  the panel re-checks the installed version first 閳?a drain-queued operation may already
  have completed in the background 閳?and otherwise shows the market's failure message,
  code or error instead of a generic refusal.
## 1.6.4
- **Market drain policy**: send `busyPolicy: 'drain'` on market update requests when
  the API advertises agent drain, and read `endpoints.updates`. Because a drain-queued
  operation still holds the market's single-operation slot, a 409 busy response is now
  retried every two seconds until that operation settles (up to 15 minutes) instead of
  skipping the package. The market's failure message is shown on the row.

- **Sign-in taskbar window**: when another start path launches DSH NEXT first with
  --next-background, DSH opens no window at all (tray only). The silent launcher now
  issues a second start without that flag to make the running instance open its window,
  then minimizes it so the taskbar button is visible. The Host half also refreshes the
  installed launcher copy on start so fixes are not stuck behind the copy written when
  the switch was first enabled.
## 1.6.3
- **Fixed schedule loop**: the scheduler read `finishedAt` from the top level of the
  stored record instead of `report.finishedAt`, so every run looked like a missed slot and
  rescheduled with zero delay, checking continuously. It now waits until the next
  00:00 / 08:00 / 16:00 point after a completed pass.
- **Placeholder release notes**: a tag-only release carrying GitHub's automatic
  "Merge pull request ..." line (or any very short body) falls back to the newest version
  with published notes, labelled with its version and a note that the installed version
  has no formal announcement yet. The fallback is resolved in the Host half (the browser
  hits GitHub 403 on the Atom feed), and the browser ignores 403 on its own fallback
  requests. The version target also follows the installed release when up to date, so
  stale announcements from an earlier check cannot linger.
- **Update notes after an upgrade**: when the installed DSH NEXT version changes,
  the panel discards the previous release's notes and loads the published notes for the
  version now installed, instead of keeping the old announcement on screen.
## 1.6.2
- **Fixed update schedule**: automatic checks run at 00:00, 08:00 and 16:00 local
  time. If the app opens after a point that has no completed run, it checks immediately;
  after each run the next point is scheduled. The panel's Check now is unchanged.
- **Plugin updates through the market API**: registry-installed plugins are now
  discovered and updated through the market's versioned same-origin API 闂?capability
  probe, update summary, one operation per package, polled to a terminal state. This is
  the same path the market's own update button uses, including its compatibility,
  agent-drain waiting and rollback. The pluginManager path remains as a fallback when
  the API is absent. dshmarket is excluded: DSH owns it and rejects update attempts.
- **Plugin failure reasons**: the manager reports failures through `error.code` and
  `error.diagnostic`, with no `message`, so the panel showed every one as "unknown".
  It now reads the code and explains the common ones.
- **Update notes**: when the shell offers a newer version, the panel fetches that
  version's published notes from the release page and shows them as plain text, with a
  link to the original. A button loads the installed version's notes on demand.

## 1.6.1
- **Launch timing**: removed the six-hour gate. The app now checks shortly after it
  opens, once per window session so a reload does not repeat it. One hour idle
  while it stays open (no input, or in the background) triggers one extra check,
  at most once an hour. The panel's Check now is unchanged.
- **Scheduled-task guard**: automatic runs (launch and idle) now check the schedule
  Remote first and defer when a task is executing or due within five minutes, so a
  plugin swap cannot remove a provider out from under a running task. A deferred
  launch retries in a minute instead of waiting for the idle cap.
- **Plugin failure reasons**: the manager reports failures through `error.code` and
  `error.diagnostic`, with no `message`, so the panel showed every one as "unknown".
  It now reads the code, explains the common ones (a bundle in use by a session, or
  a version the running DSH rejects) and keeps the diagnostic when one is supplied.

## 1.6.0
- **DSH NEXT update notes**: when the shell offers a newer version, the panel shows
  that version published notes in the app card as plain text, with a link to the
  original. A button loads the installed version notes on demand. The Host half
  fetches them server-side (the page cannot read the release feed across origins, and
  the GitHub API quota is shared per address), using the releases Atom feed when the
  API is rate-limited. Long notes show a taller preview with expand and collapse.

## 1.5.4
- **Plugin listing on current DSH builds**: `listBundles` now takes one options
  argument, so the panel passes `{}` and falls back to the argument-free call on
  builds that expect none, instead of failing the whole update pass.

## 1.5.3
- **App update check**: each run now asks the desktop shell to check again instead of
  trusting the settled snapshot its background poll left behind. The old "current"
  result could be hours old, so a release published after that poll stayed invisible
  in this panel until the user opened Settings and checked there.
- **Route access on newer DSH builds**: the start-at-sign-in route is registered with
  `auth: 'required'` and uses the Peer the WebServer already admitted, instead of
  repeating admission through this plugin injected context, where reaching the nested
  authentication service throws. Older builds that pass no Peer fall back to the
  Connection entry points they provide and to the desktop shell header. Failures now
  show their reason text instead of "[object Object]".

## 1.5.2

Fixes the byte order mark the release script wrote into package.json and CHANGELOG.md.
The desktop app parses package.json as strict JSON, so the mark made it skip the plugin
entirely and report it as not installed. The release script now writes UTF-8 without a
mark and refuses to commit if either file still starts with one.

## 1.5.1

Verifies publishing through GitHub Actions trusted publishing: the package now goes out
from the repository workflow with no token and no one-time password. The install
instructions use the npm package name, and the release script cuts a version and waits
for that workflow.

## 1.5.0

Published to npm as `dsh-next-auto-update@1.5.0`, so a storefront can show its version and
download figure and install it without a build.

- **Start DSH NEXT when I sign in**: a switch in the panel installs one entry 闂?a
  launcher in the Startup folder (`%APPDATA%\Microsoft\Windows\Start
  Menu\Programs\Startup\dsh-next-autostart.vbs`). It no longer writes a `Run` value; a
  value left by an earlier build is removed on every start, so the two never coexist.
  The switch records what it asked for in
  `%LOCALAPPDATA%\dsh-next-auto-update\autostart.json` and restores the entry if it
  disappears between launches.
- **Start minimized to the taskbar**: the launcher names this installation's executable
  and its own script by absolute path, starts the app with no console window and
  minimizes the main window through `user32!ShowWindow` (`SW_MINIMIZE`). Nothing pops up,
  and the taskbar button shows the app is running. It does nothing when the app already
  runs, and it only touches processes started from this installation. Turning the switch
  off starts the app with its window instead.
- **Wait for the data directory**: before starting anything the launcher resolves the
  data directory DSH NEXT currently uses 闂?the app's recorded choice, then
  `DSH_DESKTOP_NEXT_HOME`, `DSH_HOME`, `~/.dsh` 闂?and waits up to five minutes for it,
  checking once a second. A missing data directory makes DSH NEXT ask which one to use in
  a native dialog shown before any window, which no plugin can suppress; if the directory
  never appears, that launch is skipped quietly.
- **Route access**: the route is admitted by the Host's own Connection checks
  (`ctx.connection.requestRejection`), not by an Origin allowlist. An earlier build
  trusted `Origin: null`, which is exactly what a sandboxed iframe sends, so another page
  could have toggled the switch; that allowance is gone. Where a composition mounts no
  Connection service, the route accepts only the header the desktop shell adds, which a
  cross-origin page cannot set without a preflight the route refuses.
- Verified in the running app: the switches render and toggle and their state survives a
  reload; enabling writes the Startup-folder launcher with `-Minimize 1`, disabling
  removes it, and the `Run` value stays absent; the launcher parses under `cscript`,
  prints the expected command line, starts the app and minimizes it, and reports `already
  running` instead of starting a second copy; a boot with the drive absent waited, saw
  it appear and then started the app minimized.
- **Not verified**: the launch on a sign-in where the drive never appears, which needs a
  real sign-out to observe end to end.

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
