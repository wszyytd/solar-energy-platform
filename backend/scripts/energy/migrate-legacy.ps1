#Requires -Version 7.0
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Source,
    [ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Database='ry-vue',
    [switch]$Apply,
    [switch]$SkipBuild
)
$ErrorActionPreference='Stop'
if(-not $env:ENERGY_DB_USERNAME -or -not $env:ENERGY_DB_PASSWORD){throw 'Set ENERGY_DB_USERNAME and ENERGY_DB_PASSWORD locally.'}
$sourcePath=(Resolve-Path -LiteralPath $Source).Path
$repo=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$runtime=Join-Path $repo 'runtime';New-Item -ItemType Directory -Path $runtime -Force|Out-Null
$local=Join-Path $repo '.local';New-Item -ItemType Directory -Path $local -Force|Out-Null
$lock=[IO.File]::Open((Join-Path $local 'legacy-migration.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
$oldUrl=$env:ENERGY_DB_URL;$oldPassword=$env:MYSQL_PWD
try {
    $tools=Join-Path $runtime 'tools';New-Item -ItemType Directory -Path $tools -Force|Out-Null
    $jar=Join-Path $tools 'legacy-migration.jar'
    if(-not $SkipBuild){
        Push-Location $repo
        try {
            & mvn --batch-mode --no-transfer-progress package -DskipTests -Plegacy-migration
            if($LASTEXITCODE-ne0){throw 'Migration build failed. Stop the project JAR before rebuilding on Windows.'}
        } finally {Pop-Location}
        Copy-Item -LiteralPath (Join-Path $repo 'ruoyi-admin\target\ruoyi-admin.jar') -Destination $jar
    }
    if(-not(Test-Path -LiteralPath $jar)){throw 'No prepared migration JAR; run without -SkipBuild first.'}
    $env:ENERGY_DB_URL="jdbc:mysql://127.0.0.1:3306/$Database`?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&rewriteBatchedStatements=true"
    if($Apply){
        $env:MYSQL_PWD=$env:ENERGY_DB_PASSWORD
        $backups=Join-Path $runtime 'db-backups';New-Item -ItemType Directory -Path $backups -Force|Out-Null
        $backup=Join-Path $backups ("$Database-before-legacy-"+[DateTime]::Now.ToString('yyyyMMdd-HHmmss-ffff')+'.sql')
        & mysqldump --host=127.0.0.1 --port=3306 --user=$env:ENERGY_DB_USERNAME --default-character-set=utf8mb4 --single-transaction --routines --events --triggers --set-gtid-purged=OFF "--result-file=$backup" $Database
        if($LASTEXITCODE-ne0 -or (Get-Item -LiteralPath $backup).Length-eq0){throw 'Backup failed; data migration not executed.'}
        Write-Output "Database backup: $backup"
    }
    $archive=Join-Path $runtime 'archive\legacy'
    $report=Join-Path $runtime ('reports\legacy-'+[DateTime]::Now.ToString('yyyyMMdd-HHmmss-ffff')+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8)+'.json')
    $arguments=@('-Dfile.encoding=UTF-8','-Dloader.main=com.ruoyi.energy.migration.LegacyMigrationCli','-cp',$jar,'org.springframework.boot.loader.launch.PropertiesLauncher','--source',$sourcePath,'--archive',$archive,'--report',$report)
    if($Apply){$arguments+='--apply'}
    & java @arguments
    if($LASTEXITCODE-ne0){throw 'Legacy migration failed or found conflicts. Read the generated report; existing values were not overwritten.'}
} finally {$env:ENERGY_DB_URL=$oldUrl;$env:MYSQL_PWD=$oldPassword;$lock.Dispose()}
