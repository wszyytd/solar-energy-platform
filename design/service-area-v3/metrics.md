# 指标、接口与交互约定 · 设计评审版

以下基于本次核对的仓库快照 01a72a0：AssetController、TelemetryController、StatisticsController、TelemetryAnalyticsService、TelemetryAggregationService 和对应 DTO。是代码契约核对，不是在线请求验收。下表均为 GET，省略前缀 /api/v1/energy，单位取响应而非写死。页面内容为合成设计样例。

**全屏共同上下文**：演示服务区「云岭」为虚构名称，非实际场地。2026-11-16 北京时间 [06:00,18:00)，点记录按采样时刻，区间记录按覆盖区间读。PV-01 屋顶光伏、PV-02 车棚光伏、M-01 综合楼总表和 M-02 充电区分表是假定目录；“4”是目录数量，不是在线数或 4 份能源贡献。

| 区域 / 问题 | 来源、参数与响应 | 样例及规则 |
|---|---|---|
| 顶部：哪个服务区、哪天、哪个窗口？ | /service-areas；选定 serviceAreaId；/assets 按 serviceAreaId 分页，/metrics 取指标定义。时间选择转带时区 start/end。 | 北京时间；历史数据标签常显，样稿另标“模拟数据”。不以系统当前时间冒充采样时间。 |
| 目录资产多少？ | /assets?serviceAreaId=…&pageNum=1&pageSize=1 → total | 4 项；不取当前页 rows.length。目录是查询时快照，不声称有历史资产存续台账。 |
| 所选站点在窗口中最后一次采样？ | /telemetry/trend，assetId、metricId、start、end、layer=standard、aggregation=none；取 points 中窗口内时刻最大的非空有效点，读 start/value/unit。 | PV-01 17:00 为 14.8 kW。/telemetry/latest 不收 start/end，是全时域最新值，不能替代历史窗口末次。无点显示 —。 |
| 光伏曲线如何变化？ | 同上，曲线按原始时刻绘制；峰值可取同窗 statistics.max，标注时刻从返回点匹配。 | 12:00 峰值 96.8 kW；POINT 不求和、不算覆盖率。无采样计划时不推断设备下线，长间隔不伪造点。 |
| 总表在窗口内记录多少用电？ | /statistics → sum、unit、timeSemantics、aggregationRule；只对选定资产 INTERVAL + SUM 展示。若同一 trend 已含 statistics，可复用。 | M-01 单表 344 kWh（仅已覆盖区间）。切 M-02 后改为“分表用电量”，不与 M-01 相加；无记录是 —，有真实零值才显示 0。 |
| 分时用电、缺口在哪里？ | /telemetry/trend，aggregation=hour 或 day，仅支持可求和的区间指标；points.start/end/value/coverage/quality/sourceCount。 | 12 小时中 09、10 两桶缺失，用斜纹+文字标识；部分覆盖与整桶缺失区分。切日仅对相应范围生成日桶，跨日对齐 Asia/Shanghai。 |
| 时间覆盖是多少？ | /statistics → coverage、coveredSeconds、requestedSeconds、missingNote。coverage 是 0..1 的比率。 | 已覆盖 36,000 s / 请求 43,200 s = 83.3%。不是普遍使用“行数 / 期望行数”；POINT 的 null 显示“不适用”。 |
| 场景中哪些资产可选？ | /assets 显示目录；/assets/{id}/members 用于已建模的成员关系。真实表计层级和坐标不能从名字或成员列表盲推。 | 插图仅示意，不是 GIS、设备在线地图或实时供电路径。真实坐标未配置时退回资产清单。 |
| 趋势与明细如何核对？ | 两个选定资产分别查 trend，以时间轴对齐，kW、kWh 分轨独立刻度。明细 /telemetry?assetId=…&metricId=…&start=…&end=…&layer=standard&pageNum=…&pageSize=… | 12:00：PV-01 采样 96.8 kW；M-01 对应 [12:00,13:00) 47 kWh。不是同期功率差。跳转携带服务区、资产、指标、日期、窗口、聚焦时刻。缺失桶解释为视图占位，不当原始记录。 |

## 需要后端或项目组确认的最小增量（未实现）
- 不必专门为四张卡新增总览接口：现有接口可给目录 total、窗口末值、总表 sum、coverage。若大窗口趋势受点数上限限制且仍需末值，请补有时间边界的 latest-in-window，样例：{"assetId":101,"metricId":1,"windowEnd":"2026-11-16T18:00:00+08:00","sampleAt":"2026-11-16T17:00:00+08:00","value":14.8,"unit":"kW"}；不得截断后当作全窗末值。
- **资产空间绑定**：请先给脱敏平面草图和真实资产对应表。可选配置字段示例：{"serviceAreaId":1,"layoutVersion":"demo-1","assetId":101,"anchorKey":"roof-a","assetRole":"PV","xPct":0.38,"yPct":0.42}。百分比相对指定示意底图，不是地理坐标。
- **计量边界**：若目录没有明确总/分表关系，请给 {"assetId":201,"meterRole":"MAIN","parentMeterId":null}、{"assetId":202,"meterRole":"SUB","parentMeterId":201} 及有效期。多块总表所属边界不清时不展示“全服务区总用电”；本阶段始终只显示所选表。
- **资产与指标映射**：确认哪些 metricId 可用于每种资产以及单位、时间语义；不要仅依据单位猜测指标。没有可选指标时给明确说明。
- 路线标识、楼宇名称、图上点位当前均为示意。只有授权的底图、目录与映射到齐才切到真实场站。不需要提交私人照片、后台账号或原始电表文件。

## Vue 阶段交互验收，不属于本次已实现功能
1. 登录只使用正式登录、验证码、JWT 和动态菜单；登录成功默认数据大屏，可选业务管理。管理入口按权限显示，已有真实资产 CRUD 保留。
2. 服务区变化重置不兼容资产和指标；日期、资产、粒度或范围变化同时刷新卡片/曲线/明细入口。用请求代号取消旧响应，清空上一资产读数后显示骨架。
3. 6 小时 / 12 小时 / 全天在当前北京日期内定义固定窗口；样稿分别建议 [12,18)、[06,18)、[00,24)。无数据保留筛选、无数字不写 0；接口失败卡内显示失败及重试，其他成功面板继续显示；403 单独说明无权限。
4. 时间点支持鼠标定位、点击锁定、键盘前后移动；悬浮显示资产、采样或区间边界、值、单位、质量。点场景光伏或表计切换对应区域；“查看明细”默认带上最近选中资产。全屏有显式退出及 Esc，退出后保留筛选。
5. 后续阶段：先大屏核心联动和真实目录，再正式导入、历史/统计、导出；每阶段独立提交和验收。预测未接入，不占主演示屏，不展示收益、减碳或设备状态。
