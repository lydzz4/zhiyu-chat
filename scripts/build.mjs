// 跨平台构建入口：等价于原 POSIX 脚本 `rm -rf dist && NODE_ENV=production rspack build -c rspack.config.ts`。
// dist 的清空由 rspack.config.ts 的 output.clean: true 完成，这里只负责设置 NODE_ENV、调用 rspack，
// 并把许可证文件复制进 dist（官方 MIT LICENSE + 第三方依赖清单）。
import { copyFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

process.env.NODE_ENV = 'production'
const cli = fileURLToPath(new URL('../node_modules/@rspack/cli/bin/rspack.js', import.meta.url))
const result = spawnSync(process.execPath, [cli, 'build', '-c', 'rspack.config.ts'], {
  stdio: 'inherit',
})
if (result.status !== 0) {
  process.exit(result.status ?? 1)
}
// 许可证随产物分发：缺少声明时阻断构建
for (const file of ['LICENSE', 'THIRD-PARTY-NOTICES.txt']) {
  copyFileSync(file, path.join('dist', file))
}
