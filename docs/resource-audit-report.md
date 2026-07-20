# 资源文件完整性分析报告

> 生成日期：2026-07-19
> 审计范围：`src/assets/` 下所有图片、BGM、SFX、语音文件，
> 以及 `src/assets/data/` 下所有 JSON 数据文件的交叉一致性。
> 审计工具：`scripts/audit-resources.mjs`、`scripts/audit-sidequests.mjs`

## 概览

| 资源类别 | 清单声明 | 磁盘实际 | 缺失 | 冗余/未注册 |
|---|---|---|---|---|
| 场景图 | 18 | 17 | 1 | 0 |
| 角色全身像 | 16 | 16 | 0 | 0 |
| 结局图 | 9 | 9 | 0 | 0 |
| BGM | 10 | 18 | 0 | 8 |
| SFX | 15 | 15 | 0 | 0 |
| 语音(dialog_voice) | 195 | 97 | 98 | — |
| 语音(磁盘总数) | — | 191 | — | 29+17 孤儿 |
| 场景竖屏图 | 0 | 0 | 18 | — |
| 结局竖屏图 | 0 | 0 | 9 | — |
| 角色头像图 | 0 | 0 | 16 | — |

---

## 1. 图片资源

### 1.1 场景图（scenes/）

**清单声明**：18 张（17 ready + 1 pending）
**磁盘实际**：17 张

| 问题 | 详情 |
|---|---|
| 缺失 1 张 | `scenes/boss_emperor_reveal.jpg` — manifest 标记 `status: pending`，磁盘无文件 |

### 1.2 竖屏场景图（scenes/*_portrait.jpg）

**清单声明**：0
**磁盘实际**：0
**Prompt 已生成**：18 张（`image_prompt.txt` v3.0.0 已输出横竖屏双版 Prompt）

| 问题 | 详情 |
|---|---|
| 全部缺失 | 18 张竖屏场景图均未生成。`image_prompt.txt` 已包含 Prompt，但需用 SDXL 工具生成实际 jpg 文件 |

### 1.3 结局图（endings/）

**清单声明**：9 张（全部 ready）
**磁盘实际**：9 张 — ✅ 完整

### 1.4 结局竖屏图（endings/*_portrait.jpg）

| 问题 | 详情 |
|---|---|
| 全部缺失 | 9 张竖屏结局图均未生成。Prompt 已在 `image_prompt.txt` 中 |

### 1.5 角色全身像（portraits/）

**清单声明**：16 张（全部 ready）
**磁盘实际**：16 张 — ✅ 完整

### 1.6 角色头像图（portraits/*_avatar.jpg）

| 问题 | 详情 |
|---|---|
| 全部缺失 | 16 张角色头像图均未生成。Prompt 已在 `image_prompt.txt` 中。运行时 `NarrativeDialog.tsx` 使用 `portrait` 字段（目前为 emoji），头像图暂不影响功能 |

### 1.7 图片资源汇总

- **已就绪**：16 角色全身像 + 17 场景图 + 9 结局图 = **42 张**
- **待生成**：1 场景图 + 18 竖屏场景图 + 9 竖屏结局图 + 16 角色头像图 = **44 张**
- **总体完成度**：42/86 = **49%**

---

## 2. BGM 资源

**清单声明**：10 首
**磁盘实际**：18 个 mp3

| 问题 | 详情 |
|---|---|
| 8 个未注册 BGM | 均为 `_old`/`_new` 备份变体：`battle_boss_old`、`battle_normal_new`、`battle_normal_old`、`map_new`、`map_old`、`menu_new`、`menu_old`、`story_emotional_old` |

**影响**：无功能影响。这些是版本迭代过程中的备份文件，建议清理或在 manifest 中标记为 `deprecated`。

**建议**：
1. 确认哪个版本是最终版（如 `battle_normal` vs `battle_normal_new`）
2. 删除 `_old` 文件，将 `_new` 重命名为正式名
3. 在 manifest 中补充或清理

---

## 3. SFX 资源

**清单声明**：15 个
**磁盘实际**：15 个 wav

✅ **完全匹配，无缺失、无冗余**。

---

## 4. 语音资源

### 4.1 dialog_voice.json 声明 vs 磁盘

| 指标 | 数值 |
|---|---|
| dialog_voice.json 声明 | 195 条（canonical voice_id） |
| 磁盘存在 | 97 条 |
| 磁盘缺失 | **98 条** |

**98 条缺失语音分类**：

| 类型 | 数量 | 示例 |
|---|---|---|
| dialogs-N 旁白 | ~70 | `scenes/sc0_d1_s1`、`scenes/sct1_d1_s1` 等 |
| 分支 line 2+（NPC 回应） | ~28 | `scenes/sc0_prologue_ready_s2`、`scenes/sct2_t2_regent_s2` 等 |

**根因**：v3.0.0 将 `story-script.md` 的多轮对话拆分为独立条目（如 1 段旁白拆成 `_s1` + `_s2`），但旧 mp3 文件只生成了单条合并版本（如 `sc0_intro.mp3`），新的拆分版本尚未用 TTS 生成。

**影响**：
- 运行时 `getVoiceUrl()` 对缺失文件返回 `null`，`NarrativeDialog.tsx` 走 60 秒超时路径，不影响功能
- 但多轮对话的第二句及以后不播放语音

**建议**：用 `generate-dialog-voice.mjs` 生成的 `dialog_voice.json` 配合 Edge TTS 批量生成 98 条缺失 mp3。

### 4.2 孤儿语音文件（磁盘有但 index 未覆盖）

**29 个 scene 孤儿文件**（旧版命名，新 index 未覆盖）：

```
voice/scenes/sc0_intro.mp3          — 旧 dialogs-1 合并版（现拆分为 sc0_d1_s1 + sc0_d1_s2）
voice/scenes/sc1_act1_intro.mp3     — 同上
voice/scenes/sc2_prophet.mp3        — 旧版分支语音，story-script.md 中已重命名
voice/scenes/sc3_adrian_reveal.mp3  — 旧版
voice/scenes/sc3_emperor_choice.mp3 — 旧版
voice/scenes/sc3_emperor_intro.mp3  — 旧版
voice/scenes/sc4_emperor_choice.mp3 — 旧版
voice/scenes/sc5_adrian.mp3         — 旧版
voice/scenes/sc5_emperor_intro.mp3  — 旧版
voice/scenes/sc7a_adrian.mp3        — 旧版
voice/scenes/sc7b_commander.mp3     — 旧版
voice/scenes/scb1_lich_intro.mp3    — 旧版
voice/scenes/scb2_dragon_intro.mp3  — 旧版
voice/scenes/scb3_demon_intro.mp3   — 旧版
voice/scenes/sc35_regent_truth.mp3  — 旧版
voice/scenes/sc35_roland_reply.mp3  — 旧版
voice/scenes/scp1_elder.mp3         — 旧版 NPC 语音
voice/scenes/scp1_karthus.mp3       — 旧版
voice/scenes/scp2_priest.mp3        — 旧版
voice/scenes/scp2_vera.mp3          — 旧版
voice/scenes/scp3_fisherman.mp3     — 旧版
voice/scenes/scp3_ignis.mp3         — 旧版
voice/scenes/sct1_adrian.mp3        — 旧版
voice/scenes/sct1_intro.mp3         — 旧版
voice/scenes/sct2_adrian.mp3        — 旧版
voice/scenes/sct2_ezel.mp3          — 旧版
voice/scenes/sct3_adrian.mp3        — 旧版
voice/scenes/sct3_ezel.mp3          — 旧版
voice/scenes/sct3_roland.mp3        — 旧版
```

**影响**：这些文件不被运行时引用（`narrative-scenes.json` / `random-events.json` 不使用这些 voice_id），不影响功能。但占用磁盘空间。

**建议**：在确认无运行时引用后，可清理这些旧版文件。

### 4.3 支线任务语音（side-quests.json）— 路径不匹配

**17 个 quest 语音文件**位于 `voice/scenes/quests/`：
```
voice/scenes/quests/q_tribe_feud_mediate.mp3
voice/scenes/quests/q_tribe_feud_side_a.mp3
... (共 17 个)
```

**问题**：`side-quests.json` 中引用的 voice_id 为 `quests/q_tribe_feud_mediate`（前缀 `quests/`），
但实际文件路径为 `voice/scenes/quests/q_tribe_feud_mediate.mp3`（多一层 `scenes/`）。

`dialog_voice.json` 的 `index` 不包含这些 voice_id，补充索引扫描也未覆盖 `side-quests.json`。

**影响**：
- 运行时 `getVoiceUrl("quests/q_tribe_feud_mediate")` 返回 `null`
- 支线任务选择后不播放语音

**建议**：
1. 在 `generate-dialog-voice.mjs` 的补充索引扫描中增加 `side-quests.json`
2. 路径映射：`quests/<id>` → `voice/scenes/quests/<id>.mp3`

### 4.4 角色语音样本（voice/samples/）

**16 个角色语音样本**位于 `voice/samples/`：
```
voice/samples/roland.mp3
voice/samples/adrian.mp3
... (共 16 个)
```

**说明**：这些是 TTS 音色校准样本，非运行时语音。不需要在 `dialog_voice.json` index 中注册。✅ 无问题。

---

## 5. 数据文件一致性

### 5.1 characters.json

- 16 个角色，对应 16 个 portraits 条目 — ✅ 完整

### 5.2 story-effects.json

- 无 sfx / voice / bgm 引用 — ✅ 无问题

### 5.3 side-quests.json

- 10 个支线任务，14+ 个 `voice` 引用使用 `quests/` 前缀
- 不在 `dialog_voice.json` index 中 — ⚠️ 见 §4.3

### 5.4 tasks.json

- 9 个任务，无 voice 引用 — ✅ 无问题

### 5.5 narrative-scenes.json

- 19 个场景，46 个 `choices[].voice` 引用 — 全部在 index 中解析 ✅
- 0 个 `introVoice` 字段 — 开场旁白不播放（见 `docs/multi-round-dialogue-diagnostic.md` §3.1）

### 5.6 random-events.json

- 20 个事件，53 个 `branches[].voice` + 20 个事件级 `voice` 引用 — 全部在 index 中解析 ✅

---

## 6. 问题优先级排序

| 优先级 | 问题 | 影响范围 | 工作量 |
|---|---|---|---|
| **P0** | 98 条语音缺失（dialogs-N + 分支 line 2+） | 多轮对话第二句及旁白不播放 | TTS 批量生成 |
| **P0** | 支线任务语音路径不匹配（17 条） | 支线任务选择不播放语音 | 脚本补充扫描 + 路径映射 |
| **P1** | 场景竖屏图缺失（18 张） | 移动端竖屏剧情背景裁切不佳 | SDXL 生成 |
| **P1** | 结局竖屏图缺失（9 张） | 移动端竖屏结局演出裁切不佳 | SDXL 生成 |
| **P1** | 角色头像图缺失（16 张） | `portrait` 字段使用 emoji 替代 | SDXL 生成 |
| **P2** | 场景图 `boss_emperor_reveal.jpg` 缺失 | SC-3.5 反转场景无背景图 | SDXL 生成 |
| **P3** | 29 个孤儿语音文件 | 占用磁盘，无功能影响 | 清理 |
| **P3** | 8 个未注册 BGM（_old/_new） | 占用磁盘，无功能影响 | 清理/合并 |

---

## 7. 总体评估

- **图片**：42/86 就绪（49%），主要缺口在竖屏图和头像图
- **BGM/SFX**：基本完整，8 个 BGM 冗余文件需清理
- **语音**：97/195 就绪（50%），98 条新拆分语音待 TTS 生成，17 条支线语音路径不匹配
- **数据一致性**：主线场景和随机事件引用全部可解析；支线任务语音路径需修复
