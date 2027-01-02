import { For, type JSX } from "solid-js";
import { A, useLocation } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";

const NAV = [
  { to: "/", label: "启动", icon: "home", match: (path: string) => path === "/" },
  { to: "/instances", label: "游戏", icon: "widgets", match: (path: string) => path.startsWith("/instances") },
  { to: "/marketplace", label: "下载", icon: "download", match: (path: string) => path.startsWith("/marketplace") || path.startsWith("/downloads") },
  { to: "/multiplayer", label: "联机", icon: "public", match: (path: string) => path.startsWith("/multiplayer") },
  { to: "/studio", label: "工作室", icon: "space_dashboard", match: (path: string) => path.startsWith("/studio") },
  { to: "/settings", label: "设置", icon: "settings", match: (path: string) => path.startsWith("/settings") },
] as const;

export function TopNav(): JSX.Element {
  const location = useLocation();
  return (
    <nav class="fk-topnav" aria-label="主导航" tabIndex={-1}>
      <For each={NAV}>
        {(item) => {
          const active = () => item.match(location.pathname);
          return (
            <A
              href={item.to}
              class="fk-topnav__item"
              data-active={active() ? "" : undefined}
              aria-current={active() ? "page" : undefined}
              aria-label={item.label}
              title={item.label}
            >
              <AppIcon name={item.icon} size={16} />
              <span>{item.label}</span>
            </A>
          );
        }}
      </For>
    </nav>
  );
}
