# 历史原型迁移与分页查询（步骤3）

本步将既有SQLite中的服务区、资产、指标、批次和RAW记录迁入若依业务库。保留一套若依账号，不迁入原型中的空账号、预测、调度和告警表。迁移由Java实现；旧Python重建脚本仅作为历史参考，不用于更新业务库。

## 来源与口径

源文件：`D:\Work\光伏发电\database\pv_microgrid_demo.sqlite`。预期1服务区、13资产、3指标、13批次、101772条RAW。源按SQLite只读URI及query_only打开，迁移前后核对SHA-256，文件不存在时不会创建空库。

无时区的源时间按Asia/Shanghai解释，再存为UTC的MySQL DATETIME(6)。原始起止时间所表达的长度保持；旧脚本推断的小时/五分钟区间只作为原始证据保存，时间语义保持UNVERIFIED，不直接认定为点值或已清洗区间数据。原始质量标签、采样粒度、来源行键及旧ID保留。

数值查询列采用DECIMAL(24,8)，按HALF_UP到8位小数作为数值投影；完整源SQLite归档保留原先REAL表示。指标单位来自旧指标声明，仅在RAW层展示，不证明原Excel物理单位已经核实。STANDARD本步不生成数据。

每个源内容哈希有独立来源命名空间。完整哈希保存在批次legacy_source_hash，原型引用的Excel/JSON文件名保留为source_filename，归档证据是实际读取的SQLite快照。旧新ID映射保存在pv_legacy_id_map，业务代码用于复用已有目录；已有显示名称、状态不会被重置，结构性资产代码冲突明确失败。

## 执行方式

本机设置好 `ENERGY_DB_USERNAME`、`ENERGY_DB_PASSWORD` 后，先执行增量脚本，再预演：

```powershell
cd D:\Work\GF\RuoYi-Vue
pwsh -File .\scripts\energy\apply-migrations.ps1 -Database ry-vue
pwsh -File .\scripts\energy\migrate-legacy.ps1 -Source 'D:\Work\光伏发电\database\pv_microgrid_demo.sqlite'
```

默认只预演，返回源计数、预计新增、重复与冲突；不写业务记录、不创建来源归档。首次命令会使用legacy-migration Maven profile打包专用工具，缓存到runtime/tools/legacy-migration.jar。Windows下构建前先停止当前项目JAR，不能终止其他Java程序。

核对预演数量后才执行写入：

```powershell
pwsh -File .\scripts\energy\migrate-legacy.ps1 -Source 'D:\Work\光伏发电\database\pv_microgrid_demo.sqlite' -SkipBuild -Apply
```

- 写入前mysqldump备份完整目标库至runtime/db-backups，含例程、事件和触发器；备份失败不写入。
- 源快照归档到runtime/archive/legacy/<完整SHA256>/source.sqlite，已有归档仅校验，不覆盖。
- 本次元数据、ID映射和RAW写入在同一个事务内完成；源在读取过程中变化、结构冲突或写入错误会回滚。原值冲突不覆盖，返回CONFLICT及计数。
- 同一内容再次执行不会新增RAW；重复与新增计数分开。不同内容是另一来源快照，不将不同快照静默覆盖成同一来源。
- 报告采用每次执行唯一文件名，保存在runtime/reports；dry-run映射中只列已经存在的目标ID，新ID待实际执行后产生。
- 工具由Spring Boot的[PropertiesLauncher](https://docs.spring.io/spring-boot/specification/executable-jar/property-launcher.html)调用独立main，不启动Web服务或Quartz任务；SQLite驱动仅测试和迁移profile启用，固定版本见[官方发布记录](https://github.com/xerial/sqlite-jdbc/releases/tag/3.53.4.0)。

迁移工具和归档均不提交Git。部署备份除MySQL外还需保留runtime/archive与对应报告。重新构建正常后端时不带legacy-migration profile。

## 历史查询

`GET /api/v1/energy/telemetry` 需要登录和energy:telemetry:list权限，energy_viewer角色已追加这项只读授权。必填assetId、metricId、start、end；时间必须带时区且满足start < end，过滤采用起点落在[start,end)内的记录。分页默认20，最大100。

```text
/api/v1/energy/telemetry?assetId=1&metricId=1&layer=raw&start=2024-03-15T16:00:00Z&end=2024-03-16T16:00:00Z&pageNum=1&pageSize=20
```

assetId、metricId应从实际目录接口获得，不依赖旧SQLite ID。`+08:00`参数中的加号应编码为%2B；响应start/end统一为UTC的Z格式，前端按Asia/Shanghai显示。查询先验证目录资源，再启动分页，避免把资产校验查询当作数据分页查询。

layer支持raw或standard，默认standard。本步只有RAW，默认标准层返回空列表是预期行为；演示旧数据需要显式layer=raw。每条返回ID、资产/指标/批次ID、起止时刻、数值、单位、质量、时间语义和来源行键。空时段不补零；超限分页、无时区时间、反向/相等区间或不合法layer返回业务code400。未知资产/指标返回404，未认证401，无权限403；沿用若依业务code格式。

## 验证项目

只读源、缺失文件保护、UTC转换；dry-run不写；旧新ID映射；同源重复迁移；冲突不覆盖；源和归档哈希一致；RAW/标准层区分；半开时间区间及+08:00等价请求；分页总数与条数；查看者读接口；原有认证及目录回归。实际结果与提交记录在完成本步后补充。

2026-10-16实际验收：8项单测、15项真实MySQL/Redis/HTTP集成测试全部通过。源101772条RAW、1服务区、13资产、13批次已迁入；重跑新增0、重复101772、冲突0。源文件哈希、原系统记录快照保持一致；STANDARD保持0。实际管理员查询资产 6T2349014034 的2024-03-16上海自然日，返回312条，与SQLite逐时范围计数和首条来源值一致，响应为UTC Z时间。正常后端JAR不含SQLite驱动，专用迁移JAR包含该驱动。报告及备份保留在runtime/reports、runtime/db-backups。
