import { Box, Dialog, DialogContent, DialogTitle, InputBase, List, ListItemButton, ListItemIcon, Typography } from "../ui";
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { AppIcon } from "../design-system/AppIcon";
import { useInstances } from "../hooks/queries";
import { loaderLabel } from "../lib/format";
import { startLaunch } from "../lib/actions";
import { uiStore } from "../stores/uiStore";

interface Command {
  id: string;
  icon: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette(): JSX.Element {
  const open = uiStore((s) => s.paletteOpen);
  const setOpen = uiStore((s) => s.setPaletteOpen);
  const [query, setQuery] = createSignal("");
  const [activeIndex, setActiveIndex] = createSignal(0);
  let inputRef: HTMLInputElement | undefined;
  const navigate = useNavigate();
  const instances = useInstances();

  const commands = createMemo<Command[]>(() => {
    const navCommands: Command[] = [
      { id: "nav-home", icon: "home", label: "前往首页", run: () => navigate("/") },
      { id: "nav-instances", icon: "widgets", label: "前往实例", run: () => navigate("/instances") },
      { id: "nav-marketplace", icon: "storefront", label: "前往市场", run: () => navigate("/marketplace") },
      { id: "nav-downloads", icon: "download", label: "前往下载", run: () => navigate("/downloads") },
      { id: "nav-accounts", icon: "person", label: "前往账户", run: () => navigate("/accounts") },
      { id: "nav-settings", icon: "settings", label: "前往设置", run: () => navigate("/settings") },
    ];
    const instanceCommands: Command[] = (instances.data ?? []).map((i) => ({
      id: `inst-${i.id}`,
      icon: "play_arrow",
      label: `启动「${i.name}」`,
      hint: `Minecraft ${i.minecraftVersion} · ${loaderLabel(i.loader)}`,
      run: () => {
        void startLaunch(i.id);
        navigate(`/instances/${i.id}`);
      },
    }));
    return [...instanceCommands, ...navCommands];
  });

  const filtered = createMemo<Command[]>(() => {
    const q = query().trim().toLowerCase();
    const list = commands();
    if (!q) return list;
    return list.filter(
      (c) => c.label.toLowerCase().includes(q) || (c.hint?.toLowerCase().includes(q) ?? false),
    );
  });

  createEffect(
    on(open, (isOpen) => {
      if (isOpen) {
        setQuery("");
        setActiveIndex(0);
        const timer = window.setTimeout(() => inputRef?.focus(), 50);
        onCleanup(() => window.clearTimeout(timer));
      }
    }),
  );

  createEffect(
    on(
      query,
      () => {
        setActiveIndex(0);
      },
      { defer: true },
    ),
  );

  const runCommand = (command: Command | undefined): void => {
    if (!command) return;
    setOpen(false);
    command.run();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, Math.min(i + 1, filtered().length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runCommand(filtered()[activeIndex()]);
    }
  };

  return (
    <Dialog
      open={open()}
      aria-labelledby="command-palette-title"
      onClose={() => setOpen(false)}
      maxWidth="sm"
      fullWidth
      PaperProps={{ sx: { alignSelf: "flex-start", mt: "12vh" } }}
      onKeyDown={onKeyDown}
    >
      <DialogTitle id="command-palette-title" sx={{ position: "absolute", width: 1, height: 1, p: 0, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>命令面板</DialogTitle>
      <DialogContent sx={{ p: 0 }}>
        <InputBase
          inputRef={(el: HTMLInputElement | HTMLTextAreaElement) => {
            inputRef = el as HTMLInputElement;
          }}
          fullWidth
          placeholder="搜索实例或页面…"
          value={query()}
          onChange={(_e, value) => setQuery(value)}
          sx={{ px: 2.5, py: 1.75, borderBottom: 1, borderColor: "divider" }}
          inputProps={{
            "aria-label": "命令搜索",
            role: "combobox",
            "aria-autocomplete": "list",
            "aria-expanded": open(),
            "aria-controls": "command-list",
            "aria-activedescendant": filtered()[activeIndex()] ? `command-option-${activeIndex()}` : undefined,
          }}
        />
        <Box role="status" aria-live="polite" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>{filtered().length} 个结果</Box>
        <Show when={filtered().length === 0}>
          <Typography variant="body2" sx={{ color: "text.secondary", textAlign: "center", py: 3 }}>
            没有匹配的结果
          </Typography>
        </Show>
        <List id="command-list" aria-label="搜索结果" dense sx={{ maxHeight: 320, overflowY: "auto", py: 1 }} role="listbox">
          <For each={filtered()}>
            {(c, idx) => (
              <ListItemButton
                id={`command-option-${idx()}`}
                tabIndex={-1}
                role="option"
                aria-selected={idx() === activeIndex()}
                selected={idx() === activeIndex()}
                onClick={() => runCommand(c)}
                onMouseEnter={() => setActiveIndex(idx())}
                sx={{ borderRadius: 2, mx: 1, mb: 0.25 }}
              >
                <ListItemIcon sx={{ minWidth: 36 }}>
                  <AppIcon name={c.icon} size={20} />
                </ListItemIcon>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  {c.label}
                </Typography>
                <Show when={c.hint}>
                  <Typography variant="caption" sx={{ ml: "auto", color: "text.secondary" }}>
                    {c.hint}
                  </Typography>
                </Show>
              </ListItemButton>
            )}
          </For>
        </List>
      </DialogContent>
    </Dialog>
  );
}
