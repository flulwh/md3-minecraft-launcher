import { NAV_NAMES } from "../lib/navNames";
import { For, Show, createMemo, createSignal } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { Button, EmptyState, PageHeader, SearchInput } from "../fabrickit";

interface HelpTopic {
  id: string;
  icon: string;
  title: string;
  body: string;
  to?: string;
  action?: string;
}

const TOPICS: HelpTopic[] = [
  {
    id: "instance",
    icon: "widgets",
    title: "创建并隔离实例",
    body: "每个实例都有独立的游戏目录，模组、存档、截图和日志互不影响。实例页可以筛选、排序、新建、导入、复制、导出、删除，也可以切换版本并直接启动。新建时可选原版、Fabric、Forge、Quilt、NeoForge 或 LiteLoader。卡片和列表两种视图都能完成这些操作。",
    to: "/instances",
    action: "打开实例",
  },
  {
    id: "modpack",
    icon: "package_2",
    title: "导入整合包",
    body: "支持本地 .mrpack、CurseForge 压缩包，以及 CurseForge、Modrinth、Technic、FTB 的项目编号或链接。FTB 请使用 ftb:编号。导入后会生成新实例，并按包内清单安装依赖。",
    to: "/instances",
    action: "去导入",
  },
  {
    id: "mods",
    icon: "extension",
    title: "安装模组、资源包和光影",
    body: "市场可以搜索模组、整合包、资源包、光影、数据包和世界。装进现有实例后，到实例详情的对应页签启用、停用或删除。实例概览和内容列表会检查市场里的兼容新版本，可以单项更新或一次更新。光影包放在 shaderpacks 目录，需要 Iris 或 OptiFine。",
    to: "/marketplace",
    action: "打开市场",
  },
  {
    id: "world",
    icon: "grass",
    title: "世界与数据包",
    body: "实例详情的世界页可以导入、导出、重命名和删除存档。数据包会安装到所选世界的 datapacks 目录。",
    to: "/instances",
    action: "选择实例",
  },
  {
    id: "java",
    icon: "coffee",
    title: "Java 运行时",
    body: "启动时会按游戏版本匹配 Java。设置页的 Java 运行时可以查看版本和可用性、扫描本机、下载 Temurin 8 / 11 / 17 / 21 / 25、手动添加路径、设为默认，以及删除手动路径或托管运行时。某个实例也可以单独指定 Java。",
    to: "/settings?tab=java",
    action: "打开 Java 设置",
  },
  {
    id: "account",
    icon: "person",
    title: "账户",
    body: "支持微软正版设备代码登录、LittleSkin 外置登录和离线账户。可在设置里填写自己的微软 Client ID。可保存多个账户，并在启动页选择本次使用的身份。",
    to: "/accounts",
    action: "打开账户",
  },
  {
    id: "logs",
    icon: "terminal",
    title: "日志、崩溃和截图",
    body: "实例详情可以查看实时日志、读取 latest.log、打开崩溃报告，也可以把 latest.log 上传到 mclo.gs 生成分享链接。截图页支持查看、重命名和删除。",
    to: "/instances",
    action: "选择实例",
  },
  {
    id: "mirror",
    icon: "download",
    title: "镜像与下载",
    body: "设置里的下载页可以改并发、限速，并自定义 Mojang、库文件、资源和模组上游地址。下载任务集中显示在「下载任务」页。",
    to: "/settings?tab=downloads",
    action: "打开下载设置",
  },
  {
    id: "ready",
    icon: "check_circle",
    title: "启动就绪检查",
    body: "主页启动按钮的下拉菜单会显示当前实例还缺账户、Java 或安装文件。缺 Java 时可以一键下载托管运行时；文件损坏时可以进入实例修复。启动就绪检查仍会在启动前执行。",
    to: "/",
    action: "回到主页",
  },
  {
    id: "args",
    icon: "memory",
    title: "启动参数和内存",
    body: "全局 JVM 参数在设置的高级页。设置里能看到本机总内存和可用内存，可手动分配到 10 GB 以上，也可打开自动分配：启动时按可用内存、版本、加载器和模组数量计算。每个实例还可以单独改内存、分辨率、Java 路径和额外参数。",
    to: "/settings?tab=advanced",
    action: "打开高级设置",
  },
  {
    id: "tools",
    icon: "tune",
    title: "功能分布",
    body: "额外工具收在各页面默认折叠的「工具」入口里，例如主页的启动工具、实例页的实例工具。默认页面保持简洁：主导航在左侧栏，启动相关在主页的启动按钮及其下拉菜单，游戏管理在「实例」，游戏版本、下载任务、联机、工作室和工具箱在侧栏的方块菜单里。需要时再展开对应页面的工具。需要实例的操作会使用主页右上角当前选中的实例。",
    to: "/",
    action: "回到主页",
  },
];

export function HelpPage() {
  const navigate = useNavigate();
  const [query, setQuery] = createSignal("");
  const shown = createMemo(() => {
    const terms = query().trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return TOPICS;
    return TOPICS.filter((topic) => {
      const text = `${topic.title} ${topic.body}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  });

  return (
    <div class="fabric-page page page--help">
      <PageHeader
        title={NAV_NAMES.help}
        description="按任务查找启动、导入、内容和排查入口。内容写在启动器里，离线也能看。"
      />
      <div class="help-bar">
        <SearchInput
          class="help-bar__search"
          value={query()}
          onInput={setQuery}
          placeholder="搜索帮助，例如 光影、整合包、Java"
          label="搜索帮助"
        />
        <Show when={query().trim()}>
          <span class="help-bar__count" role="status">{shown().length} 条结果</span>
        </Show>
      </div>
      <div class="help-grid">
        <For
          each={shown()}
          fallback={
            <div class="help-empty">
              <EmptyState
                icon={<AppIcon name="search_off" size={20} />}
                title="没有匹配的帮助条目"
                description="换个关键词试试，例如 Java、镜像或日志。"
                action={<Button size="sm" variant="soft" onClick={() => setQuery("")}>清除搜索</Button>}
              />
            </div>
          }
        >
          {(topic) => (
            <article class="fk-card help-card">
              <header class="help-card__head">
                <span class="help-card__icon" aria-hidden="true"><AppIcon name={topic.icon} size={15} /></span>
                <h2>{topic.title}</h2>
              </header>
              <p>{topic.body}</p>
              {topic.to && topic.action ? (
                <Button size="sm" variant="soft" trailing={<AppIcon name="arrow_forward" size={14} />} onClick={() => navigate(topic.to!)}>{topic.action}</Button>
              ) : null}
            </article>
          )}
        </For>
      </div>
    </div>
  );
}
