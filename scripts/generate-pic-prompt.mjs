#!/usr/bin/env node
/**
 * 生成 src/assets/data/image_prompt.txt
 *
 * 本脚本完全自包含，所有数据均来自 docs/story-script.md §5.1.5 A/B，不依赖任何外部 JSON。
 * - 角色视觉特征：docs/story-script.md §5.1.5 A 角色视觉特征锚点表
 * - 场景图片需求：docs/story-script.md §5.1.5 B 主线剧情场景图片需求表
 * - 命名规范：与 src/assets/images/ 下现有 jpg 文件名严格一致
 *
 * v2.0.0 变更：
 * - 文件名从 pic_prompt.txt 改为 image_prompt.txt
 * - 路径从 src/assets/images/ 改为 src/assets/data/
 * - 逻辑不变：仍是 SDXL 图片提示词清单（角色全身像 + 头像图 + 场景图 + 结局图）
 *
 * v3.0.0 变更：
 * - 场景图与结局图同时输出横屏（16:9）与竖屏（9:16）两版 Prompt
 * - 横屏用于桌面端全屏剧情，竖屏用于移动端全屏剧情
 * - 竖屏文件名后缀 _portrait（如 scenes/prologue_portrait.jpg）
 *
 * 用法: node scripts/generate-pic-prompt.mjs
 */
import { writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';

const OUTPUT_PATH = join(process.cwd(), 'src', 'assets', 'data', 'image_prompt.txt');

// ── 角色视觉特征锚点表（来自 §5.1.5 A，直接复制到场景/结局图 Prompt） ──
const characterAnchors = {
  roland: 'young king wearing silver plate armor with griffin emblem, royal blue cape, silver crown, short dark blonde hair, blue eyes with faint starlight',
  roland_coronation: 'young king in white and gold coronation robes, tall golden crown with griffin motifs, ceremonial scepter',
  roland_forge: 'young king in brown leather apron over white shirt, holding blacksmith hammer, silver crown on head',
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

// ── 通用负面提示词 ──
const negativeScene = 'blurry, low quality, watermark, signature, text, jpeg artifacts, distorted face, extra limbs, deformed hands, modern clothing, modern weapons, anime style, cartoon style, oversaturated, flat lighting, boring composition, empty background, simple background';
const negativePortrait = 'blurry, low quality, watermark, signature, text, jpeg artifacts, distorted face, extra limbs, deformed hands, modern clothing, modern weapons, anime style, cartoon style, oversaturated, flat lighting, scenery, landscape, furniture, props, other characters, decorative borders, colored background, gradient background, complex background, dramatic lighting';
const negativeAvatar = 'blurry, low quality, watermark, signature, text, jpeg artifacts, distorted face, extra limbs, deformed hands, modern clothing, modern weapons, anime style, cartoon style, oversaturated, flat lighting, scenery, landscape, furniture, props, other characters, decorative borders, colored background, gradient background, complex background, dramatic lighting, full body, legs, lower body, feet, distant shot, small face';

// ── 场景描述（来自 §5.1.5 B 主线剧情场景图片需求表） ──
const scenes = [
  { id: 'prologue', characters: ['roland_coronation', 'adrian'], desc: 'grand coronation hall at night, candlelight, stone walls with griffin banners, sea wind blowing through high windows, regal atmosphere' },
  { id: 'act1', characters: ['roland', 'adrian', 'ezel'], desc: 'war council chamber, old map on table with worn edges, torches on walls, knights armor with frost, strategic atmosphere' },
  { id: 'transition_1', characters: ['roland', 'adrian'], desc: 'castle balcony at night, starry sky, moonlight, distant mountains, contemplative mood' },
  { id: 'transition_2', characters: ['adrian', 'ezel', 'roland'], desc: 'castle study room, bookshelves, candlelight, ancient tomes, fragments glowing on desk' },
  { id: 'transition_3', characters: ['roland', 'adrian', 'ezel', 'grim', 'emperor_soul'], desc: 'blacksmith forge at night, glowing molten metal, spectral light orb hovering above, hammer and anvil, intense heat' },
  { id: 'pre_lich', characters: ['karthus', 'caravan_leader', 'roland'], desc: 'desert oasis with ruined tower, sand dunes, ancient sandstone ruins, twilight, melancholic atmosphere' },
  { id: 'pre_dragon', characters: ['vera', 'caravan_leader', 'roland'], desc: 'volcano crater altar, lava flows, ash in air, ancient sacrificial altar, ominous red glow' },
  { id: 'pre_demon', characters: ['ignis', 'caravan_leader', 'roland'], desc: 'sea mist rift, foggy coastline, purple glow from rift, fishing boats, eerie atmosphere' },
  { id: 'boss_lich', characters: ['lich_king', 'roland'], desc: 'frozen throne room, ice crystals, cold blue light, throne of bones, blizzard outside' },
  { id: 'boss_dragon', characters: ['dragon_emperor', 'roland'], desc: 'volcano throne chamber, molten lava, fire and embers, massive dragon throne, infernal heat' },
  { id: 'boss_demon', characters: ['abyss_demon', 'roland'], desc: 'abyssal rift, purple crackling energy, dark void, demonic symbols, shadowy realm' },
  { id: 'soul_abyss', characters: ['emperor_soul', 'blind_prophet', 'roland'], desc: 'underground giant gate, ancient seal, glowing runes, vast cavern, spectral light' },
  { id: 'boss_emperor', characters: ['emperor_soul', 'roland'], desc: 'soul abyss depths, glowing spectral king, ancient underground chamber, golden-white light' },
  { id: 'boss_emperor_reveal', characters: ['emperor_soul', 'roland', 'adrian'], desc: 'soul abyss depths, regent pushing open heavy door, three figures in underground chamber' },
  { id: 'regent_truth', characters: ['adrian', 'roland'], desc: 'candlelit room, intimate atmosphere, old regent telling secrets, emotional revelation' },
  { id: 'sword_reforge', characters: ['emperor_soul', 'adrian', 'roland', 'grim'], desc: 'blacksmith forge, spectral king entity, reforging ceremony, glowing sword, four figures around anvil' },
  { id: 'unify', characters: ['adrian', 'roland'], desc: 'wide aerial view of continent, castles and territories, banners unfurling, dawn light' },
  { id: 'uprising', characters: ['foreign_commander', 'roland'], desc: 'southern coast with sea mist, foreign fleet landing, warships, ominous red banners' },
];

// ── 结局图（来自 §5.1.5 B 结局图生成） ──
const endings = [
  { id: 'end_monarch', characters: ['roland_coronation'], desc: 'king alone on throne, empty hall, griffin banner, lonely monarch ending, somber atmosphere' },
  { id: 'end_republic', characters: ['roland', 'vera', 'ignis', 'karthus'], desc: 'parliament hall, multiple faction banners, council seats, sword hanging from dome, republic ending' },
  { id: 'end_uprising_monarch', characters: ['roland'], desc: 'king standing on southern coast, sea mist cleared, lonely but powerful, sunset' },
  { id: 'end_uprising_republic', characters: ['roland', 'foreign_commander'], desc: 'allied forces on coast, victory over foreign invaders, federation founding, dawn' },
  { id: 'end_purify_mercy', characters: ['roland', 'lich_king', 'dragon_emperor', 'abyss_demon'], desc: 'three calamities restored, lich phylactery broken, dragon back at volcano, demon shadow in rift, mercy ending' },
  { id: 'end_refusal', characters: ['roland'], desc: 'king walking away from sword in soul abyss, sword left behind, peaceful land, refusal ending' },
  { id: 'end_regent', characters: ['roland', 'adrian'], desc: 'regent declining throne, name carved on sword hilt, emotional farewell, regent ending' },
  { id: 'end_lonely', characters: ['roland'], desc: 'king alone with sword in empty hall, echoes, lonely ending, melancholic' },
  { id: 'end_defeat', characters: ['adrian'], desc: 'regent fallen at city gate, sword blank rolling in dust, defeat ending, tragic' },
];

// ── 生成输出文本 ──
const lines = [];

// 文件头
lines.push('================================================================================');
lines.push('  英雄无敌式战棋游戏 · 图片生成提示词清单（SDXL）');
lines.push('  数据来源：docs/story-script.md §5.1.5 A/B（角色视觉特征锚点表 + 场景图片需求表）');
lines.push('  生成后保存路径：src/assets/images/{portraits,scenes,endings}/');
lines.push('  生成工具：任意 SDXL 兼容工具（Stable Diffusion / Midjourney / 阿里通义万相 / 即梦）');
lines.push('');
lines.push('  文件结构：');
lines.push('    第一部分：角色全身像（portraits/<id>.jpg，3:4）');
lines.push('    第二部分：角色头像图（portraits/<id>_avatar.jpg，1:1）');
lines.push('    第三部分：场景图 横屏+竖屏（scenes/<id>.jpg 16:9 + scenes/<id>_portrait.jpg 9:16）');
lines.push('    第四部分：结局图 横屏+竖屏（endings/<id>.jpg 16:9 + endings/<id>_portrait.jpg 9:16）');
lines.push('');
lines.push('  完整生成规则见 docs/story-script.md §5.1.5 A/B');
lines.push('================================================================================');
lines.push('');

// ── 第一部分：角色全身像 ──
lines.push('================================================================================');
lines.push('# 第一部分：角色全身像（portraits/）');
lines.push('================================================================================');
lines.push('');
lines.push('规则：');
lines.push('- 背景：纯白背景（pure white background）');
lines.push('- 构图：全身像（full body portrait, head to toe）');
lines.push('- 比例：768×1024 或 832×1216（3:4）');
lines.push('- 采样器：DPM++ 2M Karras 或 Euler a，30-40 步，CFG 7-8');
lines.push('- 负面提示词：' + negativePortrait);
lines.push('');

const fullBodyCharacters = [
  ['roland', 'Roland 默认装束'],
  ['roland_coronation', 'Roland 加冕装束'],
  ['adrian', '摄政官阿德里安'],
  ['ezel', '狮鹫骑士团团长·伊泽尔'],
  ['lich_king', '巫妖之王'],
  ['karthus', '死亡骑士·卡尔萨斯'],
  ['dragon_emperor', '赤焰龙皇'],
  ['vera', '暗影女王·薇拉'],
  ['seraphim', '大主教·赛拉菲姆'],
  ['abyss_demon', '深渊魔王'],
  ['ignis', '大祭司·伊格尼斯'],
  ['grim', '流亡铸剑师·格瑞姆'],
  ['emperor_soul', '帝王魂魄'],
  ['foreign_commander', '异界统帅'],
  ['blind_prophet', '盲眼先知'],
  ['caravan_leader', '沙下商队领队'],
];

for (const [id, name] of fullBodyCharacters) {
  const desc = characterAnchors[id] || characterAnchors[id.split('_')[0]];
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`## ${name}  portraits/${id}.jpg`);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${desc}, full body portrait head to toe, pure white background, character design sheet, highly detailed, masterpiece, best quality, 8k`);
  lines.push('');
  lines.push(`Negative: ${negativePortrait}`);
  lines.push('');
  lines.push(`参数: 比例 3:4 (768×1024), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
}

// ── 第二部分：角色头像图 ──
lines.push('================================================================================');
lines.push('# 第二部分：角色头像图（portraits/<id>_avatar.jpg）');
lines.push('================================================================================');
lines.push('');
lines.push('规则：');
lines.push('- 背景：透明背景（transparent background）或纯白背景');
lines.push('- 构图：半身胸像（half body portrait, head to chest or waist）');
lines.push('- 比例：768×768 或 832×832（1:1）');
lines.push('- 头部占比 50%–60%');
lines.push('- 负面提示词：' + negativeAvatar);
lines.push('');

for (const [id, name] of fullBodyCharacters) {
  const desc = characterAnchors[id] || characterAnchors[id.split('_')[0]];
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`## ${name} 头像  portraits/${id}_avatar.jpg`);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${desc}, half body portrait head to chest, transparent background, character avatar, highly detailed face, masterpiece, best quality, 8k`);
  lines.push('');
  lines.push(`Negative: ${negativeAvatar}`);
  lines.push('');
  lines.push(`参数: 比例 1:1 (768×768), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
}

// ── 第三部分：场景图 ──
lines.push('================================================================================');
lines.push('# 第三部分：场景图（scenes/）');
lines.push('================================================================================');
lines.push('');
lines.push('规则：');
lines.push('- 每个场景输出横屏（16:9）与竖屏（9:16）两版 Prompt');
lines.push('- 横屏：1344×768，用于桌面端全屏剧情背景');
lines.push('- 竖屏：768×1344，用于移动端全屏剧情背景，文件名 _portrait 后缀');
lines.push('- 场景图中出现角色时，必须复制角色图对应的关键视觉特征描述');
lines.push('- 负面提示词：' + negativeScene);
lines.push('');

for (const scene of scenes) {
  const charDescs = scene.characters.map(c => characterAnchors[c] || characterAnchors[c.split('_')[0]]).join(', ');
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`## 场景 ${scene.id}`);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push('');
  lines.push(`上场人员: ${scene.characters.join(', ')}`);
  lines.push('');
  // ── 横屏 ──
  lines.push(`### 横屏  scenes/${scene.id}.jpg`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${scene.desc}, ${charDescs}, cinematic composition, wide angle, dramatic lighting, epic fantasy art, highly detailed, masterpiece, best quality, 8k`);
  lines.push('');
  lines.push(`Negative: ${negativeScene}`);
  lines.push('');
  lines.push(`参数: 比例 16:9 (1344×768), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
  // ── 竖屏 ──
  lines.push(`### 竖屏  scenes/${scene.id}_portrait.jpg`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${scene.desc}, ${charDescs}, vertical composition, mobile portrait format, tall framing, upper body emphasis for characters, dramatic lighting, epic fantasy art, highly detailed, masterpiece, best quality, 8k`);
  lines.push('');
  lines.push(`Negative: ${negativeScene}`);
  lines.push('');
  lines.push(`参数: 比例 9:16 (768×1344), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
}

// ── 第四部分：结局图 ──
lines.push('================================================================================');
lines.push('# 第四部分：结局图（endings/）');
lines.push('================================================================================');
lines.push('');
lines.push('规则：');
lines.push('- 每个结局输出横屏（16:9）与竖屏（9:16）两版 Prompt');
lines.push('- 横屏：1344×768，用于桌面端全屏结局演出');
lines.push('- 竖屏：768×1344，用于移动端全屏结局演出，文件名 _portrait 后缀');
lines.push('- 结局图中出现角色时同样必须复用角色视觉特征锚点表中的描述');
lines.push('- 负面提示词：' + negativeScene);
lines.push('');

for (const ending of endings) {
  const charDescs = ending.characters.map(c => characterAnchors[c] || characterAnchors[c.split('_')[0]]).join(', ');
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push(`## 结局 ${ending.id}`);
  lines.push(`--------------------------------------------------------------------------------`);
  lines.push('');
  lines.push(`上场人员: ${ending.characters.join(', ')}`);
  lines.push('');
  // ── 横屏 ──
  lines.push(`### 横屏  endings/${ending.id}.jpg`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${ending.desc}, ${charDescs}, cinematic composition, wide angle, dramatic lighting, epic fantasy art, highly detailed, masterpiece, best quality, 8k, vignette`);
  lines.push('');
  lines.push(`Negative: ${negativeScene}`);
  lines.push('');
  lines.push(`参数: 比例 16:9 (1344×768), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
  // ── 竖屏 ──
  lines.push(`### 竖屏  endings/${ending.id}_portrait.jpg`);
  lines.push('');
  lines.push(`Prompt:`);
  lines.push(`  ${ending.desc}, ${charDescs}, vertical composition, mobile portrait format, tall framing, upper body emphasis for characters, dramatic lighting, epic fantasy art, highly detailed, masterpiece, best quality, 8k, vignette`);
  lines.push('');
  lines.push(`Negative: ${negativeScene}`);
  lines.push('');
  lines.push(`参数: 比例 9:16 (768×1344), 采样器 DPM++ 2M Karras, 35 步, CFG 7.5`);
  lines.push('');
}

// ── 文件统计 ──
lines.push('================================================================================');
lines.push('# 文件统计');
lines.push('================================================================================');
lines.push(`- 角色全身像：${fullBodyCharacters.length} 张`);
lines.push(`- 角色头像图：${fullBodyCharacters.length} 张`);
lines.push(`- 场景图 横屏：${scenes.length} 张`);
lines.push(`- 场景图 竖屏：${scenes.length} 张`);
lines.push(`- 结局图 横屏：${endings.length} 张`);
lines.push(`- 结局图 竖屏：${endings.length} 张`);
lines.push(`- 总计：${fullBodyCharacters.length * 2 + (scenes.length + endings.length) * 2} 张`);
lines.push('');
lines.push('生成顺序：角色全身像 → 角色头像图 → 场景图 → 结局图');
lines.push('================================================================================');

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, lines.join('\n') + '\n', 'utf8');
console.log(`✅ 已生成 ${OUTPUT_PATH}`);
console.log(`   总计 ${fullBodyCharacters.length * 2 + (scenes.length + endings.length) * 2} 张图片提示词（含横竖屏双版本）`);
