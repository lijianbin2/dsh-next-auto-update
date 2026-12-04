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
function ensureLauncher(executable, log) {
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
    `command = "powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & fso.BuildPath(here, "start-silent.ps1") & """"`,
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
  const result = reg(['query', RUN_KEY, '/v', RUN_VALUE])
  if (result === undefined) return { supported: false, enabled: false }
  const enabled = result.status === 0
  const match = enabled ? /REG_SZ\s+(.+)$/mu.exec(result.stdout ?? '') : null
  const command = match === null ? null : match[1].trim()
  return {
    supported: true,
    enabled,
    silent: command !== null && command.toLowerCase().includes('wscript'),
    command,
    executable,
    expected: `"${executable}"`,
    silentLauncher: join(launcherDir(), 'start-silent.vbs'),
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
function ensureStartupCopy(launcher, log) {
  const target = startupFolderPath()
  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, readFileSync(launcher, 'utf8'), 'utf8')
    return true
  } catch (error) {
    log(`could not write the Startup folder copy: ${error instanceof Error ? error.message : String(error)}`)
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
    result = reg(['delete', RUN_KEY, '/v', RUN_VALUE, '/f'])
    if (result === undefined) return { ok: false, reason: 'reg-unavailable' }
    // Deleting an absent value is the state the caller asked for.
    if (result.status === 0) {
      rememberAutostartIntent(false, false)
      removeStartupCopy()
    }
    return result.status === 0 ? { ok: true, changed: true } : { ok: true, changed: false }
  }
  if (silent) {
    let launcher
    try {
      launcher = ensureLauncher(executable, log)
    } catch (error) {
      return { ok: false, reason: `launcher-write: ${error instanceof Error ? error.message : String(error)}` }
    }
    result = reg(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', `wscript.exe "${launcher}"`, '/f'])
    ensureStartupCopy(launcher, log)
  } else {
    result = reg(['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', `"${executable}"`, '/f'])
    removeStartupCopy()
  }
  if (result === undefined) return { ok: false, reason: 'reg-unavailable' }
  if (result.status === 0) rememberAutostartIntent(true, silent)
  return result.status === 0
    ? { ok: true, changed: true }
    : { ok: false, reason: (result.stderr ?? '').trim() || `exit ${result.status}` }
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
 * Expose the start-at-sign-in state to the page through one loopback route. The
 * route needs no secret of its own: the Host answers plugin routes only for an
 * authenticated Peer, so an unauthenticated caller never reaches this handler.
 * @param ctx - the Host plugin context that carries `webServer`.
 * @param executable - the app path to register.
 * @param log - the operation log writer.
 */
function exposeAutostart(ctx, executable, log) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: AUTOSTART_PATH,
    handler: async (req, res) => {
      // The desktop page lives on dsh-app://app, so its calls reach this loopback
      // route cross-origin; without these headers Chromium rejects the fetch before
      // the handler ever runs. Only the shell's own origin is echoed back.
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
      const allowed = origin === 'dsh-app://app' || origin === 'null' ? origin : null
      // A served web page calls this route same-origin; any other origin is refused
      // outright rather than merely hidden from the browser by CORS.
      const host = typeof req.headers.host === 'string' ? req.headers.host : ''
      if (origin !== '' && allowed === null && origin !== `http://${host}` && origin !== `https://${host}`) {
        res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: false, reason: 'origin' }))
        return
      }
      const send = (status, body, extra = {}) => {
        const text = JSON.stringify(body)
        res.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          ...(allowed === null ? {} : { 'access-control-allow-origin': allowed }),
          ...extra,
        })
        res.end(text)
      }
      if (req.method === 'OPTIONS') {
        send(204, {}, {
          ...(allowed === null ? {} : { 'access-control-allow-origin': allowed }),
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '600',
        })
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
  const inner = `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`
    + ` -InstallerPath "${installerPath}" -AppDir "${appDir}" -LogPath "${logPath}"`
  const quoted = inner.replace(/'/gu, "''")
  // The launcher records its own WMI result in the same log, so a create that
  // fails cannot look like silence.
  const launcher = `$ErrorActionPreference = 'Stop'`
    + `; $created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${quoted}' }`
    + `; Add-Content -LiteralPath '${logPath.replace(/'/gu, "''")}'`
    + ` -Value ((Get-Date).ToString('o') + ' [host] launcher: ReturnValue=' + $created.ReturnValue + ' ProcessId=' + $created.ProcessId)`
  const child = spawn(powershellPath(), ['-NoProfile', '-NonInteractive', '-Command', launcher], {
    detached: true,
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
  const desktopData = existsSync(join(home, 'electron-user-data'))
  log(`app dir: ${appDir ?? 'not found'}; desktop data: ${desktopData}; execPath: ${process.execPath}`)

  // Start at sign-in works on any Windows host, packaged app or not, so it is
  // registered before the installer watcher's own guards.
  const executable = appDir === undefined ? process.execPath : join(appDir, 'DSH NEXT.exe')

  ctx.inject(['webServer'], (webCtx) => {
    if (process.platform !== 'win32') {
      log(`platform ${process.platform}: start at sign-in is Windows-only`)
      return
    }
    exposeAutostart(webCtx, executable, log)
    // An entry written by 1.5.0 pointed into the plugin directory; a plugin kept on a
    // removable drive would break start at sign-in, so rewrite it in place.
    const state = readAutostart(executable)
    if (state.enabled && state.silent && typeof state.command === 'string' && state.command.includes(packageDir)) {
      const migrated = setAutostart(true, true, executable, log)
      log(`migrated a plugin-path launcher entry: ${migrated.ok ? 'ok' : migrated.reason}`)
    }
    // The Run entry can disappear between launches — a cleanup tool, a policy, a manual
    // registry edit. The switch's own record puts it back, so an enabled switch does not
    // silently stop working.
    const intent = readAutostartIntent()
    if (intent !== undefined && intent.enabled && intent.silent && !existsSync(startupFolderPath())) {
      try {
        ensureStartupCopy(ensureLauncher(executable, log), log)
        log('restored the Startup folder copy')
      } catch (error) {
        log(`could not restore the Startup folder copy: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if (intent !== undefined && intent.enabled && !state.enabled) {
      const healed = setAutostart(true, intent.silent, executable, log)
      log(`restored a missing start-at-sign-in entry: ${healed.ok ? 'ok' : healed.reason}`)
    } else if (intent !== undefined && !intent.enabled && state.enabled) {
      // The switch said off but a value is present: trust the switch and remove it.
      const cleared = setAutostart(false, false, executable, log)
      log(`removed a start-at-sign-in entry the switch had turned off: ${cleared.ok ? 'ok' : cleared.reason}`)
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
  const scriptPath = join(packageDir, 'scripts', 'desktop-install.ps1')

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

