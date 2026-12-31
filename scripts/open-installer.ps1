# Close DSH NEXT and its supervisor family, then open the installer for a manual run.
# Written by dsh-next-auto-update; runs detached so it survives the app it closes.
param([Parameter(Mandatory = $true)][string] $InstallerPath)

$ErrorActionPreference = "Continue"
$log = "H:\DSH\.dsh\logs\manual-install-open.log"
$appDir = "C:\Users\1\AppData\Local\Programs\DSH NEXT"
$appExe = Join-Path $appDir "DSH NEXT.exe"
$asar = Join-Path $appDir "resources\app.asar"
$launcher = Join-Path $env:USERPROFILE ".dsh\chrome-bridge\host\run.bat"
$backup = "$launcher.dsh-auto-update-disabled"
$disabled = $false

# Step out of the install folder immediately.
$safeDir = $env:WINDIR
if ([string]::IsNullOrWhiteSpace($safeDir)) { $safeDir = "C:\" }
try { Set-Location -LiteralPath $safeDir -ErrorAction Stop } catch { }

function Log([string] $msg) {
  try { Add-Content -LiteralPath $log -Value ("{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg) -Encoding utf8 } catch { }
}
function Get-BridgeHosts {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.CommandLine -and ($_.CommandLine -match "chrome-bridge\\host\\host\.js" -or $_.CommandLine -match "chrome-bridge\\host\\run\.bat")
  }
}
function Test-InstallFolderLocked {
  foreach ($path in @($appExe, $asar)) {
    try {
      $stream = [System.IO.File]::Open($path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
      $stream.Close()
    } catch { return $true }
  }
  return $false
}

Log "=== close processes and open installer ==="
if (-not (Test-Path -LiteralPath $InstallerPath)) { Log "FAILED: installer missing: $InstallerPath"; exit 1 }
Log "installer: $InstallerPath"

try {
  if (Test-Path -LiteralPath $launcher) {
    try { Move-Item -LiteralPath $launcher -Destination $backup -Force; $disabled = $true; Log "launcher disabled" } catch { }
  }
  foreach ($b in @(Get-BridgeHosts)) { Stop-Process -Id $b.ProcessId -Force -ErrorAction SilentlyContinue }
  $unlockedAt = 0
  for ($i = 0; $i -lt 20; $i++) {
    foreach ($name in @("DSH NEXT", "Agents Anywhere", "dsh-cua-windows", "meshcall-router")) {
      Stop-Process -Name $name -Force -ErrorAction SilentlyContinue
    }
    foreach ($b in @(Get-BridgeHosts)) { Stop-Process -Id $b.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
    if (-not (Test-InstallFolderLocked)) { $unlockedAt = $i + 1; break }
  }
  if (Test-InstallFolderLocked) { Log "WARNING: install folder still locked after 20s" }
  else { Log "install folder unlocked after ${unlockedAt}s" }

  # Open the installer window for the user; no /S, no silent install.
  Log "opening installer"
  Start-Process -FilePath $InstallerPath
  Log "installer opened"
} catch {
  Log ("FAILED: " + $_.Exception.Message)
} finally {
  if ($disabled) {
    try { Move-Item -LiteralPath $backup -Destination $launcher -Force; Log "launcher restored" } catch { }
  }
  Log "=== done ==="
}
