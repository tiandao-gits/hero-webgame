import { getSfxUrl } from '../story/assetQueries'

// 优先播放资源清单中的外部音效；资源尚未补齐时回退到 Web Audio 程序音。

export type SoundType =
  | 'move'        // 英雄移动
  | 'attack'      // 攻击
  | 'heroDeath'   // 英雄阵亡
  | 'victory'     // 战争胜利
  | 'defeat'      // 战争失败
  | 'castleCapture' // 城堡被占领
  | 'click'       // 点击
  | 'hover'       // 鼠标悬停反馈
  | 'battleMiss'  // 攻击未命中/被闪避
  | 'levelUp'     // 升级
  | 'recruit'     // 招募/归顺
  | 'questNew'
  | 'questComplete'
  | 'shardCollect'
  | 'swordReforge'
  | 'warDeclare'
  | 'attackCritical'
  | 'castleBuild'
  | 'diplomacySuccess'
  | 'goldGain'

class AudioManagerClass {
  private audioContext: AudioContext | null = null
  private enabled = true

  // 懒加载 AudioContext（需用户交互后才能创建）
  private getContext(): AudioContext | null {
    if (!this.enabled) return null
    if (typeof window === 'undefined') return null
    if (!this.audioContext) {
      try {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext
        if (!Ctor) return null
        this.audioContext = new Ctor()
      } catch {
        return null
      }
    }
    // 浏览器可能挂起 context，尝试恢复
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch(() => {})
    }
    return this.audioContext
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  isEnabled() {
    return this.enabled
  }

  private playExternal(type: SoundType): boolean {
    if (!this.enabled || typeof Audio === 'undefined') return false
    const keys: Partial<Record<SoundType, string>> = {
      click: 'click', hover: 'hover', attack: 'battle_hit', battleMiss: 'battle_miss',
      levelUp: 'level_up', recruit: 'hero_recruit',
      questNew: 'quest_new', questComplete: 'quest_complete', shardCollect: 'shard_collect',
      swordReforge: 'sword_reforge', warDeclare: 'war_declare',
      attackCritical: 'battle_critical', castleBuild: 'castle_build',
      diplomacySuccess: 'diplomacy_success', goldGain: 'gold_gain'
    }
    const url = getSfxUrl(keys[type])
    if (!url) return false
    const audio = new Audio(url)
    // hover 音效太密集，单独降低音量
    audio.volume = type === 'hover' ? 0.35 : 0.65
    audio.play().catch(() => undefined)
    return true
  }

  // 生成一个简单的振荡器音
  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.2,
    startTime = 0
  ) {
    const ctx = this.getContext()
    if (!ctx) return

    const t0 = ctx.currentTime + startTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(freq, t0)
    gain.gain.setValueAtTime(0, t0)
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)

    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + duration)
  }

  // 生成频率扫描音（从 startFreq 到 endFreq）
  private playSweep(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.2,
    startTime = 0
  ) {
    const ctx = this.getContext()
    if (!ctx) return

    const t0 = ctx.currentTime + startTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = type
    osc.frequency.setValueAtTime(startFreq, t0)
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t0 + duration)
    gain.gain.setValueAtTime(0, t0)
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)

    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + duration)
  }

  // 生成噪声（用于打击感）
  private playNoise(duration: number, volume = 0.15, startTime = 0) {
    const ctx = this.getContext()
    if (!ctx) return

    const t0 = ctx.currentTime + startTime
    const bufferSize = Math.floor(ctx.sampleRate * duration)
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize)
    }
    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(volume, t0)

    noise.connect(gain)
    gain.connect(ctx.destination)
    noise.start(t0)
    noise.stop(t0 + duration)
  }

  // 播放指定类型音效
  play(type: SoundType) {
    // hover 音效已彻底移除（用户反馈"很难听"），即使有残留调用也不发声
    if (type === 'hover') return
    if (this.playExternal(type)) return
    switch (type) {
      case 'move':
        // 短促的脚步声
        this.playTone(220, 0.08, 'triangle', 0.1)
        this.playTone(180, 0.08, 'triangle', 0.08, 0.04)
        break
      case 'click':
        this.playTone(600, 0.05, 'square', 0.08)
        break
      case 'battleMiss':
        // 未命中：空气声 + 短促下行
        this.playNoise(0.08, 0.06)
        this.playSweep(600, 300, 0.12, 'sine', 0.08)
        break
      case 'attack':
        // 攻击：噪声 + 低频
        this.playNoise(0.15, 0.2)
        this.playSweep(400, 80, 0.2, 'sawtooth', 0.15)
        break
      case 'heroDeath':
        // 阵亡：下行哀鸣
        this.playSweep(440, 110, 0.8, 'sine', 0.25)
        this.playSweep(330, 80, 0.8, 'triangle', 0.15, 0.1)
        break
      case 'victory':
        // 胜利：上行号角
        this.playTone(523, 0.15, 'triangle', 0.2, 0)
        this.playTone(659, 0.15, 'triangle', 0.2, 0.15)
        this.playTone(784, 0.3, 'triangle', 0.25, 0.3)
        this.playTone(1047, 0.4, 'triangle', 0.25, 0.45)
        break
      case 'defeat':
        // 失败：下行
        this.playTone(392, 0.25, 'sine', 0.2, 0)
        this.playTone(330, 0.25, 'sine', 0.2, 0.25)
        this.playTone(262, 0.5, 'sine', 0.25, 0.5)
        break
      case 'castleCapture':
        // 城堡占领：号角 + 鼓点
        this.playTone(330, 0.2, 'sawtooth', 0.18, 0)
        this.playTone(440, 0.2, 'sawtooth', 0.18, 0.2)
        this.playTone(523, 0.4, 'sawtooth', 0.2, 0.4)
        this.playNoise(0.1, 0.15, 0)
        this.playNoise(0.1, 0.15, 0.2)
        this.playNoise(0.1, 0.15, 0.4)
        break
      case 'levelUp':
        // 升级：明亮上行
        this.playTone(523, 0.1, 'sine', 0.2, 0)
        this.playTone(659, 0.1, 'sine', 0.2, 0.1)
        this.playTone(784, 0.1, 'sine', 0.2, 0.2)
        this.playTone(1047, 0.25, 'sine', 0.25, 0.3)
        break
      case 'recruit':
        // 招募归顺：温和的和弦
        this.playTone(440, 0.2, 'triangle', 0.15, 0)
        this.playTone(554, 0.2, 'triangle', 0.15, 0.05)
        this.playTone(659, 0.3, 'triangle', 0.18, 0.1)
        break
      case 'questNew':
      case 'questComplete':
      case 'shardCollect':
      case 'swordReforge':
      case 'warDeclare':
      case 'attackCritical':
      case 'castleBuild':
      case 'diplomacySuccess':
      case 'goldGain':
        this.playTone(784, 0.18, 'triangle', 0.18)
        this.playTone(1047, 0.28, 'sine', 0.2, 0.15)
        break
    }
  }
}

export const AudioManager = new AudioManagerClass()
