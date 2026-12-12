#!/usr/bin/env pwsh
<#
.SYNOPSIS
Cut a release and let GitHub Actions publish it to npm.

.DESCRIPTION
Bumps the version, folds the changelog section, commits, tags, and pushes. The tag
triggers .github/workflows/publish.yml, which publishes through npm trusted publishing:
no token, no one-time password, nothing to rotate. The script then waits for that run and
prints its result.

.PARAMETER Bump
Which digit to raise: patch, minor, or major.

.PARAMETER Notes
Release notes for the new version. When the changelog still has an "## Unreleased"
section that section is renamed instead, and this text is ignored.

.PARAMETER DryRun
Print every step and change nothing.

# The script behaves the same on Windows PowerShell 5.1 and on PowerShell 7: it never uses
# `Set-Content -Encoding utf8`, whose meaning changed between the two.

.EXAMPLE
./scripts/release.ps1 -Bump patch

# The script behaves the same on Windows PowerShell 5.1 and on PowerShell 7: it never uses
# `Set-Content -Encoding utf8`, whose meaning changed between the two.

.EXAMPLE
./scripts/release.ps1 -Bump minor -Notes "Start at sign-in now minimizes to the taskbar."
#>
[CmdletBinding()]
param(
  [ValidateSet('patch', 'minor', 'major')]
  [string] $Bump = 'patch',
  [string] $Notes = '',
  [switch] $DryRun
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

function Step([string] $message) {
  Write-Host "== $message" -ForegroundColor Cyan
}

# Native commands do not stop this script on failure, so every git step goes through here:
# a refused commit or push must end the release loudly instead of being reported as success.
function Invoke-Git {
  param([Parameter(Mandatory = $true)][string[]] $GitArgs)
  & git @GitArgs
  if ($LASTEXITCODE -ne 0) { throw "git $($GitArgs -join ' ') failed with exit code $LASTEXITCODE" }
}

if (-not (Test-Path (Join-Path $repo 'package.json'))) { throw "package.json not found in $repo" }
if (-not (Test-Path (Join-Path $repo '.github/workflows/publish.yml'))) { throw 'publish workflow missing' }

$dirty = (git status --porcelain)
if ($LASTEXITCODE -ne 0) { throw "git status failed with exit code $LASTEXITCODE (is this directory a trusted safe.directory for this user?)" }
if ($dirty) { throw "working tree is not clean:`n$dirty" }

$pkg = Get-Content -Raw (Join-Path $repo 'package.json') | ConvertFrom-Json
$current = [version]$pkg.version
$next = switch ($Bump) {
  'major' { "$($current.Major + 1).0.0" }
  'minor' { "$($current.Major).$($current.Minor + 1).0" }
  default { "$($current.Major).$($current.Minor).$($current.Build + 1)" }
}
$tag = "v$next"

Step "release $($pkg.name) $($pkg.version) -> $next"
if ($DryRun) { Write-Host "would tag $tag and push; nothing changed" -ForegroundColor Yellow; return }

$pkgJsonPath = Join-Path $repo 'package.json'
$raw = Get-Content -Raw $pkgJsonPath
$raw = $raw -replace '("version"\s*:\s*")[^"]+(")', ('${1}' + $next + '${2}')
[System.IO.File]::WriteAllText($pkgJsonPath, $raw, (New-Object System.Text.UTF8Encoding($false)))

$changePath = Join-Path $repo 'CHANGELOG.md'
$change = Get-Content -Raw $changePath
if ($change -match '(?m)^## Unreleased\s*$') {
  $change = $change -replace '(?m)^## Unreleased\s*$', "## $next"
  Step "changelog: renamed the Unreleased section to $next"
} elseif ($Notes.Trim().Length -gt 0) {
  $anchor = [regex]::Match($change, '(?m)^## \d')
  if (-not $anchor.Success) { throw 'no version section found in CHANGELOG.md' }
  $insert = "## $next`r`n`r`n$($Notes.Trim())`r`n`r`n"
  $change = $change.Insert($anchor.Index, $insert)
  Step "changelog: added a $next section"
} else {
  throw 'nothing to note: give -Notes or leave an "## Unreleased" section in CHANGELOG.md'
}
[System.IO.File]::WriteAllText($changePath, $change, (New-Object System.Text.UTF8Encoding($false)))

# Windows PowerShell writes a UTF-8 BOM with `-Encoding utf8`, and the desktop app parses
# these files as strict JSON, so a BOM makes it skip the plugin entirely. Prove the bytes
# before anything is committed.
foreach ($written in @($pkgJsonPath, $changePath)) {
  $bytes = [System.IO.File]::ReadAllBytes($written)
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
    throw "$written was written with a byte order mark"
  }
}
Step 'verifying package.json parses'
$parsed = Get-Content -Raw $pkgJsonPath | ConvertFrom-Json
if ($parsed.version -ne $next) { throw "package.json says $($parsed.version), expected $next" }

Step 'committing'
Invoke-Git @('add', 'package.json', 'CHANGELOG.md')
Invoke-Git @('commit', '-m', "Release $next", '-m', $Notes)

Step "tagging $tag"
Invoke-Git @('tag', '-a', $tag, '-m', "Release $next")

Step 'pushing main and the tag'
Invoke-Git @('push', 'origin', 'main')
Invoke-Git @('push', 'origin', $tag)

Step 'waiting for the publish workflow'
# The release reaches for the repository token git already stores, so the script needs no
# gh binary and no new credential.
$credential = "protocol=https`nhost=github.com`n`n" | git credential fill 2>$null
$token = ($credential | Select-String '^password=').Line -replace 'password=', ''
$token = $token.Trim()
$slug = $pkg.repository.url -replace '^git\+https://github.com/', '' -replace '\.git$', ''
$headers = @{ Authorization = "Bearer $token"; Accept = 'application/vnd.github+json'; 'User-Agent' = 'release-script' }
if ([string]::IsNullOrWhiteSpace($token)) { throw 'git credential fill returned no GitHub token' }
$run = $null
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 6
  # Filter by the tag name: an unfiltered "latest run" happily reports the previous
  # release's already-completed run when this push produced no run (or none yet).
  $runs = Invoke-RestMethod -Uri "https://api.github.com/repos/$slug/actions/runs?branch=$tag&per_page=1" -Headers $headers -TimeoutSec 25
  $run = $runs.workflow_runs[0]
  if ($null -eq $run) {
    Write-Host ("  {0} s: waiting for a run on $tag to appear" -f ($i * 6))
    continue
  }
  Write-Host ("  {0} s: {1}" -f ($i * 6), $run.status)
  if ($run.status -eq 'completed') { break }
}
if (-not $run) { throw "no workflow run appeared for $tag within six minutes; the tag push did not trigger a publish. Check the Actions tab." }
if ($run.conclusion -eq 'success') {
  Write-Host "published $($pkg.name)@$next" -ForegroundColor Green
  Write-Host "https://www.npmjs.com/package/$($pkg.name)/v/$next"
} else {
  Write-Host "workflow finished as $($run.conclusion); $($run.html_url)" -ForegroundColor Red
  exit 1
}
