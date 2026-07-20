#!/usr/bin/env node
/**
 * 验证 dialog_voice.json 的 playbackSequences 与 index 完整性
 * - 所有 playbackSequences 中的 voice_id 必须能在 index 中解析
 * - 统计 dialogs-N（开场）与分支序列数量
 * - 检测 narrative-scenes.json 的 scene id 是否都有对应的 dialogs-1 序列
 */
import { readFileSync } from 'fs';

const voicePath = new URL('../src/assets/data/dialog_voice.json', import.meta.url);
const scenesPath = new URL('../src/assets/data/narrative-scenes.json', import.meta.url);
const eventsPath = new URL('../src/assets/data/random-events.json', import.meta.url);

const dv = JSON.parse(readFileSync(voicePath, 'utf8'));
const ns = JSON.parse(readFileSync(scenesPath, 'utf8'));
const re = JSON.parse(readFileSync(eventsPath, 'utf8'));

const ps = dv.playbackSequences || {};
const idx = dv.index || {};

let missing = [];
let totalRefs = 0;
let dialogSeqCount = 0;
let branchSeqCount = 0;

for (const key in ps) {
  const isDialog = key.endsWith('.dialogs-1') || /\.dialogs-\d+$/.test(key);
  if (isDialog) dialogSeqCount++; else branchSeqCount++;
  for (const v of ps[key]) {
    totalRefs++;
    if (!idx[v]) missing.push(`${key} -> ${v}`);
  }
}

console.log(`playbackSequences: ${Object.keys(ps).length} 组（dialogs ${dialogSeqCount} / branch ${branchSeqCount}）`);
console.log(`voice 引用总数: ${totalRefs}`);
console.log(`index 缺失: ${missing.length}`);
if (missing.length) console.log('  MISSING:\n    ' + missing.slice(0, 30).join('\n    '));

// 检查 narrative-scenes.json 的每个 scene 是否有对应的 dialogs-1 序列
const sceneIds = ns.scenes.map(s => s.id);
const seqStoryIds = new Set(Object.keys(ps).map(k => k.split('.').slice(0, -1).join('.')));
const scenesWithoutIntro = sceneIds.filter(id => {
  // 不要求 ending 场景有 dialogs（ending 场景在 endingScenes）
  if (id === 'story_epilogue') return false;
  return !seqStoryIds.has(id);
});
console.log(`\nnarrative-scenes scene ids: ${sceneIds.length}`);
console.log(`有 dialogs 序列的 story ids: ${seqStoryIds.size}`);
console.log(`缺少 dialogs 序列的 scene: ${scenesWithoutIntro.length}`);
if (scenesWithoutIntro.length) console.log('  MISSING INTRO:\n    ' + scenesWithoutIntro.join('\n    '));

// 检查随机事件：random-events.json 的 branch voice 是否在 index 中
const eventBranches = re.events.flatMap(e => e.branches || []);
const eventVoiceMissing = eventBranches.filter(b => b.voice && !idx[b.voice]);
console.log(`\nrandom-events branches: ${eventBranches.length}`);
console.log(`event branch voice 缺失: ${eventVoiceMissing.length}`);
if (eventVoiceMissing.length) console.log('  MISSING:\n    ' + eventVoiceMissing.slice(0, 20).map(b => b.id + ': ' + b.voice).join('\n    '));

// 检查 narrative-scenes choices voice 是否在 index 中
const sceneChoices = ns.scenes.flatMap(s => (s.choices || []).map(c => ({ scene: s.id, choice: c.id, voice: c.voice })));
const sceneVoiceMissing = sceneChoices.filter(c => c.voice && !idx[c.voice]);
console.log(`\nnarrative-scene choices: ${sceneChoices.length}`);
console.log(`scene choice voice 缺失: ${sceneVoiceMissing.length}`);
if (sceneVoiceMissing.length) console.log('  MISSING:\n    ' + sceneVoiceMissing.slice(0, 20).map(c => c.scene + '.' + c.choice + ': ' + c.voice).join('\n    '));

console.log('\n✅ 验证完成');
