# Start DSH NEXT minimized, so a sign-in launch does not put a window in your face
# but still shows a taskbar button that says it is running.
#
# DSH NEXT takes no silent-start flag, so this launcher starts the app and minimizes
# its main window with user32's ShowWindow. It runs from start-silent.vbs, which
# wscript starts without a console.
#
# The launcher is idempotent: with the app already running it does nothing, because
# a second instance would only take the single-instance lock and quit.

param(
  [string] $AppDir = 'C:\Users\1\AppData\Local\Programs\DSH NEXT',
  [string] $DataDirectory = '',
  [string] $LogPath = '',
  [int] $WaitSeconds = 45,
  # How long to wait for the data directory to appear before giving up on this launch.
  [int] $DataWaitSeconds = 300,
  [int] $DataPollSeconds = 1,
  # 1 minimizes the window; 0 starts it normally.
  [int] $Minimize = 1
)

$ErrorActionPreference = 'Continue'
$appExe = Join-Path $AppDir 'DSH NEXT.exe'
if ([string]::IsNullOrWhiteSpace($LogPath)) {
  $LogPath = Join-Path (Split-Path -Parent $AppDir) 'dsh-next-start-silent.log'
}

function Write-Log([string] $message) {
  try {
    Add-Content -LiteralPath $LogPath -Value ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message) -Encoding utf8
  } catch { }
}

function Get-DshDataDirectory {
  # Mirror the desktop app's own resolution: the choice it recorded wins, then its
  # environment variable, then DSH_HOME, then the default home directory. Reading it
  # here means the launcher follows a changed data directory instead of a stale path
  # captured when the switch was turned on.
  $locationFile = Join-Path $env:APPDATA 'DSH NEXT\home\desktop-next-location.json'
  try {
    if (Test-Path -LiteralPath $locationFile) {
      $recorded = Get-Content -LiteralPath $locationFile -Raw -ErrorAction Stop | ConvertFrom-Json
      if ($recorded -and $recorded.home -and $recorded.home.Trim().Length -gt 0) { return $recorded.home }
    }
  } catch { }
  foreach ($candidate in @($env:DSH_DESKTOP_NEXT_HOME, $env:DSH_HOME)) {
    if ($candidate -and $candidate.Trim().Length -gt 0) { return $candidate }
  }
  if ($env:USERPROFILE) { return (Join-Path $env:USERPROFILE '.dsh') }
  return ''
}
function Get-AppProcesses {
  Get-Process -Name 'DSH NEXT' -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.StartsWith($AppDir, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }
  }
}

if (-not (Test-Path -LiteralPath $appExe)) {
  Write-Log "missing executable: $appExe"
  exit 1
}

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DshWindow {
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);
}
'@

function Get-AppWindows {
  Get-AppProcesses | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }
}

function Show-TaskbarWindow {
  # Show the window if another start path left it hidden, then minimize rather
  # than hide so the taskbar button stays visible. Returns the minimize count.
  param([int] $Wait = 45)
  if (-not $launchedAt) { $script:launchedAt = Get-Date }
  $script:windowSeen = $false
  $deadline = (Get-Date).AddSeconds($Wait)
  $minimized = 0
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 400
    $windows = @(Get-AppWindows)
    if ($windows.Count -gt 0 -and -not $script:windowSeen) {
      $script:windowSeen = $true
      Write-Log ('window appeared {0:N1} s after start' -f (((Get-Date) - $launchedAt).TotalSeconds))
    }
    foreach ($process in $windows) {
      try {
        $handle = $process.MainWindowHandle
        if (-not [DshWindow]::IsWindowVisible($handle)) {
          [DshWindow]::ShowWindow($handle, 5) | Out-Null
        }
        if (-not [DshWindow]::IsIconic($handle)) {
          [DshWindow]::ShowWindow($handle, 6) | Out-Null
          $minimized++
        } elseif ([DshWindow]::IsWindowVisible($handle)) {
          $minimized++
        }
      } catch { }
    }
    if ($minimized -ge 3) { break }
  }
  Write-Log ('minimized the main window {0} time(s)' -f $minimized)
  return $minimized
}

function Set-TaskbarMinimized {
  param([int] $Wait = 45)
  if (@(Get-AppWindows).Count -eq 0) {
    # --next-background starts the Host with only a tray icon and no window.
    # A second start without that flag asks the running single instance to open.
    Write-Log 'no window on the running instance; asking it to open'
    Start-Process -FilePath $appExe | Out-Null
    if ((Show-TaskbarWindow -Wait 15) -gt 0) { return }
  }
  Show-TaskbarWindow -Wait $Wait | Out-Null
}

# Single instance: another start path may have launched the app with --next-background
# (hidden, no taskbar button). Ensure its window is on the taskbar as minimized.
if (@(Get-AppProcesses).Count -gt 0) {
  Write-Log 'already running; ensuring the taskbar window'
  if ($Minimize -eq 1) { Set-TaskbarMinimized }
  exit 0
}

# Wait for the data directory before starting anything. DSH NEXT asks which data
# directory to use when the recorded one is unreachable, and that native dialog appears
# whether or not the window is shown; not starting the app is the only way to keep a
# sign-in launch quiet while the drive is still missing.
if ([string]::IsNullOrWhiteSpace($DataDirectory)) {
  $DataDirectory = Get-DshDataDirectory
  if (-not [string]::IsNullOrWhiteSpace($DataDirectory)) { Write-Log "data directory in use: $DataDirectory" }
}
if (-not [string]::IsNullOrWhiteSpace($DataDirectory)) {
  if (-not (Test-Path -LiteralPath $DataDirectory)) {
    Write-Log "waiting up to $DataWaitSeconds s for the data directory: $DataDirectory"
    $dataDeadline = (Get-Date).AddSeconds($DataWaitSeconds)
    while ((Get-Date) -lt $dataDeadline) {
      Start-Sleep -Seconds $DataPollSeconds
      if (@(Get-AppProcesses).Count -gt 0) {
        Write-Log 'started by someone else while waiting; nothing to do'
        exit 0
      }
      if (Test-Path -LiteralPath $DataDirectory) { break }
    }
    if (-not (Test-Path -LiteralPath $DataDirectory)) {
      Write-Log "data directory still missing after $DataWaitSeconds s; not starting"
      exit 0
    }
    Write-Log 'data directory appeared; continuing'
  }
}


Write-Log "starting $appExe"
$launchedAt = Get-Date
$script:windowSeen = $false
Start-Process -FilePath $appExe | Out-Null

if ($Minimize -ne 1) {
  Write-Log 'started without minimizing'
  exit 0
}

Set-TaskbarMinimized
exit 0
