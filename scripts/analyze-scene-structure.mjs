/**
 * 分析 narrative-scenes.json + dialog_voice.json 的剧情结构能力：
 * 1. 每个 scene 有几段 dialogs-N（开场对白段数）
 * 2. dialogs-N 的 voiceId 是否多角色（不只是旁白）
 * 3. choice 后的 playbackSequence 结构（单段/多段，是否引出新 choices）
 * 4. 是否存在"选择后继续对话再选择"的链式结构
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = process.cwd();
const DATA = join(ROOT, 'src', 'assets', 'data');
const dv = JSON.parse(readFileSync(join(DATA, 'dialog_voice.json'), 'utf8'));
const ns = JSON.parse(readFileSync(join(DATA, 'narrative-scenes.json'), 'utf8'));

// 构建 voiceId → characterId 映射
const voiceChar = {};
for (const v of dv.voices) {
  voiceChar[v.voiceId] = v.characterId;
  if (v.legacyVoiceId) voiceChar[v.legacyVoiceId] = v.characterId;
  if (v.compatAlias) voiceChar[v.compatAlias] = v.characterId;
}

console.log('════════════════════════════════════════════════════════════');
console.log('  剧情结构分析');
console.log('════════════════════════════════════════════════════════════\n');

// 1. 每个 scene 的 dialogs-N 段数 + 角色分布
console.log('▌ 1. 各 scene 的开场对白段数（dialogs-N）与角色分布\n');
for (const scene of ns.scenes) {
  const dialogKeys = Object.keys(dv.playbackSequences)
    .filter(k => k.startsWith(`${scene.id}.dialogs-`))
    .sort();
  const branchKeys = Object.keys(dv.playbackSequences)
    .filter(k => k.startsWith(`${scene.id}.`) && !k.includes('.dialogs-'))
    .sort();

  console.log(`  ■ ${scene.id}`);
  console.log(`    speaker: "${scene.speaker}", characterId: ${scene.characterId}`);
  console.log(`    dialogs-N 段数: ${dialogKeys.length}`);

  for (const key of dialogKeys) {
    const vids = dv.playbackSequences[key];
    const chars = [...new Set(vids.map(v => voiceChar[v] || '?'))];
    console.log(`      ${key}: ${vids.length} 段语音, 角色=[${chars.join(', ')}]`);
    vids.forEach(v => {
      const text = dv.voices.find(x => x.voiceId === v)?.text || '(?)';
      console.log(`        ${v} [${voiceChar[v] || '?'}] "${text.slice(0, 50)}"`);
    });
  }

  console.log(`    分支 playbackSequence 数: ${branchKeys.length}`);
  for (const key of branchKeys) {
    const vids = dv.playbackSequences[key];
    const chars = [...new Set(vids.map(v => voiceChar[v] || '?'))];
    console.log(`      ${key}: ${vids.length} 段, 角色=[${chars.join(', ')}]`);
  }
  console.log('');
}

// 2. 统计 dialogs-N 段数分布
console.log('▌ 2. dialogs-N 段数分布统计\n');
const dialogCountDist = {};
for (const scene of ns.scenes) {
  const count = Object.keys(dv.playbackSequences)
    .filter(k => k.startsWith(`${scene.id}.dialogs-`)).length;
  dialogCountDist[count] = (dialogCountDist[count] || 0) + 1;
}
for (const [count, n] of Object.entries(dialogCountDist).sort()) {
  console.log(`    ${count} 段 dialogs: ${n} 个 scene`);
}

// 3. 检查是否有 scene 引用了其他 scene 的 _response 机制（多分支链式）
console.log('\n▌ 3. 检查 choice.response 字段（选择后是否进入新场景继续对话）\n');
for (const scene of ns.scenes) {
  if (!scene.choices) continue;
  for (const choice of scene.choices) {
    if (choice.response) {
      console.log(`  ${scene.id}.${choice.id}: response="${choice.response.slice(0, 60)}..."`);
    }
  }
}

// 4. 检查 dialogs-1 中角色是否单一（全是旁白）还是多角色
console.log('\n▌ 4. dialogs-1 角色单一性分析（是否全是旁白 narrator）\n');
let allNarrator = 0, multiChar = 0, singleNonNarrator = 0;
for (const scene of ns.scenes) {
  const key = `${scene.id}.dialogs-1`;
  const vids = dv.playbackSequences[key];
  if (!vids) continue;
  const chars = [...new Set(vids.map(v => voiceChar[v] || '?'))];
  if (chars.length === 1 && chars[0] === 'narrator') allNarrator++;
  else if (chars.length === 1) singleNonNarrator++;
  else multiChar++;
}
console.log(`    dialogs-1 全是旁白: ${allNarrator} 个 scene`);
console.log(`    dialogs-1 单一非旁白角色: ${singleNonNarrator} 个 scene`);
console.log(`    dialogs-1 多角色对话: ${multiChar} 个 scene`);

// 5. 检查 endingScenes 的结构
console.log('\n▌ 5. endingScenes 的 playbackSequence 结构（gameOver.<id>）\n');
for (const ending of ns.endingScenes) {
  const key = `gameOver.${ending.id}`;
  const vids = dv.playbackSequences[key];
  if (!vids) {
    console.log(`  ${ending.id}: 无 playbackSequence`);
    continue;
  }
  const chars = [...new Set(vids.map(v => voiceChar[v] || '?'))];
  console.log(`  ${ending.id}: ${vids.length} 段, 角色=[${chars.join(', ')}]`);
}

// 6. 列出所有 playbackSequences 的 key 模式
console.log('\n▌ 6. playbackSequences key 模式分布\n');
const patterns = {};
for (const key of Object.keys(dv.playbackSequences)) {
  let pattern;
  if (key.startsWith('gameOver.')) pattern = 'gameOver.<id>';
  else if (key.endsWith('.dialogs-1')) pattern = '<sceneId>.dialogs-1';
  else if (/\.(dialogs-\d+)$/.test(key)) {
    const n = key.match(/\.dialogs-(\d+)$/)[1];
    pattern = `<sceneId>.dialogs-${n === '1' ? '1' : 'N'}`;
  }
  else pattern = '<sceneId>.<choiceId>';
  patterns[pattern] = (patterns[pattern] || 0) + 1;
}
for (const [p, n] of Object.entries(patterns).sort()) {
  console.log(`    ${p}: ${n} 个`);
}
