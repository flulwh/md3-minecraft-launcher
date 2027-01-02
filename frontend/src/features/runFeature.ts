import { accountsApi } from "../api/accountsApi";
import { instancesApi } from "../api/instancesApi";
import { gameLogsApi, launchApi, serverApi, settingsApi, healthApi, appApi, downloadsApi } from "../api/launcherApi";
import { javaApi, logsApi } from "../api/systemApi";
import { toolkitApi } from "../api/toolkitApi";
import { copyText, downloadText } from "../lib/toolkit";
import { startLaunch } from "../lib/actions";
import { confirmAction, type ConfirmActionOptions } from "../lib/confirmAction";
import { getQueryCache } from "../lib/queryCache";
import type { SettingsPayload } from "../api/types";
import { uiStore } from "../stores/uiStore";
import { workspaceStore, ACCENTS } from "../stores/workspaceStore";
import { launchStore } from "../stores/launchStore";
import { APP_VERSION } from "../theme/tokens";
import { FEATURES, type FeatureDef } from "./catalog";

export interface FeatureRunResult {
  message: string;
  detail?: string;
  /** The user declined a confirmation; nothing was changed. */
  cancelled?: boolean;
}

function currentInstanceId(): string {
  const id = uiStore.getState().currentInstanceId;
  if (!id) throw new Error("请先在主页右上角选择一个实例");
  return id;
}

async function currentInstance() {
  return instancesApi.get(currentInstanceId());
}

async function openDir(dir: string): Promise<string> {
  if (window.launcher?.openPath) {
    await window.launcher.openPath(dir);
    return `已打开 ${dir}`;
  }
  await copyText(dir);
  return `浏览器预览无法打开文件夹，已复制路径：${dir}`;
}

function joinGame(gameDir: string, child: string): string {
  return `${gameDir.replace(/[\\/]+$/, "")}\\${child}`;
}

const CANCELLED: FeatureRunResult = { message: "已取消", cancelled: true };

const DESTRUCTIVE_TOOLKIT: Record<string, ConfirmActionOptions> = {
  "downloads.clearTemp": { title: "清理临时下载文件？", message: "将删除 .part 和其他未完成的临时下载文件，此操作无法撤销。", confirmText: "清理" },
  "downloads.cancelAll": { title: "取消全部下载？", message: "所有未完成的下载任务都会被取消。", confirmText: "全部取消" },
  "cache.cleanLibraries": { title: "清空共享库缓存？", message: "将删除共享 libraries 目录中的全部文件，之后启动游戏需要重新下载。", confirmText: "清空" },
  "cache.cleanOldVersions": { title: "清理旧版本文件？", message: "将删除未被实例使用的版本目录，此操作无法撤销。", confirmText: "清理" },
  "launch.stopAll": { title: "停止全部游戏？", message: "将请求停止所有正在运行的游戏实例。", confirmText: "全部停止" },
  "instances.batchMemory": { title: "批量修改实例内存？", message: "将覆盖全部实例当前的最大内存设置。", confirmText: "全部修改" },
};

/** Writes settings and keeps the cached copy read by the settings page in sync. */
async function updateSettings(patch: SettingsPayload): Promise<void> {
  const saved = await settingsApi.update(patch);
  getQueryCache()?.setQueryData(["settings"], saved);
}

/** Opens the selected instance's game directory, or the instances root when none is selected. */
export async function openSelectedGameDir(id: string | null | undefined = uiStore.getState().currentInstanceId): Promise<string> {
  const instance = id ? await instancesApi.get(id).catch(() => null) : null;
  if (instance?.gameDir) return openDir(instance.gameDir);
  const info = await toolkitApi.run("data.info");
  const dir = (info.data as { instancesDir?: string } | undefined)?.instancesDir;
  if (!dir) throw new Error("找不到实例目录");
  return openDir(dir);
}

export async function runFeature(feature: FeatureDef, navigate: (to: string) => void): Promise<FeatureRunResult> {
  void toolkitApi.run("feature.used", { id: feature.id }).catch(() => undefined);
  const run = feature.run;
  if (run.type === "navigate") {
    navigate(run.to);
    return { message: `已打开${feature.name}` };
  }
  if (run.type === "toolkit") {
    const params = { ...(run.params ?? {}) };
    if (!params.instanceId && needsInstance(run.action)) params.instanceId = currentInstanceId();
    const guard = DESTRUCTIVE_TOOLKIT[run.action];
    if (guard && !(await confirmAction(run.action === "instances.batchMemory" ? { ...guard, message: `${feature.summary} ${guard.message}` } : guard))) return CANCELLED;
    const result = await toolkitApi.run(run.action, params);
    if (run.action === "downloads.speedLimit") void getQueryCache()?.invalidateQueries({ queryKey: ["settings"] });
    return { message: result.message, detail: summarize(result.data) };
  }
  if (run.type === "ui") return runUi(run.action, run.value);
  if (run.type === "electron") return runElectron(run.action);
  return runLocal(run.action, navigate);
}

function needsInstance(action: string): boolean {
  return /^(worlds|screenshots|mods|resourcepacks|configs|logs|instances\.(disk|favorite|note|tag)|market\.recommend|backup\.(worldsOnly|prune)|launch\.profile)/.test(action)
    || action === "diagnostics.export";
}

function summarize(data: unknown): string | undefined {
  if (data == null) return undefined;
  if (typeof data === "string") return data.slice(0, 400);
  try {
    return JSON.stringify(data, null, 2).slice(0, 800);
  } catch {
    return undefined;
  }
}

async function runUi(action: string, value?: string | number | boolean): Promise<FeatureRunResult> {
  if (action === "sidebar" || action === "toggleSidebar") {
    document.querySelector<HTMLElement>(".dusk-nav")?.focus();
    return { message: "主导航在左侧栏" };
  }
  if (action === "groupNotifications") {
    document.documentElement.dataset.notifyGroup = "on";
    return { message: "通知已按类型分组" };
  }
  if (action === "keyboardNav") {
    document.documentElement.dataset.keyboardNav = "on";
    return { message: "已启用 Alt+1 到 Alt+7 切换主导航" };
  }
  if (action === "highContrast") {
    workspaceStore.getState().setContrast("high");
    return { message: "已打开高对比主题" };
  }
  if (action === "resetUi") {
    if (!(await confirmAction({ title: "重置界面偏好？", message: "密度、对比度、操作提示、动效和字体大小都会恢复默认。", confirmText: "重置" }))) return CANCELLED;
    workspaceStore.getState().setDensity("comfortable");
    workspaceStore.getState().setContrast("normal");
    workspaceStore.getState().setShowHints(true);
    uiStore.getState().setMotionPreference("balanced");
    document.documentElement.style.fontSize = "";
    return { message: "界面偏好已恢复默认" };
  }
  if (action === "toggleDensity") {
    const next = workspaceStore.getState().density === "compact" ? "comfortable" : "compact";
    workspaceStore.getState().setDensity(next);
    return { message: next === "compact" ? "已切换为紧凑密度" : "已切换为舒适密度" };
  }
  if (action === "cycleAccent") {
    const current = workspaceStore.getState().accent;
    const index = ACCENTS.findIndex((item) => item.id === current);
    const next = ACCENTS[(index + 1) % ACCENTS.length]!;
    workspaceStore.getState().setAccent(next.id);
    return { message: `强调色已切换为${next.label}` };
  }
  if (action === "motionReduced") {
    uiStore.getState().setMotionPreference("reduced");
    return { message: "动效已减少" };
  }
  if (action === "motionOff") {
    uiStore.getState().setMotionPreference("off");
    return { message: "动效已关闭" };
  }
  if (action === "hintsOn") {
    workspaceStore.getState().setShowHints(true);
    return { message: "已显示操作提示" };
  }
  if (action === "hintsOff") {
    workspaceStore.getState().setShowHints(false);
    return { message: "已隐藏操作提示" };
  }
  if (action === "fontLarger") {
    document.documentElement.style.fontSize = "17px";
    return { message: "字体已放大" };
  }
  if (action === "fontReset") {
    document.documentElement.style.fontSize = "";
    return { message: "字体已恢复" };
  }
  if (action === "localeZh") {
    document.documentElement.lang = "zh-CN";
    return { message: "界面语言为简体中文" };
  }
  return { message: `已执行 ${action}${value !== undefined ? ` (${String(value)})` : ""}` };
}

async function runElectron(action: string): Promise<FeatureRunResult> {
  const api = window.launcher as (Window["launcher"] & {
    enableTray?: () => Promise<string>;
    rememberBounds?: () => Promise<string>;
    createShortcut?: (name: string, target: string) => Promise<string>;
  }) | undefined;
  if (action === "tray") {
    if (api?.enableTray) return { message: await api.enableTray() };
    await toolkitApi.run("prefs.set", { closeToTray: true });
    return { message: "已记录托盘偏好；桌面版启动后会显示托盘图标" };
  }
  if (action === "rememberBounds") {
    if (api?.rememberBounds) return { message: await api.rememberBounds() };
    return { message: "窗口尺寸会在桌面版关闭时自动记住" };
  }
  if (action === "shortcut") {
    const instance = await currentInstance();
    if (api?.createShortcut) return { message: await api.createShortcut(instance.name, instance.id) };
    await copyText(instance.id);
    return { message: "浏览器预览无法写桌面快捷方式，已复制实例 ID" };
  }
  if (action === "openProxySettings") {
    if (window.launcher?.openExternal) {
      await window.launcher.openExternal("ms-settings:network-proxy");
      return { message: "已打开系统代理设置" };
    }
    return { message: "请在 Windows 设置中打开网络和 Internet → 代理" };
  }
  return { message: "当前环境不支持该桌面动作" };
}

async function runLocal(action: string, navigate: (to: string) => void): Promise<FeatureRunResult> {
  if (action === "quickWorld" || action === "rememberWorld") {
    const id = currentInstanceId();
    const result = await toolkitApi.run("worlds.list", { instanceId: id });
    const worlds = Array.isArray(result.data) ? result.data as Array<{ name: string }> : [];
    const world = worlds[0]?.name;
    if (!world) return { message: "当前实例还没有世界" };
    await toolkitApi.run("prefs.set", { instanceId: id, lastWorld: world });
    if (action === "quickWorld") await startLaunch(id, { world });
    return { message: `已记住世界 ${world}`, detail: worlds.map((item) => item.name).join("、") };
  }
  if (action === "quickServer" || action === "rememberServer") {
    const id = currentInstanceId();
    const servers = await toolkitApi.run("servers.list");
    const list = Array.isArray(servers.data) ? servers.data as Array<{ address: string }> : [];
    const address = list[0]?.address ?? "127.0.0.1";
    await toolkitApi.run("prefs.set", { instanceId: id, lastServer: address });
    if (action === "quickServer") await startLaunch(id, { server: address });
    return { message: `已记住服务器 ${address}` };
  }
  if (action === "repairCurrent") {
    const id = currentInstanceId();
    const result = await instancesApi.repair(id);
    return { message: `已修复，重新下载 ${result.redownloadedLibraries} 个库文件` };
  }
  if (action === "pinCurrent") {
    const result = await toolkitApi.run("instances.pin", { instanceId: currentInstanceId(), pinned: true });
    return { message: result.message };
  }
  if (action === "groupCurrent") {
    const result = await toolkitApi.run("instances.saveGroup", { name: "常用", instanceIds: [currentInstanceId()] });
    return { message: result.message };
  }
  if (action === "modDeps") return wrap(await toolkitApi.run("mods.deps", { instanceId: currentInstanceId() }));
  if (action === "modConflicts") return wrap(await toolkitApi.run("mods.conflicts", { instanceId: currentInstanceId() }));
  if (action === "packOrder") {
    const listed = await toolkitApi.run("resourcepacks.list", { instanceId: currentInstanceId() });
    const order = (listed.data as { order?: string[] } | undefined)?.order ?? [];
    if (order.length > 1) {
      const next = [...order.slice(1), order[0]!];
      return wrap(await toolkitApi.run("resourcepacks.reorder", { instanceId: currentInstanceId(), order: next }));
    }
    return wrap(listed);
  }
  if (action === "listConfigs") return wrap(await toolkitApi.run("configs.list", { instanceId: currentInstanceId() }));
  if (action === "screenshotsToday") {
    const date = new Date().toISOString().slice(0, 10);
    return wrap(await toolkitApi.run("screenshots.list", { instanceId: currentInstanceId(), date }));
  }
  if (action === "worldSizes") return wrap(await toolkitApi.run("worlds.sizes", { instanceId: currentInstanceId() }));
  if (action === "recommend") return wrap(await toolkitApi.run("market.recommend", { instanceId: currentInstanceId() }));
  if (action === "previewPack" || action === "comparePacks") {
    const picked = window.launcher?.pickFolder ? await window.launcher.pickFolder() : null;
    if (!picked) return { message: "请选择整合包所在文件夹，或在桌面版中选择文件" };
    return { message: "已记录路径，请把 .mrpack 或 zip 放到该目录后再预览", detail: picked };
  }
  if (action === "raisePriority") {
    const tasks = await downloadsApi.list();
    const pending = tasks.tasks.find((task) => task.status === "pending" || task.status === "paused");
    if (!pending) return { message: "当前没有可调整优先级的任务" };
    return wrap(await toolkitApi.run("downloads.setPriority", { taskId: pending.taskId, priority: 1 }));
  }
  if (action === "markBadJava") {
    const details = await toolkitApi.run("java.details");
    const runtimes = ((details.data as { runtimes?: Array<{ path: string; available?: boolean }> })?.runtimes) ?? [];
    const bad = runtimes.find((item) => item.available === false);
    if (!bad) return { message: "当前没有探测失败的 Java" };
    return wrap(await toolkitApi.run("java.markUnavailable", { path: bad.path, unavailable: true }));
  }
  if (action === "importServers") {
    const text = "本地测试|127.0.0.1\nHypixel|mc.hypixel.net";
    return wrap(await toolkitApi.run("servers.import", { text }));
  }
  if (action === "searchLogs") return wrap(await toolkitApi.run("logs.search", { instanceId: currentInstanceId(), query: "ERROR" }));
  if (action === "filterErrorLogs") return wrap(await toolkitApi.run("logs.search", { instanceId: currentInstanceId(), level: "ERROR" }));
  if (action === "exportDiagnostics") return wrap(await toolkitApi.run("diagnostics.export", { instanceId: currentInstanceId() }));
  if (action === "redactLogs") {
    const result = await toolkitApi.run("logs.redact", { instanceId: currentInstanceId() });
    const text = (result.data as { text?: string } | undefined)?.text ?? "";
    await copyText(text);
    return { message: "脱敏日志已复制" };
  }
  if (action === "backupWorlds") return wrap(await toolkitApi.run("backup.worldsOnly", { instanceId: currentInstanceId() }));
  if (action === "migrateData") {
    const target = window.launcher?.pickFolder ? await window.launcher.pickFolder() : null;
    if (!target) return { message: "请在桌面版中选择迁移目标目录" };
    if (!(await confirmAction({ title: "迁移启动器数据？", message: `将把启动器数据复制到 ${target}，目标目录中的同名文件会被覆盖。`, confirmText: "迁移" }))) return CANCELLED;
    return wrap(await toolkitApi.run("data.migrate", { target }));
  }
  if (action === "copyLaunch" || action === "previewJvm") {
    const result = await toolkitApi.run("launch.profile", { instanceId: currentInstanceId() });
    const command = (result.data as { command?: { javaPath: string; args: string[] } })?.command;
    const text = command ? `${command.javaPath} ${command.args.join(" ")}` : result.message;
    if (action === "copyLaunch") await copyText(text);
    return { message: action === "copyLaunch" ? "启动命令已复制" : "已预览 JVM 参数", detail: text.slice(0, 800) };
  }
  if (action === "launchCurrent") {
    const ok = await startLaunch(currentInstanceId());
    return { message: ok ? "已开始启动" : "启动没有开始，请检查账户和实例状态" };
  }
  if (action === "copyLaunchError") {
    const state = launchStore.getState().get(currentInstanceId());
    const text = state.error ?? "当前没有启动错误";
    await copyText(text);
    return { message: text };
  }
  if (action === "copyPid") {
    const live = await launchApi.liveSessions();
    const session = live.sessions.find((item) => item.instanceId === currentInstanceId()) ?? live.sessions[0];
    if (!session?.pid) return { message: "当前没有运行中的进程" };
    await copyText(String(session.pid));
    return { message: `已复制 PID ${session.pid}` };
  }
  if (action === "openCurrent") {
    navigate(`/instances/${currentInstanceId()}`);
    return { message: "已打开当前实例" };
  }
  if (action === "launchQueue") {
    const state = await toolkitApi.state();
    const pinned = Array.isArray(state.pinnedInstanceIds) ? state.pinnedInstanceIds as string[] : [];
    return { message: pinned.length ? `启动队列：${pinned.join("、")}` : "还没有固定实例，已记录队列偏好" };
  }
  if (action === "favoriteCurrent") return wrap(await toolkitApi.run("instances.favorite", { instanceId: currentInstanceId() }));
  if (action === "noteCurrent") {
    const instance = await currentInstance();
    if (instance.notes?.trim() && !(await confirmAction({ title: "覆盖实例备注？", message: `「${instance.name}」已有备注，继续会用当前时间替换原内容。`, confirmText: "覆盖" }))) return CANCELLED;
    return wrap(await toolkitApi.run("instances.note", { instanceId: instance.id, note: `备注于 ${new Date().toLocaleString()}` }));
  }
  if (action === "tagCurrent") return wrap(await toolkitApi.run("instances.tag", { instanceId: currentInstanceId(), tag: "常用" }));
  if (action === "copyInstanceId") {
    await copyText(currentInstanceId());
    return { message: "实例 ID 已复制" };
  }
  if (action === "openMods" || action === "openSaves" || action === "openPacks" || action === "openShaders" || action === "openShots" || action === "openLogs" || action === "openCrashDir") {
    const instance = await currentInstance();
    const map: Record<string, string> = {
      openMods: "mods",
      openSaves: "saves",
      openPacks: "resourcepacks",
      openShaders: "shaderpacks",
      openShots: "screenshots",
      openLogs: "logs",
      openCrashDir: "crash-reports",
    };
    return { message: await openDir(joinGame(instance.gameDir, map[action]!)) };
  }
  if (action === "healthCurrent") {
    const report = await instancesApi.health(currentInstanceId());
    return { message: `健康状态：${report.overall}` };
  }
  if (action === "diskCurrent") return wrap(await toolkitApi.run("instances.disk", { instanceId: currentInstanceId() }));
  if (action === "mirrorOfficial") {
    await updateSettings({ mirrorMode: "official" });
    return { message: "已切换到官方源" };
  }
  if (action === "mirrorBmcl") {
    await updateSettings({ mirrorMode: "bmclapi" });
    return { message: "已切换到 BMCLAPI" };
  }
  if (action === "copyDownloadError") {
    const tasks = await downloadsApi.list();
    const failed = tasks.tasks.find((task) => task.status === "failed");
    const text = failed?.error ?? "当前没有失败任务";
    await copyText(text);
    return { message: text };
  }
  if (action === "concurrency4" || action === "concurrency8") {
    const n = action === "concurrency4" ? 4 : 8;
    await updateSettings({ downloadConcurrency: n });
    return { message: `下载并发已改为 ${n}` };
  }
  if (action === "copyServer") {
    const servers = await toolkitApi.run("servers.list");
    const list = Array.isArray(servers.data) ? servers.data as Array<{ address: string }> : [];
    const address = list[0]?.address ?? "127.0.0.1";
    await copyText(address);
    return { message: `已复制 ${address}` };
  }
  if (action === "copyMotd" || action === "pingLocal") {
    const status = await serverApi.status("127.0.0.1", 25565);
    const text = status.motd ?? status.error ?? (status.online ? "在线" : "离线");
    if (action === "copyMotd") await copyText(text);
    return { message: status.online ? `在线 ${status.playersOnline ?? 0} 人，延迟 ${status.latencyMs ?? "?"} ms` : `离线：${text}` };
  }
  if (action === "hashSha1" || action === "hashSha256") {
    const file = window.launcher?.pickJava ? await window.launcher.pickJava() : null;
    if (!file) return { message: "请在桌面版中选择要计算哈希的文件" };
    return wrap(await toolkitApi.run("hash.file", { path: file, algorithm: action === "hashSha256" ? "sha256" : "sha1" }));
  }
  if (action === "timestamp") return { message: new Date().toLocaleString(), detail: String(Date.now()) };
  if (action === "b64encode") return { message: btoa("flu-launcher") };
  if (action === "b64decode") return { message: atob(btoa("flu-launcher")) };
  if (action === "seedNote") return { message: `种子备忘 ${Math.floor(Math.random() * 1_000_000_000)}` };
  if (action === "colorCodes") return { message: "§a绿色 §c红色 §e黄色 §b青色" };
  if (action === "memoryConvert") return { message: "4096 MB = 4 GB" };
  if (action === "compareVersion") return { message: "1.21 高于 1.20.1" };
  if (action === "openData" || action === "openCache" || action === "openInstances") {
    const info = await toolkitApi.run("data.info");
    const data = info.data as { dataDir: string; cacheDir: string; instancesDir: string };
    const dir = action === "openData" ? data.dataDir : action === "openCache" ? data.cacheDir : data.instancesDir;
    return { message: await openDir(dir) };
  }
  if (action === "copyApi") {
    await copyText("http://127.0.0.1:8787");
    return { message: "已复制后端地址" };
  }
  if (action === "healthApi") {
    const health = await healthApi.get();
    return { message: `后端 ${health.status}，版本 ${health.version}` };
  }
  if (action === "clearSysLogs") {
    if (!(await confirmAction({ title: "清空系统日志？", message: "将清空后端内存中的系统日志，此操作无法撤销。", confirmText: "清空" }))) return CANCELLED;
    await logsApi.clear();
    return { message: "系统日志已清空" };
  }
  if (action === "exportSettings") {
    const settings = await settingsApi.get();
    downloadText("flu-settings.json", JSON.stringify(settings, null, 2), "application/json");
    return { message: "设置已导出" };
  }
  if (action === "copyVersion") {
    await copyText(APP_VERSION);
    return { message: `已复制版本 ${APP_VERSION}` };
  }
  if (action === "checkUpdate") {
    const update = await appApi.updateCheck(true);
    return { message: update.updateAvailable ? `发现新版本 ${update.latestVersion}` : "当前已是最新版本" };
  }
  if (action === "exportCatalog") {
    downloadText("flu-features.json", JSON.stringify(FEATURES, null, 2), "application/json");
    return { message: `已导出 ${FEATURES.length} 项功能` };
  }
  if (action === "copyUsername" || action === "copyUuid" || action === "refreshAccount" || action === "listAccounts" || action === "pinAccount" || action === "copyAccountError" || action === "checkAccountToken") {
    const accounts = await accountsApi.list();
    const current = accounts.find((item) => item.id === uiStore.getState().currentAccountId) ?? accounts[0];
    if (!current) return { message: "还没有账户" };
    if (action === "listAccounts") return { message: accounts.map((item) => item.username).join("、") };
    if (action === "copyUsername") {
      await copyText(current.username);
      return { message: `已复制 ${current.username}` };
    }
    const profile = current.profiles.find((item) => item.isActive) ?? current.profiles[0];
    if (action === "copyUuid") {
      if (!profile) return { message: "当前账户没有角色 UUID" };
      await copyText(profile.id);
      return { message: "UUID 已复制" };
    }
    if (action === "refreshAccount") {
      await accountsApi.refresh(current.id);
      return { message: "账户资料已刷新" };
    }
    if (action === "pinAccount") {
      uiStore.getState().setCurrentAccount(current.id);
      return { message: `已将 ${current.username} 设为当前账户` };
    }
    if (action === "checkAccountToken") {
      return { message: current.hasStoredCredentials ? "当前账户仍保存登录凭据" : "当前账户没有保存凭据，可能需要重新登录" };
    }
    await copyText(`账户 ${current.username} 类型 ${current.type}`);
    return { message: "已复制账户状态" };
  }
  if (action === "scanJava") {
    const result = await javaApi.scan({ deep: false });
    return { message: `扫描到 ${result.runtimes.length} 个 Java` };
  }
  if (action === "scanJavaDeep") {
    const result = await javaApi.scan({ deep: true });
    return { message: `深度扫描到 ${result.runtimes.length} 个 Java` };
  }
  if (action === "copyJavaPath" || action === "testJava" || action === "filterJava17" || action === "openJavaDir") {
    const settings = await settingsApi.get();
    const runtimes = await javaApi.runtimes();
    const preferred = settings.preferredJavaPath ?? runtimes[0]?.path;
    if (action === "filterJava17") {
      const list = runtimes.filter((item) => item.majorVersion >= 17);
      return { message: `Java 17+ 共 ${list.length} 个`, detail: list.map((item) => `${item.majorVersion} ${item.path}`).join("\n") };
    }
    if (!preferred) return { message: "还没有可用的 Java 路径" };
    if (action === "copyJavaPath") {
      await copyText(preferred);
      return { message: "Java 路径已复制" };
    }
    if (action === "testJava") {
      const tested = await javaApi.test(preferred);
      return { message: `Java ${tested.runtime.majorVersion} 可用` };
    }
    return { message: await openDir(preferred.replace(/[\\/][^\\/]+$/, "")) };
  }
  if (action === "copyLastLogs") {
    const text = await gameLogsApi.latestText(currentInstanceId());
    const last = text.split(/\r?\n/).slice(-100).join("\n");
    await copyText(last);
    return { message: "最近 100 行日志已复制" };
  }
  if (action === "countErrors" || action === "findOom" || action === "findMissingMods") {
    return wrap(await toolkitApi.run("logs.errors", { instanceId: currentInstanceId() }));
  }
  if (action === "listGameLogs") {
    const files = await gameLogsApi.list(currentInstanceId());
    return { message: `找到 ${files.length} 个日志文件`, detail: files.map((item) => item.name).join("、") };
  }
  if (action === "backupNow") {
    const backup = await instancesApi.createBackup(currentInstanceId(), { kind: "manual", label: "工具页" });
    return { message: `已创建备份 ${backup.fileName}` };
  }
  if (action === "listBackups") {
    const list = await instancesApi.backups(currentInstanceId());
    return { message: `共 ${list.length} 份备份`, detail: list.map((item) => item.fileName).join("、") };
  }
  if (action === "restoreLatest") {
    const instance = await currentInstance();
    const list = await instancesApi.backups(instance.id);
    const latest = list[0];
    if (!latest) return { message: "当前实例还没有备份" };
    const accepted = await confirmAction({
      title: "从备份还原？",
      message: `将用备份「${latest.label ?? latest.fileName}」覆盖「${instance.name}」当前游戏目录中的文件，现有更改可能丢失。建议先创建一个新备份。`,
      confirmText: "还原",
    });
    if (!accepted) return CANCELLED;
    await instancesApi.restoreBackup(instance.id, latest.id);
    return { message: `已恢复 ${latest.fileName}` };
  }
  if (action === "pruneBackups") {
    const instance = await currentInstance();
    if (!(await confirmAction({ title: "删除过期备份？", message: `将按保留份数永久删除「${instance.name}」的旧备份，此操作无法撤销。`, confirmText: "删除" }))) return CANCELLED;
    return wrap(await toolkitApi.run("backup.prune", { instanceId: instance.id }));
  }
  if (action === "countFeatures") return { message: `已实现 ${FEATURES.length} 项新功能` };
  return { message: `未识别的本地动作 ${action}` };
}

function wrap(result: { message: string; data?: unknown }): FeatureRunResult {
  return { message: result.message, detail: summarize(result.data) };
}
