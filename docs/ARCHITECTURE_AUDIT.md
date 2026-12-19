# 架构审查

- Electron `frontend/electron/main.ts` / `preload.ts` 提供窗口、剪贴板和 shell 能力；renderer 使用 React Router、TanStack Query、Zustand 和 HTTP/WS，前端不直接执行下载。Fastify `app.ts` 注册分领域路由，`container.ts` 负责组装服务。
- 后端 `core/` 包含 version、loader、java、launch、process、download、content、market 等；`installation/` 编排安装，`instance/` 有备份/导入等；`infrastructure/` 提供 HTTP、缓存、数据库和镜像。
- 原下载管理器将活动任务移出 queue；活动暂停后清理映射，resume 未重新入队，取消已暂停任务可能不落到 cancelled。本轮针对进程内状态机修复；暂停数据持久化未完整接入、恢复记录可能在成功重新入队前删除，仍需另行设计崩溃一致性与测试。
- `process-manager.ts` 将进程存活 3 秒作为 running 启发式，并不证明游戏进入世界，需另行设计可靠状态语义。
- `DownloadManager` 构造器接收 HttpClient 但 enqueue 实际重新创建客户端，是测试性和依赖边界债务；本阶段避免同时重写所有调度器与持久化。
- SQLite/Prisma 模型在 `backend/prisma/schema.prisma`：Account、MinecraftProfile、Instance、InstanceBackup、JavaRuntimeRecord、ContentOverride、DownloadTaskRecord、MarketItem/Version、ContentDependency、InstalledContent、LaunchSession、Setting。数据库记录不能代替磁盘完整性验证。
- 前端多模块依赖 UI event/store 和全局 action binding，必须保留现有协议和 WS 重连同步，逐项迁移并补回归测试。

## 内容与整合包复核
内容上传通过同目录临时文件和硬链接发布，避免不完整文件及并发覆盖；这是文件系统级保障而非与数据库或其他服务操作的全局事务。mrpack 索引此前使用非标准字段并忽略外部文件，现读取标准 dependencies，对尚不支持的客户端文件明确拒绝；完整导入需要独立设计可信下载源、任务恢复、资源隔离和失败回滚。实例 ZIP 并不携带全局游戏缓存，不能视为完整安装。
