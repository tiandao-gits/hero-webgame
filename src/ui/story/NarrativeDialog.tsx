import { motion, AnimatePresence } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { useGameStore } from '../../stores/gameStore'
import { getSceneImageUrl, getVoiceUrl } from '../../game/story/assetQueries'
import { useNarrativeNode } from './useNarrativeNode'

// introVoice 兜底超时：只在 audio 真正卡死（如 ended 事件未触发）时强制推进。
// 设为 60 秒以避免误触发——正常语音文件几秒内播完，60 秒足够覆盖长语音。
// 之前的 3 秒过短，会导致选择框"未播完语音也没点继续就弹出"。
const INTRO_VOICE_FALLBACK_TIMEOUT_MS = 60000
// 没有对应语音文件（或资源缺失）时，等待多少毫秒才允许弹出选择框 / 推进到下一段。
// 期间用户可手动点击"点击跳过 / 空格"立即推进。
const NO_VOICE_WAIT_TIMEOUT_MS = 60000
// dialogue 模式所有语音播完后，等待多少毫秒自动关闭剧情回到游戏界面
const AUTO_CLOSE_AFTER_PLAYED_MS = 5000

interface ResumeHandler {
  audio: HTMLAudioElement
  resume: () => void
}

export function NarrativeDialog() {
  const scene = useGameStore(s => s.narrativeScene)
  const resolveChoice = useGameStore(s => s.resolveNarrativeChoice)
  const audioQueueRef = useRef<HTMLAudioElement[]>([])
  const voiceFallbackTimerRef = useRef<number | null>(null)
  // 无语音时的等待定时器：voices 为空 或 url 缺失时启动
  const noVoiceWaitTimerRef = useRef<number | null>(null)
  // 跟踪上一次的 voices 引用，用于检测 voices 变化时重置 voiceIdx
  // 解决 React state 时序问题：useEffect B 和 useEffect C 同轮执行时，
  // useEffect C 看到旧的 voiceIdx，可能误触发 setAllVoicesPlayed(true)
  const prevVoicesRef = useRef<string[] | null>(null)
  // 跟踪 autoplay 被拒时注册的 resume 监听器。
  // 不显式清理会导致组件卸载 / 切换语音后，旧 audio 仍在下一次用户点击时被"幽灵复活"，
  // 与当前正在播放的语音重叠播放。
  const resumeHandlersRef = useRef<ResumeHandler[]>([])

  // 节点图派生：所有 scene 都通过显式 nodes 或 expandSceneToNodes 转为节点图。
  // nodeCtx.node 为 null 仅在兜底场景（scene.nodes 缺失）下出现，5 秒自动关闭。
  const nodeCtx = useNarrativeNode(scene)

  // 当前节点应播放的语音序列（节点图模式：来自 nodeCtx.voices）
  const voices = nodeCtx.voices

  // 当前播放的语音索引
  const [voiceIdx, setVoiceIdx] = useState(0)
  // 所有语音是否播完（或无语音）
  const [allVoicesPlayed, setAllVoicesPlayed] = useState(false)

  // 清理所有 autoplay resume 监听器：切换语音 / 卸载 / 手动推进时调用。
  // 同时暂停对应的 audio，避免旧语音被 resume 后继续播放。
  const clearResumeHandlers = () => {
    resumeHandlersRef.current.forEach(({ audio, resume }) => {
      window.removeEventListener('pointerdown', resume)
      window.removeEventListener('keydown', resume)
      audio.pause()
    })
    resumeHandlersRef.current = []
  }

  // scene 切换 或 节点图模式下 currentNodeId 变化时重置状态
  // 节点图模式：scene.id 不变（如 story_prologue），但 currentNodeId 从 intro → resp_xxx，
  // 此时需要重置 voiceIdx 和 allVoicesPlayed，否则新节点的 voices 不会从头播放。
  useEffect(() => {
    setVoiceIdx(0)
    setAllVoicesPlayed(false)

    // 清理无语音等待定时器
    if (noVoiceWaitTimerRef.current !== null) {
      window.clearTimeout(noVoiceWaitTimerRef.current)
      noVoiceWaitTimerRef.current = null
    }

    // 节点图模式：voices 为空（choice 节点 或 无 voices 的 dialogue 节点）
    // 立即标记播完以弹出选择框 / 显示继续按钮
    if (voices.length === 0) {
      setAllVoicesPlayed(true)
    }
  }, [scene?.id, scene?.currentNodeId, voices.length, nodeCtx.node])

  // 播放当前索引的语音；播完后自动推进到下一段
  useEffect(() => {
    // Bug A 修复：voices 变化时（scene 切换），如果 voiceIdx 是旧 scene 的残留值，
    // 重置为 0 并等待下一轮 useEffect 处理。
    // 这解决了 useEffect B 和 useEffect C 同轮执行时序问题：
    // useEffect B 调用 setVoiceIdx(0) 但 React state 更新异步未生效，
    // useEffect C 看到旧 voiceIdx（非 0），误触发 setAllVoicesPlayed(true)。
    const prevVoices = prevVoicesRef.current
    prevVoicesRef.current = voices
    if (prevVoices !== voices && voiceIdx !== 0) {
      setVoiceIdx(0)
      return // 等下一轮 useEffect 处理（voiceIdx 已重置为 0）
    }

    // 清理上一段语音、兜底定时器和 autoplay resume 监听器
    audioQueueRef.current.forEach(a => { a.pause(); a.currentTime = 0 })
    audioQueueRef.current = []
    if (voiceFallbackTimerRef.current !== null) {
      window.clearTimeout(voiceFallbackTimerRef.current)
      voiceFallbackTimerRef.current = null
    }
    clearResumeHandlers()

    // ★ Bug 修复：原条件 `if (voiceIdx >= voices.length)` 对空数组同样成立（0 >= 0），
    // 导致无语音场景一挂载就立即 setAllVoicesPlayed(true)，60 秒等待机制成为死代码。
    // 此处先排除空数组（由 scene-switch effect 的 60 秒定时器负责），
    // 再判断索引越界 → 所有语音已播完。
    if (voices.length === 0) return
    if (voiceIdx >= voices.length) {
      setAllVoicesPlayed(true)
      return
    }

    const url = getVoiceUrl(voices[voiceIdx])
    if (!url) {
      // 资源缺失：启动 60 秒等待，期间用户可手动点击推进
      noVoiceWaitTimerRef.current = window.setTimeout(() => {
        setVoiceIdx(idx => idx + 1)
        noVoiceWaitTimerRef.current = null
      }, NO_VOICE_WAIT_TIMEOUT_MS)
      return
    }

    const audio = new Audio(url)
    audio.volume = 0.8
    audioQueueRef.current = [audio]
    let disposed = false

    // 兜底：60 秒后强制推进，防止 ended 事件不触发
    voiceFallbackTimerRef.current = window.setTimeout(() => {
      setVoiceIdx(idx => idx + 1)
    }, INTRO_VOICE_FALLBACK_TIMEOUT_MS)

    const handleEnded = () => {
      if (disposed) return
      setVoiceIdx(idx => idx + 1)
    }
    const handleError = () => {
      if (disposed) return
      setVoiceIdx(idx => idx + 1)
    }
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    audio.play().catch(() => {
      // play() 的 Promise 可能在场景关闭、组件卸载之后才 reject。
      // 此时禁止再注册全局恢复监听器，否则玩家在开始页的下一次点击会复活旧结局语音。
      if (disposed) {
        audio.pause()
        audio.currentTime = 0
        return
      }
      // autoplay policy 拒绝：监听下一次用户交互重试。
      // 必须把 resume 监听器注册到 ref 中，组件卸载 / 切换语音 / 手动推进时
      // 通过 clearResumeHandlers 统一清理，否则旧 audio 会在下次用户点击时
      // "幽灵复活"与当前语音重叠播放。
      const resume = () => {
        if (disposed) return
        audio.play().catch(() => undefined)
        window.removeEventListener('pointerdown', resume)
        window.removeEventListener('keydown', resume)
        resumeHandlersRef.current = resumeHandlersRef.current.filter(h => h.resume !== resume)
      }
      window.addEventListener('pointerdown', resume)
      window.addEventListener('keydown', resume)
      resumeHandlersRef.current.push({ audio, resume })
    })

    return () => {
      disposed = true
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
      audioQueueRef.current.forEach(a => { a.pause(); a.currentTime = 0 })
      audioQueueRef.current = []
      if (voiceFallbackTimerRef.current !== null) {
        window.clearTimeout(voiceFallbackTimerRef.current)
        voiceFallbackTimerRef.current = null
      }
      if (noVoiceWaitTimerRef.current !== null) {
        window.clearTimeout(noVoiceWaitTimerRef.current)
        noVoiceWaitTimerRef.current = null
      }
      clearResumeHandlers()
    }
  }, [voiceIdx, voices])

  // 是否为选项弹出框模式（节点图模式：currentNode.type === 'choice'）
  const isChoicePopup = nodeCtx.isChoicePopup
  // 选项弹出框显示条件：所有语音播完 + choice 模式
  const showChoicePopup = !!scene && allVoicesPlayed && isChoicePopup
  // dialogue 模式且所有语音播完 → 显示"继续"按钮
  const showContinueButton = !!scene && allVoicesPlayed && !isChoicePopup
  // 是否还有语音在播
  const isPlayingVoice = voiceIdx < voices.length

  // 空格/回车键继续（视觉小说行业标准）
  // 必须在 `if (!scene) return null` 之前，保证 hooks 调用顺序稳定
  useEffect(() => {
    if (!scene) return
    const handler = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return
      // 输入框聚焦时不拦截
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      // 选项弹出框显示时，空格不切换（必须用鼠标选）
      if (showChoicePopup) return
      e.preventDefault()
      handleAdvance()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [scene?.id, scene?.currentNodeId, voiceIdx, voices.length, allVoicesPlayed, showChoicePopup])

  // 没有下一个内容时（dialogue 模式 + 所有语音播完），5 秒后自动关闭剧情回游戏界面
  // 用户点击继续可以立即关闭，cleanup 会取消定时器
  useEffect(() => {
    if (!scene) return
    if (!allVoicesPlayed) return
    if (isChoicePopup) return // choice 模式必须用户选择，不自动关闭
    const timer = window.setTimeout(() => {
      resolveChoice('dialogue_continue')
    }, AUTO_CLOSE_AFTER_PLAYED_MS)
    return () => window.clearTimeout(timer)
  }, [scene?.id, scene?.currentNodeId, allVoicesPlayed, isChoicePopup, resolveChoice])

  if (!scene) return null

  // 节点图模式：isDialogue 基于 currentNode.type
  const isDialogue = nodeCtx.node ? (nodeCtx.node.type === 'dialogue') : true
  const backgroundUrl = getSceneImageUrl(scene.bgImage)
  // 字幕文本：节点图模式用 nodeCtx.subtitle
  const subtitleText = nodeCtx.subtitle
  // 说话人：节点图模式下 dialogue 节点可覆盖 scene.speaker
  const speakerText = nodeCtx.node?.type === 'dialogue' && nodeCtx.speaker
    ? nodeCtx.speaker
    : scene.speaker
  // 选项列表：节点图模式用 nodeCtx.edges
  const choiceList = nodeCtx.edges ?? []

  // 推进到下一段内容：
  // - 还有语音在播 → 中断当前语音 + 跳到下一段语音
  // - 无语音等待中（voices 空 或 url 缺失，60 秒未到）→ 立即结束等待，弹出选择框 / 显示继续
  // - 所有语音已播完 + choice 模式 → 弹出选择框（自动，无需手动）
  // - 所有语音已播完 + dialogue 模式 → 触发"继续"（关闭场景或进入回应）
  const handleAdvance = () => {
    if (isPlayingVoice) {
      // 中断当前语音，直接跳过整个对话节点（不再逐段推进语音）
      audioQueueRef.current.forEach(a => { a.pause(); a.currentTime = 0 })
      audioQueueRef.current = []
      if (voiceFallbackTimerRef.current !== null) {
        window.clearTimeout(voiceFallbackTimerRef.current)
        voiceFallbackTimerRef.current = null
      }
      if (noVoiceWaitTimerRef.current !== null) {
        window.clearTimeout(noVoiceWaitTimerRef.current)
        noVoiceWaitTimerRef.current = null
      }
      clearResumeHandlers()
      // 直接跳过整个对话：dialogue 模式关闭场景，choice 模式弹出选择框
      if (isDialogue) {
        choose('dialogue_continue')
      } else {
        setAllVoicesPlayed(true)
      }
      return
    }
    // 无语音等待中：用户主动点击 → 立即结束等待
    // - dialogue 模式：直接关闭剧情（与有语音播完后点击"继续"行为一致）
    // - choice 模式：标记语音播完，下一帧自动弹出选择框
    if (!allVoicesPlayed) {
      if (noVoiceWaitTimerRef.current !== null) {
        window.clearTimeout(noVoiceWaitTimerRef.current)
        noVoiceWaitTimerRef.current = null
      }
      if (isDialogue) {
        choose('dialogue_continue')
      } else {
        setAllVoicesPlayed(true)
      }
      return
    }
    // 所有语音播完：dialogue 模式触发 continue；choice 模式自动弹出（无需操作）
    if (showContinueButton && isDialogue) {
      choose('dialogue_continue')
    }
  }

  const choose = (choiceId: string) => {
    // 节点图模式：edges 没有 response 字段；resp 节点会播放完整回应语音序列
    // （playbackSequences[sceneId.choiceId] 的 s1/s2/... 都会按序播放）
    // 不在 choose() 中播放 choice.voice 单段——避免与 resp 节点的语音重叠
    audioQueueRef.current.forEach(a => { a.pause(); a.currentTime = 0 })
    audioQueueRef.current = []
    if (voiceFallbackTimerRef.current !== null) {
      window.clearTimeout(voiceFallbackTimerRef.current)
      voiceFallbackTimerRef.current = null
    }
    if (noVoiceWaitTimerRef.current !== null) {
      window.clearTimeout(noVoiceWaitTimerRef.current)
      noVoiceWaitTimerRef.current = null
    }
    clearResumeHandlers()
    resolveChoice(choiceId)
  }

  return (
    <div className="fixed inset-0 z-[260] bg-black overflow-hidden">
      {/* 全屏背景图，不透明，object-cover 兼容横竖屏 */}
      {backgroundUrl && (
        <img
          src={backgroundUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
      )}
      {/* 暗角蒙层：底部更暗以凸显对话框，顶部稍暗保证标题可读 */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/30 pointer-events-none" />

      {/* 底部对话框：固定高度仅容纳说话人栏 + 字幕 + 跳过提示 */}
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="absolute bottom-0 left-0 right-0
                   h-[7rem] min-h-[6rem]
                   [@media(orientation:portrait)]:h-[8.5rem]
                   bg-black/55 backdrop-blur-md
                   border-t-2 border-medieval-gold/50
                   px-8 py-2 flex flex-col"
      >
        {/* 说话人栏：精简，无 mandatory 标签 */}
        <div className="flex items-baseline gap-2 mb-2">
          <div className="text-medieval-gold font-medieval text-base truncate">{speakerText}</div>
          <div className="text-medieval-parchment/50 text-[10px] truncate">{scene.title}</div>
        </div>

        {/* 字幕文本区：整段一次性显示（保留 \n 作为段内换行），点击继续可中断语音 */}
        <div
          className="flex-1 text-medieval-parchment leading-6 text-sm overflow-y-auto
                     [@media(max-width:640px)]:text-xs
                     cursor-pointer select-none pr-2"
          onClick={handleAdvance}
        >
          <motion.div
            key={`${scene.id}_${scene.currentNodeId ?? ''}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="whitespace-pre-line"
          >
            {subtitleText}
          </motion.div>
        </div>

        {/* 提示：内联在文本区下方，右对齐，与对话内容底部对齐、间距小 */}
        {showChoicePopup ? (
          <div className="flex justify-end items-center text-medieval-gold/70 text-xs pointer-events-none pt-1">
            <span className="animate-pulse">请选择上方选项</span>
          </div>
        ) : (
          <div
            className="flex justify-end items-center gap-1.5 text-medieval-gold/70 text-xs cursor-pointer hover:text-medieval-gold transition-colors pt-1"
            onClick={handleAdvance}
          >
            {isPlayingVoice ? '跳过' : '继续'}
            <span className="animate-pulse">▼</span>
          </div>
        )}
      </motion.div>

      {/* 选项弹出框：精美小型居中显示 + 全屏蒙层（不能关闭，必须选择） */}
      <AnimatePresence>
        {showChoicePopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            // 全屏蒙层：拦截所有点击，强制用户在弹出框内做选择
            className="absolute inset-0 z-20 bg-black/50 backdrop-blur-sm flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: -10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -10 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              className="w-[90vw] max-w-[560px]
                         max-h-[70vh] overflow-y-auto
                         bg-stone-950/90 backdrop-blur-lg
                         border-2 border-medieval-gold/70
                         rounded-2xl shadow-2xl
                         px-6 py-5"
            >
              {/* 弹出框标题 */}
              <div className="flex items-center gap-2 mb-4 pb-3 border-b border-medieval-gold/30">
                <span className="text-medieval-gold text-xl">⚔</span>
                <span className="text-medieval-gold font-medieval text-lg">请做出抉择</span>
              </div>

              {/* 选项列表：垂直排列，按钮宽且清晰 */}
              <div className="flex flex-col gap-2.5">
                {choiceList.map(choice => (
                  <motion.button
                    key={choice.id}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => choose(choice.id)}
                    className="group text-left rounded-lg border border-medieval-gold/40 bg-stone-900/70 hover:bg-medieval-gold/20 hover:border-medieval-gold px-4 py-3 transition-all"
                  >
                    <div className="text-medieval-gold font-bold group-hover:text-yellow-300">{choice.label}</div>
                    <div className="text-xs text-medieval-parchment/65 mt-1 leading-5">{choice.description}</div>
                  </motion.button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
