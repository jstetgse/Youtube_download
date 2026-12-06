import { createHash, createPrivateKey, sign } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, copyFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const [apk, output, version, codeText, keyPath] = process.argv.slice(2)
const androidSdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
const stableVersion = /^(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})\.(?:0|[1-9]\d{0,4})$/
if (!apk || !output || !stableVersion.test(version ?? '') || !/^[1-9]\d{0,9}$/.test(codeText ?? '') || !keyPath || !androidSdk) {
  throw new Error('사용법: node prepare-release.mjs <apk> <출력 폴더> <정식 버전> <버전 코드> <승인된 Ed25519 개인키 경로>')
}
const code = Number(codeText)
const filename = 'Media-Downloader-Android-arm64.apk'
const tag = 'android-v' + version
const packageName = 'io.github.jstetgse.mediadownloader'
const win = process.platform === 'win32'
function sdkCommand(relative, args) {
  const path = join(androidSdk, relative)
  if (!win || !path.endsWith('.bat')) return execFileSync(path, args, { encoding: 'utf8' })
  // Use a fixed command with quoted paths and validate cmd metacharacters first.
  const fields = [path, ...args]
  if (fields.some(value => /["%!\r\n]/.test(value))) throw new Error('SDK 및 APK 경로에 지원하지 않는 문자가 있습니다.')
  const quoted = fields.map(value => '"' + value + '"').join(' ')
  return execFileSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', '"' + quoted + '"'],
    { encoding: 'utf8', windowsVerbatimArguments: true })
}
const signer = sdkCommand('build-tools/36.0.0/apksigner' + (win ? '.bat' : ''), ['verify', '--print-certs', apk])
const certificates = [...signer.matchAll(/Signer #\d+ certificate SHA-256 digest:\s*([a-f0-9]{64})/gi)]
if (certificates.length !== 1 || /Android Debug/i.test(signer)) throw new Error('정식 단일 APK 서명을 확인할 수 없습니다.')
const certificate = certificates[0][1].toLowerCase()
const manifest = sdkCommand('cmdline-tools/latest/bin/apkanalyzer' + (win ? '.bat' : ''), ['manifest', 'print', apk])
const hasAttribute = (name, value) => manifest.includes(name + '="' + value + '"')
if (!hasAttribute('package', packageName) || !hasAttribute('android:versionCode', codeText) ||
    !hasAttribute('android:versionName', version)) throw new Error('APK 패키지 또는 버전 불일치')
const hash = createHash('sha256')
for await (const chunk of createReadStream(apk)) hash.update(chunk)
const size = (await stat(apk)).size
if (size < 1 || size > 350 * 1024 * 1024) throw new Error('APK 크기가 허용 범위를 벗어났습니다.')
const key = createPrivateKey(await readFile(keyPath))
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Android 매니페스트는 Ed25519 키가 필요합니다.')
const bytes = Buffer.from(JSON.stringify({ schema: 1, tag, versionCode: code, versionName: version,
  packageName, name: filename, bytes: size, sha256: hash.digest('hex'), certificateSha256: certificate, notes: '' }) + '\n')
await mkdir(output, { recursive: true })
await copyFile(apk, join(output, filename))
await writeFile(join(output, 'android-update.json'), bytes)
await writeFile(join(output, 'android-update.json.sig'), sign(null, bytes, key))
await writeFile(join(output, 'github-release-request.json'), JSON.stringify({ tag_name: tag, name: 'Media Downloader Android ' + version,
  draft: true, prerelease: false, make_latest: 'false' }, null, 2) + '\n')
