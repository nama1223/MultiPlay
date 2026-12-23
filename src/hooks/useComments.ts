import { useCallback, useEffect, useRef, useState } from 'react'
import type { MpComment } from '../multiplay/types'
import { deleteComment, fetchComments, postComment, updateComment } from '../multiplay/api'
import { FIXTURES } from '../config'
import { nextPollDelayMs } from './useSectionSync'

/**
 * コメントの取得・投稿・削除。
 * 他端末の投稿は既存の適応型ポーリング（60秒→最大5分）に乗せて取り込む。
 * 自分の投稿・削除はサーバー応答の一覧で即座に画面へ反映する。
 */
export function useComments(songId: string | null, active: boolean) {
  const [comments, setComments] = useState<MpComment[]>([])
  const [error, setError] = useState('')
  const jsonRef = useRef('')

  const apply = useCallback((list: MpComment[]) => {
    const sorted = [...list].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt)
    jsonRef.current = JSON.stringify(sorted)
    setComments(sorted)
  }, [])

  // 曲が変わったら読み直す
  useEffect(() => {
    setComments([])
    jsonRef.current = ''
    setError('')
    if (!songId) return
    let cancelled = false
    fetchComments(songId)
      .then(list => { if (!cancelled) apply(list) })
      .catch(() => { /* 取得失敗時は空のまま（次回ポーリングで再試行） */ })
    return () => { cancelled = true }
  }, [songId, apply])

  // ポーリング（再生・コメントモードで有効な間だけ）
  useEffect(() => {
    if (!songId || !active || FIXTURES) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let unchanged = 0

    const check = async (): Promise<boolean> => {
      try {
        const list = await fetchComments(songId)
        if (cancelled) return false
        const sorted = [...list].sort((a, b) => a.time - b.time || a.createdAt - b.createdAt)
        if (JSON.stringify(sorted) === jsonRef.current) return false
        apply(sorted)
        return true
      } catch { return false }
    }
    const schedule = () => {
      if (cancelled || document.visibilityState !== 'visible') return
      timer = setTimeout(async () => {
        timer = null
        const changed = await check()
        unchanged = changed ? 0 : unchanged + 1
        schedule()
      }, nextPollDelayMs(unchanged))
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (timer) { clearTimeout(timer); timer = null }
        return
      }
      if (timer) { clearTimeout(timer); timer = null }
      unchanged = 0
      ;(async () => {
        const changed = await check()
        unchanged = changed ? 0 : 1
        schedule()
      })()
    }
    document.addEventListener('visibilitychange', onVisibility)
    schedule()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [songId, active, apply])

  const post = useCallback(async (input: { trackId: string; time: number; name: string; text: string }) => {
    if (!songId) return
    setError('')
    try {
      apply(await postComment(songId, input))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'コメントの投稿に失敗しました')
      throw e
    }
  }, [songId, apply])

  const remove = useCallback(async (commentId: string) => {
    if (!songId) return
    setError('')
    try {
      apply(await deleteComment(songId, commentId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'コメントの削除に失敗しました')
    }
  }, [songId, apply])

  const update = useCallback(async (commentId: string, input: { name: string; text: string }) => {
    if (!songId) return
    setError('')
    try {
      apply(await updateComment(songId, commentId, input))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'コメントの修正に失敗しました')
      throw e
    }
  }, [songId, apply])

  return { comments, commentError: error, post, remove, update }
}
