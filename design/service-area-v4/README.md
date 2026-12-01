# 路能观测站｜场区与历史观测

下载 [modao-preview.html](modao-preview.html)，在桌面 Edge 或 Chrome 中打开。**只需要这一个文件**，无需安装、登录或联网。GitHub 的文件查看页展示源码，不是运行预览。这是设计评审原型，未接入 Java、真实账号或墨刀云分享。

![默认场景：云岭服务区屋顶光伏](screenshots/01-scene.png)

## 一分钟评审路径

1. 首页直接点综合楼屋顶或车棚，侧边只显示所选资产的采样功率（kW）。鼠标查看数值；键盘可聚焦曲线，用方向键或 Home / End 切换。
2. 点 **综合楼总表**，聚焦 **09:00–10:00** 的空档，点「查看 09:00–10:00 明细」。历史表定位到这个缺失小时。返回后仍选中同一块表和时段。
3. 换 **充电区分表**，看 **06:00–07:00** 的真实 0 kWh。通过历史页导出 CSV：零值写 0，缺失数值留空；总表与分表不相加。
4. 右上「工作区」可切换到**双轨分析**或**演示入口**。双轨分析保留附件原有的对读、场景放大和逐时演示；历史工作区保留筛选、定位及本地 CSV 导出。

可选云岭、清溪两个服务区。**2026-11-15、2026-11-16 为模拟日期**，其他日期为空状态；示意布局不是实测地图。北京时间。功率为采样点（kW）；电量为小时区间（kWh）；不从功率点计算总用电。

## 实际验收

2026-11-30，使用无网络的 Chromium 浏览器。1920×1080、1366×768 和 390×844 均通过资产选择、键鼠读数、筛选、空数据、历史往返、双轨分析和 CSV 检查；桌面另验全屏。云岭 11-16 日间屋顶末次采样 17:00 / 14.8 kW，12:00 峰值 96.8 kW；综合楼总表记录 10/12 小时，合计 344 kWh，09:00–11:00 无记录。

[笔记本](screenshots/02-laptop.png) · [电表缺口](screenshots/03-meter.png) · [历史查询](screenshots/04-history.png) · [演示入口](screenshots/05-entry.png) · [自动审计结果和人工对比度抽查](AUDIT.md)

## 设计来源与取舍

- [Electricity Maps](https://www.electricitymaps.com/platform/map) 的位置优先布局与[瑞士能源局光伏曲线](https://energeiaplus.com/2026/07/28/noch-aussagekraeftigere-pv-prognosen-update-fuer-energiedashboard/)是两份实屏参考。这里点选的是服务区设施；不复制他方地图，也不把预测当作已接入。
- [Impeccable](https://github.com/pbakaus/impeccable) 与 [Anthropic frontend-design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)：场区负责展示，历史工作台负责找记录；去掉装饰性小标题和默认自动表演，资产名、读数、采样时间优先。
- [AntiSlopUI](https://github.com/Vanszs/AntiSlopUI)：在读某根柱时才调低其他柱的亮度。不用装饰发光，缺口和零值不用颜色单独区分。
- [Awesome DESIGN.md 的 Vercel 条目](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/vercel/DESIGN.md)是第三方设计分析，不是 Vercel 官方标准。只取文字与边界层次，没有复制品牌图形。
- [UI/UX Pro Max 的图表词条](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/data/charts.csv) 与[可用性词条](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/main/src/ui-ux-pro-max/data/ux-guidelines.csv)：保留键盘取值、点击建筑与标签、减少动态效果、表格明细和窄屏返回场景入口。

## 维护

本版融合收到的单文件附件（SHA-256：`0140f18748c82bf1dd4c924e27d9ac301d49956bc922723606230a359217d754`）及已确认的场景大屏。源文件在 [src/](src/)；两个界面共用一套模拟时序数据。V3 旧评审稿保留，不更改后端或已部署的 Vue 页面。

在本目录运行 `node build.cjs` 重新生成交付 HTML；无需安装依赖。复测使用 Node.js、Playwright 和 Chromium：在有 Playwright 的开发环境运行 `node check.cjs --capture`；如使用独立安装，可用环境变量 `PLAYWRIGHT_PATH` 与 `CHROMIUM_PATH` 指定路径。
