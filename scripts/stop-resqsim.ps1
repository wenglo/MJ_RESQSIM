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

# 2) Hub und Hilfsprogramme – nur die von RESQSIM (gemeinsam mit dem Start: cleanup-resqsim.ps1)
. (Join-Path $PSScriptRoot 'cleanup-resqsim.ps1')
$done = @(Stop-ResqsimProcesses -Port $Port -DataDir (Join-Path $Hub 'data'))
foreach ($n in $done) { Write-Host "  $n beendet" }

Write-Host 'Fertig – alles beendet.' -ForegroundColor Green
