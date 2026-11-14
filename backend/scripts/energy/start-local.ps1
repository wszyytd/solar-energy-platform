#Requires -Version 7.0
[CmdletBinding()]
param(
    [string]$Distribution = 'Ubuntu-22.04',
    [ValidateRange(1,65535)][int]$RedisPort = 6380,
    [ValidateRange(1,65535)][int]$BackendPort = 8080,
    [ValidateRange(5,180)][int]$TimeoutSeconds = 60
)
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$jar = Join-Path $repo 'ruoyi-admin\target\ruoyi-admin.jar'
if (-not (Test-Path -LiteralPath $jar)) { throw 'Build the backend first: mvn package -DskipTests' }
if (-not (Test-Path -LiteralPath (Join-Path $repo '.local\backend.properties')) -and -not $env:ENERGY_DB_PASSWORD) {
    throw 'Configure .local/backend.properties or ENERGY_DB_PASSWORD and ENERGY_JWT_SECRET first; see docs/energy/local-development.md'
}
$listener = @(Get-NetTCPConnection -State Listen -LocalPort $BackendPort -ErrorAction SilentlyContinue)
if ($listener.Count) {
    $processId = $listener[0].OwningProcess
    $command = (Get-CimInstance Win32_Process -Filter "ProcessId=$processId").CommandLine
    if ($command -and $command.Contains($jar)) {
        try {
            $running = Invoke-RestMethod -Uri "http://127.0.0.1:$BackendPort/captchaImage" -TimeoutSec 5 -NoProxy
            if ($running.code -ne 200 -or -not $running.img) { throw 'not ready' }
            $businessReady = Invoke-RestMethod -Uri "http://127.0.0.1:$BackendPort/api/v1/energy/health/ready" -TimeoutSec 5 -NoProxy
            if ($businessReady.code -ne 200 -or -not $businessReady.data.ready) { throw 'energy dependencies not ready' }
        } catch { throw "This backend owns port $BackendPort but is not ready; inspect runtime logs. No additional backend was started." }
        Write-Output "This backend is already listening on port $BackendPort (PID $processId)."
        exit 0
    }
    throw "Port $BackendPort is occupied by another process (PID $processId); no process was stopped."
}
$java = (Get-Command java -ErrorAction Stop).Source
$mysql = Get-Service MySQL80 -ErrorAction Stop
if ($mysql.Status -ne 'Running') { Start-Service MySQL80 }
$runtime = Join-Path $repo 'runtime'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
# A systemd service alone does not keep this WSL distribution running.
$keepAliveFile = Join-Path $runtime 'wsl-keepalive.pid'
$keepAlive = $null
if (Test-Path -LiteralPath $keepAliveFile) {
    $savedId = Get-Content -LiteralPath $keepAliveFile -Raw
    if ($savedId.Trim() -match '^\d+$') {
        $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$($savedId.Trim())" -ErrorAction SilentlyContinue
        if ($candidate -and $candidate.Name -eq 'wsl.exe' -and $candidate.CommandLine.Contains($Distribution) -and $candidate.CommandLine.Contains('sleep infinity')) { $keepAlive = $candidate }
    }
}
if (-not $keepAlive) {
    $keepAlive = Start-Process -FilePath 'wsl.exe' -ArgumentList @('-d',('"' + $Distribution + '"'),'--exec','/bin/sleep','infinity') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtime 'wsl-keepalive.stdout.log') -RedirectStandardError (Join-Path $runtime 'wsl-keepalive.stderr.log')
    $keepAlive.Id | Set-Content -LiteralPath $keepAliveFile
}
& wsl.exe -d $Distribution -u root -- service redis-server start | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not start Redis in $Distribution." }
$redisReply = (& wsl.exe -d $Distribution -- redis-cli -p $RedisPort ping | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $redisReply -ne 'PONG') { throw "WSL Redis did not respond on port $RedisPort." }
$client = [Net.Sockets.TcpClient]::new()
try {
    $connect = $client.ConnectAsync('127.0.0.1', $RedisPort)
    if (-not $connect.Wait(5000)) { throw 'Windows cannot connect to WSL Redis.' }
    $stream = $client.GetStream(); $stream.ReadTimeout = 5000
    $request = [Text.Encoding]::ASCII.GetBytes("*1`r`n`$4`r`nPING`r`n")
    $stream.Write($request, 0, $request.Length)
    $reader = [IO.StreamReader]::new($stream)
    if ($reader.ReadLine() -ne '+PONG') { throw 'Windows Redis PING failed.' }
} finally { $client.Dispose() }
$env:ENERGY_REDIS_PORT = [string]$RedisPort
$env:ENERGY_SERVER_PORT = [string]$BackendPort
$process = Start-Process -FilePath $java -ArgumentList @('-Dfile.encoding=UTF-8','-jar',('"' + $jar + '"')) -WorkingDirectory $repo -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtime 'backend.stdout.log') -RedirectStandardError (Join-Path $runtime 'backend.stderr.log')
$process.Id | Set-Content -LiteralPath (Join-Path $runtime 'backend.pid')
$deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
while ([DateTime]::UtcNow -lt $deadline) {
    $process.Refresh()
    if ($process.HasExited) { throw 'Backend exited; inspect runtime/backend.stderr.log and backend.stdout.log.' }
    try {
        $response = Invoke-RestMethod -Uri "http://127.0.0.1:$BackendPort/captchaImage" -TimeoutSec 3 -NoProxy
        if ($response.code -eq 200 -and $response.img) {
            $businessReady = Invoke-RestMethod -Uri "http://127.0.0.1:$BackendPort/api/v1/energy/health/ready" -TimeoutSec 3 -NoProxy
            if ($businessReady.code -ne 200 -or -not $businessReady.data.ready) { throw 'energy dependencies not ready' }
            Write-Output "Backend ready: http://127.0.0.1:$BackendPort (PID $($process.Id)); Redis $Distribution`:$RedisPort."
            exit 0
        }
    } catch { }
    Start-Sleep -Seconds 2
}
throw "Backend did not become ready within $TimeoutSeconds seconds; process retained for diagnosis, see runtime logs."
