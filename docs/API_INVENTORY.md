# API / IPC 清单（代码基线）

REST 成功 `{success:true,data}`，失败 `{success:false,error:{code,message,details?}}`；尚非统一 requestId/recoverable 协议。详细参数和权限以 `backend/src/api/routes/` 与 `schemas/` 为准。

- `/api/v1/health`；`/auth/{offline,yggdrasil}`、`/accounts[/:id]`。
- `/versions[/latest|/:version|/:version/libraries]`；`/loaders[/:loader/versions]`、实例 loader 安装和删除。
- `/instances` CRUD、plan/install/pause/resume/cancel、repair/health/predelete、backup/restore/duplicate/export/import；`/installs/active`。
- `/instances/:id/content/:kind` 列表、toggle、删除、导入、目录；kind 以路由实现为准。
- `/downloads` 列表及 `/:taskId/{pause,resume,cancel}`；不提供通用 retry API。
- `/java/runtimes`, scan、validate、add、remove、recommendations、test；`/launch`、preview、profile、sessions、incident、stop、kill。
- `/settings`、`/system/logs`；`/api/v2/market` home/search/item/versions/providers/install/uninstall 和实例已安装列表。
- `/ws`：订阅实例、接收下载、安装、启动、内容等事件。`frontend/electron/preload.ts` 限定 window、shell、clipboard IPC；不得用通用任意 IPC 替换。
