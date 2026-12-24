# NEXUS CORE 功能基线（2026-12-19）

状态定义：**部分完成**表示找到真实实现，不代表已在真实 Minecraft、Electron 或外网下验收。本轮为代码走读和自动测试基线，不是完整逐功能验收。

| 模块 | 状态 | 代码证据与缺口 |
|---|---|---|
| 实例 | 部分完成 | `services/instance-service.ts`、`instance/` 与 `routes/instances.ts` 实现创建、编辑、删除、复制、备份/恢复、导入导出和健康检查；模板、自定义封面等未确认。 |
| 原版与 Loader | 部分完成 | `core/version/`、`installation/`、`core/loaders/loader-registry.ts` 注册 Fabric/Quilt/Forge/NeoForge；真实安装与启动未验收。Vanilla 是原版流程，不是注册的 adapter。 |
| 下载 | 部分完成，仍有风险 | 本轮修复活动任务暂停后无法重新入队的问题；本地 HTTP 回归通过。重启恢复、暂停持久化与文件关闭竞态仍需单独验证。见架构文档。 |
| 内容与市场 | 部分完成 | `content-types.ts` 仍以 mod/resourcepack/shaderpack 为落盘类型；市场已接入 Modrinth + CurseForge（后者需 API Key），支持六类资源、offset/total 分页、Iris/OptiFine 光影筛选、数据包/世界安装与整合包一键安装。全面依赖冲突分析/更新仍未完成。 |
| 整合包 | 部分完成 | `instance/ImportManager.ts` + `core/market/modpack-installer.ts` 支持 `.mrpack` 一键下载、客户端文件校验与实例创建；不应推断所有第三方格式（FTB/Technic 等）、升级与回滚均可用。 |
| Java | 部分完成 | `core/java/`、`services/java-service.ts` 和 `/java` 支持扫描、验证及推荐；运行时下载和所有版本规则未完成验收。 |
| 启动与进程 | 部分完成 | `launch-service.ts`、`core/launch/`、`core/process/` 构建参数、启动并记录进程/日志/退出；当前用进程存活 3 秒作为运行判定，不能证明已进入游戏；真实启动未验证。 |
| 账号 | 部分完成 | `routes/auth.ts` 公开离线和 Yggdrasil，Microsoft 官方登录未实现。敏感数据管理不因本审计而宣称完成安全验收。 |
| 诊断 | 部分完成 | `core/process/crash-analyzer.ts` 和 incident API 有规则分析；完整日志覆盖、隐私过滤导出未确认。 |
| 服务器 / 插件 | 未发现实现 | 未发现 server manager 或具备隔离权限的插件运行时。 |
| 设置 | 部分完成 | `services/settings-service.ts`、设置路由和前端设置页；并非任务书所列所有项目均已实现。 |

环境限制：网络仅限指定主机，真实 Minecraft 资源、Electron 图形环境与 Prisma 引擎可能不可用；不得用 mock 结果冒充端到端验收。

## 本轮复核补充

- 安装：修复暂停会话被重复启动覆盖、loader 等待定时器泄漏；已启动的 loader 构建仍无法真正取消，真实加载器安装未验收。
- 资源：新增下载内容校验；已缓存文件默认只检查大小，资源完整性并未在实例健康报告中逐一验证。
- 实例：修复未安装实例复制后错误显示 READY；健康检查的 deep 模式对有元数据的客户端/库做实际哈希。副本失败可能保留部分目录，需要用户检查；真实数据库与跨平台隔离仍待验证。

### 内容和整合包复核（2026-12-19）
- 内容上传：已增加暂存和不覆盖发布；跨平台硬链接兼容及跨操作并发仍待验证。资源包/光影偏好不控制游戏内实际启用状态，UI 已明确提示。
- 整合包（2026-12-24 复核）：mrpack 现在会下载并校验索引中的客户端文件，再由市场一键安装创建实例；非 `.mrpack` 或缺少下载地址的文件仍明确拒绝。MD3 导出不含共享游戏缓存，导入后需要安装而不是直接 READY。

### Java、账号与诊断复核（2026-12-19）
- Java：手动失效条目标记为不可用，自动启动前重新探测；本环境未有真实 Java，切换和游戏启动未验收。
- 账号：Yggdrasil 不再跨独立启动无限期缓存验证结果；服务端异常与拒绝凭据区分，网络故障仍会尽力使用保存凭据。Microsoft 登录未实现，真实认证未验证。
- 诊断：降低 exit 137 / 缺类的错误归因，对进程输出做尽力脱敏；并非全日志脱敏或可安全公开的完整诊断导出。
