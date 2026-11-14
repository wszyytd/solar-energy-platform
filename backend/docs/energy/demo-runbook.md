# 数据后端演示步骤

演示目标：若依登录 → 资产/指标 → 导入记录 → 历史标准曲线 → 覆盖率统计 → 授权CSV。无需算法服务。现已增加“能源数据 → 资产管理”前端页面，可查询、新增和编辑资产；导入、曲线、统计和导出目前继续通过API展示，待后续页面接入。

## 启动与测试

```powershell
cd D:\Work\GF\RuoYi-Vue
pwsh -File .\scripts\energy\start-local.ps1
```

新构建前先停止经过PID和命令行核对的本项目JAR，执行 `mvn package -DskipTests`。凭据只放 `.local/backend.properties` 或文档约定的环境变量。Redis需要Windows能访问WSL6380；详见 [operations.md](operations.md)。

单测：`mvn test`。完整集成测试：配置 `ENERGY_IT_DB_URL/USERNAME/PASSWORD`、`ENERGY_IT_REDIS_PORT=6380`，另将 `ENERGY_IT_SOURCE_DIR` 指向包含两份光伏Excel、十份用能Excel、逆变器JSON和原SQLite的本机源目录，然后执行 `mvn verify -Penergy-it`。当前源目录为 `D:\Work\光伏发电`，不将实际数据加入Git。缺少样本会明确失败，需要准备原样本后再验收。

集成测试包含真实JAR子进程的强制中断与重启，使用独立测试库和Redis DB15。它只终止其自己启动的子进程。已运行的本项目JAR会锁住Windows构建文件，因此全套构建验收前也需先停止该运行JAR。

前端另开PowerShell：

```powershell
cd D:\Work\GF\RuoYi-Vue3
npm run dev
```

打开终端打印的Local地址；本机当前为 `http://localhost/energy/assets`。已有登录页面需刷新以重新获取动态菜单。进入“能源数据 → 资产管理”，可按服务区、类型、完整编码筛选，使用授权的新增和编辑按钮。前后端分别提交，具体联调见 [asset-ui.md](asset-ui.md)。

## 按顺序演示

1. 查看 `/api/v1/energy/health/live` 和 `/health/ready`。数据服务ready为true，prediction明确NOT_DELIVERED。使用若依验证码登录管理员，确认用户/角色/菜单管理API可读；退出令牌失效已有集成测试。
2. GET `/api/v1/energy/service-areas`、`/assets`、`/metrics`，查实际编号。选择资产代码 `6T2349014034` 与指标 `PV_ACTIVE_POWER_W`；用能选择 `ENERGY_TOTAL` 与 `ENERGY_CONSUMPTION_KWH`。不要把示例编号当固定编号。
3. GET `/api/v1/energy/imports`，展示原文件格式、执行计数和错误明细。真实应用库十份用能和一份JSON任务为9 SUCCESS/2 PARTIAL；6月和11月缺失保留错误位置。演示重新上传相同文件须用相同目标、格式和映射版本，返回原任务，不增加事实。
4. 查询功率曲线，范围北京时间2024-03-16全天（UTC `2024-03-15T16:00:00Z` 至 `2024-03-16T16:00:00Z`）。`/telemetry/trend` 返回288个POINT，`/telemetry/latest` 标记HISTORICAL；点覆盖率和求和为空并说明原因。
5. 查询用能总表，UTC `2025-05-31T16:00:00Z` 至 `2025-06-30T16:00:00Z`。`/statistics` 为718条、9090.72kWh，覆盖率0.99722222。使用 `aggregation=day` 可查看日区间求和，不能将总表再与其三个分表相加。
6. POST `/api/v1/energy/exports`，以同一资产/指标/时间范围和 `layer=standard` 申请；轮询任务状态，SUCCESS后从 `/{id}/download` 下载。6月CSV只有718行。下载必须携带原创建者或超级管理员token，没有公开文件URL；两个查看者互相访问拒绝已有集成测试。
7. 查看 `/api/v1/energy/tasks/diagnostics` 的任务计数和容量。失败/中断可显式重试，保留历史执行；不以删除任务或覆盖RAW解决问题。

详细请求、响应、权限和错误见 [catalog-api.md](catalog-api.md)、[import-formats.md](import-formats.md)、[query-api.md](query-api.md)、[export-api.md](export-api.md)。若依一般业务响应须检查JSON `code`；ready探针另外使用实际HTTP503。

## 只读本机核验脚本

脚本复用已经登录的token，仅连接本机，读取健康、认证、目录、曲线和统计；可选验证已有导出，不创建任务、不修改事实，不显示token：

```powershell
$env:ENERGY_VERIFY_TOKEN = Read-Host '粘贴当前登录token' -MaskInput
try { pwsh -File .\scripts\energy\verify-local.ps1 -ExportTaskId 4 }
finally { Remove-Item Env:ENERGY_VERIFY_TOKEN -ErrorAction SilentlyContinue }
```

`ExportTaskId` 改为自己有权访问的成功任务编号；本轮示例4为标准功率288行。不给该参数时输出明确标记导出检查NOT_RUN。查看者执行时自动省略通用管理员页面读取，写权限和跨用户拒绝由隔离集成测试验证。

## 后续交付

算法组需提供可运行HTTP服务、真实模型版本、输入特征和单位/时间语义、预处理归属、预测范围、成功及失败样例。收到后继续计划10—12，完成真实预测、结果比较和配置快照，再补A08—A11和算法部署验收。资产页面已接入；后续依次接入导入、历史曲线/统计和导出任务页面。
