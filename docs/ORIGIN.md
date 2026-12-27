# 来源和许可范围

比较基线为 [DeepSeek chat-demo v0.1.4](https://github.com/deepseek-ai/chat-demo/tree/cdf9617c5f265d58e0e1805635b2c10a3d41284d)，以本地保留的上游跟踪提交及其 package.json 为准。版本号代表当时的合并基线。项目独立维护，未获官方背书。

| 范围 | 来源与变化 |
|---|---|
| Web 基础 | 上游 React 界面、分支消息、SSE 解析、文件、Markdown 和历史归档等。部分文件有后续修改 |
| 本地分支 | 新增 memory、personas、usage、background、appData、secureStore、compress、carry、contextUsage 等模块。扩展 API 地址、设置、移动视口、导入导出、会话渲染与主题 |
| Android | Capacitor 脚手架、原生返回键与键盘集成、下载插件、启动主题、系统栏适配。模板与本地集成混合，不能按新增文件推定原创 |
| 候选版 | 分离存储和应用身份、地址切换需确认，会话、记忆和密钥等按服务分区，手动记忆保护，错误信息密钥遮盖，通用占位文字，密钥按地址加密、内存回退、凭据清除、拒绝重定向、替换图标、移除未核明素材、补齐构建和测试 |
| 第三方 | React、Zustand、idb、fflate、KaTeX、Prism、micromark、Capacitor 等各自保留许可 |

本版沿用 rc.3 的程序，在客户端和测试中新增跨标签页密钥失效、模型列表响应检查、语音异常处理、外部图片限制及归档预检。依赖清单、锁文件与 rc.2 一致。Android 依赖清单沿用 rc.2 已解析的版本，本轮未完成原生构建。

## 分发边界

- 根 LICENSE 保留 DeepSeek 的 MIT 版权与条款。本地修改使用通用贡献者署名，发布者须确认对修改有权采用 MIT。该条款不重新许可独立第三方组件、服务、商标或用户数据。
- [npm 清单](npm-licenses.tsv) 记录本次 Windows 缓存中实际核对的包版本和自报许可，包括本地插件。构建工具和类型单列，运行时清单为保守范围。未安装平台的可选二进制须按目标平台复核。请勿分发 node_modules 或开发工具缓存。
- [Android 清单](android-licenses.tsv) 来自 releaseRuntimeClasspath，包含 BOM 和版本约束。Google Guava ListenableFuture 的许可来自 guava-parent 26.0-android。APK 内的 AndroidX、Cordova、Kotlin 等保留 Apache-2.0。Capacitor 本体和插件分别按 MIT。
- [键盘插件](../vendor/keyboard/LICENSE) 源自 [Ionic Capacitor Plugins](https://github.com/ionic-team/capacitor-plugins/tree/main/keyboard) 7.0.6 的本地安装副本。仅保留 Web 和 Android 所需文件，精简包元数据和 source map 引用。未核验 npm 远端 tarball 逐字节一致性。
- 部分 micromark 子包未附独立文本，按包元数据指向的同一 monorepo 归集 [MIT 声明](https://github.com/micromark/micromark)。KaTeX 字体随包分发，参阅 [KaTeX](https://github.com/KaTeX/KaTeX/blob/main/LICENSE) 和 [字体仓库](https://github.com/KaTeX/katex-fonts/blob/master/LICENSE)。
- Gradle wrapper 8.11.1 来自原工程，已按 [官方校验表](https://gradle.org/release-checksums/) 核对 JAR 并固定发行包 SHA-256。脚本、原生库和工具沿用各自条款。许可证与归属文本见 [第三方声明](../THIRD-PARTY-NOTICES.txt)。
- 旧插画、启动图、旧图标、示例截图和用户资料未确认再分发授权，故未随附。新的矢量图标由本项目绘制。Mermaid 11.10.1 已从渲染路径和锁文件移除，风险记录见 [HTML 注入](https://github.com/advisories/GHSA-ghcm-xqfw-q4vr)、[CSS 注入](https://github.com/advisories/GHSA-87f9-hvmw-gh4p) 和 [甘特图卡死](https://github.com/advisories/GHSA-6m6c-36f7-fhxh)。
