# 测试报告（2026-12-19）

- 前端 `npm run typecheck`：通过。
- 前端 `npm run build`：通过，有 Vite 配置、无效动态导入和大 chunk 警告。
- 前端 `npm test`：7 文件、18 项通过；包括动效模式与系统设置运行时变化及监听清理，使用 jsdom 而非真实浏览器。
- ESLint：前端 package.json 无 lint 脚本和依赖配置，未运行，不可宣称通过。
- 后端此前原有测试 95 项通过；未完成的未跟踪 `backend/tests/download-integration.test.ts` 此前失败，尚未修复，不可声称全部后端测试通过。
- 环境无可用 Electron 二进制、X11/Wayland 显示；Prisma 引擎下载被网络限制。真实 Electron、后端联调、下载/暂停/恢复、实际游戏启动、屏幕阅读器、性能与安装包均未验证。

启动页与导航增量：前端生产构建、18 项测试通过（含实例选择测试）；浏览器实际视觉、Electron、键盘实机与动效性能尚未验证。预览 5173 可访问，但后端未启动。
