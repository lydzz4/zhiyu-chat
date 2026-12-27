# 安全与数据流 · Security

## 先了解会发出什么

首次启动不连接账号，打开密钥设置不等于提交密钥。点击确认会把 Key 发送到界面所示服务的 `/models`。聊天、附件上传与删除、语音识别与朗读也使用该服务。API 请求不携带浏览器 Cookie，拒绝 HTTP 重定向。搜索结果使用本地图标。页面通过内容安全策略限制外部图片和嵌入页面。主动打开外链仍会访问第三方。

**服务按完整基础地址分区，切换时保留原分区。** 地址以明文保存在本机，路径中也不要放凭据。一个页面在重新加载前始终使用打开时的服务。切换时请关闭其他标签页。同一地址下换 Key、多个账号或主动跨服务导入备份仍可能混用数据。同源脚本可以读取各分区。 对话片段、当前人设、长期画像、相关记忆和上下文摘要会随请求发给当前服务。少量记忆默认会全部加入。超过预算时按相关性截取。关闭自动整理只会停止后续提取。若要与另一个服务完全隔离，请使用新的浏览器配置文件或单独部署来源。附件可能在选取后上传，搜索可携带设置中选择的地区。录音需要麦克风权限。

手动添加或编辑过的记忆条目受保护，自动整理不会按模型指令改写或删除它们。长期画像独立管理，开启自动整理仍可更新画像。需要固定画像时保持自动整理关闭。

## 本地存储

- 设置保存在 localStorage，服务数据使用 `zhiyu-open-v2:` 前缀。语言、主题和侧栏状态仍沿用共享的 `zhiyu-open:` 设置。会话、附件与草稿使用 IndexedDB。人设、记忆、画像、用量和自定义背景使用独立扩展库。
- Web Crypto 可用时，每个地址的 Key 以 AES-GCM 加密保存，同一来源的 IndexedDB 也保存不可导出的 CryptoKey。该设计不能防范同源恶意脚本、恶意浏览器扩展或设备被接管。加密不可用时新输入的 Key 仅留在页面内存中，清除失败时请检查站点数据。
- 在支持 localStorage 的同源 v0.9.16 页面间，改存或移除 Key 会更新一个随机标记，其他页面清空内存中的旧密钥。已发出的请求无法撤回，旧版本标签页、存储受限或并发写入时请关闭其他页面并复查。
- 移除当前 Key 不会撤销服务商处的凭据。怀疑泄露时应立即在服务商端轮换，并检查用量与费用。
- 删除会话后记忆、人设、画像、用量和服务密钥可能仍存在。清除站点数据或应用数据会移除本机内容。请先备份需要保留的部分。
- ZIP 没有加密，阅读链接的签名和网址也可能保留。备份可能含对话原文、原图、证据摘录、画像与人设。设置里的 Key 不参与导出，消息中手动粘贴的凭据仍可进入备份。请只导入可信文件。备份可以修改人设提示词、当前人设、画像及记忆。预检通过不能证明内容可信。会话和扩展数据分库写入，若后者出错会部分恢复，导入前请另存一份可恢复的备份。Android 的公共下载副本需另外管理。
- Android 使用独立应用 ID，禁用明文流量和系统自动备份，声明排除云备份和设备转移。厂商行为需在设备上验证。正式签名与调试签名分离，仓库中不得存放密钥库或密码。

## 报告问题

如果维护者已启用 GitHub 私密漏洞报告，请通过该入口联系。否则先请求私下联系方式。公开 Issue 请只提供最小复现步骤、版本和虚构数据。不要附带完整日志、备份、密钥、网络记录或个人截图。

## English

There is no bundled account. Key confirmation sends the key to the displayed service. Chat context can include the active persona, profile, memories and summaries. Uploading attachments, voice, location-aware search and background summarization can transmit data. Disabling memory extraction does not prevent existing memories from being included. Search uses local icons. A content security policy restricts remote images and embedded frames. Opening external links can still contact other hosts.

Each tab keeps its initial service until reload. Close other tabs before switching. The normalized base URL, including any path, is stored in plaintext. Never put secrets in it. Switching back restores that service’s data. Accounts on the same URL share local data. Imports can transfer data across services. The app protects manually added or edited memory entries from model edits and deletions, while automatic extraction can still update the profile. Use separate browser profiles or origins for separate trust domains. API requests omit cookies and reject redirects. Keys are stored per URL with Web Crypto and IndexedDB when available, with a memory-only fallback. Same-origin code can use the stored key. Never enter credentials into an untrusted deployment.

On same-origin v0.9.16 tabs with localStorage, changing or deleting a key invalidates the old in-memory copy using a random revision. Requests already sent cannot be recalled. Close other tabs, especially older builds or when storage is restricted. Deleting chats leaves other records. Backups may include link signatures and URLs. They contain sensitive user content in plaintext even though the configured key is omitted. An import can replace prompts, the active persona and memories. Separate database writes may leave a partial restore. Keep a verified backup and check the service before importing. Remove exported copies separately. Revoke exposed keys at the provider. Keep signing keys and passwords outside the project. Report security issues privately where available and use synthetic data in public reports.
