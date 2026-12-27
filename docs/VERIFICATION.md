# 验证范围 · 0.9.16

2026-12-27 在本地验证。下表记录 rc.3 的构建与测试。v0.9.16 沿用该版本的程序和 Web 静态资源，Web 包内仅调整 index.html 版本标记与第三方声明的版本标题。未从最终源码压缩包重新完成构建。

The v0.9.16 Web bundle uses the tested rc.3 build with updated version metadata and notice heading. A fresh build from the final source ZIP has not been verified.

| 检查 | 实际结果 |
|---|---|
| 干净联网安装 | 未通过验收。此前安装探测无法解析 npm 注册表，离线也缺少 pnpm 12 供应链验证所需的元数据。不能据此确认首次下载成功 |
| 依赖一致性 | 已修复原键盘依赖缺失。锁文件中 23 个直接依赖和 9 个开发依赖的声明与清单一致。260 项注册表记录都有完整性字段，本地键盘插件单列 |
| 离线准备 | 在单独的空验证目录，按锁依赖图从 pnpm v10 缓存还原 196 个包版本，逐文件核对 5,788 个文件的缓存 SHA-512。使用复制展开的模块目录和本地命令入口。未复制原项目 node_modules。没有校验注册表原始压缩包 |
| TypeScript / Oxlint | 通过。142 个文件，0 错误、0 警告 |
| 生产 Web | 通过。Node.js 24.23.0，使用 npm run 调用项目 type、lint、build 脚本。Rspack 输出 111 个文件，含 LICENSE 和第三方声明，无 source map |
| 浏览器 | 通过。Python 3.13、Playwright、Chromium Headless Shell、临时上下文。见下表 |
| Android 同步 | Capacitor 7.6.10 识别 App 7.1.2、Keyboard 7.0.6，生成原生配置 |
| Android Release | 未完成。离线构建期间出现未授权的遥测访问，环境拦截后终止。未验证本版原生编译、lint、依赖解析、签名或安装 |
| APK | rc.3 没有 APK。项目配置的应用 ID 为 org.zhiyuchat.client，版本号 918。已核对同步后的 113 个 public 文件，含与 dist 逐字节一致的 111 个文件及两个 Cordova 文件 |

## 如何理解浏览器测试

22 组检查已通过。运行 [tests/smoke.py](../tests/smoke.py) 时，页面资源来自本地 dist，网络路由只返回模拟结果。测试需要 Python Playwright 和可运行的 Chromium。

- 关闭设置后未完成的校验不会写入密钥，拒绝以 HTTP 200 返回的 HTML 登录页面。双标签页测试验证移除密钥时另一个页面恢复为空白输入框。
- 验证页面策略在浏览器发出外部图片请求前阻止加载。损坏的备份、超限 JSON 和重复记忆 ID 无法进入确认导入步骤，已有记录保留。正常导入时显示目标服务。
- 初始无用户数据和主动 API 请求，存在三套通用人设。
- 拒绝不安全地址，验证取消切换、校验失败时隐藏服务端回显的密钥，拒绝非回环明文地址，验证密钥加密存储、地址切换后隔离、移除密钥、加密不可用时仅保存在内存、旧版存储项不被读取。
- 新建并选用人设，新增记忆，刷新后仍可读。通过模拟的 SSE 回复检查请求中的人设与记忆。
- 三轮对话后执行 /compact，再发一条消息。验证摘要复用与旧轮次裁剪，核对五次模拟调用及 35 个输出 token。
- 检查备份含人设与记忆，不含设置中的测试 Key 或地址。编辑并删除记忆，重新导入刚生成的合成备份，确认会话、人设和记忆恢复。
- 导入后重新进入会话，使用 /carry 生成摘要并在下一轮使用。模拟模型要求修改和删除手动记忆，同时新增记忆并更新画像，验证手动条目保持原样。
- 切至新地址后检查密钥、会话、用量、记忆和画像为空，只保留三套初始人设。切回恢复分区数据。此检查不覆盖同一地址的不同账号。
- 在 390 × 844 视口检查页面宽度，未发现页面级横向溢出。未据此认定手机所有界面均可用。

## 剩余核验

需要从干净副本联网执行 README 的冻结安装和构建，核对注册表来源、可选平台包以及升级后的漏洞公告。Android 要单独验证实际安装、系统备份策略、返回手势、软键盘、麦克风、公共下载目录和大文件恢复。没有调用真实 API，没有测试真实模型表现、计费、语音、联网检索、文件服务、自动提取质量或长时间稳定性。未做正式签名或应用商店验证。

The Web build, static checks, 22 intercepted browser checks and Android asset synchronization passed using locally restored dependencies. The Android build was interrupted by an environment restriction. No rc.3 APK was produced. Clean network installation, device behavior and real provider calls remain unverified.
