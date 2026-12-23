import { API_BASE, FIXTURES, commentsUrl, indexUrl, songUrl } from '../config'
import type { MpComment, MpIndex, MpSongManifest, MpStorageReport } from '../multiplay/types'

const TOKEN_KEY = 'mp_admin_token'

export function getAdminToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}
export function setAdminToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token)
}
export function clearAdminToken() {
  localStorage.removeItem(TOKEN_KEY)
}

function adminHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${getAdminToken()}`, ...extra }
}

export async function fetchIndexFresh(): Promise<MpIndex> {
  const sep = indexUrl().includes('?') ? '&' : '?'
  const r = await fetch(`${indexUrl()}${sep}v=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`一覧の取得に失敗 (HTTP ${r.status})`)
  return r.json()
}

export async function fetchSongFresh(id: string): Promise<MpSongManifest> {
  const sep = songUrl(id).includes('?') ? '&' : '?'
  const r = await fetch(`${songUrl(id)}${sep}v=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`曲データの取得に失敗 (HTTP ${r.status})`)
  return r.json()
}

async function putObject(key: string, body: Blob | string, contentType: string): Promise<void> {
  if (FIXTURES) throw new Error('フィクスチャモードでは保存できません')
  const r = await fetch(`${API_BASE}/api/admin/object?key=${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: adminHeaders({ 'Content-Type': contentType }),
    body,
  })
  if (r.status === 401) throw new Error('合言葉が違います')
  if (!r.ok) throw new Error(`保存に失敗 (HTTP ${r.status})`)
}

async function deleteObject(key: string): Promise<void> {
  if (FIXTURES) return
  await fetch(`${API_BASE}/api/admin/object?key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: adminHeaders(),
  }).catch(() => { /* ファイル掃除はベストエフォート */ })
}

export function uploadAudio(songId: string, file: File): Promise<string> {
  const safe = file.name.replace(/[^\w.\-]+/g, '_')
  const key = `songs/${songId}/audio/${Date.now()}_${safe}`
  return putObject(key, file, file.type || 'application/octet-stream').then(() => `/${'file'}/${key}`)
}

export function deleteAudioByUrl(url: string): Promise<void> {
  const m = url.match(/\/file\/(.+)$/)
  if (!m) return Promise.resolve()
  return deleteObject(decodeURIComponent(m[1]))
}

export function saveSongManifest(manifest: MpSongManifest): Promise<void> {
  return putObject(`songs/${manifest.id}/manifest.json`, JSON.stringify(manifest, null, 1), 'application/json')
}

export function saveIndex(index: MpIndex): Promise<void> {
  return putObject('index.json', JSON.stringify(index, null, 1), 'application/json')
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (FIXTURES) throw new Error('フィクスチャモードではこの操作はできません')
  const r = await fetch(`${API_BASE}${path}`, { ...init, headers: adminHeaders((init.headers as Record<string, string>) ?? {}) })
  if (r.status === 401) throw new Error('合言葉が違います')
  if (!r.ok) throw new Error(`操作に失敗 (HTTP ${r.status})`)
  return r
}

/** 曲を複製する。音声は Worker 側で実体までコピーされる（参照共有ではない） */
export async function duplicateSong(id: string): Promise<{ id: string; title: string; trackCount: number }> {
  const r = await adminFetch(`/api/admin/song/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })
  return r.json()
}

/** 曲を完全削除する（manifest と音声ファイルの実体を全部消す） */
export async function deleteSongCompletely(id: string): Promise<void> {
  await adminFetch(`/api/admin/song/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/** 容量集計を B2 の実データから取得する */
export async function fetchStorageReport(): Promise<MpStorageReport> {
  const r = await adminFetch('/api/admin/storage')
  return r.json()
}

/** 孤立ファイルを掃除する（サーバー側でも孤立かどうか再検証される） */
export async function cleanupOrphans(req: { keys?: string[]; songIds?: string[] }): Promise<{ deleted: string[] }> {
  const r = await adminFetch('/api/admin/cleanup-orphans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  })
  return r.json()
}

/** 合言葉が正しいかを、軽い書き込みなしに確認する（401 が返る経路を叩く） */
export async function checkToken(): Promise<boolean> {
  if (FIXTURES) return true
  const r = await fetch(`${API_BASE}/api/admin/object?key=__probe__`, {
    method: 'DELETE',
    headers: adminHeaders(),
  })
  // 2xx の時だけ「認証OK」とみなす（2026-11-28 是正: 旧実装は 401 以外＝OK で、
  // Worker/B2 障害時の 502 や経路違いの 404 でもログイン成功扱いになっていた）
  return r.ok
}

// ── コメント ──────────────────────────────────────────────────────────────
const AUTHOR_KEY = 'mp_comment_author_id'
const NAME_KEY = 'mp_comment_name'

/** 削除用の投稿者識別（端末ごとのID。ログインは団体名で個人識別が無いため） */
export function getCommentAuthorId(): string {
  let id = localStorage.getItem(AUTHOR_KEY) ?? ''
  if (!id) {
    id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12)
    localStorage.setItem(AUTHOR_KEY, id)
  }
  return id
}
export function getCommentName(): string { return localStorage.getItem(NAME_KEY) ?? '' }
export function setCommentName(name: string) { localStorage.setItem(NAME_KEY, name) }

// フィクスチャモードではメモリ内だけで投稿・削除を再現する
let fixtureComments: MpComment[] | null = null

export async function fetchComments(songId: string): Promise<MpComment[]> {
  if (FIXTURES && fixtureComments) return fixtureComments
  const sep = commentsUrl(songId).includes('?') ? '&' : '?'
  const r = await fetch(`${commentsUrl(songId)}${sep}v=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`コメントの取得に失敗 (HTTP ${r.status})`)
  const j = await r.json()
  const list: MpComment[] = Array.isArray(j?.comments) ? j.comments : []
  if (FIXTURES) fixtureComments = list
  return list
}

export async function postComment(songId: string, input: { trackId: string; time: number; name: string; text: string }): Promise<MpComment[]> {
  const authorId = getCommentAuthorId()
  if (FIXTURES) {
    const c: MpComment = {
      id: 'c' + Date.now().toString(36), trackId: input.trackId,
      time: Math.round(input.time * 1000) / 1000, name: input.name.trim(),
      text: input.text.trim(), authorId, createdAt: Date.now(),
    }
    fixtureComments = [...(fixtureComments ?? []), c]
    return fixtureComments
  }
  const r = await fetch(`${API_BASE}/api/song/${encodeURIComponent(songId)}/comments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, authorId }),
  })
  if (!r.ok) throw new Error(`コメントの投稿に失敗 (HTTP ${r.status})`)
  const j = await r.json()
  return Array.isArray(j?.comments) ? j.comments : []
}

export async function deleteComment(songId: string, commentId: string): Promise<MpComment[]> {
  if (FIXTURES) {
    fixtureComments = (fixtureComments ?? []).filter(c => c.id !== commentId)
    return fixtureComments
  }
  const token = getAdminToken()
  const r = await fetch(`${API_BASE}/api/song/${encodeURIComponent(songId)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ authorId: getCommentAuthorId() }),
  })
  if (r.status === 401) throw new Error('このコメントは削除できません')
  if (!r.ok) throw new Error(`コメントの削除に失敗 (HTTP ${r.status})`)
  const j = await r.json()
  return Array.isArray(j?.comments) ? j.comments : []
}

export async function updateComment(songId: string, commentId: string, input: { name: string; text: string }): Promise<MpComment[]> {
  if (FIXTURES) {
    fixtureComments = (fixtureComments ?? []).map(c => c.id === commentId
      ? { ...c, name: input.name.trim().slice(0, 40), text: input.text.trim(), updatedAt: Date.now() }
      : c)
    return fixtureComments
  }
  const token = getAdminToken()
  const r = await fetch(`${API_BASE}/api/song/${encodeURIComponent(songId)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ ...input, authorId: getCommentAuthorId() }),
  })
  if (r.status === 401) throw new Error('このコメントは修正できません')
  if (!r.ok) throw new Error(`コメントの修正に失敗 (HTTP ${r.status})`)
  const j = await r.json()
  return Array.isArray(j?.comments) ? j.comments : []
}
