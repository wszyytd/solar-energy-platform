#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateRange(1,65535)][int]$Port=8080,
    [string]$AssetCode='6T2349014034',
    [string]$MetricCode='PV_ACTIVE_POWER_W',
    [string]$Start='2024-03-15T16:00:00Z',
    [string]$End='2024-03-16T16:00:00Z',
    [Nullable[long]]$ExportTaskId
)
$ErrorActionPreference='Stop'
if (-not $env:ENERGY_VERIFY_TOKEN) { throw 'Set ENERGY_VERIFY_TOKEN to an existing local login token. This script never prints it.' }
$base="http://127.0.0.1:$Port"
$headers=@{Authorization='Bearer '+$env:ENERGY_VERIFY_TOKEN}
$checks=[Collections.Generic.List[object]]::new()
function Read-Api([string]$Path,[bool]$Authenticated=$true) {
    $requestHeaders=if($Authenticated){$headers}else{@{}}
    $result=Invoke-RestMethod -Uri ($base+$Path) -Headers $requestHeaders -NoProxy -TimeoutSec 15
    if($result.code -ne 200) { throw "Read verification failed at $Path (business code $($result.code))." }
    return $result
}
$live=Read-Api '/api/v1/energy/health/live' $false
if($live.data.status -ne 'UP') {throw 'Liveness failed.'}
$ready=Read-Api '/api/v1/energy/health/ready' $false
if(-not $ready.data.ready) {throw 'Energy data service is not ready.'}
$checks.Add(@{check='health';passed=$true;prediction=$ready.data.prediction})
$unauth=Invoke-RestMethod -Uri ($base+'/getInfo') -NoProxy -TimeoutSec 10
if($unauth.code -ne 401) {throw 'Unauthenticated user information was not rejected.'}
$info=Read-Api '/getInfo'
$checks.Add(@{check='authentication';passed=$true})
if($info.permissions -contains '*:*:*') {
    foreach($path in @('/getRouters','/system/user/list?pageNum=1&pageSize=1','/system/role/list?pageNum=1&pageSize=1','/system/menu/list')) { $null=Read-Api $path }
    $checks.Add(@{check='admin_management_reads';passed=$true})
}
$asset=(Read-Api ('/api/v1/energy/assets?assetCode='+[uri]::EscapeDataString($AssetCode))).rows
if(@($asset).Count -ne 1) {throw 'Specify one existing asset code; import the demonstration data first.'}
$metric=@((Read-Api '/api/v1/energy/metrics').data | Where-Object metricCode -eq $MetricCode)
if($metric.Count -ne 1) {throw 'Metric code does not identify one metric.'}
$filters='?assetId='+$asset[0].assetId+'&metricId='+$metric[0].metricId+'&start='+[uri]::EscapeDataString($Start)+'&end='+[uri]::EscapeDataString($End)
$detail=Read-Api ('/api/v1/energy/telemetry'+$filters+'&pageSize=1')
$trend=Read-Api ('/api/v1/energy/telemetry/trend'+$filters)
$statistics=Read-Api ('/api/v1/energy/statistics'+$filters)
$latest=Read-Api ('/api/v1/energy/telemetry/latest?assetId='+$asset[0].assetId+'&metricId='+$metric[0].metricId)
if($detail.total -ne $trend.data.statistics.sampleCount -or $detail.total -ne $statistics.data.sampleCount) {throw 'Detail/trend/statistics counts disagree.'}
$checks.Add(@{check='telemetry';passed=$true;sampleCount=$detail.total;latestFreshness=$latest.data.freshness})
if($ExportTaskId) {
    $export=(Read-Api "/api/v1/energy/exports/$ExportTaskId").data
    if($export.task.state -ne 'SUCCESS') {throw 'The supplied export task has not succeeded.'}
    $execution=@($export.executions | Where-Object executionId -eq $export.task.executionId)[0]
    $handler=[Net.Http.HttpClientHandler]::new();$handler.UseProxy=$false
    $client=[Net.Http.HttpClient]::new($handler);$client.Timeout=[TimeSpan]::FromSeconds(20)
    try {
        $client.DefaultRequestHeaders.Authorization=[Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer',$env:ENERGY_VERIFY_TOKEN)
        $response=$client.GetAsync("$base/api/v1/energy/exports/$ExportTaskId/download").GetAwaiter().GetResult()
        $bytes=$response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        if($response.Content.Headers.ContentType.MediaType -ne 'text/csv') {throw 'Protected CSV download failed.'}
        $hash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
        if($hash -ne $execution.fileSha256 -or $bytes.Length -ne $execution.fileBytes) {throw 'Export checksum or length mismatch.'}
        $csvText=[Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xFEFF)
        $rows=@(ConvertFrom-Csv -InputObject $csvText)
        if($rows.Count -ne $execution.rowCount) {throw 'Export CSV record count mismatch.'}
        $checks.Add(@{check='protected_export';passed=$true;rows=$rows.Count;checksumVerified=$true})
    } finally { $client.Dispose();$handler.Dispose() }
} else { $checks.Add(@{check='protected_export';status='NOT_RUN';reason='Pass an existing successful ExportTaskId to verify download.'}) }
@{passed=$true;readOnly=$true;checks=$checks} | ConvertTo-Json -Depth 8
