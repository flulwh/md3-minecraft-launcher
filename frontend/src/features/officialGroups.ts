export interface OfficialGroupDef {
  id: string;
  title: string;
  hint: string;
  ids: string[];
}

export const EMBEDDED_FEATURES = [
  "N001", "N002", "N003", "N004", "N005",
  "N053", "N054", "N055", "N056", "N057",
  "N060", "N061", "N156",
] as const;

export const DOCK_FEATURES = ["N009", "N010", "N012", "N014", "N075"] as const;

export const OFFICIAL_GROUPS: Record<string, OfficialGroupDef[]> = {
  home: [
    { id: "news", title: "动态", hint: "缓存官方更新并生成中文摘要", ids: ["N058", "N059"] },
    { id: "launch-pref", title: "启动偏好", hint: "多开、退出动作和启动前检查", ids: ["N011", "N013", "N066", "N069", "N070", "N071", "N072"] },
    { id: "launch-cmd", title: "启动命令", hint: "复制命令、预览参数和普通启动", ids: ["N063", "N064", "N065", "N073"] },
    { id: "launch-fail", title: "失败与会话", hint: "错误、崩溃摘要、耗时和进程号", ids: ["N067", "N068", "N074", "N076"] },
    { id: "launch-window", title: "窗口与队列", hint: "全屏、分辨率、Java 和依次启动", ids: ["N077", "N078", "N079", "N080"] },
  ],
  instances: [
    { id: "shortcuts", title: "快捷与导入", hint: "桌面快捷方式、旧启动器和分组", ids: ["N015", "N016", "N017", "N018"] },
    { id: "sort", title: "排序与筛选", hint: "最近游玩、名称、未安装和收藏", ids: ["N081", "N082", "N095", "N100"] },
    { id: "meta", title: "收藏与备注", hint: "收藏、备注、标签和实例编号", ids: ["N083", "N084", "N085", "N086"] },
    { id: "inventory", title: "清单与设置", hint: "占用、导出导入和窗口设置", ids: ["N094", "N096", "N097", "N098", "N099"] },
    { id: "mods", title: "模组与配置", hint: "依赖、冲突、资源包顺序和健康检查", ids: ["N019", "N020", "N021", "N022", "N093"] },
    { id: "folders", title: "常用目录", hint: "模组、存档、资源包、光影、截图和日志", ids: ["N087", "N088", "N089", "N090", "N091", "N092"] },
    { id: "media", title: "截图与世界", hint: "按日期筛选截图并统计世界占用", ids: ["N023", "N024"] },
    { id: "backup", title: "备份", hint: "立即备份、恢复和清理过期副本", ids: ["N047", "N183", "N184", "N185", "N186", "N187"] },
  ],
  marketplace: [
    { id: "content-prep", title: "内容准备", hint: "按实例推荐、整合包预览和版本清单", ids: ["N025", "N026", "N027", "N113"] },
  ],
  downloads: [
    { id: "queue", title: "队列管理", hint: "限速、重试、优先级和批量控制", ids: ["N028", "N029", "N030", "N031", "N101", "N102", "N103"] },
    { id: "inspect", title: "任务查看", hint: "已完成、失败、速度和剩余时间", ids: ["N104", "N105", "N106", "N109", "N110"] },
    { id: "concurrency", title: "并发", hint: "同时下载数量", ids: ["N111", "N112", "N197"] },
  ],
  multiplayer: [
    { id: "discover", title: "发现与检测", hint: "局域网、延迟和本机端口", ids: ["N037", "N040", "N115", "N119", "N120", "N121", "N123", "N124", "N126"] },
    { id: "list", title: "服务器列表", hint: "分组、导入导出和最近连接", ids: ["N038", "N039", "N116", "N117", "N118", "N122", "N125"] },
  ],
  accounts: [
    { id: "profile", title: "当前账户", hint: "皮肤、角色和默认身份", ids: ["N032", "N033", "N161", "N162", "N163", "N165"] },
    { id: "login", title: "登录状态", hint: "账户列表、令牌和失败原因", ids: ["N034", "N164", "N166", "N167", "N168"] },
  ],
  "settings-general": [
    { id: "window", title: "窗口与托盘", hint: "托盘入口、窗口记忆和退出动作", ids: ["N006", "N007", "N008", "N157", "N194", "N195", "N196"] },
    { id: "data", title: "数据与备份", hint: "保留份数、定时备份、迁移和清理", ids: ["N046", "N048", "N049", "N050", "N051", "N188", "N189", "N190", "N191"] },
    { id: "proxy", title: "网络代理", hint: "检测并打开系统代理", ids: ["N052", "N192", "N193"] },
  ],
  "settings-appearance": [
    { id: "look", title: "对比与密度", hint: "高对比、重置偏好、密度和强调色", ids: ["N062", "N145", "N146", "N147"] },
    { id: "motion", title: "动效与提示", hint: "减少或关闭动效，开关操作提示", ids: ["N148", "N149", "N150", "N151"] },
    { id: "font", title: "字体与语言", hint: "放大或恢复字体，确认简体中文", ids: ["N152", "N153", "N199"] },
  ],
  "settings-java": [
    { id: "java-scan", title: "扫描与列表", hint: "架构、不可用标记和本机扫描", ids: ["N035", "N036", "N169", "N170", "N173"] },
    { id: "java-test", title: "测试与路径", hint: "默认路径、测试、筛选和打开目录", ids: ["N171", "N172", "N174", "N175"] },
  ],
  "settings-downloads": [
    { id: "mirror", title: "下载源", hint: "官方源、镜像和可用性检查", ids: ["N107", "N108", "N114"] },
  ],
  "settings-about": [
    { id: "about", title: "版本与设置文件", hint: "复制版本号、检查更新和导入导出设置", ids: ["N143", "N144", "N154", "N155"] },
  ],
  "settings-logs": [
    { id: "diag-log", title: "日志排查", hint: "搜索、过滤、脱敏和错误统计", ids: ["N041", "N042", "N044", "N176", "N177", "N178", "N179"] },
    { id: "diag-crash", title: "崩溃与导出", hint: "诊断包、崩溃目录和备注", ids: ["N043", "N045", "N180", "N181", "N182", "N198"] },
  ],
  "settings-utilities": [
    { id: "convert", title: "换算与文本", hint: "UUID、时间、编码和版本比较", ids: ["N127", "N130", "N131", "N132", "N133", "N134", "N135", "N136"] },
    { id: "files", title: "文件与目录", hint: "哈希、数据目录和后端状态", ids: ["N128", "N129", "N137", "N138", "N139", "N140", "N141", "N142"] },
    { id: "catalog", title: "功能清单", hint: "使用记录和清单导出", ids: ["N158", "N159", "N160", "N200"] },
  ],
};

export function groupedFeatureIds(): string[] {
  const ids: string[] = [...EMBEDDED_FEATURES, ...DOCK_FEATURES];
  for (const groups of Object.values(OFFICIAL_GROUPS)) {
    for (const group of groups) ids.push(...group.ids);
  }
  return ids;
}
