import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { getBgmUrl } from '../../game/story/assetQueries'
import { useBattleStore } from '../../stores/battleStore'
import { useGameStore } from '../../stores/gameStore'

export function GameAudio() {
  const location = useLocation()
  // 同时获取 narrativeScene 是否存在，避免 scene.bgm 未设置时误回退到 map BGM
  const narrativeScene = useGameStore(state => state.narrativeScene)
  const sceneBgm = narrativeScene?.bgm ?? null
  const battleUnits = useBattleStore(state => state.units)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const emperorBattle = battleUnits.some(unit => unit.isBoss && unit.unitType === 'BossEmperorSoul')
  const bossBattle = battleUnits.some(unit => unit.isBoss)
  // BGM key 优先级：
  //   1. 剧情场景出现时只播 scene.bgm（即使未设置也不回退到 map，避免地图 BGM 干扰剧情氛围）
  //   2. 主菜单不播放 BGM（用户反馈"太不舒服了"）
  //   3. 战斗场景根据 boss 类型选择
  //   4. 其他场景默认 map BGM
  const bgmKey = narrativeScene
    ? sceneBgm
    : (location.pathname === '/'
        ? null
        : location.pathname === '/battle'
          ? emperorBattle ? 'battle_emperor' : bossBattle ? 'battle_boss' : 'battle_normal'
          : 'map')
  const url = bgmKey ? getBgmUrl(bgmKey) : null

  useEffect(() => {
    // 复用 audio 元素：首次创建，后续只改 src，避免重建触发 autoplay policy 重新检查
    if (!audioRef.current) {
      const audio = new Audio()
      audio.loop = true
      audio.volume = 0.32
      audioRef.current = audio
    }
    const audio = audioRef.current

    // 无 BGM（主菜单或资源缺失）：暂停保留 currentTime，便于恢复时无缝衔接
    if (!url) {
      audio.pause()
      return
    }

    // 仅当 src 真正变化时才切换并 load，相同 bgmKey 跨 scene 不打断 BGM（保护旁白期间连续播放）
    if (audio.src !== url) {
      audio.src = url
      audio.load()
    }

    // 已经在播放：说明是相同 BGM 跨 scene 切换，不打断
    if (!audio.paused) return

    // 尝试立即播放（用户进入剧情通常是手势触发，autoplay 应被允许）
    const tryPlay = () => {
      audio.play().catch(() => undefined)
    }
    tryPlay()

    // autoplay policy 失败时，监听下一次任意用户交互恢复播放
    // 比 once: true pointerdown 更稳健：用户切台词按空格也能恢复 BGM
    const resumeOnInteraction = () => {
      tryPlay()
      window.removeEventListener('pointerdown', resumeOnInteraction)
      window.removeEventListener('keydown', resumeOnInteraction)
    }
    if (audio.paused) {
      window.addEventListener('pointerdown', resumeOnInteraction, { passive: true })
      window.addEventListener('keydown', resumeOnInteraction, { passive: true })
    }

    return () => {
      window.removeEventListener('pointerdown', resumeOnInteraction)
      window.removeEventListener('keydown', resumeOnInteraction)
    }
  }, [bgmKey, url])

  // 组件卸载时清理 audio 元素
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current = null
      }
    }
  }, [])

  return null
}
