# Debug: narrative-response-voice-overlap

## 症状

剧情界面点击选择对话框后：
- **期望**：选择内容（response）作为对话输出 + response 语音播完后才出现下一个内容
- **实际**：选了之后输出了语音，还在播放时下一个内容已经输出

## 复现路径

1. 进入剧情场景（如 story_prologue）的 choice 模式
2. 等待语音播完，弹出选择框
3. 点击任意选项（如 "接受使命，领兵出征"）
4. observe：response 场景出现，responseVoice 播放
5. bug：responseVoice 还在播放时，下一个内容（关闭剧情回游戏 / 下一个场景）已经出现

## 假设

| ID | 假设 | 验证方式 | 状态 |
|----|------|----------|------|
| A | choose() 中创建的选项 audio 未加入 audioQueueRef，cleanup 无法暂停 | 插桩 choose() 中 audio 的创建/播放/ended/error 事件 | **已确认**（次要 bug） |
| B | choice.voice 与 choice.responseVoice 是同一文件，两个 audio 重叠播放 | 插桩记录 voiceId 和 voices 数组 | **已确认**（次要 bug） |
| C | allVoicesPlayed 状态在 response 场景切换时残留为 true，5 秒自动关闭 useEffect 提前启动 | 插桩记录 allVoicesPlayed 和 5 秒定时器启动/取消 | **已确认**（主要 bug，根因不同：useEffect 时序问题） |
| D | responseVoice 加载失败，audio 'error' 事件触发 setVoiceIdx(idx+1) | 插桩 audio 的 error 事件 | 已排除（无 error 事件） |
| E | 选项 audio 'ended' 事件影响其他 audio | 插桩记录所有 audio 的 ended/error 事件 | 已排除（ended 事件正常） |

## 调试步骤

### Step 1: 插桩日志 ✅

在 NarrativeDialog.tsx 添加以下插桩点（不修改业务逻辑）：
- `__dbg` helper（fetch 上报到 Debug Server）
- A:choose-* - choose() 入口、audio 创建、play、ended/error、resolveChoice
- B:scene-switch-* - scene 切换 useEffect 启动、60s 定时器
- C:voice-effect-* - 语音播放 useEffect 入口、url 检查、audio 创建、ended/error、cleanup
- D:auto-close-* - 5 秒自动关闭 useEffect 启动/取消/触发
- E:advance-* - handleAdvance 各分支

### Step 2: 收集运行时证据 ✅

用户已复现，日志收集到 `.dbg\trae-debug-log-narrative-response-voice-overlap.ndjson`（41 条事件）。

### Step 3: 分析证据确认假设 ✅

按时间戳重排关键事件（ts=828542-833558，单位 ms）：

| # | ts | 事件 | 说明 |
|---|------|------|------|
| #24 | 828542 | scene 切换到 `story_prologue_response` | voices=["scenes/sc0_prologue_ready"], useEffect B 调用 setVoiceIdx(0) |
| #25 | 828543 | useEffect C 运行 | voiceIdx=**1**（旧值！useEffect B 的 setVoiceIdx(0) 还没生效） |
| #26 | 828544 | `voiceIdx >= voices.length` → `setAllVoicesPlayed(true)` | **❌ 错误触发：语音还没播** |
| #27 | 828544 | auto-close 5s timer **STARTED** | 错误启动 |
| #28 | 828562 | voice-effect 重新运行 voiceIdx=0 | 此时才开始真正播放语音 |
| #30 | 831988 | audio ended（3.4s 后） | 语音播完 |
| #34 | 833558 | auto-close 5s timer **FIRED** | 5s 计时从 #27 起算，不是从 #30 起算 |

**确认根因（假设 C，修正版）**：

useEffect B（scene 切换，deps `[scene?.id, voices.length]`）和 useEffect C（语音播放，deps `[voiceIdx, voices]`）在同一轮 render 后执行。React state 更新是异步的，useEffect B 调用 `setVoiceIdx(0)` 但还没生效，useEffect C 看到旧的 `voiceIdx=1`（来自前一个 scene 的用户中断），进入 `voiceIdx >= voices.length` 分支（1 >= 1），错误调用 `setAllVoicesPlayed(true)`。这触发 useEffect D（auto-close）启动 5s 定时器。5s 后定时器触发，调用 `dialogue_continue`，scene=null，但 responseVoice 可能在 3.4s 就播完了——用户感知"语音还在播/刚播完就关闭"。

**确认次要 bug（假设 A+B）**：

choose() 中 `choice.voice == choice.responseVoice == "scenes/sc0_prologue_ready"`（同一文件，见日志 #19）。choose() 立即播放 choice.voice + 立即调用 resolveChoice()，scene 切换到 _response 后又播放 responseVoice。两个相同文件 audio 同时播放，产生重叠。且 choose() 创建的 audio 不在 audioQueueRef 中，无法被 cleanup 暂停（孤儿 audio）。

### Step 4: 最小修复 ✅

**Bug A 修复（主要）**：在 useEffect C 开头添加 voices 变化检测：

```typescript
const prevVoices = prevVoicesRef.current
prevVoicesRef.current = voices
if (prevVoices !== voices && voiceIdx !== 0) {
  setVoiceIdx(0)
  return // 等下一轮 useEffect 处理（voiceIdx 已重置为 0）
}
```

原理：voices 变化（scene 切换）+ voiceIdx 是旧 scene 残留（非 0）→ 重置为 0 并跳过本轮 useEffect。setVoiceIdx(0) 触发 re-render，下一轮 useEffect C 看到 voiceIdx=0 且 prevVoicesRef===voices（同引用），正常播放语音。

**Bug B 修复（次要）**：在 choose() 中，如果选项有 response，不播放 choice.voice：

```typescript
if (!hasResponse && voiceUrl) {
  // 播放 choice.voice
} else if (hasResponse && voiceUrl) {
  // 跳过，由 _response 场景的 introVoice（responseVoice）播放
}
```

原理：_response 场景的 `introVoice = choice.responseVoice`（见 storyEffects.ts L361-386），会播放 responseVoice。choose() 中跳过 choice.voice 避免重叠和孤儿 audio。

### Step 5: 验证修复（待执行）

runId 切换为 'post'。请用户复现 bug，收集 post-fix 日志，对比 pre-fix vs post-fix。

## 状态

[OPEN] - 等待用户验证修复效果

## Debug Server

- URL: http://127.0.0.1:7777/event
- 后台进程 ID: job-2ee37c0848aa470bb09279c55acc970b
- 日志文件: .dbg\trae-debug-log-narrative-response-voice-overlap.ndjson
