#!/usr/bin/env node
/**
 * 生成 src/assets/data/dialog_voice.json
 *
 * v3.0.0 重大修复（真正解析 docs/story-script.md）：
 * - 不再硬编码台词，而是逐段解析 docs/story-script.md 的 §5（主线场景）与 §6（随机事件）
 * - 按 "说话人（可选表情/动作）：台词" 格式拆分每行对话，区分说话人与台词内容
 * - dialogs-x 中的多轮对话（旁白 / 角色 / 旁白 / 角色 ...）全部拆分为独立语音条目
 * - dialogs-x-分支 的「剧情走向（dialogs）」列按 <br> 拆分后逐行解析，区分说话人
 * - 随机事件（§6）的分支无「剧情走向」列，改用 label 作为玩家选择台词
 * - 新增 playbackSequences 字段：按 scene + segment 分组，供运行时多轮顺序播放
 * - 保留旧 voice_id 作为 legacy alias（向后兼容 narrative-scenes.json / random-events.json 引用）
 * - 输出 migrationReport：列出 preserved / textModified / added / obsolete，便于迁移 mp3
 *
 * 数据来源：docs/story-script.md（唯一事实源）
 * 角色音色参数：来自 characters.json 的 voice 字段（本脚本内置一份同步副本）
 *
 * 用法: node scripts/generate-dialog-voice.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { dirname, join } from 'path';

const SCRIPT_PATH = join(process.cwd(), 'docs', 'story-script.md');
const OUTPUT_PATH = join(process.cwd(), 'src', 'assets', 'data', 'dialog_voice.json');

// ── 角色音色参数表（与 characters.json 的 voice 字段保持同步） ──
const voiceParams = {
  roland:            { edgeVoice: 'zh-CN-YunxiNeural',   rate: '+0%',  pitch: '+0Hz',   volume: '+0%'  },
  adrian:            { edgeVoice: 'zh-CN-YunjianNeural', rate: '-5%',  pitch: '-5Hz',   volume: '+0%'  },
  ezel:              { edgeVoice: 'zh-CN-YunyangNeural', rate: '+0%',  pitch: '+0Hz',   volume: '+0%'  },
  lich_king:         { edgeVoice: 'zh-CN-YunjianNeural', rate: '-15%', pitch: '-30Hz',  volume: '-5%'  },
  karthus:           { edgeVoice: 'zh-CN-YunjianNeural', rate: '-20%', pitch: '-15Hz',  volume: '-5%'  },
  dragon_emperor:    { edgeVoice: 'zh-CN-YunyangNeural', rate: '+5%',  pitch: '-5Hz',   volume: '+10%' },
  vera:              { edgeVoice: 'zh-CN-XiaomoNeural',  rate: '-5%',  pitch: '+0Hz',   volume: '+0%'  },
  seraphim:          { edgeVoice: 'zh-CN-YunyangNeural', rate: '-5%',  pitch: '-5Hz',   volume: '+0%'  },
  abyss_demon:       { edgeVoice: 'zh-CN-YunjianNeural', rate: '-10%', pitch: '-20Hz',  volume: '+5%'  },
  ignis:             { edgeVoice: 'zh-CN-YunyangNeural', rate: '+0%',  pitch: '+0Hz',   volume: '+5%'  },
  grim:              { edgeVoice: 'zh-CN-YunjianNeural', rate: '+0%',  pitch: '-10Hz',  volume: '+0%'  },
  emperor_soul:      { edgeVoice: 'zh-CN-YunjianNeural', rate: '-10%', pitch: '-5Hz',   volume: '+0%'  },
  foreign_commander: { edgeVoice: 'zh-CN-YunyangNeural', rate: '-5%',  pitch: '-5Hz',   volume: '+0%'  },
  blind_prophet:     { edgeVoice: 'zh-CN-XiaochenNeural',rate: '-5%',  pitch: '+0Hz',   volume: '+0%'  },
  caravan_leader:    { edgeVoice: 'zh-CN-YunyangNeural', rate: '+0%',  pitch: '+0Hz',   volume: '+0%'  },
  narrator:          { edgeVoice: 'zh-CN-YunjianNeural', rate: '-5%',  pitch: '+0Hz',   volume: '+0%'  },
};

// ── 角色默认情感表（来自 §5.1.5 C 情感标注参考表） ──
const defaultEmotion = {
  roland: 'determined', adrian: 'solemn', ezel: 'serious',
  lich_king: 'mysterious', karthus: 'hesitant', dragon_emperor: 'angry',
  vera: 'hesitant', seraphim: 'solemn', abyss_demon: 'mysterious',
  ignis: 'passionate', grim: 'sad', emperor_soul: 'solemn',
  foreign_commander: 'serious', blind_prophet: 'mysterious',
  caravan_leader: 'neutral', narrator: 'narrative',
};

// ── 说话人显示名 → characterId 映射（覆盖 story-script.md 中所有出现的说话人） ──
const speakerToCharId = {
  '旁白': 'narrator',
  '罗兰': 'roland',
  '摄政官阿德里安': 'adrian',
  '阿德里安': 'adrian',
  '伊泽尔': 'ezel',
  '巫妖之王': 'lich_king',
  '卡尔萨斯': 'karthus',
  '赤焰龙皇': 'dragon_emperor',
  '薇拉': 'vera',
  '薇拉密使': 'vera',
  '赛拉菲姆': 'seraphim',
  '深渊魔王': 'abyss_demon',
  '伊格尼斯': 'ignis',
  '格瑞姆': 'grim',
  '帝王魂魄': 'emperor_soul',
  '异界统帅': 'foreign_commander',
  '盲眼先知': 'blind_prophet',
  '奥兰多': 'emperor_soul',
  '奥兰多（残影）': 'emperor_soul',
  // NPC 无专属角色条目，统一归入 narrator（与 characters.json 一致）
  '沙下商队老者': 'caravan_leader',
  '商队领队': 'caravan_leader',
  '沙下商队向导': 'caravan_leader',
  '沙漠商队向导': 'caravan_leader',
  '焰峰部落老祭司': 'caravan_leader',
  '海雾渔夫': 'caravan_leader',
  '海雾之地渔夫': 'caravan_leader',
  // 带头衔的角色名（story-script.md 中偶尔使用全称）
  '大祭司伊格尼斯': 'ignis',
  '死亡骑士·卡尔萨斯': 'karthus',
  '大主教·赛拉菲姆': 'seraphim',
  '流亡铸剑师·格瑞姆': 'grim',
  '田官': 'narrator',
  '调查骑士': 'narrator',
  '巡夜队长': 'narrator',
  '史官': 'narrator',
  '城堡管家': 'narrator',
  '医师': 'narrator',
  '旧友': 'narrator',
  '旧友（遗书）': 'narrator',
  '无名流浪者': 'narrator',
  '无名流浪者（临终前）': 'narrator',
  '深渊教团逃亡学徒': 'narrator',
};

// ── story-script.md storyId → narrative-scenes.json sceneId 映射 ──
// 4 处命名不一致：story-script.md 与 narrative-scenes.json 的 scene id 不同
// playbackSequences 的 key 必须用 narrative-scenes.json 的 scene id，运行时才能查到
const storyIdAlias = {
  story_soul_recover: 'story_soul_decision',   // SC-4
  story_reforge:       'story_sword_reforge',     // SC-5
  story_unify_intro:   'story_unify',            // SC-7a
  story_uprising_intro:'story_uprising',        // SC-7b
};

// ── 工具函数 ──

/** 规范化文本：去除 markdown bold、合并空白，用于文本匹配 */
function normalizeText(s) {
  return String(s).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
}

/** 清理朗读文本：去除括号内说明、合并换行 */
function cleanSpeechText(s) {
  return String(s)
    .replace(/（[^）]*）/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\*\*/g, '')
    .replace(/\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 解析单行对话："说话人（可选表情/动作）：台词" → { speaker, emotionHint, text, isSilent }
 * 也支持纯旁白行 "旁白：..." 和无台词行 "罗兰（无台词，...）"
 */
function parseDialogLine(rawLine) {
  let line = rawLine.replace(/^>\s*/, '').trim();
  if (!line) return null;
  // 去除 markdown bold
  line = line.replace(/\*\*/g, '').trim();

  // 查找第一个不在括号内的中文冒号 "：" 或英文冒号 ":"
  let depth = 0;
  let colonIdx = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '（' || ch === '(') depth++;
    else if (ch === '）' || ch === ')') depth--;
    else if (depth === 0 && (ch === '：' || ch === ':')) {
      colonIdx = i;
      break;
    }
  }

  if (colonIdx === -1) {
    // 无冒号 — 检查是否为"无台词"行
    if (line.includes('无台词') || line.includes('（无')) {
      const m = line.match(/^(.+?)（/);
      const speaker = m ? m[1].trim() : line;
      return { speaker, emotionHint: 'silent', text: '……', isSilent: true };
    }
    return null; // 不是对话行
  }

  const speakerPart = line.substring(0, colonIdx).trim();
  let textPart = line.substring(colonIdx + 1).trim();

  // 提取说话人和表情/动作提示
  let speaker = speakerPart;
  let emotionHint = null;
  const parenMatch = speakerPart.match(/^(.+?)（([^）]*)）$/);
  if (parenMatch) {
    speaker = parenMatch[1].trim();
    emotionHint = parenMatch[2].trim();
  }

  // 清理台词文本（去除行内括号说明，但保留引号内内容）
  textPart = textPart.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim();

  return { speaker, emotionHint, text: textPart, isSilent: false };
}

/** 从 SC-X 或 EX 头部提取场景编号、story_id、slug 等 */
function parseSceneHeader(headerLine) {
  // 匹配: SC-0 · 序章... `story_prologue` 或 E1 · 迷途商队 `event_caravan`
  const m = headerLine.match(/^(SC-([\w.]+)|E(\w+))\b/);
  if (!m) return null;
  const isEvent = !!m[3];
  const sceneNum = m[2] || m[3];
  const idMatch = headerLine.match(/`(\w+)`/);
  const storyId = idMatch ? idMatch[1] : null;
  if (!storyId) return null;

  const slug = isEvent
    ? 'e' + sceneNum.toLowerCase()
    : 'sc' + sceneNum.toLowerCase().replace(/[.\-]/g, '');

  return { isEvent, sceneNum, storyId, slug };
}

/**
 * 解析一个 section 的 dialogs-N 块和 dialogs-N-分支 表
 */
function parseSectionBody(sectionText, slug, isEvent, isEndingScene) {
  const dialogBlocks = []; // [{ blockNum, lines: [{ speaker, emotionHint, text, isSilent }] }]
  const branchBlocks = []; // [{ blockNum, branches: [{ branchId, label, lines: [...] }] }]

  const lines = sectionText.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 检测 "- **dialogs-N**：" 标记
    const dialogMarker = line.match(/^-\s+\*\*dialogs-(\d+)\*\*[：:]/);
    if (dialogMarker) {
      const blockNum = parseInt(dialogMarker[1]);
      const dialogLines = [];
      i++;
      // 解析后续 ">" 引用行
      while (i < lines.length) {
        const l = lines[i].trim();
        if (l.startsWith('>')) {
          const parsed = parseDialogLine(l);
          if (parsed) dialogLines.push(parsed);
          i++;
        } else if (l === '') {
          i++;
        } else {
          break;
        }
      }
      dialogBlocks.push({ blockNum, lines: dialogLines });
      continue;
    }

    // 检测 "- **dialogs-N-分支**" 标记
    const branchMarker = line.match(/^-\s+\*\*dialogs-(\d+)-分支\*\*/);
    if (branchMarker) {
      const blockNum = parseInt(branchMarker[1]);
      const branches = [];
      i++;
      // 收集表格行
      let headerCells = null;
      let dialogColIdx = -1;
      while (i < lines.length) {
        const l = lines[i].trim();
        if (l.startsWith('|')) {
          const cells = parseTableRow(l);
          if (!cells) { i++; continue; }
          // 跳过分隔行 | --- | --- |
          if (cells.every(c => /^[-:\s]+$/.test(c))) {
            i++;
            continue;
          }
          // 第一行是表头
          if (headerCells === null) {
            headerCells = cells;
            // 找到「剧情走向（dialogs）」列的索引
            dialogColIdx = cells.findIndex(c => c.includes('剧情走向'));
            if (dialogColIdx === -1) dialogColIdx = cells.length - 1; // 默认最后一列
            i++;
            continue;
          }
          // 数据行
          const branchId = stripBackticks(cells[0] || '');
          const label = cells[1] || '';
          let dialogCell;
          if (isEvent) {
            // 随机事件无「剧情走向」列 → 用 label 作为玩家台词
            let labelText = label.replace(/[*`]/g, '').trim();
            if (labelText && !/[。？！]$/.test(labelText)) labelText += '。';
            dialogCell = `罗兰：${labelText}`;
          } else {
            dialogCell = cells[dialogColIdx] || '';
          }
          // 解析剧情走向单元格（按 <br> 拆分后逐行解析）
          const subLines = dialogCell.split(/<br\s*\/?>/).map(s => s.trim()).filter(Boolean);
          const dialogLines = [];
          for (const sub of subLines) {
            const parsed = parseDialogLine(sub);
            if (parsed) dialogLines.push(parsed);
          }
          branches.push({ branchId, label: stripBackticks(label), lines: dialogLines });
          i++;
        } else if (l === '' || l.startsWith('-')) {
          break;
        } else {
          i++;
        }
      }
      branchBlocks.push({ blockNum, branches });
      continue;
    }

    i++;
  }

  return { dialogBlocks, branchBlocks };
}

/** 解析 markdown 表格行为单元格数组（处理转义管道符 \|） */
function parseTableRow(row) {
  if (!row.startsWith('|')) return null;
  // 去掉首尾的 |
  let inner = row.trim();
  if (inner.startsWith('|')) inner = inner.slice(1);
  if (inner.endsWith('|')) inner = inner.slice(0, -1);
  // 将转义管道符 \| 替换为占位符，避免被 split 拆断
  const PLACEHOLDER = '\u0001';
  inner = inner.replace(/\\\|/g, PLACEHOLDER);
  const cells = inner.split('|').map(c => c.trim());
  // 还原
  return cells.map(c => c.replace(new RegExp(PLACEHOLDER, 'g'), '|'));
}

/** 去除反引号 */
function stripBackticks(s) {
  const m = s.match(/`([^`]+)`/);
  return m ? m[1] : s.replace(/`/g, '').trim();
}

/** 解析整个 story-script.md，返回场景数组 */
function parseStoryScript(md) {
  const sections = md.split(/\n####\s+/);
  const results = [];

  for (const section of sections) {
    if (!section.trim()) continue;
    const firstLine = section.split('\n')[0].trim();
    const header = parseSceneHeader(firstLine);
    if (!header) continue;

    const { isEvent, sceneNum, storyId, slug } = header;
    const isEndingScene = !isEvent && sceneNum === '8';

    const { dialogBlocks, branchBlocks } = parseSectionBody(section, slug, isEvent, isEndingScene);
    results.push({ storyId, sceneNum, slug, isEvent, isEndingScene, dialogBlocks, branchBlocks });
  }

  return results;
}

// ── 生成 voice_id ──

/** dialogs-N line M 的 canonical voice_id */
function dialogVoiceId(prefix, slug, blockNum, lineIndex, isEndingScene) {
  // endings 的 dialogs 行也用 scenes/<slug>_dN_sM（但目前 SC-8 无 dialogs，仅分支表）
  return `${prefix}${slug}_d${blockNum}_s${lineIndex}`;
}

/** 分支 line M 的 canonical voice_id */
function branchVoiceId(prefix, slug, branchId, lineIndex, isEndingScene, isEvent, sceneNum) {
  if (isEndingScene || branchId.startsWith('end_')) {
    // 结局：endings/<branch_id>_s<M>
    return `endings/${branchId}_s${lineIndex}`;
  }
  if (isEvent) {
    // 事件：events/e<N>_<branch_slug>_s<M>（branch_slug 去掉 event_ 前缀）
    const branchSlug = branchId.replace(/^event_/, '');
    return `events/${slug}_${branchSlug}_s${lineIndex}`;
  }
  // 主线：scenes/<slug>_<branch_id>_s<M>
  return `${prefix}${slug}_${branchId}_s${lineIndex}`;
}

/** 分支 line 1 的 legacy voice_id（向后兼容 narrative-scenes.json / random-events.json 引用） */
function branchLegacyId(prefix, slug, branchId, isEndingScene, isEvent) {
  if (isEndingScene || branchId.startsWith('end_')) {
    return `endings/${branchId}`;
  }
  if (isEvent) {
    const branchSlug = branchId.replace(/^event_/, '');
    return `events/${slug}_${branchSlug}`;
  }
  return `${prefix}${slug}_${branchId}`;
}

// ── 主流程 ──

function main() {
  if (!existsSync(SCRIPT_PATH)) {
    console.error(`❌ 找不到 ${SCRIPT_PATH}，请确认在仓库根目录运行`);
    process.exit(1);
  }

  const md = readFileSync(SCRIPT_PATH, 'utf8');
  const scenes = parseStoryScript(md);

  // 读取现有 dialog_voice.json 用于 legacy 匹配
  // 仅当现有文件为 v2 格式时才作为 legacy 输入（v3 格式表示已迁移过，不再重复匹配）
  let legacyEntries = [];
  let legacyIndex = {};
  let legacyVersion = null;
  if (existsSync(OUTPUT_PATH)) {
    try {
      const existing = JSON.parse(readFileSync(OUTPUT_PATH, 'utf8'));
      legacyVersion = existing.version || '2.0.0';
      if (legacyVersion.startsWith('2.')) {
        legacyEntries = existing.voices || [];
        legacyIndex = existing.index || {};
        console.log(`📋 检测到 v2 格式 dialog_voice.json（${legacyEntries.length} 条），将生成迁移报告`);
      } else {
        console.log(`ℹ️  现有 dialog_voice.json 已是 v${legacyVersion}，跳过 legacy 匹配`);
      }
    } catch { /* ignore */ }
  }

  // 跟踪已被认领的 legacy 条目（避免重复匹配）
  const claimedLegacyIds = new Set();
  // 跟踪本次输出的所有 voice_id（用于检测 obsolete）
  const outputVoiceIds = new Set();
  const outputLegacyIds = new Set();

  const voices = [];
  const playbackSequences = {};
  const migrationReport = {
    preserved: [],      // 文本未变，mp3 可直接复用
    textModified: [],   // voice_id 保留但文本变了（mp3 需重新生成）
    added: [],          // 全新 voice_id
    obsolete: [],       // 旧 voice_id 不再产出（mp3 已废弃）
  };

  /**
   * 在 legacyEntries 中查找匹配（先精确、再子串），返回 { voiceId, outputPath, exact } 或 null
   * 已被认领的跳过
   */
  function findLegacyMatch(parsedText, charId) {
    const normParsed = normalizeText(parsedText);
    if (!normParsed) return null;
    // 1) 精确匹配
    for (const e of legacyEntries) {
      if (claimedLegacyIds.has(e.voiceId)) continue;
      if ((e.characterId || 'narrator') !== charId) continue;
      if (normalizeText(e.text) === normParsed) {
        return { voiceId: e.voiceId, outputPath: e.outputPath, exact: true };
      }
    }
    // 2) 子串匹配（旧版合并多条对话为一条的修复场景）
    for (const e of legacyEntries) {
      if (claimedLegacyIds.has(e.voiceId)) continue;
      if ((e.characterId || 'narrator') !== charId) continue;
      const normLegacy = normalizeText(e.text);
      if (normLegacy.includes(normParsed) && normParsed.length > 5) {
        return { voiceId: e.voiceId, outputPath: e.outputPath, exact: false };
      }
    }
    return null;
  }

  /**
   * 构建一条 voice 条目并加入 voices 数组
   * @param compatAlias 旧式 voice_id（无 _s<M> 后缀），用于向后兼容
   *                   narrative-scenes.json / random-events.json 中 choices[].voice 引用。
   *                   始终添加到 index 作为别名；当无 v2 legacy 匹配时，
   *                   outputPath 也使用旧式路径以匹配磁盘上已有的 mp3 文件。
   */
  function addVoice(canonicalId, charId, text, emotion, source, legacyMatch, compatAlias) {
    const v = voiceParams[charId] || voiceParams['narrator'];
    const emo = emotion || defaultEmotion[charId] || 'neutral';

    let legacyVoiceId = null;
    let outputPath;
    let migrationStatus = 'added';

    if (legacyMatch) {
      legacyVoiceId = legacyMatch.voiceId;
      outputPath = legacyMatch.outputPath; // 复用旧 mp3 路径
      claimedLegacyIds.add(legacyMatch.voiceId);
      if (legacyMatch.exact) {
        migrationStatus = 'preserved';
        migrationReport.preserved.push(`${canonicalId} (legacy: ${legacyVoiceId})`);
      } else {
        migrationStatus = 'textModified';
        migrationReport.textModified.push(`${canonicalId} (legacy: ${legacyVoiceId}) — 旧版合并文本，需重新生成 mp3`);
      }
    } else if (compatAlias) {
      // 无 v2 legacy 数据，但分支 line 1 有旧式 voice_id（narrative-scenes.json / random-events.json 引用）
      // 使用旧式 outputPath 以匹配磁盘上已有的 mp3 文件（如 scenes/sc0_prologue_ready.mp3）
      outputPath = `voice/${compatAlias}.mp3`;
      migrationStatus = 'compatReused';
      migrationReport.added.push(`${canonicalId} (compat: ${compatAlias})`);
    } else {
      outputPath = `voice/${canonicalId}.mp3`;
      migrationReport.added.push(canonicalId);
    }

    const entry = {
      voiceId: canonicalId,
      legacyVoiceId,
      compatAlias: compatAlias || null,
      characterId: charId,
      edgeVoice: v.edgeVoice,
      rate: v.rate,
      pitch: v.pitch,
      volume: v.volume,
      emotion: emo,
      text: cleanSpeechText(text),
      outputPath,
      source,
    };
    voices.push(entry);
    outputVoiceIds.add(canonicalId);
    if (legacyVoiceId) outputLegacyIds.add(legacyVoiceId);
    if (compatAlias) outputLegacyIds.add(compatAlias);

    return entry;
  }

  // 遍历所有场景，生成 voices
  for (const scene of scenes) {
    const prefix = scene.isEvent ? 'events/' : 'scenes/';
    // story-script.md storyId → narrative-scenes.json sceneId（4 处命名不一致）
    // playbackSequences 的 key 必须用 narrative-scenes.json 的 scene id，运行时才能查到
    const sceneId = storyIdAlias[scene.storyId] || scene.storyId;

    // 1) dialogs-N 块
    for (const block of scene.dialogBlocks) {
      const seqKey = `${sceneId}.dialogs-${block.blockNum}`;
      const seqVoiceIds = [];

      for (let idx = 0; idx < block.lines.length; idx++) {
        const line = block.lines[idx];
        const lineIndex = idx + 1;
        const canonicalId = dialogVoiceId(prefix, scene.slug, block.blockNum, lineIndex, scene.isEndingScene);
        const charId = speakerToCharId[line.speaker] || 'narrator';
        if (!speakerToCharId[line.speaker]) {
          console.warn(`⚠️  未知说话人「${line.speaker}」→ 归入 narrator（${canonicalId}）`);
        }
        const emotion = line.isSilent ? 'calm'
          : (line.emotionHint && defaultEmotion[charId] ? defaultEmotion[charId] : null);
        const legacyMatch = findLegacyMatch(line.text, charId);
        addVoice(canonicalId, charId, line.text, emotion, {
          sceneId: scene.storyId,
          segmentType: 'dialog',
          segmentId: `dialogs-${block.blockNum}`,
          lineIndex,
          speaker: line.speaker,
          emotionHint: line.emotionHint,
        }, legacyMatch);
        seqVoiceIds.push(canonicalId);
      }

      if (seqVoiceIds.length) playbackSequences[seqKey] = seqVoiceIds;
    }

    // 2) dialogs-N-分支 表
    for (const block of scene.branchBlocks) {
      for (const branch of block.branches) {
        const seqKey = `${sceneId}.${branch.branchId}`;
        const seqVoiceIds = [];

        for (let idx = 0; idx < branch.lines.length; idx++) {
          const line = branch.lines[idx];
          const lineIndex = idx + 1;
          const canonicalId = branchVoiceId(
            prefix, scene.slug, branch.branchId, lineIndex,
            scene.isEndingScene, scene.isEvent, scene.sceneNum
          );
          const charId = speakerToCharId[line.speaker] || 'narrator';
          if (!speakerToCharId[line.speaker]) {
            console.warn(`⚠️  未知说话人「${line.speaker}」→ 归入 narrator（${canonicalId}）`);
          }
          const emotion = line.isSilent ? 'calm'
            : (line.emotionHint && defaultEmotion[charId] ? defaultEmotion[charId] : null);
          // 分支 line 1：优先用 legacy 命名规则匹配 + 始终添加 compat 别名
          // compat 别名 = 旧式 voice_id（无 _s1 后缀），确保 narrative-scenes.json /
          // random-events.json 中 choices[].voice 引用能在 index 中解析到同一 mp3
          let legacyMatch = null;
          let compatAlias = null;
          if (lineIndex === 1) {
            const legacyId = branchLegacyId(prefix, scene.slug, branch.branchId, scene.isEndingScene, scene.isEvent);
            compatAlias = legacyId; // 始终添加旧式 voice_id 作为兼容别名
            const legacyEntry = legacyEntries.find(e => e.voiceId === legacyId);
            if (legacyEntry) {
              legacyMatch = {
                voiceId: legacyId,
                outputPath: legacyEntry.outputPath,
                exact: normalizeText(legacyEntry.text) === normalizeText(line.text),
              };
              claimedLegacyIds.add(legacyId);
            } else {
              legacyMatch = findLegacyMatch(line.text, charId);
            }
          } else {
            legacyMatch = findLegacyMatch(line.text, charId);
          }
          addVoice(canonicalId, charId, line.text, emotion, {
            sceneId: scene.storyId,
            segmentType: 'branch',
            segmentId: branch.branchId,
            lineIndex,
            speaker: line.speaker,
            emotionHint: line.emotionHint,
            branchLabel: branch.label,
          }, legacyMatch, compatAlias);
          seqVoiceIds.push(canonicalId);
        }

        if (seqVoiceIds.length) playbackSequences[seqKey] = seqVoiceIds;
      }
    }
  }

  // 构建 index（canonical + legacy + compat 三向映射）
  // - canonical: 新式 voice_id（如 scenes/sc0_prologue_ready_s1）
  // - legacy: v2 格式迁移匹配的旧 voice_id
  // - compat: 分支 line 1 的旧式 voice_id（无 _s1 后缀），确保
  //   narrative-scenes.json / random-events.json 中 choices[].voice 引用可解析
  const index = {};
  for (const v of voices) {
    index[v.voiceId] = { path: v.outputPath, character: v.characterId };
    if (v.legacyVoiceId && v.legacyVoiceId !== v.voiceId) {
      index[v.legacyVoiceId] = { path: v.outputPath, character: v.characterId };
    }
    if (v.compatAlias && v.compatAlias !== v.voiceId && !index[v.compatAlias]) {
      index[v.compatAlias] = { path: v.outputPath, character: v.characterId };
    }
  }

  // 为每个场景构建 slug → canonical voice_id 索引（用于为 obsolete 旧 id 寻找同场景替代）
  const slugToCanonicals = {}; // { sc0: [voiceId1, voiceId2, ...], e5: [...] }
  for (const v of voices) {
    // 从 canonicalId 提取 slug：scenes/sc0_d1_s1 → sc0；events/e5_d1_s1 → e5
    const m = v.voiceId.match(/^(?:scenes\/sc|events\/e|endings\/)([\w]+)/);
    if (m) {
      const slug = m[1];
      if (!slugToCanonicals[slug]) slugToCanonicals[slug] = [];
      slugToCanonicals[slug].push(v.voiceId);
    }
  }

  // 检测 obsolete legacy voice_ids
  // 对于未认领的旧条目：仍向 index 添加别名（指向同场景第一个 canonical 的 path），
  // 这样运行时通过旧 voice_id 仍能解析到 mp3（只是文本可能不同，mp3 建议重生成）
  const aliasedForCompat = [];
  for (const e of legacyEntries) {
    if (claimedLegacyIds.has(e.voiceId)) continue;
    // 从旧 voice_id 提取 slug：events/e5_blacksmith_intro → e5
    const slugMatch = e.voiceId.match(/^(?:scenes\/sc|events\/e|endings\/)([\w]+)/);
    const slug = slugMatch ? slugMatch[1] : null;
    const fallbackCanonical = slug && slugToCanonicals[slug] ? slugToCanonicals[slug][0] : null;
    if (fallbackCanonical) {
      const fallbackVoice = voices.find(v => v.voiceId === fallbackCanonical);
      if (fallbackVoice) {
        index[e.voiceId] = { path: fallbackVoice.outputPath, character: fallbackVoice.characterId };
        aliasedForCompat.push(`${e.voiceId} → ${fallbackCanonical}（文本已变，mp3 建议重生成）`);
      } else {
        migrationReport.obsolete.push(`${e.voiceId} — 旧 voice_id 不再产出，且无同场景替代`);
      }
    } else {
      migrationReport.obsolete.push(`${e.voiceId} — 旧 voice_id 不再产出，且无同场景替代`);
    }
  }
  migrationReport.aliasedForCompat = aliasedForCompat;

  // ── 补充索引：扫描运行时数据文件中 story-script.md 未覆盖的 voice 引用 ──
  // story-script.md 是设计文档，可能未覆盖所有运行时分支（如 random-events.json
  // 中保留了旧版分支名 event_envoy_reception 而 story-script.md 已重命名为
  // event_envoy_welcome）。这些分支的 mp3 文件已存在于磁盘（旧式命名），
  // 需要在 index 中添加条目，确保运行时 getVoiceUrl() 能解析到文件路径。
  const runtimeDataPaths = [
    join(process.cwd(), 'src', 'assets', 'data', 'narrative-scenes.json'),
    join(process.cwd(), 'src', 'assets', 'data', 'random-events.json'),
  ];
  let supplementaryCount = 0;
  const supplementaryList = [];
  for (const p of runtimeDataPaths) {
    if (!existsSync(p)) continue;
    try {
      const data = JSON.parse(readFileSync(p, 'utf8'));
      // narrative-scenes.json: scenes[].choices[].voice / responseVoice
      // random-events.json: events[].branches[].voice
      const runtimeScenes = data.scenes || [];
      const runtimeEvents = data.events || [];
      for (const scene of runtimeScenes) {
        const sceneCharId = scene.characterId || 'narrator';
        for (const choice of (scene.choices || [])) {
          for (const vId of [choice.voice, choice.responseVoice]) {
            if (vId && !index[vId]) {
              index[vId] = { path: `voice/${vId}.mp3`, character: sceneCharId };
              supplementaryCount++;
              supplementaryList.push(vId);
            }
          }
        }
      }
      for (const event of runtimeEvents) {
        const eventCharId = event.characterId || 'narrator';
        // 事件级 voice（intro/旁白语音，如 events/e1_caravan_intro）
        if (event.voice && !index[event.voice]) {
          index[event.voice] = { path: `voice/${event.voice}.mp3`, character: eventCharId };
          supplementaryCount++;
          supplementaryList.push(event.voice);
        }
        for (const branch of (event.branches || [])) {
          if (branch.voice && !index[branch.voice]) {
            index[branch.voice] = { path: `voice/${branch.voice}.mp3`, character: eventCharId };
            supplementaryCount++;
            supplementaryList.push(branch.voice);
          }
        }
      }
    } catch (e) {
      console.warn(`⚠️  读取 ${p} 失败，跳过补充索引`);
    }
  }
  if (supplementaryCount) {
    console.log(`📋 补充索引：${supplementaryCount} 条（运行时数据中 story-script.md 未覆盖的 voice 引用）`);
    migrationReport.supplementary = supplementaryList;
  }

  // 统计
  const stats = {
    total: voices.length,
    scenes: voices.filter(v => v.voiceId.startsWith('scenes/')).length,
    endings: voices.filter(v => v.voiceId.startsWith('endings/')).length,
    events: voices.filter(v => v.voiceId.startsWith('events/')).length,
    preservedFromLegacy: migrationReport.preserved.length,
    textModified: migrationReport.textModified.length,
    newlyAdded: migrationReport.added.length,
    obsolete: migrationReport.obsolete.length,
    playbackSequences: Object.keys(playbackSequences).length,
  };

  // 构建完整 JSON 文档
  const doc = {
    $schema: 'dialog-voice.v3',
    description: '剧情语音生成清单 + 运行时索引（v3 真正解析 story-script.md，多轮对话拆分）。数据来源：docs/story-script.md §5（主线场景）+ §6（随机事件）',
    version: '3.0.0',
    source: 'docs/story-script.md',
    ttsEngine: 'edge-tts',
    format: 'mp3',
    sampleRate: 24000,
    basePath: 'assets/voice',
    generatedAt: new Date().toISOString().slice(0, 10),
    fieldSchema: {
      voiceId: '语音唯一标识（canonical）。命名规则：scenes/<sc_slug>_d<N>_s<M>（dialogs）| scenes/<sc_slug>_<branch_id>_s<M>（分支）| events/e<N>_<branch>_s<M> | endings/<end_id>_s<M>',
      legacyVoiceId: 'v2 格式迁移匹配的旧 voice_id（向后兼容）',
      compatAlias: '分支 line 1 的旧式 voice_id（无 _s1 后缀），用于向后兼容 narrative-scenes.json / random-events.json 中 choices[].voice 引用。始终添加到 index 作为别名',
      characterId: '说话人角色 ID（对应 characters.json，旁白为 narrator）',
      edgeVoice: 'Edge TTS 语音名称',
      rate: '语速（如 +5%、-20%）',
      pitch: '音调（如 -5Hz、-35Hz）',
      volume: '音量（如 +5%、+10%）',
      emotion: '情感标注（neutral/calm/serious/determined/sad/angry/fearful/hesitant/mysterious/passionate/solemn/narrative）',
      text: '实际朗读文本（表情/动作描述不朗读，仅作情感参考）',
      outputPath: '生成 mp3 的输出路径（相对于 src/assets/）。分支 line 1 使用旧式路径以匹配磁盘已有文件',
      source: '解析来源元数据（sceneId / segmentType / segmentId / lineIndex / speaker / emotionHint）',
    },
    runtimeIndexSchema: {
      'index[voiceId]': '{ path: 相对 src/assets/ 的 mp3 路径, character: 说话人角色 ID }。含三向映射：canonical（新式 _s<M>）、legacy（v2 迁移）、compat（旧式无后缀，narrative-scenes.json / random-events.json 引用）',
    },
    playbackSequenceSchema: {
      'playbackSequences[<sceneId>.<segmentId>]': '该段落多轮对话的 voice_id 有序列表，运行时按序播放。sceneId 对应 narrative-scenes.json 的 scene.id（已做 storyIdAlias 映射）',
    },
    emotionReference: 'docs/story-script.md §5.1.5 C 情感标注参考表',
    stats,
    voices,
    playbackSequences,
    index,
    migrationReport,
  };

  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, JSON.stringify(doc, null, 2) + '\n', 'utf8');

  console.log(`✅ 已生成 ${OUTPUT_PATH}`);
  console.log(`   总计 ${voices.length} 条语音（scenes ${stats.scenes} / endings ${stats.endings} / events ${stats.events}）`);
  console.log(`   播放序列 ${stats.playbackSequences} 组`);
  console.log(`   迁移：preserved ${stats.preservedFromLegacy} / textModified ${stats.textModified} / added ${stats.newlyAdded} / obsolete ${stats.obsolete}`);
  if (migrationReport.obsolete.length) {
    console.log(`\n⚠️  以下旧 voice_id 不再产出（mp3 可清理）：`);
    for (const o of migrationReport.obsolete) console.log(`   ${o}`);
  }
  if (migrationReport.textModified.length) {
    console.log(`\n🔄 以下 voice_id 文本已修正（mp3 需重新生成，文件名不变）：`);
    for (const t of migrationReport.textModified.slice(0, 20)) console.log(`   ${t}`);
    if (migrationReport.textModified.length > 20) console.log(`   ... 共 ${migrationReport.textModified.length} 条`);
  }
}

main();
