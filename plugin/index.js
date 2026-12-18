// 示例插件：演示契约级别 8 的最小完整实现。
//
// 示例里所有数据都来自仓库自带的演示资源服务（demo-server/server.mjs），默认监听 127.0.0.1:17860。
// 写自己的插件时：把 DEMO_ORIGIN 换成你的服务地址，在 manifest.json 的 hosts 里声明对应域名，
// 再按你的接口改写 mapTrack、各方法的字段映射与请求路径。
//
// 沙箱里没有 fetch、XMLHttpRequest、WebSocket、定时器、require、process 和文件系统，
// 所有出网只能走 host.http，且只能访问 manifest.json 的 hosts 中声明过的域名。

const DEMO_ORIGIN = 'http://127.0.0.1:17860'
const PAGE_SIZE = 20

// 曲目详情在模块内做一份短缓存，resolveStream 与 getTracksByIds 都会用到。
// 超时重建上下文时模块状态会丢，需要跨调用保留的非敏感小数据可以改放 host.storage。
const trackCache = new Map()

function buildUrl(path) {
  return DEMO_ORIGIN + path
}

// 统一发 GET 请求并解析 JSON。非 2xx 响应由 host.http 正常返回而不抛错，
// 这里要自己判断状态：上游失败就抛错，不要静默折成空列表，宿主才分得清“没数据”和“没请求成功”。
// 404 且调用方允许时返回 null，用在按 id 查询“确实不存在”的资源上。
async function getJson(path, options) {
  const allowNotFound = Boolean(options && options.allowNotFound)
  const response = await host.http({
    url: buildUrl(path),
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  if (response.status === 404 && allowNotFound) {
    return null
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error('演示资源服务返回 HTTP ' + response.status)
  }
  try {
    return JSON.parse(response.body)
  } catch (error) {
    throw new Error('演示资源服务返回了无法解析的 JSON')
  }
}

// 演示服务的曲目原始结构转成宿主契约要求的 CloudTrackVM。
// 必填字段缺失或类型不对时，宿主会拒绝这一条并写日志，不会用空串兜底。
function mapTrack(raw) {
  const artistName = typeof raw.artistName === 'string' ? raw.artistName : ''
  const albumName = typeof raw.albumName === 'string' ? raw.albumName : ''
  return {
    id: String(raw.id),
    title: typeof raw.title === 'string' ? raw.title : '',
    artist: artistName,
    album: albumName,
    artists: raw.artistId ? [{ id: String(raw.artistId), name: artistName }] : [],
    albumInfo: raw.albumId ? { id: String(raw.albumId), name: albumName } : null,
    duration: typeof raw.duration === 'number' ? raw.duration : 0,
    coverUrl: typeof raw.coverUrl === 'string' ? raw.coverUrl : '',
    qualitySr: { standard: 44100, high: 44100 },
    playable: raw.playable !== false,
    unplayableReason: raw.playable === false ? String(raw.unplayableReason || '该曲目不可播放') : null,
  }
}

function mapTrackList(items) {
  if (!Array.isArray(items)) {
    return []
  }
  return items.map(mapTrack)
}

function mapAlbumSummary(raw) {
  const summary = {
    id: String(raw.id),
    name: typeof raw.name === 'string' ? raw.name : '',
    coverSmall: typeof raw.coverUrl === 'string' ? raw.coverUrl : null,
    size: typeof raw.size === 'number' ? raw.size : 0,
  }
  if (typeof raw.publishTime === 'number') {
    summary.publishTime = raw.publishTime
  }
  return summary
}

async function findTrack(trackId) {
  const key = String(trackId)
  if (trackCache.has(key)) {
    return trackCache.get(key)
  }
  const data = await getJson('/api/tracks?ids=' + encodeURIComponent(key))
  const raw = data && Array.isArray(data.items) && data.items.length > 0 ? data.items[0] : null
  if (raw) {
    trackCache.set(key, raw)
  }
  return raw
}

module.exports = {
  // ── 必需：播放流解析 ──
  // schemaVersion 6 起宿主只调 resolveStream，不再调 getStreamUrl。
  // 三种返回：有流、明确说放不了及原因、说不清返回 null。
  // 网络失败直接抛错，宿主会记日志并按解析失败处理。
  async resolveStream(trackId, quality) {
    const raw = await findTrack(trackId)
    if (!raw) {
      return { kind: 'unavailable', reason: '演示服务里没有这首曲目' }
    }
    if (raw.playable === false) {
      return { kind: 'unavailable', reason: raw.unplayableReason || '该曲目不可播放' }
    }
    const level = typeof quality === 'string' && quality.length > 0 ? quality : 'standard'
    return {
      kind: 'stream',
      // 音频地址交给宿主播放引擎直接加载，不经过插件自己的 host.http，不要求列入 hosts。
      url: buildUrl('/media/' + encodeURIComponent(String(trackId)) + '.wav'),
      br: 705600,
      type: 'wav',
      size: null,
      level,
    }
  },

  // ── 搜索组（capabilities.search 必须为 true）──
  // page 从 0 开始。宿主目前只以 kind='track' 调用；
  // 另外三种搜索类型是契约预留，返回形状定型前先返回空结果。
  async search(keyword, page, kind) {
    if (kind !== undefined && kind !== null && kind !== 'track') {
      return { tracks: [], total: 0 }
    }
    const pageIndex = Number.isInteger(page) && page >= 0 ? page : 0
    const query =
      'keyword=' +
      encodeURIComponent(String(keyword)) +
      '&page=' +
      pageIndex +
      '&limit=' +
      PAGE_SIZE
    const data = await getJson('/api/search?' + query)
    return {
      tracks: mapTrackList(data && data.items),
      total: data && Number.isFinite(data.total) ? data.total : 0,
    }
  },

  // ── 专辑/歌手详情组（capabilities.albumArtistDetail 必须为 true）──
  async getAlbum(albumId) {
    const data = await getJson('/api/albums/' + encodeURIComponent(String(albumId)), {
      allowNotFound: true,
    })
    if (!data || !data.album) {
      throw new Error('演示服务里没有这个专辑')
    }
    const album = data.album
    return {
      album: {
        id: String(album.id),
        name: typeof album.name === 'string' ? album.name : '',
        coverLarge: typeof album.coverUrl === 'string' ? album.coverUrl : null,
        size: typeof album.size === 'number' ? album.size : 0,
        publishTime: typeof album.publishTime === 'number' ? album.publishTime : null,
        description: typeof album.description === 'string' ? album.description : null,
        artist: album.artistId
          ? { id: String(album.artistId), name: String(album.artistName || '') }
          : null,
      },
      tracks: mapTrackList(data.tracks),
    }
  },

  async getArtist(artistId) {
    const data = await getJson('/api/artists/' + encodeURIComponent(String(artistId)), {
      allowNotFound: true,
    })
    if (!data || !data.artist) {
      throw new Error('演示服务里没有这个歌手')
    }
    const artist = data.artist
    return {
      artist: {
        id: String(artist.id),
        name: typeof artist.name === 'string' ? artist.name : '',
        coverLarge: typeof artist.coverUrl === 'string' ? artist.coverUrl : null,
        musicSize: typeof artist.musicSize === 'number' ? artist.musicSize : 0,
        albumSize: typeof artist.albumSize === 'number' ? artist.albumSize : 0,
        onlineMvCount: 0,
        description: typeof artist.description === 'string' ? artist.description : null,
        fansCount: null,
      },
      topSongs: mapTrackList(data.topSongs),
      albums: Array.isArray(data.albums) ? data.albums.map(mapAlbumSummary) : [],
      onlineMvs: [],
    }
  },

  // schemaVersion 4 起宿主用分页方法拉歌手的全部歌曲。
  // nextOffset 必须等于 offset 加本页条数；没有下一页时为 null，且此时 offset + 条数必须等于 total。
  async getArtistTracksPage(artistId, offset, limit) {
    const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0
    const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : PAGE_SIZE
    const data = await getJson(
      '/api/artists/' +
        encodeURIComponent(String(artistId)) +
        '/tracks?offset=' +
        safeOffset +
        '&limit=' +
        safeLimit,
    )
    const tracks = mapTrackList(data && data.items)
    const total = data && Number.isFinite(data.total) ? data.total : 0
    const next = safeOffset + tracks.length
    return {
      tracks,
      total,
      nextOffset: tracks.length > 0 && next < total ? next : null,
    }
  },

  // ── 曲目详情组（capabilities.trackDetail 为 true）──
  // 返回条数可以少于传入：少掉的就是演示服务里查不到的曲目。
  async getTracksByIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) {
      return []
    }
    const joined = ids.map(id => String(id)).join(',')
    const data = await getJson('/api/tracks?ids=' + encodeURIComponent(joined))
    return mapTrackList(data && data.items)
  },

  // ── 歌词组（capabilities.lyric 为 true）──
  // 只返回原始文本，宿主用共享解析器解析 LRC，不在插件里复制一份解析逻辑。
  async getLyricRaw(trackId) {
    const data = await getJson('/api/lyrics/' + encodeURIComponent(String(trackId)), {
      allowNotFound: true,
    })
    if (!data) {
      return null
    }
    if (data.instrumental === true) {
      return { pureMusic: true }
    }
    if (data.uncollected === true) {
      return { uncollected: true }
    }
    if (typeof data.lrc !== 'string' || data.lrc.length === 0) {
      return null
    }
    const result = { original: data.lrc }
    if (typeof data.translation === 'string' && data.translation.length > 0) {
      result.translation = data.translation
    }
    return result
  },

  // ── 公共推荐组（capabilities.recommendPublic 为 true）──
  // 分区按 kind 渲染，插件只返回自己能给出的分区；每个 kind 该填哪个字段见 docs/plugin-api.md。
  async getPublicRecommend() {
    const data = await getJson('/api/recommend')
    const sections = []
    if (data && Array.isArray(data.latest)) {
      sections.push({
        id: 'latest',
        kind: 'latest',
        title: '最新歌曲',
        tracks: mapTrackList(data.latest),
      })
    }
    if (data && Array.isArray(data.artists)) {
      sections.push({
        id: 'artists',
        kind: 'artists',
        title: '推荐歌手',
        artists: data.artists.map(artist => ({
          id: String(artist.id),
          name: typeof artist.name === 'string' ? artist.name : '',
          coverSmall: typeof artist.coverUrl === 'string' ? artist.coverUrl : null,
        })),
      })
    }
    if (data && Array.isArray(data.albums)) {
      sections.push({
        id: 'albums',
        kind: 'albums',
        title: '推荐专辑',
        albums: data.albums.map(mapAlbumSummary),
      })
    }
    return sections
  },
}
