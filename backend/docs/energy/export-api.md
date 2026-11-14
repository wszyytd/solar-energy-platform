# 异步 CSV 导出

所有接口位于 `/api/v1/energy/exports`，需要若依 Bearer token。查看者角色可申请、查询、下载自己的任务；超级管理员（遵循若依 userId=1 规则）可访问所有任务。接口同时检查按钮权限和任务所有者，知道任务编号不能绕过权限。

## 申请和查询

`POST /api/v1/energy/exports`，JSON 示例：

```json
{
  "assetId": 1,
  "metricId": 1,
  "start": "2024-03-16T00:00:00+08:00",
  "end": "2024-03-17T00:00:00+08:00",
  "layer": "standard"
}
```

资产、指标使用目录接口返回的实际编号。时间必须有时区，采用开始时刻落在 `[start,end)` 内的记录，与分页明细查询一致；区间行会完整导出，未裁剪或按比例分摊。`layer` 仅接受 `raw` 或 `standard`，默认 standard。RAW 保留原单位和质量，未证实的光伏 Excel 数据应查询 raw。

成功响应 `data` 含 `taskId`、`executionId`、`state=QUEUED`。申请时保存资产/指标代码、UTC 范围、数据层、来源 ID 水位和预期行数；排队后新增记录不进入本次文件。现有事实不提供编辑接口。生成时实际行数不一致会以 `DATA_CHANGED` 失败，需新建申请获取新的数据边界。

`GET /api/v1/energy/exports/{taskId}` 返回 `data.task` 和 `data.executions`。执行记录包含行数、文件字节数、SHA-256、错误代码和 UTC 执行时间，不返回服务器路径。状态：`QUEUED → RUNNING → SUCCESS|FAILED`；重启时运行中的任务转为 `INTERRUPTED`，排队任务保留。

`POST /api/v1/energy/exports/{taskId}/retry` 对 FAILED 或 INTERRUPTED 新建执行记录，保留原查询快照和历史；排队、运行或成功的任务返回409。需要新水位时重新申请。

## 下载和格式

`GET /api/v1/energy/exports/{taskId}/download` 仅在当前执行成功后返回 `text/csv;charset=UTF-8` 附件。其余状态返回业务码409；未登录401，他人任务403，未知任务404。沿用若依业务错误 JSON，调用方还须检查响应内容，不能只看 HTTP 状态。

文件使用 UTF-8 BOM、CRLF 行尾和 CSV 双引号转义，可用 Excel 打开。列为：

```text
asset_code, metric_code, start_utc, end_utc, value, unit, quality,
time_semantics, source_batch_id, source_row_key,
normalization_version, normalization_execution_id
```

时间使用 UTC ISO 格式。缺失值为空，缺失时刻不补行、不补零。文本若可能作为公式执行，会添加前导单引号；真实数值保留数值形式（包括负数）。STANDARD 同时保留原始批次/行及归一化执行来源；RAW 的归一化列为空。

## 上限与运行

每个文件最多100000条记录，超限任务明确 FAILED/ROW_LIMIT，需缩小范围。队列最多32个排队或运行任务，申请/重试超出返回503；导入与导出共用一个串行执行器及 MySQL 实例锁，轮流处理，避免导出被连续导入饿死。SQL 流式读取超时120秒。

文件写入 `runtime/exports`（可用 `energy.export.directory` 指定），该目录应仅由后端进程维护，不能配置为公开静态目录。每次执行只使用服务端 UUID 文件名，先写 tmp，完成及核对行数后原子改名为 csv，再发布成功状态。失败和中断只清理该执行拥有的文件。成功文件没有自动过期；首版由操作员结合备份和磁盘容量安排保留周期。文件缺失或校验失败时下载返回409，重新申请即可。

权限为 `energy:export:add`、`energy:export:list`、`energy:export:download`；V006 为 energy_viewer 添加这三项权限，已有登录会话需要重新登录刷新权限。

2026-10-16验收：33项单元测试、39项真实集成测试通过。覆盖两个查看者间拒绝访问、管理员下载、未认证、非法ID/层、100002行超限、32任务队列、数据水位、数据变化失败、半文件清理、中断恢复及显式重试历史。实际应用导出标准功率288行、6月总表718行（9090.72 kWh，不补缺失2小时）及原始功率312行（24条未核实的Excel来源和288条历史JSON来源），CSV行数、来源、文件大小和SHA-256核对通过；V006前后及导出后既有业务表校验和不变。
