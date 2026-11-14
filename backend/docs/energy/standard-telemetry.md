# 标准层与逆变器 JSON

标准层只包含来源单位、指标和时间语义能核对的数值。当前规则负责单位换算、时间校验和来源关联；不做插值、缺失补零、异常修复或模型预处理。原始文件和RAW保持可追溯。

## JSON 上传

```text
POST /api/v1/energy/imports
file=<JSON>
format=INVERTER_JSON
mappingVersion=inverter-5m-v1
serviceAreaId=<目录ID>
assetId=<明确的目标资产ID>
```

文件根为序列数组，每项包含id、label、unit、records；每条记录有time和value。必须明确指定资产，JSON中的39、59等编号是信号编号，不能作为资产ID；文件名也不用于推断资产。单位来自每条序列，不接受sourceUnit统一覆盖。

| id | label | 指标 | 标准单位 |
| --- | --- | --- | --- |
| 39 | 输出总功率 | PV_ACTIVE_POWER_W | W |
| 59 | 频率 | GRID_FREQUENCY_HZ | Hz |
| 61/62/63 | 交流电压L1/L2/L3 | AC_VOLTAGE_L1_V / L2_V / L3_V | V |
| 64/65/66 | 交流电流L1/L2/L3 | AC_CURRENT_L1_A / L2_A / L3_A | A |

编号和标签必须同时匹配。未知标签或编号写入INVERTER_UNMAPPED对应的RAW，并报告UNMAPPED_LABEL，不进入STANDARD；原标签和记录位置保存在错误及归档中。空值、NaN、无法解析的时刻明确报告。

无时区的源时刻按Asia/Shanghai解释，也接受带时区的ISO时刻；存储和响应使用UTC。所有逆变器量为POINT，start=end。保留实际时分秒，不将每个点扩成五分钟电量区间。来源通常约五分钟采样，但实际文件包含298/299/300/301/302秒及一次378/223秒间隔；偏离名义五分钟的点保留精确时间，granularityMinutes=0表示不规则，不丢弃有效数值。空缺和抖动不通过改时刻来掩盖。

解析采用有上限的流读取：最多64条序列、250000条记录、嵌套16层，限制字符串和数字长度，拒绝重复JSON字段；不执行内容中的任何代码。

## 标准化

W和kW可转换为W；kWh保持区间电量，不能直接换成功率。Hz、V、A要求对应单位。POINT必须起止相同；INTERVAL必须结束晚于开始。缺失、负消费/逆变器数值及超出DECIMAL(24,8)范围的数值需要单独来源规则，不作为当前标准值发布。单位换算质量为DERIVED，未换算且校验通过为VALID；不规则采样本身不改变一个有效POINT的物理含义。

用能Excel的明确kWh小时区间可以进入STANDARD。现有光伏Excel缺少单位/小时统计含义证据，保持UNVERIFIED RAW，不能仅凭指标名称补出标准事实。

每个批次事务同时写RAW、STANDARD、错误与执行计数。标准记录保存raw_id、normalization_version及normalization_execution_id，可沿执行记录追溯本次上传归档。标准业务键已有不同值时记录冲突，不覆盖。

旧原型仅导入了JSON第一条功率序列，并人为给每点附加五分钟结束时刻。本次仅对已确认的LEGACY_SQLITE/json_point_series来源，按来源文件、资产、指标、实际起点、换算后值与单位逐条核对：匹配则复用原RAW ID，新增正确的POINT标准记录，旧RAW起止时刻、值和质量不修改。新标准同时关联本次上传执行，保留旧SQLite与新JSON两份来源证据。其他历史区间不套用这条纠正规则。

计数分别表示解析位置、新RAW、新STANDARD、RAW重复、冲突和失败。标准化失败的数值可能已经作为RAW保留，因此failedCount可能与rawInserted重叠，不能将所有计数直接相加推算文件行数。未知标签、错单位会有RAW及错误，STANDARD为0；仅RAW成功不等于完成清洗。

## 查询

`GET /api/v1/energy/telemetry`默认标准层；layer=raw可查原始层。资产、指标和带时区的start/end必填，范围为[start,end)，分页最大100。空时段返回空列表，不补零。名义采样粒度与真实时间间隔需要分别理解。

最终真实文件与应用库验收结果在本步完成后追加。

2026-10-16验收：25项单测、29项真实MySQL/Redis/HTTP集成测试通过。实际JSON八指标各288点共2304点，新增2016条RAW、复用旧功率288条RAW，生成2304条标准点；全量数值和精确时刻核对一致，kW等价重复及错单位保护通过。十份用能文件另生成27828条标准区间电量。应用库已通过真实上传接口完成11个导入任务，9个SUCCESS、2个PARTIAL（来源12个缺失值），目前RAW共131616、STANDARD共30132。原101772条历史RAW逐行快照保持，原文件哈希保持，系统种子记录在V005迁移前后保持。管理员实际标准功率查询返回288个POINT；备份和任务报告保存在runtime/db-backups、runtime/step7-data-ingestion.json。
