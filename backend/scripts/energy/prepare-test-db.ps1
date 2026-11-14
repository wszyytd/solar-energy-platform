#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidatePattern('^ry_energy_[a-zA-Z0-9_]*test$')][string]$Database = 'ry_energy_baseline_test',
    [string]$MySqlHost = '127.0.0.1',
    [ValidateRange(1,65535)][int]$MySqlPort = 3306
)
$ErrorActionPreference = 'Stop'
if (-not $env:ENERGY_IT_DB_USERNAME -or -not $env:ENERGY_IT_DB_PASSWORD) { throw 'Set ENERGY_IT_DB_USERNAME and ENERGY_IT_DB_PASSWORD locally before preparing the isolated test database.' }
if ($MySqlHost -notin @('127.0.0.1','localhost')) { throw 'Only local MySQL is supported by this development helper.' }
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$mysql = (Get-Command mysql -ErrorAction Stop).Source
$previousPassword = $env:MYSQL_PWD
try {
    $env:MYSQL_PWD = $env:ENERGY_IT_DB_PASSWORD
    $mysqlArgs = @('--host', $MySqlHost, '--port', [string]$MySqlPort, '--user', $env:ENERGY_IT_DB_USERNAME, '--default-character-set=utf8mb4', '--batch', '--skip-column-names')
    $exists = & $mysql @mysqlArgs --execute "SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME='$Database';"
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect test schema.' }
    if ([int]$exists -ne 0) { throw 'Test schema already exists. No existing database will be reinitialized; reuse it for tests or choose a new test schema name.' }
    $sqlFiles = @('sql\ry_20260417.sql', 'sql\quartz.sql')
    $scripts = foreach ($file in $sqlFiles) {
        $text = Get-Content -LiteralPath (Join-Path $repo $file) -Raw -Encoding utf8
        if ($text -match '(?im)^\s*(USE\s|(?:CREATE|DROP)\s+DATABASE\b)') { throw 'Seed script unexpectedly switches database; refused.' }
        $text
    }
    & $mysql @mysqlArgs --execute "CREATE DATABASE ``$Database`` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create isolated test schema.' }
    # These upstream scripts contain DROP TABLE; they run only in the newly created schema above.
    ($scripts -join "`n") | & $mysql @mysqlArgs "--database=$Database"
    if ($LASTEXITCODE -ne 0) { throw 'Test seed import failed. Schema retained for inspection; no retry overwrites existing data.' }
    Write-Output "Prepared isolated test database: $Database. Existing application databases were not modified."
} finally { $env:MYSQL_PWD = $previousPassword }
