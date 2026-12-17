# Startmenü-Einträge für MJ_RESQSIM anlegen (einmalig; erneut ausführen, wenn der Repo-Ordner verschoben wurde):
#   „RESQSIM“          startet alles (Prüfungen, Hub, Zentrale im Browser); Fenster minimiert, Fehler als Meldungsfenster.
#                      Läuft RESQSIM schon, öffnet ein Klick nur die Zentrale.
#   „RESQSIM beenden“  schließt eine laufende Aufnahme ab und beendet Hub, MediaMTX, Tunnel und ffmpeg.
# An die Taskleiste: im Startmenü Rechtsklick auf „RESQSIM“ → „An Taskleiste anheften“ (Windows lässt das nur von Hand zu).
# Aufruf: powershell -ExecutionPolicy Bypass -File scripts\install-shortcut.ps1 [-Desktop] [-Remove]
param([switch]$Desktop, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Icon = Join-Path $PSScriptRoot 'resqsim.ico'
$PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Programs = [Environment]::GetFolderPath('Programs')   # Startmenü des Benutzers, keine Administratorrechte nötig
$Folders = @($Programs) + $(if ($Desktop) { [Environment]::GetFolderPath('Desktop') } else { @() })

$Shell = New-Object -ComObject WScript.Shell
function New-Link($dir, $name, $arguments, $description, $windowStyle) {
  $path = Join-Path $dir "$name.lnk"
  $l = $Shell.CreateShortcut($path)
  $l.TargetPath = $PowerShell
  $l.Arguments = $arguments
  $l.WorkingDirectory = $Root
  $l.IconLocation = "$Icon,0"
  $l.Description = $description
  $l.WindowStyle = $windowStyle   # 1 normal, 7 minimiert
  $l.Save()
  Write-Host "  angelegt: $path"
}

foreach ($dir in $Folders) {
  foreach ($name in 'RESQSIM', 'RESQSIM beenden') {
    $p = Join-Path $dir "$name.lnk"
    if (Test-Path $p) { Remove-Item $p }
  }
  if ($Remove) { Write-Host "  entfernt aus $dir"; continue }
  $start = Join-Path $PSScriptRoot 'start-resqsim.ps1'
  $stop = Join-Path $PSScriptRoot 'stop-resqsim.ps1'
  New-Link $dir 'RESQSIM' "-NoProfile -ExecutionPolicy Bypass -File `"$start`"" 'MJ_RESQSIM starten (Hub und Zentrale)' 7
  New-Link $dir 'RESQSIM beenden' "-NoProfile -ExecutionPolicy Bypass -Command `"& '$stop'; Start-Sleep 3`"" 'MJ_RESQSIM beenden (Aufnahme abschließen, Hub stoppen)' 1
}
if (-not $Remove) {
  Write-Host "`nFertig. Im Startmenü 'RESQSIM' suchen, Rechtsklick -> 'An Taskleiste anheften'." -ForegroundColor Green
}
