#!/usr/bin/env node
/**
 * 资源文件完整性审计
 * 交叉比对 resource-manifest.json 声明 vs 磁盘实际文件 vs dialog_voice.json outputPath
 * 以及 narrative-scenes.json / random-events.json 的 bgImage / bgm 引用
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'fs';
import { join, extname } from 'path';

const ROOT = process.cwd();
const ASSETS = join(ROOT, 'src', 'assets');
const DATA = join(ASSETS, 'data');

const manifest = JSON.parse(readFileSync(join(DATA, 'resource-manifest.json'), 'utf8'));
const dialogVoice = JSON.parse(readFileSync(join(DATA, 'dialog_voice.json'), 'utf8'));
const narrativeScenes = JSON.parse(readFileSync(join(DATA, 'narrative-scenes.json'), 'utf8'));
const randomEvents = JSON.parse(readFileSync(join(DATA, 'random-events.json'), 'utf8'));

let totalChecks = 0;
let totalMissing = 0;
const issues = [];

function checkFileExists(relPath, context) {
  totalChecks++;
  const fullPath = join(ASSETS, relPath);
  if (!existsSync(fullPath)) {
    totalMissing++;
    issues.push(`[MISSING] ${relPath} — ${context}`);
    return false;
  }
  return true;
}

function listFiles(dir, ext) {
  const fullDir = join(ASSETS, dir);
  if (!existsSync(fullDir)) return [];
  return readdirSync(fullDir).filter(f => extname(f) === ext);
}

// ── 1. 图片资源 ──
console.log('\n=== 1. 图片资源审计 ===');

// 1a. manifest 声明的图片是否存在于磁盘
const imageGroups = manifest.imageManifest;
for (const [group, items] of Object.entries(imageGroups)) {
  for (const [id, entry] of Object.entries(items)) {
    checkFileExists(entry.path, `manifest ${group}/${id} (status: ${entry.status || '?'})`);
  }
}

// 1b. 磁盘上是否有 manifest 未声明的图片
const diskScenes = listFiles('images/scenes', '.jpg').map(f => f.replace('.jpg', ''));
const diskPortraits = listFiles('images/portraits', '.jpg').map(f => f.replace('.jpg', ''));
const diskEndings = listFiles('images/endings', '.jpg').map(f => f.replace('.jpg', ''));

const manifestSceneIds = new Set(Object.keys(imageGroups.scenes || {}));
const manifestPortraitIds = new Set(Object.keys(imageGroups.portraits || {}));
const manifestEndingIds = new Set(Object.keys(imageGroups.endings || {}));

const unregisteredScenes = diskScenes.filter(id => !manifestSceneIds.has(id));
const unregisteredPortraits = diskPortraits.filter(id => !manifestPortraitIds.has(id));
const unregisteredEndings = diskEndings.filter(id => !manifestEndingIds.has(id));

if (unregisteredScenes.length) issues.push(`[UNREGISTERED] scenes/ 磁盘有但 manifest 未声明: ${unregisteredScenes.join(', ')}`);
if (unregisteredPortraits.length) issues.push(`[UNREGISTERED] portraits/ 磁盘有但 manifest 未声明: ${unregisteredPortraits.join(', ')}`);
if (unregisteredEndings.length) issues.push(`[UNREGISTERED] endings/ 磁盘有但 manifest 未声明: ${unregisteredEndings.join(', ')}`);

// 1c. 竖屏图片（_portrait）是否存在
const portraitScenes = diskScenes.filter(id => id.endsWith('_portrait'));
const portraitEndings = diskEndings.filter(id => id.endsWith('_portrait'));
console.log(`  磁盘场景图: ${diskScenes.length}（含竖屏 ${portraitScenes.length}）`);
console.log(`  磁盘结局图: ${diskEndings.length}（含竖屏 ${portraitEndings.length}）`);
console.log(`  磁盘角色图: ${diskPortraits.length}（含头像 ${diskPortraits.filter(id => id.endsWith('_avatar')).length}）`);

if (portraitScenes.length === 0) issues.push('[GAP] 场景图无竖屏版本（_portrait.jpg），image_prompt.txt 已输出 Prompt 但尚未生成');
if (portraitEndings.length === 0) issues.push('[GAP] 结局图无竖屏版本（_portrait.jpg），image_prompt.txt 已输出 Prompt 但尚未生成');

// 1d. 头像图（_avatar）是否存在
const avatarImages = diskPortraits.filter(id => id.endsWith('_avatar'));
const fullBodyCount = diskPortraits.filter(id => !id.endsWith('_avatar')).length;
if (avatarImages.length === 0) issues.push('[GAP] 角色头像图（_avatar.jpg）均未生成，image_prompt.txt 已输出 Prompt 但尚未生成');
else if (avatarImages.length < fullBodyCount) issues.push(`[GAP] 角色头像图不完整: ${avatarImages.length}/${fullBodyCount}`);

// ── 2. BGM 资源 ──
console.log('\n=== 2. BGM 资源审计 ===');
const bgmManifest = manifest.bgmManifest || {};
for (const [id, entry] of Object.entries(bgmManifest)) {
  checkFileExists(entry.path, `bgm ${id}`);
}
const diskBgm = listFiles('bgm', '.mp3');
const manifestBgmIds = new Set(Object.keys(bgmManifest));
const unregisteredBgm = diskBgm.filter(f => {
  const id = f.replace('.mp3', '');
  return !manifestBgmIds.has(id) && !id.endsWith('_old') && !id.endsWith('_new') && !f.endsWith('_temp.wav');
});
if (unregisteredBgm.length) issues.push(`[UNREGISTERED] bgm/ 磁盘有但 manifest 未声明: ${unregisteredBgm.join(', ')}`);
console.log(`  磁盘 BGM: ${diskBgm.length} 个 mp3`);

// ── 3. SFX 资源 ──
console.log('\n=== 3. SFX 资源审计 ===');
const sfxManifest = manifest.sfxManifest || {};
for (const [id, entry] of Object.entries(sfxManifest)) {
  checkFileExists(entry.path, `sfx ${id}`);
}
const diskSfx = listFiles('sfx', '.wav');
console.log(`  磁盘 SFX: ${diskSfx.length} 个 wav`);

// ── 4. 语音资源 ──
console.log('\n=== 4. 语音资源审计 ===');
const voices = dialogVoice.voices || [];
let voiceExists = 0;
let voiceMissing = 0;
const missingVoicePaths = [];
for (const v of voices) {
  totalChecks++;
  const fullPath = join(ASSETS, v.outputPath);
  if (existsSync(fullPath)) {
    voiceExists++;
  } else {
    voiceMissing++;
    if (missingVoicePaths.length < 30) missingVoicePaths.push(`${v.voiceId} → ${v.outputPath}`);
  }
}
totalMissing += voiceMissing;
console.log(`  dialog_voice.json 声明: ${voices.length} 条`);
console.log(`  磁盘存在: ${voiceExists} 条`);
console.log(`  磁盘缺失: ${voiceMissing} 条`);

if (missingVoicePaths.length) {
  issues.push(`[MISSING] 语音文件缺失 ${voiceMissing} 条（前 30 条）:\n    ${missingVoicePaths.join('\n    ')}`);
}

// 4b. 磁盘上是否有 dialog_voice.json 未声明的语音文件
const voiceDirs = [
  { dir: 'voice/scenes', prefix: 'voice/scenes' },
  { dir: 'voice/events', prefix: 'voice/events' },
  { dir: 'voice/endings', prefix: 'voice/endings' },
];
const allDiskVoice = [];
const allDiskVoiceFullPaths = [];
for (const { dir, prefix } of voiceDirs) {
  const files = listFiles(dir, '.mp3');
  allDiskVoice.push(...files);
  for (const f of files) {
    allDiskVoiceFullPaths.push(`${prefix}/${f}`);
  }
}

const indexPaths = new Set(Object.values(dialogVoice.index || {}).map(e => e.path));
const unregisteredVoice = allDiskVoiceFullPaths.filter(p => !indexPaths.has(p));

console.log(`  磁盘语音文件总数: ${allDiskVoice.length}`);
console.log(`  index 未覆盖: ${unregisteredVoice.length}`);
if (unregisteredVoice.length > 0 && unregisteredVoice.length <= 30) {
  issues.push(`[UNREGISTERED] 语音文件磁盘有但 index 未覆盖: ${unregisteredVoice.join(', ')}`);
} else if (unregisteredVoice.length > 30) {
  issues.push(`[UNREGISTERED] 语音文件磁盘有但 index 未覆盖: ${unregisteredVoice.length} 条（如 ${unregisteredVoice.slice(0, 5).join(', ')} ...）`);
}

// ── 5. narrative-scenes.json 引用审计 ──
console.log('\n=== 5. narrative-scenes.json 引用审计 ===');
for (const scene of (narrativeScenes.scenes || [])) {
  if (scene.bgImage) {
    const [group, id] = scene.bgImage.split('/');
    const groupMap = imageGroups[group];
    if (!groupMap) {
      issues.push(`[MISSING] scene ${scene.id} bgImage="${scene.bgImage}" — imageManifest 无 group "${group}"`);
    } else if (!groupMap[id]) {
      issues.push(`[MISSING] scene ${scene.id} bgImage="${scene.bgImage}" — imageManifest.${group} 无 id "${id}"`);
    } else {
      checkFileExists(groupMap[id].path, `scene ${scene.id} bgImage`);
    }
  }
  if (scene.bgm) {
    const bgmEntry = bgmManifest[scene.bgm];
    if (!bgmEntry) {
      issues.push(`[MISSING] scene ${scene.id} bgm="${scene.bgm}" — bgmManifest 无此 key`);
    } else {
      checkFileExists(bgmEntry.path, `scene ${scene.id} bgm`);
    }
  }
}

// endingScenes
for (const ending of (narrativeScenes.endingScenes || [])) {
  if (ending.bgImage) {
    const id = ending.bgImage.includes('/') ? ending.bgImage.split('/').pop() : ending.bgImage;
    const entry = imageGroups.endings?.[id];
    if (!entry) {
      issues.push(`[MISSING] ending ${ending.id} bgImage="${ending.bgImage}" — imageManifest.endings 无 id "${id}"`);
    } else {
      checkFileExists(entry.path, `ending ${ending.id} bgImage`);
    }
  }
  if (ending.bgm) {
    const bgmEntry = bgmManifest[ending.bgm];
    if (!bgmEntry) {
      issues.push(`[MISSING] ending ${ending.id} bgm="${ending.bgm}" — bgmManifest 无此 key`);
    }
  }
}

// ── 6. random-events.json 引用审计 ──
console.log('\n=== 6. random-events.json 引用审计 ===');
for (const event of (randomEvents.events || [])) {
  if (event.portrait && !event.portrait.startsWith('📜') && !event.portrait.startsWith('🛡')) {
    // 非表情符号的 portrait 可能是 characterId
  }
  for (const branch of (event.branches || [])) {
    if (branch.voice) {
      totalChecks++;
      const idx = dialogVoice.index || {};
      if (!idx[branch.voice]) {
        issues.push(`[MISSING] event ${event.id} branch ${branch.id} voice="${branch.voice}" — index 无此 voice_id`);
        totalMissing++;
      }
    }
  }
}

// ── 7. characters.json 审计 ──
console.log('\n=== 7. characters.json 审计 ===');
const characters = JSON.parse(readFileSync(join(DATA, 'characters.json'), 'utf8'));
const charList = Array.isArray(characters) ? characters : (characters.characters || []);
for (const char of charList) {
  if (char.id && char.id !== 'narrator') {
    const portraitEntry = imageGroups.portraits?.[char.id];
    if (!portraitEntry) {
      issues.push(`[MISSING] characters.json ${char.id} — imageManifest.portraits 无此角色`);
    } else {
      checkFileExists(portraitEntry.path, `character ${char.id} portrait`);
    }
  }
}

// ── 8. story-effects.json 审计 ──
console.log('\n=== 8. story-effects.json 审计 ===');
if (existsSync(join(DATA, 'story-effects.json'))) {
  const storyEffects = JSON.parse(readFileSync(join(DATA, 'story-effects.json'), 'utf8'));
  // 检查 choices 中的 voice 引用
  const effectsChoices = storyEffects.choices || storyEffects.effects || [];
  // 检查 sfx 引用
  let sfxRefs = [];
  function extractSfx(obj, path) {
    if (!obj || typeof obj !== 'object') return;
    if (obj.sfx) sfxRefs.push({ path, sfx: obj.sfx });
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'object') extractSfx(v, `${path}.${k}`);
    }
  }
  extractSfx(storyEffects, 'root');
  for (const { path, sfx } of sfxRefs) {
    if (!sfxManifest[sfx]) {
      issues.push(`[MISSING] story-effects.json ${path} sfx="${sfx}" — sfxManifest 无此 key`);
    }
  }
  console.log(`  story-effects.json sfx 引用: ${sfxRefs.length} 条`);
} else {
  issues.push('[MISSING] story-effects.json 不存在');
}

// ── 9. 文件大小检查 ──
console.log('\n=== 9. 文件大小异常检查 ===');
function checkFileSize(relPath, context, minBytes, maxMB) {
  const fullPath = join(ASSETS, relPath);
  if (!existsSync(fullPath)) return;
  const stat = statSync(fullPath);
  const sizeKB = stat.size / 1024;
  if (stat.size < minBytes) {
    issues.push(`[TINY] ${relPath} 仅 ${sizeKB.toFixed(1)}KB — ${context}（可能为占位文件）`);
  }
  if (stat.size > maxMB * 1024 * 1024) {
    issues.push(`[HUGE] ${relPath} 达 ${(stat.size / 1024 / 1024).toFixed(1)}MB — ${context}（超出正常范围）`);
  }
}

// 检查图片文件大小
for (const [group, items] of Object.entries(imageGroups)) {
  for (const [id, entry] of Object.entries(items)) {
    if (entry.status === 'ready') {
      checkFileSize(entry.path, `${group}/${id}`, 5000, 15); // 5KB ~ 15MB
    }
  }
}

// 检查 BGM 文件大小
for (const [id, entry] of Object.entries(bgmManifest)) {
  checkFileSize(entry.path, `bgm/${id}`, 10000, 20); // 10KB ~ 20MB
}

// 检查 SFX 文件大小
for (const [id, entry] of Object.entries(sfxManifest)) {
  checkFileSize(entry.path, `sfx/${id}`, 1000, 5); // 1KB ~ 5MB
}

// ── 汇总 ──
console.log('\n========================================');
console.log(`  总检查项: ${totalChecks}`);
console.log(`  缺失/异常: ${issues.length}`);
console.log('========================================\n');

if (issues.length) {
  console.log('问题清单：\n');
  issues.forEach((issue, i) => console.log(`${i + 1}. ${issue}`));
} else {
  console.log('✅ 所有资源检查通过，无缺失或异常。');
}
