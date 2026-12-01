param([int]$PreviousServerId = 0, [switch]$CloseApplication)

$ErrorActionPreference = 'Stop'

$project = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
$launcher = Join-Path $project 'CutClip.exe'
$server = Join-Path $project 'src\server.cjs'
$bundledNode = Join-Path $project '.runtime\node.exe'
if (!(Test-Path -LiteralPath $launcher -PathType Leaf) -or !(Test-Path -LiteralPath $server -PathType Leaf)) {
    throw 'Execute este script na pasta do Cut Clip.'
}

if ($CloseApplication) {
    # Close only the browser window using this workspace's dedicated browser profile.
    $profile = Join-Path $project '.runtime\browser-profile'
    $profileArgument = '(?:^|\s)"?--user-data-dir="?' + [regex]::Escape($profile) + '(?:-chrome)?"?(?:\s|$)'
    # The profile folder is used only by the Cut Clip window, so every browser process started with it belongs to the app.
    # Title and start-time checks were dropped: Chrome in --app mode changes the title and they rarely matched.
    $owned = @(Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe' OR Name = 'chrome.exe'" -ErrorAction Stop |
        Where-Object CommandLine -Match $profileArgument)
    foreach ($candidate in $owned) {
        $process = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
        if ($process -and !$process.HasExited -and $process.MainWindowHandle -ne [IntPtr]::Zero) { [void]$process.CloseMainWindow() }
    }
    Start-Sleep -Seconds 3
    foreach ($candidate in $owned) {
        $process = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
        if ($process -and !$process.HasExited -and $process.ProcessName -in @('msedge', 'chrome')) {
            Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue
        }
    }
    exit 0
}

$sha = [System.Security.Cryptography.SHA256]::Create()
try {
    $workspace = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($project.ToLowerInvariant()))).Replace('-', '').ToLowerInvariant()
} finally {
    $sha.Dispose()
}

function Get-CutClipAddress {
    foreach ($port in 4173..4177) {
        $address = "http://127.0.0.1:$port"
        try {
            $health = Invoke-RestMethod -Uri "$address/api/health" -TimeoutSec 1
            if ($health.workspace -eq $workspace) { return $address }
        } catch {
            continue
        }
    }
}

$instances = @()
if ($PreviousServerId) {
    $previous = Get-Process -Id $PreviousServerId -ErrorAction SilentlyContinue
    if ($previous -and $previous.ProcessName -eq 'node' -and !$previous.WaitForExit(10000)) {
        throw 'O servidor anterior ainda nao terminou de encerrar.'
    }
} else {
    # Match absolute server paths or the bundled Node running src\server.cjs from the launcher.
    $absoluteArgument = '(?:^|\s)"?' + [regex]::Escape($server) + '"?(?:\s|$)'
    $relativeArgument = '(?:^|\s)"?(?:\.\\)?(?:src\\)?server\.cjs"?(?:\s|$)'
    try {
        $processes = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop)
    } catch {
        if (@(Get-Process -ErrorAction Stop | Where-Object ProcessName -eq 'node').Count) {
            throw 'O Windows nao permitiu confirmar quais processos Node pertencem ao Cut Clip. Nenhum processo foi encerrado.'
        }
        $processes = @()
    }
    $instances = @($processes | Where-Object {
        $_.CommandLine -match $absoluteArgument -or
            ($_.ExecutablePath -eq $bundledNode -and $_.CommandLine -match $relativeArgument)
    })
}
if (!$instances.Count -and (Get-CutClipAddress)) {
    throw 'O servidor respondeu, mas o processo correspondente nao foi identificado. Nenhum processo foi encerrado.'
}

$windowTitle = '^Cut Clip\s+[-\u2013\u2014]\s+Central de opera'
function Get-CutClipWindow {
    Get-Process -Name msedge,chrome -ErrorAction SilentlyContinue | Where-Object {
        $_.MainWindowTitle -match $windowTitle
    }
}
$oldWindows = @(Get-CutClipWindow)
foreach ($candidate in $instances) {
    $process = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
    if (!$process) { continue }
    $ageDifference = ($process.StartTime.ToUniversalTime() - ([datetime]$candidate.CreationDate).ToUniversalTime()).TotalSeconds
    if ($process.ProcessName -ne 'node' -or [Math]::Abs($ageDifference) -gt 2) {
        throw 'A identidade do processo mudou. Reinicio interrompido.'
    }
    Stop-Process -InputObject $process
    if (!$process.WaitForExit(8000)) { throw 'O servidor antigo nao encerrou a tempo.' }
}
foreach ($window in $oldWindows) {
    $window.Refresh()
    if (!$window.HasExited -and $window.MainWindowTitle -match $windowTitle) { [void]$window.CloseMainWindow() }
}

Start-Process -FilePath $launcher -WorkingDirectory $project -WindowStyle Hidden
$address = $null
$nichesReady = $false
$deadline = (Get-Date).AddSeconds(20)
do {
    if (!$address) { $address = Get-CutClipAddress }
    if ($address) {
        try {
            $niches = Invoke-RestMethod -Uri "$address/api/niches" -TimeoutSec 1
            $nichesReady = $null -ne $niches.PSObject.Properties['profiles']
        } catch {
            $nichesReady = $false
        }
        if ($nichesReady -and (Get-CutClipWindow)) {
            Write-Output "Servidor ativo em $address, API de nichos respondendo e janela do Cut Clip aberta."
            exit 0
        }
    }
    Start-Sleep -Milliseconds 300
} while ((Get-Date) -lt $deadline)
if ($address -and !$nichesReady) { throw "Servidor ativo em $address, mas a API de nichos nao respondeu. Confira se a versao atual do servidor foi iniciada." }
if ($address) { throw "Servidor ativo em $address. A janela do aplicativo nao foi localizada." }
throw 'O aplicativo foi iniciado, mas o servidor local nao respondeu a tempo.'
