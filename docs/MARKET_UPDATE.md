# 资源市场更新（2026-12-24）

本轮把市场从「只能搜 Mod」扩成对齐 PCL-CE 的多资源类型市场，并把上一版明确列出的 5 个缺口全部落地：分页、数据包/世界、光影加载器维度、CurseForge 来源、整合包一键安装。调研对象是 PCL2 社区版（PCL-CE）的下载页，不是凭空添加分类。

## PCL-CE 调研依据

- `PCL.Launcher/Views/Pages/Download/PageDownloadLeft.axaml`：左栏只有一个由模块注册表填充的分类导航。
- `PCL.Launcher/Navigation/Catalog/DownloadPageModule.cs`：分类为 Mod / 整合包 / 数据包 / 资源包 / 光影 / 世界 / 收藏夹 / Minecraft 客户端等。
- `PCL.Launcher/Views/Pages/Download/Comp/PageComp.axaml`：右侧是搜索框 → 筛选卡（来源、标签、排序、版本、加载器）→ 结果列表 → 分页；光影有单独的 Iris/OptiFine 选择。
- `PCL.Launcher/Views/Pages/Download/Comp/CompCategoryTags.cs`：分类标签按 `curseforgeId/modrinthSlug` 分离，资源包/光影各自有独立标签表。
- 功能资料：PCL2 CE 公开说明列出的资源类型为模组、整合包、数据包、资源包、光影包与收藏夹；支持搜索、安装、整理与分享。

结论：要复刻的不是「一个搜索框」，而是 **资源类型 → 版本/加载器/分类筛选 → 结果列表/详情 → 安装或导入** 的层级，以及收藏夹这一跨分类入口。

## 已落地（可点数）

### 1. 真正的分页与总数

1. 后端 `search` 返回 `{ items, total, offset, limit, hasMore }`；Modrinth 使用 `total_hits`，CurseForge 使用 `pagination.totalCount`。
2. `GET /market/search` 接受 `offset`（0–100000）与 `limit`（1–50），并把 offset/limit 纳入缓存键，翻页不会读到上一页缓存。
3. 市场分类页每页 30 条、搜索结果页每页 24 条，底部显示「1–30 / 共 N 项 · 第 x / y 页」与上一页/下一页。
4. 切换类型、来源、分类、版本、加载器、光影加载器或排序时自动回到第 1 页，避免停留在不存在的页码。
5. 单页也显示分页条（上一页/下一页禁用），用户能确认结果是完整接口返回而不是写死的榜单。

### 2. 数据包与世界的市场/实例闭环

6. 市场类型扩为 `mod / modpack / resourcepack / shader / datapack / world` 六类，左侧导航、深链 `?type=`、卡片徽标、详情页色板全部接入。
7. 数据包通过 Modrinth 的 `project_type:mod + categories:datapack` facet 检索；详情页识别 Modrinth 把数据包报告成 mod 的情况（`loaders` 含 `datapack`）。
8. 世界存档来自 CurseForge `classId=17`；市场明确标注「世界存档仅支持 CurseForge」，未配置 API Key 时只显示解释空态，不会向 Modrinth 发一个必然为空的「世界」请求。
9. 数据包安装必须先选世界：`POST /market/install` 增加 `worldName`，文件写入 `<world>/datapacks/<file>.zip`，不触碰其他存档。
10. 新增 `GET /instances/:id/worlds`，只列出包含 `level.dat` 的目录，返回名称、大小、修改时间与数据包数量。
11. 世界安装会解压 `.zip`，剥离唯一一层包裹目录，校验根目录存在 `level.dat` 后写入 `saves/<安全名称>`；重名自动生成 ` (2)`，失败回滚不留下半个存档。
12. 实例详情新增「世界」标签页：列出存档、大小、修改时间和数据包数量，可直接打开存档目录。
13. 卸载市场来源的世界只删除安装记录，**不删除玩家存档**；上述行为有单测覆盖，避免误删游戏进度。
14. 数据包卸载会删除对应世界 `datapacks` 下的文件并移除记录。

### 3. 光影的 Iris / OptiFine 独立筛选

15. 市场 store 增加 `shaderLoader: "" | "iris" | "optifine"`，只在光影类型下生效；切换出光影自动清空。
16. 市场分类页与搜索页都有「光影加载器」行：不限 / Iris / OptiFine。
17. Modrinth 使用 `categories:iris|optifine` facet；CurseForge 通过 `/categories?gameId=432&classId=6552` 解析对应 categoryId，并按 classId 缓存。
18. 当前筛选条显示「Iris 兼容 / OptiFine 兼容」可单独移除；后端缓存键包含 `shaderLoader`，切换不会串结果。

### 4. CurseForge 作为真实来源

19. CurseForge provider 不再是占位：实现 search / home / project / versions / version。
20. classId 映射：Mod 6、整合包 4471、资源包 12、光影 6552、数据包 6945、世界 17。
21. 排序映射相关度 2 / 最近更新 3 / 下载量 6；加载器映射 forge 1 / fabric 4 / quilt 5 / neoforge 6；关系类型 3 视为必需依赖。
22. 文件没有 `downloadUrl` 时调用 `GET /mods/:id/files/:fileId/download-url` 解析；版本依赖会进入现有安装链解析。
23. 来源选择条显示 Modrinth / CurseForge；没有配置 `CURSEFORGE_API_KEY` 时 CurseForge 禁用并提示原因，`GET /market/providers` 只返回真实可用的来源。
24. 市场页头部、来源徽标、底部说明、搜索页 meta 都显示当前来源，不再固定写 Modrinth。

### 5. 整合包一键安装

25. 新增 `POST /market/install-modpack`：解析 project/version → 下载 `.mrpack`（带哈希/大小校验）→ `ImportManager` 创建实例并下载索引中的客户端文件 → 写入 overrides/client-overrides → 启动正常安装流程。
26. mrpack 的 `files[]` 现在会真正下载：支持 sha512/sha1 校验、`fileSize`、多下载地址、`env.client=unsupported` 跳过；路径经过 `resolveInside`，已存在文件按冲突拒绝。
27. 下载或导入失败时标记实例 BROKEN，并按 `cleanupOnFailure` 删除半成品实例；成功响应包含 `instance` 与 `installStarted: true`。
28. 详情页整合包提供「一键安装」（顶部、说明卡、每个版本行）与「导入本地包」兜底；成功后 toast 并跳转 `/instances/:id`。
29. 整合包仍可只下载 `.mrpack` 文件，方便手动导入；不再要求用户先「获取文件」再自己找导入入口。

### 6. 可见性与移动端

30. 来源条、分页条、版本行右侧动作、详情页 CTA 都有独立样式；390px 下动作换行，不横向溢出。
31. 左侧导航 8 项（含数据包/存档/收藏夹）在 ≤1000px 变网格、≤600px 三列；仍全部可见。
32. 实例详情「世界」标签与市场数据包世界选择器在 390px 下无裁切。
33. 分类标签按类型分表：数据包有冒险/实用/世界生成等，存档有生存/跑酷/解谜/空岛等，不会把 Mod 的「库/前置」带进光影。

## 数据与接口契约

### 类型

- `MARKET_CONTENT_TYPES = ["mod","modpack","resourcepack","shader","datapack","world"]`
- `MARKET_TYPE_TO_KIND` 仍只覆盖可直接落盘的 mod/resourcepack/shader；数据包/世界走各自的安装分支。
- 前端 `MarketContentType`、`MARKET_CONTENT_TYPES`、`ContentKind` 与后端保持同名。

### 搜索 / 分页

- `GET /api/v2/market/search?q=&provider=&type=&loader=&mcVersion=&categories=&index=&offset=&limit=&shaderLoader=`
- `q` 可为空（分类浏览）；`provider=modrinth|curseforge`；`limit` 1–50。
- 响应：`{ items, total, offset, limit, hasMore }`。

### 安装

- `POST /api/v2/market/install`：`{ instanceId, provider, projectId, versionId, worldName? }`
  - mod/resourcepack/shader：落盘并记入 `installedContent`；
  - datapack：必须带 `worldName`，写入该世界 `datapacks/`；
  - world：解压到 `saves/`；
  - modpack：拒绝并提示走 `install-modpack`。
- `POST /api/v2/market/install-modpack`：`{ provider, projectId, versionId, name? }` → `{ instance, format, fileCount, pendingInstall, installStarted, provider, projectId, versionId }`。
- `GET /api/v2/instances/:id/worlds` → `WorldEntry[]`（含 `datapackCount`）。
- `GET /api/v2/market/providers` → 当前真实可用来源数组。

### 视觉证据

截图位于 `docs/screenshots/market-update/`：

- `market-worlds.png`：1440px 存档分类，来源自动为 CurseForge，分类/版本/排序与分页条完整。
- `market-worlds-mobile.png`：390px 存档分类，八项导航三列，无横向溢出。
- `market-datapack-detail.png`、`market-datapack-mobile.png`：数据包详情与版本行；安装前需选择世界。
- `instance-worlds-panel.png`：实例「世界」标签页，显示存档大小、时间与数据包数量。
- `market-modpack-oneclick.png`：整合包详情的一键安装、导入本地包与逐版本「一键安装 / 文件」。
- `final-market-overview.png`、`final-market-shader.png`、`final-market-modpack.png`、`final-market-modpack-detail.png`、`final-market-favorites.png`、`market-mobile.png`、`market-modpack-mobile.png`：上一轮已交付的总览/光影/整合包/收藏夹/移动端。
- `ui-card-hover-before.png` / `ui-card-hover-after.png`、`ui-menu-tooltip-before.png` / `ui-menu-tooltip-after.png`、`ui-form-before.png` / `ui-form-after.png`、`ui-mobile-tabs-before.png` / `ui-mobile-tabs-after.png`、`ui-mobile-downloads.png`：遮挡与溢出修复对照。

## 前置条件与边界（不是占位功能）

- **CurseForge 需要 API Key**：在 `backend/.env` 或环境变量中设置 `CURSEFORGE_API_KEY`（示例见 `backend/.env.example`）后，`/market/providers` 才返回 `curseforge`。未配置时 UI 禁用并显示原因，不会发请求后报 501。
- **Modrinth 没有世界类型**：世界搜索/详情/安装只走 CurseForge；`world` 分类页在无 CurseForge 时显示解释空态。
- **CurseForge 过滤粒度**：官方搜索一次只接受一个 `categoryId`，因此 CurseForge 下的分类是单选，且与 Iris/OptiFine 加载器二选一；Modrinth 仍支持多分类与加载器同时 AND。
- **世界归档格式**：当前接受根目录或唯一一层子目录内含 `level.dat` 的 `.zip`；`.7z`/多根目录归档会明确报错，不做静默忽略。
- **数据包目标**：必须已有世界存档；没有世界时提示先进入游戏创建，不自动伪造世界。
- **整合包格式**：一键安装只接受 `.mrpack`；索引中的客户端文件必须提供下载地址。未提供地址的文件会被明确拒绝，而不是导入一个缺 Mod 的实例。
- **CurseForge 整合包**：CurseForge 的整合包是带 `manifest.json` 的 `.zip`，不是 `.mrpack`；当前可浏览、下载与打开项目页，但一键安装按钮会禁用并说明原因，不会用失败按钮冒充支持。
- **真实外网未验收**：本环境仅允许 GitHub/npm/PyPI 等指定主机，无法访问 Modrinth/CurseForge 线上 API；provider 行为由单元测试中的模拟 HTTP 覆盖，真实网络、限流与下载 CDN 需在本地环境复核。
- **后端类型检查**：`backend/npm run typecheck` 仍受 `@prisma/client` 未生成阻断（`PrismaClient`/`Account` 无导出，`prisma generate` 需要访问 `binaries.prisma.sh`）；剩余 7 条错误均为该环境问题的连带隐式 any，不是本轮新增逻辑错误。

## 验证

- `frontend`: `npx tsc --noEmit` 通过；`npx vitest run` 18 个文件 / 85 项通过；`VITE_WEB_ONLY=1 npx vite build` 通过。
- `backend`: `npm test` 33 个文件 / 277 项通过（新增分页、数据包/世界安装与卸载、CurseForge 映射、整合包一键安装测试）。
- `backend`: `npx tsc --noEmit` 剩余 7 条既有 Prisma Client 环境错误，无本轮新增文件错误。
- 浏览器 1440×1000 / 390×844 走查；390px 下 `.fk-main` 的 `scrollWidth == clientWidth == 314`。
