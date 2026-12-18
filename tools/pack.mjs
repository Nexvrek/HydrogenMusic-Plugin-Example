// 把插件源目录打成 .hmplugin 包（未签名）。
//
// 用法：
//   node tools/pack.mjs [--source <目录>] [--output <文件>] [--help]
//
// 源目录默认是仓库里的 plugin/，里面放：
//   manifest.json   元数据与能力声明（不要自带 files 段）
//   index.js        单文件插件代码
//   icon.png 或 icon.svg  可选的插件图标，二者只能放一个
//
// files 段的 sha256 由本脚本计算并注入。源 manifest 手写 files 会直接报错，
// 因为手写的哈希几乎一定和最终文件对不上，错误只会在客户端验签时才暴露。
//
// 出包前会按客户端宿主相同的规则校验 manifest 与文件大小、类型，
// 不过就不出包，免得拿到一个装不上的包去猜哪里错了。
//
// 本脚本只产出未签名包。未签名包可以本地导入测试，导入时会显示非认证警告；
// 需要官方签名时按 README 的投稿方式提交审核。

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// 与 HydrogenMusic 宿主 manifest 校验保持一致的常量，改一边必须同步另一边
const MAX_PACKAGE_BYTES = 4 * 1024 * 1024
const MAX_MANIFEST_BYTES = 64 * 1024
const MAX_INDEX_JS_BYTES = 2 * 1024 * 1024
const MAX_ICON_BYTES = 256 * 1024
const MAX_SCHEMA_VERSION = 8
const MAX_ID_LEN = 64
const MAX_DISPLAY_NAME_CHARS = 32
const MAX_DESCRIPTION_CHARS = 120
const MAX_AUTHOR_CHARS = 64
const MAX_VERSION_LEN = 64
const MAX_HOSTS = 32
const MAX_HOST_LEN = 253
const MAX_QUALITIES = 16
const MAX_QUALITY_LEN = 32
const MAX_COOKIE_NAMES = 16
const MAX_COOKIE_NAME_LEN = 64
const MAX_PAGE_SIZE = 1000
const RESERVED_PLUGIN_IDS = [
  'local',
  'all',
  'plugin',
  'plugins',
  'system',
  'host',
  'hydrogen',
  'hydrogenmusic',
]

const MANIFEST_KEYS = new Set([
  'schemaVersion',
  'id',
  'displayName',
  'description',
  'author',
  'version',
  'hosts',
  'capabilities',
  'auth',
  'qualities',
  'defaultQuality',
  'pageSize',
])
const CAPABILITY_KEYS = new Set([
  'search',
  'playlist',
  'collect',
  'albumArtistDetail',
  'onlineMv',
  'lyric',
  'recommendPublic',
  'recommendPersonal',
  'likeImport',
  'trackDetail',
])
const AUTH_KEYS = new Set(['credentialNames', 'cookieValues'])

class PackError extends Error {}

function fail(message) {
  throw new PackError(message)
}

function usage() {
  console.log(`用法: node tools/pack.mjs [选项]

  --source <目录>   插件源目录，默认 ${path.join('plugin')}
  --output <文件>   输出的 .hmplugin 路径，默认 dist/<id>-<版本>.hmplugin
  --help            显示本帮助`)
}

function parseArgs(args) {
  const options = { source: '', output: '', help: false }
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    switch (arg) {
      case '--source':
        options.source = args[i += 1] ?? ''
        break
      case '--output':
        options.output = args[i += 1] ?? ''
        break
      case '--help':
      case '-h':
        options.help = true
        break
      default:
        fail(`未知参数 ${arg}`)
    }
  }
  return options
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function decodeUtf8(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    fail(`${label} 不是合法的 UTF-8 文本`)
  }
}

function rejectUnknownFields(value, allowedKeys, label) {
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      fail(`${label}含未知字段 "${key}"，契约级别 ${MAX_SCHEMA_VERSION} 不支持它`)
    }
  }
}

// 字数按 Unicode 码点算，与宿主 Rust 侧 chars().count() 同口径
function validateBoundedText(field, value, maxChars) {
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${field} 必须是非空字符串`)
  }
  if (Array.from(value).length > maxChars) {
    fail(`${field} 超过 ${maxChars} 字`)
  }
  if (/\p{Cc}/u.test(value)) {
    fail(`${field} 不能包含控制字符`)
  }
}

// 与宿主 validate_version 同口径：先剥构建元数据再剥预发布，三段数字不许前导零
function validateVersion(version) {
  if (typeof version !== 'string' || version.length === 0 || version.length > MAX_VERSION_LEN) {
    fail('version 长度非法')
  }
  const core = version.split('+')[0].split('-')[0]
  const parts = core.split('.')
  if (parts.length !== 3) {
    fail(`version "${version}" 不是 SemVer 三段式`)
  }
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      fail(`version "${version}" 的数字段非法`)
    }
    if (part.length > 1 && part.startsWith('0')) {
      fail(`version "${version}" 的数字段不允许前导零`)
    }
  }
  if (!/^[A-Za-z0-9.+-]+$/.test(version)) {
    fail(`version "${version}" 含非法字符`)
  }
}

function validateManifest(manifest) {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    fail('manifest.json 顶层必须是对象')
  }
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion < 1) {
    fail(`schemaVersion 必须是 1 到 ${MAX_SCHEMA_VERSION} 的整数`)
  }
  if (manifest.schemaVersion > MAX_SCHEMA_VERSION) {
    fail(
      `schemaVersion ${manifest.schemaVersion} 超出本打包工具支持（最高 ${MAX_SCHEMA_VERSION}），请升级打包工具`,
    )
  }
  if (Object.prototype.hasOwnProperty.call(manifest, 'files')) {
    fail('源 manifest.json 不允许自带 files 段，sha256 由本脚本计算并注入')
  }
  rejectUnknownFields(manifest, MANIFEST_KEYS, 'manifest ')

  if (
    typeof manifest.capabilities !== 'object' ||
    manifest.capabilities === null ||
    Array.isArray(manifest.capabilities)
  ) {
    fail('capabilities 必须是对象')
  }
  rejectUnknownFields(manifest.capabilities, CAPABILITY_KEYS, 'capabilities ')

  if (manifest.auth !== undefined) {
    if (manifest.auth === null || typeof manifest.auth !== 'object' || Array.isArray(manifest.auth)) {
      fail('auth 必须是对象')
    }
    rejectUnknownFields(manifest.auth, AUTH_KEYS, 'auth ')
  }

  const id = manifest.id
  if (typeof id !== 'string' || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(id) || id.length > MAX_ID_LEN) {
    fail('id 只允许小写字母、数字和连字符，不能以连字符开头或结尾，长度 1 到 64')
  }
  if (RESERVED_PLUGIN_IDS.includes(id)) {
    fail(`id "${id}" 是保留字`)
  }
  for (const [field, maxChars] of [
    ['displayName', MAX_DISPLAY_NAME_CHARS],
    ['description', MAX_DESCRIPTION_CHARS],
    ['author', MAX_AUTHOR_CHARS],
  ]) {
    validateBoundedText(field, manifest[field], maxChars)
  }
  validateVersion(manifest.version)

  if (!Array.isArray(manifest.hosts)) {
    fail('hosts 必须是数组')
  }
  if (manifest.hosts.length > MAX_HOSTS) {
    fail(`hosts 最多 ${MAX_HOSTS} 条`)
  }
  for (const host of manifest.hosts) {
    if (typeof host === 'string' && /[*?]/.test(host)) {
      fail(`hosts 条目 "${host}" 含通配符，域名权限必须逐条写全`)
    }
    if (typeof host !== 'string' || host.length === 0 || host.length > MAX_HOST_LEN) {
      fail(`hosts 条目 ${JSON.stringify(host)} 长度非法`)
    }
    if (/[A-Z]/.test(host)) {
      fail(`hosts 条目 "${host}" 必须全小写`)
    }
    if (!/^[a-z0-9.-]+$/.test(host)) {
      fail(`hosts 条目 "${host}" 只能是纯域名，不能带 scheme、端口或路径`)
    }
    if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
      fail(`hosts 条目 "${host}" 域名格式非法`)
    }
    if (!host.includes('.') && host !== 'localhost') {
      fail(`hosts 条目 "${host}" 不是完整域名`)
    }
  }
  if (new Set(manifest.hosts).size !== manifest.hosts.length) {
    fail('hosts 存在重复条目')
  }

  // 两条底线能力缺一不可：搜索与歌手/专辑详情
  if (manifest.capabilities.search !== true) {
    fail('capabilities.search 必须为 true：搜索是插件的基础能力')
  }
  if (manifest.capabilities.albumArtistDetail !== true) {
    fail('capabilities.albumArtistDetail 必须为 true：歌手与专辑详情是插件的基础能力')
  }

  if (!Array.isArray(manifest.qualities) || manifest.qualities.length === 0) {
    fail('qualities 至少要声明一档')
  }
  if (manifest.qualities.length > MAX_QUALITIES) {
    fail(`qualities 最多 ${MAX_QUALITIES} 档`)
  }
  for (const quality of manifest.qualities) {
    if (typeof quality !== 'string' || quality.length === 0 || quality.length > MAX_QUALITY_LEN) {
      fail(`qualities 条目 ${JSON.stringify(quality)} 长度非法`)
    }
    if (!/^[A-Za-z0-9_-]+$/.test(quality)) {
      fail(`qualities 条目 "${quality}" 含非法字符`)
    }
  }
  if (manifest.defaultQuality !== undefined) {
    if (manifest.schemaVersion < 5) {
      fail('defaultQuality 只属于 schemaVersion 5 及以上')
    }
    if (!manifest.qualities.includes(manifest.defaultQuality)) {
      fail(`defaultQuality ${JSON.stringify(manifest.defaultQuality)} 不在 qualities 里`)
    }
  }

  if (manifest.schemaVersion >= 4) {
    if (
      !Number.isInteger(manifest.pageSize) ||
      manifest.pageSize < 1 ||
      manifest.pageSize > MAX_PAGE_SIZE
    ) {
      fail(`schemaVersion 4 的 pageSize 必须是 1 到 ${MAX_PAGE_SIZE} 的整数`)
    }
  } else if (manifest.pageSize !== undefined) {
    fail('pageSize 只属于 schemaVersion 4 及以上')
  }

  if (manifest.auth !== undefined) {
    if (manifest.schemaVersion < 5) {
      fail('auth 段只属于 schemaVersion 5 及以上（登录改为插件驱动的向导）')
    }
    for (const field of AUTH_KEYS) {
      const names = manifest.auth[field] ?? []
      if (!Array.isArray(names) || names.length > MAX_COOKIE_NAMES) {
        fail(`auth.${field} 必须是至多 ${MAX_COOKIE_NAMES} 项的数组`)
      }
      for (const name of names) {
        if (
          typeof name !== 'string' ||
          name.length === 0 ||
          name.length > MAX_COOKIE_NAME_LEN ||
          !/^[A-Za-z0-9._-]+$/.test(name)
        ) {
          fail(`auth.${field} 条目 ${JSON.stringify(name)} 长度或字符非法`)
        }
      }
    }
  }
}

// 只存不压的 zip 写入器：包本来就小，零依赖，时间戳固定成 1980-01-01，
// 同样的输入产出同样的字节，方便核对两次出包结果是否一致。

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buffer) {
  let crc = 0xffffffff
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0

  for (const [name, content] of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const crc = crc32(content)

    const local = Buffer.alloc(30 + nameBytes.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0x0021, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(content.length, 18)
    local.writeUInt32LE(content.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    nameBytes.copy(local, 30)
    locals.push(local, content)

    const central = Buffer.alloc(46 + nameBytes.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0x0021, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(content.length, 20)
    central.writeUInt32LE(content.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    nameBytes.copy(central, 46)
    centrals.push(central)

    offset += local.length + content.length
  }

  const centralBuffer = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...locals, centralBuffer, eocd])
}

function readSourceFile(dir, name, limit, required) {
  const filePath = path.join(dir, name)
  if (!existsSync(filePath)) {
    if (required) {
      fail(`源目录缺少 ${name}`)
    }
    return null
  }
  const size = statSync(filePath).size
  if (size > limit) {
    fail(`${name} 超出上限（${size} 字节 > ${limit} 字节）`)
  }
  return readFileSync(filePath)
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    usage()
    return
  }
  const sourceDir = options.source
    ? path.resolve(rootDir, options.source)
    : path.join(rootDir, 'plugin')
  if (!existsSync(sourceDir) || !statSync(sourceDir).isDirectory()) {
    fail(`源目录不存在: ${sourceDir}`)
  }

  const rawManifest = readSourceFile(sourceDir, 'manifest.json', MAX_MANIFEST_BYTES, true)
  const manifestText = decodeUtf8(rawManifest, 'manifest.json')
  let manifest
  try {
    manifest = JSON.parse(manifestText)
  } catch (error) {
    fail(`manifest.json 不是合法的 JSON: ${error instanceof Error ? error.message : error}`)
  }
  validateManifest(manifest)

  const indexJs = readSourceFile(sourceDir, 'index.js', MAX_INDEX_JS_BYTES, true)
  decodeUtf8(indexJs, 'index.js')

  const iconPng = readSourceFile(sourceDir, 'icon.png', MAX_ICON_BYTES, false)
  const iconSvg = readSourceFile(sourceDir, 'icon.svg', MAX_ICON_BYTES, false)
  if (iconPng && iconSvg) {
    fail('源目录同时有 icon.png 和 icon.svg，图标只能二选一')
  }
  if (iconPng && !iconPng.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    fail('icon.png 不是 PNG 文件')
  }
  if (iconSvg) {
    const text = decodeUtf8(iconSvg, 'icon.svg')
    if (!text.includes('<svg')) {
      fail('icon.svg 不是 SVG 文件')
    }
  }
  const icon = iconPng ? ['icon.png', iconPng] : iconSvg ? ['icon.svg', iconSvg] : null

  // files 段由本脚本计算并注入；键顺序与宿主读取的条目名一致
  manifest.files = { 'index.js': `sha256:${sha256Hex(indexJs)}` }
  if (icon) {
    manifest.files[icon[0]] = `sha256:${sha256Hex(icon[1])}`
  }
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  if (manifestBytes.length > MAX_MANIFEST_BYTES) {
    fail(`注入 files 后 manifest 超出 ${MAX_MANIFEST_BYTES} 字节上限`)
  }

  const entries = [['manifest.json', manifestBytes], ['index.js', indexJs]]
  if (icon) {
    entries.push(icon)
  }
  const archive = buildZip(entries)
  if (archive.length > MAX_PACKAGE_BYTES) {
    fail(`成品包超出 ${MAX_PACKAGE_BYTES} 字节上限`)
  }

  const output = options.output
    ? path.resolve(rootDir, options.output)
    : path.join(rootDir, 'dist', `${manifest.id}-${manifest.version}.hmplugin`)
  mkdirSync(path.dirname(output), { recursive: true })
  const temporary = path.join(path.dirname(output), `.${path.basename(output)}.tmp-${process.pid}`)
  writeFileSync(temporary, archive)
  renameSync(temporary, output)
  console.log(`[pack] 已输出 ${output}（${archive.length} 字节，未签名）`)
  console.log('[pack] 本地测试：HydrogenMusic 设置 → 插件 → 本地导入；官方签名见 README 的投稿说明')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`[pack] ${error instanceof PackError ? error.message : error}`)
    process.exit(1)
  }
}

export { buildZip, parseArgs, sha256Hex, validateManifest, PackError }
