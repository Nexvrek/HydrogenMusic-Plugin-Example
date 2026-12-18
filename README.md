# HydrogenMusic 插件示例

HydrogenMusic 本体不含任何在线音乐平台对接代码，在线内容通过插件接入。本仓库是一个独立示例，包含：

- 一个可本地运行的完整示例插件（`plugin/`）
- 配套的本地演示资源服务（`demo-server/`）：提供搜索接口、曲目详情、专辑/歌手信息、歌词、推荐数据、可播放的示例音频和占位封面
- 零依赖打包脚本（`tools/pack.mjs`）：校验 manifest、计算文件哈希并生成 `.hmplugin`
- 当前插件契约（级别 8）的接口参考（`docs/plugin-api.md`）

仓库内不包含任何具体在线音乐服务商的内容。示例只演示搜索接口、曲目详情、音频资源、封面资源、歌词资源这些资源分别怎么用、怎么接入。

## 快速开始

环境要求：Node.js 18 或更高版本。项目没有第三方依赖，不需要 `npm install`。

### 1. 启动演示资源服务

```shell
node demo-server/server.mjs
```

服务默认监听 `http://127.0.0.1:17860`，保持这个终端运行。浏览器打开 `http://127.0.0.1:17860/` 可以看到演示服务提供的资源列表。

### 2. 打包示例插件

```shell
node tools/pack.mjs
```

产物是 `dist/demo-1.0.0.hmplugin`（未签名）。打包脚本会按宿主规则校验 manifest，计算 `index.js` 与图标的 sha256 注入 `files` 段，再打成 zip。

> 源目录里的 `manifest.json` 不要自己写 `files` 段，哈希由打包脚本生成。手写的哈希几乎一定和最终文件对不上，而且要到客户端验签时才会暴露。

### 3. 在 HydrogenMusic 里安装并试用

1. 打开 HydrogenMusic，进入 设置 → 插件 → 本地导入，选择 `dist/demo-1.0.0.hmplugin`。
2. 未签名包会显示非认证警告。确认框里会列出插件申请的域名权限，示例只声明了 `127.0.0.1`，确认后安装并启用。
3. 进入插件页选择「示例插件」，可以：
   - 搜索「示例」等关键词，验证搜索与分页
   - 查看推荐首页、专辑详情、歌手详情与歌手全部歌曲分页
   - 播放任意可播放曲目（8 秒单声道 WAV 示例音频，按曲目不同音高不同）
   - 打开歌词（含普通歌词、翻译歌词、纯音乐和未收录状态）

停止演示服务时按 Ctrl+C。插件页里的示例插件可以在插件管理中卸载。

修改 `plugin/` 下的文件后，重新运行 `node tools/pack.mjs`，在插件管理里再次导入即可覆盖更新（同 id）。

## 仓库结构

```
plugin/
  manifest.json      元数据、域名权限、能力声明、音质档位
  index.js           插件代码（单文件，CommonJS 风格导出）
  icon.svg           插件图标（PNG / SVG 二选一，可省略）
demo-server/
  server.mjs         本地演示资源服务（零依赖）
tools/
  pack.mjs           插件打包工具（零依赖）
docs/
  plugin-api.md      插件契约与宿主 API 参考
package.json         npm 脚本（demo / pack）
LICENSE              PolyForm Noncommercial 1.0.0
```

## 写你自己的插件

1. 复制 `plugin/` 目录作为起点，修改 `manifest.json`：
   - `id` 全局唯一，只允许小写字母、数字和连字符，不能以连字符开头或结尾；它与曲目来源、存储目录绑定，不要冒用别人的 id
   - `hosts` 写插件自己会通过 `host.http` 请求的域名，逐条写全，全小写，不支持通配符，不能带协议、端口或路径
   - `capabilities` 里只声明你真正实现的能力；`search` 与 `albumArtistDetail` 是宿主要求的底线能力，必须为 `true`
   - `qualities` 从低到高列出音质档位；没选过时宿主使用 `defaultQuality`（省略则用第一档）
   - `pageSize` 是插件保证支持的分页上限（1 到 1000）
2. 改写 `plugin/index.js`：
   - 把 `DEMO_ORIGIN` 换成你的服务地址，等待请求路径与字段映射改成你的接口
   - 插件只能通过 `host.http` 出网，只能访问 manifest 里声明过的域名；协议必须是 HTTPS，只有 `127.0.0.1` 与 `localhost` 允许 HTTP
   - 插件返回的封面地址、头像地址、播放流地址、MV 地址由应用界面或播放引擎直接加载，不经过插件自己的 `host.http`，不需要列进 `hosts`，但必须是合法可访问的 URL
   - 上游明确失败时抛错，不要返回空列表或空数组把失败伪装成「没有数据」
   - 不要在沙箱里依赖定时器、后台任务、文件系统或 `fetch`，它们都不存在；所有逻辑都是宿主调用某个导出方法、插件返回结果
3. 运行 `node tools/pack.mjs --source <你的插件源目录>` 打包，本地导入测试。
4. 需要新增宿主能力时，先看 `docs/plugin-api.md` 里现有的方法、能力和占位符是否够用；不要假定宿主有未写入契约的接口。

完整字段、接口签名、返回值校验与限制见 [docs/plugin-api.md](docs/plugin-api.md)。

## 投稿与签名

本仓库打出的包是**未签名**的，可以在本地导入测试，但安装时会提示非认证插件，由使用者自行判断是否信任。

如果你希望自己的插件经过审核并由维护者用官方密钥对 `manifest.json` 签名，可以把插件投稿到：

**nexvrek@gmail.com**

审核通过后，维护者会用官方私钥对插件 manifest 签名并重新打包；签名同时覆盖 `manifest.json` 的原始字节以及 `files` 段里 `index.js` 与图标的 sha256，签名之后的任何修改都会使认证失效，需要重新提交。

投稿邮件建议附上：

- 插件包 `.hmplugin`，或者包含完整源码的仓库地址（能直接按说明打包出同一个包）
- 插件名称、id、版本号、作者署名
- 插件用途与功能说明
- `manifest.json` 中每个域名的用途说明（这个域名用来做搜索、登录、播放还是其他）
- 是否涉及登录与账号凭证；登录向导每一步在做什么；需要宿主保管哪些凭证名或 cookie 名
- 构建与打包方式（示例仓库的打包工具可直接使用）
- 联系方式

只对审核通过的插件签名；未通过审核的会说明原因。签名表示插件经过了一次审核，不代表对插件行为作出任何担保。

## 运行环境边界

- 插件代码运行在嵌入式 QuickJS 沙箱里，每个插件独占一个线程，对同一插件的调用串行执行
- 沙箱内只有 `host.http`、`host.crypto`、`host.storage`、`host.log` 四个宿主对象；没有 `fetch`、`XMLHttpRequest`、`WebSocket`、`setTimeout`、`setInterval`、`require`、`process`、文件系统和 DOM
- 沙箱与宿主之间只传 JSON 字符串：导出方法必须是 `module.exports` 上的函数，参数是位置参数，返回值必须可 JSON 序列化
- 单次调用超时 15 秒，单插件内存上限 64 MB；单条 HTTP 请求 1 MB，单次响应 8 MB，同时最多 16 个在途请求
- 插件私有存储单键 256 KB、总量 4 MB，只能存字符串，不适合放凭证
- 登录凭证由宿主保管，插件拿不到 cookie 或凭证明文；需要用到凭证值时使用 `{{cookie:NAME}}` 占位符或 `digests` 派生摘要，具体规则见接口文档

## 许可证

本项目基于 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/) 许可开源，详见 [LICENSE](LICENSE)。
