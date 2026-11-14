#Requires -Version 7.0
[CmdletBinding()]
param([ValidateSet('ry-vue','ry_energy_baseline_test')][string]$Database='ry_energy_baseline_test')
$ErrorActionPreference='Stop'
if (-not $env:ENERGY_DB_USERNAME -or -not $env:ENERGY_DB_PASSWORD) { throw 'Set ENERGY_DB_USERNAME and ENERGY_DB_PASSWORD locally.' }
$oldPassword=$env:MYSQL_PWD
try {
    $env:MYSQL_PWD=$env:ENERGY_DB_PASSWORD
    $mysql=(Get-Command mysql -ErrorAction Stop).Source
    function Query([string]$Sql) {
        $rows=@($Sql | & $mysql --host=127.0.0.1 --port=3306 --user=$env:ENERGY_DB_USERNAME --default-character-set=utf8mb4 --batch --raw --skip-column-names "--database=$Database")
        if ($LASTEXITCODE -ne 0) { throw 'Read-only menu verification SQL failed.' }
        return $rows
    }
    $route=Query @'
SELECT COUNT(*) FROM sys_menu p JOIN sys_menu c ON c.parent_id=p.menu_id
WHERE p.parent_id=0 AND p.path='energy' AND p.route_name='Energy' AND p.menu_type='M' AND p.visible='0' AND p.status='0'
AND c.path='assets' AND c.route_name='EnergyAssets' AND c.component='energy/assets/index' AND c.menu_type='C' AND c.visible='0' AND c.status='0' AND c.perms='energy:asset:list';
'@
    if ([int]$route -ne 1) { throw 'Expected one visible energy/assets route.' }
    $grants=Query @'
SELECT COUNT(*) FROM sys_role_menu rm JOIN sys_role r ON r.role_id=rm.role_id JOIN sys_menu m ON m.menu_id=rm.menu_id
WHERE r.role_key='energy_viewer' AND m.route_name IN ('Energy','EnergyAssets');
'@
    if ([int]$grants -ne 2) { throw 'Viewer navigation grants incomplete.' }
    $writes=Query @'
SELECT COUNT(*) FROM sys_role_menu rm JOIN sys_role r ON r.role_id=rm.role_id JOIN sys_menu m ON m.menu_id=rm.menu_id
WHERE r.role_key='energy_viewer' AND m.perms IN ('energy:asset:add','energy:asset:edit');
'@
    if ([int]$writes -ne 0) { throw 'Viewer unexpectedly has asset write permissions.' }
    $version=Query "SELECT COUNT(*) FROM pv_schema_version WHERE version='V008' AND description='asset_management_menu';"
    if ([int]$version -ne 1) { throw 'V008 menu migration is missing.' }
    [ordered]@{ passed=$true; readOnly=$true; database=$Database; route='energy/assets'; viewerNavigation=$true; viewerAssetWrites=$false } | ConvertTo-Json
} finally { $env:MYSQL_PWD=$oldPassword }
