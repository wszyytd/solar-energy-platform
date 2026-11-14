# 能源目录接口（步骤2）

业务前缀 `/api/v1/energy`，认证继续使用若依 `Authorization: Bearer ...`。新增 `ruoyi-energy` 由 `ruoyi-admin` 引入，复用已有MyBatis与单MySQL数据源。

| 方法及路径 | 权限 | 返回 |
| --- | --- | --- |
| GET /service-areas | energy:area:list | data中的服务区列表 |
| GET /assets | energy:asset:list | rows、total、code；默认第1页20条，最大100条 |
| GET /metrics | energy:metric:list | data中的指标、单位、时间语义和聚合规则 |
| POST /assets | energy:asset:add | data中的新增资产（含assetId） |
| PUT /assets/{id} | energy:asset:edit | data中的修改后资产 |

资产筛选支持 `serviceAreaId`、`assetType`、`assetCode`，均为参数绑定与精确匹配，按assetId排序。写请求：

```json
{"serviceAreaId":1,"assetCode":"PV01","assetName":"光伏站1","assetType":"pv_generation_station","status":"ACTIVE"}
```

serviceAreaId必须存在；编码去除首尾空白并全库唯一，名称不能空白，类型为字母开头且仅包含字母/数字/下划线。status可省略，默认ACTIVE；允许ACTIVE或INACTIVE。未知服务区或待修改资产业务code404；重复编码409；无效参数400；未登录401；无权限403。沿用若依格式，业务code与HTTP状态不是同一概念，前端按业务code判断成功。

新增角色 `energy_viewer` 只有三项目录查询权限，不包含资产写入及系统用户管理权限；不自动给现有用户分配角色。超级管理员沿用既有全权限机制。五项功能权限为隐藏F类型，不新增指向未开发Vue组件的路由。新增、修改资产记入若依操作日志。

本步新增服务区和资产表但不造演示资产。应用库中的历史服务区/资产会在步骤3从既有原型迁入；当前空目录返回空列表。两项基础指标仅定义规范，不能证明旧文件单位正确，旧RAW数据不会因此自动变成STANDARD。

## 增量迁移

`sql/energy/V001__catalog_and_telemetry.sql` 增加七张pv_表：服务区、资产、指标、来源批次、RAW、STANDARD和版本记录。STANDARD强制引用RAW，并约束点/区间时间语义与业务唯一键。所有旧sys_表中的原有记录保留，只追加一个角色、五项功能权限和三条只读授权关系。

先在本机安全设置 `ENERGY_DB_USERNAME`、`ENERGY_DB_PASSWORD`，然后：

```powershell
pwsh -File .\scripts\energy\apply-migrations.ps1 -Database ry_energy_baseline_test
# 测试验收通过后再对本机应用库执行
pwsh -File .\scripts\energy\apply-migrations.ps1 -Database ry-vue
```

执行器固定本机127.0.0.1:3306，只接受仓库 `sql/energy/VNNN__name.sql`，在任何首次版本执行前先mysqldump备份至 `runtime/db-backups`。以归一化LF文本计算SHA-256，同版本同校验和跳过，已执行脚本变化则拒绝。已有脚本不能编辑后重跑，应增加下一版本。

仅支持本机单仓库、单实例实施；文件锁防止同一仓库并发执行迁移，不保证多个克隆或多个主机的迁移互斥。MySQL建表不受普通事务回滚保护，失败会保留部分结构，须检查后再恢复，不删表重来。恢复整库会覆盖数据，仍需用户另行确认。

## 验证范围

单元测试覆盖未知服务区、数据库重复键、名称规范化和默认状态、修改不存在的资产。集成测试使用专用MySQL测试库，实际HTTP验证目录认证、资产创建修改及筛选、并发重复编码、无效参数，以及查看者读写权限；只清理由本次测试创建的夹具。迁移保护检查实际验证同版本跳过、变更校验和拒绝，并恢复测试所改的无害注释。

历史数据迁移、遥测查询、文件导入、预测服务均在后续步骤实施。

2026-10-16实际验证：5项单测、9项真实集成测试全部通过，无跳过。V001已先在测试库验收，再备份并应用到ry-vue。原有用户、部门、角色、菜单和角色授权逐行快照保持一致；新增后角色总数3、菜单90，pv_表7张。新版后端启动并通过管理员实际目录读取；服务区/资产当前均为空，指标2项，等待下一步迁移。
