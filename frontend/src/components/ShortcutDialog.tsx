import { For } from "solid-js";
import { AppIcon } from "../design-system/AppIcon";
import { Button, Dialog, Kbd } from "../fabrickit";

const SHORTCUTS: Array<{ keys: string[]; label: string; hint: string }> = [
  { keys: ["Ctrl", "K"], label: "打开命令面板", hint: "搜索页面、实例并执行操作" },
  { keys: ["Ctrl", "Enter"], label: "启动最近的实例", hint: "在启动页快速开始游戏" },
  { keys: ["Ctrl", "Shift", "D"], label: "打开下载页", hint: "查看实时任务" },
  { keys: ["Ctrl", "Shift", "S"], label: "打开工作室", hint: "集合、统计与工具" },
  { keys: ["?"], label: "快捷键帮助", hint: "显示这张速查表" },
  { keys: ["Esc"], label: "关闭浮层", hint: "对话框、菜单与命令面板" },
];

export function ShortcutDialog(props: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title="键盘快捷键"
      description="所有快捷键在输入框聚焦时不会触发。"
      icon={<AppIcon name="fact_check" size={20} />}
      size="md"
      actions={<Button variant="primary" onClick={props.onClose}>知道了</Button>}
    >
      <ul class="shortcut-list">
        <For each={SHORTCUTS}>
          {(item) => (
            <li>
              <span class="shortcut-list__keys">
                <For each={item.keys}>{(key) => <Kbd>{key}</Kbd>}</For>
              </span>
              <div>
                <strong>{item.label}</strong>
                <small>{item.hint}</small>
              </div>
            </li>
          )}
        </For>
      </ul>
    </Dialog>
  );
}
