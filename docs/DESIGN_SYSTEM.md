# flu 设计系统

品牌名仍为 flu。当前视觉语言是 **Material Design 3 桌面启动器**：以启动操作为中心，使用分层表面、导航轨和主色容器，而不是杂志式大标题。

## 原则

- 8dp 间距节奏，控件 12dp 圆角，卡片 16dp，首页主表面 28dp。
- 颜色走 MD3 角色：`primary` / `primary-container` / `surface-container-*` / `outline-variant`。
- 浅色默认暖灰纸面，深色为低饱和炭绿；强调色可在设置中切换苔绿、群青、琥珀、玫瑰、紫藤。
- 系统指针保持可见；减少动态效果时关闭过渡。
- 功能入口、路由与数据流保持不变。

## 实现

- Token 与覆盖层：`frontend/src/fabric/md3.css`，最终抛光层为 `frontend/src/fabric/premium.css`。
- 交互层：`frontend/src/fabric/interaction.css` 与 `frontend/src/interaction/`，提供有界涟漪、悬停/按压状态层、导航与页面淡入。
- Scale 动效：`--flu-scale-*` 作为一等 token；指针悬停/按压使用 Motion 的 JavaScript `animate()` 弹簧，页面与列表入场使用非线性 cubic-bezier。禁止引入 React 版 Framer Motion。
- 市场：路由先切换并画出页面骨架，再于两帧之后请求 home / search / detail。空闲预取仍可进行，首屏不等待网络。
- 壳层：标题栏搜索、侧栏导航轨、状态栏。
- 首页：实例启动卡是主操作，最近使用、下载与快捷入口为辅助表面。启动就绪检查只列出缺账户、Java 或安装文件，并提供下载 Java 与修复入口。
- 动效偏好为 `reduced` / `off` 时关闭涟漪、页面过渡和按压缩放。
