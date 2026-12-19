# 数据流

1. 创建/安装：renderer → `api/instancesApi.ts` → Fastify `routes/instances.ts` → instance service / installation manager → version、loader、download、文件系统与数据库；进度经 event bus → WebSocket → 前端 store/query。
2. 启动：`LaunchButton` → `lib/actions.ts`（选择账户和前端状态）→ `/api/v1/launch` → `launch-service`、preflight、version/Java/arguments → process manager；stdout、状态与退出由 WS 传播并记录。
3. 下载：调用方将请求提交 DownloadManager → DownloadTask → HttpClient 流与 `.part` 文件 → 完成校验/重命名；事件经 `wireDownloadEvents` 到 WS，renderer 的 downloadStore 按任务更新。生命周期快照另由 persistence 监听写数据库；不是每个状态都已完整恢复。
4. 内容：market API → provider/version 与兼容检查 → content manager → 下载与实例目录；本地内容走 `routes/content.ts`。操作必须保持实例隔离。
5. Electron 窗口控制走 preload 白名单 IPC；业务 API 走本机 Fastify，不通过 renderer 直接读写磁盘。数据库为 Prisma/SQLite，媒体资源与实例文件在实际目录。
