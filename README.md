# Zhiyu Open · 知屿

[简体中文](README.zh-CN.md) · [Security](SECURITY.md) · [Provenance](docs/ORIGIN.md) · [Third-party notices](THIRD-PARTY-NOTICES.txt)

An independent Web and Android chat client derived from DeepSeek’s [chat-demo](https://github.com/deepseek-ai/chat-demo). The client connects directly to a service you choose. Version 0.9.16 includes the source and Web bundle. The Android project is included as source only.

Manage memories and a profile in the sidebar, select or edit a persona, review usage by day and model, and export or restore local chats. Use `/compact` to summarize earlier rounds or `/carry` to start a new chat with a summary. Usage estimates may differ from provider billing.

## Run the Web ZIP

Extract the archive and open a terminal in the zhiyu-web directory containing index.html. With Python 3 installed, run the command below and open [the local page](http://127.0.0.1:8177/). Use a fresh browser profile for testing to avoid sharing site data with another app at that origin. Press Ctrl+C to stop the server.

```sh
python -m http.server 8177 --bind 127.0.0.1
```

## Build the Web client

Use Node.js 24 and pnpm 10.34.9, the package manager version used by the original project. Keep the vendor directory alongside the lockfile. Install from the repository root with npm registry access.

```sh
pnpm install --frozen-lockfile --ignore-scripts
npm run check
npm run dev
```

Use pnpm for installation. npm only invokes local scripts. `npm run check` runs the type checker, linter and production build. Skip `npm run dev` for Android-only builds.

Open [127.0.0.1:8176](http://127.0.0.1:8176). Set the optional `ZHIYU_DEV_PORT` in your launching shell to change the port. See [.env.example](.env.example). There is no automatic dotenv loading. Never embed a key in the build.

The production build replaces `dist/`. Preview it with `python -m http.server 8177 --bind 127.0.0.1 --directory dist` or serve the entire dist directory from a dedicated HTTPS origin under your control. Keep both license files. Never serve the source tree, Android build folders or backups.

## Connect your own account

1. A new profile opens Settings with no key, chats, memories or profile. You can dismiss the prompt. Three generic personas are available.
2. Select the trusted base URL in Settings → Model & API before entering credentials. Leave it blank for `https://api.deepseek.com`. Choose the switch action, check the address and confirm to reload the page. Only loopback HTTP is allowed on Web. Use HTTPS on Android. Omit embedded credentials, query strings and fragments.
3. In Settings → Data, check the destination shown above the key field. Confirming a key requests `GET /models` and requires a JSON object with a data array. A successful response cannot establish trust or model availability. The server needs CORS support, a compatible model and streaming `POST /anthropic/v1/messages`. OpenAI Chat Completions alone is insufficient. Attachments require the Files API. Voice uses `/v1/tools/asr` and `/v1/tools/tts`.
4. Enter your own key for each new service. Chats, memories, profile, personas, usage and keys are scoped to the normalized base URL. Switching back restores saved data and keys for that URL. Use the trash icon at that address to remove a key. **Accounts at the same address share local records.** See [Security](SECURITY.md).

Chat, uploads, voice, search, memory extraction and summarization can transmit data and incur charges. Automatic memory extraction starts off. Automatic compression starts on at 75% with six recent rounds retained. Both are configurable. Exports are unencrypted.

## Build Android

Build Web first. Use JDK 21, Android SDK Platform 35, Build Tools 35.0.0, JAVA_HOME and ANDROID_HOME. Accept applicable SDK terms with the Android tools. First-time builds need Gradle, Google Maven and Maven Central access.

```sh
npm run android:sync
cd android
sh gradlew :app:assembleRelease
```

On Windows use `.\gradlew.bat :app:assembleRelease` instead of the last command. Repeat build and sync after Web changes. The wrapper uses Gradle 8.11.1 with AGP 8.7.2. Minimum API 24, target 35. Output is `android/app/build/outputs/apk/release/app-release-unsigned.apk`. Sign separately before installation. Use `:app:assembleDebug` only for local development. Confirm the provisional ID `org.zhiyuchat.client` before distribution. Keep an independent release key and credentials outside the repository.

## Test offline

Use Python 3.10+ in a virtual environment. Install with `python -m pip install playwright` and `python -m playwright install chromium`. Alternatively set CHROMIUM_BIN to an existing Chromium executable. Build Web and run `python tests/smoke.py`. The test intercepts browser requests in a temporary profile, serves dist locally and simulates the API with random test credentials. It checks memory and persona management, streaming replies, compression, usage, backup, key isolation and a narrow viewport.

## Check the artifacts

Run `python tests/check_dist.py` after building. Add `--android` after sync and optionally `--apk android/app/build/outputs/apk/release/app-release-unsigned.apk` after local packaging. This standard-library check looks for license files, common credential and path markers, and mismatched Web assets. Use only with trusted local builds. Check signatures, permissions and installation separately.

Backup limits apply to import and export by uncompressed size. Each JSON file is limited to 32 MiB, other entries to 256 MiB each, and the total to 1 GiB. Keep original backups. Large archives may exceed these limits. Review the destination and trust the source before importing. Successive restores replace local data and cannot merge archives.

## Scope and license

On the same origin, v0.9.16 shares service partitions with rc.2 and rc.3. Test with a fresh browser profile or origin. Themes and custom backgrounds remain available. Previous illustrations, launch artwork and personal data are excluded. Mermaid blocks display as copyable code. Chats, memories and keys from earlier versions including rc.1 are not automatically imported. Importing a backup can replace local content. See [verification scope](docs/VERIFICATION.md).

Application code uses the [MIT License](LICENSE). Retain DeepSeek’s copyright and the accompanying notices. Third-party terms apply separately.
