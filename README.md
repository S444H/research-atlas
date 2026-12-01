# 研脉 · Research Atlas

**面向具身智能（VLA / World-Action Models / Robot RL）论文与研究者协作关系的交互式三维星图网站**

*An interactive, zero-build WebGL 2 3D star atlas mapping embodied AI (VLA, World-Action Models, and Robot RL) papers, co-authorship bridges, and verified researcher profiles.*

- **在线体验 / Live Demo**：https://s444h.github.io/research-atlas/
- **数据复核档案**：[姓名复核记录.md](姓名复核记录.md)
- **开源协议**：[MIT License](LICENSE)

---

## 界面预览

### 1. 时间塔总览（Time Tower Overview）

按论文发布 / arXiv 年份构建分层天文观测甲板（单层达到阈值自动双环/三环错落排布），直观呈现跨论文共同作者引力连线与合作密度。

![时间塔总览：29 篇论文分层星图与跨论文引力连线](assets/preview/tower.png)

### 2. 单篇论文恒星系统（Single-Paper Star System）

以第一作者或共同第一作者为核心，支持**螺旋航行（Helical）**与**经典星轨（Classic）**切换，自动绘制共同通讯/指导牵引线及跨论文合作对比。

![单篇恒星系统：PriorVLA 螺旋航行与昴星团深空底图](assets/preview/priorvla.png)

### 3. 大规模团队星系（Large-Team Galaxy）

支持字母序共同署名与数十位作者的复杂项目（如 `π0.5`、`π0.6*`），配合智能标签碰撞隐藏、研究者目录联动与跨论文跳转。

![大型合作团队星系：π0.5 多作者星轨与跨论文共同作者对比](assets/preview/pi0-5.png)

---

## 核心特性

- **纯静态、零构建架构**：基于原生 HTML / CSS / ES 与 **WebGL 2** 实现，无需 Node、打包器或外部运行时依赖，可直接托管于 GitHub Pages 或任意静态文件服务器。
- **多种星图视角与视觉预设**：
  - 总览支持 **时间塔（Tower）**、**年轮（Rings）**、**星云（Cluster）** 三种布局；
  - 单篇论文视角（`#paper/<id>`）支持 **螺旋航行（Helical）** 与 **经典星轨（Classic）** 切换；
  - 提供 **星云（Nebula）**、**深空（Field）**、**影像（Photo）** 三套外观预设，结合实拍深空 `.webp` 贴图与程序化星云底图兜底。
- **跨论文合作探索**：
  - **引力网格**：高亮并筛选存在共同作者关联的论文网络；
  - **关系寻径**：通过 BFS 自动查找任意两篇论文之间的最短共同作者桥梁路径，支持逐步核对署名；
  - **巡览模式 & 全局搜索（`/`）**：快速定位任意论文或研究者（`#person/<id>`）。
- **严谨的多语言姓名溯源**：区分**已核实中文名**（严格附带高校教师页、个人双语主页、中文专利等一手公开出处 `nameAudit.sources`）、**外文原名学者**（`international:true`）与**待补闭环中文名**（`chineseNameUnverified:true`），并支持按单篇论文覆写学者在不同时期的署名机构。
- **论文库与本地增量管理（`#library`）**：支持在浏览器本地新增/编辑论文、修订研究者档案，并提供 JSON 备份导出与导入。

---

## 当前数据规模与收录清单

> 数据统计截至 **2026 年 12 月 1 日**：共收录 **29 篇论文**、**383 个署名**、**281 位去重研究者**。

- **研究者姓名状态**：
  - 已核实中文名：**77 人**（均附一手公开来源）
  - 外文原名学者：**85 人**（`international:true`）
  - 暂保留英文署名：**119 人**（`chineseNameUnverified:true`，详见 [姓名复核记录.md](姓名复核记录.md)）
- **时间塔年份分布**：`2024 · 2 篇` · `2025 · 13 篇` · `2026 · 14 篇`
- **主要跨论文桥梁学者**：`Sergey Levine`（9 篇）、`Chelsea Finn`、`Karl Pertsch`、`Suraj Nair`、`Quan Vuong`、`任至意`（`Allen Z. Ren`）、`Yao Lu`、`王晓波`、`郭新宇`、`陈星宇`、`吴正兴`、`张扬`、`Jiangyuan Zhao`、`范宸佑`、`白辰甲`、`李秀` 等。

<details>
<summary>点击展开：已收录的全部 29 篇论文清单（按收录分组）</summary>

| # | 简称 | 年份 | 发表 / 收录状态 | 链接 |
| --- | --- | --- | --- | --- |
| 1 | `PINT` | 2026 | `arXiv` | [arXiv:2610.16355](https://arxiv.org/abs/2610.16355) |
| 2 | `PriorVLA` | 2026 | `NeurIPS 2026` | [arXiv:2605.10925](https://arxiv.org/abs/2605.10925) |
| 3 | `Atomic-WAM` | 2026 | `arXiv` | [arXiv:2610.20157](https://arxiv.org/abs/2610.20157) |
| 4 | `V-JEPA Policy` | 2026 | `arXiv` | [arXiv:2609.37250](https://arxiv.org/abs/2609.37250) |
| 5 | `PRTS` | 2026 | `CoRL 2026 · Spotlight` | [arXiv:2604.27472](https://arxiv.org/abs/2604.27472) |
| 6 | `EffVLA` | 2026 | `CoRL 2026` | [arXiv:2609.13984](https://arxiv.org/abs/2609.13984) |
| 7 | `OpenVLA` | 2024 | `CoRL 2024` | [arXiv:2406.09246](https://arxiv.org/abs/2406.09246) |
| 8 | `OpenVLA-OFT` | 2025 | `RSS 2025` | [arXiv:2502.19645](https://arxiv.org/abs/2502.19645) |
| 9 | `π0` | 2024 | `RSS 2025` | [arXiv:2410.24164](https://arxiv.org/abs/2410.24164) |
| 10 | `FAST` | 2025 | `RSS 2025` | [arXiv:2501.09747](https://arxiv.org/abs/2501.09747) |
| 11 | `π0.5` | 2025 | `CoRL 2025 · Oral` | [arXiv:2504.16054](https://arxiv.org/abs/2504.16054) |
| 12 | `Knowledge Insulation` | 2025 | `NeurIPS 2025` | [arXiv:2505.23705](https://arxiv.org/abs/2505.23705) |
| 13 | `RTC` | 2025 | `NeurIPS 2025` | [arXiv:2506.07339](https://arxiv.org/abs/2506.07339) |
| 14 | `π0.6*` | 2025 | `RSS 2026` | [arXiv:2511.14759](https://arxiv.org/abs/2511.14759) |
| 15 | `RLT` | 2026 | `CoRL 2026 · Oral` | [arXiv:2604.23073](https://arxiv.org/abs/2604.23073) |
| 16 | `SmolVLA` | 2025 | `arXiv` | [arXiv:2506.01844](https://arxiv.org/abs/2506.01844) |
| 17 | `LiLa-WAM` | 2026 | `arXiv` | [arXiv:2608.03701](https://arxiv.org/abs/2608.03701) |
| 18 | `Fast-WAM` | 2026 | `NeurIPS 2026 · Spotlight` | [arXiv:2603.16666](https://arxiv.org/abs/2603.16666) |
| 19 | `Light-WAM` | 2026 | `CoRL 2026` | [arXiv:2606.08242](https://arxiv.org/abs/2606.08242) |
| 20 | `LaWAM` | 2026 | `CoRL 2026` | [arXiv:2606.15768](https://arxiv.org/abs/2606.15768) |
| 21 | `JEPA-WAM` | 2026 | `arXiv` | [arXiv:2608.09381](https://arxiv.org/abs/2608.09381) |
| 22 | `Faster-WAM` | 2026 | `arXiv` | [arXiv:2608.02365](https://arxiv.org/abs/2608.02365) |
| 23 | `VLA-Adapter` | 2025 | `AAAI 2026` | [arXiv:2509.09372](https://arxiv.org/abs/2509.09372) |
| 24 | `GR-RL` | 2025 | `arXiv` | [arXiv:2512.01801](https://arxiv.org/abs/2512.01801) |
| 25 | `DSRL` | 2025 | `CoRL 2025 · Oral` | [arXiv:2506.15799](https://arxiv.org/abs/2506.15799) |
| 26 | `VLA-JEPA` | 2026 | `ECCV 2026` | [arXiv:2602.10098](https://arxiv.org/abs/2602.10098) |
| 27 | `PLD` | 2025 | `ICLR 2026` | [arXiv:2511.00091](https://arxiv.org/abs/2511.00091) |
| 28 | `SimpleVLA-RL` | 2025 | `ICLR 2026` | [arXiv:2509.09674](https://arxiv.org/abs/2509.09674) |
| 29 | `VLASH` | 2025 | `IROS 2026` | [arXiv:2512.01031](https://arxiv.org/abs/2512.01031) |

</details>

---

## 项目结构

```text
research-atlas/
├── index.html          # 单页入口（含自动维护的 ?v= 静态资源缓存戳）
├── data.js             # 全量种子数据：nameAudit、people、papers
├── galaxy-layout.js    # 3D 布局引擎：年轮 / 星云 / 时间塔 与 螺旋航行 / 经典星轨
├── galaxy-gl.js        # WebGL 2 核心渲染管线：深空贴图、三维轨线、恒星光晕、年层甲板
├── galaxy-art.js       # 星空视觉预设、实拍深空摄影署名信息与程序化星云兜底
├── galaxy-path.js      # 跨论文共同作者最短路径搜索（BFS）与高亮联动
├── galaxy.js           # 3D 交互控制器、相机动画、屏幕标签碰撞隐藏与 DOM 投影
├── profiles.js         # 研究者档案、跨论文对比与姓名核验出处渲染
├── app.js              # 路由（#graph / #library / #paper/<id> / #person/<id>）与本地数据管理
├── style.css           # 全局浅/暗色卡片与页面布局样式
├── galaxy.css          # 3D 星图工具栏、节点标签与路径面板样式
├── assets/
│   ├── skies/          # 实拍深空 .webp 底图资源
│   └── preview/        # README 展示截图
├── maintain.ps1        # 数据完整性、nameAudit 规则校验与 ?v= 缓存戳刷新脚本
├── verify.py           # Headless Chrome WebGL 2 端到端自动化校验脚本
├── 姓名复核记录.md      # 按批次记录的论文收录与中文名一手核验台账
├── .nojekyll           # 禁用 GitHub Pages Jekyll 构建以加速静态发布
└── LICENSE             # MIT 开源协议
```

---

## 本地运行与质量校验

### 1. 本地静态预览

在仓库根目录启动任意静态 HTTP 服务即可（无需安装依赖）：

```bash
python -m http.server 8765 --bind 127.0.0.1
```

启动后在浏览器打开 `http://127.0.0.1:8765/` 即可访问。

### 2. 数据校验与缓存戳同步

修改 [data.js](data.js) 或前端源码后，在 PowerShell 中运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\maintain.ps1
```

脚本会校验 `people` / `nameAudit` / `papers` 完整性，并自动刷新 [index.html](index.html) 中的 `?v=<sha256[:10]>` 缓存版本戳（支持 `-CheckOnly` 仅检查不写入）。

### 3. Headless Chrome WebGL 2 端到端校验

确保本机已安装 Google Chrome（或通过 `--chrome` / `CHROME_BIN` 指定可执行文件路径），运行：

```bash
# 默认校验时间塔总览 + 论文库 + 最近 2 篇恒星系统
python ./verify.py

# 校验指定论文并输出截图到 qa-out/
python ./verify.py --paper priorvla --paper pi0-5 --screenshots

# 全量校验所有收录论文的恒星系统
python ./verify.py --all-papers
```

---

## 数据规范与贡献指南

欢迎通过 Issue 或 Pull Request 补充新的具身智能论文、会议录用状态更新或研究者一手中文姓名依据。提交前请遵循以下约束：

1. **一手原文核验**：作者顺序（或 `bylineOrder:'alphabetical'`）、共同一作/通讯/项目负责人角色及机构署名必须直接对照 arXiv 原文 PDF（含首页机构标记与文末 Contributions / Acknowledgments）或官方项目页。
2. **中文名零猜测原则**：
   - 仅当存在**一手公开中文出处**（本人双语个人主页、高校 `.edu.cn` 教师页、公开专利、机构官方中文报道）时，才录入汉字姓名并在 `nameAudit.sources` 登记来源 URL；
   - 暂无可靠一手依据时保留英文原名并标记 `chineseNameUnverified:true`；纯外文署名学者标记 `international:true`；二者均严禁写入 `nameAudit.sources`。
3. **跨论文复用与机构覆写**：同一学者应复用既有 `id` 构建跨论文连线；若机构随时间变化，请在对应 `papers[].members[]` 条目中通过 `affiliations:[...]` 覆写该篇论文的真实署名机构。
4. **`data.js` 单行约定**：`people` 数组中每位学者必须独占一行且以 `{id:'...', name:'...'` 开头，以便 [maintain.ps1](maintain.ps1) 解析校验；新增 `id` 需登记在 `nameAudit.reviewedByDate['YYYY-MM-DD']` 中且不重复。
5. **提交前校验**：请确保 `maintain.ps1` 输出零 `Errors` 且 `verify.py` 检查通过。

---

## 致谢与开源协议

- **深空星空摄影底图来源**（详见 [galaxy-art.js](galaxy-art.js)）：
  - **ESO**（`ESO/S. Brunier`、`ESO/Igor Chekalin`、`ESO/J. Emerson/M. Irwin/J. Lewis`、`ESO/VPHAS+ team`、`ESO/Digitized Sky Survey 2 · Davide De Martin`）
  - **2MASS / IPAC**（银河近红外全天图）
  - **NASA / ESA / Hubble Heritage Team (STScI/AURA)**, George Herbig & Theodore Simon (University of Hawaii)
  - **NOIRLab / NSF / AURA / WIYN**, T.A. Rector (University of Alaska Anchorage), R. Cool (University of Arizona)
- **开源协议**：本项目源代码基于 [MIT License](LICENSE) 开源。
