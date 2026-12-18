# HydrogenMusic 插件接口参考（契约级别 8）

本文档对应宿主当前支持的契约级别 8。宿主对旧级别插件保持兼容；新插件直接使用级别 8。

## 1. 插件包

`.hmplugin` 是只存不压的 zip，宿主只读取固定的条目名，其余条目一律忽略：

| 条目 | 必需 | 说明 |
|---|---|---|
| `manifest.json` | 是 | 元数据、域名权限、能力声明；包含打包工具注入的 `files` 段 |
| `manifest.json.minisig` | 否 | 裸 minisign box 文本；有且验签通过即认证插件；官方签名只由维护者审核后生成 |
| `index.js` | 是 | 单文件插件代码，UTF-8 文本 |
| `icon.png` | 否 | PNG 图标，与 `icon.svg` 二选一 |
| `icon.svg` | 否 | SVG 图标，UTF-8 文本且包含 `<svg`；界面只以 `<img>` 的 data URL 显示 |

包体与单条目上限：

| 项目 | 上限 |
|---|---|
| 整个包 | 4 MB |
| `manifest.json` | 64 KB |
| `index.js` | 2 MB |
| 图标 | 256 KB |

图标只能放 PNG 或 SVG 其中一个，两个都放会被拒收。图标建议正方形，尺寸不会影响加载。

### manifest.json 字段

源目录里的 manifest 不写 `files`，打包工具会计算并注入。字段名全为 camelCase，未知字段会被拒绝。

| 字段 | 类型 | 说明 |
|---|---|---|
| `schemaVersion` | 整数 | 契约级别，1 到 8；新插件写 8 |
| `id` | 字符串 | 插件唯一标识，1 到 64 字符，只允许小写字母、数字、连字符，不能以连字符开头或结尾。保留字：`local`、`all`、`plugin`、`plugins`、`system`、`host`、`hydrogen`、`hydrogenmusic` |
| `displayName` | 字符串 | 显示名称，1 到 32 字，不能包含控制字符 |
| `description` | 字符串 | 一句话说明，1 到 120 字，不能包含控制字符 |
| `author` | 字符串 | 作者署名，1 到 64 字，不能包含控制字符 |
| `version` | 字符串 | SemVer 三段式 `X.Y.Z`，可带 `-预发布` 或 `+构建`，数字段不允许前导零，最长 64 字符 |
| `hosts` | 字符串数组 | 插件通过 `host.http` 访问的域名白名单，最多 32 条，不可重复。每条必须是纯小写域名（小写字母、数字、点、连字符），不能带协议、端口、路径，不支持 `*` 或 `?` 通配，必须包含点号或正好是 `localhost` |
| `capabilities` | 对象 | 能力位，见下表；`search` 与 `albumArtistDetail` 必须为 `true` |
| `auth` | 对象，可选 | 登录相关白名单；整段省略表示匿名插件，不展示登录入口，也不能调用认证方法。见第 3 节 |
| `qualities` | 字符串数组 | 音质档位，1 到 16 档，每档 1 到 32 字符，允许字母、数字、下划线、连字符；建议从低到高排列 |
| `defaultQuality` | 字符串，可选 | 用户没有为这个插件选过音质时使用的档位，必须在 `qualities` 中；只属于 `schemaVersion >= 5`，省略时用 `qualities` 第一档 |
| `pageSize` | 整数 | `schemaVersion >= 4` 时必填，1 到 1000。宿主默认按这个值请求分页接口，并会夹到不超过 1000 |
| `files` | 对象 | 打包时注入：`{ "index.js": "sha256:<64 位小写十六进制>", "icon.svg": "sha256:..." }`；源 manifest 禁止自带 |

能力位与对应方法：

| 能力位 | 对应方法 | 说明 |
|---|---|---|
| `search` | `search` | 必须为 `true` |
| `albumArtistDetail` | `getAlbum`、`getArtist`、`getArtistTracksPage` | 必须为 `true` |
| `playlist` | `getUserPlaylists`、`getPlaylistTracksPage`、`getPlaylistDetail` | 用户歌单与歌单详情 |
| `collect` | `getSubAlbums`、`getSubArtists`、`getSubscribedOnlineMvs` | 收藏的专辑、歌手、MV |
| `onlineMv` | `getOnlineMvPlayback` | 在线 MV 播放 |
| `lyric` | `getLyricRaw` | 歌词 |
| `recommendPublic` | `getPublicRecommend` | 无需登录的推荐 |
| `recommendPersonal` | `getPersonalRecommend` | 需要登录的个性化推荐 |
| `likeImport` | `getLikedTracks` | 一次性导入已有收藏列表 |
| `trackDetail` | `getTracksByIds` | 按 id 批量刷新曲目详情 |

未声明的能力：界面不渲染入口，插件不会被调用对应方法；即使声明了能力，缺少对应导出方法也会在调用时得到「插件没有导出方法」错误。因此只声明并实现你真正需要的能力。

### 契约级别变化

| 级别 | 新增 |
|---|---|
| 1 | 基础契约：搜索、播放流、歌单、收藏、专辑/歌手详情、MV、歌词、推荐、收藏导入 |
| 2 | 推荐分区带 `kind` 与歌手/专辑内容；`search` 带搜索类型参数 |
| 3 | `trackDetail` 能力位与 `getTracksByIds` |
| 4 | 必填 `pageSize`；`getArtistTracksPage`；歌单/歌手分页；专辑曲目允许缺失占位 |
| 5 | 可选 `defaultQuality`；`auth` 段与登录向导（`authFlowStart` / `authFlowNext` / `authCheck` / `authLogout`）；`host.http` 的 `responseEncoding`、`followRedirects`、`timeoutMs`、`{{cookie:NAME|time33:SEED}}`；`host.crypto.sha1` |
| 6 | `resolveStream`（取流时能说明不可播放的原因）；宿主对 6 级及以上插件只调用它，不再调用 `getStreamUrl` |
| 7 | `getPlaylistDetail`（按 id 取歌单展示信息，归 `playlist` 能力组） |
| 8 | `host.http` 的 `digests` 与 `{{digest:NAME}}` 占位符 |

## 2. 沙箱与运行限制

- QuickJS 嵌入式运行时，每个插件一个独立线程，所有调用串行执行
- 沙箱内只有 `host.http`、`host.crypto`、`host.storage`、`host.log`；没有 `fetch`、`XMLHttpRequest`、`WebSocket`、`setTimeout`、`setInterval`、`require`、`process`、DOM 或文件系统
- `eval` 与 `Function` 是 QuickJS 的结构性能力无法移除，但它们不是额外的宿主能力，真正的边界是域名白名单与凭证不出 Rust
- 没有模块系统：`index.js` 必须是单文件，导出方式为 `globalThis.module.exports = { ... }`（宿主会预置 `module = { exports: {} }`）
- 参数与返回值都经过 JSON 字符串过桥，只能传 JSON 可序列化的值；返回 `undefined` 会被宿主当成 `null`

| 限制 | 值 |
|---|---|
| 单插件内存 | 64 MB |
| 单次调用超时 | 15 秒（含等待网络）；超时后上下文重建，模块内状态会丢失 |
| 单条 `host.http` 请求（占位符替换后） | 1 MB |
| 单次 HTTP 响应体 | 8 MB |
| 同时进行的 `host.http` 请求 | 16 个 |
| 单次调用日志条数（`host.log` 与请求日志合计） | 200 条 |
| 单条日志长度 | 2000 字符 |
| 返回值大小 | 一般接口 4 MB；登录向导步骤 2 MB；`getLikedTracks` 32 MB |

超限一律抛错到调用方，不静默截断。

## 3. 宿主 API

### host.http

插件唯一的出网口。

```js
const response = await host.http({
  url: 'https://api.example.com/search?q=test',
  method: 'GET',
  headers: { Accept: 'application/json' },
  withCredentials: false,
})
// response: { status: number, headers: Record<string, string>, body: string }
```

请求字段：

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `url` | 字符串，必填 | | 目标地址。协议必须是 HTTPS，只有 `127.0.0.1` 与 `localhost` 允许 HTTP；主机名必须精确命中 `hosts`（不支持通配符） |
| `method` | `'GET'` 或 `'POST'` | `'GET'` | 只支持这两种方法 |
| `headers` | 对象 | 空 | 请求头。禁止手动设置 `Cookie` 头，改用 `withCredentials` 或 `cookies` |
| `body` | 字符串 | 无 | 请求正文 |
| `withCredentials` | 布尔 | `false` | 为 `true` 时自动附带宿主凭证库里的 cookie，并把响应里的 `Set-Cookie` 交给宿主保管 |
| `cookies` | 对象 | 空 | 插件自带的静态 cookie（如客户端标识常量），最多 32 个；与凭证库同名时凭证库的值优先。名字只允许字母、数字和 `-_.`，值不能含分号、逗号、回车、换行，否则整条请求被拒 |
| `responseEncoding` | `'text'` 或 `'base64'` | `'text'` | `text` 要求响应体是合法 UTF-8；读取二进制内容（如二维码图片）用 `base64` |
| `followRedirects` | 布尔 | `true` | 为 `false` 时 3xx 原样返回，插件从 `location` 响应头读目标。为 `true` 时每一跳重定向都会重新校验域名白名单，最多 10 跳 |
| `timeoutMs` | 整数 | 无 | 1 到 12000 毫秒，只能把宿主默认的 12 秒超时调短。超时错误的 `error.code === 'timeout'` |
| `digests` | 对象 | 无 | 级别 8 的派生摘要声明，见下文 |

响应与错误：

- HTTP 响应（包括 4xx、5xx）正常返回 `{ status, headers, body }`，不会自动抛错。插件要自己检查 `status`，上游明确失败时抛错而不是把失败映射成空结果
- `headers` 的键全部为小写；`set-cookie` 和 `set-cookie2` 不会出现在响应头里
- 网络失败、域名不在白名单、协议不允许、重定向越出白名单、请求/响应超限等会抛 `Error`；超时错误带 `error.code = 'timeout'`，其余错误没有 `code`
- 单次请求上限 1 MB（URL、请求头、正文和派生摘要输入模板共用），单次响应上限 8 MB

#### 凭证与占位符

开启 `withCredentials` 发出的请求，响应里的 `Set-Cookie` 由宿主截留并存入该插件的凭证库；插件始终看不到 cookie 明文。响应经过重定向时每一跳的 `Set-Cookie` 也会截留。

需要把凭证值放进 URL、请求头或正文时，用占位符交给宿主在发请求前替换：

- `{{cookie:NAME}}`：替换为凭证库里名为 `NAME` 的值。`NAME` 必须在 `auth.cookieValues` 白名单里，且当前有值，否则整条请求失败、不会发出
- `{{cookie:NAME|time33:SEED}}`：不替换明文，替换为该 cookie 值按 `h = h * 33 + 码元`、32 位回绕取低 31 位、以 `SEED` 起始计算的十进制结果。`NAME` 同样要在白名单里
- 一条请求最多 16 个占位符，与请求正文共用 1 MB 额度
- 占位符只能出现在路径、查询、请求头值和正文里，替换后不能改变请求的协议、域名或端口

静态 cookie 用请求的 `cookies` 字段，例如 `cookies: { os: 'pc' }`。`auth.cookieValues` 只约束占位符能引用哪些 cookie 名，不影响 `withCredentials` 自动携带全部宿主 cookie。

#### 派生摘要（级别 8）

有些接口要求先拿包含登录凭证的字符串算签名，再把签名放进请求参数。此时用 `digests` 声明摘要，宿主先展开其中的 cookie 占位符再计算哈希，插件拿到的只有摘要结果：

```js
await host.http({
  url: 'https://api.example.com/play?token={{cookie:sessionToken}}&sig={{digest:sign}}',
  digests: {
    sign: {
      algorithm: 'sha256',
      input: 'token={{cookie:sessionToken}}&ts=1700000000',
    },
  },
})
```

规则：

- 算法只能是 `md5`、`sha1`、`sha256`，输出小写十六进制
- 摘要名 1 到 32 个字符，只允许字母、数字、下划线、连字符；一条请求最多 4 个摘要
- `input` 模板里可以写 `{{cookie:NAME}}`，展开时 `NAME` 同样要在 `auth.cookieValues` 白名单里；不能再引用其他摘要（`{{digest:...}}`）
- 地址、请求头和正文里用 `{{digest:名字}}` 引用已声明的摘要；引用未声明的名字会报错
- 摘要输入模板与请求正文共用 1 MB 额度与 16 个占位符额度

### host.crypto

全部为同步函数，输入输出均为字符串，出错抛 JS 异常。

| 函数 | 说明 |
|---|---|
| `aesEncrypt(data, key, mode, iv?)` | AES 加密，返回标准 Base64。`mode` 为 `'cbc'` 或 `'ecb'`；`key` 取字符串的 UTF-8 字节，长度必须是 16、24 或 32 字节；`cbc` 必须提供 16 字节的 `iv`；使用 PKCS7 填充 |
| `rsaEncrypt(data, exponentHex, modulusHex)` | 教科书 RSA（无填充）：把 `data` 的 UTF-8 字节当成大端整数做模幂，返回定宽小写十六进制（宽度为模数字节数 × 2）。指数与模数允许 `0x` 前缀或奇数位十六进制；模数最多 8192 位；指数位数不能超过模数；`data` 的字节数不能超过模数字节数。无填充 RSA 只适合特定协议，不要用它在需要真正安全的场景里加密敏感数据 |
| `md5(data)` | 小写十六进制 MD5 |
| `sha1(data)` | 小写十六进制 SHA-1 |
| `sha256(data)` | 小写十六进制 SHA-256 |
| `hmacSha256(data, key)` | 小写十六进制 HMAC-SHA256，`key` 为任意长度的 UTF-8 字符串 |
| `base64Encode(data)` | 对 `data` 的 UTF-8 字节做标准 Base64 编码 |
| `base64Decode(data)` | 标准 Base64 解码为 UTF-8 字符串；非法 Base64 或解出的字节不是合法 UTF-8 会抛错 |
| `randomHex(bytes)` | 生成 `bytes` 字节随机数的小写十六进制字符串；`bytes` 必须在 1 到 256 之间 |

### host.storage

插件私有 KV，落盘在该插件的私有目录里，其他插件不可见。全部为同步函数。

| 函数 | 说明 |
|---|---|
| `host.storage.get(key)` | 返回字符串，没有时返回 `null` |
| `host.storage.set(key, value)` | 写入字符串；`key` 1 到 256 字节，单值不超过 256 KB，单插件总量不超过 4 MB，超限抛错 |
| `host.storage.remove(key)` | 删除键 |

这个存储是明文 JSON，卸载插件时会一起删除。**不要用它保存密码、token、cookie 之类的凭证**；登录态交给宿主的凭证库。

### host.log

`host.log(message)` 写入调试日志，宿主会自动加上 `[plugin:<id>]` 前缀。控制字符会替换成空格，单条截断到 2000 字符；每次调用与 HTTP 请求日志合计最多 200 条。日志只在用户开启「调试日志输出」时写入 `debug.log`，不要把它当作向用户反馈错误的唯一渠道。

## 4. 导出方法与返回结构

插件导出：

```js
module.exports = {
  async search(keyword, page, kind) { /* ... */ },
  async resolveStream(trackId, quality) { /* ... */ },
  // ...
}
```

- 只能导出第 5 节列出的方法名；调用未导出的方法会返回「插件没有导出方法」
- 调用参数是位置参数，按各方法签名顺序传入
- 返回对象/数组的必填字段缺失或类型不对会被校验层拒绝或丢弃，并在日志里写明是哪个接口的哪一项；展示列表坏一条只丢那一条，曲目详情类列表与批量写入类列表采用严格校验，任一条非法整次失败
- 插件抛出的错误会变成 `pluginError`，错误文案可能直接展示给用户。不要在里面放内部路径、密钥或完整 URL
- 上游返回业务错误码时在插件里抛出，不要返回空数组，否则宿主无法区分「请求失败」和「确实没有结果」

### resolveStream(trackId, quality)（必需，级别 6 起）

宿主对级别 6 及以上插件只调用 `resolveStream`。

| 返回值 | 含义 |
|---|---|
| `{ kind: 'stream', url, br?, type?, size?, level? }` | 可用播放流。`url` 必填非空字符串；`br`、`size` 为数字或 `null`；`type`（如 `'mp3'`、`'flac'`、`'wav'`）、`level` 为字符串或 `null` |
| `{ kind: 'unavailable', reason }` | 明确不可播放，`reason` 是非空字符串，宿主会原样展示原因 |
| `null` | 插件也说不清，宿主按一般解析失败处理 |

网络失败请直接抛错。级别 6 以下的旧方法 `getStreamUrl(trackId, quality)` 返回同样的流对象或 `null`，新插件不需要实现。

### search(keyword, page, kind)（`capabilities.search`）

- `keyword`：搜索词
- `page`：页号，从 0 开始，0 是第一页
- `kind`：`'track' | 'artist' | 'album' | 'playlist'`；当前宿主只发送 `'track'` 并只读取单曲结果，另外三种是契约预留，返回形状定型前可以返回空结果
- 返回 `{ tracks: CloudTrackVM[], total: number }`。`total` 是总条数，宿主据此决定还有没有下一页；`tracks` 超过当前页或格式非法会被拒绝

### 认证组（`manifest.auth` 存在时可用，级别 5 起）

manifest 有 `auth` 段就表示插件支持登录，宿主会展示登录入口并允许调用以下方法。`auth` 两个字段都可以省略：

```json
"auth": {
  "credentialNames": ["sessionToken"],
  "cookieValues": ["sessionToken", "csrf"]
}
```

- `credentialNames`：登录向导 `done` 步允许交回的凭证名，最多 16 个，名字允许字母、数字和 `._-`，长度 1 到 64
- `cookieValues`：允许在 `host.http` 的 `{{cookie:NAME}}` 或 `digests` 输入模板里引用的 cookie 名，规则同上

#### 登录向导

`authFlowStart()` 返回第一步；`authFlowNext(state, submission)` 根据用户操作返回下一步。`state` 是插件自己编码的、对宿主不透明的字符串，宿主原样回传；不要依赖模块内变量记流程状态，因为订阅超时重建上下文后模块状态会丢。`state` 最长约 516 KB。

`submission` 的形状：

| 用户操作 | submission |
|---|---|
| 在选择步点了一项 | `{ choice: optionId }` |
| 在输入步提交表单 | `{ values: { [fieldId]: value } }` |
| 扫码步轮询 | `{ poll: true }` |

步骤 `AuthStep` 的形状：

| kind | 形状 |
|---|---|
| `choice` | `{ kind: 'choice', state, title, hint?, options: [{ id, label }] }`；1 到 16 项，`id` 不能重复 |
| `input` | `{ kind: 'input', state, title, hint?, error?, submitLabel?, fields: [{ id, label, secret? }] }`；1 到 8 个字段，`id` 不能重复。用户提交后回到同一屏时用 `error` 显示原因 |
| `qr` | `{ kind: 'qr', state, title, hint?, qrContent?, qrImage?, scanned? }`。`qrContent`（文本，最长 4096 字符）与 `qrImage`（Base64 图片，最长 512 KB）最多给一个；两个都不给表示码还在获取，宿主会立刻再轮询一次并最多连续 3 次。宿主每 2 秒以 `{ poll: true }` 调用一次；`scanned: true` 表示已扫描待确认 |
| `done` | `{ kind: 'done', credentials?: { 名字: 值 } }`。只有这一步可以带 `credentials`，名字必须在 `auth.credentialNames` 里，值是字符串且不能包含分号、逗号、回车、换行。宿主在桥接层截下并存入凭证库，不会把它交给前端 |
| `failed` | `{ kind: 'failed', message }`，停在当前画面显示原因，用户可以点重试重放上一次操作 |

返回同种类同标题的步骤会原地替换当前画面；其他步骤会推进历史。用户点「返回」由宿主出栈并重新显示上一屏与它的 `state`，插件不需要实现回退。

登录结果通常有两种来源：

1. 服务端通过响应头 `Set-Cookie` 下发，插件发请求时带 `withCredentials: true`，宿主自动保管；此时 `done` 步不需要带 `credentials`
2. 服务端把 token 放在响应体里，插件在 `done` 步用 `credentials: { 名字: 值 }` 交回宿主

#### authCheck()

返回 `{ loggedIn: boolean, user?: CloudUserVM }`。`loggedIn` 为 `true` 时必须带合法的 `user`。

宿主在面板挂载、登录完成后调用它恢复登录态。返回 `loggedIn: false` 时宿主会清掉旧账号数据并发出登录异常通知（如果之前处于登录态）；网络失败请抛错，宿主会保留当前登录状态并提示「登录验证异常」。

`CloudUserVM`：`{ id, nickname, avatarUrl?, membership? }`，`id` 与 `nickname` 必填非空字符串。

#### authLogout()

宿主在用户登出时先调用 `authLogout()`，再清理宿主保管的凭证文件。插件可以在这里调用服务端的登出接口；无论它是否抛错，宿主都会继续删除凭证。没有服务端登出接口时提供一个空实现即可。

### 歌单组（`capabilities.playlist`）

- `getUserPlaylists()`：返回 `PlaylistVM[]`。需要登录的插件在未登录时返回空数组或抛错均可，但不要把网络失败折成空数组
- `getPlaylistTracksPage(playlistId, offset, limit)`：返回 `{ tracks: CloudTrackVM[], total: number, nextOffset: number | null }`
  - `limit` 不会超过 manifest 的 `pageSize`，`tracks` 条数不能超过 `limit`
  - `total` 为非负整数，不超过 100000
  - `nextOffset` 有下一页时必须等于 `offset + tracks.length` 且不超过 `total`；没有下一页时为 `null`，此时必须满足 `offset + tracks.length === total`
  - `tracks` 为空时 `nextOffset` 不能是数字（避免死循环）
- `getPlaylistDetail(playlistId)`（级别 7 起）：返回单个 `PlaylistVM`。推荐或轮播里只给了一个歌单 id，而用户的歌单列表里又没有这个歌单时，宿主用它取详情头部；这个歌单可以不属于当前用户

### 收藏组（`capabilities.collect`）

- `getSubAlbums()`：返回 `AlbumSummaryVM[]`
- `getSubArtists()`：返回 `ArtistSummaryVM[]`
- `getSubscribedOnlineMvs()`：返回 `OnlineMvSummaryVM[]`

### 专辑/歌手详情组（`capabilities.albumArtistDetail`，必须实现）

- `getAlbum(albumId)`：返回 `{ album: AlbumDetailVM, tracks: Array<CloudTrackVM | MissingTrackPlaceholder> }`
  - 这个列表采用严格校验，任一条格式非法整次失败
  - 缺失曲目占位：`{ missing: true, id, title, reason }`，用于保留专辑原始曲目顺序；宿主播放和建队前会过滤掉这些行
- `getArtist(artistId)`：返回 `{ artist: ArtistDetailVM, topSongs: CloudTrackVM[], albums: AlbumSummaryVM[], onlineMvs: OnlineMvSummaryVM[] }`
- `getArtistTracksPage(artistId, offset, limit)`（级别 4 起）：返回形状与分页规则和 `getPlaylistTracksPage` 相同，用于一次性拉取歌手的全部歌曲

### 在线 MV 组（`capabilities.onlineMv`）

`getOnlineMvPlayback(mvId)` 返回 `{ title, poster?, sources: [{ url, quality }] }` 或 `null`。`sources` 最多 16 项，过滤掉非法项后至少要有一个可用源，否则按 `null` 处理。网络失败抛错，让宿主能记录真实原因。

### 歌词组（`capabilities.lyric`）

`getLyricRaw(trackId)` 返回以下之一：

- `{ original, translation?, romanization? }`：三轨 LRC 文本，由宿主共享解析器解析，插件不需要把时间轴解析成对象
- `{ pureMusic: true }`：纯音乐
- `{ uncollected: true }`：未收录歌词
- `null`：没有歌词或本次结果作废

判定顺序：`pureMusic === true` 优先，其次 `uncollected === true`；没有非空 `original` 时为无歌词。LRC 时间标签格式为 `[mm:ss.xx]` 或 `[mm:ss.xxx]`，解析后原文最多 256 KB、三轨展开后合计不超过 5000 行和 100 万字符。纯文本没有时间标签不会显示。

### 推荐组

- `getPublicRecommend()`（`capabilities.recommendPublic`）：返回 `RecommendSectionVM[]`
- `getPersonalRecommend()`（`capabilities.recommendPersonal`）：返回 `RecommendSectionVM[]`，需要登录

每个分区要有 `id`、`kind`、`title`，以及与该 `kind` 对应的内容字段：

| `kind` | 内容字段 | 首页渲染为 |
|---|---|---|
| `banner` | `banners: BannerVM[]` | 轮播位 |
| `daily` | `playlists: PlaylistVM[]` | 每日推荐（放在每天推荐栏，长度通常为 1） |
| `latest` | `tracks: CloudTrackVM[]` | 最新歌曲栏 |
| `playlists` | `playlists: PlaylistVM[]` | 推荐歌单栏 |
| `artists` | `artists: ArtistSummaryVM[]` | 推荐歌手栏 |
| `albums` | `albums: AlbumSummaryVM[]` | 推荐专辑栏 |

最多 32 个分区。宿主按 `kind` 决定渲染到哪一栏，不按数组顺序认栏；插件给不了的种类不要返回。分区标题由插件提供。失败要抛错，不要返回空数组让页面看起来像「没有推荐」。

`BannerVM`：`{ id, imageUrl, title?, target?, url? }`。`target` 是站内目标，五种之一：

- `{ kind: 'playlist', id }`
- `{ kind: 'album', id }`
- `{ kind: 'artist', id }`
- `{ kind: 'mv', id }`
- `{ kind: 'track', track: CloudTrackVM }`（点开直接播放，必须带完整曲目）

`url` 是给系统浏览器打开的兜底链接，只接受 `https://` 开头，否则会被置为 `null`；站内能到达的目标不要走 `url`。

### 喜欢导入组（`capabilities.likeImport`）

`getLikedTracks()` 返回 `CloudTrackVM[]`。这是严格校验：任一条非法整次失败，宁可让用户重试也不静默少导入几首。最多 100000 首。只读导出，没有写回方法。上游明确未登录或失败时抛错。

### 曲目详情组（`capabilities.trackDetail`）

`getTracksByIds(ids)`：`ids` 是字符串数组，返回 `CloudTrackVM[]`。返回条数可以少于传入，少掉的就是查不到的曲目；单条格式非法只丢那一条并写日志。适合做列表数据的批量刷新。

## 5. ViewModel 字段

所有 id 都是字符串（数字 id 会被宿主转成字符串）；可选字段缺失或传空字符串时按 `null` / 默认值处理，不要依赖空串表达含义。

### CloudTrackVM

| 字段 | 必需 | 说明 |
|---|---|---|
| `id` | 是 | 曲目 id，非空字符串或有限数字；最终统一为字符串 |
| `title` | 是 | 曲目名，非空，最长 1000 字 |
| `artist` | 否 | 展示用歌手串；缺失或空串时由 `artists` 的名字用 ` / ` 拼接 |
| `album` | 否 | 专辑名，默认空串 |
| `artists` | 否 | `[{ id, name }]`，最多 64 个；缺 `id` 或 `name` 的条目会被丢掉并记日志 |
| `albumInfo` | 否 | `{ id, name }`，缺一个字段时按 `null` 处理 |
| `duration` | 否 | 时长，单位秒，数字；默认 0 |
| `coverUrl` | 否 | 封面地址，最长 8192 字符；由界面直接加载，不经过插件域名白名单 |
| `qualitySr` | 否 | 音质档位名到采样率（Hz）的映射，最多 16 项 |
| `playable` | 否 | 只有显式 `false` 才表示不可播，缺失或类型不对按可播处理 |
| `unplayableReason` | 否 | 仅在 `playable === false` 时生效，展示给用户的不可播原因 |

### PlaylistVM

`id`、`name` 必填非空；`coverSmall`、`coverLarge` 可选 URL；`trackCount`、`playCount`、`createTime` 为可选数字；`description`、`creatorName` 为可选字符串；`isOwn` 为布尔，默认 `false`。

### AlbumSummaryVM

`id`、`name` 必填；`coverSmall` 可选；`size` 可选数字，默认 0；`publishTime` 可选数字。

### ArtistSummaryVM

`id`、`name` 必填；`coverSmall` 可选。

### OnlineMvSummaryVM

`id`、`name` 必填；`coverSmall`、`byline`、`publishTime` 可选字符串。

### AlbumDetailVM

`id`、`name` 必填；`coverLarge` 可选；`size` 可选数字；`publishTime` 可选数字；`description` 可选长文本；`artist` 可选 `{ id, name }`，两个字段都合法才保留，否则为 `null`。

### ArtistDetailVM

`id`、`name` 必填；`coverLarge` 可选；`musicSize`、`albumSize`、`onlineMvCount` 可选数字，默认 0；`description` 可选长文本；`fansCount` 可选数字或 `null`。

### 校验长度上限

| 项目 | 上限 |
|---|---|
| id | 256 字符 |
| 歌名、歌手名、专辑名、标签等短文本 | 1000 字符 |
| 封面、播放地址、头像等 URL | 8192 字符 |
| 简介、失败原因等长文本 | 20000 字符 |
| 一般展示列表 | 10000 项 |
| 喜欢导入列表 | 100000 项 |
| 单曲歌手数 | 64 |
| `qualitySr` 项数 | 16 |
| MV 播放源数 | 16 |
| 推荐分区数 | 32 |
| 登录选项数 | 16；输入字段数 8 |
| 二维码文本 | 4096 字符；二维码图片 Base64 512 KB |

## 6. 调试建议

- 先启动演示资源服务，确认示例插件能跑通，再逐步把请求地址、字段映射替换成自己的实现
- 打开 HydrogenMusic 设置里的「调试日志输出」，插件相关日志都带 `[plugin:<id>]` 前缀；请求失败、校验丢弃、调用耗时都会写进 `debug.log`
- 返回结构先在本地对照本文档核对：必填字段是不是非空字符串、数字字段是不是真数字、分页的 `nextOffset` 是否满足规则
- 插件代码是单文件 bundle，不能用 npm 包直接 import；需要拆模块时先在自己的工程里用打包器打成单文件再放进 `plugin/index.js`
- 修改 manifest 后重新打包再导入，同 id 覆盖安装后信任等级、域名清单与能力声明都会按新包重新展示和校验
- 官方签名只对投稿审核通过的包生成；本地自测用未签名包即可。不要把自己的包伪装成已认证插件，也不要冒用他人的插件 id
