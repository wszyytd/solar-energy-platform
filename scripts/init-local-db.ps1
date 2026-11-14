#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidatePattern('^solar_energy_[a-zA-Z0-9_]+$')][string]$Database = 'solar_energy_local',
    [switch]$SampleCatalog
)
$ErrorActionPreference = 'Stop'
if (-not $env:ENERGY_DB_USERNAME -or -not $env:ENERGY_DB_PASSWORD) {
    throw 'Set ENERGY_DB_USERNAME and ENERGY_DB_PASSWORD in this PowerShell session first.'
}
$mysql = (Get-Command mysql -ErrorAction Stop).Source
$backend = Join-Path $PSScriptRoot '../backend'
$mysqlArgs = @('--host=127.0.0.1','--port=3306',"--user=$env:ENERGY_DB_USERNAME",'--default-character-set=utf8mb4','--batch','--skip-column-names')
$previousPassword = $env:MYSQL_PWD
try {
    $env:MYSQL_PWD = $env:ENERGY_DB_PASSWORD
    $existing = & $mysql @mysqlArgs --execute "SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='$Database';"
    if ($LASTEXITCODE -ne 0) { throw 'Could not connect to local MySQL.' }
    if ([int]$existing -ne 0) { throw "Database $Database already exists. No data was changed. Choose a fresh name, or inspect the existing deployment." }
    $seedNames = @('ry_20260417.sql','quartz.sql')
    $seeds = foreach ($name in $seedNames) {
        $sql = [IO.File]::ReadAllText((Join-Path $backend "sql/$name"), [Text.Encoding]::UTF8)
        if ($sql -match '(?im)^\s*(USE\s|(?:CREATE|DROP)\s+DATABASE\b)') { throw "Unexpected database switching statement in $name." }
        $sql
    }
    & $mysql @mysqlArgs --execute "CREATE DATABASE $Database CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    if ($LASTEXITCODE -ne 0) { throw 'Could not create a fresh database. Seed was not imported.' }
    ($seeds -join "`n") | & $mysql @mysqlArgs "--database=$Database"
    if ($LASTEXITCODE -ne 0) { throw "Official seed import failed. $Database was retained for inspection." }
    & (Join-Path $backend 'scripts/energy/apply-migrations.ps1') -Database $Database
    if ($SampleCatalog) {
        @'
START TRANSACTION;
INSERT INTO pv_service_area(area_code,area_name) VALUES ('DEMO_AREA','演示服务区');
SET @demo_area=LAST_INSERT_ID();
INSERT INTO pv_asset(service_area_id,asset_code,asset_name,asset_type,status)
VALUES (@demo_area,'DEMO_PV_01','演示光伏电站','pv_generation_station','ACTIVE');
COMMIT;
'@ | & $mysql @mysqlArgs "--database=$Database"
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the synthetic catalog.' }
    }
    Write-Output "Initialized $Database. Original telemetry is not included."
} finally {
    $env:MYSQL_PWD = $previousPassword
}
