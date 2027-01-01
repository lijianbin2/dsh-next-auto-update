/**
 * Auto update — browser half.
 *
 * One sidebar entry, two jobs, both started when the page loads (which is what
 * "DSH NEXT opened" means for a plugin):
 *
 * 1. Installed plugins: for every bundle the profile installed from a registry,
 *    ask the registry for newer versions and install the newest one that still
 *    declares a bundle patch and accepts the running DSH version, through the
 *    same `pluginManager` Remote the Plugins page uses.
 * 2. DSH NEXT itself: inside the desktop window, drive the shell's own updater
 *    (`window.dshDesktop.command`) — check, download the signed installer, and,
 *    by default, install it and restart. The page never downloads or runs an
 *    installer itself.
 *
 * Preferences and the last report live in the window's local storage, so a page
 * reload (a plugin update can cause one) keeps the report and does not restart
 * a run that just happened.
 */

window.__ModuleLoader__.load({
  id: 'dsh-next-auto-update',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'autoUpdate'
    const PANEL_ID = 'auto-update'
    /** The Host half's loopback route for start-at-sign-in. */
    const AUTOSTART_PATH = '/auto-update/autostart'
    const ANNOUNCEMENT_PATH = '/auto-update/announcement'

    const OWN_PACKAGE = 'dsh-next-auto-update'
    const STORAGE_KEY = 'dsh-next-auto-update/v1'
    const RELEASES_URL = 'https://github.com/anywhere-labs/dsh-desktop/releases'

    /** Two attempts closer than this mean the previous one was interrupted. */
    const RETRY_FLOOR_MS = 90 * 1000
    /** Let the page finish booting (connection, layout) before touching the profile. */
    const LAUNCH_DELAY_MS = 2500
    /** Automatic checks start at midnight and repeat every eight hours. */
    const CHECK_INTERVAL_MS = 8 * 60 * 60 * 1000

    /** The plugin market's public update API (version 1). */
    const MARKET_API_SCHEMA = 'dsh-market/update-api/v1'
    const MARKET_CAPABILITIES_PATH = '/dsh-market/api/v1/capabilities'
    const MARKET_SUMMARY_PATH = '/dsh-market/api/v1/updates/summary'
    const MARKET_UPDATE_PATH = '/dsh-market/api/v1/updates'
    const MARKET_OPERATION_PATH = '/dsh-market/api/v1/operations'
    const DEFAULT_PREFS = {
      plugins: true,
      app: true,
      appInstall: true,
      prerelease: false,
      expandSessions: true,
    }

    const DICTS = {
      en: {
        panel: 'Auto update',
        title: 'Auto update',
        subtitle: 'Keeps installed plugins and DSH NEXT itself up to date.',
        checkNow: 'Check now',
        running: 'Working…',
        neverRun: 'No run yet',
        lastRun: 'Last run: {when}',
        skippedRecent: 'The last run finished recently, so this launch skipped it.',
        appSection: 'DSH NEXT',
        pluginsSection: 'Plugins',
        prefsSection: 'Preferences',
        currentVersion: 'Installed version {version}',
        versionUnknown: 'Version unknown',
        appIdle: 'Not checked yet',
        appChecking: 'Checking for a new version…',
        appCurrent: 'Up to date',
        appAvailable: 'Version {version} is available',
        appDownloading: 'Downloading version {version} — {percent}%',
        appDownloadingUnknown: 'Downloading version {version}…',
        appReady: 'Version {version} is downloaded',
        appInstalling: 'Closing DSH NEXT and opening the installer for {version}…',
        appManual: 'This build updates by hand — open the release page to get version {version}.',
        appError: 'The update could not complete ({reason}).',
        appUnsupported: 'App updates run inside the DSH NEXT desktop app; this window can only update plugins.',
        appDisabled: 'App updates are turned off below.',
        installNow: 'Install and restart',
        releasePage: 'Open release page',
        none: 'No registry-installed bundles to update.',
        checkingList: 'Asking the registry…',
        statusChecking: 'Checking',
        statusCurrent: 'Up to date',
        statusUpdating: 'Updating…',
        statusUpdated: 'Updated',
        statusRestart: 'Updated — restart DSH NEXT to load',
        statusSkipped: 'Skipped',
        statusFailed: 'Failed',
        stepChecking: 'Verifying the release',
        stepRemoving: 'Removing the old version',
        stepInstalling: 'Installing the new version',
        stepRestoring: 'Restoring the previous version',
        rolledBack: 'rolled back to {version}',
        claimedElsewhere: 'Another DSH window is already running the update.',
        appFailedBefore: 'Version {version} did not install last time.',
        installAgain: 'Install again',
        downloadAndInstall: 'Download and install',
        appLockHint: 'If the installer reports that it cannot replace the folder, quit DSH NEXT and any program holding DSH NEXT.exe open — a browser-extension host, an Explorer window — then retry.',
        reasonGit: 'Installed from a Git commit',
        reasonMarket: 'Updated through the plugin market',
        reasonMarketBusy: 'Another market update is running — will retry next time',
        marketUnavailable: 'The plugin market could not start this update',
        marketFailed: 'The plugin market refused this update',
        reasonNotUpdatable: 'Not updatable from a registry',
        reasonNotFound: 'Not found in the registry',
        reasonNetwork: 'Registry unreachable',
        reasonUnknown: 'Registry check failed',
        reasonBundleInUse: 'In use by a session — restart DSH NEXT, then check again',
        reasonIncompatibleVersion: 'The running DSH does not accept this version',
        pluginManagerMissing: 'Plugin management is unavailable in this window.',
        appInstallingSoon: 'Preparing to open the installer for version {version}…',
        announcementTitle: 'Update notes',
        announcementView: 'View update notes',
        announcementLoading: 'Loading update notes…',
        announcementEmpty: 'No formal announcement published for this version yet.',
        announcementFallback: 'No formal notes for this version yet — showing the latest published announcement.',
        announcementFailed: 'Update notes could not be loaded: {reason}',
        announcementSource: 'Read on GitHub',
        announcementMore: 'Expand all',
        announcementLess: 'Show less',
        timeoutLabel: 'timed out',
        unknownLabel: 'unknown failure',
        prefPlugins: 'Automatically update installed plugins',
        prefApp: 'Automatically update DSH NEXT',
        prefAppInstall: 'Download app updates and open the installer',
        prefPrerelease: 'Include pre-release plugin versions',
        prefExpandSessions: 'Always show all sessions in the sidebar',
        prefAutostart: 'Start DSH NEXT when I sign in',
        autostartUnsupported: 'Start at sign-in is available in the Windows desktop app only.',
        autostartFailed: 'The start-at-sign-in entry could not be changed: {reason}',
        autostartOn: 'Registered to start at sign-in.',
        autostartOff: 'Not started at sign-in.',
        prefAutostartSilent: 'Start minimized to the taskbar',
        autostartSilentOn: 'Starts minimized: no window opens, and its taskbar button shows it is running.',
        autostartSilentOff: 'Starts with its window open, like a normal launch.',
        footer: 'A plugin update applies right away; an app update closes DSH NEXT and opens its installer for you to complete by hand. Checks run at 00:00, 08:00 and 16:00 daily, or on open if a point was missed; Check now runs anytime.',
        runManual: 'manual',
        runAuto: 'automatic',
        pluginError: 'Plugin updates could not complete: {reason}',
        notChecked: 'Not checked yet',
      },
      zh: {
        panel: '自动更新',
        title: '自动更新',
        subtitle: '保持已安装的插件与 DSH NEXT 自身为最新版本。',
        checkNow: '立即检查',
        running: '正在处理…',
        neverRun: '尚未运行',
        lastRun: '上次运行：{when}',
        skippedRecent: '上次运行刚结束，本次启动已跳过。',
        appSection: 'DSH NEXT',
        pluginsSection: '插件',
        prefsSection: '选项',
        currentVersion: '已安装版本 {version}',
        versionUnknown: '版本未知',
        appIdle: '尚未检查',
        appChecking: '正在检查新版本…',
        appCurrent: '已是最新版本',
        appAvailable: '发现新版本 {version}',
        appDownloading: '正在下载版本 {version} — {percent}%',
        appDownloadingUnknown: '正在下载版本 {version}…',
        appReady: '版本 {version} 已下载',
        appInstalling: '正在退出 DSH NEXT 并打开版本 {version} 的安装包，请在安装窗口中手动完成…',
        appManual: '此安装方式需手动更新，请到发布页下载版本 {version}。',
        appError: '更新未能完成（{reason}）。',
        appUnsupported: '应用自身的更新只在 DSH NEXT 桌面应用中执行；当前窗口只能更新插件。',
        appDisabled: '应用更新已在下方关闭。',
        installNow: '安装并重启',
        releasePage: '打开发布页',
        none: '没有需要更新的注册表插件。',
        checkingList: '正在向注册表查询…',
        statusChecking: '检查中',
        statusCurrent: '已是最新',
        statusUpdating: '更新中',
        statusUpdated: '已更新',
        statusRestart: '已更新，重启 DSH NEXT 后加载',
        statusSkipped: '已跳过',
        statusFailed: '失败',
        stepChecking: '正在核对版本',
        stepRemoving: '正在移除旧版本',
        stepInstalling: '正在安装新版本',
        stepRestoring: '正在恢复旧版本',
        rolledBack: '已回滚到 {version}',
        claimedElsewhere: '另一个 DSH 窗口正在执行更新。',
        appFailedBefore: '版本 {version} 上次没有安装成功。',
        installAgain: '再次安装',
        downloadAndInstall: '下载并安装',
        appLockHint: '安装器提示无法替换目录时，先退出 DSH NEXT，以及那些占用 DSH NEXT.exe 的程序（浏览器扩展宿主、资源管理器窗口），再重试。',
        reasonGit: '由 Git 提交安装',
        reasonMarket: '通过插件市场更新',
        reasonMarketBusy: '另有市场更新正在进行 —— 下次检查会重试',
        marketUnavailable: '插件市场无法启动这次更新',
        marketFailed: '插件市场拒绝了这次更新',
        reasonNotUpdatable: '无法从注册表更新',
        reasonNotFound: '注册表中未找到',
        reasonNetwork: '无法连接注册表',
        reasonUnknown: '注册表检查失败',
        reasonBundleInUse: '正被某个会话占用 —— 重启 DSH NEXT 后再检查',
        reasonIncompatibleVersion: '当前 DSH 不接受该版本',
        pluginManagerMissing: '当前窗口无法管理插件。',
        appInstallingSoon: '正在准备打开版本 {version} 的安装包…',
        announcementTitle: '更新公告',
        announcementView: '查看更新公告',
        announcementLoading: '正在读取更新公告…',
        announcementEmpty: '该版本尚未发布正式公告。',
        announcementFallback: '该版本尚未发布正式公告，以下显示最近一版的正式公告。',
        announcementFailed: '更新公告读取失败：{reason}',
        announcementSource: '在 GitHub 查看原文',
        announcementMore: '展开全部',
        announcementLess: '收起',
        timeoutLabel: '超时',
        unknownLabel: '未知错误',
        prefPlugins: '自动更新已安装的插件',
        prefApp: '自动更新 DSH NEXT',
        prefAppInstall: '下载应用更新并打开安装包',
        prefPrerelease: '包含插件的预发布版本',
        prefExpandSessions: '侧边栏始终显示全部会话',
        prefAutostart: '登录 Windows 时自动启动 DSH NEXT',
        autostartUnsupported: '开机自启仅在 Windows 桌面应用中可用。',
        autostartFailed: '开机自启设置未能修改：{reason}',
        autostartOn: '已在登录时自动启动。',
        autostartOff: '未设置为登录时自动启动。',
        prefAutostartSilent: '开机后最小化到任务栏',
        autostartSilentOn: '启动后不弹窗口，直接最小化在任务栏，任务栏按钮可见。',
        autostartSilentOff: '启动时正常打开窗口。',
        footer: '插件更新立即生效；应用更新会下载安装包、退出 DSH NEXT 并打开安装窗口，由你手动完成。每天 00:00、08:00、16:00 自动检查，错过时间点会在打开时补上；「立即检查」随时可用。',
        runManual: '手动',
        runAuto: '自动',
        pluginError: '插件更新未能完成：{reason}',
        notChecked: '尚未检查',
      },
    }

    /** Resolve after `ms`; every timer the controller keeps is cancelled with it. */
    function delay(ms) {
      return new Promise(resolve => setTimeout(resolve, ms))
    }

    /** Read one line of failure text out of anything a Remote or the shell throws. */
    function failureText(error) {
      if (error === undefined || error === null) return 'unknown'
      if (typeof error === 'string') return error
      if (typeof error.reason === 'string' && error.reason !== '') return error.reason
      if (error.reason !== undefined && error.reason !== error) return failureText(error.reason)
      if (typeof error.message === 'string' && error.message !== '') return error.message
      if (typeof error.code === 'string' && error.code !== '') return error.code
      return String(error)
    }

    /** Decode the HTML and XML entities a release feed or body can carry. */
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
     * Flatten a release body to the plain text this page can safely show: no markup
     * is ever inserted as HTML, so tags are dropped and Markdown punctuation that only
     * styles the text is removed.
     * @param markdown - the raw release body (Markdown, or HTML from a feed).
     * @returns readable plain text.
     */
    function announcementPlainText(markdown) {
      if (typeof markdown !== 'string') return ''
      let text = decodeEntities(markdown)
      text = text
        .replace(/<(https?:\/\/[^>\s]+)>/gu, '$1')
        .replace(/<br\s*\/?>/giu, '\n')
        .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/giu, '\n')
        .replace(/<[^>]*>/gu, '')
      text = decodeEntities(text)
      return text
        .split('\n')
        .map(line => line
          .replace(/^\s{0,3}#{1,6}\s+/u, '')
          .replace(/^(\s*)>\s?/u, '$1')
          .replace(/!\[[^\]]*\]\([^)]*\)/gu, '')
          .replace(/\[([^\]]*)\]\([^)]*\)/gu, '$1')
          .replace(/\*\*([^*]+)\*\*/gu, '$1')
          .replace(/__([^_]+)__/gu, '$1')
          .replace(/`([^`]+)`/gu, '$1')
          .replace(/^(\s*)[-*+]\s+/u, '$1- ')
          .replace(/\s+$/u, ''))
        .join('\n')
        .replace(/\n{3,}/gu, '\n\n')
        .trim()
    }

    /**
     * Whether a release body is a real published announcement. Tag-only releases
     * carry GitHub's automatic "Merge pull request #..." line, which is not notes
     * for users; treat it and any other very short body as unpublished.
     */
    function isPublishedAnnouncement(text) {
      if (typeof text !== 'string') return false
      const trimmed = text.trim()
      if (/^Merge pull request #\d+/iu.test(trimmed) && !trimmed.includes('\n')) return false
      return trimmed.length >= 80
    }

    /** Whether a release tag names `version`, ignoring a leading `v`. */
    function sameReleaseTag(tagName, version) {
      if (typeof tagName !== 'string' || typeof version !== 'string') return false
      const normalize = value => value.trim().replace(/^v/iu, '').toLowerCase()
      return normalize(tagName) !== '' && normalize(tagName) === normalize(version)
    }

    /**
     * Fetch the published notes for one DSH NEXT version from the release page the
     * manual-update path already uses. The Host half is asked first (it can read the
     * feed the browser cannot); without it, the GitHub API by tag is tried, then the
     * releases Atom feed for recent versions when the API is rate-limited.
     * @param version - the bare version, e.g. `2.0.28-next`.
     * @param fetchImpl - the fetch to use (injectable for tests).
     * @returns the notes and their page, or null when no release matches.
     */
    async function fetchReleaseAnnouncement(version, fetchImpl) {
      const bare = typeof version === 'string' ? version.trim().replace(/^v/iu, '') : ''
      if (bare === '') return null
      const doFetch = fetchImpl ?? ((url, init) => fetch(url, { credentials: 'omit', ...(init ?? {}) }))
      // The Host half fetches server-side: this page cannot read the Atom feed across
      // origins, and the API quota is shared per address. Only the Host route's own
      // found / not-found answers settle the result; anything else (an older Host
      // half without the route, a refused local call) falls through to the direct
      // attempts below.
      try {
        const local = await doFetch(`${ANNOUNCEMENT_PATH}?version=${encodeURIComponent(bare)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        })
        const data = await local.json().catch(() => undefined)
        if (local.ok && data !== undefined && data !== null && data.found === true && typeof data.body === 'string') {
          const text = announcementPlainText(data.body)
          if (isPublishedAnnouncement(text)) {
            return {
              version: typeof data.version === 'string' && data.version !== '' ? data.version : bare,
              text: text.slice(0, 6000),
              url: typeof data.htmlUrl === 'string' && data.htmlUrl !== '' ? data.htmlUrl : RELEASES_URL,
            }
          }
          // No formal notes for this version: fall through to the Atom feed to
          // find the newest version that did publish notes.
        }
        if (local.status === 404 && data !== undefined && data !== null && data.reason === 'announcement-not-found') {
          // Fall through: the Atom feed has the latest formal announcement.
        }
      } catch {
        // No Host route answered: use the direct attempts.
      }
      let lastError
      let httpFailure
      let sawResponse = false
      for (const tag of [`v${bare}`, bare]) {
        let response
        try {
          response = await doFetch(`https://api.github.com/repos/anywhere-labs/dsh-desktop/releases/tags/${encodeURIComponent(tag)}`, {
            headers: { Accept: 'application/vnd.github+json' },
          })
        } catch (error) {
          lastError = error
          continue
        }
        sawResponse = true
        if (response.status === 404) continue
        if (!response.ok) {
          if (response.status !== 403) httpFailure = new Error(`GitHub ${response.status}`)
          continue
        }
        const data = await response.json().catch(() => undefined)
        if (data !== undefined && data !== null && sameReleaseTag(data.tag_name, bare) && typeof data.body === 'string') {
          const text = announcementPlainText(data.body)
          if (isPublishedAnnouncement(text)) {
            return {
              version: bare,
              text: text.slice(0, 6000),
              url: typeof data.html_url === 'string' && data.html_url !== '' ? data.html_url : RELEASES_URL,
            }
          }
        }
      }
      try {
        const response = await doFetch('https://github.com/anywhere-labs/dsh-desktop/releases.atom', {})
        sawResponse = true
        if (response.ok) {
          const xml = await response.text()
          let latestPublished
          for (const entry of xml.split('<entry>').slice(1)) {
            const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/u.exec(entry)
            const versionMatch = titleMatch === null ? null : /v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?)/u.exec(decodeEntities(titleMatch[1]))
            const contentMatch = /<content[^>]*>([\s\S]*?)<\/content>/u.exec(entry)
            if (versionMatch === null || contentMatch === null) continue
            const text = announcementPlainText(contentMatch[1])
            if (!isPublishedAnnouncement(text)) continue
            const linkMatch = /<link[^>]*href="([^"]+)"/u.exec(entry)
            const found = {
              version: versionMatch[0].replace(/^v/iu, ''),
              text: text.slice(0, 6000),
              url: linkMatch !== null && linkMatch[1] !== '' ? decodeEntities(linkMatch[1]) : RELEASES_URL,
            }
            // The feed is newest first: the first entry with real notes is the
            // fallback when the requested version has no formal announcement.
            latestPublished ??= found
            if (sameReleaseTag(versionMatch[0], bare)) return found
          }
          if (latestPublished !== undefined) return latestPublished
        } else if (response.status !== 404 && response.status !== 403) {
          httpFailure = new Error(`GitHub ${response.status}`)
        }
      } catch (error) {
        lastError = lastError ?? error
      }
      if (httpFailure !== undefined) throw httpFailure
      // Nothing answered at all (every attempt threw) is a load failure worth
      // showing; a answered 404 with no matching entry is the empty state.
      if (lastError !== undefined && !sawResponse) throw lastError
      return null
    }

    /** Whether a registry version carries a semver pre-release suffix. */
    function isPrerelease(version) {
      return typeof version === 'string' && version.indexOf('-') > 0
    }

    /**
     * Read one Remote answer: the Client face resolves every call to an
     * `{ ok, value }` / `{ ok, error }` envelope instead of rejecting.
     * @param result - the envelope a `ctx.remote` method resolved to.
     * @returns the business value.
     * @throws {Error} carrying the Remote failure's own message.
     */
    function remoteValue(result) {
      if (result !== null && typeof result === 'object' && result.ok === true) return result.value
      const failure = result !== null && typeof result === 'object' && result.error !== undefined ? result.error : result
      throw new Error(failureText(failure))
    }

    /** Read the persisted preferences and last report, tolerating absent or broken storage. */
    function readStored() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw === null) return {}
        const parsed = JSON.parse(raw)
        return parsed !== null && typeof parsed === 'object' ? parsed : {}
      } catch {
        return {}
      }
    }

    /** Persist the preferences and last report; a storage failure stays silent. */
    function writeStored(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      } catch {
        // A window without storage keeps the run in memory only.
      }
    }

    /**
     * The desktop shell's own update bridge, present only inside the DSH NEXT
     * window. The shell exposes `command`/`state` on `desktopNext`; `dshDesktop`
     * carries only the browser, keyboard and file bridges.
     */
    function desktopBridge() {
      if (typeof window === 'undefined') return undefined
      for (const candidate of [window.desktopNext, window.dshDesktop]) {
        if (candidate !== null && typeof candidate === 'object'
          && typeof candidate.command === 'function' && typeof candidate.state === 'function') return candidate
      }
      return undefined
    }

    /** Read the desktop state, treating a failed call as absent. */
    async function readDesktopState(bridge) {
      try {
        return await bridge.state()
      } catch {
        return undefined
      }
    }

    /** Compare two release strings, ignoring a leading `v`. */
    function sameVersion(left, right) {
      if (typeof left !== 'string' || typeof right !== 'string') return false
      const normalize = value => value.trim().replace(/^v/iu, '')
      return normalize(left) === normalize(right) && normalize(left) !== ''
    }

    /** The empty app section for one run. */
    function emptyApp() {
      return {
        supported: null,
        current: null,
        phase: 'idle',
        version: null,
        percent: null,
        error: null,
        announcement: { version: null, status: 'idle', text: null, url: null, error: null },
      }
    }

    /**
     * Rebuild the app section from the persisted report: a settled result from a
     * recent run stays visible after a reload, while a transitional phase (a
     * download or install the reload interrupted) falls back to "not checked".
     * @param report - the report stored by the last run, if any.
     * @returns the app section the page opens with.
     */
    function hydrateApp(report) {
      const empty = emptyApp()
      if (report === null || typeof report !== 'object' || report.app === null || typeof report.app !== 'object') return empty
      const stored = { ...empty, ...report.app }
      const settled = stored.phase === 'current' || stored.phase === 'error' || stored.phase === 'manual' || stored.phase === 'unsupported' || stored.phase === 'disabled'
      // A settled result stays visible across reloads. If the app was upgraded
      // since that result, drop the stale target version and its notes so the
      // panel does not show the previous release's announcement.
      if (settled && typeof stored.current === 'string' && typeof stored.version === 'string'
        && !sameVersion(stored.version, stored.current)) {
        const announcement = stored.announcement !== null && typeof stored.announcement === 'object'
          && sameVersion(stored.announcement.version, stored.current)
          ? stored.announcement
          : { version: null, status: 'idle', text: null, url: null, error: null }
        return { ...stored, phase: settled ? stored.phase : 'idle', version: stored.current, announcement }
      }
      return { ...stored, phase: settled ? stored.phase : 'idle' }
    }

    /**
     * Create the controller for one attached page: it owns the report, the
     * launch run, and the only writes to the two external systems.
     * @param ctx - the browser plugin context.
     */
    function createController(ctx) {
      const stored = readStored()
      const prefs = { ...DEFAULT_PREFS, ...(stored.prefs !== null && typeof stored.prefs === 'object' ? stored.prefs : {}) }
      const storedReport = stored.report !== null && typeof stored.report === 'object' ? stored.report : null

      let state = {
        phase: 'idle',
        reason: null,
        startedAt: null,
        finishedAt: storedReport !== null && typeof storedReport.finishedAt === 'number' ? storedReport.finishedAt : null,
        note: null,
        app: hydrateApp(storedReport),
        plugins: storedReport !== null && Array.isArray(storedReport.plugins) ? storedReport.plugins : [],
        prefs,
        localeRevision: ctx.locale.getSnapshot().revision,
        /** Start-at-sign-in, read from and written through the Host half. */
        autostart: { status: 'unknown', enabled: false, silent: true, busy: false, error: null },
      }
      const listeners = new Set()
      let launchTimer = null
      /** Poll and activity listeners used to find an idle moment for the launch run. */
      let idleTimer = null
      let idleActivity = null
      /** Update request id → bundle name, so the Host's step events name a row. */
      const updateRequests = new Map()
      /**
       * What survives a reload besides the report: the app install this window
       * started, and the version whose install failed, so a launch run does not
       * repeat a doomed install of the same release.
       */
      const memory = {
        pendingInstall: stored.pendingInstall !== null && typeof stored.pendingInstall === 'object' && typeof stored.pendingInstall.version === 'string'
          ? stored.pendingInstall
          : null,
        failedInstall: stored.failedInstall !== null && typeof stored.failedInstall === 'object' && typeof stored.failedInstall.version === 'string'
          ? stored.failedInstall
          : null,
      }

      /** Merge a change into the stored record, keeping every other field. */
      function saveRecord(change) {
        const current = readStored()
        writeStored({ ...current, ...change })
      }

      /** Publish a new immutable snapshot and wake every subscriber. */
      function patch(next) {
        state = next
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // One broken subscriber must not stop the others.
          }
        }
      }

      /** Merge a shallow change into the current snapshot. */
      function update(change) {
        patch({ ...state, ...change })
      }

      /** Merge a change into the app section. */
      function patchApp(change) {
        update({ app: { ...state.app, ...change } })
      }

      /** Replace one plugin row, preserving its position. */
      function patchPlugin(name, change) {
        update({ plugins: state.plugins.map(row => (row.name === name ? { ...row, ...change } : row)) })
      }

      /** Merge a change into the start-at-sign-in section. */
      function patchAutostart(change) {
        update({ autostart: { ...state.autostart, ...change } })
      }

      /**
       * Ask the Host half for the current start-at-sign-in state. A page without
       * the injected token (an older Host half, or a plain browser) shows the row
       * as unsupported instead of guessing.
       */
      async function loadAutostart() {
        try {
          const response = await fetch(AUTOSTART_PATH, { cache: 'no-store' })
          const body = await response.json()
          if (body !== null && typeof body === 'object' && body.supported === false) {
            patchAutostart({ status: 'unsupported', enabled: false, error: null })
            return
          }
          if (!response.ok || body === null || typeof body !== 'object') {
            patchAutostart({ status: 'unsupported', error: failureText(body) })
            return
          }
          patchAutostart({ status: 'ready', enabled: body.enabled === true, error: null })
        } catch (error) {
          patchAutostart({ status: 'unsupported', error: failureText(error) })
        }
      }

      /**
       * Turn the start-at-sign-in entry on or off.
       * @param enabled - the state to apply.
       */
      async function setAutostart(enabled, silent) {
        if (state.autostart.busy) return
        patchAutostart({ busy: true, error: null })
        try {
          const response = await fetch(AUTOSTART_PATH, {
            method: 'POST',
            headers: { 'content-type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ enabled, silent: silent !== false }),
          })
          const body = await response.json()
          if (!response.ok || body === null || typeof body !== 'object' || body.ok !== true) {
            patchAutostart({
              busy: false,
              enabled: body !== null && typeof body === 'object' && typeof body.enabled === 'boolean' ? body.enabled : state.autostart.enabled,
              error: failureText(body !== null && typeof body === 'object' && body.reason !== undefined ? body.reason : body),
            })
            return
          }
          patchAutostart({ busy: false, status: 'ready', enabled: body.enabled === true, silent: body.silent === true, error: null })
        } catch (error) {
          patchAutostart({ busy: false, error: failureText(error) })
        }
      }

      /** Persist the preferences and the current report. */
      function persist() {
        saveRecord({
          prefs: state.prefs,
          report: {
            finishedAt: state.finishedAt,
            startedAt: state.startedAt,
            note: state.note,
            app: state.app,
            plugins: state.plugins,
          },
        })
      }

      /**
       * Settle the install this window started before the page was replaced: an
       * unchanged running version means the installer could not replace the
       * folder, so that release must not be auto-installed again.
       * @param installed - the version the running app reports, if known.
       */
      function settlePendingInstall(installed) {
        if (memory.pendingInstall === null) return
        if (installed !== null && sameVersion(memory.pendingInstall.version, installed)) {
          memory.pendingInstall = null
          memory.failedInstall = null
          saveRecord({ pendingInstall: null, failedInstall: null })
          return
        }
        memory.failedInstall = { version: memory.pendingInstall.version, at: memory.pendingInstall.at, error: 'unchanged' }
        memory.pendingInstall = null
        saveRecord({ pendingInstall: null, failedInstall: memory.failedInstall })
      }

      /** Remember that this window asked the shell to install `version`. */
      function rememberInstall(version) {
        memory.pendingInstall = { version, at: Date.now() }
        saveRecord({ pendingInstall: memory.pendingInstall })
      }

      /** Forget a failed install once the user asks for it again. */
      function forgetFailure(version) {
        if (memory.failedInstall === null) return
        if (version !== null && version !== undefined && !sameVersion(memory.failedInstall.version, version)) return
        memory.failedInstall = null
        saveRecord({ failedInstall: null })
      }

      /** Resolve one dictionary key in the active language, falling back to English. */
      function t(key, params) {
        const active = ctx.locale.getSnapshot().active
        const dict = DICTS[active] || DICTS.en
        const raw = typeof dict[key] === 'string' ? dict[key] : typeof DICTS.en[key] === 'string' ? DICTS.en[key] : key
        if (params === undefined) return raw
        return raw.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name])))
      }

      /** Format a stored timestamp, or say that nothing has run yet. */
      function whenText(timestamp) {
        if (typeof timestamp !== 'number') return t('neverRun')
        try {
          return new Date(timestamp).toLocaleString()
        } catch {
          return String(timestamp)
        }
      }

      /** Compare dotted numeric versions; positive when left is newer. */
      function compareVersions(left, right) {
        const parts = value => String(value).replace(/^v/iu, '').split(/[.+-]/u, 3).map(part => {
          const number = Number(part)
          return Number.isSafeInteger(number) ? number : 0
        })
        const a = parts(left)
        const b = parts(right)
        for (let i = 0; i < 3; i++) {
          const difference = (a[i] ?? 0) - (b[i] ?? 0)
          if (difference !== 0) return difference
        }
        return 0
      }

      /** Pick the newest installable registry version, honouring the pre-release switch. */
      function pickVersion(list, installed, settings) {
        const allowPrerelease = settings.prerelease === true || isPrerelease(installed)
        for (const candidate of list.versions) {
          if (candidate.bundle === false) continue
          if (candidate.deprecated !== undefined) continue
          if (candidate.incompatible !== undefined) continue
          if (candidate.prerelease === true && !allowPrerelease) continue
          return candidate
        }
        return null
      }

      /**
       * List the profile bundles across both Remote arities: current DSH expects one
       * `ListBundlesOptions` argument, earlier builds expected none and reject the
       * empty options object. The error arrives as a Remote envelope, so it has to be
       * read back out of the thrown failure text before retrying argument-free.
       * @param remote - the pluginManager Remote face.
       * @returns the listed bundles.
       */
      async function listBundlesCompat(remote) {
        try {
          return remoteValue(await remote.listBundles({}))
        } catch (error) {
          if (!/expected 0 (?:business )?argument/iu.test(failureText(error))) throw error
          return remoteValue(await remote.listBundles())
        }
      }

      /** Read the installed bundles through the shared compatibility helper. */
      async function marketBundles() {
        const remote = ctx.remote === undefined ? undefined : ctx.remote.pluginManager
        if (remote === undefined) return undefined
        try {
          const listed = await listBundlesCompat(remote)
          return Array.isArray(listed) ? listed : undefined
        } catch {
          return undefined
        }
      }

      /**
       * Call the plugin market's versioned same-origin update API. The page runs
       * inside the DSH shell, so a relative fetch carries the host's own session
       * cookie and origin — exactly what the market's own update button uses.
       * @param path - a path from the capabilities response, or its default.
       * @param init - optional fetch init for mutation calls.
       * @returns the parsed body, or undefined when the API is absent.
       */
      async function marketApi(path, init) {
        let response
        try {
          response = await fetch(path, {
            cache: 'no-store',
            signal: AbortSignal.timeout(15000),
            ...(init ?? {}),
          })
        } catch {
          return undefined
        }
        const body = await response.json().catch(() => undefined)
        if (body === undefined || body === null || typeof body !== 'object') {
          return { httpStatus: response.status, error: `HTTP ${response.status} — empty response` }
        }
        if (body.schema === MARKET_API_SCHEMA) {
          // Keep the HTTP status on the response object: a 404 with a stable
          // failure code is how the API says a bundled plugin is not installed.
          body.httpStatus = response.status
          return body
        }
        // Surface an unrecognised response on the panel instead of the generic
        // "could not start" text, so the real refusal can be diagnosed.
        const detail = typeof body.error === 'string' && body.error !== '' ? body.error : JSON.stringify(body).slice(0, 200)
        return { httpStatus: response.status, error: `unexpected response (HTTP ${response.status}): ${detail}` }
      }

      async function marketInstalledVersion(updatePath, name) {
        const detail = await marketApi(`${updatePath}?name=${encodeURIComponent(name)}`)
        const installed = detail !== undefined && detail.package !== null && typeof detail.package === 'object'
          ? detail.package.installedVersion : undefined
        return typeof installed === 'string' && installed !== '' ? installed : null
      }

      /** Pull the most specific refusal text the market returned. */
      function marketFailureReason(started) {
        if (started === undefined || started === null) return t('marketFailed')
        for (const candidate of [started.failure?.message, started.error, started.failure?.code, started.code]) {
          if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim()
        }
        return t('marketFailed')
      }

      /**
       * Reconcile failed or deferred rows against the market's installed version.
       * A drain-queued operation often finishes after our POST was refused, so a
       * one-time check at the end of the pass can still show a stale failure.
       * @param updatePath - the market's update endpoint (for single-package reads).
       * @returns whether any row's status changed.
       */
      async function reconcileMarketRows(updatePath) {
        const pending = state.plugins.filter(row =>
          row.status === 'failed' || (row.status === 'skipped' && row.reason === 'market-busy'))
        if (pending.length === 0) return false
        let changed = false
        await Promise.all(pending.map(async row => {
          const actual = await marketInstalledVersion(updatePath, row.name)
          if (actual === null) return
          const target = typeof row.to === 'string' ? row.to : null
          const reason = row.reason === 'market-busy' ? null : row.reason
          if (target !== null && compareVersions(actual, target) >= 0) {
            patchPlugin(row.name, { status: 'current', to: actual, reason, note: null })
            changed = true
          } else if (compareVersions(actual, row.from ?? '0') > 0) {
            patchPlugin(row.name, { status: 'updated', to: actual, reason, note: null })
            changed = true
          }
        }))
        if (changed) persist()
        return changed
      }

      /**
       * Update plugins through the market's own API — the same operation its
       * "点击更新" button performs. This owns compatibility checks, rollback and
       * agent-drain waiting, so the market and its own plugins can be updated
       * without reimplementing that algorithm here.
       * @returns true when the API handled the pass, false to use the Remote path.
       */
      async function updatePluginsViaMarket() {
        // The panel lists every installed plugin, not only the ones the market
        // can update: that keeps current, Git and local bundles visible. Build
        // the rows from the profile first, then mark the updatable ones.
        const bundles = await marketBundles()
        if (bundles === undefined) return false
        const candidates = bundles.filter(bundle =>
          bundle.installed === true && bundle.name !== OWN_PACKAGE)
        const rows = candidates.map(bundle => {
          // A bundled plugin (dshmarket) reports the installation's own copy in
          // `version`; its profile version is in `installTarget.version`.
          const installed = typeof bundle.installTarget?.version === 'string'
            && bundle.installed === true && bundle.official === true
            ? bundle.installTarget.version
            : typeof bundle.version === 'string' ? bundle.version : null
          return {
            name: bundle.name,
            from: installed,
            to: null,
            status: bundle.update === 'git' || (typeof bundle.update !== 'string' && bundle.official !== true) ? 'skipped' : 'checking',
            reason: bundle.update === 'git' ? 'git' : bundle.update === 'registry' ? 'market' : bundle.official === true ? 'market' : null,
            note: null,
          }
        })
        update({ plugins: rows })

        const caps = await marketApi(MARKET_CAPABILITIES_PATH)
        if (caps === undefined || caps.features === null || typeof caps.features !== 'object') return false
        if (caps.features.updatesSummary !== true || caps.features.update !== true) return false
        // The market refuses to replace plugin files while an agent is running.
        // Its own button defers in that case; use the same drain policy so the
        // update waits for a safe boundary instead of failing the run.
        const busyPolicy = caps.features.agentDrain === true ? 'drain' : ''
        const summaryPath = typeof caps.endpoints?.updatesSummary === 'string'
          ? caps.endpoints.updatesSummary
          : MARKET_SUMMARY_PATH
        const summary = await marketApi(summaryPath)
        if (summary === undefined || !Array.isArray(summary.packages)) return false
        const packages = summary.packages.filter(pkg =>
          pkg !== null && typeof pkg === 'object' && typeof pkg.name === 'string'
          && pkg.name !== '' && pkg.name !== 'dshmarket')

        // Rows not in the market summary are current (or not updatable here).
        for (const row of rows) {
          if (packages.some(pkg => pkg.name === row.name)) continue
          if (row.status !== 'skipped') patchPlugin(row.name, { status: 'current', to: row.from })
        }

        // The market summary reports the genuinely installed version, including
        // for a bundled plugin like dshmarket whose listBundles `version` is the
        // installation's own copy. Prefer it so the panel stops showing a stale
        // built-in version for an installed profile dependency.
        for (const pkg of packages) {
          const existing = rows.find(row => row.name === pkg.name)
          if (existing !== undefined) {
            if (typeof pkg.installedVersion === 'string') existing.from = pkg.installedVersion
            if (typeof pkg.latestVersion === 'string') existing.to = pkg.latestVersion
            continue
          }
          rows.push({
            name: pkg.name,
            from: typeof pkg.installedVersion === 'string' ? pkg.installedVersion : null,
            to: typeof pkg.latestVersion === 'string' ? pkg.latestVersion : null,
            status: 'checking',
            reason: 'market',
            note: null,
          })
        }
        update({ plugins: rows })
        const updatePath = typeof caps.endpoints?.updates === 'string' ? caps.endpoints.updates : MARKET_UPDATE_PATH
        const operationPath = typeof caps.endpoints?.operations === 'string' ? caps.endpoints.operations : MARKET_OPERATION_PATH
        for (const pkg of packages) {
          const name = pkg.name
          // The market allows one public operation at a time. A drain-queued
          // operation for the previous package still holds that slot, so wait for
          // it to settle before submitting this one instead of skipping the row.
          const startDeadline = Date.now() + 3 * 60 * 1000
          let started
          let settled = false
          for (;;) {
            try {
              started = await marketApi(updatePath, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  packageName: name,
                  ...(busyPolicy !== '' ? { busyPolicy } : {}),
                }),
              })
            } catch (error) {
              patchPlugin(name, { status: 'failed', step: null, note: failureText(error) })
              settled = true
              break
            }
            if (started === undefined) {
              patchPlugin(name, { status: 'failed', step: null, note: t('marketUnavailable') })
              settled = true
              break
            }
            const busy = (started.failure !== undefined && typeof started.failure === 'object'
                && started.failure.code === 'OPERATION_BUSY')
              || started.error === 'another public update operation is already running'
              || started.httpStatus === 409
            if (busy) {
              // A drain-queued operation from another surface may have installed
              // this package already; settle immediately rather than waiting out
              // the busy window.
              const actual = await marketInstalledVersion(updatePath, name)
              if (actual !== null && compareVersions(actual, pkg.installedVersion ?? '0') > 0) {
                patchPlugin(name, { status: 'updated', to: actual, step: null })
                settled = true
                break
              }
              if (Date.now() > startDeadline) {
                patchPlugin(name, { status: 'skipped', reason: 'market-busy', step: null })
                settled = true
                break
              }
              await delay(2000)
              continue
            }
            break
          }
          if (settled) continue
          const operationId = typeof started.operationId === 'string' ? started.operationId : ''
          if (started.ok !== true && operationId === '') {
            patchPlugin(name, { status: 'failed', step: null, note: marketFailureReason(started) })
            continue
          }
          if (started.ok === true && operationId === '') {
            patchPlugin(name, { status: 'updated', step: null })
            continue
          }
          if (operationId === '') {
            patchPlugin(name, { status: 'failed', step: null, note: marketFailureReason(started) })
            continue
          }
          patchPlugin(name, { status: 'updating', step: null })
          const deadline = Date.now() + 3 * 60 * 1000
          for (;;) {
            const operation = await marketApi(`${operationPath}?operationId=${encodeURIComponent(operationId)}`)
            const state = operation !== undefined && typeof operation.state === 'string' ? operation.state : ''
            if (state !== 'succeeded' && state !== 'failed' && state !== 'cancelled' && state !== 'rolled-back') {
              const actual = await marketInstalledVersion(updatePath, name)
              if (actual !== null && compareVersions(actual, pkg.installedVersion ?? '0') > 0) {
                patchPlugin(name, { status: 'updated', to: actual, step: null })
                break
              }
            }
            if (['succeeded', 'failed', 'cancelled', 'rolled-back'].includes(state)) {
              if (state === 'succeeded') {
                const version = typeof operation.installedVersion === 'string'
                  ? operation.installedVersion
                  : typeof pkg.latestVersion === 'string' ? pkg.latestVersion : null
                patchPlugin(name, {
                  status: operation.restartRequired === true ? 'restart' : 'updated',
                  to: version,
                  step: null,
                })
              } else {
                const reason = typeof operation.message === 'string' && operation.message !== ''
                  ? operation.message
                  : typeof operation.code === 'string' ? operation.code : state
                patchPlugin(name, { status: 'failed', step: null, note: reason })
              }
              break
            }
            if (Date.now() > deadline) {
              patchPlugin(name, { status: 'failed', step: null, note: t('timeoutLabel') })
              break
            }
            await delay(1500)
          }
          persist()
        }
        // A row still in "checking" had no operation of its own (the market
        // summary listed it but nothing needed starting); settle it so the
        // panel never shows an endless spinner.
        for (const row of state.plugins) {
          if (row.status === 'checking') patchPlugin(row.name, { status: 'current', to: row.from })
        }
        await reconcileMarketRows(updatePath)
        return true
      }

      /**
       * Update every registry bundle the profile installed, one at a time so the
       * package manager never runs two installs at once.
       */
      async function updatePlugins() {
        // The market's API updates plugins with its own compatibility and rollback
        // handling. dshmarket is left out: DSH owns it and rejects update attempts.
        if (await updatePluginsViaMarket()) return
        const remote = ctx.remote === undefined ? undefined : ctx.remote.pluginManager
        if (remote === undefined) {
          update({ plugins: [], note: t('pluginManagerMissing') })
          return
        }
        let bundles
        try {
          const listed = await listBundlesCompat(remote)
          if (!Array.isArray(listed)) throw new Error('pluginManager.listBundles returned no list')
          bundles = listed
        } catch (error) {
          update({ plugins: [], note: failureText(error) })
          return
        }
        const candidates = bundles.filter(bundle =>
          bundle.installed === true
          && bundle.name !== OWN_PACKAGE
          && (bundle.update === 'registry' || bundle.update === 'git'))
        update({
          plugins: candidates.map(bundle => ({
            name: bundle.name,
            from: typeof bundle.version === 'string' ? bundle.version : null,
            to: null,
            status: bundle.update === 'git' ? 'skipped' : 'checking',
            reason: bundle.update === 'git' ? 'git' : null,
            note: null,
          })),
        })
        for (const bundle of candidates) {
          let list
          try {
            // The generated Remote takes every business argument before its
            // optional signal; `{}` asks the Host's own registry plan.
            list = remoteValue(await remote.listVersions(bundle.name, {}))
          } catch (error) {
            patchPlugin(bundle.name, { status: 'failed', note: failureText(error) })
            continue
          }
          if (list === null || typeof list !== 'object' || list.status !== 'listed') {
            patchPlugin(bundle.name, {
              status: 'skipped',
              reason: list !== null && typeof list === 'object' && typeof list.problem === 'string' ? list.problem : 'unknown',
            })
            continue
          }
          const pick = pickVersion(list, list.installed, state.prefs)
          if (pick === null) {
            patchPlugin(bundle.name, { status: 'current', to: list.installed })
            continue
          }
          patchPlugin(bundle.name, { status: 'updating', to: pick.version, step: null })
          const requestId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `update-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          updateRequests.set(requestId, bundle.name)
          try {
            const result = remoteValue(await remote.updateBundle(bundle.name, pick.version, { requestId }))
            const application = result !== undefined && result !== null && result.result !== undefined ? result.result.application : undefined
            const restore = result !== undefined && result !== null && result.restore !== undefined ? result.restore : null
            const restoredTo = restore !== null && restore.application === 'applied'
              ? restore.version !== undefined && restore.version !== null ? restore.version : result.from
              : null
            if (application === 'applied') {
              patchPlugin(bundle.name, { status: 'updated', to: pick.version, step: null })
            } else if (application === 'restart-required') {
              patchPlugin(bundle.name, { status: 'restart', to: pick.version, step: null })
            } else {
              // The manager's failure object carries `code` and `diagnostic`, not
              // `message`: reading `message` alone turned every such failure into
              // "unknown" in the panel.
              const failure = result !== undefined && result !== null && result.result !== undefined && result.result.error !== undefined
                ? result.result.error
                : undefined
              const code = failure !== undefined && typeof failure.code === 'string' && failure.code !== '' ? failure.code : null
              patchPlugin(bundle.name, {
                status: 'failed',
                step: null,
                note: failure !== undefined && typeof failure.diagnostic === 'string' ? failure.diagnostic : '',
                reason: code !== null ? code : typeof application === 'string' ? application : null,
                restoredTo,
              })
            }
          } catch (error) {
            patchPlugin(bundle.name, { status: 'failed', step: null, note: failureText(error) })
          } finally {
            updateRequests.delete(requestId)
          }
          persist()
        }
      }

      /** Wait until the desktop updater reaches an accepted phase, or the bound expires. */
      async function waitForUpdatePhase(bridge, accept, timeoutMs, onTick) {
        const deadline = Date.now() + timeoutMs
        let snapshot
        for (;;) {
          const desktop = await readDesktopState(bridge)
          snapshot = desktop === undefined ? undefined : desktop.updates
          if (onTick !== undefined) onTick(snapshot)
          if (snapshot !== undefined && accept(snapshot)) return snapshot
          if (Date.now() > deadline) return snapshot
          await delay(900)
        }
      }

      /**
       * Check, download, and (by preference) install the DSH NEXT update through
       * the shell.
       * @param reason - 'launch' refuses to repeat an install that already failed.
       */
      async function updateApp(reason) {
        const bridge = desktopBridge()
        if (bridge === undefined) {
          patchApp({ supported: false, phase: 'unsupported' })
          return
        }
        patchApp({ supported: true })
        const initial = await readDesktopState(bridge)
        const installed = initial !== undefined && typeof initial.version === 'string' ? initial.version : null
        patchApp({ current: installed })
        settlePendingInstall(installed)

        let snapshot = initial === undefined ? undefined : initial.updates
        // A settled snapshot is an older answer, not this run's: the shell background-
        // polls 30 s after startup and then every six hours, and the phase it leaves
        // behind ("current") used to be trusted as-is, so neither a launch run nor
        // Check now ever asked again. Only Settings, which always re-checks, found a
        // release that appeared after that poll. Ask afresh unless a download or an
        // install is already in flight; asking while the shell is checking is safe
        // because it joins the operation already running instead of starting another.
        const inFlight = snapshot !== undefined && [
          'downloading', 'preparing', 'ready', 'installing',
        ].includes(snapshot.phase)
        if (!inFlight) {
          patchApp({ phase: 'checking' })
          const showSnapshot = (candidate) => {
            if (candidate === undefined) return
            patchApp({ phase: candidate.phase, version: candidate.version || null })
          }
          const issueCheck = async () => {
            await bridge.command({ type: 'check-updates' })
          }
          try {
            await issueCheck()
          } catch (error) {
            patchApp({ phase: 'error', error: failureText(error) })
            return
          }
          // The shell flips to "checking" asynchronously, and a command it drops
          // while busy leaves the previous phase untouched instead of failing. Wait
          // to see the flip; if it never comes, ask once more before giving up.
          snapshot = await waitForUpdatePhase(
            bridge,
            candidate => candidate.phase === 'checking',
            10 * 1000,
            showSnapshot,
          )
          if (snapshot === undefined || snapshot.phase !== 'checking') {
            try {
              await issueCheck()
            } catch (error) {
              patchApp({ phase: 'error', error: failureText(error) })
              return
            }
            snapshot = await waitForUpdatePhase(
              bridge,
              candidate => candidate.phase === 'checking',
              10 * 1000,
              showSnapshot,
            )
          }
          if (snapshot === undefined || snapshot.phase !== 'checking') {
            patchApp({ phase: 'error', error: t('timeoutLabel') })
            return
          }
          snapshot = await waitForUpdatePhase(
            bridge,
            candidate => candidate.phase !== 'checking' && candidate.phase !== 'idle',
            60 * 1000,
            showSnapshot,
          )
        }
        if (snapshot === undefined) {
          patchApp({ phase: 'error', error: t('timeoutLabel') })
          return
        }
        const version = typeof snapshot.version === 'string' ? snapshot.version : null
        if (snapshot.phase === 'error') {
          patchApp({ phase: 'error', error: snapshot.error === undefined || snapshot.error === null ? t('unknownLabel') : failureText(snapshot.error) })
          return
        }
        if (snapshot.phase === 'current') {
          // The shell can leave its snapshot version behind after an upgrade;
          // align the target with what is actually installed so the panel does
          // not keep matching the previous release's announcement.
          const shown = installed !== null ? installed : version
          patchApp({ phase: 'current', version: shown })
          if (installed !== null) void loadAnnouncement(installed)
          return
        }
        if (snapshot.phase !== 'available' && snapshot.phase !== 'downloading' && snapshot.phase !== 'ready') {
          patchApp({ phase: snapshot.phase, version })
          return
        }
        patchApp({ phase: snapshot.phase, version })
        // The shell's own comparison can offer the running release again; never
        // reinstall a version this app already runs.
        if (sameVersion(version, installed)) {
          patchApp({ phase: 'current', version: installed })
          if (installed !== null) void loadAnnouncement(installed)
          return
        }
        // A genuinely newer release is exactly when its notes matter, whatever this
        // run goes on to do with the download.
        if (version !== null) void loadAnnouncement(version)
        if (snapshot.installable !== true) {
          patchApp({ phase: 'manual', version })
          return
        }
        // A launch run never repeats an install that did not take effect; the
        // panel keeps it visible with a retry instead.
        if (reason !== 'manual' && memory.failedInstall !== null && sameVersion(version, memory.failedInstall.version)) {
          patchApp({ phase: 'failedBefore', version })
          return
        }
        // With this switch off the app half only checks; the panel's "download and
        // open installer" button asks explicitly.
        if (state.prefs.appInstall !== true) {
          patchApp({ phase: 'available', version })
          return
        }
        if (snapshot.phase !== 'ready') {
          try {
            await bridge.command({ type: 'download-update' })
          } catch (error) {
            patchApp({ phase: 'error', error: failureText(error) })
            return
          }
          snapshot = await waitForUpdatePhase(
            bridge,
            candidate => candidate.phase === 'ready' || candidate.phase === 'error',
            30 * 60 * 1000,
            candidate => {
              if (candidate === undefined) return
              const percent = typeof candidate.total === 'number' && candidate.total > 0
                ? Math.min(100, Math.floor((candidate.received || 0) / candidate.total * 100))
                : null
              patchApp({ phase: candidate.phase, version: candidate.version || version, percent })
            },
          )
        }
        if (snapshot === undefined || snapshot.phase !== 'ready') {
          patchApp({ phase: 'error', error: snapshot === undefined ? t('timeoutLabel') : failureText(snapshot.error) })
          return
        }
        patchApp({ phase: 'ready', percent: 100 })
        persist()
        patchApp({ phase: 'installing' })
        rememberInstall(version)
        persist()
        await handOverToInstaller(bridge)
      }

      /**
       * Ask the plugin's Host half to open the downloaded installer for a manual run.
       * @returns true when the Host opened the installer.
       */
      async function installViaHost() {
        try {
          const response = await fetch('/auto-update/install', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
          })
          if (response.ok) {
            const body = await response.json().catch(() => ({}))
            return body.ok === true
          }
        } catch {
          // Older Host half without this route.
        }
        return false
      }

      /**
       * Open the downloaded installer so the user can complete the update by hand.
       * No silent install and no 45-second handover wait.
       * @param bridge - the desktop update bridge, used only as an older-Host fallback.
       */
      async function handOverToInstaller(bridge) {
        if (await installViaHost()) return
        try {
          await bridge.command({ type: 'install-update' })
        } catch (error) {
          patchApp({ phase: 'error', error: failureText(error) })
        }
      }

      /**
       * Download the release and let it install, for the panel's explicit button
       * while automatic installation is off.
       */
      async function downloadAndInstall() {
        const bridge = desktopBridge()
        if (bridge === undefined || state.app.phase === 'installing' || state.app.phase === 'downloading') return
        const target = typeof state.app.version === 'string' ? state.app.version : null
        forgetFailure(target)
        patchApp({ phase: 'downloading', percent: null })
        try {
          await bridge.command({ type: 'download-update' })
        } catch (error) {
          patchApp({ phase: 'error', error: failureText(error) })
          return
        }
        const snapshot = await waitForUpdatePhase(
          bridge,
          candidate => candidate.phase === 'ready' || candidate.phase === 'error',
          30 * 60 * 1000,
          candidate => {
            if (candidate === undefined) return
            const percent = typeof candidate.total === 'number' && candidate.total > 0
              ? Math.min(100, Math.floor((candidate.received || 0) / candidate.total * 100))
              : null
            patchApp({ phase: candidate.phase, version: candidate.version || target, percent })
          },
        )
        if (snapshot === undefined || snapshot.phase !== 'ready') {
          patchApp({ phase: 'error', error: snapshot === undefined ? t('timeoutLabel') : failureText(snapshot.error) })
          return
        }
        patchApp({ phase: 'installing', version: snapshot.version || target, percent: 100 })
        rememberInstall(snapshot.version || target)
        persist()
        await handOverToInstaller(bridge)
      }

      /** Install the already-downloaded app update on request; a second click while it installs is ignored. */
      async function installAppNow() {
        const bridge = desktopBridge()
        if (bridge === undefined || state.app.phase === 'installing') return
        // An explicit retry clears the block for this release.
        const target = typeof state.app.version === 'string' ? state.app.version : null
        forgetFailure(target)
        patchApp({ phase: 'installing' })
        rememberInstall(target)
        persist()
        if (await installViaHost()) return
        try {
          await bridge.command({ type: 'install-update' })
        } catch (error) {
          patchApp({ phase: 'error', error: failureText(error) })
        }
      }

      /** Open the release page for a build with no in-app installer. */
      function openReleasePage() {
        openUrl(RELEASES_URL)
      }

      /** Open one announcement source page. */
      function openUrl(url) {
        if (typeof url !== 'string' || url === '') return
        try {
          window.open(url, '_blank', 'noopener,noreferrer')
        } catch {
          // A blocked popup leaves the panel as the only surface.
        }
      }

      /**
       * Load the published notes for one DSH NEXT version into the app section.
       * @param version - the version to announce (the offered update, or the installed one on request).
       */
      async function loadAnnouncement(version) {
        if (typeof version !== 'string' || version.trim() === '') return
        const bare = version.trim().replace(/^v/iu, '')
        const existing = state.app.announcement
        if (existing !== null && typeof existing === 'object' && existing.version === bare
          && (existing.status === 'ready' || existing.status === 'loading')) return
        const request = ++announcementRequest
        patchApp({ announcement: { version: bare, status: 'loading', text: null, url: null, error: null } })
        try {
          const found = await fetchReleaseAnnouncement(bare)
          if (request !== announcementRequest) return
          if (found === null) {
            patchApp({ announcement: { version: bare, status: 'empty', text: null, url: RELEASES_URL, error: null } })
          } else {
            patchApp({ announcement: { version: found.version, status: 'ready', text: found.text, url: found.url, error: null } })
          }
        } catch (error) {
          if (request !== announcementRequest) return
          patchApp({ announcement: { version: bare, status: 'error', text: null, url: RELEASES_URL, error: failureText(error) } })
        }
        persist()
      }

      let running = false
      /** Monotonic id, so a slower announcement fetch cannot overwrite a newer one. */
      let announcementRequest = 0

      /**
       * Claim this window's run in shared storage before touching the profile, so
       * two DSH windows never run the package manager at the same time. The claim
       * is a token the winner reads back after a short settle window.
       * @param startedAt - the attempt's timestamp, also the next launch's floor.
       * @returns whether this window won the claim.
       */
      async function claimRun(startedAt) {
        const token = `${startedAt}-${Math.random().toString(36).slice(2, 8)}`
        const stored = readStored()
        writeStored({
          ...stored,
          prefs: state.prefs,
          lastAttemptAt: startedAt,
          claim: token,
          report: stored.report !== undefined ? stored.report : { finishedAt: state.finishedAt },
        })
        await delay(150)
        return readStored().claim === token
      }

      /**
       * Record the Host's step for an update request this window started.
       * @param progress - one `plugin-manager/update-state` event.
       */
      function updateProgress(progress) {
        if (progress === null || typeof progress !== 'object') return
        const name = updateRequests.get(progress.requestId)
        if (name === undefined) return
        patchPlugin(name, { step: typeof progress.step === 'string' ? progress.step : null })
      }

      /**
       * Run one pass over plugins and then the app.
       * @param reason - 'launch' is recorded so the panel can label the run.
       */
      async function run(reason) {
        if (running) return
        running = true
        const startedAt = Date.now()
        if (!(await claimRun(startedAt))) {
          running = false
          update({ note: 'claimed-elsewhere' })
          return
        }
        update({ phase: 'running', reason, startedAt, finishedAt: null, note: null, app: emptyApp(), plugins: [] })
        try {
          if (state.prefs.plugins === true) {
            try {
              await updatePlugins()
            } catch (error) {
              update({ note: failureText(error) })
            }
          }
          if (state.prefs.app === true) {
            try {
              await updateApp(reason)
            } catch (error) {
              patchApp({ phase: 'error', error: failureText(error) })
            }
          } else {
            patchApp({ phase: 'disabled', supported: desktopBridge() !== undefined })
          }
        } finally {
          running = false
          update({ phase: 'done', finishedAt: Date.now() })
          persist()
          collectFacts()
        }
      }

      /** One line per run in the browser console and the Host diagnostics, for support. */
      function collectFacts() {
        try {
          const updated = state.plugins.filter(row => row.status === 'updated' || row.status === 'restart').length
          const failed = state.plugins.filter(row => row.status === 'failed').length
          console.log(`[auto-update] run ${state.reason || 'unknown'}: ${updated} plugin update(s), ${failed} failure(s), app ${state.app.phase}`)
        } catch {
          // Diagnostics must never decide the run.
        }
      }

      /**
       * The instant of the newest check point that has already passed, in local
       * time: midnight, then every eight hours (00:00 / 08:00 / 16:00).
       */
      function lastCheckPoint(now) {
        const date = new Date(now)
        const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
        return midnight + Math.floor(date.getHours() / 8) * CHECK_INTERVAL_MS
      }

      /**
       * Schedule the automatic pass at the next local 00:00 / 08:00 / 16:00 point.
       * If that point already passed since the last successful run, run now — that
       * covers opening the app after a missed slot. An interrupted attempt resumes
       * after 90s, and each completed pass schedules the next point.
       */
      function scheduleLaunchRun() {
        if (launchTimer !== null) return
        const stored = readStored()
        const now = Date.now()
        const lastAttempt = typeof stored.lastAttemptAt === 'number' ? stored.lastAttemptAt : null
        const attemptWait = lastAttempt === null ? 0 : Math.max(0, RETRY_FLOOR_MS - (now - lastAttempt))
        if (attemptWait > 0) {
          launchTimer = window.setTimeout(() => {
            launchTimer = null
            scheduleLaunchRun()
          }, attemptWait + 1000)
          return
        }
        const point = lastCheckPoint(now)
        const report = stored.report !== null && typeof stored.report === 'object' ? stored.report : null
        const finished = report !== null && typeof report.finishedAt === 'number' ? report.finishedAt : 0
        const delay = finished < point ? 0 : point + CHECK_INTERVAL_MS - now
        launchTimer = window.setTimeout(() => {
          launchTimer = null
          console.log(`[auto-update] automatic pass at ${new Date().toISOString()}`)
          void run('launch').then(() => {
            launchTimer = null
            scheduleLaunchRun()
          })
        }, delay)
      }
      /** Turn one preference on or off. */
      function setPreference(key, value) {
        const nextPrefs = { ...state.prefs, [key]: value }
        patch({ prefs: nextPrefs })
        writeStored({ ...readStored(), prefs: nextPrefs })
        if (key === 'appInstall' && value === false && state.app.phase === 'installing') patchApp({ phase: 'ready' })
      }

      /**
       * Install a MutationObserver that clicks the sidebar's "show remaining
       * sessions" buttons whenever they appear. DSH keeps each workspace's
       * watermark in React memory (initial 5, +5 per click, reset on unmount),
       * so re-expanding on every DOM change is the only way to persist it
       * without patching app.asar. A manual "collapse" pauses auto-expansion
       * for the current window; toggling the preference resumes it.
       * @returns a disposer.
       */
      function startSidebarExpander() {
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
        let pausedUntil = 0
        let timer = null
        let disposed = false
        const isOverflow = node => node instanceof HTMLElement
          && node.tagName === 'BUTTON'
          && typeof node.getAttribute('data-row-key') === 'string'
          && node.getAttribute('data-row-key').startsWith('overflow:')
        const expand = () => {
          if (disposed || timer !== null || state.prefs.expandSessions === false || Date.now() < pausedUntil) return
          const buttons = Array.from(document.querySelectorAll('button[data-row-key^="overflow:"]'))
          let clicked = false
          for (const button of buttons) {
            // aria-expanded is true once every session is visible (button reads "Collapse").
            if (button.getAttribute('aria-expanded') === 'true') continue
            const text = (button.textContent ?? '').trim()
            if (/收起|collapse/i.test(text)) continue
            button.click()
            clicked = true
            break
          }
          if (clicked) {
            if (timer !== null) window.clearTimeout(timer)
            timer = window.setTimeout(expand, 150)
          }
        }
        const onClick = event => {
          const target = event.target
          if (!(target instanceof Element)) return
          const button = target.closest('button[data-row-key^="overflow:"]')
          if (!isOverflow(button)) return
          // A click on the expanded ("Collapse") button is an explicit user request.
          if (button.getAttribute('aria-expanded') === 'true') pausedUntil = Date.now() + 60 * 60 * 1000
        }
        document.addEventListener('click', onClick, true)
        const observer = new MutationObserver(() => {
          if (timer !== null) return
          timer = window.setTimeout(() => { timer = null; expand() }, 120)
        })
        observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-expanded', 'data-row-key'] })
        // Refresh the resume state when the preference is toggled.
        const onPref = () => { if (state.prefs.expandSessions !== false) { pausedUntil = 0; expand() } }
        listeners.add(onPref)
        const off = () => { listeners.delete(onPref) }
        expand()
        return () => {
          disposed = true
          observer.disconnect()
          document.removeEventListener('click', onClick, true)
          off()
          if (timer !== null) window.clearTimeout(timer)
        }
      }

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        t,
        whenText,
        run,
        startSidebarExpander,
        scheduleLaunchRun,
        reconcilePlugins: () => reconcileMarketRows(MARKET_UPDATE_PATH),
        installAppNow,
        downloadAndInstall,
        openReleasePage,
        loadAnnouncement,
        openUrl,
        setPreference,
        updateProgress,
        loadAutostart,
        setAutostart,
        /** Re-render after a language switch without touching the report. */
        relocalized(revision) {
          if (revision === state.localeRevision) return
          update({ localeRevision: revision })
        },
        dispose() {
          if (launchTimer !== null) {
            window.clearTimeout(launchTimer)
            launchTimer = null
          }
          listeners.clear()
        },
      }
    }

    /** The page's own styles; unmounting the page removes them. */
    function styles() {
      return h('style', { key: 'styles' }, `
        .dsh-next-auto-update-root { height: 100%; overflow: auto; padding: 20px 24px 40px; color: var(--dsw-alias-label-primary); }
        .dsh-next-auto-update-inner { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
        .dsh-next-auto-update-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
        .dsh-next-auto-update-head-text { min-width: 0; }
        .dsh-next-auto-update-title { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; }
        .dsh-next-auto-update-sub { margin: 2px 0 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
        .dsh-next-auto-update-meta { margin: 2px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
        .dsh-next-auto-update-card { border: 0.5px solid var(--dsw-alias-settings-card-stroke); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); padding: 12px 16px; }
        .dsh-next-auto-update-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
        .dsh-next-auto-update-card-title { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; }
        .dsh-next-auto-update-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
        .dsh-next-auto-update-announcement-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
        .dsh-next-auto-update-announcement { font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 120px; overflow-y: auto; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; }
        .dsh-next-auto-update-announcement.is-expanded { max-height: none; overflow-y: visible; }
        .dsh-next-auto-update-bad { color: var(--dsw-alias-state-error-primary); }
        .dsh-next-auto-update-body { font-size: 13px; line-height: 20px; display: flex; flex-direction: column; gap: 8px; }
        .dsh-next-auto-update-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; overflow-wrap: anywhere; }
        .dsh-next-auto-update-dot { width: 8px; height: 8px; border-radius: 50%; corner-shape: round; flex: none; background: var(--dsw-alias-state-idle-primary); }
        .dsh-next-auto-update-dot[data-tone="busy"] { background: var(--dsw-alias-brand-primary); }
        .dsh-next-auto-update-dot[data-tone="ok"] { background: var(--dsw-alias-state-success-primary); }
        .dsh-next-auto-update-dot[data-tone="warn"] { background: var(--dsw-alias-state-warn-primary); }
        .dsh-next-auto-update-dot[data-tone="bad"] { background: var(--dsw-alias-state-error-primary); }
        .dsh-next-auto-update-button { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: 0.5px solid transparent; border-radius: var(--dsw-radius-sm); box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3)); background: transparent; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: 18px; white-space: nowrap; cursor: pointer; }
        .dsh-next-auto-update-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
        .dsh-next-auto-update-button:active:not(:disabled) { background: var(--dsw-alias-interactive-bg-active); }
        .dsh-next-auto-update-button:disabled { cursor: not-allowed; opacity: 0.4; }
        .dsh-next-auto-update-button:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
        .dsh-next-auto-update-button[data-primary="true"] { border: 0; box-shadow: none; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
        .dsh-next-auto-update-button[data-primary="true"]:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
        .dsh-next-auto-update-rows { display: flex; flex-direction: column; }
        .dsh-next-auto-update-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 2px 12px; padding: 7px 0; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 13px; line-height: 20px; }
        .dsh-next-auto-update-row:first-child { border-top: 0; }
        .dsh-next-auto-update-row-main { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex-wrap: wrap; }
        .dsh-next-auto-update-name { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dsh-next-auto-update-version { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
        .dsh-next-auto-update-detail { grid-column: 1 / -1; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
        .dsh-next-auto-update-state { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
        .dsh-next-auto-update-state[data-tone="busy"] { color: var(--dsw-alias-brand-primary); }
        .dsh-next-auto-update-state[data-tone="ok"] { color: var(--dsw-alias-state-success-primary); }
        .dsh-next-auto-update-state[data-tone="bad"] { color: var(--dsw-alias-state-error-primary); }
        .dsh-next-auto-update-state[data-tone="warn"] { color: var(--dsw-alias-state-warn-primary); }
        .dsh-next-auto-update-pref { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 36px; font-size: 13px; line-height: 20px; border-top: 1px solid var(--dsw-alias-border-l1); }
        .dsh-next-auto-update-pref:first-child { border-top: 0; }
        .dsh-next-auto-update-switch { box-sizing: border-box; position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; corner-shape: round; background: var(--dsw-alias-border-l3); cursor: pointer; }
        .dsh-next-auto-update-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); }
        .dsh-next-auto-update-switch:disabled { cursor: default; opacity: 0.45; }
        .dsh-next-auto-update-switch:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
        .dsh-next-auto-update-knob { display: block; width: 16px; height: 16px; border-radius: 50%; corner-shape: round; background: var(--dsw-alias-switch-thumb); transition: transform 120ms ease; }
        .dsh-next-auto-update-switch[aria-checked="true"] .dsh-next-auto-update-knob { transform: translateX(16px); background: var(--dsw-alias-label-primary-foreground); }
        .dsh-next-auto-update-footer { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); margin: 0; }
      `)
    }

    /** The switch every preference row uses. */
    function Switch({ checked, label, onToggle, disabled }) {
      return h('button', {
        type: 'button',
        className: 'dsh-next-auto-update-switch',
        role: 'switch',
        'aria-checked': checked === true ? 'true' : 'false',
        'aria-label': label,
        disabled: disabled === true,
        onClick: onToggle,
      }, h('span', { className: 'dsh-next-auto-update-knob' }))
    }

    /** The sidebar's entry glyph: a ring around a downward arrow, in the sidebar's own color. */
    function AutoUpdateIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        fill: 'none',
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('circle', { cx: 18, cy: 18, r: 8.6, stroke: 'currentColor', strokeWidth: 2.6 }),
      h('path', { d: 'M18 12.6 18 22.5', stroke: 'currentColor', strokeWidth: 2.7, strokeLinecap: 'round' }),
      h('path', { d: 'M14 18.5 18 22.8 22 18.5', stroke: 'currentColor', strokeWidth: 2.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    /** One plugin row: name, the version move, and the status word. */
    function PluginRow({ row, t }) {
      const tone = row.status === 'updated' || row.status === 'current'
        ? 'ok'
        : row.status === 'failed'
          ? 'bad'
          : row.status === 'restart'
            ? 'warn'
            : row.status === 'checking' || row.status === 'updating'
              ? 'busy'
              : undefined
      const statusKey = {
        checking: 'statusChecking',
        current: 'statusCurrent',
        updating: 'statusUpdating',
        updated: 'statusUpdated',
        restart: 'statusRestart',
        skipped: 'statusSkipped',
        failed: 'statusFailed',
      }[row.status] || 'statusChecking'
      const reasonKey = {
        git: 'reasonGit',
        market: 'reasonMarket',
        'market-busy': 'reasonMarketBusy',
        'not-updatable': 'reasonNotUpdatable',
        'not-found': 'reasonNotFound',
        network: 'reasonNetwork',
        unknown: 'reasonUnknown',
        'bundle-in-use': 'reasonBundleInUse',
        'incompatible-version': 'reasonIncompatibleVersion',
      }[row.reason]
      const explanation = reasonKey !== undefined ? t(reasonKey) : row.reason !== null && row.reason !== undefined ? String(row.reason) : ''
      const stepKey = {
        checking: 'stepChecking',
        removing: 'stepRemoving',
        installing: 'stepInstalling',
        restoring: 'stepRestoring',
      }[row.step]
      const stepText = stepKey !== undefined ? t(stepKey) : ''
      const rollbackText = row.restoredTo !== null && row.restoredTo !== undefined ? t('rolledBack', { version: row.restoredTo }) : ''
      const move = row.to !== null && row.to !== undefined && row.to !== row.from
        ? `${row.from || '?'} → ${row.to}`
        : row.from || ''
      const extra = [stepText, explanation, rollbackText, row.note]
        .filter(part => part !== null && part !== undefined && part !== '')
        .join(' · ')
      return h('div', { className: 'dsh-next-auto-update-row' },
        h('div', { className: 'dsh-next-auto-update-row-main' },
          h('span', { className: 'dsh-next-auto-update-name', title: row.name }, row.name),
          move !== '' ? h('span', { className: 'dsh-next-auto-update-version' }, move) : null),
        h('span', { className: 'dsh-next-auto-update-state', 'data-tone': tone }, t(statusKey)),
        extra !== '' ? h('span', { className: 'dsh-next-auto-update-detail' }, extra) : null)
    }

    /** The Auto update page in the main column. */
    function AutoUpdatePage({ controller }) {
      const snapshot = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot)
      const t = controller.t
      const app = snapshot.app
      const running = snapshot.phase === 'running'
      const [announcementExpanded, setAnnouncementExpanded] = React.useState(false)

      const appText = (() => {
        switch (app.phase) {
          case 'unsupported': return t('appUnsupported')
          case 'disabled': return t('appDisabled')
          case 'checking': return t('appChecking')
          case 'current': return t('appCurrent')
          case 'available': return t('appAvailable', { version: app.version || '?' })
          case 'downloading':
            return app.percent === null || app.percent === undefined
              ? t('appDownloadingUnknown', { version: app.version || '?' })
              : t('appDownloading', { version: app.version || '?', percent: app.percent })
          case 'ready': return t('appReady', { version: app.version || '?' })
          case 'installing': return t('appInstalling', { version: app.version || '?' })
          case 'manual': return t('appManual', { version: app.version || '?' })
          case 'failedBefore': return t('appFailedBefore', { version: app.version || '?' })
          case 'error': return t('appError', { reason: app.error || 'unknown' })
          default: return t('appIdle')
        }
      })()
      const appTone = app.phase === 'current'
        ? 'ok'
        : app.phase === 'error' || app.phase === 'failedBefore'
          ? 'bad'
          : app.phase === 'checking' || app.phase === 'downloading' || app.phase === 'installing'
            ? 'busy'
            : app.phase === 'ready' || app.phase === 'available' || app.phase === 'manual'
              ? 'warn'
              : undefined
      const announcement = app.announcement !== null && typeof app.announcement === 'object' ? app.announcement : null
      // When up to date, the notes belong to the installed version. Only offer a
      // different version's notes when a genuinely newer release is on screen.
      const newerOffer = app.version !== null && app.version !== undefined
        && !sameVersion(app.version, app.current)
        && (app.phase === 'available' || app.phase === 'manual' || app.phase === 'ready'
          || app.phase === 'downloading' || app.phase === 'installing')
        ? app.version : null
      const announcementTarget = newerOffer ?? app.current ?? app.version
      const showAnnouncement = announcement !== null && typeof announcement.version === 'string' && announcement.version !== ''
      // A version with no formal notes falls back to the newest published ones;
      // label them with their own version so the panel never misattributes them.
      const announcementIsFallback = showAnnouncement && typeof announcementTarget === 'string'
        && announcementTarget !== '' && announcement.version !== announcementTarget.replace(/^v/iu, '')
      React.useEffect(() => { setAnnouncementExpanded(false) }, [announcement?.version])
      // A drain-queued market operation can finish after the pass reported a refusal.
      // Recheck failed/deferred rows while the panel is open so the row turns current
      // once the package actually reaches its target version.
      React.useEffect(() => {
        const hasPending = snapshot.plugins.some(row =>
          row.status === 'failed' || (row.status === 'skipped' && row.reason === 'market-busy'))
        if (!hasPending) return
        const deadline = Date.now() + 15 * 60 * 1000
        const timer = window.setInterval(() => {
          if (Date.now() > deadline) { window.clearInterval(timer); return }
          void controller.reconcilePlugins()
        }, 20 * 1000)
        return () => { window.clearInterval(timer) }
      }, [snapshot.plugins])

      return h('div', { className: 'dsh-next-auto-update-root' },
        styles(),
        h('div', { className: 'dsh-next-auto-update-inner' },
          h('div', { className: 'dsh-next-auto-update-head' },
            h('div', { className: 'dsh-next-auto-update-head-text' },
              h('h1', { className: 'dsh-next-auto-update-title' }, t('title')),
              h('p', { className: 'dsh-next-auto-update-sub' }, t('subtitle')),
              h('p', { className: 'dsh-next-auto-update-meta' },
                snapshot.finishedAt !== null && snapshot.finishedAt !== undefined
                  ? `${t('lastRun', { when: controller.whenText(snapshot.finishedAt) })} · ${snapshot.reason === 'manual' ? t('runManual') : t('runAuto')}`
                  : t('neverRun'))),
            h('button', {
              type: 'button',
              className: 'dsh-next-auto-update-button',
              'data-primary': 'true',
              disabled: running,
              onClick: () => { void controller.run('manual') },
            }, running ? t('running') : t('checkNow'))),

          snapshot.note === 'skipped-recent'
            ? h('div', { className: 'dsh-next-auto-update-hint', 'aria-live': 'polite' }, t('skippedRecent'))
            : snapshot.note === 'claimed-elsewhere'
              ? h('div', { className: 'dsh-next-auto-update-hint', 'aria-live': 'polite' }, t('claimedElsewhere'))
              : snapshot.note !== null && snapshot.note !== undefined
                ? h('div', { className: 'dsh-next-auto-update-hint dsh-next-auto-update-bad', 'aria-live': 'polite' }, t('pluginError', { reason: snapshot.note }))
                : null,

          h('section', { className: 'dsh-next-auto-update-card' },
            h('div', { className: 'dsh-next-auto-update-card-head' },
              h('h2', { className: 'dsh-next-auto-update-card-title' }, t('appSection'))),
            h('div', { className: 'dsh-next-auto-update-body' },
              h('div', { className: 'dsh-next-auto-update-line', role: 'status', 'aria-live': 'polite' },
                h('span', { className: 'dsh-next-auto-update-dot', 'data-tone': appTone }),
                h('span', null, appText)),
              h('div', { className: 'dsh-next-auto-update-hint' },
                app.current !== null && app.current !== undefined
                  ? t('currentVersion', { version: app.current })
                  : t('versionUnknown')),
              showAnnouncement && announcement.status === 'loading'
                ? h('div', { className: 'dsh-next-auto-update-hint' }, t('announcementLoading'))
                : null,
              showAnnouncement && announcement.status === 'ready'
                ? h('div', null,
                    announcementIsFallback
                      ? h('div', { className: 'dsh-next-auto-update-hint' }, t('announcementFallback'))
                      : null,
                    h('div', { className: 'dsh-next-auto-update-line' },
                      h('div', { className: 'dsh-next-auto-update-announcement-title' },
                        `${t('announcementTitle')} · ${announcement.version}`),
                      typeof announcement.text === 'string' && announcement.text.length > 240
                        ? h('button', {
                            type: 'button',
                            className: 'dsh-next-auto-update-button',
                            onClick: () => { setAnnouncementExpanded(value => !value) },
                          }, announcementExpanded ? t('announcementLess') : t('announcementMore'))
                        : null),
                    h('div', { className: `dsh-next-auto-update-announcement${announcementExpanded ? ' is-expanded' : ''}` }, announcement.text),
                    h('div', { className: 'dsh-next-auto-update-line' },
                      h('button', {
                        type: 'button',
                        className: 'dsh-next-auto-update-button',
                        onClick: () => { controller.openUrl(announcement.url) },
                      }, t('announcementSource'))))
                : null,
              showAnnouncement && announcement.status === 'empty'
                ? h('div', { className: 'dsh-next-auto-update-hint' }, t('announcementEmpty'))
                : null,
              showAnnouncement && announcement.status === 'error'
                ? h('div', { className: 'dsh-next-auto-update-hint dsh-next-auto-update-bad' },
                    t('announcementFailed', { reason: announcement.error || 'unknown' }))
                : null,
              announcementTarget && (!showAnnouncement || announcement.status === 'error' || announcement.status === 'empty')
                ? h('div', { className: 'dsh-next-auto-update-line' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-next-auto-update-button',
                      onClick: () => { void controller.loadAnnouncement(announcementTarget) },
                    }, t('announcementView')))
                : null,
              app.phase === 'available'
                ? h('div', { className: 'dsh-next-auto-update-line' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-next-auto-update-button',
                      'data-primary': 'true',
                      onClick: () => { void controller.downloadAndInstall() },
                    }, t('downloadAndInstall')))
                : null,
              app.phase === 'ready' || app.phase === 'failedBefore'
                ? app.phase === 'ready' && snapshot.prefs.appInstall === true
                  ? h('div', { className: 'dsh-next-auto-update-hint' }, t('appInstallingSoon', { version: app.version || '?' }))
                  : h('div', { className: 'dsh-next-auto-update-line' },
                      h('button', {
                        type: 'button',
                        className: 'dsh-next-auto-update-button',
                        'data-primary': 'true',
                        onClick: () => { void controller.installAppNow() },
                      }, app.phase === 'failedBefore' ? t('installAgain') : t('installNow')),
                      app.phase === 'failedBefore'
                        ? h('button', {
                            type: 'button',
                            className: 'dsh-next-auto-update-button',
                            onClick: () => { controller.openReleasePage() },
                          }, t('releasePage'))
                        : null)
                : null,
              app.phase === 'failedBefore'
                ? h('div', { className: 'dsh-next-auto-update-hint' }, t('appLockHint'))
                : null,
              app.phase === 'manual'
                ? h('div', { className: 'dsh-next-auto-update-line' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-next-auto-update-button',
                      onClick: () => { controller.openReleasePage() },
                    }, t('releasePage')))
                : null)),

          h('section', { className: 'dsh-next-auto-update-card', 'aria-busy': running ? 'true' : 'false' },
            h('div', { className: 'dsh-next-auto-update-card-head' },
              h('h2', { className: 'dsh-next-auto-update-card-title' }, t('pluginsSection')),
              h('span', { className: 'dsh-next-auto-update-hint' }, running ? t('checkingList') : '')),
            snapshot.plugins.length === 0
              ? h('div', { className: 'dsh-next-auto-update-hint' },
                  running
                    ? t('checkingList')
                    : snapshot.finishedAt === null || snapshot.finishedAt === undefined ? t('notChecked') : t('none'))
              : h('div', { className: 'dsh-next-auto-update-rows' },
                  snapshot.plugins.map(row => h(PluginRow, { key: row.name, row, t })))),

          h('section', { className: 'dsh-next-auto-update-card' },
            h('div', { className: 'dsh-next-auto-update-card-head' },
              h('h2', { className: 'dsh-next-auto-update-card-title' }, t('prefsSection'))),
            h('div', null,
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefAutostart')),
                h(Switch, {
                  checked: snapshot.autostart.enabled === true,
                  label: t('prefAutostart'),
                  disabled: snapshot.autostart.status !== 'ready' || snapshot.autostart.busy === true,
                  onToggle: () => { void controller.setAutostart(snapshot.autostart.enabled !== true, snapshot.autostart.silent !== false) },
                })),
              snapshot.autostart.status === 'ready'
                ? h('div', { className: 'dsh-next-auto-update-hint' },
                    snapshot.autostart.enabled === true ? t('autostartOn') : t('autostartOff'))
                : snapshot.autostart.status === 'unsupported'
                  ? h('div', { className: 'dsh-next-auto-update-hint' }, t('autostartUnsupported'))
                  : null,
              snapshot.autostart.status === 'ready' && snapshot.autostart.enabled === true
                ? h('div', { className: 'dsh-next-auto-update-pref' },
                    h('span', null, t('prefAutostartSilent')),
                    h(Switch, {
                      checked: snapshot.autostart.silent !== false,
                      label: t('prefAutostartSilent'),
                      disabled: snapshot.autostart.busy === true,
                      onToggle: () => { void controller.setAutostart(true, snapshot.autostart.silent === false) },
                    }))
                : null,
              snapshot.autostart.status === 'ready' && snapshot.autostart.enabled === true
                ? h('div', { className: 'dsh-next-auto-update-hint' },
                    snapshot.autostart.silent !== false ? t('autostartSilentOn') : t('autostartSilentOff'))
                : null,
              snapshot.autostart.error !== null && snapshot.autostart.error !== undefined
                ? h('div', { className: 'dsh-next-auto-update-hint dsh-next-auto-update-bad' }, t('autostartFailed', { reason: snapshot.autostart.error }))
                : null,
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefPlugins')),
                h(Switch, {
                  checked: snapshot.prefs.plugins === true,
                  label: t('prefPlugins'),
                  onToggle: () => { controller.setPreference('plugins', snapshot.prefs.plugins !== true) },
                })),
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefApp')),
                h(Switch, {
                  checked: snapshot.prefs.app === true,
                  label: t('prefApp'),
                  onToggle: () => { controller.setPreference('app', snapshot.prefs.app !== true) },
                })),
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefAppInstall')),
                h(Switch, {
                  checked: snapshot.prefs.appInstall === true,
                  label: t('prefAppInstall'),
                  onToggle: () => { controller.setPreference('appInstall', snapshot.prefs.appInstall !== true) },
                })),
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefPrerelease')),
                h(Switch, {
                  checked: snapshot.prefs.prerelease === true,
                  label: t('prefPrerelease'),
                  onToggle: () => { controller.setPreference('prerelease', snapshot.prefs.prerelease !== true) },
                })),
              h('div', { className: 'dsh-next-auto-update-pref' },
                h('span', null, t('prefExpandSessions')),
                h(Switch, {
                  checked: snapshot.prefs.expandSessions !== false,
                  label: t('prefExpandSessions'),
                  onToggle: () => { controller.setPreference('expandSessions', snapshot.prefs.expandSessions === false) },
                })))),

          h('p', { className: 'dsh-next-auto-update-footer' }, t('footer'))))
    }



    return {
      inject: ['slots', 'locale', 'remote', 'remote.pluginManager', 'remoteAccess', 'remote.schedule'],

      /**
       * Contribute the sidebar entry and its page, then start the launch run once
       * the current Peer may list the installed bundles.
       * @param ctx - the browser plugin context.
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: DICTS.zh, en: DICTS.en }), 'auto-update: dictionaries')
        const controller = createController(ctx)
        ctx.effect(() => () => { controller.dispose() }, 'auto-update: controller')
        ctx.effect(() => controller.startSidebarExpander(), 'auto-update: sidebar expander')
        const offLocale = ctx.locale.subscribe(() => { controller.relocalized(ctx.locale.getSnapshot().revision) })
        ctx.effect(() => offLocale, 'auto-update: locale')

        const contributions = function* () {
          yield ctx.remote.$on('plugin-manager/update-state', progress => { controller.updateProgress(progress) })
          yield ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            inject: () => ({ controller }),
          }, AutoUpdatePage))
          yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 10,
            label: () => controller.t('panel'),
          }, AutoUpdateIcon))
          controller.scheduleLaunchRun()
          void controller.loadAutostart()
        }

        let dispose
        if (ctx.remoteAccess !== undefined && typeof ctx.remoteAccess.whenAccess === 'function') {
          dispose = ctx.remoteAccess.whenAccess('pluginManager/listBundles', contributions)
        } else {
          const iterator = contributions()
          const disposers = []
          for (let step = iterator.next(); !step.done; step = iterator.next()) {
            if (typeof step.value === 'function') disposers.push(step.value)
          }
          dispose = () => {
            for (const disposer of disposers.reverse()) {
              try {
                disposer()
              } catch {
                // Every contribution the gate kept must still be removed.
              }
            }
          }
        }
        ctx.effect(() => dispose, 'auto-update: contributions')
      },
    }
  },
})
