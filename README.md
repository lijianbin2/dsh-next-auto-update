# dsh-next-auto-update

A left-sidebar page for DeepSeek Harness (DSH) that keeps the harness current:
when DSH NEXT opens, it updates every registry-installed plugin, then updates
DSH NEXT itself — check, download the signed installer, and open it for a manual run.

![The Auto update page: app status, plugin rows, and preferences](assets/screenshots/panel.png)

| Plugin | Version moved | Status |
| --- | --- | --- |
| `@opencode2dsh/dsh-plugin` | 0.3.14 | up to date |
| `@michengai/dsh-skills-manager` | 1.4.12 → 1.5.0 | updated |
| `dsh-chrome-bridge` | 1.18.0 | up to date |

![Five installed registry plugins after a run: one updated, four already current](assets/screenshots/rows.png)

## What it does on launch

1. **Plugins.** Registry-installed plugins are updated through the plugin market's
   versioned API: a capability probe, then its summary of packages with updates, then
   one update operation per package polled to a terminal state. This is the path its
   own update button uses, so its compatibility checks, agent-drain waiting and rollback
   apply. When that API is absent, the pass falls back to the `pluginManager` Remote.
   Bundles DSH owns, such as `dshmarket`, and local or Git installs are left alone.
2. **DSH NEXT.** Inside the desktop window it drives the shell's own updater
   (`window.desktopNext.command`): `check-updates`, then `download-update`. When the
   download is ready, the plugin's Host half closes DSH NEXT and its supervisor
   processes, waits for the install folder to unlock, and opens the downloaded
   installer for you to complete by hand — no silent install. Portable and Linux builds have no in-app
   installer; their row offers the release page instead.

Two further rules guard the app half: a version the app already runs is never
offered again (the shell's comparison can otherwise offer the running release),
and a release whose install did not take effect is not retried automatically — the
panel keeps it visible with **Install again**.

### How the app update is installed

Windows refuses to replace the install folder while a process runs an executable
from inside it, so setup fails with "system error 5" unless DSH NEXT, its
Agents Anywhere supervisor and their helper processes are all ended first. Once
the shell finishes downloading, a standalone script ends those processes, waits
for the install folder to unlock, and opens the official installer in a normal
window for you to complete by hand — no silent `/S` install. The download stays
in the shell's own update directory; the plugin does not copy it elsewhere.

The panel's **Check now** runs the same pass at any time. Automatic checks run at
00:00, 08:00 and 16:00 local time; if the app opens after a point with no completed
check, it catches up immediately, and an interrupted pass resumes after 90 seconds.
Preferences and the last report live in the window's local storage, and two DSH
windows cannot run a pass at the same time.

## Start at sign-in

The page carries a **Start DSH NEXT when I sign in** switch. Turning it on registers
one per-user value under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`
(`DSH NEXT` = the app executable); turning it off removes it. Nothing is written
outside that key, no elevation is needed, and the switch shows the state read back
from the registry rather than a cached guess.

The page reaches the registry through the plugin's Host half: a loopback route
`/auto-update/autostart`, called with the page's own origin (`dsh-app://app/...`). The
desktop shell forwards such a request to the Host and adds the credentials only it can
add — a direct call to the loopback port carries none and is refused — and the route
also answers CORS and `OPTIONS` for that origin while refusing every other one. A build
whose Host half is not loaded answers nothing, and the switch then shows as unavailable.

The second switch, **Start minimized to the taskbar**, makes the entry run a launcher
written to `%LOCALAPPDATA%\dsh-next-auto-update\start-silent.vbs` instead of the
executable. It is regenerated on every enable, with this installation's path baked in,
so the entry never depends on where the plugin itself lives — a plugin kept on a
removable drive would otherwise break start at sign-in. The VBS starts the paired
`start-silent.ps1` with no console window, and that script launches the app and
minimizes its main window through `user32!ShowWindow` (`SW_MINIMIZE`), so no window
opens but the taskbar button stays visible as proof it started. It does nothing when the
app is already running, and it only ever touches processes started from this
installation. Before starting anything it waits up to five minutes for the
data directory DSH NEXT currently uses — resolved at run time from the desktop app's
recorded choice, then `DSH_DESKTOP_NEXT_HOME`, then `DSH_HOME`, then `~/.dsh` — because a
missing data directory makes DSH NEXT ask which one to use in a native dialog shown
before any window, a dialog no plugin can suppress. If the directory never appears, that
launch is skipped quietly. The desktop app has no silent-start flag of
its own, so this is a launcher-level hide: turning the switch off registers the
executable directly, which opens the window as a normal launch does.

Start at sign-in uses exactly one entry: a copy of the launcher in the Startup folder
(`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\dsh-next-autostart.vbs`). A
`Run` value written by an earlier build is removed whenever the app starts, so the two
never coexist. The switch keeps its own record in
`%LOCALAPPDATA%\dsh-next-auto-update\autostart.json`, and the Host half restores the copy
if it disappears between launches, so an entry removed by a cleanup tool, a policy or a
registry edit does not leave the switch silently dead.

Windows only. On other platforms the switch reports that start at sign-in is
unavailable.

## Preferences

- **Update installed plugins on launch**
- **Update DSH NEXT on launch**
- **Install app updates and restart automatically** — off means "check only"; the
  panel then offers a **Download and install** button. The switch controls the
  download, because whatever the shell downloads is what the plugin's Host half
  installs.
- **Start DSH NEXT when I sign in**
- **Start minimized to the taskbar** — only while the switch above is on
- **Include pre-release plugin versions**

## What it does not touch

- Bundles the installation ships itself are left alone by the fallback path; the
  market's own API, when present, is the only component that updates them.
- Packages installed from a local path or a pinned Git commit: they are listed as
  skipped, since no registry version applies.
- It never downloads a package from the internet: the desktop shell fetches the
  release, and only the official installer it produced is run.

## Install

From the Plugins page or the CLI:

```sh
dsh plugin add dsh-next-auto-update
```

Or **Plugins → Add plugin → local directory** and point it at a checkout of this
repository.

## Availability

The plugin half runs wherever the `pluginManager` Remote is available. The app
half needs the DSH NEXT desktop window, which exposes its updater to the page; in
an ordinary browser the card says so and only plugins are updated.

## 中文

左侧栏「自动更新」页：打开 DSH NEXT 时，先把所有从注册表安装的插件更新到最新兼容版本，
再更新 DSH NEXT 自身——检查、下载官方安装包并打开它，由你手动完成安装。插件逐个安装，行内显示
「正在核对版本 / 正在移除旧版本 / 正在安装新版本」；被 Host 回滚的失败会写明回滚到的版本。
「立即检查」可随时手动跑一次。自动检查按本地时间 00:00、08:00、16:00 三次进行；若应用在某个时间点之后才打开、而该时间点还没有成功检查过，就立刻补跑一次，跑完后排下一个时间点。中断的轮次 90 秒后续跑。

从注册表安装的插件走插件市场自身的更新 API（与「点击更新」按钮同一路径），API 不可用时回退到插件管理器；随安装包自带的官方插件（如 dshmarket）、本地路径或 Git 提交安装的插件不处理。自动安装仅在 Windows 上生效（包装脚本是 PowerShell + Win32_Process，且它绕过的目录占用是 Windows 特有的），其他平台由桌面端自行安装。应用更新始终走桌面端自带的更新器，本插件不自己下载或
运行安装包。便携版与 Linux 版没有应用内安装器，会改为打开发布页。


### Sidebar sessions

The **Always show all sessions in the sidebar** option keeps every workspace's
session list expanded. DSH stores each workspace's visible-session watermark in
React memory (starting at five, reset when the group tree unmounts), so the plugin
watches for the "show remaining sessions" button and expands it automatically
without patching the desktop app. Clicking **Collapse** pauses auto-expansion until
the preference is toggled again.

## License

MIT

## Versioning

**The version changes only when the plugin is published to the market, and only on an
explicit instruction to publish. The same instruction covers the market entry: no pull
request against the list is opened, reopened or updated without it.** Between releases, changes accumulate on `main`
under the version already in `package.json`: fixes, refactors, documentation and new
behaviour all land without a bump, and nothing is sent to the market on its own.

At a publish, one bump covers everything since the previous release, chosen by what the
batch contains:

| Content of the batch | Version |
| --- | --- |
| Fixes, copy, guards, logging, performance, refactors | **patch** (1.5.0 → 1.5.1) |
| Any new user-visible capability, new preference, new platform, changed behaviour users must notice | **minor** (1.5.x → 1.6.0) |
| Requires a newer DSH baseline, changes the install path incompatibly, drops a supported platform, renames a preference key | **major** (1.x → 2.0.0) |

The publish step is one command: `./scripts/release.ps1 -Bump patch|minor|major [-Notes ...]`
bumps `package.json`, folds the `CHANGELOG.md` section, commits, tags `vX.Y.Z`, pushes,
and waits for the workflow that actually publishes. The market entry is updated in the
same instruction if anything it states has changed.

### How publishing authenticates

`npm publish` needs a token or a one-time password, and a write token expires within
ninety days at best. This repository therefore publishes through
`.github/workflows/publish.yml` with **npm trusted publishing**: npm trusts
`lijianbin2/dsh-next-auto-update` + `publish.yml` over OIDC, so a tag push publishes with
no token, no one-time password and nothing to rotate. Each release also carries a signed
provenance statement, which a local publish cannot produce.

No token is kept on any machine, and `~/.npmrc` holds no credential.

A package must exist on npm before a trusted publisher can be attached to it, so the
**first** release of a new package needs one verification: either a throwaway token that
is deleted immediately after that publish, or a single security-key confirmation during
it. The trusted publisher is then attached with `npm trust github <package> --file
publish.yml --repo lijianbin2/<repository> --allow-publish`, and every later release of
that package is tokenless like this one.

Installing an update is a reinstall: this plugin deliberately does not update itself, so
a new version arrives through `dsh plugin add dsh-next-auto-update`.
