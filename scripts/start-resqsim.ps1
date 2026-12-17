# MJ_RESQSIM starten: prüft/installiert alles Nötige, baut die Weboberfläche und startet den Hub
# (Monitor, Instruktor, Publikum, Zentrale, Kameras; öffentlicher Tunnel bei Bedarf in der Zentrale).
# Aufruf: Doppelklick auf "RESQSIM_starten.cmd" oder "npm start". Optionen: -Tunnel (gleich öffentlich) -NoBrowser -Port 8000
param([switch]$Tunnel, [switch]$NoTunnel, [switch]$NoBrowser, [int]$Port = 0)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Hub = Join-Path $Root 'apps\resqsim-hub'
Set-Location $Root

function Step($t) { Write-Host "`n» $t" -ForegroundColor Cyan }
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function Find-Exe($name, $extra) {
  if (Have $name) { return $true }
  foreach ($p in $extra) { if (Test-Path $p) { return $true } }
  $wg = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  return [bool](Get-ChildItem $wg -Recurse -Filter "$name.exe" -ErrorAction SilentlyContinue | Select-Object -First 1)
}
function Ensure-Tool($name, $wingetId, $extra = @()) {
  if (Find-Exe $name $extra) { return }
  Write-Host "  $name fehlt – installiere ($wingetId) …"
  winget install --id $wingetId -e --silent --accept-source-agreements --accept-package-agreements | Out-Host
  Refresh-Path
}

Step 'Programme prüfen'
if (-not (Have 'node')) { Ensure-Tool 'node' 'OpenJS.NodeJS.LTS' }
# Node-Version: Vite/Rolldown/Vitest brauchen eine neuere als z. B. 20.0 (Mindestversion: engines.node in package.json)
node scripts/check-node.mjs
if ($LASTEXITCODE -ne 0) {
  if (Have 'nvm') {
    # nvm direkt an der Konsole starten: mit umgeleiteter Ausgabe (| Out-Host) meldet nvm-windows „should be run from a terminal“
    # und tut nichts. Genaue Version, weil ältere nvm-windows-Versionen „22“ allein nicht kennen.
    $all = Invoke-RestMethod 'https://nodejs.org/dist/index.json'   # erst zuweisen: PowerShell 5.1 reicht die Liste sonst als Ganzes weiter
    $v = ($all | Where-Object { $_.version -like 'v22.*' } | Select-Object -First 1).version.TrimStart('v')
    Write-Host "  Node zu alt – installiere Node $v über nvm …"
    $nvm = (Get-Command nvm).Source
    Start-Process $nvm -ArgumentList 'install', $v -NoNewWindow -Wait
    Start-Process $nvm -ArgumentList 'use', $v -NoNewWindow -Wait   # fragt nach Administratorrechten (Verknüpfung unter Programme\nodejs)
  } else {
    Write-Host '  Node zu alt – aktualisiere (OpenJS.NodeJS.LTS) …'
    winget upgrade --id OpenJS.NodeJS.LTS -e --silent --accept-source-agreements --accept-package-agreements | Out-Host
    if ($LASTEXITCODE -ne 0) { winget install --id OpenJS.NodeJS.LTS -e --silent --accept-source-agreements --accept-package-agreements | Out-Host }
    Refresh-Path
  }
  node scripts/check-node.mjs
  if ($LASTEXITCODE -ne 0) {
    throw 'Node ist zu alt. Bitte in einer PowerShell als Administrator "nvm install 22.12.0" und "nvm use 22.12.0" ausführen (ohne nvm: Node 22 von https://nodejs.org) und RESQSIM_starten.cmd neu starten.'
  }
}
if (-not (Have 'python')) { Ensure-Tool 'python' 'Python.Python.3.12' }
Ensure-Tool 'ffmpeg' 'Gyan.FFmpeg'
Ensure-Tool 'mediamtx' 'bluenviron.mediamtx'
Ensure-Tool 'cloudflared' 'Cloudflare.cloudflared' @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe")

Step 'Node-Pakete'
if (-not (Test-Path (Join-Path $Root 'node_modules'))) { npm install | Out-Host }

Step 'Python-Umgebung'
$Venv = Join-Path $Hub '.venv'
$Py = Join-Path $Venv 'Scripts\python.exe'
if (-not (Test-Path $Py)) { python -m venv $Venv }
$Req = Join-Path $Hub 'requirements.txt'
$Stamp = Join-Path $Venv '.req-hash'
$hash = (Get-FileHash $Req).Hash
if (-not (Test-Path $Stamp) -or (Get-Content $Stamp) -ne $hash) {
  & $Py -m pip install --disable-pip-version-check -q -r $Req
  if ($LASTEXITCODE -ne 0) { throw 'pip install fehlgeschlagen' }
  Set-Content $Stamp $hash
}

Step 'Weboberfläche bauen'
npm run build:web --silent | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Build fehlgeschlagen (npm run build:web)' }

Step 'Hub starten (Beenden mit Strg+C)'
$hubArgs = @('-m', 'resqsim_hub')
if ($Tunnel -and -not $NoTunnel) { $hubArgs += '--tunnel' }  # sonst: Tunnel per Knopf in der Zentrale
if (-not $NoBrowser) { $hubArgs += '--open' }
if ($Port) { $hubArgs += @('--port', $Port) }
Set-Location $Hub
& $Py @hubArgs
