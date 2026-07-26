#!/usr/bin/env node
/**
 * 生成 src/assets/data/ 下的运行时数据文件：
 *   - narrative-scenes.json  主线剧情场景 + 结局场景（节点图格式，自动转换）
 *   - random-events.json     随机事件
 *   - tasks.json             任务树（已合并原 side-quests）
 *   - story-effects.json     奖罚指数映射表
 *
 * 数据来源：docs/story-script.md（唯一事实源）
 * 本脚本以 .dbg/ 下 git HEAD 导出的 JSON 作为 story-script.md 的数据化产物参考，
 * 对其进行增强（修正 .png→.jpg 路径、更新描述、新增 effects 引用、节点图自动转换）后输出到 src/assets/data/。
 * 这不是从 git 恢复文件，而是以 story-script.md 为源头重新生成。
 *
 * 节点图自动转换：narrative-scenes.json 不再原样输出 .dbg/git-ns.json，
 * 而是通过 scripts/lib/convert-to-node-graph.mjs 把旧格式 + dialog_voice.json.playbackSequences
 * 转换为节点图格式（dialogue / choice 节点有向图）。详见 docs/story-script.md §5.1.5.F。
 *
 * story-effects.json 是全新文件，从 src/game/story/storyEffects.ts 中提取所有 choiceId
 * 对应的奖罚逻辑，转为可机器执行的 effects DSL。
 *
 * 依赖关系：本脚本依赖 src/assets/data/dialog_voice.json（由 generate-dialog-voice.mjs 生成）。
 * 必须先运行 generate-dialog-voice.mjs，再运行本脚本。
 *
 * 用法: node scripts/generate-story-data.mjs
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { convertNarrativeScenesToNodeGraph } from './lib/convert-to-node-graph.mjs';

const DATA_DIR = join(process.cwd(), 'src', 'assets', 'data');
const DBG_DIR = join(process.cwd(), '.dbg');

// ── 工具函数 ──
function readDbg(name) {
  const p = join(DBG_DIR, name);
  if (!existsSync(p)) {
    console.warn(`⚠️  .dbg/${name} 不存在，跳过`);
    return null;
  }
  return JSON.parse(readFileSync(p, 'utf8'));
}

function readData(name) {
  const p = join(DATA_DIR, name);
  if (!existsSync(p)) {
    console.warn(`⚠️  src/assets/data/${name} 不存在，请先运行 generate-dialog-voice.mjs`);
    return null;
  }
  return JSON.parse(readFileSync(p, 'utf8'));
}

function writeData(name, obj) {
  const p = join(DATA_DIR, name);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  console.log(`✅ 已生成 ${p}`);
}

// 递归把所有 .png 路径替换为 .jpg（与实际资源文件扩展名一致）
function fixPngToJpg(obj) {
  if (typeof obj !== 'object' || obj === null) return obj;
  if (Array.isArray(obj)) return obj.map(fixPngToJpg);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.endsWith('.png')) {
      out[k] = v.slice(0, -4) + '.jpg';
    } else {
      out[k] = fixPngToJpg(v);
    }
  }
  return out;
}

// ── 1. 生成 narrative-scenes.json（节点图格式，自动转换） ──
function generateNarrativeScenes() {
  const src = readDbg('git-ns.json');
  if (!src) return;
  const dialogVoice = readData('dialog_voice.json');
  if (!dialogVoice) {
    console.warn('⚠️  跳过 narrative-scenes.json：缺少 dialog_voice.json 依赖');
    return;
  }
  const converted = convertNarrativeScenesToNodeGraph(src, dialogVoice);
  const out = fixPngToJpg(converted);
  out.$schema = 'narrative-scenes.v2';
  out.version = '2.0.0';
  out.source = 'docs/story-script.md §5 + §5.1.5.F 节点图自动生成';
  out.description = '主线剧情场景数据 - 节点图格式（dialogue/choice 节点有向图）。由 scripts/lib/convert-to-node-graph.mjs 从 .dbg/git-ns.json + dialog_voice.json.playbackSequences 自动生成。';
  writeData('narrative-scenes.json', out);
}

// ── 2. 生成 random-events.json ──

// event.voice 旧命名（events/<exx>_<name>_intro）→ 新命名（events/<exx>_d1_s1）。
// v3 重构后，事件开场旁白按 dialogs-1 段拆分到多个 voice 条目，voice_id 改为
// events/<exx>_d1_s1 形式；.dbg/git-re.json 仍保留旧 _intro 引用，需在生成时重写。
// 副作用：修复后 generate-dialog-voice.mjs 的 supplementary index 不再扫描到
// 旧 _intro 引用，dialog_voice.json 的 21 个孤儿 index 条目会自动消失。
const EVENT_VOICE_RENAME = {
  'events/e1_caravan_intro':         'events/e1_d1_s1',
  'events/e2_plague_intro':          'events/e2_d1_s1',
  'events/e3_envoy_intro':           'events/e3_d1_s1',
  'events/e4_militia_intro':         'events/e4_d1_s1',
  'events/e5_blacksmith_intro':      'events/e5_d1_s1',
  'events/e6_prophecy_intro':        'events/e6_d1_s1',
  'events/e7_locust_intro':          'events/e7_d1_s1',
  'events/e8_scout_intro':           'events/e8_d1_s1',
  'events/e9_cult_intro':            'events/e9_d1_s1',
  'events/e10_merchant_intro':       'events/e10_d1_s1',
  'events/e11_glow_echo_intro':      'events/e11_d1_s1',
  'events/e12_sea_mist_intro':       'events/e12_d1_s1',
  'events/e13_sand_tomb_intro':      'events/e13_d1_s1',
  'events/e14_rift_whisper_intro':   'events/e14_d1_s1',
  'events/e15_old_friend_intro':     'events/e15_d1_s1',
  'events/e16_glow_dream_intro':     'events/e16_d1_s1',
  'events/e17_oath_intro':           'events/e17_d1_s1',
  'events/e18_solstice_intro':       'events/e18_d1_s1',
  'events/e19_flood_intro':          'events/e19_d1_s1',
  'events/e20_missing_intro':        'events/e20_d1_s1',
  'events/e20b_missing_reveal_intro':'events/e20b_d1_s1',
};

// branch.voice 旧命名 → 新命名（canonical voiceId）。
// v3 重构时部分 branchId 在 story-script.md 中改了名（如 event_envoy_reception →
// event_envoy_welcome），但 .dbg/git-re.json 保留了旧 branchId，导致 voice 引用
// 既不在 voices[] 也不在 index 中。映射表把旧引用重写为新的 canonical voiceId。
const BRANCH_VOICE_RENAME = {
  'events/e3_envoy_reception':     'events/e3_envoy_welcome_s1',
  'events/e4_militia_enlist':      'events/e4_volunteers_accept_s1',
  'events/e4_militia_garrison':    'events/e4_volunteers_pay_s1',
  'events/e5_blacksmith_commission':'events/e5_smith_forge_s1',
  'events/e5_blacksmith_refuse':   'events/e5_smith_refuse_s1',
  'events/e6_prophecy_ask':        'events/e6_oracle_ask_s1',
  'events/e6_prophecy_dismiss':    'events/e6_oracle_dismiss_s1',
  'events/e7_locust_relieve':      'events/e7_locust_relief_s1',
  'events/e9_cult_destroy':        'events/e9_cult_raid_s1',
  'events/e9_cult_watch':          'events/e9_cult_ignore_s1',
};

function rewriteEventVoice(voiceId) {
  if (!voiceId) return voiceId;
  return EVENT_VOICE_RENAME[voiceId]
    || BRANCH_VOICE_RENAME[voiceId]
    || voiceId;
}

function generateRandomEvents() {
  const src = readDbg('git-re.json');
  if (!src) return;
  // 重写 event.voice 与 branches[].voice：把 v3 重构前的旧命名替换为 canonical voiceId。
  // 仅做 voice 字段重写，不动 branches 结构、handler、reward 等其他字段。
  const rewritten = {
    ...src,
    events: (src.events || []).map(ev => ({
      ...ev,
      voice: rewriteEventVoice(ev.voice),
      branches: (ev.branches || []).map(b => ({
        ...b,
        voice: rewriteEventVoice(b.voice),
      })),
    })),
  };
  const out = fixPngToJpg(rewritten);
  out.$schema = 'random-events.v2';
  out.version = '2.0.0';
  out.source = 'docs/story-script.md §6';
  out.description = '随机事件数据 - 对应 docs/story-script.md §6 E1-E20 含 E20b 连锁。奖罚逻辑见 story-effects.json。event.voice 与 branches[].voice 已重写为 dialog_voice.json canonical voiceId。';
  writeData('random-events.json', out);
}

// ── 3. 生成 tasks.json（已合并 side-quests） ──
function generateTasks() {
  const src = readDbg('git-tasks.json');
  if (!src) return;
  const out = fixPngToJpg(src);
  out.$schema = 'tasks.v2';
  out.version = '2.0.0';
  out.source = 'docs/story-script.md + docs/quest-design-report.md §4';
  out.description = '任务树数据 - 对应 docs/quest-design-report.md §4 任务系统架构（已合并 side-quests）';
  writeData('tasks.json', out);
}

// ── 4. 生成 story-effects.json（奖罚指数映射表） ──
// 从 src/game/story/storyEffects.ts 中提取所有 choiceId 对应的奖罚逻辑，
// 转为可机器执行的 effects DSL。复杂逻辑（概率、连锁事件、战斗触发）用 special 类型。
function generateStoryEffects() {
  const effects = {
    $schema: 'story-effects.v1',
    version: '1.0.0',
    source: 'docs/story-script.md + src/game/story/storyEffects.ts',
    description: '剧情选择奖罚指数映射表。每个 choiceId 对应一组 effects（可机器执行的奖罚变更）。storyEffects.ts 的 applyEffects() 函数读取此文件执行。',
    effectTypes: {
      resource: '资源变更 { key: gold|wood|ore|gems|sulfur|mercury|food, amount }',
      flag: '旗标置位 { key, value? }（value 默认 true）',
      reputation: '声望变更 { amount }',
      oathBroken: '失誓计数 { amount }',
      heroMaxHp: '英雄最大生命 += { amount }（同时加当前 hp）',
      heroAttack: '英雄攻击力 += { amount }',
      heroHp: '英雄当前生命 += { amount }（正负，下限 1）',
      heroActionPoints: '英雄行动点 += { amount }（正负，下限 0）',
      heroTroopBonus: '英雄兵种永久攻击加成 { unit, amount }',
      heroAddUnit: '英雄加兵 { unit, count }（受领导术上限钳制）',
      heroRemoveUnit: '英雄减兵 { unit, count }',
      heroArmyScale: '英雄全军按比例缩放 { factor }（如 0.9 = -10%）',
      castlePopulation: '城堡人口 += { amount }（正负，下限 0，上限 maxPopulation）',
      castleMaxWallHp: '城墙上限 *= { factor }（同时缩放当前 wallHp）',
      castleWallHp: '城墙当前 += { amount }',
      castleGarrison: '城堡驻军加兵 { unit, count }',
      factionRelation: '势力关系 { target: target|allNonWar|allAlliance, amount }',
      neutralTribesFavor: '中立部落好感 += { amount }',
      declareWarTarget: '宣战目标 { relationDelta, noWarProb? }（noWarProb 为不宣战概率）',
      startPendingBossBattle: '触发待定 Boss 战（读取 storyFlags.pendingBattleEntityId）',
      pendingStoryEvent: '连锁事件 { key, turnsLater, jitter? }（jitter 为随机附加回合）',
      appendRetaliationRaid: '追加报复军 { id, strength, prob? }（prob 为触发概率）',
      appendForeignInvasionWave: '异界入侵 { wave }',
      addTask: '添加/激活任务 { taskId }（幂等：已存在则标记 available，不存在则从 tasks.json 查找并添加）',
      special: '特殊处理 { handler }（回退到 storyEffects.ts 中的 applySpecialEffect）',
    },
    choices: {},
  };

  // ═══ 随机事件奖罚（applyRegisteredEvent）═══
  const eventChoices = {
    // E1 迷途商队
    event_caravan_guard: { reward: '+25 木材 +20 矿石', penalty: '-300 金币', effects: [
      { type: 'resource', key: 'gold', amount: -300 },
      { type: 'resource', key: 'wood', amount: 25 },
      { type: 'resource', key: 'ore', amount: 20 },
    ]},
    event_caravan_tax: { reward: '+650 金币', penalty: '后续商队路线不再来', effects: [
      { type: 'resource', key: 'gold', amount: 650 },
      { type: 'flag', key: 'caravan_taxed' },
    ]},
    // E2 边城疫病
    event_plague_quarantine: { reward: '控制疫情', penalty: '-400 金币', effects: [
      { type: 'resource', key: 'gold', amount: -400 },
      { type: 'flag', key: 'plague_quarantined' },
    ]},
    event_plague_ignore: { reward: '短期产能不减', penalty: '-30 人口；军队 -10%', effects: [
      { type: 'castlePopulation', amount: -30 },
      { type: 'heroArmyScale', factor: 0.9 },
    ]},
    // E3 不请自来的使者
    event_envoy_reception: { reward: '目标势力 +20 关系', penalty: '-100 金币', effects: [
      { type: 'resource', key: 'gold', amount: -100 },
      { type: 'factionRelation', target: 'target', amount: 20 },
    ]},
    event_envoy_insult: { reward: '立威', penalty: '可能立即宣战', effects: [
      { type: 'declareWarTarget', relationDelta: -30, noWarProb: 0.4 },
      { type: 'flag', key: 'envoy_insulted' },
    ]},
    // E4 边境义勇军
    event_militia_enlist: { reward: '+20 枪兵', penalty: '无', effects: [
      { type: 'heroAddUnit', unit: 'pikeman', count: 20 },
    ]},
    event_militia_garrison: { reward: '+400 金币 +10 驻军枪兵', penalty: '失去兵力成长窗口', effects: [
      { type: 'resource', key: 'gold', amount: 400 },
      { type: 'castleGarrison', unit: 'pikeman', count: 10 },
    ]},
    // E5 流亡铸剑师
    event_blacksmith_commission: { reward: '70% 概率 +1 攻击 / 30% 概率 +0', penalty: '-2000 金币', effects: [
      { type: 'resource', key: 'gold', amount: -2000 },
      { type: 'special', handler: 'event_blacksmith_commission' },
    ]},
    // E6 古老预言
    event_prophecy_ask: { reward: '揭示 Boss 弱点', penalty: '-150 金币', effects: [
      { type: 'resource', key: 'gold', amount: -150 },
      { type: 'flag', key: 'knowsBossWeakness' },
    ]},
    // E7 蝗灾歉收
    event_locust_relief: { reward: '稳住粮产', penalty: '-300 金币 -30 粮', effects: [
      { type: 'resource', key: 'gold', amount: -300 },
      { type: 'resource', key: 'food', amount: -30 },
      { type: 'flag', key: 'locust_relieved' },
    ]},
    event_locust_ignore: { reward: '省下开支', penalty: '-200 粮 -15 人口', effects: [
      { type: 'resource', key: 'food', amount: -200 },
      { type: 'castlePopulation', amount: -15 },
    ]},
    // E8 被俘斥候
    event_scout_recruit: { reward: '+5 弓兵', penalty: '目标势力 -15 关系', effects: [
      { type: 'heroAddUnit', unit: 'archer', count: 5 },
      { type: 'factionRelation', target: 'target', amount: -15 },
    ]},
    event_scout_execute: { reward: '立威', penalty: '可能立即宣战', effects: [
      { type: 'declareWarTarget', relationDelta: -30, noWarProb: 0.3 },
      { type: 'flag', key: 'scout_executed' },
    ]},
    // E9 异端祭典
    event_cult_destroy: { reward: '+5 骑士', penalty: '战斗有伤亡风险', effects: [
      { type: 'heroAddUnit', unit: 'Cavalier', count: 5 },
      { type: 'flag', key: 'cult_destroyed' },
    ]},
    event_cult_watch: { reward: '目标势力 +15 关系', penalty: '声望 -10', effects: [
      { type: 'factionRelation', target: 'target', amount: 15 },
      { type: 'reputation', amount: -10 },
      { type: 'flag', key: 'cult_tolerated' },
    ]},
    // E10 流浪商人
    event_merchant_buy: { reward: '80% 概率 +40 木材+40 矿石 / 20% 概率 +10 木材', penalty: '-200 金币', effects: [
      { type: 'resource', key: 'gold', amount: -200 },
      { type: 'special', handler: 'event_merchant_buy' },
    ]},
    // E11 辉光残响
    glow_touch: { reward: '+10 最大生命', penalty: '-1 行动点', effects: [
      { type: 'heroMaxHp', amount: 10 },
      { type: 'heroActionPoints', amount: -1 },
      { type: 'flag', key: 'glowAwakened' },
    ]},
    glow_seal: { reward: '封存水晶', penalty: '无', effects: [
      { type: 'flag', key: 'glow_sealed' },
    ]},
    // E12 海雾之歌
    mist_explore: { reward: '60% 概率揭示异界之歌', penalty: '无', effects: [
      { type: 'special', handler: 'mist_explore' },
    ]},
    mist_burn: { reward: '防患未然', penalty: '声望 -10', effects: [
      { type: 'reputation', amount: -10 },
      { type: 'flag', key: 'mist_burned' },
    ]},
    mist_record: { reward: '记录在册', penalty: '无', effects: [
      { type: 'flag', key: 'mist_recorded' },
    ]},
    // E13 沙下古墓
    tomb_explore: { reward: '稀有装备线索', penalty: '50% 概率 -30 生命', effects: [
      { type: 'flag', key: 'tomb_explored' },
      { type: 'special', handler: 'tomb_explore' },
    ]},
    tomb_seal: { reward: '封墓保平安', penalty: '无', effects: [
      { type: 'flag', key: 'tomb_sealed' },
    ]},
    tomb_rob: { reward: '50% 概率 +200~500 金币', penalty: '50% 概率 -20 生命；失誓 +1', effects: [
      { type: 'flag', key: 'tomb_violator' },
      { type: 'oathBroken', amount: 1 },
      { type: 'special', handler: 'tomb_rob' },
    ]},
    // E14 裂隙低语
    rift_listen: { reward: '揭示魔王真相', penalty: '无', effects: [
      { type: 'flag', key: 'riftListened' },
    ]},
    rift_dismiss: { reward: '拒绝倾听', penalty: '无', effects: [
      { type: 'flag', key: 'rift_refused' },
    ]},
    rift_jail: { reward: '拘留学徒', penalty: '10% 概率触发报复军', effects: [
      { type: 'flag', key: 'rift_jailed' },
      { type: 'appendRetaliationRaid', id: 'cultist_raid', strength: 0.9, prob: 0.1 },
    ]},
    // E15 旧友遗书
    letter_public: { reward: '声望 +20', penalty: '无', effects: [
      { type: 'reputation', amount: 20 },
      { type: 'flag', key: 'letter_public' },
    ]},
    letter_keep: { reward: '+3 攻击', penalty: '无', effects: [
      { type: 'heroAttack', amount: 3 },
      { type: 'flag', key: 'letter_kept' },
    ]},
    letter_burn: { reward: '无', penalty: '声望 -15；失誓 +1', effects: [
      { type: 'reputation', amount: -15 },
      { type: 'oathBroken', amount: 1 },
      { type: 'flag', key: 'letter_burned' },
    ]},
    // E16 辉光之梦
    dream_accept: { reward: '+10 最大生命 +3 攻击', penalty: '下一技能成本惩罚', effects: [
      { type: 'heroMaxHp', amount: 10 },
      { type: 'heroAttack', amount: 3 },
      { type: 'flag', key: 'dreamAccepted' },
      { type: 'flag', key: 'next_skill_cost_penalty', value: 1 },
    ]},
    dream_refuse: { reward: '声望 +10', penalty: '无', effects: [
      { type: 'reputation', amount: 10 },
      { type: 'flag', key: 'dreamRefused' },
    ]},
    dream_question: { reward: '揭示帝王本质', penalty: '无', effects: [
      { type: 'flag', key: 'knowsEmperorEssence' },
    ]},
    // E17 誓言之夜
    oath_renew: { reward: '骑士 +2 攻击加成', penalty: '无', effects: [
      { type: 'heroTroopBonus', unit: 'knights', amount: 2 },
      { type: 'flag', key: 'oath_renewed' },
      { type: 'flag', key: 'knight_attack_bonus', value: 2 },
    ]},
    oath_modify: { reward: '同盟势力 +10 关系', penalty: '无', effects: [
      { type: 'flag', key: 'oath_modified' },
      { type: 'factionRelation', target: 'allAlliance', amount: 10 },
    ]},
    oath_skip: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'oath_skipped' },
    ]},
    // E18 冬至祭典
    solstice_grand: { reward: '声望 +15 +10 人口', penalty: '-300 金币 -50 粮', effects: [
      { type: 'resource', key: 'gold', amount: -300 },
      { type: 'resource', key: 'food', amount: -50 },
      { type: 'reputation', amount: 15 },
      { type: 'castlePopulation', amount: 10 },
    ]},
    solstice_frugal: { reward: '+200 金币 +30 粮', penalty: '声望 -5', effects: [
      { type: 'resource', key: 'gold', amount: 200 },
      { type: 'resource', key: 'food', amount: 30 },
      { type: 'reputation', amount: -5 },
    ]},
    solstice_shared: { reward: '同盟势力 +15 关系', penalty: '-100 金币', effects: [
      { type: 'resource', key: 'gold', amount: -100 },
      { type: 'factionRelation', target: 'allAlliance', amount: 15 },
    ]},
    // E19 春汛洪水
    flood_dike: { reward: '+80 粮', penalty: '-400 金币 -8 人口', effects: [
      { type: 'resource', key: 'gold', amount: -400 },
      { type: 'resource', key: 'food', amount: 80 },
      { type: 'castlePopulation', amount: -8 },
    ]},
    flood_divert: { reward: '+15 人口', penalty: '-100 粮', effects: [
      { type: 'resource', key: 'food', amount: -100 },
      { type: 'castlePopulation', amount: 15 },
    ]},
    flood_natural: { reward: '无', penalty: '-200 粮 -20 人口', effects: [
      { type: 'resource', key: 'food', amount: -200 },
      { type: 'castlePopulation', amount: -20 },
    ]},
    // E20 连串失踪
    missing_investigate: { reward: '开启 E20b 连锁', penalty: '-5 骑士', effects: [
      { type: 'heroRemoveUnit', unit: 'Cavalier', count: 5 },
      { type: 'flag', key: 'missing_investigated' },
      { type: 'pendingStoryEvent', key: 'E20b', turnsLater: 3, jitter: 3 },
    ]},
    missing_ignore: { reward: '+250 城墙', penalty: '10% 概率触发报复军', effects: [
      { type: 'castleWallHp', amount: 250 },
      { type: 'castleMaxWallHp', factor: 1.0 }, // 耐久扩大 10 倍后等价于原来的 +25
      { type: 'flag', key: 'missing_ignored' },
      { type: 'appendRetaliationRaid', id: 'missing_crisis', strength: 1.15, prob: 0.1 },
    ]},
    missing_blame: { reward: '嫁祸', penalty: '目标势力 -30 关系', effects: [
      { type: 'factionRelation', target: 'target', amount: -30 },
      { type: 'flag', key: 'missing_blamed' },
    ]},
    // E20b 暗影真凶
    reveal_war: { reward: '声望 +10', penalty: '目标势力 -10 关系（可能宣战）', effects: [
      { type: 'factionRelation', target: 'target', amount: -10 },
      { type: 'declareWarTarget', relationDelta: -10, noWarProb: 0 },
      { type: 'reputation', amount: 10 },
    ]},
    reveal_blackmail: { reward: '+500 金币', penalty: '目标势力 -20 关系；30% 概率报复军', effects: [
      { type: 'factionRelation', target: 'target', amount: -20 },
      { type: 'resource', key: 'gold', amount: 500 },
      { type: 'appendRetaliationRaid', id: 'blackmail_raid', strength: 1.25, prob: 0.3 },
    ]},
    reveal_alliance: { reward: '目标势力 +20 关系', penalty: '声望 -5', effects: [
      { type: 'factionRelation', target: 'target', amount: 20 },
      { type: 'reputation', amount: -5 },
      { type: 'special', handler: 'reveal_alliance' },
    ]},
  };

  // ═══ 主线选择奖罚（applyNarrativeChoice）═══
  const narrativeChoices = {
    act1_diplo: { reward: '目标势力 +15 关系', penalty: '无', effects: [
      { type: 'factionRelation', target: 'target', amount: 15 },
    ]},
    act1_raid: { reward: '追加弱劫掠队', penalty: '目标势力 -5 关系', effects: [
      { type: 'special', handler: 'appendWeakRaid' },
      { type: 'factionRelation', target: 'target', amount: -5 },
    ]},
    t1_resolve: { reward: '+5 攻击', penalty: '无', effects: [
      { type: 'heroAttack', amount: 5 },
    ]},
    t1_doubt: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 't1_doubt' },
      { type: 'addTask', taskId: 'Q_royal_tomb' },
    ]},
    p1_free: { reward: '巫妖 Boss HP ×0.9', penalty: '无', effects: [
      { type: 'flag', key: 'p1_freePromise' },
      { type: 'flag', key: 'lichBossHpMultiplier', value: 0.9 },
    ]},
    p1_kill: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'p1_kill' },
    ]},
    p1_doubt: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'p1_doubt' },
    ]},
    p2_promise: { reward: '龙皇 Boss HP ×0.9', penalty: '无', effects: [
      { type: 'flag', key: 'p2_promise' },
      { type: 'flag', key: 'dragonBossHpMultiplier', value: 0.9 },
    ]},
    p2_kill: { reward: '无', penalty: 'enemy_1 关系 -20', effects: [
      { type: 'flag', key: 'p2_refused' },
      { type: 'factionRelation', target: 'enemy_1', amount: -20 },
    ]},
    p2_research: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'p2_research_selected' },
      { type: 'addTask', taskId: 'Q_seal_research' },
    ]},
    p3_acknowledge: { reward: '魔王 Boss HP ×0.92', penalty: '无', effects: [
      { type: 'flag', key: 'p3_acknowledge' },
      { type: 'flag', key: 'demonBossHpMultiplier', value: 0.92 },
    ]},
    p3_seal: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'p3_seal' },
    ]},
    p3_ask_origin: { reward: '揭示异界起源', penalty: '无', effects: [
      { type: 'flag', key: 'knowsForeignOrigin' },
    ]},
    boss_lich_parley: { reward: '揭示魂渊真相；巫妖 Boss HP ×0.85', penalty: '无', effects: [
      { type: 'flag', key: 'knowsSoulAbyss' },
      { type: 'flag', key: 'lichLore' },
      { type: 'special', handler: 'boss_lich_parley' },
      { type: 'startPendingBossBattle' },
    ]},
    boss_dragon_parley: { reward: '揭示龙皇真相；enemy_1 可招募', penalty: '无', effects: [
      { type: 'flag', key: 'dragonLore' },
      { type: 'flag', key: 'enemy_1_recruitable' },
      { type: 'startPendingBossBattle' },
    ]},
    boss_demon_parley: { reward: '揭示魔王真相；异界斥候可叛逃', penalty: '无', effects: [
      { type: 'flag', key: 'demonLore' },
      { type: 'flag', key: 'foreignDefectableScout' },
      { type: 'startPendingBossBattle' },
    ]},
    boss_lich_fight: { reward: '无', penalty: '无', effects: [
      { type: 'startPendingBossBattle' },
    ]},
    boss_dragon_fight: { reward: '无', penalty: '无', effects: [
      { type: 'startPendingBossBattle' },
    ]},
    boss_demon_fight: { reward: '无', penalty: '无', effects: [
      { type: 'startPendingBossBattle' },
    ]},
    t2_lich: { reward: '揭示巫妖起源', penalty: '无', effects: [
      { type: 'flag', key: 'knowsLichOrigin' },
      { type: 'addTask', taskId: 'Q_lich_origin' },
    ]},
    t2_dragon: { reward: '揭示龙皇起源', penalty: '无', effects: [
      { type: 'flag', key: 'knowsDragonOrigin' },
      { type: 'addTask', taskId: 'Q_dragon_origin' },
    ]},
    t2_regent: { reward: '揭示摄政官身份', penalty: '无', effects: [
      { type: 'flag', key: 'knowsRegent' },
    ]},
    t2_rest: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 't2_rest' },
    ]},
    soul_pray: { reward: '+15 最大生命', penalty: '无', effects: [
      { type: 'heroMaxHp', amount: 15 },
      { type: 'flag', key: 'soulPray' },
    ]},
    soul_direct: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 'soul_direct' },
    ]},
    emperor_resonate: { reward: '帝王 Boss HP ×0.85', penalty: '无', effects: [
      { type: 'flag', key: 'emperorResonance' },
      { type: 'flag', key: 'emperorBossHpMultiplier', value: 0.85 },
      { type: 'startPendingBossBattle' },
    ]},
    emperor_pray: { reward: '帝王跳过首回合', penalty: '无', effects: [
      { type: 'flag', key: 'emperorPray' },
      { type: 'flag', key: 'emperorSkipFirstTurn' },
      { type: 'startPendingBossBattle' },
    ]},
    emperor_regent: { reward: '揭示摄政官真相；战后加入', penalty: '无', effects: [
      { type: 'flag', key: 'regentRevealed' },
      { type: 'flag', key: 'regentJoinAfterBattle' },
      { type: 'startPendingBossBattle' },
    ]},
    emperor_refuse: { reward: '无', penalty: '走向 end_refusal 结局', effects: [
      { type: 'flag', key: 'refusedSword' },
      { type: 'flag', key: 'ending_requested', value: 'end_refusal' },
    ]},
    emperor_fight: { reward: '无', penalty: '无', effects: [
      { type: 'startPendingBossBattle' },
    ]},
    soul_purify: { reward: '净化帝王魂魄', penalty: '无', effects: [
      { type: 'flag', key: 'soulPurified' },
      { type: 'flag', key: 'soulDecisionMade' },
    ]},
    soul_merge: { reward: '融合帝王魂魄', penalty: '无', effects: [
      { type: 'flag', key: 'soulMerged' },
      { type: 'flag', key: 'soulDecisionMade' },
    ]},
    t3_king: { reward: '+5 攻击', penalty: '无', effects: [
      { type: 'heroAttack', amount: 5 },
      { type: 'flag', key: 't3_king' },
    ]},
    t3_republic: { reward: '无', penalty: '无', effects: [
      { type: 'flag', key: 't3_republic' },
      { type: 'addTask', taskId: 'Q_federation_pact' },
    ]},
    t3_warning: { reward: '提前揭示异界', penalty: '无', effects: [
      { type: 'flag', key: 'knowsForeignEarly' },
    ]},
    reforge_castle: { reward: '城墙 ×1.1；获得帝王剑', penalty: '无', effects: [
      { type: 'castleMaxWallHp', factor: 1.1 },
      { type: 'special', handler: 'set_hasEmperorSword' },
      { type: 'flag', key: 'swordReforged' },
      { type: 'flag', key: 'reforgeAtCastle' },
    ]},
    reforge_field: { reward: '全势力 +8 关系；获得帝王剑', penalty: '无', effects: [
      { type: 'factionRelation', target: 'allNonWar', amount: 8 },
      { type: 'special', handler: 'set_hasEmperorSword' },
      { type: 'flag', key: 'swordReforged' },
      { type: 'flag', key: 'reforgeAtField' },
    ]},
    unify_solo: { reward: '开启统一主线', penalty: '无', effects: [
      { type: 'flag', key: 'unify_solo' },
      { type: 'addTask', taskId: 'unify_conquest' },
    ]},
    unify_allied: { reward: '开启联邦主线', penalty: '无', effects: [
      { type: 'flag', key: 'unify_allied' },
      { type: 'addTask', taskId: 'unify_federation' },
    ]},
    uprising_solo: { reward: '开启异军主线', penalty: '异界入侵第 1 波', effects: [
      { type: 'flag', key: 'uprising_solo' },
      { type: 'flag', key: 'foreign_invasion_started' },
      { type: 'flag', key: 'foreign_invasion_wave', value: 1 },
      { type: 'appendForeignInvasionWave', wave: 1 },
    ]},
    uprising_allied: { reward: '开启异军主线（有盟友）', penalty: '异界入侵第 1 波', effects: [
      { type: 'flag', key: 'uprising_allied' },
      { type: 'flag', key: 'foreign_invasion_started' },
      { type: 'flag', key: 'foreign_invasion_wave', value: 1 },
      { type: 'appendForeignInvasionWave', wave: 1 },
    ]},
  };

  // ═══ 支线任务奖罚（applySideQuestChoice）═══
  const sideQuestChoices = {
    feud_mediate: { reward: '两部落好感 +15', penalty: '耗时', effects: [
      { type: 'neutralTribesFavor', amount: 15 },
      { type: 'flag', key: 'tribe_feud_mediate' },
    ]},
    feud_side_a: { reward: '部落 A 归顺', penalty: '部落 B 敌对', effects: [
      { type: 'special', handler: 'feud_side_a' },
      { type: 'flag', key: 'tribe_feud_partisan' },
    ]},
    feud_side_b: { reward: '部落 B 归顺', penalty: '部落 A 敌对', effects: [
      { type: 'special', handler: 'feud_side_b' },
      { type: 'flag', key: 'tribe_feud_partisan' },
    ]},
    feud_ignore: { reward: '无', penalty: '所有部落好感-10', effects: [
      { type: 'neutralTribesFavor', amount: -10 },
    ]},
    exile_accept: { reward: '+5 深渊战士 +1 裂隙法师', penalty: '无', effects: [
      { type: 'heroAddUnit', unit: 'AbyssWarrior', count: 5 },
      { type: 'heroAddUnit', unit: 'RiftMage', count: 1 },
      { type: 'flag', key: 'grim_recruited' },
    ]},
    exile_trial: { reward: '60% 概率 +4 深渊战士 / 40% 概率 -35 生命', penalty: '无', effects: [
      { type: 'special', handler: 'exile_trial' },
    ]},
    exile_reject: { reward: 'enemy_3 +20 关系', penalty: '部落好感 -15；失誓 +1', effects: [
      { type: 'factionRelation', target: 'enemy_3', amount: 20 },
      { type: 'neutralTribesFavor', amount: -15 },
      { type: 'oathBroken', amount: 1 },
      { type: 'flag', key: 'exile_betrayed' },
    ]},
    relic_buy: { reward: '声望 +5', penalty: '-800 金币', effects: [
      { type: 'resource', key: 'gold', amount: -800 },
      { type: 'reputation', amount: 5 },
      { type: 'flag', key: 'relic_thief' },
    ]},
    relic_raid: { reward: '+200 金币', penalty: '目标势力 -20 关系；失誓 +1', effects: [
      { type: 'resource', key: 'gold', amount: 200 },
      { type: 'factionRelation', target: 'target', amount: -20 },
      { type: 'oathBroken', amount: 1 },
      { type: 'flag', key: 'relic_thief' },
      { type: 'flag', key: 'relic_violator' },
    ]},
    relic_diplomacy: { reward: '有盟友则获得遗物', penalty: '无盟友则 -300 金币', effects: [
      { type: 'special', handler: 'relic_diplomacy' },
    ]},
    bounty_accept: { reward: '+1000 金币', penalty: '目标势力 +10 关系', effects: [
      { type: 'resource', key: 'gold', amount: 1000 },
      { type: 'factionRelation', target: 'target', amount: 10 },
      { type: 'flag', key: 'bounty_target' },
    ]},
    bounty_share: { reward: '+400 金币；声望 +15', penalty: '部落好感 +5', effects: [
      { type: 'resource', key: 'gold', amount: 400 },
      { type: 'reputation', amount: 15 },
      { type: 'neutralTribesFavor', amount: 5 },
      { type: 'flag', key: 'bounty_target' },
    ]},
    bounty_refuse: { reward: '+3 盗匪', penalty: '目标势力 -10 关系', effects: [
      { type: 'factionRelation', target: 'target', amount: -10 },
      { type: 'heroAddUnit', unit: 'Bandit', count: 3 },
      { type: 'flag', key: 'bounty_target' },
    ]},
    tomb_pray: { reward: '+20 最大生命', penalty: '无', effects: [
      { type: 'heroMaxHp', amount: 20 },
      { type: 'flag', key: 'tomb_prayed' },
    ]},
    tomb_question: { reward: '揭示帝王本质', penalty: '无', effects: [
      { type: 'flag', key: 'knowsEmperorEssence' },
    ]},
    seal_book_found: { reward: '解锁 Boss 2 替代路径', penalty: '无', effects: [
      { type: 'flag', key: 'sealBookFound' },
      { type: 'flag', key: 'boss_2_alt_path_unlocked' },
    ]},
    pact_sign: { reward: '同盟势力关系 = 100', penalty: '无', effects: [
      { type: 'flag', key: 'federation_signed' },
      { type: 'factionRelation', target: 'allAlliance', amount: 100 },
    ]},
  };

  effects.choices = { ...eventChoices, ...narrativeChoices, ...sideQuestChoices };
  writeData('story-effects.json', effects);
  console.log(`   story-effects.json: ${Object.keys(effects.choices).length} 个 choiceId 的奖罚映射`);
}

// ── 主流程 ──
console.log('开始生成 src/assets/data/ 下的运行时数据文件...\n');
generateNarrativeScenes();
generateRandomEvents();
generateTasks();
generateStoryEffects();
console.log('\n所有数据文件生成完毕。');
