# Reste eines RESQSIM-Laufs beenden – gemeinsam für den Start (Reste eines früheren Laufs, z. B. Fenster mit X geschlossen)
# und „RESQSIM beenden“. Beendet nur, was eindeutig zu RESQSIM gehört; anderes ffmpeg/cloudflared auf dem Laptop bleibt:
#   Hub          python mit „resqsim_hub“ in der Befehlszeile, der auf dem Port lauscht
#   MediaMTX     mit der Konfiguration aus dem Datenordner (apps\resqsim-hub\data\mediamtx.json)
#   cloudflared  Tunnel auf http://localhost:<Port>
#   ffmpeg       mit Dateien im Datenordner oder Streams vom Medienserver (127.0.0.1:8554)
# Einbinden: . "$PSScriptRoot\cleanup-resqsim.ps1"; Stop-ResqsimProcesses -Port 8000 -DataDir <Ordner> [-SkipHub]
# Liefert die Namen der beendeten Prozesse.

function Stop-ResqsimProcesses {
  param([int]$Port = 8000, [string]$DataDir = (Join-Path $PSScriptRoot '..\apps\resqsim-hub\data'), [int]$RtspPort = 8554, [switch]$SkipHub)
  $dir = [System.IO.Path]::GetFullPath($DataDir).TrimEnd('\')
  $stopped = @()
  $procs = @(Get-CimInstance Win32_Process -Filter "Name='python.exe' or Name='mediamtx.exe' or Name='cloudflared.exe' or Name='ffmpeg.exe'" -ErrorAction SilentlyContinue)

  if (-not $SkipHub) {
    $listen = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($p in $procs | Where-Object { $_.Name -eq 'python.exe' -and $listen -contains $_.ProcessId -and $_.CommandLine -like '*resqsim_hub*' }) {
      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $stopped += 'Hub'
    }
  }
  foreach ($p in $procs) {
    $cl = [string]$p.CommandLine
    $mine = switch ($p.Name) {
      'mediamtx.exe' { $cl -like "*$dir\*" }
      'cloudflared.exe' { $cl -match "--url\s+http://(localhost|127\.0\.0\.1):$Port(\s|$)" }
      'ffmpeg.exe' { $cl -like "*$dir\*" -or $cl -match "127\.0\.0\.1:$RtspPort\b" }
      default { $false }
    }
    if ($mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; $stopped += $p.Name -replace '\.exe$', '' }
  }
  return $stopped
}
