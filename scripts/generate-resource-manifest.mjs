#!/usr/bin/env node
/**
 * 生成 src/assets/data/resource-manifest.json 和 src/assets/data/characters.json
 *
 * 数据来源：
 * - resource-manifest.json：扫描 src/assets/{images,bgm,sfx}/ 下的实际资源文件，
 *   结合 docs/story-script.md §5.1.5 A/B 的场景需求表和角色视觉特征锚点表。
 * - characters.json：基于 docs/story-script.md §5.1 角色声音总表的口吻描述 +
 *   §5.1.5 A 角色视觉特征锚点表 + generate-dialog-voice.mjs 中的音色参数。
 *
 * v2.0.0 变更：
 * - 图片路径统一使用 .jpg（与实际资源文件扩展名一致）
 * - 移除 voiceManifest 字段（语音索引已合并到 dialog_voice.json）
 * - characters.json 音色参数与 generate-dialog-voice.mjs 严格一致
 *
 * 用法: node scripts/generate-resource-manifest.mjs
 */
import { writeFileSync, mkdirSync, readdirSync, existsSync } from 'fs';
import { join, extname } from 'path';

const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');
const ASSETS_DIR = join(process.cwd(), 'src', 'assets');

// ── 工具：扫描目录下指定扩展名的文件 ──
function scanDir(dir, exts) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && exts.includes(extname(e.name).slice(1)))
    .map(e => e.name);
}

function baseName(name) {
  return name.replace(/\.[^.]+$/, '');
}

// ── 1. 生成 resource-manifest.json ──
function generateResourceManifest() {
  // 扫描图片资源
  const scenesDir = join(ASSETS_DIR, 'images', 'scenes');
  const portraitsDir = join(ASSETS_DIR, 'images', 'portraits');
  const endingsDir = join(ASSETS_DIR, 'images', 'endings');
  const bgmDir = join(ASSETS_DIR, 'bgm');
  const sfxDir = join(ASSETS_DIR, 'sfx');

  const sceneFiles = scanDir(scenesDir, ['jpg', 'jpeg', 'png', 'webp']);
  const portraitFiles = scanDir(portraitsDir, ['jpg', 'jpeg', 'png', 'webp']);
  const endingFiles = scanDir(endingsDir, ['jpg', 'jpeg', 'png', 'webp']);
  const bgmFiles = scanDir(bgmDir, ['mp3', 'ogg', 'wav']);
  const sfxFiles = scanDir(sfxDir, ['wav', 'mp3', 'ogg']);

  // 构建 scenes 映射
  const scenes = {};
  for (const f of sceneFiles) {
    const id = baseName(f);
    scenes[id] = { path: `images/scenes/${f}`, prompt: '见 image_prompt.txt', status: 'ready' };
  }
  // 补充 story-script.md §5.1.5 B 中定义但尚未生成的场景 key（status: pending）
  const requiredScenes = [
    'prologue', 'act1', 'transition_1', 'transition_2', 'transition_3',
    'pre_lich', 'pre_dragon', 'pre_demon',
    'boss_lich', 'boss_dragon', 'boss_demon',
    'soul_abyss', 'boss_emperor', 'boss_emperor_reveal',
    'regent_truth', 'sword_reforge', 'unify', 'uprising',
  ];
  for (const id of requiredScenes) {
    if (!scenes[id]) {
      scenes[id] = { path: `images/scenes/${id}.jpg`, prompt: '见 image_prompt.txt', status: 'pending' };
    }
  }

  // 构建 portraits 映射
  const portraits = {};
  for (const f of portraitFiles) {
    const id = baseName(f);
    portraits[id] = { path: `images/portraits/${f}`, prompt: '见 image_prompt.txt', status: 'ready' };
  }
  // 补充 story-script.md §5.1.5 A 中定义的角色 key
  const requiredPortraits = [
    'roland', 'roland_coronation', 'adrian', 'ezel',
    'lich_king', 'karthus', 'dragon_emperor', 'vera', 'seraphim',
    'abyss_demon', 'ignis', 'grim', 'emperor_soul',
    'foreign_commander', 'blind_prophet', 'caravan_leader',
  ];
  for (const id of requiredPortraits) {
    if (!portraits[id]) {
      portraits[id] = { path: `images/portraits/${id}.jpg`, prompt: '见 image_prompt.txt', status: 'pending' };
    }
  }

  // 构建 endings 映射
  const endings = {};
  for (const f of endingFiles) {
    const id = baseName(f);
    endings[id] = { path: `images/endings/${f}`, prompt: '见 image_prompt.txt', status: 'ready' };
  }
  const requiredEndings = [
    'end_monarch', 'end_republic', 'end_uprising_monarch', 'end_uprising_republic',
    'end_purify_mercy', 'end_refusal', 'end_regent', 'end_lonely', 'end_defeat',
  ];
  for (const id of requiredEndings) {
    if (!endings[id]) {
      endings[id] = { path: `images/endings/${id}.jpg`, prompt: '见 image_prompt.txt', status: 'pending' };
    }
  }

  // 构建 BGM 映射
  const bgmManifest = {};
  const bgmDescriptions = {
    menu: '主菜单背景音乐',
    map: '大地图探索音乐',
    battle_normal: '普通战斗音乐',
    battle_boss: 'Boss 战斗音乐',
    battle_emperor: '帝王魂魄战音乐',
    story_emotional: '情感剧情音乐',
    story_tense: '紧张剧情音乐',
    ending_glory: '辉煌结局音乐',
    ending_lonely: '孤独结局音乐',
    ending_mercy: '慈悲结局音乐',
  };
  for (const f of bgmFiles) {
    const id = baseName(f);
    // 跳过 _old / _new / _temp 等备份文件
    if (/_old$|_new$|_temp$/.test(id)) continue;
    bgmManifest[id] = { path: `bgm/${f}`, description: bgmDescriptions[id] || '', status: 'ready' };
  }
  // 补充缺失的 BGM key
  for (const [id, desc] of Object.entries(bgmDescriptions)) {
    if (!bgmManifest[id]) {
      bgmManifest[id] = { path: `bgm/${id}.mp3`, description: desc, status: 'pending' };
    }
  }

  // 构建 SFX 映射
  const sfxManifest = {};
  const sfxDescriptions = {
    click: '按钮点击',
    hover: '悬停反馈',
    battle_hit: '战斗命中',
    battle_miss: '战斗未命中',
    battle_critical: '暴击',
    level_up: '升级',
    quest_complete: '任务完成',
    quest_new: '新任务',
    gold_gain: '获得金币',
    hero_recruit: '招募英雄',
    castle_build: '建造完成',
    diplomacy_success: '外交成功',
    war_declare: '宣战',
    sword_reforge: '重铸剑',
    shard_collect: '收集碎片',
  };
  for (const f of sfxFiles) {
    const id = baseName(f);
    sfxManifest[id] = { path: `sfx/${f}`, description: sfxDescriptions[id] || '' };
  }
  // 补充缺失的 SFX key
  for (const [id, desc] of Object.entries(sfxDescriptions)) {
    if (!sfxManifest[id]) {
      sfxManifest[id] = { path: `sfx/${id}.wav`, description: desc };
    }
  }

  const manifest = {
    $schema: 'resource-manifest.v2',
    description: '游戏资源总清单 - 集中管理所有图片、BGM、SFX 路径映射，由游戏运行时读取。语音索引见 dialog_voice.json',
    version: '2.0.0',
    source: 'docs/story-script.md §5.1.5 A/B + 实际资源文件扫描',
    lastUpdated: '2026-07-19',
    basePaths: {
      images: 'assets/images',
      bgm: 'assets/bgm',
      sfx: 'assets/sfx',
    },
    imageManifest: {
      scenes,
      portraits,
      endings,
    },
    bgmManifest,
    sfxManifest,
  };

  const p = join(DATA_DIR, 'resource-manifest.json');
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(p, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`✅ 已生成 ${p}`);
  console.log(`   scenes: ${Object.keys(scenes).length} 项 (${sceneFiles.length} 实际文件)`);
  console.log(`   portraits: ${Object.keys(portraits).length} 项 (${portraitFiles.length} 实际文件)`);
  console.log(`   endings: ${Object.keys(endings).length} 项 (${endingFiles.length} 实际文件)`);
  console.log(`   bgm: ${Object.keys(bgmManifest).length} 项 (${bgmFiles.length} 实际文件)`);
  console.log(`   sfx: ${Object.keys(sfxManifest).length} 项 (${sfxFiles.length} 实际文件)`);
}

// ── 2. 生成 characters.json ──
// 基于 docs/story-script.md §5.1 角色声音总表 + §5.1.5 A 角色视觉特征锚点表
// 音色参数与 generate-dialog-voice.mjs 严格一致
function generateCharacters() {
  // 角色视觉特征锚点表（来自 §5.1.5 A）
  const visualAnchors = {
    roland: 'young king wearing silver plate armor with griffin emblem, royal blue cape, silver crown, short dark blonde hair, blue eyes with faint starlight',
    roland_coronation: 'young king in white and gold coronation robes, tall golden crown with griffin motifs, ceremonial scepter',
    adrian: 'elderly regent with long white beard, dark purple and gold ceremonial robes, ancient signet ring',
    ezel: 'knight commander in polished silver plate armor with griffin crest, red cape, battle scar on cheek',
    lich_king: 'ancient lich king, skeletal face, glowing blue eye sockets, tattered dark purple robes, frozen bone crown',
    karthus: 'death knight in blackened armor with frost patterns, cold blue glowing eyes, tattered grey cloak',
    dragon_emperor: 'massive ancient red dragon, molten lava scales, furnace-burning eyes, sharp backward-curving horns',
    vera: 'young shadow queen, long dark hair with silver streaks, black and silver gown with dragon scale shoulders',
    seraphim: 'sinister archbishop, gaunt face, red and black ceremonial robes with dragon cult symbols, tall mitre',
    abyss_demon: 'demonic lord, shadowy form, glowing purple eyes, twisted upward horns, cracked obsidian skin',
    ignis: 'blind high priest, eyes scarred shut with ritual scars, deep red ceremonial robes, glowing purple staff',
    grim: 'burly blacksmith, burn scars on face, leather apron over grey shirt, holding blacksmith hammer',
    emperor_soul: 'translucent spectral king, ancient crown floating above head, glowing golden-white form, spectral sword from chest',
    foreign_commander: 'foreign commander, exotic high cheekbones, deep green and bronze foreign armor, peculiar helmet',
    blind_prophet: 'ancient blind prophetess, white blindfold, long grey hair, tattered grey robes, carved wooden staff',
    caravan_leader: 'desert caravan leader, tan turban, earth-toned merchant robes, leather satchel, brass compass',
  };

  // 角色音色参数（与 generate-dialog-voice.mjs 严格一致）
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

  // 角色信息（来自 §5.1 角色声音总表）
  const roster = [
    { id: 'roland', name: '罗兰', title: '狮鹫王国继承人', portrait: '👑', faction: 'player', tone: '坚定、略带自省', sampleLine: '剑会回应改变这片土地的人——那便从我脚下的路开始。', gender: 'male' },
    { id: 'adrian', name: '阿德里安', title: '摄政官', portrait: '⚜️', faction: 'player', tone: '苍老、郑重，偶带迟疑', sampleLine: '北境三股暗影正在合拢，孩子。你不是来夺权的，你是来缝合大陆的。', gender: 'male' },
    { id: 'ezel', name: '伊泽尔', title: '狮鹫骑士团团长', portrait: '🛡️', faction: 'player', tone: '直率、骑士本分', sampleLine: '罗兰，誓言立国三百年，不是为了让你今天破誓换个兵种。', gender: 'male' },
    { id: 'lich_king', name: '巫妖之王', title: '三灾之一 · 寒霜低语者', portrait: '💀', faction: 'enemy_2', tone: '空洞、"吾等"，回避本名', sampleLine: '凡躯的君王啊，你收走的每一片寒霜，都是吾从英雄王尸骨上剥下的。', gender: 'male' },
    { id: 'karthus', name: '卡尔萨斯', title: '死亡骑士', portrait: '⚔️', faction: 'enemy_2', tone: '沉默、字少而重，偶现残忆', sampleLine: '……我曾为王持剑。如今……记不清了。杀了我罢。', gender: 'male' },
    { id: 'dragon_emperor', name: '赤焰龙皇', title: '三灾之一 · 焰主', portrait: '🐉', faction: 'enemy_1', tone: '傲慢、炽烈，背后藏悲', sampleLine: '本皇焚过百座王城。你的狮鹫，不过是下一道加餐的炭火。', gender: 'male' },
    { id: 'vera', name: '薇拉', title: '暗影女王', portrait: '🌙', faction: 'enemy_1', tone: '隐忍、欲言又止', sampleLine: '龙皇要盟约，我便给。族人不死，比什么都重要。', gender: 'female' },
    { id: 'seraphim', name: '赛拉菲姆', title: '大主教', portrait: '🕯️', faction: 'enemy_1', tone: '阴鸷、教条', sampleLine: '血祭乃封印之基。停止献祭的那天，便是龙皇挣脱之时——你想看到的，是这个吗？', gender: 'male' },
    { id: 'abyss_demon', name: '深渊魔王', title: '三灾之一 · 辉光下的暗影', portrait: '👹', faction: 'enemy_3', tone: '回响、蛊惑，初露孤独', sampleLine: '魔王在裂隙那端低语——他允诺，把这片大陆烧成献给你我的祭坛。', gender: 'male' },
    { id: 'ignis', name: '伊格尼斯', title: '大祭司', portrait: '🔮', faction: 'enemy_3', tone: '盲目、虔诚到令人不安', sampleLine: '魔王不是灾，魔王是答案。你听不见裂隙的回响，是因为你还闭着眼睛。', gender: 'male' },
    { id: 'grim', name: '格瑞姆', title: '流亡铸剑师', portrait: '⚒️', faction: 'neutral', tone: '粗豪、悔恨', sampleLine: '我屠过村子，也救过村子。罗兰，给我一条路走——我不要做炼狱武士长了。', gender: 'male' },
    { id: 'emperor_soul', name: '帝王魂魄', title: '奥兰多之剑魂', portrait: '👑', faction: 'neutral', tone: '远古、慈悲而威严，渐显温度', sampleLine: '吾以剑魂之姿守望千年。重铸吾身者，须先决定：以吾之力镇世，还是与吾共分这山河？', gender: 'male' },
    { id: 'foreign_commander', name: '异界统帅', title: '海外军团统帅', portrait: '🌊', faction: 'foreign', tone: '冷峻、外来者，存旧忆', sampleLine: '你们的王座之争，不过是给我们的登陆铺了红毯。南方，从现在起姓"异界"。', gender: 'male' },
    { id: 'blind_prophet', name: '盲眼先知', title: '谜语先知', portrait: '🔮', faction: 'neutral', tone: '谜语、押韵', sampleLine: '三灾未醒时，剑已在等主。莫问归路远，问心能承苦。', gender: 'female' },
    { id: 'caravan_leader', name: '商队领队', title: '沙下商队', portrait: '🐫', faction: 'neutral', tone: '世故、带着沙漠口音', sampleLine: '客官，沙下有智者的旧梦，也有死人的新怨——你想买哪一种？', gender: 'male' },
    { id: 'narrator', name: '旁白', title: '全知视角', portrait: '📜', faction: 'neutral', tone: '全知视角、沉稳', sampleLine: '风自狮鹫崖的海面吹上城墙，吹动了你加冕披风的金边。', gender: 'male' },
  ];

  const characters = roster.map(c => {
    const v = voiceParams[c.id] || voiceParams.narrator;
    return {
      id: c.id,
      name: c.name,
      title: c.title,
      portrait: c.portrait,
      portraitImage: `portraits/${c.id}`,
      visualAnchor: visualAnchors[c.id] || visualAnchors[c.id.split('_')[0]] || '',
      faction: c.faction,
      tone: c.tone,
      voice: {
        edgeVoice: v.edgeVoice,
        rate: v.rate,
        pitch: v.pitch,
        volume: v.volume,
        gender: c.gender,
      },
      sampleLine: c.sampleLine,
    };
  });

  const doc = {
    $schema: 'characters.v2',
    description: '角色配置 - 含肖像、声音参数（Edge TTS）、口吻设定、视觉特征锚点。游戏运行时读取用于剧情演出；语音生成时读取用于 TTS 参数',
    version: '2.0.0',
    source: 'docs/story-script.md §5.1 角色声音总表 + §5.1.5 A 角色视觉特征锚点表',
    ttsEngine: 'edge-tts',
    defaultLang: 'zh-CN',
    characters,
  };

  const p = join(DATA_DIR, 'characters.json');
  writeFileSync(p, JSON.stringify(doc, null, 2) + '\n', 'utf8');
  console.log(`✅ 已生成 ${p}`);
  console.log(`   ${characters.length} 个角色配置`);
}

// ── 主流程 ──
console.log('开始生成 resource-manifest.json 和 characters.json...\n');
generateResourceManifest();
generateCharacters();
console.log('\n资源清单与角色配置生成完毕。');
