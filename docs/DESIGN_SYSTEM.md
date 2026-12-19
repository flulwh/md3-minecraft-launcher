# flu / Nexus Flow 设计系统（进行中）

品牌仍叫 flu；Nexus Flow 是交互方向，不替换用户已选名称。

`design-system/tokens/surfaces.css` 引入 solid、elevated、floating、ambient、glass 的语义桥接以及边框、阴影、圆角和层级变量，使用现有 MUI 浅/深色变量。确认对话框现使用 floating token。`.flu-glass` 是可选小型浮层样式，不作为默认页面表面；无 backdrop-filter 支持时为实色，并为减少透明度提供降级。当前未在生产页面强制启用玻璃。

现有 `AetherButton` 和 Radix `ConfirmDialog` 仍保留名称以兼容调用；字体、颜色、空间、焦点、表单等绝大部分仍由 MUI 和既有 token 提供，不能称为全站统一独立系统。后续逐个替换、覆盖浅深色和键盘测试。

## 浅色与插画

- 新用户默认浅色；仍保留现有本地主题偏好与手动切换，不强制覆盖已保存选择。侧栏根据主题切换表面和文字。
- 启动页背景 `frontend/public/images/flu-world.jpg` 为 AI 生成的氛围插画，不是游戏截图或实例封面；未使用真实用户数据。
- 图标逐步接入开源 Lucide React（ISC），导航和常用操作已替换；未迁移的名称仍使用原 Material Symbols，图标系统尚未完全统一。保留原字体用于兼容。
