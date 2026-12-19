# Design System 审查基线

- MUI 9、Emotion、Material Symbols 深度嵌入页面和组件；MUI theme 有浅/深色和按钮等覆盖，但仍有混用的绿、蓝颜色及组件内硬编码。
- `design-system` 包含 PageHeader、StateView、FormRow 等 MUI 包装，以及使用 Radix Dialog 的 ConfirmDialog 和原生 AetherButton。后两者桥接 MUI CSS 变量，并非完整独立系统。
- `theme/tokens.ts`、`design-system/tokens/colors.ts`、`motion/config.ts` 存在多套 token；缺少统一的材质、阴影、z-index、降级玻璃规范。当前仍未形成全站主题迁移。
- 复用：表单校验、状态组件、焦点处理、Radix Dialog、既有 API 和状态 store。逐步重写视觉外壳和重复页面布局，不可一次删除 MUI。
