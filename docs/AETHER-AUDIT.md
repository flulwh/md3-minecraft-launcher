# Project Aether: 基线审计与迁移计划

日期：2026-12-19。范围：依据仓库代码静态审阅主要入口、路由、页面、依赖、IPC、网络和构建边界；并非完整的运行时功能验收，也不是逐个组件的人工可访问性审计。

## 现状和依赖

- `frontend` 是 React 19 + Electron 44 + Vite 8；`backend` 是 Fastify 5。两者分别有 npm 和 pnpm 锁文件。前端无安装包构建脚本；`npm run build` 只构建 renderer、main 和 preload，不等于可分发安装包。
- 前端依赖 MUI 9、Emotion、Material Symbols；`src/theme` 定义 MUI palette 和组件覆盖，页面、布局和许多领域组件直接导入 MUI。`src/design-system` 目前也基于 MUI，不是 headless 的独立系统。Motion 15、Zustand 5 和 React Query 5 已存在，无需重复引入。
- 尚未引入 Radix、Lucide、GSAP、Tailwind 或虚拟列表库。每种依赖必须在具体迁移时评估；不能假装当前已移除 MUI，也不能仅换一个库的默认主题。
- 当前通过 HashRouter 提供首页、实例、实例详情、市场/搜索/详情、下载、账户和设置；模组管理在实例详情，Java 管理在设置，并非独立路由。保持原链接和行为是迁移约束。

## 功能和边界

| 区域 | 当前代码中的能力 | 迁移时保留 / 差距 |
|---|---|---|
| 首页 | 当前实例选择、启动、最近实例、下载概况；`HomePage` + `LaunchButton` | 未见真实游戏截图或实例封面数据；Java 版本不是首页可用字段，不能猜测。需先解决资源许可及数据来源。 |
| 实例 | 创建、导入、筛选/排序、网格/列表；卡片菜单支持复制、备份、删除 | 列表行与卡片操作不完全相同；未发现持久化拖拽排序或自定义封面能力，不能声称已支持。 |
| 实例详情 | 概览、模组、资源包、日志、设置，备份/健康等面板 | 保留每个具体操作、焦点与反馈；共享元素过渡应在交互稳定后单独引入。 |
| 市场 | 分类、搜索筛选、详情、安装；图标来自真实 API | 保留兼容性检查与安装反馈；封面缺失时使用中性占位，不生成假数据。 |
| 下载 | 任务列表、状态、真实字节数、速度和 ETA；暂停、恢复、取消 | `downloadsApi.control` 只暴露 pause/resume/cancel；未发现单任务 retry 或线程状态 API。现有列表有显示上限，并非虚拟化；不能编造。 |
| 设置/Java | 设置分类、运行时扫描及手动添加/删除 | 保留 API 调用和错误状态。 |
| 账户 | 离线和 LittleSkin 账户管理 | 保留选择和实例绑定；不得改变启动时账户解析优先级。 |

## 数据、IPC 与生命周期

- `api/*.ts` -> `http.ts` -> Fastify `/api/v1`。开发模式使用 Vite `/api` 和 `/ws` 代理，生产默认连接本机后端。`hooks/queries.ts` 负责查询、变更与缓存失效。
- 启动由 `lib/actions.ts` 协调账户、`launchApi` 和 `launchStore`；后端负责真正的启动、安装和下载。不能将后端职责移入 UI。
- `ws/wsClient.ts` 处理重连、ping、实例订阅；`layout/AppShell.tsx` 订阅事件并更新下载、安装、启动等 store，断线重连后重新拉取快照。事件监听有卸载清理；socket 是应用级单例，不应在页面迁移中随意断开。
- Electron 的 `preload.ts` 只暴露窗口操作、shell 与剪贴板；`main.ts` 使用 contextIsolation、sandbox 和禁用 nodeIntegration。保留这些安全边界及窗口最大化事件的清理。窗口当前最小 960×640。
- UI 状态由 Zustand 持久化主题、侧栏和账户；服务端状态由 React Query 管理。页面局部的筛选和视图状态在卸载后不保证保留。

## 已知风险与待验证项

1. MUI 深度渗透，逐页替换必须同时验证表单、焦点管理、键盘与对话框；一次性移除依赖会破坏应用。
2. 构建输出中主 JS chunk 大于 500 kB，Material Symbols 字体约 5.35 MB；按需图标替换和分包应先测量再推进。
3. 主窗口、IPC、真实下载、启动与安装未在本轮运行；无性能、FPS、多分辨率或屏幕阅读器测试数据。
4. 仓库有 `electron_output.txt` 等现有文件；未经确认不删除。新增视觉资源应注明来源和许可。
5. 动画仅部分统一：本次建立 tokens/provider 并迁移现有页面与列表过渡。菜单、弹窗、共享元素、状态反馈和低性能模式尚未实现或验证。

## 分阶段文件迁移清单

| 阶段 | 保留 | 新建/修改 | 删除时机与验收 |
|---|---|---|---|
| 0 审计 | `api/`, `stores/`, Electron 与后端 | 本报告，逐功能补充回归用例 | 不删除业务代码；本报告尚需运行时补证。 |
| 1 系统 | 现有 MUI 作为兼容层 | `design-system/tokens`、无样式 primitives、语义组件和暗/亮主题 | 仅在所有引用迁移并测试后移除对应 MUI 组件。 |
| 2 动效 | Motion、Magic UI 许可 | `motion/` tokens/provider、渐进迁移页面和组件 | 保留 reduced motion；禁止双引擎控制同一节点，先测量后增加共享布局。 |
| 3 页面 | API、store、原路由 | 依次迁移 shell、overview、instances、downloads、market、settings、详情 | 每页完成后测试成功/空/失败/键盘及业务操作。模组和 Java 先保留原入口。 |
| 4 性能 | WS 批处理、按任务订阅 | 基于实测引入列表虚拟化、分包和低性能设置 | 验证速度、稳定性、订阅清理，不通过隐藏数据掩盖问题。 |
| 5 验收 | 原后端和 IPC 契约 | 自动测试、Electron 端到端和发行构建 | 全部真实流程、系统主题、无障碍、多窗口尺寸和性能测量后才可宣称 Aether UI 完成。 |

## 本轮变更和验证

- 新增 Aether 调色板常量与 Motion tokens/provider；将现有页面切换和 Magic UI 列表过渡接入共享配置。调色板尚未接管全站主题，不代表设计系统完成。
- 未增删依赖、API 或 IPC。没有引入 GSAP/Radix 等尚无实际使用的库。
- `frontend`: `npm run build` 成功；`npm test` 11 项通过。构建仍提示 Vite 配置兼容性、无效动态导入和大 chunk。
- 未运行真实 Electron、后端集成、游戏启动、安装包构建或性能测试；不能根据单元测试推断这些流程成功。

## 后续增量：确认对话框与下载中心

- `@radix-ui/react-dialog` 用于共享 `ConfirmDialog` 的焦点约束、Escape 和外部点击；新建原生 `AetherButton`、样式和对话框样式。危险操作默认聚焦取消，执行中不允许关闭或重复提交。调用方与现有删除、复制、备份 API 不变。Radix 是新增生产依赖；MUI 仍是应用主体，不能认为迁移完成。
- 下载概况改为紧凑的定义列表、状态筛选变为带 `aria-pressed` 的按钮；数据缺失显示破折号而不是伪造零。任务仍使用原始 API/WS、控制与 500 行显示上限。线程级别和重试未实现。
- 新增确认框与下载筛选组件测试。`npm run build` 成功，`npm test` 16 项通过；仅有 jsdom 测试，并非真实 Electron、下载或屏幕阅读器验收。新增 Radix 后本次构建主 chunk 从约 869 kB 上升至约 919 kB（未压缩），需后续分包测量。
