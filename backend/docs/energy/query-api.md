# 趋势、最新值和统计

以下接口复用`energy:telemetry:list`权限，管理员和energy_viewer均可读取，沿用若依业务code。均为STANDARD层；RAW通过既有分页`GET /api/v1/energy/telemetry?layer=raw`查询。

| 路径前缀 /api/v1/energy | 参数 | 结果 |
| --- | --- | --- |
| GET /telemetry/latest | assetId、metricId | 最新存储值、业务时刻、查询时刻、ageSeconds、freshness、historical |
| GET /telemetry/trend | assetId、metricId、start、end；aggregation=none/hour/day | points、statistics、聚合规则、时区 |
| GET /statistics | assetId、metricId、start、end | 数量、单位、语义、合法总和、最小/最大值、覆盖率与缺失说明 |

时刻使用带时区ISO格式，范围[start,end)。响应时刻为UTC Z；小时/日桶按Asia/Shanghai划分，边缘桶限制到请求范围。每次只查询一个资产、一个指标，不能提交总表和成员列表一起求和；成员关系由资产members接口查询。

```text
/api/v1/energy/telemetry/trend?assetId=<光伏ID>&metricId=<功率指标ID>&start=2024-03-15T16:00:00Z&end=2024-03-16T16:00:00Z&aggregation=none
/api/v1/energy/statistics?assetId=<总表ID>&metricId=<电量指标ID>&start=2025-05-31T16:00:00Z&end=2025-06-30T16:00:00Z
```

最新值按业务时间排序。freshness为NO_DATA、HISTORICAL（超过15分钟）、RECENT或FUTURE；RECENT只表示时刻近，不能证明设备在线。历史导入数据的latest也会明确标记历史，不将最后一次上传时间当作测量时间。返回值保留质量、来源批次/位置、归一规则版本与执行ID。

POINT不求总和、不计算没有采样权重定义的小时/日平均；aggregation只允许none。覆盖率为未知，保留实际时刻及最大相邻间隔，不插值、不补齐。空范围sampleCount=0，数值为空；客户端须按缺失处理，不当作0。

INTERVAL且指标规则SUM时可以求和、按小时/日汇总。coverage=实际覆盖秒数/查询秒数，同时返回coveredSeconds和requestedSeconds；每个汇总桶也有coverage与sourceCount，部分桶不能当完整日总量。未覆盖时间不生成0值点。查询边界切开一个原始电量区间、来源区间相互重叠或跨越聚合桶边界时明确返回400，避免自动分摊或重复累计。

趋势最多返回10000点，超限请缩小范围或使用已支持聚合；聚合/统计最多处理100000条来源记录，超限明确拒绝，不截断。错误参数/不支持的功率聚合400，未知资产/指标404，标准层单位或时间语义不一致409。

本机数据中，4月用能文件只覆盖17–30日，不代表整月完整；6月和11月另有缺失单元格。覆盖率反映实际记录，月合计行不用于补齐。真实请求及5并发性能结果在本步验收后追加。

2026-10-16验收：30项单测、33项真实集成测试通过。应用标准功率日曲线288点、最大实际间隔378秒，最新值正确标记HISTORICAL；4月总表336小时，3891.52 kWh，整月覆盖率0.46666667；6月总表718小时，9090.72 kWh，覆盖率0.99722222，缺2小时，均未补零。

性能环境：Windows-11-10.0.26200-SP0，Java 17.0.19，AMD Ryzen 5 5600H with Radeon Graphics（6核/12线程），内存15.4 GiB；本机MySQL/Redis，RAW 131616、STANDARD 30132。一天288点标准曲线，10次预热后5并发50请求：p50 88.83 ms，p95 115.79 ms，最大116.79 ms，50次均通过；本次达到p95<1秒目标。此为当前单机数据规模结果，不代表生产容量承诺。完整结果保存runtime/step8-verification.json。
