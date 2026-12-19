# Motion 审查基线

- Motion 15 已安装，现有 `motion/config.ts` 和 Provider 被页面入场及 Magic UI 列表项使用；后者保留上游 MIT 授权。现有页面切换仅入场，路由卸载前没有退出或方向处理。
- Sidebar 以 CSS transition 动画 width，触发布局；多个 MUI 过渡与自定义 CSS 并存。无全局用户动效开关，Radix 对话框 CSS 只响应系统 reduced motion。
- MotionConfig 的系统降级不会自动覆盖所有 CSS 动画、MUI 过渡或 JS 平滑滚动。列表使用 layout，不能不加测量地扩大到大量下载行。
- 暂无 GSAP/AutoAnimate；目前没有证据需要增加重复引擎。缺少性能测量、不同刷新率和 Electron GPU 测试。
