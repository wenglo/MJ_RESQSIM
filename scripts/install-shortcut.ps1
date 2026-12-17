# Startmenü-Einträge für MJ_RESQSIM anlegen. Das Startskript ruft das mit -IfMissing bei jedem Start auf: fehlt der Eintrag
# oder zeigt er auf einen anderen Ordner (Repo verschoben), wird er angelegt – andere Benutzer und Laptops brauchen nur einmal
# RESQSIM_starten.cmd. Wer die Einträge mit -Remove entfernt, bekommt sie nicht ungefragt zurück (bis zum nächsten Aufruf ohne -Remove).
#   „RESQSIM“          startet alles (Prüfungen, Hub, Zentrale im Browser); Fenster minimiert, Fehler als Meldungsfenster.
#                      Läuft RESQSIM schon, öffnet ein Klick nur die Zentrale.
#   „RESQSIM beenden“  schließt eine laufende Aufnahme ab und beendet Hub, MediaMTX, Tunnel und ffmpeg.
# An die Taskleiste: im Startmenü Rechtsklick auf „RESQSIM“ → „An Taskleiste anheften“ (Windows lässt das nur von Hand zu).
# Aufruf: powershell -ExecutionPolicy Bypass -File scripts\install-shortcut.ps1 [-Desktop] [-Remove] [-IfMissing]
# -Dir/-StateDir: anderer Startmenü- bzw. Merk-Ordner (für Tests)
param([switch]$Desktop, [switch]$Remove, [switch]$IfMissing, [string]$Dir = '', [string]$StateDir = '')
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Icon = Join-Path $PSScriptRoot 'resqsim.ico'
$PowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Programs = if ($Dir) { $Dir } else { [Environment]::GetFolderPath('Programs') }   # Startmenü des Benutzers, ohne Administratorrechte
$Folders = @($Programs) + $(if ($Desktop) { [Environment]::GetFolderPath('Desktop') } else { @() })
$State = if ($StateDir) { $StateDir } else { Join-Path $env:LOCALAPPDATA 'MJ_RESQSIM' }
$OptOut = Join-Path $State 'no-shortcut'   # da: Benutzer hat die Einträge bewusst entfernt
$start = Join-Path $PSScriptRoot 'start-resqsim.ps1'
$stop = Join-Path $PSScriptRoot 'stop-resqsim.ps1'

$Shell = New-Object -ComObject WScript.Shell
if ($IfMissing) {
  if (Test-Path $OptOut) { return }
  $lnk = Join-Path $Programs 'RESQSIM.lnk'
  if ((Test-Path $lnk) -and $Shell.CreateShortcut($lnk).Arguments -like "*`"$start`"*") { return }   # da und zeigt hierher
}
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
  New-Link $dir 'RESQSIM' "-NoProfile -ExecutionPolicy Bypass -File `"$start`"" 'MJ_RESQSIM starten (Hub und Zentrale)' 7
  New-Link $dir 'RESQSIM beenden' "-NoProfile -ExecutionPolicy Bypass -Command `"& '$stop'; Start-Sleep 3`"" 'MJ_RESQSIM beenden (Aufnahme abschließen, Hub stoppen)' 1
}
if ($Remove) {
  New-Item -ItemType Directory -Force $State | Out-Null
  Set-Content $OptOut 'Startmenü-Einträge von Hand entfernt – kein automatisches Anlegen beim Start' -Encoding UTF8
} else {
  if (Test-Path $OptOut) { Remove-Item $OptOut }
  Write-Host "`nFertig. Im Startmenü 'RESQSIM' suchen, Rechtsklick -> 'An Taskleiste anheften'." -ForegroundColor Green
}
