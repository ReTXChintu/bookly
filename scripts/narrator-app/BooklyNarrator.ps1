# Bookly Narrator: a tray app that keeps the narration relay running on this laptop.
#
# It runs `node scripts/narrate.mjs --watch` in the background (no window), restarts it if it stops,
# and shows what it is doing in the tray icon: grey starting, green waiting for books, gold while a
# book is being narrated (with the book and how far it is), red when something needs a look. A
# notification pops up when a book is done or fails. Right-click the icon for the menu.
#
# Installed by install.ps1 (Start menu entry, and start when you sign in). Windows PowerShell 5.1.

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Studio = 'https://book-ly.duckdns.org:50006/admin'
$Home_ = Join-Path $env:LOCALAPPDATA 'Bookly'
$LogFile = Join-Path $Home_ 'narrator.log'
$StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Bookly Narrator.lnk'
New-Item -ItemType Directory -Force -Path $Home_ | Out-Null

# One copy at a time.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\BooklyNarrator', [ref]$created)
if (-not $created) {
    [System.Windows.Forms.MessageBox]::Show('Bookly Narrator is already running. Look for the book icon in the tray.', 'Bookly Narrator') | Out-Null
    exit
}

function Find-Node {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @('C:\nvm4w\nodejs\node.exe', "$env:ProgramFiles\nodejs\node.exe")) { if (Test-Path $p) { return $p } }
    return $null
}
$Node = Find-Node

# --- the tray icon, drawn here: an open book in gold on the night colour, with a status dot ---------
$Colors = @{
    starting = [System.Drawing.Color]::FromArgb(140, 138, 163)
    live     = [System.Drawing.Color]::FromArgb(95, 211, 160)
    working  = [System.Drawing.Color]::FromArgb(245, 181, 68)
    problem  = [System.Drawing.Color]::FromArgb(255, 122, 107)
    paused   = [System.Drawing.Color]::FromArgb(140, 138, 163)
}
function New-BookIcon([System.Drawing.Color]$dot) {
    $bmp = New-Object System.Drawing.Bitmap 32, 32
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $night = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(11, 12, 22))
    $g.FillEllipse($night, 0, 0, 31, 31)
    $gold = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(245, 181, 68)), 2.2
    $gold.LineJoin = 'Round'
    # two pages meeting at the spine
    $g.DrawPolygon($gold, [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 6, 10), (New-Object System.Drawing.PointF 15.5, 11.5), (New-Object System.Drawing.PointF 15.5, 23), (New-Object System.Drawing.PointF 6, 21.5)))
    $g.DrawPolygon($gold, [System.Drawing.PointF[]]@((New-Object System.Drawing.PointF 26, 10), (New-Object System.Drawing.PointF 16.5, 11.5), (New-Object System.Drawing.PointF 16.5, 23), (New-Object System.Drawing.PointF 26, 21.5)))
    $ring = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(11, 12, 22))
    $g.FillEllipse($ring, 19, 19, 13, 13)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $dot), 21, 21, 9, 9)
    $g.Dispose()
    return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$Icons = @{}
foreach ($k in $Colors.Keys) { $Icons[$k] = New-BookIcon $Colors[$k] }

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $Icons.starting
$tray.Text = 'Bookly Narrator · starting'
$tray.Visible = $true

# --- the relay process ---------------------------------------------------------------------------
$script:proc = $null
$script:paused = $false
$script:state = 'starting'
$script:detail = 'Starting'
$script:logPos = 0
$script:restartAt = [DateTime]::MinValue

function Start-Relay {
    if (-not $Node) { Set-Status 'problem' 'Node.js not found'; return }
    Add-Content -Path $LogFile -Value ("`r`n--- " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' Bookly Narrator started the relay ---') -Encoding UTF8
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $env:ComSpec
    # cmd only to append the relay's output to the log; the window stays hidden.
    $psi.Arguments = '/d /c ""' + $Node + '" "' + (Join-Path $Repo 'scripts\narrate.mjs') + '" --watch >> "' + $LogFile + '" 2>&1"'
    $psi.WorkingDirectory = $Repo
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $script:proc = [System.Diagnostics.Process]::Start($psi)
    Set-Status 'starting' 'Connecting to the server'
}

function Stop-Relay {
    if ($script:proc -and -not $script:proc.HasExited) {
        # The whole tree: cmd, node and any ssh/scp it is running. The narration itself carries on on the Mac.
        & taskkill.exe /T /F /PID $script:proc.Id 2>&1 | Out-Null
    }
    $script:proc = $null
}

function Set-Status([string]$state, [string]$detail) {
    $script:state = $state
    $script:detail = $detail
    $tray.Icon = $Icons[$state]
    $text = "Bookly Narrator · $detail"
    if ($text.Length -gt 63) { $text = $text.Substring(0, 62) + [char]0x2026 }
    $tray.Text = $text
    $statusItem.Text = $detail
}

function Notify([string]$title, [string]$text, [string]$kind) {
    $tray.BalloonTipTitle = $title
    $tray.BalloonTipText = $text
    $tray.BalloonTipIcon = $kind
    $tray.ShowBalloonTip(6000)
}

# Reads what the relay printed since last time, and turns its last lines into the icon's state.
function Read-Log {
    if (-not (Test-Path $LogFile)) { return }
    $fs = [System.IO.File]::Open($LogFile, 'Open', 'Read', 'ReadWrite')
    try {
        if ($script:logPos -gt $fs.Length) { $script:logPos = 0 }
        $fs.Seek($script:logPos, 'Begin') | Out-Null
        $reader = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
        $new = $reader.ReadToEnd()
        $script:logPos = $fs.Position
    } finally { $fs.Close() }
    foreach ($raw in ($new -split "`r?`n")) {
        $line = ($raw -replace '^\s*\d{1,2}:\d{2}:\d{2}( [AP]M)?\s+', '').Trim()
        if (-not $line -or $line.StartsWith('---')) { continue }
        if ($line -match '^(.+?): (\d+)%, (\d+) of (\d+) chapters') { Set-Status 'working' ("Narrating " + $Matches[1] + " · " + $Matches[2] + "%") }
        elseif ($line -match '^(.+?): done, (\d+) chapters') { Set-Status 'live' ("Done: " + $Matches[1]); Notify 'Narration finished' ($Matches[1] + ' is ready to play, ' + $Matches[2] + ' chapters.') 'Info' }
        elseif ($line -match '^(.+?): failed: (.+)$') { Set-Status 'problem' ("Failed: " + $Matches[1]); Notify 'Narration stopped' ($Matches[1] + ': ' + $Matches[2]) 'Warning' }
        elseif ($line -match '^(.+?): (copying the EPUB|resuming|already narrating)') { Set-Status 'working' ("Starting " + $Matches[1]) }
        elseif ($line -match 'connection problem') { Set-Status 'problem' 'Connection problem, retrying' }
        elseif ($line -match 'paused or cancelled|; stopped on') { Set-Status 'live' 'Stopped from the website' }
        elseif ($line -match '^Server .*watching') { Set-Status 'live' 'Live · waiting for books' }
        elseif ($line -match 'not "laptop"') { Set-Status 'problem' 'Server is not in laptop mode' }
        elseif ($line -match 'Set the server first') { Set-Status 'problem' 'Server not set up' }
    }
}

# --- the menu ------------------------------------------------------------------------------------
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$statusItem = $menu.Items.Add('Starting')
$statusItem.Enabled = $false
$menu.Items.Add('-') | Out-Null
$openItem = $menu.Items.Add('Open the narration studio')
$openItem.add_Click({ Start-Process $Studio })
$logItem = $menu.Items.Add('Show the log')
$logItem.add_Click({ if (Test-Path $LogFile) { Start-Process notepad.exe -ArgumentList "`"$LogFile`"" } })
$pauseItem = $menu.Items.Add('Pause the relay')
$pauseItem.add_Click({
    if ($script:paused) {
        $script:paused = $false
        $pauseItem.Text = 'Pause the relay'
        Start-Relay
    } else {
        $script:paused = $true
        Stop-Relay
        $pauseItem.Text = 'Resume the relay'
        Set-Status 'paused' 'Paused · books wait on the server'
    }
})
$startupItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Start when I sign in'
$startupItem.Checked = Test-Path $StartupLink
$startupItem.add_Click({
    if (Test-Path $StartupLink) { Remove-Item $StartupLink -Force; $startupItem.Checked = $false }
    else { & (Join-Path $PSScriptRoot 'install.ps1') -StartupOnly; $startupItem.Checked = Test-Path $StartupLink }
})
$menu.Items.Add($startupItem) | Out-Null
$menu.Items.Add('-') | Out-Null
$quitItem = $menu.Items.Add('Quit')
$quitItem.add_Click({
    Stop-Relay
    $tray.Visible = $false
    [System.Windows.Forms.Application]::Exit()
})
$tray.ContextMenuStrip = $menu
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq 'Left') { Start-Process $Studio } })

# --- every 2 seconds: read the log, and restart the relay if it stopped ---------------------------
if (Test-Path $LogFile) { $script:logPos = (Get-Item $LogFile).Length }
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
    try {
        Read-Log
        if (-not $script:paused -and $script:proc -and $script:proc.HasExited) {
            $script:proc = $null
            $script:restartAt = (Get-Date).AddSeconds(30)
            Set-Status 'problem' 'The relay stopped; restarting in 30 s'
        }
        if (-not $script:paused -and -not $script:proc -and (Get-Date) -ge $script:restartAt) { Start-Relay }
    } catch {
        Set-Status 'problem' $_.Exception.Message
    }
})
$timer.Start()

Start-Relay
[System.Windows.Forms.Application]::Run()

Stop-Relay
$tray.Dispose()
$mutex.ReleaseMutex()
