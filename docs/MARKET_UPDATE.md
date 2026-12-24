# 资源市场更新（2026-12-24）

本轮把市场从「Mod 首页 + 搜索页」扩成按资源类型组织的浏览入口，并修复走查中确认的控件遮挡/溢出。调研对象是 PCL2 社区版（PCL-CE）的下载页，而不是凭空添加分类。

## PCL-CE 调研依据

- `PCL.Launcher/Views/Pages/Download/PageDownloadLeft.axaml`：左栏只有一个由模块注册表填充的分类导航。
- `PCL.Launcher/Navigation/Catalog/DownloadPageModule.cs`：分类为 Mod / 整合包 / 数据包 / 资源包 / 光影 / 世界 / 收藏夹 / Minecraft 客户端等。
- `PCL.Launcher/Views/Pages/Download/Comp/PageComp.axaml`：右侧是搜索框 → 筛选卡（来源、标签、排序、版本、加载器）→ 结果列表 → 分页；光影有单独的 Iris/OptiFine 选择。
- `PCL.Launcher/Views/Pages/Download/Comp/CompCategoryTags.cs`：分类标签按 `curseforgeId/modrinthSlug` 分离，资源包/光影各自有独立标签表。
- 功能资料：PCL2 CE 公开说明列出的资源类型为模组、整合包、数据包、资源包、光影包与收藏夹；支持搜索、安装、整理与分享。

结论：要复刻的不是「一个搜索框」，而是 **资源类型 → 版本/加载器/分类筛选 → 结果列表/详情 → 安装或导入** 的层级，以及收藏夹这一跨分类入口。

## 已落地（可点数）

### 信息架构
1. 左侧「资源分类」导航：全部资源、Mod、整合包、资源包、光影、收藏夹，支持 URL 深链 `?type=`。
2. 首页「全部资源」改为跨类型精选/最热/最近更新（后端 home 不再硬编码 `type: "mod"`）。
3. 进入具体类型后使用该类型的空关键词榜单，不再要求先输入搜索词。
4. 类型页保留适配实例、版本、加载器（仅 Mod/整合包）、分类、排序五组筛选。
5. 切换类型时自动剔除不属于该类型的分类，避免空结果。
6. 分类标签按类型分表：Mod 的「库/前置」不会出现在光影；资源包有 16x/32x/64x，光影有低/中/高/顶配。
7. 搜索结果页复用同一套类型导航与版本控件，并支持 `?type=shader` 这类空关键词浏览。
8. 所有资源卡片带类型徽标，收藏星标与类型徽标不再重叠。
9. 详情页「返回」会回到来源分类或收藏夹，而不是一律回市场首页。
10. 收藏夹成为独立分类页：本机收藏数量、导出 JSON、清空确认、空态说明。

### 安装/导入闭环
11. Mod、资源包、光影详情页可正常选择实例并安装（沿用原有后端 `installMarket`）。
12. 整合包详情页不再是一排禁用的「暂不支持」按钮：提供「导入本地整合包」和每个版本的「获取文件」。
13. 整合包版本行标记「下载后导入」，说明 `.mrpack` 需要作为新实例导入。
14. 新增 `?import=1` 深链，打开实例页的导入对话框。
15. 实例页导入对话框在说明中明确：仅覆盖文件的 mrpack 可导入，引用外部文件的包会被拒绝。
16. 整合包也应用加载器兼容校验；资源包/光影只校验游戏版本。

### 可见性/可访问性
17. 类型导航在桌面为 PCL 式竖栏，≤1000px 变为可换行的六宫格，不隐藏选项。
18. 市场页移除「全部」下会误导的加载器筛选；总览明确提示进入分类后才能按版本/加载器筛选。
19. 收藏夹页不再显示「Modrinth」来源元信息，改为「本机收藏」。

## 未实现（不提供假入口）

- 数据包、世界/存档：当前 Modrinth provider 不做这两类，未添加 UI 入口。
- CurseForge：provider 是未配置的占位实现，仍只暴露 Modrinth。
- 整合包市场直装：需要完整的 mrpack 文件下载、逐文件校验、overrides 合并与事务回滚；当前只支持「获取文件 → 导入」，且导入器拒绝需要外部客户端文件的包。
- 分页/总数：Modrinth 搜索结果当前一次最多 50 条，后端未暴露 offset/total，因此类型页显示单页榜单，不伪造「下一页」。

## 接口变化

- `GET /api/v2/market/home` 新增可选 `type=mod|modpack|resourcepack|shader`；不传时返回跨类型内容。
- `GET /api/v2/market/search` 允许省略 `q`（空关键词）并配合 `type` 浏览分类榜单。
- 前端 `useMarketHome` 增加可选 `type` 参数与 `enabled` 控制。
- 前端 `marketStore` 增加 `setCategories`；`workspaceStore` 增加 `clearMarketFavorites`。

## 验证

- `frontend`: `npx tsc --noEmit` 通过；`npx vitest run` 18 个文件 / 79 项通过；`VITE_WEB_ONLY=1 npx vite build` 通过。
- `backend`: `npm test` 31 个文件 / 258 项通过（包含新增的 home 类型 facet 测试）。
- 后端 `npm run typecheck` 仍受既有 Prisma Client 未生成阻断（`@prisma/client` 无 `Account`/`PrismaClient` 导出；`prisma generate` 需要访问 `binaries.prisma.sh`，本环境网络不可达）。这不是本轮改动引入。
- 浏览器 1440×1000 / 900×1000 / 390×844 截图走查；390px 下市场、实例详情、下载、工作区、设置均无横向溢出（`.fk-main` scrollWidth == clientWidth == 314）。

## 视觉证据

截图位于 `docs/screenshots/market-update/`：

- `final-market-overview.png`：1440px 全部资源 + 左侧分类栏 + 三列卡片。
- `final-market-shader.png`：光影分类的版本/分类/排序筛选。
- `final-market-modpack.png`、`final-market-modpack-detail.png`：整合包分类与可操作的导入/获取文件详情。
- `final-market-favorites.png`：收藏夹空态与本机来源说明。
- `market-mobile.png`：390px 分类六宫格与单列卡片。
- `market-modpack-mobile.png`：390px 整合包详情，导入说明与「获取文件」完整可见。
- `ui-card-hover-before.png` / `ui-card-hover-after.png`：收藏星标覆盖类型徽标 → 分离。
- `ui-menu-tooltip-before.png` / `ui-menu-tooltip-after.png`：账户菜单打开时提示气泡盖住版本文字 → 隐藏。
- `ui-form-before.png` / `ui-form-after.png`：JVM 预设窄输入 → 填满字段。
- `ui-mobile-tabs-before.png` / `ui-mobile-tabs-after.png`：390px 详情页标签被裁切 → 换行全部可见。
- `ui-mobile-downloads.png`：390px 下载任务操作移到第二行，无横向裁切。
