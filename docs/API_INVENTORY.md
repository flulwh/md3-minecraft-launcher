# API / IPC 清单（代码基线）

REST 成功 `{success:true,data}`，失败 `{success:false,error:{code,message,details?}}`；尚非统一 requestId/recoverable 协议。详细参数和权限以 `backend/src/api/routes/` 与 `schemas/` 为准。

- `/api/v1/health`；`/auth/{offline,yggdrasil,microsoft/start,microsoft/poll}`、`/accounts[/:id]`。
- `/versions[/latest|/:version|/:version/libraries]`；`/loaders[/:loader/versions]`、实例 loader 安装和删除。
- `/instances` CRUD、plan/install/pause/resume/cancel、repair/health/readiness/predelete、backup/restore/duplicate/export/import；`/installs/active`。
- `/instances/:id/content/:kind` 列表、toggle、删除、导入、目录；kind 以路由实现为准。
- `/downloads` 列表及 `/:taskId/{pause,resume,cancel}`；不提供通用 retry API。
- `/java/runtimes`, scan、validate、add、remove、recommendations、test、managed、download、ensure；`DELETE /java/managed` 删除启动器安装的 Temurin；`/servers/status`（`host`，省略 `port` 时先查 `_minecraft._tcp` SRV，再按状态协议读取在线、MOTD、图标和延迟）；`/launch`、preview、profile、sessions、incident、stop、kill。
- `/settings`、`/system/logs`、`/system/memory`（本机总内存、可用内存、堆上限与滑杆上限）；`/api/v2/market` home/search/item/versions/providers/install/install-modpack/uninstall 和实例已安装列表/世界列表。设置可保存 `memoryAuto`，开启后启动按本机可用内存与模组数自动分配堆。
- 市场 home/search 支持 `?type=mod|modpack|resourcepack|shader|datapack|world`（省略即跨类型），search 支持空 `q` 浏览类型榜单、`provider=modrinth|curseforge`、`offset/limit`（1–50）、`shaderLoader=iris|optifine`；响应为 `{items,total,offset,limit,hasMore}`。
- `POST /market/install` 接受可选 `worldName`：数据包必须指定世界，世界解压到 `saves/`；整合包改走 `POST /market/install-modpack`，下载 `.mrpack`、导入客户端文件并启动安装。`GET /instances/:id/worlds` 返回存档；`GET /market/providers` 只列出真实可用来源（CurseForge 需要 `CURSEFORGE_API_KEY`）。`GET /instances/:id/market-updates` 列出兼容的新版本；`POST /instances/:id/market-updates/apply` 更新这些项目，请求体可带 `projectIds` 只更新其中一部分。
- `/ws`：订阅实例、接收下载、安装、启动、内容等事件。`frontend/electron/preload.ts` 限定 window、shell、clipboard IPC；不得用通用任意 IPC 替换。
