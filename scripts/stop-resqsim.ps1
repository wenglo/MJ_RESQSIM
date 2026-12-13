# MJ_RESQSIM beenden: laufende Aufnahme sauber abschließen, dann Hub, MediaMTX, Tunnel und Aufnahme-ffmpeg stoppen.
param([int]$Port = 8000)
$ErrorActionPreference = 'Continue'
$Hub = Join-Path $PSScriptRoot '..\apps\resqsim-hub'

Write-Host 'MJ_RESQSIM wird beendet …' -ForegroundColor Cyan

# 1) Laufende Aufnahme regulär stoppen (Dateien werden fertiggestellt)
try {
  $rec = Invoke-RestMethod "http://127.0.0.1:$Port/api/recording" -TimeoutSec 3
  if ($rec.status.active) {
    Write-Host '  Aufnahme läuft – wird gestoppt und fertiggestellt …'
    Invoke-RestMethod "http://127.0.0.1:$Port/api/recording/stop" -Method Post -TimeoutSec 60 | Out-Null
    for ($i = 0; $i -lt 60; $i++) {
      $r = Invoke-RestMethod "http://127.0.0.1:$Port/api/recordings" -TimeoutSec 3
      if (-not ($r.items | Where-Object { $_.state -ne 'ready' })) { break }
      Start-Sleep 1
    }
  }
} catch { }

# 2) Hub (Python-Prozess auf dem Port)
$hubPids = Get-NetTCPConnection -LocalPort $Port -State Listen -EA SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($procId in $hubPids) { Stop-Process -Id $procId -Force -EA SilentlyContinue; Write-Host "  Hub beendet (PID $procId)" }

# 3) Hilfsprogramme – nur die von RESQSIM (MediaMTX/Tunnel ganz, ffmpeg nur mit RESQSIM-Daten/-Streams)
$dataDir = (Resolve-Path $Hub).Path
foreach ($name in 'mediamtx', 'cloudflared') {
  Get-Process $name -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force; Write-Host "  $name beendet" }
}
Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe'" -EA SilentlyContinue |
  Where-Object { $_.CommandLine -match '127\.0\.0\.1:8554' -or $_.CommandLine -like "*$dataDir*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue; Write-Host '  ffmpeg beendet' }

Write-Host 'Fertig – alles beendet.' -ForegroundColor Green
