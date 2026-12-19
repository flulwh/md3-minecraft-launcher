# Aether 组件规范（增量实施中）

## Button

`design-system/components/AetherButton` 是原生 `button`，默认 `type=button`。提供 `neutral`、`primary`、`danger`，以及 `loading`（禁用重复提交并设置 `aria-busy`）。必须保留可见的键盘焦点，不能只用颜色表示业务状态。当前语义颜色桥接现有 MUI CSS 变量；尚不是完全独立的主题实现。

## ConfirmDialog

`design-system/ConfirmDialog` 使用 Radix Dialog。由调用方控制 open 和异步操作；确认不会隐式关闭，失败后仍可留在对话框内。危险操作先聚焦取消；执行中禁用操作并阻止 Escape 和外部点击。标题和描述通过 Radix 关联。关闭时尝试恢复之前焦点。避免将不可信 HTML 传入描述。

## 动效

对话框进入只改变 opacity / transform；系统减少动态效果时取消。加载指示器只在操作进行时转动，减少动态效果时静止。已有页面/列表动画共享 `motion/config.ts` 参数；尚未统一所有组件，切勿把当前实现描述成完整动效引擎。
