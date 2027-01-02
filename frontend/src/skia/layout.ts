export interface ShellLayoutInput {
  width: number;
  height: number;
  titleHeight: number;
  dockHeight: number;
}

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShellLayout {
  title: RectBox;
  workspace: RectBox;
  dock: RectBox;
  gutter: number;
}

const GRID = 8;

function snap(value: number): number {
  return Math.round(value / GRID) * GRID;
}

/** 8px grid layout used by both Skia chrome and CSS variables. */
export function computeShellLayout(input: ShellLayoutInput): ShellLayout {
  const width = Math.max(640, input.width);
  const height = Math.max(480, input.height);
  const gutter = 16;
  const titleHeight = snap(input.titleHeight || 56);
  const dockHeight = snap(Math.max(96, input.dockHeight || 104));
  const bodyTop = titleHeight;
  const bodyHeight = Math.max(240, height - titleHeight - dockHeight - gutter);
  return {
    gutter,
    title: { x: 0, y: 0, w: width, h: titleHeight },
    workspace: {
      x: gutter,
      y: bodyTop + 8,
      w: Math.max(320, width - gutter * 2),
      h: Math.max(200, bodyHeight - 8),
    },
    dock: {
      x: gutter,
      y: height - dockHeight - gutter,
      w: width - gutter * 2,
      h: dockHeight,
    },
  };
}

export function applyShellLayoutVars(root: HTMLElement, layout: ShellLayout): void {
  root.style.setProperty("--skia-dock-h", `${layout.dock.h}px`);
  root.style.setProperty("--skia-gutter", `${layout.gutter}px`);
  root.style.setProperty("--skia-workspace-x", `${layout.workspace.x}px`);
}
