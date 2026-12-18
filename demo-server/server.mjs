// 演示资源服务
//
// 给示例插件提供一组本地资源：搜索接口、曲目详情、专辑/歌手信息、歌词、推荐数据，
// 以及可以直接播放的示例音频（运行时生成 WAV）和 SVG 占位封面。
// 不依赖任何第三方包，也不访问外部网络，只监听回环地址。
//
// 启动：node demo-server/server.mjs
// 默认地址：http://127.0.0.1:17860

import http from 'node:http'

const PORT = Number(process.env.PORT || 17860)
const ORIGIN = `http://127.0.0.1:${PORT}`

const ARTISTS = [
  { id: 'ar-1', name: '示例歌手 A', description: '演示用歌手条目 A' },
  { id: 'ar-2', name: '示例歌手 B', description: '演示用歌手条目 B' },
  { id: 'ar-3', name: '示例歌手 C', description: '演示用歌手条目 C' },
]

const ALBUMS = [
  {
    id: 'al-1',
    name: '示例专辑 Alpha',
    artistId: 'ar-1',
    publishTime: 1700000000,
    description: '演示用专辑条目 Alpha',
  },
  {
    id: 'al-2',
    name: '示例专辑 Beta',
    artistId: 'ar-1',
    publishTime: 1710000000,
    description: '演示用专辑条目 Beta',
  },
  {
    id: 'al-3',
    name: '示例专辑 Gamma',
    artistId: 'ar-2',
    publishTime: 1720000000,
    description: '演示用专辑条目 Gamma',
  },
  {
    id: 'al-4',
    name: '示例专辑 Delta',
    artistId: 'ar-3',
    publishTime: 1730000000,
    description: '演示用专辑条目 Delta',
  },
]

function makeTrack(id, title, artistId, albumId, tone, extra = {}) {
  return {
    id,
    title,
    artistId,
    albumId,
    duration: 8,
    tone,
    lyricMode: 'normal',
    playable: true,
    ...extra,
  }
}

const TRACKS = [
  makeTrack('tr-01', '示例曲目 01', 'ar-1', 'al-1', 220),
  makeTrack('tr-02', '示例曲目 02', 'ar-1', 'al-1', 255, { lyricMode: 'translated' }),
  makeTrack('tr-03', '示例曲目 03', 'ar-1', 'al-1', 290, { lyricMode: 'instrumental' }),
  makeTrack('tr-04', '示例曲目 04', 'ar-1', 'al-1', 325, { lyricMode: 'uncollected' }),
  makeTrack('tr-05', '示例曲目 05', 'ar-1', 'al-2', 360),
  makeTrack('tr-06', '示例曲目 06', 'ar-1', 'al-2', 395),
  makeTrack('tr-07', '示例曲目 07', 'ar-1', 'al-2', 430),
  makeTrack('tr-08', '示例曲目 08', 'ar-2', 'al-3', 465),
  makeTrack('tr-09', '示例曲目 09', 'ar-2', 'al-3', 500),
  makeTrack('tr-10', '示例曲目 10', 'ar-2', 'al-3', 535),
  makeTrack('tr-11', '示例曲目 11', 'ar-3', 'al-4', 570),
  makeTrack(
    'tr-12',
    '示例曲目 12',
    'ar-3',
    'al-4',
    605,
    {
      lyricMode: 'uncollected',
      playable: false,
      unplayableReason: '演示：这首曲目没有可播放的音频资源',
    },
  ),
]

const artistsById = new Map(ARTISTS.map(artist => [artist.id, artist]))
const albumsById = new Map(ALBUMS.map(album => [album.id, album]))
const tracksById = new Map(TRACKS.map(track => [track.id, track]))

function coverUrl(id) {
  return `${ORIGIN}/covers/${encodeURIComponent(id)}.svg`
}

function trackDto(track) {
  const artist = artistsById.get(track.artistId)
  const album = albumsById.get(track.albumId)
  return {
    id: track.id,
    title: track.title,
    artistId: track.artistId,
    artistName: artist ? artist.name : '',
    albumId: track.albumId,
    albumName: album ? album.name : '',
    duration: track.duration,
    coverUrl: coverUrl(track.id),
    playable: track.playable !== false,
    unplayableReason: track.playable === false ? track.unplayableReason : null,
  }
}

function albumDto(album) {
  const artist = artistsById.get(album.artistId)
  const tracks = TRACKS.filter(track => track.albumId === album.id)
  return {
    id: album.id,
    name: album.name,
    artistId: album.artistId,
    artistName: artist ? artist.name : '',
    coverUrl: coverUrl(album.id),
    size: tracks.length,
    publishTime: album.publishTime,
    description: album.description,
  }
}

function artistDto(artist) {
  const songs = TRACKS.filter(track => track.artistId === artist.id)
  const albums = ALBUMS.filter(album => album.artistId === artist.id)
  return {
    id: artist.id,
    name: artist.name,
    coverUrl: coverUrl(artist.id),
    description: artist.description,
    musicSize: songs.length,
    albumSize: albums.length,
  }
}

function buildLrc(track) {
  const lines = []
  for (let i = 1; i <= 6; i += 1) {
    lines.push(`[00:0${i}.00]${track.title} 第 ${i} 行演示歌词`)
  }
  return lines.join('\n')
}

function buildTranslation() {
  const lines = []
  for (let i = 1; i <= 6; i += 1) {
    lines.push(`[00:0${i}.00]Demo lyric line ${i}`)
  }
  return lines.join('\n')
}

// 运行时生成 8 秒单声道 16 位 PCM WAV，采样率 44.1 kHz。
// 每首曲目用不同频率的正弦波，方便听出切换曲目确实在播另一首。
const wavCache = new Map()

function makeWav(track) {
  const sampleRate = 44100
  const seconds = track.duration
  const totalSamples = sampleRate * seconds
  const dataSize = totalSamples * 2
  const buffer = Buffer.alloc(44 + dataSize)

  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8, 'ascii')
  buffer.write('fmt ', 12, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(dataSize, 40)

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate
    const fadeIn = Math.min(1, t * 5)
    const fadeOut = Math.min(1, (seconds - t) * 5)
    const envelope = Math.max(0, Math.min(fadeIn, fadeOut))
    const sample = Math.sin(2 * Math.PI * track.tone * t) * 0.25 * envelope
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2)
  }
  return buffer
}

function wavFor(track) {
  if (!wavCache.has(track.id)) {
    wavCache.set(track.id, makeWav(track))
  }
  return wavCache.get(track.id)
}

function makeCoverSvg(id) {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  }
  const hue = hash % 360
  const background = `hsl(${hue} 32% 16%)`
  const accent = `hsl(${(hue + 45) % 360} 72% 56%)`
  const soft = `hsl(${(hue + 180) % 360} 40% 44%)`
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">',
    `<rect width="512" height="512" fill="${background}"/>`,
    `<g fill="none" stroke="${accent}" stroke-width="12">`,
    '<rect x="96" y="96" width="320" height="320"/>',
    '<path d="M96 416h320"/>',
    '<circle cx="256" cy="256" r="92"/>',
    '</g>',
    `<g fill="${soft}">`,
    '<rect x="128" y="368" width="48" height="48"/>',
    '<rect x="336" y="368" width="48" height="48"/>',
    '</g>',
    `<path d="M256 140v232" stroke="${accent}" stroke-width="8"/>`,
    `<path d="M140 256h232" stroke="${soft}" stroke-width="8"/>`,
    '</svg>',
  ].join('')
}

function sendJson(res, status, payload, headOnly) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
  })
  res.end(headOnly ? undefined : body)
}

function sendBuffer(res, status, headers, body, headOnly) {
  res.writeHead(status, { ...headers, 'Content-Length': body.length })
  res.end(headOnly ? undefined : body)
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return null
  }
}

function parsePositiveInt(value, fallback, min, max) {
  if (value === null || value === undefined || value === '') {
    return fallback
  }
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed)) {
    return fallback
  }
  return Math.min(max, Math.max(min, parsed))
}

function route(req, res, url, headOnly) {
  const pathname = url.pathname

  if (pathname === '/') {
    sendJson(
      res,
      200,
      {
        service: 'HydrogenMusic 插件示例演示资源服务',
        baseUrl: ORIGIN,
        resources: {
          search: 'GET /api/search?keyword=<关键词>&page=0&limit=20 → { items, total }',
          tracks: 'GET /api/tracks?ids=<id,id> → { items }',
          album: 'GET /api/albums/<albumId> → { album, tracks }',
          artist: 'GET /api/artists/<artistId> → { artist, topSongs, albums }',
          artistTracks: 'GET /api/artists/<artistId>/tracks?offset=0&limit=20 → { items, total }',
          lyrics: 'GET /api/lyrics/<trackId> → { lrc, translation? } | { instrumental: true } | { uncollected: true }',
          recommend: 'GET /api/recommend → { latest, artists, albums }',
          audio: 'GET /media/<trackId>.wav → 8 秒单声道 WAV 示例音频，支持 Range',
          cover: 'GET /covers/<id>.svg → SVG 占位封面',
        },
      },
      headOnly,
    )
    return
  }

  if (pathname === '/api/search') {
    const keyword = (url.searchParams.get('keyword') || '').trim().toLowerCase()
    const page = parsePositiveInt(url.searchParams.get('page'), 0, 0, 100000)
    const limit = parsePositiveInt(url.searchParams.get('limit'), 20, 1, 50)
    const matched = TRACKS.filter(track => {
      if (!keyword) {
        return true
      }
      const dto = trackDto(track)
      return (
        dto.title.toLowerCase().includes(keyword) ||
        dto.artistName.toLowerCase().includes(keyword) ||
        dto.albumName.toLowerCase().includes(keyword)
      )
    })
    const start = page * limit
    sendJson(
      res,
      200,
      {
        items: matched.slice(start, start + limit).map(trackDto),
        total: matched.length,
      },
      headOnly,
    )
    return
  }

  if (pathname === '/api/tracks') {
    const ids = (url.searchParams.get('ids') || '')
      .split(',')
      .map(id => id.trim())
      .filter(Boolean)
    const items = []
    for (const id of ids) {
      const track = tracksById.get(id)
      if (track) {
        items.push(trackDto(track))
      }
    }
    sendJson(res, 200, { items }, headOnly)
    return
  }

  if (pathname === '/api/recommend') {
    const latest = TRACKS.filter(track => track.playable !== false).slice(0, 4)
    sendJson(
      res,
      200,
      {
        latest: latest.map(trackDto),
        artists: ARTISTS.map(artist => ({
          id: artist.id,
          name: artist.name,
          coverUrl: coverUrl(artist.id),
        })),
        albums: ALBUMS.map(album => ({
          id: album.id,
          name: album.name,
          coverUrl: coverUrl(album.id),
          size: TRACKS.filter(track => track.albumId === album.id).length,
          publishTime: album.publishTime,
        })),
      },
      headOnly,
    )
    return
  }

  let match = pathname.match(/^\/api\/albums\/([^/]+)$/)
  if (match) {
    const id = decodeSegment(match[1])
    const album = id ? albumsById.get(id) : null
    if (!album) {
      sendJson(res, 404, { error: 'album not found' }, headOnly)
      return
    }
    const tracks = TRACKS.filter(track => track.albumId === album.id)
    sendJson(
      res,
      200,
      { album: albumDto(album), tracks: tracks.map(trackDto) },
      headOnly,
    )
    return
  }

  match = pathname.match(/^\/api\/artists\/([^/]+)\/tracks$/)
  if (match) {
    const id = decodeSegment(match[1])
    const artist = id ? artistsById.get(id) : null
    if (!artist) {
      sendJson(res, 404, { error: 'artist not found' }, headOnly)
      return
    }
    const offset = parsePositiveInt(url.searchParams.get('offset'), 0, 0, 100000)
    const limit = parsePositiveInt(url.searchParams.get('limit'), 20, 1, 50)
    const songs = TRACKS.filter(track => track.artistId === artist.id)
    sendJson(
      res,
      200,
      {
        items: songs.slice(offset, offset + limit).map(trackDto),
        total: songs.length,
      },
      headOnly,
    )
    return
  }

  match = pathname.match(/^\/api\/artists\/([^/]+)$/)
  if (match) {
    const id = decodeSegment(match[1])
    const artist = id ? artistsById.get(id) : null
    if (!artist) {
      sendJson(res, 404, { error: 'artist not found' }, headOnly)
      return
    }
    const songs = TRACKS.filter(track => track.artistId === artist.id)
    const albums = ALBUMS.filter(album => album.artistId === artist.id)
    sendJson(
      res,
      200,
      {
        artist: artistDto(artist),
        topSongs: songs.slice(0, 5).map(trackDto),
        albums: albums.map(album => ({
          id: album.id,
          name: album.name,
          coverUrl: coverUrl(album.id),
          size: TRACKS.filter(track => track.albumId === album.id).length,
          publishTime: album.publishTime,
        })),
      },
      headOnly,
    )
    return
  }

  match = pathname.match(/^\/api\/lyrics\/([^/]+)$/)
  if (match) {
    const id = decodeSegment(match[1])
    const track = id ? tracksById.get(id) : null
    if (!track) {
      sendJson(res, 404, { error: 'track not found' }, headOnly)
      return
    }
    if (track.lyricMode === 'instrumental') {
      sendJson(res, 200, { instrumental: true }, headOnly)
      return
    }
    if (track.lyricMode === 'uncollected') {
      sendJson(res, 200, { uncollected: true }, headOnly)
      return
    }
    const payload = { lrc: buildLrc(track) }
    if (track.lyricMode === 'translated') {
      payload.translation = buildTranslation()
    }
    sendJson(res, 200, payload, headOnly)
    return
  }

  match = pathname.match(/^\/media\/([^/]+)\.wav$/)
  if (match) {
    const id = decodeSegment(match[1])
    const track = id ? tracksById.get(id) : null
    if (!track || track.playable === false) {
      sendJson(res, 404, { error: 'audio not found' }, headOnly)
      return
    }
    const wav = wavFor(track)
    const total = wav.length
    const rangeHeader = req.headers.range
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim()
      const [startText, endText] = spec.split('-')
      let start
      let end
      if (startText === '') {
        const suffixLength = Number.parseInt(endText, 10)
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` })
          res.end()
          return
        }
        start = Math.max(0, total - suffixLength)
        end = total - 1
      } else {
        start = Number.parseInt(startText, 10)
        end = endText === '' || endText === undefined ? total - 1 : Number.parseInt(endText, 10)
        if (!Number.isFinite(start) || !Number.isFinite(end)) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` })
          res.end()
          return
        }
        end = Math.min(end, total - 1)
      }
      if (start < 0 || start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` })
        res.end()
        return
      }
      const chunk = wav.subarray(start, end + 1)
      sendBuffer(
        res,
        206,
        {
          'Content-Type': 'audio/wav',
          'Accept-Ranges': 'bytes',
          'Content-Range': `bytes ${start}-${end}/${total}`,
        },
        chunk,
        headOnly,
      )
      return
    }
    sendBuffer(
      res,
      200,
      { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' },
      wav,
      headOnly,
    )
    return
  }

  match = pathname.match(/^\/covers\/([^/]+)\.svg$/)
  if (match) {
    const id = decodeSegment(match[1])
    if (!id) {
      sendJson(res, 404, { error: 'cover not found' }, headOnly)
      return
    }
    const body = Buffer.from(makeCoverSvg(id), 'utf8')
    sendBuffer(
      res,
      200,
      { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' },
      body,
      headOnly,
    )
    return
  }

  sendJson(res, 404, { error: 'not found' }, headOnly)
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', ORIGIN)
  console.log(`[demo-server] ${req.method} ${url.pathname}${url.search}`)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'method not allowed' }, false)
    return
  }
  try {
    route(req, res, url, req.method === 'HEAD')
  } catch (error) {
    console.error('[demo-server] 处理请求失败:', error)
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'internal error' }, false)
    } else {
      res.end()
    }
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[demo-server] 已启动: ${ORIGIN}`)
  console.log(`[demo-server] 资源说明: ${ORIGIN}/`)
  console.log('[demo-server] 按 Ctrl+C 停止')
})
