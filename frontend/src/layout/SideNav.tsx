import { NAV_NAMES } from "../lib/navNames";
import { For, type JSX } from "solid-js";
import { A, useLocation } from "@solidjs/router";
import { FluMark } from "../design-system/brand/FluMark";
import { SideTools } from "./SideTools";
import { duskImage, Glyph, useCurrentInstance } from "./duskUi";

export type NavKey = "home" | "packs" | "mods" | "market" | "settings" | "about";

export function activeNav(path: string, search: string): NavKey | null {
  const tab = new URLSearchParams(search).get("tab");
  if (path === "/") return "home";
  if (path.startsWith("/instances")) return path.startsWith("/instances/") && tab === "mods" ? "mods" : "packs";
  if (path.startsWith("/marketplace")) return "market";
  if (path.startsWith("/settings")) return tab === "about" ? "about" : "settings";
  return null;
}

export function SideNav(props: { onShortcuts?: () => void }): JSX.Element {
  const location = useLocation();
  const { current } = useCurrentInstance();
  const active = () => activeNav(location.pathname, location.search);
  const items: Array<{ key: NavKey; label: string; icon: "home" | "cube" | "mods" | "bag" | "gear" | "info"; to: () => string }> = [
    { key: "home", label: NAV_NAMES.home, icon: "home", to: () => "/" },
    { key: "packs", label: NAV_NAMES.instances, icon: "cube", to: () => "/instances" },
    { key: "mods", label: NAV_NAMES.mods, icon: "mods", to: () => (current() ? `/instances/${current()!.id}?tab=mods` : "/instances") },
    { key: "market", label: NAV_NAMES.market, icon: "bag", to: () => "/marketplace" },
    { key: "settings", label: NAV_NAMES.settings, icon: "gear", to: () => "/settings" },
    { key: "about", label: NAV_NAMES.about, icon: "info", to: () => "/settings?tab=about" },
  ];

  return (
    <aside class="dusk-side">
      {/* Separate layer so popovers can blur the page behind them. */}
      <div class="lq lq-sidebar dusk-side__glass" aria-hidden="true" />
      <div class="dusk-side__scene" aria-hidden="true">
        <img src={duskImage("sidebar")} alt="" decoding="async" draggable={false} />
      </div>
      <A href="/" class="dusk-side__brand" aria-label="flu Minecraft Launcher">
        <span class="dusk-side__logo"><FluMark size={28} /><strong>flu<span>.</span></strong></span>
        <small>Minecraft Launcher</small>
      </A>

      <nav class="dusk-nav" aria-label="主导航" tabIndex={-1}>
        <For each={items}>
          {(item) => (
            <A
              href={item.to()}
              class="dusk-nav__item"
              data-active={active() === item.key ? "" : undefined}
              aria-current={active() === item.key ? "page" : undefined}
              title={item.key === "mods" && !current() ? "先创建一个实例再管理模组" : undefined}
            >
              <Glyph name={item.icon} />
              <span>{item.label}</span>
            </A>
          )}
        </For>
      </nav>

      <svg class="dusk-side__arc" viewBox="0 0 140 32" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="dusk-arc" x1="0" x2="1">
            <stop offset="0" stop-color="var(--dusk-accent)" stop-opacity="0" />
            <stop offset="0.5" stop-color="var(--dusk-accent)" />
            <stop offset="1" stop-color="var(--dusk-accent-2)" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path class="dusk-side__arc-glow" d="M0 24C36 6 92 6 140 20" />
        <path d="M0 24C36 6 92 6 140 20" stroke="url(#dusk-arc)" vector-effect="non-scaling-stroke" />
      </svg>

      <SideTools onShortcuts={props.onShortcuts} />

      <footer class="dusk-side__foot">
        <strong>探索 · 无限可能</strong>
        <small><span>Minecraft</span><span>More Than a Game</span></small>
      </footer>
    </aside>
  );
}
