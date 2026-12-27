# 知屿 · Zhiyu Open

[English](README.md) · [安全说明](SECURITY.md) · [代码来源](docs/ORIGIN.md) · [第三方声明](THIRD-PARTY-NOTICES.txt)

一个用自己的 API Key 聊天的 Web 和 Android 客户端。由 DeepSeek [chat-demo](https://github.com/deepseek-ai/chat-demo) 衍生，独立维护。v0.9.16 开源初版提供源码和 Web 包。Android 工程随源码提供，本版不提供 APK。

在侧栏的「记忆」里，可以查看、编辑或删除记忆和长期画像。在「设置 → 人格与风格」里选择内置预设，或自己写提示词。长对话可以用 `/compact` 压缩较早的轮次，也可以用 `/carry` 总结后开新对话。用量页按日期和模型统计，请以服务商账单为准。

## 直接使用 Web 包

解压 Web ZIP，在含有 index.html 的 zhiyu-web 目录打开终端。安装 Python 3 后运行以下命令，访问 [本机页面](http://127.0.0.1:8177/)。首次试用建议使用全新的浏览器配置文件，避免与同一地址下的其他应用共享数据。用完按 Ctrl+C 停止服务。

```sh
python -m http.server 8177 --bind 127.0.0.1
```

## 从源码运行 Web

准备 Node.js 24、pnpm 10.34.9（原项目版本）。使用独立目录，避免与其他站点共用同一个浏览器来源。首次安装需要访问 npm 注册表。项目使用 pnpm 锁文件与本地插件链接，请保留 vendor 目录。

```sh
pnpm install --frozen-lockfile --ignore-scripts
npm run check
npm run dev
```

用 pnpm 安装依赖，npm 只用于调用本地脚本。`npm run check` 包括类型检查、静态检查和生产构建。只构建 Android 时可以跳过 `npm run dev`。

开发服务在 [127.0.0.1:8176](http://127.0.0.1:8176) 监听。启动前可设置进程环境变量 `ZHIYU_DEV_PORT`，例如 PowerShell 中运行 `$env:ZHIYU_DEV_PORT = '8177'`。示例见 [.env.example](.env.example)，不会自动读取 .env。没有任何必填环境变量，切勿把密钥写入构建配置。

生产构建会重新生成 `dist/`。可以用 `python -m http.server 8177 --bind 127.0.0.1 --directory dist` 预览，或将整个 dist 部署在自己控制的独立 HTTPS 来源。保留两份许可文件。请勿公开源码目录、Android 构建目录或任何备份。

## 第一次连接

1. 首次打开会提示设置 API Key，可以先关闭浏览。空白安装没有密钥、私人账号、聊天记录、记忆和画像。预置三套通用人设。
2. 使用自选服务时先到「设置 → 模型与接口」填写可信的 HTTPS 基础地址，点「切换服务」并核对地址，确认后页面重新加载。留空使用 `https://api.deepseek.com`。Web 仅允许本机回环地址使用 HTTP，Android 发布配置要求 HTTPS。请勿在地址中加入用户名、口令、查询或片段。
3. 在「数据管理」核对显示的目标地址，再输入自己的 Key。确认时请求 `GET /models`，需返回含 data 数组的 JSON 对象。校验成功不代表该服务可信或模型可用。需要支持跨域访问及 `POST /anthropic/v1/messages` 流式接口，只有 OpenAI Chat Completions 接口的服务无法直接使用。请确认模型名可用。附件需要 Files API，语音需要 `/v1/tools/asr` 和 `/v1/tools/tts`。
4. 首次使用新地址需输入自己的 Key。对话、记忆、画像、人设、用量和密钥按规范化后的基础地址分开保存。切回旧服务会恢复该服务的数据和已保存的密钥。移除时在原地址下点垃圾桶并确认。**同一地址下更换账号仍共用记录。** 详见[安全说明](SECURITY.md)。

客户端没有自建代理。发消息、上传文件、语音、搜索、自动整理记忆或压缩可能发送数据并产生费用。自动整理记忆初始关闭，自动压缩默认在 75% 阈值启用并保留最近 6 轮。需要时可在模型设置中关闭。导出的备份未加密。

## 构建 Android

在项目根目录先完成 Web 构建。需要 JDK 21、Android SDK Platform 35 和 Build Tools 35.0.0，设置 JAVA_HOME 和 ANDROID_HOME，按 Android 工具提示接受所需 SDK 条款。首次构建需访问 Gradle、Google Maven 和 Maven Central。

```powershell
npm run android:sync
cd android
.\gradlew.bat :app:assembleRelease
```

macOS 或 Linux 在 android 目录使用 `sh gradlew :app:assembleRelease`。每次更新 Web 后重新 build 和 sync。Gradle 8.11.1，AGP 8.7.2，最低 Android API 24，目标 35。产物为 `android/app/build/outputs/apk/release/app-release-unsigned.apk`。未签名包不能直接安装。开发自测可用 `:app:assembleDebug`，使用本机调试签名，禁止把调试包当正式包。暂定包名为 `org.zhiyuchat.client`，发布前请确认命名权。正式签名用独立的离线发布密钥，密钥、密码和配置均保留在仓库外。

## 离线模拟测试

另备 Python 3.10 以上和 Playwright。在虚拟环境安装 `python -m pip install playwright` 与 `python -m playwright install chromium` 后，完成 Web 构建，再运行 `python tests/smoke.py`。也可用 CHROMIUM_BIN 指向已有的 Chromium 可执行文件。测试在临时浏览器上下文拦截请求、加载 dist 和模拟 API，使用随机测试值，无需真实 Key。覆盖记忆、人设、回复、压缩、用量、备份、密钥隔离及窄屏基本布局。

## 检查交付文件

构建后运行 `python tests/check_dist.py`。Android 同步后可追加 `--android`，本地完成打包后还可追加 `--apk android/app/build/outputs/apk/release/app-release-unsigned.apk`。脚本用标准库检查许可、常见凭据与路径标记，以及 Android 内嵌资源是否和 dist 一致。只用于自己构建的文件。签名、权限和实际安装另行核查。

备份导入和导出均按解压后大小限制，单个 JSON 最大 32 MiB，其他单个条目最大 256 MiB，全部条目合计最大 1 GiB。较大的旧备份可能无法恢复，请保留原件。恢复前核对目标服务和备份来源。导入会替换记录，无法通过多次导入合并多个文件。

## 版本范围与许可

v0.9.16 与同来源的 rc.2 和 rc.3 共用服务分区。测试请用独立来源或全新浏览器配置文件。本版保留主题和自定义背景。旧版插画、图标、启动图及私人资料未随附。Mermaid 暂显示可复制源码。不会自动读取早期版本或 rc.1 的对话、记忆和密钥，主动导入备份可能覆盖本地记录。安装及构建核验范围见 [验证记录](docs/VERIFICATION.md)。

应用代码沿用 [MIT](LICENSE)。请一并分发上游版权和第三方声明。第三方组件的许可分别适用。
