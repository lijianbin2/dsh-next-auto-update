# Start DSH NEXT and keep its window hidden, so a sign-in launch leaves only the
# tray icon.
#
# DSH NEXT takes no silent-start flag, so this launcher starts the app and hides
# the main window with user32's ShowWindow. It runs from scripts/start-silent.vbs,
# which wscript starts without a console.
#
# The launcher is idempotent: with the app already running it does nothing, because
# a second instance would only take the single-instance lock and quit.

param(
  [string] $AppDir = 'C:\Users\1\AppData\Local\Programs\DSH NEXT',
  [string] $LogPath = '',
  [int] $WaitSeconds = 45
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

function Get-AppProcesses {
  Get-Process -Name 'DSH NEXT' -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and $_.Path.StartsWith($AppDir, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }
  }
}

if (-not (Test-Path -LiteralPath $appExe)) {
  Write-Log "missing executable: $appExe"
  exit 1
}

# Single instance: an already running app is exactly the state a sign-in launch wants.
if (@(Get-AppProcesses).Count -gt 0) {
  Write-Log 'already running; nothing to start'
  exit 0
}

Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class DshWindow {
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
}
'@

Write-Log "starting $appExe"
Start-Process -FilePath $appExe | Out-Null

$deadline = (Get-Date).AddSeconds($WaitSeconds)
$hidden = 0
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 400
  $windows = Get-Process -Name 'DSH NEXT' -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }
  foreach ($process in $windows) {
    try {
      if ([DshWindow]::IsWindowVisible($process.MainWindowHandle)) {
        [DshWindow]::ShowWindow($process.MainWindowHandle, 0) | Out-Null
        $hidden++
      }
    } catch { }
  }
  # Stop once a window existed and has stayed hidden for a few consecutive passes.
  if ($hidden -ge 3) { break }
}

Write-Log ('hid the main window {0} time(s)' -f $hidden)
exit 0
