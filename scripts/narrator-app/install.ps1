# Installs Bookly Narrator on this laptop: a Start menu entry, starting when you sign in, and starts it now.
#
#   powershell -ExecutionPolicy Bypass -File scripts\narrator-app\install.ps1               install and start
#   powershell -ExecutionPolicy Bypass -File scripts\narrator-app\install.ps1 -Uninstall    stop it and remove it
#   (the app's own "Start when I sign in" menu item calls this with -StartupOnly)
#
# Nothing is copied: the entries run BooklyNarrator.ps1 from this repo, so it stays up to date with git.
param([switch]$Uninstall, [switch]$StartupOnly)

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

$App = Join-Path $PSScriptRoot 'BooklyNarrator.ps1'
$Home_ = Join-Path $env:LOCALAPPDATA 'Bookly'
$Launcher = Join-Path $Home_ 'BooklyNarrator.vbs'
$IconFile = Join-Path $Home_ 'BooklyNarrator.ico'
$MenuLink = Join-Path ([Environment]::GetFolderPath('Programs')) 'Bookly Narrator.lnk'
$StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Bookly Narrator.lnk'

function Stop-Narrator {
    $apps = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*BooklyNarrator.ps1*' }
    foreach ($p in $apps) {
        # The app and its relay (cmd -> node -> ssh). Narration already running on the Mac carries on.
        & taskkill.exe /T /F /PID $p.ProcessId 2>&1 | Out-Null
    }
}

if ($Uninstall) {
    Stop-Narrator
    foreach ($f in @($MenuLink, $StartupLink, $Launcher, $IconFile)) { if (Test-Path $f) { Remove-Item $f -Force } }
    Write-Host 'Bookly Narrator is stopped and removed. Its log stays in' (Join-Path $Home_ 'narrator.log')
    exit
}

New-Item -ItemType Directory -Force -Path $Home_ | Out-Null

# The launcher runs the app with no console window at all (a shortcut to powershell.exe would flash one).
$vbs = 'CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ""' + $App + '""", 0, False'
Set-Content -Path $Launcher -Value $vbs -Encoding ASCII

# The icon for the shortcuts: the gold open book on the night colour.
if (-not (Test-Path $IconFile)) {
    $bmp = New-Object System.Drawing.Bitmap 64, 64
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(11, 12, 22))), 0, 0, 63, 63)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(245, 181, 68)), 4.4
    $pen.LineJoin = 'Round'
    $g.DrawPolygon($pen, [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 12, 20), (New-Object System.Drawing.PointF 31, 23), (New-Object System.Drawing.PointF 31, 46), (New-Object System.Drawing.PointF 12, 43)))
    $g.DrawPolygon($pen, [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 52, 20), (New-Object System.Drawing.PointF 33, 23), (New-Object System.Drawing.PointF 33, 46), (New-Object System.Drawing.PointF 52, 43)))
    $g.Dispose()
    $icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
    $fs = [System.IO.File]::Create($IconFile)
    $icon.Save($fs)
    $fs.Close()
}

function New-Link([string]$path) {
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($path)
    $link.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
    $link.Arguments = '"' + $Launcher + '"'
    $link.WorkingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
    $link.IconLocation = $IconFile
    $link.Description = 'Keeps the Bookly narration relay running'
    $link.Save()
}

New-Link $StartupLink
if ($StartupOnly) { exit }
New-Link $MenuLink

Stop-Narrator
Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList ('"' + $Launcher + '"')
Write-Host 'Bookly Narrator is installed and running: look for the book icon in the tray (it may be under the ^ arrow).'
Write-Host 'It starts by itself when you sign in. Right-click the icon for the menu.'
