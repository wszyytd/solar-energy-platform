# 运行、健康检查与故障定位

后端运行于 Windows，使用 MySQL80 和 WSL Ubuntu-22.04 Redis6380；不需要 Docker。工作目录为 `D:\Work\GF\RuoYi-Vue`。完整配置见 [local-development.md](local-development.md)。

## 日常启动

```powershell
cd D:\Work\GF\RuoYi-Vue
pwsh -File .\scripts\energy\start-local.ps1
```

已有 JAR 可直接启动；修改源码后先核对 `runtime/backend.pid` 对应进程的命令行，停止该项目进程，再执行 `mvn package -DskipTests` 和启动脚本。脚本遇到其他进程占用端口会停止执行，不会替你杀进程。

MySQL 或 WSL 停止时，启动脚本会尝试启动它们；缺服务权限时按提示在有权限的本机终端处理。WSL 若无法持续运行，在独立 PowerShell 窗口执行并保持窗口打开：

```powershell
wsl -d Ubuntu-22.04 -u root -- sh -c "service redis-server start && redis-cli -p 6380 ping && exec /bin/sleep infinity"
```

默认后端地址 `http://127.0.0.1:8080`。本轮未修改默认管理员密码，演示完成后应在用户管理中修改。

## 健康与任务

`GET /api/v1/energy/health/live` 允许匿名读取，仅报告进程存活，不代表数据库、缓存或任务可用。

`GET /api/v1/energy/health/ready` 允许匿名读取，检查 MySQL、V001—V007 业务迁移、Redis 和任务执行器及其实例锁。全部就绪返回 HTTP200/业务码200；未就绪返回 HTTP503/业务码503。响应只含组件状态，不含连接地址、路径、账号或异常堆栈。

```powershell
Invoke-RestMethod 'http://127.0.0.1:8080/api/v1/energy/health/live' -NoProxy
$readyResponse = Invoke-WebRequest 'http://127.0.0.1:8080/api/v1/energy/health/ready' -NoProxy -SkipHttpErrorCheck
$readyResponse.StatusCode
$readyResponse.Content
```

组件状态 UP 表示检查通过；数据库/缓存失败为 DOWN，迁移不全为 MISSING，执行器关闭为 DISABLED。`dataQueries` 单独说明数据查询依赖是否可用；执行器故障时已有数据仍可能可查。首版算法尚未交付，`prediction=NOT_DELIVERED`，不会因此将可独立运行的数据服务标为未就绪。依赖故障的探测时长受本机数据库/Redis连接超时限制。

登录后 `GET /api/v1/energy/tasks/diagnostics`（`energy:import:list` 权限）返回导入/导出各状态计数、队列容量、最近执行编号和计数，以及执行器状态；不提供原始异常摘要或文件路径。单个失败任务不会把仍可工作的数据库或缓存标为故障。导入详情和错误见 `/imports/{id}`、`/{id}/errors`；导出详情见 `/exports/{id}`。

后台日志用 taskId、executionId 关联执行，若依操作日志记录申请和重试。运行堆栈仅留在本机受限日志中，HTTP 错误提供业务码或固定摘要。

## 常见处理

| 现象 | 检查与处理 |
| --- | --- |
| 验证码或登录失败 | 检查 ready 的 MySQL/Redis；确认 Windows 到6380可连接；核对本机配置和实际数据库，不重导种子库覆盖数据 |
| schema=MISSING | 按下述增量升级命令执行，检查 V001—V007 及校验和；不能通过改版本表来绕过失败 |
| executor=DOWN | 查看运行日志是否锁被其他实例占用或连接丢失；本机只运行一个连接同一业务库的后端实例，恢复依赖后重启 |
| QUEUED 等待 | 查看诊断队列和当前 RUNNING；导入、导出轮流串行执行，一个大文件会推迟后续任务 |
| PARTIAL/FAILED | 查询执行计数与错误定位，修正输入后重新申请，或按原文件显式重试；重复键不覆盖原事实 |
| INTERRUPTED | 重启时运行中任务会被标记中断，原执行保留。确认输入后显式重试，排队任务自动继续 |
| 导出文件缺失/校验失败 | 下载返回409，重新申请导出；成功文件不会自动过期，需要安排磁盘和保留周期 |
| 请求业务码400/409/503 | 分别检查参数、状态/冲突、队列或依赖；若依业务接口还需检查 JSON code，不能只看HTTP200 |

## 容量与文件

- 导入文件20 MiB，XLSX解压128 MiB；单文件最多250000个处理结果；导入队列最多64个活动任务。
- 导出最多100000行、32个活动任务，SQL流式查询超时120秒；成功前不提供下载。
- 一条持久化队列由单个后台线程处理，MySQL实例锁阻止多实例抢跑；不适用于多机高可用部署。
- `runtime/archive/imports` 保存原始证据，`runtime/exports` 保存下载附件，`runtime/db-backups` 保存迁移前备份，`runtime/logs` 和 backend stdout/stderr 保存运行日志；这些目录均不进入Git。
- 上述业务文件应仅允许后端运行账号和授权操作员访问。不能把导出目录映射为静态资源或公开网盘。
- 后端只自动清理任务记录中归属失败/中断执行的临时导出文件。不要直接清空证据、成功文件或数据库备份；按项目保留要求先核对引用和备份。

## 备份、升级与恢复

`scripts/energy/apply-migrations.ps1` 按版本校验已执行脚本，执行每个新版本前以 mysqldump 完整备份。凭据通过 `ENERGY_DB_USERNAME`、`ENERGY_DB_PASSWORD` 提供，使用当前进程环境，不写进命令历史：

```powershell
$env:ENERGY_DB_USERNAME = Read-Host '数据库账号'
$dbSecret = Read-Host '数据库密码' -AsSecureString
$env:ENERGY_DB_PASSWORD = [Net.NetworkCredential]::new('', $dbSecret).Password
try { pwsh -File .\scripts\energy\apply-migrations.ps1 -Database 'ry-vue' }
finally { Remove-Item Env:ENERGY_DB_PASSWORD -ErrorAction SilentlyContinue }
```

升级时先停止该业务后端。MySQL DDL 不保证事务回滚；脚本出错时保留备份和日志，检查实际结构后再处理。已执行版本禁止改写，后续变化新增版本。启动不会自动重建数据库或执行迁移。

恢复先在新建的隔离恢复库验证备份可读取、表数量/业务计数和来源是否一致，再确定实际恢复方案；替换现有数据库需要单独确认。本轮仅验证备份存在和增量升级，没有执行生产恢复或删库。Git revert 只能回退代码，不能回滚数据或 SQL 版本。

新机器先安装文档指定环境，创建空数据库并在该空库执行官方若依种子 SQL 和 quartz.sql，再执行增量脚本；含 DROP TABLE 的官方 SQL 不能用于修复已有业务库。配置本机凭据和随机 JWT 密钥后构建、启动和验证健康接口。

2026-10-16验收：33项单元测试、43项集成测试通过。测试库内验证缺V006版本、仅测试连接的Redis不可用、执行器禁用、任务失败计数和匿名诊断拒绝；正式运行环境live/ready均正常，实例锁归属正确，导入/导出诊断和容量核对通过。算法明确NOT_DELIVERED，数据就绪为true。未停止共享Redis、未执行整库恢复。

## 资产管理页面

使用Vue3资产页面还需应用V008菜单迁移（业务ready仍检查V001—V007）。已有前端登录会话刷新后加载导航；前端目录执行`npm run dev`，打开其Local地址，进入“能源数据 → 资产管理”。后端API无需重新构建，SQL版本不可改写。导航仅授权给超级管理员和既有energy_viewer；自定义角色须同时具有页面菜单、energy:area:list及energy:asset:list，写操作另需既有新增/修改权限。后续模型/预测迁移计划顺延V009/V010。详见[asset-ui.md](asset-ui.md)。
