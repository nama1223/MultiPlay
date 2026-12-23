import { useEffect, useState } from 'react'
import type { MpComment } from '../multiplay/types'
import { getCommentAuthorId, getCommentName, setCommentName } from '../multiplay/api'
import { formatTime } from '../utils/timeFormat'

interface TrackDef { id: string; name: string }

interface Props {
  tracks: TrackDef[]
  comments: MpComment[]
  currentTime: number
  isAdmin: boolean
  error: string
  selectedId: string | null
  onPost: (input: { trackId: string; time: number; name: string; text: string }) => Promise<void>
  onUpdate: (commentId: string, input: { name: string; text: string }) => Promise<void>
  onDelete: (commentId: string) => void
  onJump: (comment: MpComment) => void
}

/** コメント修正フォーム（ポップアップと一覧で共用） */
export function CommentEditForm({ comment, onSave, onCancel }: {
  comment: MpComment
  onSave: (input: { name: string; text: string }) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(comment.name)
  const [text, setText] = useState(comment.text)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (!text.trim() || saving) return
    setSaving(true)
    try { await onSave({ name, text }) } catch { /* エラーはパネル上部に表示される */ } finally { setSaving(false) }
  }
  return (
    <div className="mp-comment-edit" onClick={e => e.stopPropagation()}>
      <input
        className="mp-input mp-comment-name"
        value={name}
        onChange={e => setName(e.target.value)}
        placeholder="名前（空欄可）"
        maxLength={40}
        aria-label="名前（空欄可）"
      />
      <textarea
        className="mp-input mp-comment-text"
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="コメントを書く"
        maxLength={500}
        rows={2}
        aria-label="コメント本文"
        autoFocus
      />
      <div className="mp-comment-edit-btns">
        <button className="mp-btn primary" onClick={save} disabled={!text.trim() || saving}>
          {saving ? '保存中…' : '保存'}
        </button>
        <button className="mp-btn" onClick={onCancel} disabled={saving}>キャンセル</button>
      </div>
    </div>
  )
}

/**
 * コメントモードの下部パネル。
 * 投稿位置は再生位置に追随する（再生位置をいじると投稿位置も動く）。
 * 一覧は時系列（曲内の位置順）で、タップでその位置へジャンプする。
 */
export function CommentPanel({ tracks, comments, currentTime, isAdmin, error, selectedId, onPost, onUpdate, onDelete, onJump }: Props) {
  const [trackId, setTrackId] = useState('')
  const [name, setName] = useState(() => getCommentName())
  const [text, setText] = useState('')
  const [posting, setPosting] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const authorId = getCommentAuthorId()
  const trackName = (id: string) => tracks.find(t => t.id === id)?.name ?? id

  useEffect(() => {
    if (!tracks.some(t => t.id === trackId)) setTrackId(tracks[0]?.id ?? '')
  }, [tracks, trackId])

  const submit = async () => {
    if (!trackId || !text.trim() || posting) return
    setPosting(true)
    try {
      await onPost({ trackId, time: currentTime, name, text })
      setCommentName(name)
      setText('')
    } catch { /* エラーはパネル上部に表示される */ } finally {
      setPosting(false)
    }
  }

  return (
    <div className="mp-comments">
      <div className="mp-comments-title">💬 コメント</div>
      {error && <div className="mp-comments-error">{error}</div>}
      <div className="mp-comment-form">
        <div className="mp-comment-form-row">
          <span className="mp-comment-pos" title="投稿位置は再生位置に追随します">
            {formatTime(currentTime)}
          </span>
          <select
            className="mp-input mp-comment-track"
            value={trackId}
            onChange={e => setTrackId(e.target.value)}
            aria-label="トラック"
          >
            {tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <input
            className="mp-input mp-comment-name"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="名前（空欄可）"
            maxLength={40}
            aria-label="名前（空欄可）"
          />
        </div>
        <div className="mp-comment-form-row">
          <textarea
            className="mp-input mp-comment-text"
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="コメントを書く"
            maxLength={500}
            rows={2}
            aria-label="コメント本文"
          />
          <button
            className="mp-btn primary mp-comment-submit"
            onClick={submit}
            disabled={!trackId || !text.trim() || posting}
          >
            {posting ? '送信中…' : '送信'}
          </button>
        </div>
        <div className="mp-comment-note">
          投稿位置は再生位置に追随します。再生位置を動かしてから送信してください。
        </div>
      </div>

      <div className="mp-comment-list">
        {comments.length === 0 && (
          <div className="mp-comment-empty">まだコメントはありません</div>
        )}
        {comments.map(c => (
          <div
            key={c.id}
            className={`mp-comment-item${c.id === selectedId ? ' selected' : ''}`}
            onClick={() => onJump(c)}
          >
            <span className="mp-comment-item-time">{formatTime(c.time)}</span>
            <span className="mp-comment-item-track">{trackName(c.trackId)}</span>
            <span className="mp-comment-item-body">
              {c.name && <span className="mp-comment-item-name">{c.name}：</span>}
              {c.text}
              {c.updatedAt && <span className="mp-comment-edited">（修正済み）</span>}
              {editingId === c.id && (
                <CommentEditForm
                  comment={c}
                  onSave={async input => { await onUpdate(c.id, input); setEditingId(null) }}
                  onCancel={() => setEditingId(null)}
                />
              )}
            </span>
            {(c.authorId === authorId || isAdmin) && editingId !== c.id && (
              <button
                className="mp-btn tiny mp-comment-edit-btn"
                onClick={e => { e.stopPropagation(); setEditingId(c.id) }}
              >
                修正
              </button>
            )}
            {(c.authorId === authorId || isAdmin) && (
              <button
                className="mp-btn tiny danger mp-comment-delete"
                onClick={e => {
                  e.stopPropagation()
                  if (window.confirm('このコメントを削除しますか？')) onDelete(c.id)
                }}
              >
                削除
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
