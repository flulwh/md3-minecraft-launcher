# flu Motion Engine（阶段性实现）

`frontend/src/motion` 是已有 Motion 15 的适配层，不新增 GSAP 或其他引擎。

- `config.ts` 提供秒为单位的等级、缓动和四个 spring；`MotionPage` 承载现有页面入场，完整模式使用轻微位移，平衡模式仅淡入。
- 设置中的完整、平衡、减少、关闭偏好由 Zustand 持久化；系统 `prefers-reduced-motion` 优先，运行时变化通过 `matchMedia` 订阅并清理。
- Provider 向 MotionConfig 和 document 的 `data-motion` 提供有效偏好。页面、Magic UI 列表、侧栏宽度、确认框、Aether 按钮与设置平滑滚动已接入；减少/关闭时不做这些非必要位移/进入动画。
- 本轮没有修改 MUI 所有过渡、下载进度或所有 CSS；关闭选项目前不能视为全应用无动画的验收通过。等待和下载反馈不得因此隐藏。
- 未实现页面退出、导航方向、layoutId 指示器、共享元素或上述任务书列出的全部 Motion 组件；需按阶段验证，避免和 MUI/浏览器动画同时控制一个节点。
