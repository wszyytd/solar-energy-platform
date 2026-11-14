# 光伏业务后端分步改造 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. 本计划默认由当前会话按顺序实施，不主动启动子代理。

**Goal:** 基于若依完成可演示的 Java 数据导入、查询和预测后端，每完成一个可验收改造单元立即执行一次本地 Git commit。

**Architecture:** 新增 `ruoyi-energy` Maven 模块，复用若依认证、权限、日志、MyBatis 和单 MySQL 数据源。增建 `pv_` 业务表，将 RAW 与 STANDARD 分层，持久化后台任务，通过 HTTP 调用独立算法服务。

**Tech Stack:** Java 17、Spring Boot 3.5.16、MyBatis、MySQL 8、Redis、Spring Security/JWT、Apache POI、JUnit 5。测试依赖沿用当前 Boot 版本管理，缺少时才增加，不升级无关依赖。

**Spec:** [光伏业务后端首版改造设计](../specs/2026-10-16-energy-backend-design.md)。这是首版总体计划；各阶段按下列接口和验收执行，只有合同或范围发生变化才更新设计，不在实现时擅自扩大范围。

## Global Constraints

- 后端根目录 `D:\Work\GF\RuoYi-Vue`；上游基线 `a51a838b`，保留 `springboot3` 来源，业务工作使用 `feat/energy-backend` 分支。
- Java 17、Windows Java/MySQL、WSL Ubuntu-22.04 Redis 6380；不使用 Docker，不重写前端，不引入消息队列或新认证框架。
- 文档初次提交只包含设计和计划；用户已指示开始实施，当前执行进度记录在 docs/energy/local-development.md 和各任务Git提交中。
- 每个任务完成后先验收、再单独提交；任务内可做多个小编辑，但不能积攒多个功能最后一次性提交。必要修正单独 `fix` 提交，不 amend 已交付历史。
- 当前已有 `application.yml`、`application-druid.yml` 本地修改；计划提交不包含这两项。第一步检查修改后再保留适当配置，真实凭据转为环境变量/本地忽略配置，不能直接提交原文件中的秘密。
- 一套账号和 RBAC，API `/api/v1/energy`，权限 `energy:<resource>:<action>`，日志沿用 `@Log`。
- RAW 不改写；STANDARD 必须有单位、时间语义、质量和来源。UTC 存储、上海解释无时区源、范围 `[start,end)`。
- 单实例持久化任务、显式重试、服务重启不出现永久 RUNNING；真实模型未交付时不得虚报接入完成。
- 增量 SQL、备份、独立 MySQL 测试库；禁止直接执行旧脚本中的重建流程。覆盖或删除既有数据仍需用户确认。
- Git commit 为本地提交，不自动 push；只暂存本步明确文件，备份和运行数据不进仓库。

## Review Focus

1. 两个请求同时导入相同文件：唯一键及任务抢占阻止重复事实，任务4/5验证并发。
2. 写入部分数据时异常或进程退出：批次和真实计数可核对，任务4/14验证恢复。
3. Excel 合计、缺失和单位不明：不能合计两遍、不能补零或猜单位，任务5/6/8验证。
4. 修改资源 ID 或直接下载地址：查看者写操作和未授权下载均被拒绝，任务2/9/14验证。
5. 算法返回错任务、错时间或非有限数值：不入成功结果，任务11/12验证。

## 文件组织与验证约定

下面路径均相对于后端根目录，`E` 表示 `ruoyi-energy/src/main/java/com/ruoyi/energy`，`T` 表示 `ruoyi-energy/src/test/java/com/ruoyi/energy`。

| 位置 | 职责 |
| --- | --- |
| `ruoyi-energy/pom.xml` | 能源模块及必要依赖 |
| `E/asset`、`E/telemetry` | 各业务的 controller/service/mapper/domain/dto |
| `E/importing`、`E/exporting` | 文件解析、任务、报告和下载 |
| `E/task`、`E/prediction` | 持久化任务、模型契约与预测结果 |
| `ruoyi-energy/src/main/resources/mapper/energy` | MyBatis XML |
| `sql/energy/V001__*.sql` 等 | 只随所属任务增加的版本化 SQL |
| `scripts/energy` | 备份、迁移执行、检查和演示脚本 |
| `docs/energy` | 本机启动、接口、算法契约、验收记录 |
| `T`、`ruoyi-admin/src/test` | 业务单元测试和应用级集成测试 |

测试约定：业务单元测试随 `mvn test` 执行；MySQL、认证和 HTTP 集成测试使用 Maven Failsafe 的 `energy-it` profile（任务1建立），凭据从环境读取。执行 `mvn verify -Penergy-it` 必须连接独立测试库并实际运行 `*IT`，不能因缺凭据跳过后仍声称通过。测试只清理该次测试在测试库创建的记录。

每步通用流程：写出该步最重要的失败用例 → 执行并确认失败原因符合预期 → 最小实现 → 定向测试与相关回归 → `git diff --check` 和检查实际差异 → 精确暂存本步文件 → `git commit` → 回报提交号、测试与下一步。配置或文档任务执行对应实际检查，不添加仅复制实现的测试。

## 提交步骤总览

| 步骤 | 可交付结果 | 提交标题 |
| --- | --- | --- |
| 0 | 本设计与计划 | `docs: plan energy backend migration` |
| 1 | 可复现运行基线与测试入口 | `chore: establish reproducible backend baseline` |
| 2 | 业务模块、资产指标与最小增量表 | `feat: add energy module and asset catalog` |
| 3 | 历史 RAW 迁移和分页查询 | `feat: migrate historical telemetry with provenance` |
| 4 | 持久化导入任务和错误报告 | `feat: add persistent import task workflow` |
| 5 | Java 光伏 Excel 增量导入 | `feat: import photovoltaic workbooks in Java` |
| 6 | Java 用能 Excel 增量导入 | `feat: import energy consumption workbooks` |
| 7 | JSON 八序列及标准化规则 | `feat: import all inverter telemetry series` |
| 8 | 曲线、最新值与统计 | `feat: add telemetry trends and statistics` |
| 9 | 异步导出和受保护下载 | `feat: add authorized telemetry exports` |
| 10 | 模型配置与 HTTP 契约 | `feat: define model configuration and prediction contract` |
| 11 | 持久化预测任务和真实服务调用 | `feat: execute persistent prediction tasks` |
| 12 | 预测结果、实测对比与误差 | `feat: compare predictions with observed telemetry` |
| 13 | 就绪检查、任务日志与运行支持 | `feat: add energy service readiness and task diagnostics` |
| 14 | 全流程验收与交付 | `test: verify energy backend acceptance workflow` |

共 14 次业务/工程改造提交，加本次文档提交。若真实模型阻塞，可继续不依赖模型的验收，步骤11的真实接入、相关步骤12及最终验收保留明确未通过项。

### 任务1：运行基线、配置和测试入口

**Files:** 修改 `.gitignore`、`pom.xml`、`ruoyi-admin/pom.xml`、必要的两个 application YAML；新增 `docs/energy/local-development.md`、`scripts/energy/start-local.ps1`、`ruoyi-admin/src/test/java/com/ruoyi/energy/BackendBaselineIT.java`。

**Interfaces:** 后续步骤继承单数据源及 Redis 配置；`energy-it` 读取独立测试库 URL/用户名/密码环境变量。启动脚本通过 `-Distribution Ubuntu-22.04` 和 `-RedisPort 6380` 参数指定 WSL 服务，端口已占用时核实进程并报错，不终止不相关服务。

- [x] 记录当前配置差异、Git 起点、JDK/Maven 版本；备份本地配置，移出真实密码与密钥，保留示例和明确的变量名称。
- [x] 建立测试 profile，先运行 `BackendBaselineIT` 确认前后端依赖未启动时会明确失败；增加登录验证码、退出令牌失效和未认证拒绝的实际断言。
- [x] 启动 MySQL、WSL Redis、后端；执行 `mvn test`、`mvn verify -Penergy-it` 和 `mvn package -DskipTests`。核对测试计数与实际登录结果；测试账号只属于独立测试库。
- [x] 排除备份、日志、上传、本地配置与敏感值；精确提交本步文件。

**完成标准：** 依照文档可启动，配置可复制且无真实凭据，现有登录权限未退化；跳过测试的打包结果单独记载。

验收记录：1项配置回归测试、4项真实MySQL/Redis/HTTP集成测试通过；打包与启动通过。配置优先级回归、本地配置示例、测试库保护脚本和日志相对路径一并纳入本步。WSL最终验证采用用户保持前台窗口的方式，详见本机启动文档。

### 任务2：能源模块、资产与指标目录

**Files:** 修改根 `pom.xml` 和 `ruoyi-admin/pom.xml`；新增 `ruoyi-energy/pom.xml`、`E/asset/{controller,service,mapper,domain,dto}`、`mapper/energy/AssetMapper.xml`、`sql/energy/V001__catalog_and_telemetry.sql`、`scripts/energy/apply-migrations.ps1`；测试 `T/asset/AssetCatalogTest.java`、`ruoyi-admin/src/test/java/com/ruoyi/energy/AssetCatalogIT.java`。

**Interfaces:** `GET /service-areas`、`GET /assets`、`GET /metrics`，`POST /assets`、`PUT /assets/{id}`；`AssetCatalogService.requireAsset(long assetId)` 返回资产元数据；新增资产代码唯一，服务区必须存在。

- [x] 编写资产重复代码、未知服务区、未认证查询及查看者写请求被拒绝的测试，并先确认失败。
- [x] 注册模块并新增 `pv_service_area`、`pv_asset`、`pv_metric`、`pv_source_batch`、`pv_raw_telemetry`、`pv_standard_telemetry` 和 `pv_schema_version`；STANDARD 必须关联 RAW。主键、业务唯一键、时间索引、质量及时间语义随表定义。
- [x] 建立版本号与校验和执行记录：同版本同内容跳过，不同内容拒绝；失败后核对已有 DDL，不假设事务能回滚建表。迁移执行器只接受仓库内已知脚本。
- [x] 实现目录接口、参数校验和 `energy:asset:*` 权限，写接口接入 `@Log`。新增仅后端权限所需的功能记录及 viewer 角色，不开放现有系统管理权限。
- [x] 运行上述测试及 MySQL 集成测试；核对若依表记录未变；提交。

**完成标准：** 模块可启动，目录可维护，权限生效，增量脚本可重复检查且不重复执行。

验收记录：5项单测、9项真实集成测试通过；迁移重跑及校验和保护通过；应用库备份后增量迁移，原有记录保持，业务目录实际读取通过。

### 任务3：历史原型迁移与首个业务查询

**Files:** 新增 `sql/energy/V002__legacy_provenance.sql`、`scripts/energy/migrate-legacy.ps1`、只读源与CLI入口，以及 `E/migration/LegacyTelemetryMigrator.java`、`E/migration/LegacyMigrationReport.java`、`E/telemetry/{controller/TelemetryController.java,service/TelemetryQueryService.java,dto/TelemetryQuery.java}`、对应 Mapper XML、`docs/energy/legacy-migration.md`；测试 `T/migration/LegacyTelemetryMigratorTest.java`、`TelemetryMigrationIT.java`。

**Interfaces:** 内部 `LegacyTelemetryMigrator.migrate(Path source, boolean dryRun)` 返回源/新增/重复/冲突计数和映射报告；不提供任意服务器路径的 HTTP 入口。`GET /telemetry` 按资产、指标和 `[start,end)` 分页，`layer=raw|standard`，默认 `standard`，返回单位、质量、来源和时间语义。

- [x] 先测保留旧新 ID 映射、迁移重复执行、源文件只读及时间边界；迁移范围不包含旧的账号、角色、空预测和调度表。
- [x] 使用仅迁移 profile 的 SQLite JDBC 只读读取现有 SQLite，经 Java 批量写入新表；保留旧字段和批次的原始信息，不依赖旧脚本重建业务库。
- [x] dry-run 核对 101772 RAW 记录、1 服务区、13 资产、13 批次；备份后执行增量迁移并核对每批计数。单位或时间语义未证实的记录仅进 RAW。
- [x] 测试分页上限100、空结果、越界时间、SQL参数绑定及查看者读接口；提供可查询的 RAW 样例，不把它标为已清洗。
- [x] 测试及实际迁移核对后提交，不提交 SQLite、备份或十万条数据 SQL。

**里程碑A：** 后端第一次能够返回项目自己的历史数据；前端可依样例联调查询。

### 任务4：持久化导入任务、幂等与错误报告

**Files:** 新增 `E/task/{TaskState.java,TaskExecutionService.java,PersistentTaskWorker.java}`、`E/importing/{controller/ImportController.java,service/ImportTaskService.java,service/TelemetryWriteService.java,parser/TelemetryParser.java,dto/ParsedSample.java}`；`sql/energy/V003__import_tasks.sql`；测试 `T/task/TaskStateTest.java`、`T/importing/ImportWorkflowTest.java`、`ImportWorkflowIT.java`。

**Interfaces:** `POST /imports` 接收 multipart 文件、格式、目标及映射版本并立即返回 `taskId`；`GET /imports`、`/{id}`、`/{id}/errors`。`TelemetryParser.parse(InputStream input, ImportContext context, SampleConsumer sink)` 流式产出 `ParsedSample`；`TelemetryWriteService.writeBatch(long executionId,List<ParsedSample> samples)` 返回真实新增/重复/冲突/失败计数。

- [x] 先测两个并发相同请求、同键不同值、部分成功、进程中断和空文件；用小型测试解析器验证工作流，不对外伪称业务格式已支持。
- [x] 新增 `pv_import_task`、`pv_task_execution`、`pv_import_error`；状态按设计转换，数据库条件更新领取任务，有限线程和有界队列；资源不足明确返回可重试错误。
- [x] 实现20 MiB内容校验、服务端随机文件名、哈希幂等、错误分页及原始文件追溯；默认错误记录保留完整计数，详情按页读取。
- [x] 实现重启后的排队恢复和运行中 `INTERRUPTED`、显式重试；验证分批写入时终态和真实计数一致，不能重复成功执行。
- [x] 执行工作流及 MySQL 并发集成测试，检查任务权限和日志，提交。

### 任务5：Java 光伏 Excel 导入

**Files:** 新增 `E/importing/parser/PvWorkbookParser.java`、`E/importing/mapping/PvWorkbookMapping.java`、`T/importing/PvWorkbookParserTest.java`；修改解析器注册表；新增 `docs/energy/import-formats.md` 光伏章节及最小脱敏测试夹具。

**Interfaces:** 实现任务4的 `TelemetryParser`，格式标识 `PV_WORKBOOK`；每条样本包含工作表、行列、资产代码、指标、原始单位、时间语义和数值，归一化只接受已确认单位。

- [x] 先测24小时展开、多个工作表、合计行排除、空白与坏单元格、Excel日期、不同值冲突及单位不明；写明 W/kW 的判定证据。
- [x] 复用项目已有 POI，限制工作表/行/解压规模；校验表头和映射版本，不依赖固定文件名猜格式。
- [x] 使用两份现有光伏文件在独立测试库完整导入，核对各文件/资产/日期的计数和样本值；重复导入不新增，坏行可定位。
- [x] 运行解析与实际导入测试，更新接口样例，提交。

### 任务6：Java 用能 Excel 导入

**Files:** 新增 `sql/energy/V004__energy_asset_relations.sql`、`E/importing/parser/EnergyWorkbookParser.java`、`E/importing/mapping/EnergyWorkbookMapping.java`、`T/importing/EnergyWorkbookParserTest.java`；修改格式注册与导入说明。

**Interfaces:** 格式标识 `ENERGY_WORKBOOK`，产出区间电量 kWh；有明确一小时间隔时可生成单独的派生平均负荷指标，不能覆盖原电量，也不能称作瞬时功率。

- [x] 先测跨月/午夜、合计与分表重复累计、缺失值、重复文件、负值处理和区间电量单位；源单位未核实则留 RAW 并报待核实。
- [x] 实现十份现有用能文件的表头映射与增量导入；资产总量序列和分项序列保存可区分的聚合关系。
- [x] 独立测试库按月核对明细与来源合计，仅对确认可比的完整数据作一致性断言；计数解释解析、RAW、STANDARD、重复、冲突、失败各项。
- [x] 运行测试并更新格式文档，提交。

### 任务7：JSON 八序列及标准化

**Files:** 新增 `E/importing/parser/InverterJsonParser.java`、`E/importing/mapping/InverterMetricMapping.java`、`E/telemetry/service/TelemetryNormalizationService.java`、`sql/energy/V005__inverter_metrics.sql`；测试 `T/importing/InverterJsonParserTest.java`、`T/telemetry/TelemetryNormalizationTest.java`。

**Interfaces:** 格式标识 `INVERTER_JSON`；标准化入口 `normalize(ParsedSample sample, MetricDefinition metric)` 返回标准样本或带原因的拒绝结果。指标代码与单位由明确映射表决定，未知标签保留 RAW 并报告，不静默跳过。

- [x] 先测八序列各288点，共2304点均得到处理结果；覆盖功率、频率、三相电压和三相电流的正确映射。
- [x] 校验时间、单位、有限数值及粒度；点值保持 POINT，不推断为区间电量。对本次规则只做单位换算与基础校验，不宣称完成模型归一化或插值清洗。
- [x] 实际导入 JSON，核对每指标计数、来源关联、重复导入和错单位拒绝；已迁移第一功率序列只产生重复，不覆盖既有事实。
- [x] 运行测试，记录旧原型101772与新八序列增量之间的差异原因，提交。

**里程碑B：** 三类文件均可由 Java 接入，具有幂等、错误报告和可追溯的标准层。

### 任务8：趋势、最新值和统计

**Files:** 扩展 `TelemetryController`、`TelemetryQueryService` 和 Mapper；新增 `E/telemetry/service/TelemetryAggregationService.java`、`dto/TrendQuery.java`、`dto/TelemetryStatistics.java`；测试 `TelemetryQueryIT.java`、`T/telemetry/TelemetryAggregationTest.java`。

**Interfaces:** `GET /telemetry/latest`、`/telemetry/trend`、`GET /statistics`；查询必含资产和指标。最新值返回业务时间及历史标志；趋势返回点/区间语义、单位、缺失说明和聚合规则。

- [x] 先测 `[start,end)` 边界、午夜、无数据、不连续采样、空值、功率/电量不同聚合及总表与分表不能重复合计。
- [x] 实现标准层曲线与覆盖率统计，最大10000个返回点，超限要求缩小时间或使用已支持聚合；无权重定义的点功率拒绝虚假聚合。
- [x] 执行 MySQL 查询测试和小型性能核验：现有约十万条记录、5并发、单资产一天曲线，记录机器及预热后 p95；1秒为目标，实测不达标则明确记录并检查索引。
- [x] 文档给出可直接联调的请求/响应、空结果及错误样例；测试后提交。

### 任务9：异步导出与受保护下载

**Files:** 新增 `E/exporting/{controller/ExportController.java,service/ExportTaskService.java,service/CsvExportWriter.java}`、`sql/energy/V006__export_tasks.sql`；测试 `T/exporting/CsvExportWriterTest.java`、`ExportAuthorizationIT.java`。

**Interfaces:** `POST /exports`、`GET /exports/{id}`、`GET /exports/{id}/download`；复用任务4执行器。查看者可申请自己的导出，仅创建者或管理员下载；无公开静态文件URL。

- [x] 先测跨用户ID访问、路径穿越、未认证下载、超过100000行、缺失不补零、文本单元格的CSV公式注入。
- [x] 实现UTF-8 CSV、规范转义及公式防护；导出必须包含资产、指标、时间、值、单位、质量、来源，任务内固定查询条件和数据边界。
- [x] 验证超限明确失败、失败不提供半文件下载，下载授权始终在后端检查；只清理由该任务产生的临时文件。
- [x] 运行导出及权限集成测试，提交。

**里程碑C：** 数据导入、查询、统计、导出可独立演示；不依赖模型交付。

### 任务10：模型配置与算法契约

**Files:** 新增 `E/prediction/{controller/ModelController.java,service/ModelCatalogService.java,gateway/PredictionGateway.java,dto/PredictionRequest.java,dto/PredictionResponse.java}`、`sql/energy/V009__model_catalog.sql`、`docs/energy/prediction-contract.md`；测试 `T/prediction/PredictionContractTest.java`、`ModelConfigIT.java`。

**Interfaces:** `PredictionGateway.predict(PredictionRequest request) -> PredictionResponse`；`GET /models`、`GET /configs`、`PUT /configs/{key}`。配置有类型、边界和允许键，只允许维护模型实际支持的参数。

- [ ] 先测缺特征、错单位、非法范围、未知配置键及用户提供任意调用URL被拒绝。
- [ ] 确定一个模型的版本、输入窗口、特征顺序、时间语义、预处理归属、预测范围、请求响应及错误样例；没有算法组确认的部分显式列为未交付依赖，不编造特征。
- [ ] 模型入口通过部署配置绑定已知模型ID，用户不能指定地址；任务配置后续以不可变快照保存，训练学习率等只在模型真正支持时开放。
- [ ] 使用测试桩验证契约序列化和错误校验；注明只验证契约，未验证真实预测；提交。

### 任务11：预测任务与 HTTP 执行

**Files:** 新增 `E/prediction/{controller/PredictionTaskController.java,service/PredictionTaskService.java,gateway/HttpPredictionGateway.java}`、`sql/energy/V010__prediction_tasks_and_results.sql`；测试 `T/prediction/PredictionTaskTest.java`、`PredictionExecutionIT.java`。

**Interfaces:** `POST /prediction-tasks`、`GET /prediction-tasks`、`GET /prediction-tasks/{id}`；任务复用持久化执行器，保存 executionId、输入数据水位及配置快照。HTTP网关使用5秒连接、60秒读取默认超时，地址来源于任务10已知模型配置。

- [ ] 先测缺输入、算法超时/断连、错taskId/executionId/版本、非有限数值、目标时间越界、重复执行和重启中断。
- [ ] 实现按标准层准备输入、后台调用、完整结果校验、结果与成功状态在同一事务提交；失败不产生成功结果，重试保留原执行记录。
- [ ] 测试桩跑完失败用例；取得算法组真实可运行服务后，实际完成至少一个模型的成功调用、落库和查询，并记录实际版本。
- [ ] 真实服务缺失时可提交已测试的适配实现，但将 A08 与真实联调勾选保持未完成；不把本步整体标为验收通过。
- [ ] 定向测试及 MySQL 集成验证后提交，记录外部依赖状态。

### 任务12：结果查询、实测对比与误差

**Files:** 新增 `E/prediction/service/PredictionComparisonService.java`、`dto/PredictionComparison.java`，扩展任务 Controller 和结果 Mapper；测试 `T/prediction/PredictionComparisonTest.java`、`PredictionResultIT.java`。

**Interfaces:** `GET /prediction-tasks/{id}/results`、`/{id}/comparison`。比较返回合法匹配点、缺失数、覆盖率及 MAE/RMSE；首版不默认使用实际值为0会失真的MAPE。

- [ ] 先测相同时间点但不同单位、点值与区间量错配、实测缺失、实测0、重复目标时刻及没有可比点。
- [ ] 只对同资产、同指标语义、同单位和时间范围匹配的数据计算误差；无实测返回不可评估和空指标，不返回0误差。
- [ ] 用固定小样本验证公式，再对真实模型结果联调；任务历史配置在后续参数修改后保持不变。
- [ ] 通过测试后提交；未取得真实模型时，保留真实比较验收未完成。

**里程碑D：** 一个真实模型从输入数据到可对比结果完整走通。

### 任务13：健康检查、运行日志与故障定位

**Files:** 新增 `E/health/EnergyHealthController.java`、`E/task/TaskDiagnosticsService.java`、`docs/energy/operations.md`；扩展启动脚本；测试 `EnergyReadinessIT.java`。

**Interfaces:** `GET /health/live`、`GET /health/ready`。live 仅提供存活；ready 检查业务表版本、MySQL、Redis及执行器，算法不可用单列为预测不可用，历史查询仍可用；公开响应不得暴露地址、密码或堆栈。

- [x] 先测Redis断开、业务迁移未执行、算法不可用及任务失败；断开操作限测试环境。
- [x] 补充业务请求与taskId/executionId关联、脱敏错误摘要、任务状态查询和备份恢复操作说明；保留现有若依日志能力，不另建完整日志平台。
- [x] 检查队列上限、超时、上传目录和恢复流程；实际验证健康接口及任务诊断，不执行生产恢复或删库。
- [x] 更新最简启动和故障定位说明，验证后提交。

### 任务14：完整验收和交付记录

**Files:** 新增 `docs/energy/acceptance.md`、`docs/energy/demo-runbook.md`、`scripts/energy/verify-local.ps1`、`ruoyi-admin/src/test/java/com/ruoyi/energy/EnergyAcceptanceIT.java`；更新文档中的提交和测试记录。

**Interfaces:** 验收脚本对接前述接口，凭据来自环境，不输出密码、验证码答案或token；只对隔离测试库执行写入与清理。

- [x] 完成A01—A07、A09数据任务恢复和A12 Java部署的逐项验收并记录证据。
- [ ] A08、A10、A11及A09/A12模型部分待算法交付；本轮不宣称预测首版整体通过。
- [x] 实测查看者直接发送写请求被拒绝、用户改ID无法下载他人导出、重复任务不会增加事实；在任务执行中停止测试后端并验证重启终态和恢复计数。
- [x] 执行 `mvn test`、`mvn verify -Penergy-it`、`mvn package -DskipTests`，记录实际执行数量与结果；前端仅做API代理兼容检查，不声称完成未开发的业务页面。
- [x] 记录一次完整演示输入、操作、结果、SQL版本、上游提交及所有改造提交号。真实模型未就绪时将A08及相关比较标为阻塞，其他验收继续完成。
- [x] 提交验收脚本、测试与脱敏记录，不提交实际原始数据、备份、token或运行日志。

## 每步汇报格式与回退边界

每步结束给出：①完成的行为；②修改文件；③实际执行的测试和未测项；④Git提交号和标题；⑤下一步或外部依赖。所有业务任务的复选框只有在相应证据存在时勾选。

代码问题优先通过新的修正提交或 `git revert <commit>` 处理，保留历史。Git 回退不等于数据库回退：首版新增表可保留不用；数据覆盖、删除、恢复整库另行确认。不能用重置 Git 或重导初始化库解决数据问题。

## 本计划的外部依赖

- 现有 Excel 实际单位及汇总口径：任务5/6需从源表或明确的数据说明验证；不以旧代码的指标名字作证据。
- 算法组交付：一个可运行服务、真实模型版本、输入输出和成功/失败样例；影响任务10契约确认、任务11/12真实联调及里程碑D。
- 前端组交付：依接口文档开发业务页面；本计划只保证后端与代理兼容，不承担未约定的前端页面改造。
- 测试运行：独立MySQL测试库与测试账号；仅本机安装，不使用Docker。测试库缺失时先完成代码与单测，集成验收保留未完成，不改用现有业务库冒充测试环境。
