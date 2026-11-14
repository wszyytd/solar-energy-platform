# 文件导入任务

上传、状态查询、错误报告和重试采用持久化任务。文件解析在后台进行，HTTP请求只完成校验、归档和任务提交。业务接口沿用若依HTTP响应与业务`code`约定；须同时检查`code`。

## API

所有路径前缀为`/api/v1/energy`，使用已有JWT。

| 请求 | 参数或结果 | 权限 |
| --- | --- | --- |
| POST /imports | multipart: file、format、mappingVersion、serviceAreaId；可选assetId、sourceUnit；返回taskId、executionId、state、duplicate | energy:import:add |
| GET /imports/formats | 当前真正注册的格式列表 | energy:import:list |
| GET /imports | pageNum默认1、pageSize默认20，最大100 | energy:import:list |
| GET /imports/{id} | 任务及所有执行记录，包含各次计数 | energy:import:list |
| GET /imports/{id}/errors | 可选executionId，默认当前执行；分页最大100 | energy:import:list |
| POST /imports/{id}/retry | 为FAILED、PARTIAL、INTERRUPTED任务创建新的执行记录 | energy:import:add |

energy_viewer仅获读取权限；管理员可以上传和重试，写操作记录若依操作日志。当前授权为服务区通用权限，不包含各服务区数据隔离。业务解析器分步注册，当前支持列表以formats接口及import-formats.md为准；FIXTURE_JSON仅在测试配置中存在。

## 限制与来源

文件上限20 MiB，multipart总请求上限21 MiB。仅已注册的JSON/XLSX格式可提交；扩展名必须匹配并检查内容。JSON限制嵌套64层、单字符串65536字符、数字128字符；XLSX最多2048个ZIP条目、解压累计128 MiB。每次执行最多处理250000个样本或错误位置，最多250条样本为一个事务。

原文件保存在`runtime/archive/imports/<服务端UUID>.bin`，原文件名只作为元数据，客户端不能指定服务器路径。写入后SHA256存库，每次解析先校验归档哈希。备份需要同时保留MySQL和整个归档目录。内容相同、格式、映射版本、目标服务区/资产及来源单位相同的请求返回既有任务，不新建执行。失败重试使用显式retry接口；重复上传不会自动重跑。

新导入RAW的业务键为资产、指标、时间语义、UTC起止时刻。相同键且原数值/单位相同计为重复，不同则记录冲突，不覆盖已有记录。RAW保留原文件坐标和原单位，原文件归档保留完整原值；数值投影为DECIMAL(24,8)。历史迁移的UNVERIFIED数据与已确认POINT/INTERVAL来源区分，不能仅凭时间相同推断两者是同一事实。标准化和历史来源交叉核对在后续步骤实施。

## 执行与恢复

状态为`QUEUED → RUNNING → SUCCESS/PARTIAL/FAILED`。任务和执行号先写库再返回；一个数据库仅允许一个后端工作实例，独立MySQL命名锁随工作进程持有。单线程每秒领取最多一个任务，数据库排队上限64个QUEUED/RUNNING任务，已满返回业务503，可稍后重试；同文件重复请求仍可读取已有任务。

领取通过数据库条件更新和行锁完成，多个竞争者不能重复领取。已提交样本、错误及计数在同一事务中保存，终态在解析结束后提交。计数区分parsedCount、rawInserted、standardInserted、duplicateCount、conflictCount、failedCount；本步standardInserted为0。错误详情不限制总数，每页最多100条。部分有效数据及错误同时存在为PARTIAL；无有效样本为FAILED，空数据文件不能成功。

重启仅恢复QUEUED任务；此前RUNNING任务及对应执行标记INTERRUPTED，保留已经提交的数据和计数，须显式重试。新执行从归档重新解析，已经写入的业务键计为重复；原执行记录保持。SUCCESS任务不能重试。此方式用于单实例演示部署，尚不支持多实例租约接管。

## 验证

独立MySQL测试库和真实HTTP测试覆盖：并发同文件、并发业务键、冲突不覆盖、201个坏位置与错误分页、中断后保留提交及显式重试、空文件/无效内容/哈希改变、multipart路径清理、查看者权限及原有认证回归。最终执行结果在本步验收后补充。

2026-10-16验收：11项单测、25项真实MySQL/Redis/HTTP集成测试通过；含10项导入流程测试。V003先通过测试库，再备份应用至ry-vue，原用户/部门/角色/菜单记录及101772条RAW快照保持。实际后端启动并持有单实例工作锁，导入查询200、未实现格式列表为空、未知任务404。
