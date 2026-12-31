/**
 * Host half of dsh-next-auto-update.
 *
 * The browser half only asks the desktop shell to *download* a DSH NEXT update.
 * This half watches the shell's download directory and then installs the package
 * itself, through `scripts/desktop-install.ps1`, started detached: DSH NEXT's own
 * install step cannot replace the folder while Chrome's chrome-bridge
 * native-messaging host runs `DSH NEXT.exe` from inside it (Win32 error 5), and
 * Chrome recreates that host within seconds. The wrapper takes the launcher out of
 * service, ends the app, installs, restores the launcher and reopens the app.
 *
 * The watcher ignores downloads older than this process, so a failed attempt never
 * fires again on the next start; the panel's own rules decide when a download
 * happens at all.
 */

import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Package root: this module sits beside `cordis.patch.yml` and `scripts/`. */
const packageDir = dirname(fileURLToPath(import.meta.url))

/** How often the download directory is scanned. */
const POLL_INTERVAL_MS = 2000

/** A file smaller than this is not a finished 350 MB installer. */
const MIN_INSTALLER_BYTES = 50 * 1024 * 1024

/**
 * Locate the newest finished installer in the desktop shell's download directory.
 * @param updatesDir - the directory containing per-download subfolders.
 * @param notBefore - ignore files older than this timestamp.
 * @returns the absolute installer path, or undefined.
 */
function findShellInstaller(updatesDir, notBefore = 0) {
  if (!existsSync(updatesDir)) return undefined
  let best
  for (const entry of readdirSync(updatesDir, { withFileTypes: true })) {
    const directory = entry.isDirectory() ? join(updatesDir, entry.name) : updatesDir
    let names
    try { names = readdirSync(directory) } catch { continue }
    for (const name of names) {
      if (!/^DSH-.*\.exe$/iu.test(name) || !/windows/iu.test(name)) continue
      const path = join(directory, name)
      try {
        const stats = statSync(path)
        if (!stats.isFile() || stats.size < MIN_INSTALLER_BYTES || stats.mtimeMs < notBefore) continue
        if (best === undefined || stats.mtimeMs > best.mtimeMs) best = { path, mtimeMs: stats.mtimeMs }
      } catch { }
    }
  }
  return best === undefined ? undefined : best.path
}
/**
 * Where the sign-in launcher is written: a fixed local directory, never the plugin
 * directory, because that one can live on a removable drive and a Run entry pointing
 * there would fail whenever the drive is absent.
 */
function launcherDir() {
  const base = process.env.LOCALAPPDATA ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Local')
  return join(base, 'dsh-next-auto-update')
}

/**
 * Write a self-contained copy of the silent launcher and point it at this app, so the
 * Run entry never depends on the plugin directory. It is rewritten on every enable, so
 * a moved installation or a newer launcher is always what the entry runs.
 * @param executable - the app path the launcher should start.
 * @param log - the operation log writer.
 * @returns the VBS path the Run entry runs.
 */
function ensureLauncher(executable, silent, log) {
  const dir = launcherDir()
  const vbs = join(dir, 'start-silent.vbs')
  const ps1 = join(dir, 'start-silent.ps1')
  mkdirSync(dir, { recursive: true })
  const scriptSource = join(packageDir, 'scripts', 'start-silent.ps1')
  const scriptText = readFileSync(scriptSource, 'utf8')
    .replace(/\[string\] \$AppDir = '[^']*'/u, `[string] $AppDir = '${dirname(executable).replace(/'/gu, "''")}'`)
  writeFileSync(ps1, scriptText, 'utf8')
  const vbsText = [
    "' Start DSH NEXT minimized. Written by dsh-next-auto-update.",
    "' The Run entry points here, not into the plugin directory, so a plugin kept on a",
    "' removable drive cannot break start at sign-in.",
    'Option Explicit',
    'Dim shell, fso, here, command',
    'Set shell = CreateObject("WScript.Shell")',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'here = fso.GetParentFolderName(WScript.ScriptFullName)',
    'command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & fso.BuildPath(here, "start-silent.ps1") & """ -Minimize ' + (silent ? '1' : '0') + '"',
    'shell.Run command, 0, False',
    '',
  ].join('\r\n')
  writeFileSync(vbs, vbsText, 'utf8')
  log(`launcher written: ${vbs}`)
  return vbs
}

/** Remembers the switch state, so a Run entry that disappears can be put back. */
const AUTOSTART_INTENT_NAME = 'autostart.json'

/** The per-user Run key and value name that start DSH NEXT at sign-in. */
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const RUN_VALUE = 'DSH NEXT'

/** Absolute path of the intent file described by {@link AUTOSTART_INTENT_NAME}. */
const AUTOSTART_INTENT = join(launcherDir(), AUTOSTART_INTENT_NAME)


/** The loopback route the page calls for start-at-sign-in. */
const AUTOSTART_PATH = '/auto-update/autostart'

/** The loopback route the page calls for DSH NEXT update notes. */
const ANNOUNCEMENT_PATH = '/auto-update/announcement'
const INSTALL_PATH = '/auto-update/install'

/** Launchers the wrapper may have disabled when it was killed mid-install. */
const LAUNCHER_CANDIDATES = [
  join(process.env.USERPROFILE ?? '', '.dsh', 'chrome-bridge', 'host', 'run.bat'),
]

const SUFFIX = '.dsh-auto-update-disabled'

/**
 * Put back a launcher a killed run left disabled, so chrome-bridge keeps working.
 * @param log - the operation log writer.
 */
function restoreLaunchers(log) {
  for (const launcher of LAUNCHER_CANDIDATES) {
    const backup = `${launcher}${SUFFIX}`
    try {
      if (existsSync(backup) && !existsSync(launcher)) {
        renameSync(backup, launcher)
        log(`restored launcher left disabled by an earlier run: ${launcher}`)
      }
    } catch (error) {
      log(`could not restore launcher ${launcher}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

/**
 * Run `reg.exe` quietly and return its exit status and output.
 * @param args - command arguments.
 * @returns the finished process, or undefined when it could not start.
 */
function reg(args) {
  try {
    return spawnSync('reg.exe', args, { windowsHide: true, encoding: 'utf8' })
  } catch {
    return undefined
  }
}

/**
 * Whether the per-user Run key currently starts DSH NEXT, and how.
 * @param executable - the path a start-at-sign-in entry would carry.
 * @returns the state the page renders.
 */
function readAutostart(executable) {
  if (process.platform !== 'win32') return { supported: false, enabled: false }
  const launcher = join(launcherDir(), 'start-silent.vbs')
  const copy = startupFolderPath()
  const enabled = existsSync(copy)
  let silent = true
  if (enabled) {
    try { silent = /-Minimize\s+1/u.test(readFileSync(copy, 'utf8')) } catch { silent = true }
  }
  return {
    supported: true,
    enabled,
    silent,
    command: enabled ? 'wscript.exe "' + launcher + '"' : null,
    executable,
    expected: '"' + executable + '"',
    silentLauncher: launcher,
    startupPath: copy,
  }
}

/**
 * Add or remove the per-user start-at-sign-in entry.
 * @param enabled - whether DSH NEXT should start when the user signs in.
 * @param silent - whether it should start without showing its window.
 * @param executable - the path to register when not silent.
 * @param launcher - the hidden-launcher script to register when silent.
 * @returns whether the registry accepted the change.
 */
/**
 * Record what the switch asked for, so the Host can restore the Run entry if something
 * removes it between launches.
 * @param enabled - whether start at sign-in is wanted.
 * @param silent - whether the silent launcher was chosen.
 */
function rememberAutostartIntent(enabled, silent) {
  try {
    mkdirSync(launcherDir(), { recursive: true })
    writeFileSync(AUTOSTART_INTENT, JSON.stringify({ enabled, silent }), 'utf8')
  } catch {
    // Losing the record only costs the self-heal, never the switch itself.
  }
}

/** The remembered switch state, or undefined when nothing was recorded. */
function readAutostartIntent() {
  try {
    const parsed = JSON.parse(readFileSync(AUTOSTART_INTENT, 'utf8'))
    if (parsed !== null && typeof parsed === 'object' && typeof parsed.enabled === 'boolean') {
      return { enabled: parsed.enabled, silent: parsed.silent === true }
    }
  } catch {
    // No record yet.
  }
  return undefined
}

/** The Startup folder entry used as a second, independent sign-in path. */
function startupFolderPath() {
  const appData = process.env.APPDATA ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Roaming')
  return join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'dsh-next-autostart.vbs')
}

/**
 * Put the same launcher into the Startup folder, so a Run entry removed by a cleanup
 * tool or a policy is not the only thing standing between a sign-in and DSH NEXT. The
 * launcher is idempotent, so both paths firing together start one instance.
 * @param launcher - the generated VBS to copy.
 * @param log - the operation log writer.
 * @returns whether the copy exists afterwards.
 */
function ensureStartupCopy(launcher, silent, log) {
  const target = startupFolderPath()
  // The Startup copy lives in another directory, so it must name the launcher script
  // absolutely; resolving it relative to itself pointed at a file that is not there and
  // PowerShell then failed without writing anything.
  const ps1 = launcher.replace(/\.vbs$/u, '.ps1')
  const text = [
    "' Start DSH NEXT at sign-in. Written by dsh-next-auto-update.",
    'Option Explicit',
    'Dim shell, command',
    'Set shell = CreateObject("WScript.Shell")',
    'command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""' + ps1 + '"" -Minimize ' + (silent ? '1' : '0') + '"',
    'shell.Run command, 0, False',
    '',
  ].join('\r\n')
  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text, 'utf8')
    return true
  } catch (error) {
    log('could not write the Startup folder copy: ' + (error instanceof Error ? error.message : String(error)))
    return false
  }
}

/** Remove the Startup folder copy; a missing file is the state asked for. */
function removeStartupCopy() {
  try {
    rmSync(startupFolderPath(), { force: true })
  } catch {
    // Nothing to remove.
  }
}

function setAutostart(enabled, silent, executable, log) {
  if (process.platform !== 'win32') return { ok: false, reason: 'unsupported-platform' }
  let result
  if (!enabled) {
    removeStartupCopy()
    // One entry only: drop a Run value an earlier build wrote.
    reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f'])
    rememberAutostartIntent(false, false)
    return { ok: true, changed: true }
  }
  let launcher
  try {
    launcher = ensureLauncher(executable, silent, log)
  } catch (error) {
    return { ok: false, reason: `launcher-write: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (!ensureStartupCopy(launcher, silent, log)) return { ok: false, reason: 'startup-copy' }
  reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f'])
  rememberAutostartIntent(true, silent)
  return { ok: true, changed: true }
}

/**
 * Read a small JSON request body.
 * @param req - the incoming request.
 * @returns the parsed object, or undefined when it is not JSON.
 */
async function readJsonBody(req) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 4096) return undefined
  }
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

/**
 * Decide whether a plugin route request may proceed. Current WebServers admit a
 * required route before dispatch and pass the selected Peer in, so prefer that proof
 * and do not repeat admission here: calling `admit()` through this plugin's injected
 * context reaches the nested authentication service without an inject declaration
 * and throws. Older WebServers pass no Peer; there the older Connection entry points
 * answer, and the header only the desktop shell adds remains the last proof, because
 * a browser cannot set it on a cross-origin request without a preflight these routes
 * refuse.
 * @param label - route name used in log lines.
 * @param req - the incoming request.
 * @param peer - the Peer the WebServer admitted, when it passes one.
 * @param getConnection - reads the Connection service captured at inject time.
 * @param log - the operation log writer.
 * @returns the refusal to send, or undefined when the request may proceed.
 */
function connectionAdmission(label, req, peer, getConnection, log) {
  const shellHeader = typeof req.headers['x-dsh-desktop-renderer'] === 'string'
  let admitted = peer !== undefined && peer !== null
  let rejection
  if (!admitted) {
    const connection = getConnection()
    if (connection !== undefined) {
      try {
        if (typeof connection.admit === 'function') {
          const admission = connection.admit({ headers: req.headers })
          if (admission !== null && typeof admission === 'object' && admission.rejection !== undefined) {
            rejection = admission.rejection
          } else {
            admitted = true
          }
        } else if (typeof connection.requestRejection === 'function') {
          rejection = connection.requestRejection({ headers: req.headers })
          admitted = rejection === undefined
        }
      } catch (error) {
        // A failed admission probe is not an admission: fall through to the shell
        // header check below instead of failing the request outright.
        log(`${label} ${req.method} admission probe failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  if (rejection !== undefined) return { status: rejection, reason: `admission-${rejection}` }
  if (!admitted && !shellHeader) return { status: 403, reason: 'not-admitted' }
  return undefined
}

/** Decode the HTML and XML entities a release feed can carry. */
function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/giu, (match, hex) => {
      const code = parseInt(hex, 16)
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    })
    .replace(/&#(\d+);/gu, (match, decimal) => {
      const code = parseInt(decimal, 10)
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    })
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;|&apos;/gu, "'")
    .replace(/&amp;/gu, '&')
}

/**
 * Find one version's entry in the releases Atom feed.
 * @param xml - the feed document.
 * @param bare - the bare version, e.g. `2.0.28-next`.
 * @returns the entry's tag, body and page, or undefined.
 */
function announcementFromAtom(xml, bare) {
  const normalize = value => value.trim().replace(/^v/iu, '').toLowerCase()
  let latestFormal
  for (const entry of xml.split('<entry>').slice(1)) {
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/u.exec(entry)
    const versionMatch = titleMatch === null ? null : /v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?)/u.exec(decodeEntities(titleMatch[1]))
    const contentMatch = /<content[^>]*>([\s\S]*?)<\/content>/u.exec(entry)
    if (versionMatch === null || contentMatch === null) continue
    const body = decodeEntities(contentMatch[1])
    const plain = body.replace(/<[^>]*>/gu, '').trim()
    // Tag-only releases carry an automatic "Merge pull request #..." line.
    if (/^Merge pull request #\d+/iu.test(plain) && !plain.includes('\n')) continue
    if (plain.length < 80) continue
    const linkMatch = /<link[^>]*href="([^"]+)"/u.exec(entry)
    const found = {
      found: true,
      tagName: versionMatch[0],
      body,
      htmlUrl: linkMatch !== null ? decodeEntities(linkMatch[1]) : '',
    }
    // The feed is newest first: keep the first real announcement as the fallback.
    latestFormal ??= found
    if (normalize(versionMatch[0]) === normalize(bare)) return found
  }
  return latestFormal
}

/**
 * Fetch one DSH NEXT version's published notes. Server-side on purpose: the page
 * runs in a browser context where the feed carries no CORS grant and the GitHub API
 * is rate-limited per shared address, while the Host can use the feed directly.
 * @param bare - the bare version, e.g. `2.0.28-next`.
 * @returns the announcement, or `{ found: false }` when no release matches.
 */
async function fetchAnnouncement(bare) {
  const normalize = value => value.trim().replace(/^v/iu, '').toLowerCase()
  let httpFailure
  for (const tag of [`v${bare}`, bare]) {
    try {
      const response = await fetch(`https://api.github.com/repos/anywhere-labs/dsh-desktop/releases/tags/${encodeURIComponent(tag)}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-next-auto-update' },
        signal: AbortSignal.timeout(15000),
      })
      if (response.status === 404) continue
      if (!response.ok) {
        httpFailure = new Error(`GitHub ${response.status}`)
        continue
      }
      const data = await response.json().catch(() => undefined)
      if (data !== undefined && data !== null && typeof data.tag_name === 'string'
        && normalize(data.tag_name) === normalize(bare) && typeof data.body === 'string' && data.body.trim() !== '') {
        return {
          found: true,
          tagName: data.tag_name,
          body: data.body,
          htmlUrl: typeof data.html_url === 'string' ? data.html_url : '',
        }
      }
    } catch (error) {
      httpFailure ??= error instanceof Error ? error : new Error(String(error))
    }
  }
  try {
    const response = await fetch('https://github.com/anywhere-labs/dsh-desktop/releases.atom', {
      headers: { 'User-Agent': 'dsh-next-auto-update' },
      signal: AbortSignal.timeout(15000),
    })
    if (response.ok) {
      const found = announcementFromAtom(await response.text(), bare)
      if (found !== undefined) return found
    } else if (response.status !== 404) {
      httpFailure = new Error(`GitHub ${response.status}`)
    }
  } catch (error) {
    httpFailure ??= error instanceof Error ? error : new Error(String(error))
  }
  if (httpFailure !== undefined) throw httpFailure
  return { found: false }
}

/**
 * Expose the start-at-sign-in state to the page through one loopback route. The
 * route needs no secret of its own: the Host answers plugin routes only for an
 * authenticated Peer, so an unauthenticated caller never reaches this handler.
 * @param ctx - the Host plugin context that carries `webServer`.
 * @param executable - the app path to register.
 * @param log - the operation log writer.
 */
function exposeAutostart(ctx, getConnection, executable, log) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: AUTOSTART_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      const send = (status, body) => {
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        })
        res.end(JSON.stringify(body))
      }
      const denied = connectionAdmission('autostart', req, peer, getConnection, log)
      if (denied !== undefined) {
        log(`autostart ${req.method} refused: ${denied.reason}`)
        send(denied.status, { ok: false, reason: denied.reason })
        return
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        send(200, { ok: true, ...readAutostart(executable) })
        return
      }
      if (req.method !== 'POST') {
        send(405, { ok: false, reason: 'method' })
        return
      }
      const body = await readJsonBody(req)
      if (body === undefined || typeof body.enabled !== 'boolean' || (body.silent !== undefined && typeof body.silent !== 'boolean')) {
        send(400, { ok: false, reason: 'body' })
        return
      }
      const applied = setAutostart(body.enabled, body.silent === true, executable, log)
      log(`autostart ${body.enabled ? 'enabled' : 'disabled'}: ${applied.ok ? 'ok' : applied.reason}`)
      send(applied.ok ? 200 : 500, { ok: applied.ok, ...(applied.ok ? {} : { reason: applied.reason }), ...readAutostart(executable) })
    },
  }), 'auto-update: autostart route')

}

/**
 * Start the plugin's detached install wrapper against the shell's downloaded
 * package. DSH's own install step fails with Win32 error 5 while helper
 * executables under the install folder are running; the wrapper ends them first.
 * @param ctx - the Host plugin context that carries `webServer`.
 * @param getConnection - reads the Connection service captured at inject time.
 * @param scriptPath - `scripts/desktop-install.ps1`.
 * @param appDir - the installation directory.
 * @param logPath - the wrapper log path.
 * @param log - the operation log writer.
 */
function exposeInstallRoute(ctx, getConnection, scriptPath, appDir, logPath, log) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: INSTALL_PATH,
    auth: 'required',
    handler: (req, res, peer) => {
      const send = (status, body) => {
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        })
        res.end(JSON.stringify(body))
      }
      const denied = connectionAdmission('install', req, peer, getConnection, log)
      if (denied !== undefined) {
        log(`install ${req.method} refused: ${denied.reason}`)
        send(denied.status, { ok: false, reason: denied.reason })
        return
      }
      if (req.method !== 'POST') { send(405, { ok: false, reason: 'method' }); return }
      const temp = process.env.TEMP ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Local', 'Temp')
      const dirs = [
        join(temp, 'dsh-desktop-next-updates'),
        join(process.env.LOCALAPPDATA ?? '', 'Temp', 'dsh-desktop-next-updates'),
      ]
      let installer
      for (const dir of dirs) {
        installer = findShellInstaller(dir, Date.now() - 2 * 24 * 60 * 60 * 1000)
        if (installer !== undefined) break
      }
      if (installer === undefined) { send(404, { ok: false, reason: 'installer-not-found' }); return }
      try {
        spawnInstall(installer, appDir, scriptPath, logPath, log)
        log(`install route launched wrapper for ${installer}`)
        send(200, { ok: true, installer })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log(`install route failed: ${message}`)
        send(500, { ok: false, reason: message })
      }
    },
  }), 'auto-update: install route')
}

/**
 * Expose DSH NEXT update notes through a loopback route, fetched Host-side because
 * the page cannot read the release feed across origins and the GitHub API is
 * rate-limited per shared address.
 * @param ctx - the Host plugin context that carries `webServer`.
 * @param getConnection - reads the Connection service captured at inject time.
 * @param log - the operation log writer.
 */
function exposeAnnouncementRoute(ctx, getConnection, log) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ANNOUNCEMENT_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      const send = (status, body) => {
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        })
        res.end(JSON.stringify(body))
      }
      const denied = connectionAdmission('announcement', req, peer, getConnection, log)
      if (denied !== undefined) {
        log(`announcement ${req.method} refused: ${denied.reason}`)
        send(denied.status, { ok: false, reason: denied.reason })
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        send(405, { ok: false, reason: 'method' })
        return
      }
      let version = ''
      try {
        version = new URL(req.url ?? '', 'http://127.0.0.1').searchParams.get('version') ?? ''
      } catch {
        version = ''
      }
      const bare = version.trim().replace(/^v/iu, '')
      if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?$/u.test(bare)) {
        send(400, { ok: false, reason: 'version' })
        return
      }
      try {
        const found = await fetchAnnouncement(bare)
        if (!found.found) {
          send(404, { ok: false, reason: 'announcement-not-found' })
          return
        }
        send(200, { ok: true, found: true, version: found.tagName.replace(/^v/iu, ''), tagName: found.tagName, body: found.body, htmlUrl: found.htmlUrl })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        log(`announcement fetch failed for ${bare}: ${message}`)
        send(502, { ok: false, reason: message })
      }
    },
  }), 'auto-update: announcement route')
}

/**
 * The newest finished installer below the shell's download directory, if it was
 * written after this process started.
 * @param updatesDir - `<home>/electron-user-data/next-updates`.
 * @param notBefore - epoch milliseconds; older files belong to earlier runs.
 * @param stable - per-path size seen by the previous scans, so a file that is
 *   still being written is not mistaken for a finished download.
 * @param settled - how many consecutive scans must report the same size.
 * @returns the absolute installer path, or undefined.
 */
function findFreshInstaller(updatesDir, notBefore, stable, settled) {
  if (!existsSync(updatesDir)) return undefined
  let best
  for (const entry of readdirSync(updatesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const directory = join(updatesDir, entry.name)
    let names
    try {
      names = readdirSync(directory)
    } catch {
      continue
    }
    for (const name of names) {
      if (!/^DSH-.*\.exe$/iu.test(name) || !/windows/iu.test(name)) continue
      const path = join(directory, name)
      try {
        const stats = statSync(path)
        if (!stats.isFile() || stats.size < MIN_INSTALLER_BYTES) continue
        if (stats.mtimeMs < notBefore) continue
        const previous = stable.get(path)
        if (previous !== undefined && previous.size === stats.size) {
          stable.set(path, { size: stats.size, count: previous.count + 1 })
        } else {
          stable.set(path, { size: stats.size, count: 1 })
        }
        const seen = stable.get(path)
        if (seen === undefined || seen.count < settled) continue
        if (best === undefined || stats.mtimeMs > best.mtimeMs) best = { path, mtimeMs: stats.mtimeMs }
      } catch {
        // A file that disappears mid-scan is simply not a candidate.
      }
    }
  }
  return best === undefined ? undefined : best.path
}

/**
 * The PowerShell executable to start the wrapper with. The Host's own `PATH` is
 * not guaranteed to name one, and a failed spawn would otherwise be silent.
 * @returns an absolute path when one exists, else the bare command name.
 */
function powershellPath() {
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
  const candidates = [
    join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return 'powershell.exe'
}

/**
 * Start the install wrapper outside this process tree, so it survives the app the
 * wrapper has to close.
 * @param installerPath - the downloaded package to install.
 * @param appDir - the DSH NEXT installation directory.
 * @param scriptPath - `scripts/desktop-install.ps1`.
 * @param logPath - the file the wrapper appends to.
 * @param log - the operation log writer.
 */
function spawnInstall(installerPath, appDir, scriptPath, logPath, log) {
  // Write a standalone launcher script instead of passing a long quoted
  // command to powershell -Command: nested quotes and the Host environment
  // made the -Command form silently fail to start the wrapper.
  const psQuote = value => String(value).replace(/'/gu, "''")
  const launcherPath = join(launcherDir(), 'run-install.ps1')
  // Keep the installation directory out of the wrapper's command line: the
  // installer's lock check reports any process whose command line mentions the
  // install folder, so pass the paths through a JSON file in launcherDir instead.
  const launcherText = [
    '# Start the detached desktop install wrapper. Written by dsh-next-auto-update.',
    '# The outer spawn ends with this host; the wrapper runs detached.',
    "$ErrorActionPreference = 'Stop'",
    `$launcherHome = '${psQuote(launcherDir())}'`,
    "$argsPath = Join-Path $launcherHome 'install-args.json'",
    `$argsJson = @{ InstallerPath = '${psQuote(installerPath)}'; AppDir = '${psQuote(appDir)}'; LogPath = '${psQuote(logPath)}' } | ConvertTo-Json -Compress`,
    'Set-Content -LiteralPath $argsPath -Value $argsJson -Encoding UTF8',
    `$inner = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${psQuote(scriptPath)}" -ConfigPath "' + $argsPath + '"'`,
    "$created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $inner; CurrentDirectory = (Join-Path $env:SystemRoot 'System32') }",
    `$line = (Get-Date).ToString('o') + ' [host] launcher: ReturnValue=' + $created.ReturnValue + ' ProcessId=' + $created.ProcessId`,
    `Add-Content -LiteralPath '${psQuote(logPath)}' -Value $line`,
  ].join('\r\n') + '\r\n'
  mkdirSync(launcherDir(), { recursive: true })
  writeFileSync(launcherPath, launcherText, 'utf8')
  const child = spawn(powershellPath(), [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', launcherPath,
  ], {
    // detached: true makes powershell fail silently in this Host environment;
    // the wrapper itself is created through Win32_Process.Create, so it is
    // already independent of this process and of the Host.
    stdio: 'ignore',
    windowsHide: true,
  })
  child.on('error', (error) => {
    log(`install launcher could not start: ${error instanceof Error ? error.message : String(error)}`)
  })
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) log(`install launcher exited with code ${code}`)
  })
  child.unref()
  log(`install launcher spawned: pid ${child.pid ?? 'unknown'}; script ${launcherPath}`)
}

/**
 * Locate the DSH NEXT installation directory, or undefined when this is not the
 * packaged desktop app. The Host's own `DSH_INSTALL_DIR` is not guaranteed, so the
 * executable's neighbourhood is searched as well.
 * @returns the directory holding `DSH NEXT.exe` and `resources/app.asar`.
 */
function findAppDir() {
  const candidates = []
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir === 'string' && installDir.length > 0) candidates.push(dirname(dirname(installDir)))
  let directory = dirname(process.execPath)
  for (let depth = 0; depth < 5; depth += 1) {
    candidates.push(directory)
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'DSH NEXT.exe')) || existsSync(join(candidate, 'resources', 'app.asar'))) return candidate
  }
  return undefined
}

/**
 * Watch for a downloaded update and install it once.
 * @param ctx - the Host plugin context.
 */
export function apply(ctx) {
  const home = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? '', '.dsh')
  const logDir = join(home, 'logs')
  const logPath = join(logDir, 'next-auto-update-install.log')

  const log = (message) => {
    try {
      mkdirSync(logDir, { recursive: true })
      appendFileSync(logPath, `${new Date().toISOString()} [host] ${message}\n`)
    } catch {
      // Diagnostics never decide whether an install runs.
    }
  }

  // Log first: a silent return here is undiagnosable from the outside.
  log('host half starting')
  const appDir = findAppDir()
  const scriptPath = join(packageDir, 'scripts', 'desktop-install.ps1')
  const desktopData = existsSync(join(home, 'electron-user-data'))
  log(`app dir: ${appDir ?? 'not found'}; desktop data: ${desktopData}; execPath: ${process.execPath}`)

  // Start at sign-in works on any Windows host, packaged app or not, so it is
  // registered before the installer watcher's own guards.
  const executable = appDir === undefined ? process.execPath : join(appDir, 'DSH NEXT.exe')

  // Connection is the Host's admission service. It is resolved through inject, which fires
  // when the service is mounted; ctx.get alone does not see it in every composition. The
  // route falls back to the desktop shell header while this is still undefined.
  let hostConnection
  ctx.inject(['connection'], (connectionCtx) => {
    hostConnection = connectionCtx.connection
    log('connection service: present')
  })
  ctx.inject(['webServer'], (webCtx) => {
    if (process.platform !== 'win32') {
      log(`platform ${process.platform}: start at sign-in is Windows-only`)
      return
    }
    exposeAutostart(webCtx, () => hostConnection, executable, log)
    exposeAnnouncementRoute(webCtx, () => hostConnection, log)
    exposeInstallRoute(webCtx, () => hostConnection, scriptPath, appDir, logPath, log)
    log('announcement route ready')
    // One entry lives in the Startup folder. A Run value an earlier build wrote is
    // removed, and a Startup copy that disappeared is restored from the switch record.
    const state = readAutostart(executable)
    const intent = readAutostartIntent()
    if (intent !== undefined && intent.enabled && !state.enabled) {
      const healed = setAutostart(true, intent.silent, executable, log)
      log('restored a missing start-at-sign-in entry: ' + (healed.ok ? 'ok' : healed.reason))
    } else if (intent !== undefined && !intent.enabled && state.enabled) {
      const cleared = setAutostart(false, false, executable, log)
      log('removed a start-at-sign-in entry the switch had turned off: ' + (cleared.ok ? 'ok' : cleared.reason))
    } else if (state.enabled) {
      // Refresh the launcher from the installed plugin scripts so a newer sign-in
      // fix is not stuck behind the copy written when the switch was first enabled.
      const silent = intent !== undefined ? intent.silent : state.silent
      try { ensureLauncher(executable, silent, log) } catch (error) {
        log('could not refresh the start-at-sign-in launcher: ' + (error instanceof Error ? error.message : String(error)))
      }
      // Enforced single entry: no Run value alongside the Startup copy.
      reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f'])
    }
    log('autostart route ready')
  })

  // The wrapper is PowerShell plus Win32_Process, and the folder lock it works
  // around is Windows-only; other platforms keep the shell's own install step.
  if (process.platform !== 'win32') {
    log(`platform ${process.platform}: installer watcher not started`)
    return
  }
  if (appDir === undefined || !desktopData) {
    log('not the packaged desktop app; installer watcher not started')
    return
  }
  const updatesDir = join(home, 'electron-user-data', 'next-updates')

  if (!existsSync(scriptPath)) {
    log(`install wrapper missing: ${scriptPath}`)
    return
  }

  restoreLaunchers(log)

  const startedAt = Date.now()
  let fired = false
  const stable = new Map()
  log(`watching ${updatesDir} for a new installer (app dir ${appDir})`)

  ctx.effect(() => {
    const timer = setInterval(() => {
      if (fired) return
      const installer = findFreshInstaller(updatesDir, startedAt, stable, 3)
      if (installer === undefined) return
      fired = true
      log(`installing ${installer}`)
      try {
        spawnInstall(installer, appDir, scriptPath, logPath, log)
      } catch (error) {
        fired = false
        log(`could not start the install wrapper: ${error instanceof Error ? error.message : String(error)}`)
      }
    }, POLL_INTERVAL_MS)
    return () => { clearInterval(timer) }
  }, 'auto-update: installer watcher')
}

