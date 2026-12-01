$ErrorActionPreference = 'Stop'

$project = Split-Path -Parent $PSScriptRoot
$node = Join-Path $project '.runtime\node.exe'
$relay = Join-Path $project 'src\kick\kick-relay.cjs'
if (!(Test-Path -LiteralPath $node -PathType Leaf) -or !(Test-Path -LiteralPath $relay -PathType Leaf)) {
    throw 'Execute este script na pasta completa do Cut Clip.'
}

$port = 8080
if ($env:PORT -and (![int]::TryParse($env:PORT, [ref]$port) -or $port -lt 1 -or $port -gt 65535)) {
    throw 'A variavel PORT deve conter uma porta entre 1 e 65535.'
}
$env:PORT = [string]$port

if (!$env:KICK_CLIENT_ID) { $env:KICK_CLIENT_ID = (Read-Host 'Client ID da Kick').Trim() }
if (!$env:KICK_CLIENT_SECRET) {
    $secret = Read-Host 'Client Secret da Kick' -AsSecureString
    try { $env:KICK_CLIENT_SECRET = [pscredential]::new('Kick', $secret).GetNetworkCredential().Password }
    finally { $secret.Dispose() }
}
if (!$env:KICK_CLIENT_ID -or !$env:KICK_CLIENT_SECRET) {
    throw 'Preencha o Client ID e o Client Secret exibidos na pagina Developer da Kick.'
}

if (!$env:CUT_CLIP_KICK_KEY) {
    $env:CUT_CLIP_KICK_KEY = & $node -p "require('node:crypto').randomBytes(32).toString('hex')"
    if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel gerar a chave do receptor.' }
}
if ($env:CUT_CLIP_KICK_KEY -cnotmatch '^[!-~]{32,512}$') {
    throw 'A chave do receptor deve ter de 32 a 512 caracteres ASCII, sem espacos.'
}

$logs = Join-Path ([IO.Path]::GetTempPath()) ('cutclip-kick-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $logs | Out-Null
$output = Join-Path $logs 'receptor.log'
$errors = Join-Path $logs 'erro.log'
$process = Start-Process -FilePath $node -ArgumentList ('"' + $relay + '"') -WorkingDirectory $project `
    -WindowStyle Hidden -RedirectStandardOutput $output -RedirectStandardError $errors -PassThru

$address = "http://127.0.0.1:$port"
$ready = "Receptor da Kick ativo. Teste em $address/health"
$deadline = [datetime]::UtcNow.AddSeconds(10)
do {
    if ($process.HasExited) {
        $failure = Get-Content -LiteralPath $errors -Raw
        if ($failure -match 'EADDRINUSE') {
            throw "A porta $port ja esta em uso. Confira se o receptor ja roda em $address/health."
        }
        throw "O receptor encerrou ao iniciar. Consulte o erro em $errors."
    }
    if ((Get-Content -LiteralPath $output) -contains $ready) {
        Write-Output "Receptor da Kick ativo em $address (PID $($process.Id))."
        Write-Output "Chave para colar no Cut Clip: $env:CUT_CLIP_KICK_KEY"
        return
    }
    Start-Sleep -Milliseconds 150
} while ([datetime]::UtcNow -lt $deadline)

if (!$process.HasExited) { Stop-Process -InputObject $process -ErrorAction SilentlyContinue }
throw "O receptor nao confirmou a inicializacao. Consulte o erro em $errors."
