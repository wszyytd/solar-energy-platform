#Requires -Version 7.0
[CmdletBinding()]
param([ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Database='ry-vue')
$ErrorActionPreference='Stop'
if (-not $env:ENERGY_DB_USERNAME -or -not $env:ENERGY_DB_PASSWORD) { throw 'Set ENERGY_DB_USERNAME and ENERGY_DB_PASSWORD locally before migration.' }
$repo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$directory=Join-Path $repo 'sql\energy'
$local=Join-Path $repo '.local'; New-Item -ItemType Directory -Path $local -Force | Out-Null
# Serialize runners from this supported single local checkout; multi-host deployment is outside this first release.
$lock=[IO.File]::Open((Join-Path $local 'schema-migration.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
$oldPassword=$env:MYSQL_PWD
try {
    $env:MYSQL_PWD=$env:ENERGY_DB_PASSWORD
    $mysql=(Get-Command mysql -ErrorAction Stop).Source
    $dump=(Get-Command mysqldump -ErrorAction Stop).Source
    $mysqlArgs=@('--host','127.0.0.1','--port','3306','--user',$env:ENERGY_DB_USERNAME,'--default-character-set=utf8mb4','--batch','--skip-column-names',"--database=$Database")
    function Query([string]$Sql) {
        $result=$Sql | & $mysql @mysqlArgs
        if ($LASTEXITCODE -ne 0) {throw 'Migration SQL failed; inspect existing schema before retrying. MySQL DDL is not transactional.'}
        return $result
    }
    $exists=Query "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='pv_schema_version';"
    $versionTableExists=([int]$exists -eq 1)
    foreach($file in Get-ChildItem -LiteralPath $directory -Filter 'V*.sql' | Sort-Object Name) {
        if($file.Name -notmatch '^(V\d{3})__([a-z0-9_]+)\.sql$') {throw 'Unexpected migration filename.'}
        $version=$Matches[1]; $description=$Matches[2]
        $content=[IO.File]::ReadAllText($file.FullName,[Text.Encoding]::UTF8).Replace("`r`n","`n").TrimEnd()+"`n"
        if($content -match '(?im)^\s*(USE\s|(?:DROP|TRUNCATE)\s|CREATE\s+DATABASE\b)') {throw 'Destructive or database-switching migration refused.'}
        $checksum=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($content))).ToLowerInvariant()
        if($versionTableExists) {
            $previous=Query "SELECT checksum FROM pv_schema_version WHERE version='$version';"
            if($previous) {
                if(([string]$previous).Trim() -ne $checksum) {throw "Applied migration $version has changed; refused."}
                Write-Output "$version already applied; checksum matches."
                continue
            }
        }
        $backupDirectory=Join-Path $repo 'runtime\db-backups'; New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null
        $backup=Join-Path $backupDirectory ("$Database-before-$version-"+[DateTime]::Now.ToString('yyyyMMdd-HHmmss-ffff')+'.sql')
        & $dump --host=127.0.0.1 --port=3306 --user=$env:ENERGY_DB_USERNAME --default-character-set=utf8mb4 --single-transaction --set-gtid-purged=OFF "--result-file=$backup" $Database
        if($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $backup).Length -eq 0) {throw 'Backup failed; no migration executed.'}
        Query $content | Out-Null
        Query "INSERT INTO pv_schema_version(version,checksum,description) VALUES('$version','$checksum','$description');" | Out-Null
        $versionTableExists=$true
        Write-Output "$version applied to $Database; backup: $backup"
    }
} finally { $env:MYSQL_PWD=$oldPassword; $lock.Dispose() }
