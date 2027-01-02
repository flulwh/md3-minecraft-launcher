import { NAV_NAMES } from "../lib/navNames";
import type { JSX } from "solid-js";
import { usePageSearchParams } from "../layout/KeepAlivePages";
import { PageHeader } from "../fabrickit";
import { LanRoomPanel } from "../components/LanRoomPanel";
import { ServerStatusCard } from "../components/ServerStatusCard";
import { uiStore } from "../stores/uiStore";
import { OfficialMore } from "../features/OfficialGroup";

export function MultiplayerPage(): JSX.Element {
  const instanceId = uiStore((state) => state.currentInstanceId);
  const [search] = usePageSearchParams<{ server?: string }>();
  return (
    <div class="fabric-page page page--multiplayer">
      <PageHeader
        title={NAV_NAMES.multiplayer}
        description="用房间码和朋友一起玩，或管理常用服务器。"
      />
      <LanRoomPanel instanceId={instanceId() ?? undefined} />
      <ServerStatusCard focus={typeof search.server === "string" ? search.server : undefined} instanceId={instanceId() ?? undefined} />
      <OfficialMore page="multiplayer" label="联机工具" />
    </div>
  );
}
