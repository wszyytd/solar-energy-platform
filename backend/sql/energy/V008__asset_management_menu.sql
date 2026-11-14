-- Add navigation only; preserve existing functional permissions, users and grants.
-- Refuse a custom route collision instead of changing an existing menu.
SET @energy_guard=(SELECT IF(COUNT(*)=0,'SELECT 1','SELECT energy_menu_route_conflict_refused') FROM sys_menu
 WHERE (path='energy' OR route_name='Energy') AND menu_type IN ('M','C')
 AND NOT(parent_id=0 AND path='energy' AND route_name='Energy' AND menu_type='M' AND menu_name='能源数据' AND create_by='energy-migration'));
PREPARE energy_menu_guard FROM @energy_guard; EXECUTE energy_menu_guard; DEALLOCATE PREPARE energy_menu_guard;

SET @energy_guard=(SELECT IF(COUNT(*)=0,'SELECT 1','SELECT energy_assets_route_conflict_refused') FROM sys_menu
 WHERE (route_name='EnergyAssets' OR component='energy/assets/index' OR (path='assets' AND parent_id IN (SELECT menu_id FROM (SELECT menu_id FROM sys_menu WHERE parent_id=0 AND path='energy' AND menu_type='M') energy_roots)))
 AND NOT(path='assets' AND route_name='EnergyAssets' AND component='energy/assets/index' AND menu_type='C' AND menu_name='资产管理' AND create_by='energy-migration'));
PREPARE energy_menu_guard FROM @energy_guard; EXECUTE energy_menu_guard; DEALLOCATE PREPARE energy_menu_guard;

START TRANSACTION;
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,route_name,is_frame,is_cache,menu_type,visible,status,perms,icon,create_by,create_time,remark)
 SELECT '能源数据',0,5,'energy','Energy',1,0,'M','0','0','','chart','energy-migration',NOW(),'能源业务导航'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE parent_id=0 AND path='energy' AND menu_type='M');
SET @energy_root=(SELECT menu_id FROM sys_menu WHERE parent_id=0 AND path='energy' AND menu_type='M');
INSERT INTO sys_menu(menu_name,parent_id,order_num,path,component,route_name,is_frame,is_cache,menu_type,visible,status,perms,icon,create_by,create_time,remark)
 SELECT '资产管理',@energy_root,1,'assets','energy/assets/index','EnergyAssets',1,0,'C','0','0','energy:asset:list','component','energy-migration',NOW(),'资产查询及授权维护，复用既有接口权限'
 WHERE NOT EXISTS(SELECT 1 FROM sys_menu WHERE parent_id=@energy_root AND path='assets' AND menu_type='C');
SET @energy_assets=(SELECT menu_id FROM sys_menu WHERE parent_id=@energy_root AND path='assets' AND menu_type='C');
INSERT INTO sys_role_menu(role_id,menu_id)
 SELECT r.role_id,m.menu_id FROM sys_role r CROSS JOIN sys_menu m
 WHERE r.role_key='energy_viewer' AND m.menu_id IN (@energy_root,@energy_assets)
 AND NOT EXISTS(SELECT 1 FROM sys_role_menu rm WHERE rm.role_id=r.role_id AND rm.menu_id=m.menu_id);
COMMIT;
