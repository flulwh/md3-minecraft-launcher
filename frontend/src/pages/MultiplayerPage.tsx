import type { JSX } from "solid-js";
import { PageHeader } from "../fabrickit";
import { ServerStatusCard } from "../components/ServerStatusCard";
import { uiStore } from "../stores/uiStore";
import { OfficialMore } from "../features/OfficialGroup";

export function MultiplayerPage(): JSX.Element {
  const instanceId = uiStore((state) => state.currentInstanceId);
  return (
    <div class="fabric-page page page--multiplayer">
      <PageHeader
        eyebrow="联机"
        title="服务器"
        description="保存常用服务器，查看在线人数和延迟。选好底部实例后，可以直接带着这个实例进入。"
      />
      <ServerStatusCard instanceId={instanceId() ?? undefined} />
      <OfficialMore page="multiplayer" label="联机工具" />
    </div>
  );
}
