## 5. 剧情脚本全集（含分支选择 · 奖励 · 剧情走向）

> 本章给出**可直接落地的逐字台词**。数据结构说明：
>
> - `speaker`：本段剧情包含的所有对话人物（旁白、角色A、角色B…），用于语音生成时按人物分配音色。
>
> - `出场人员`：场景中所有在场人物，包含 `speaker` 中有台词的角色，以及**无台词但被对话指向或逻辑上必须在场**的角色（如被加冕的罗兰、铸剑炉前待命的格瑞姆、Boss 对峙中的罗兰）。用于场景图生成时校验应出现哪些角色。
>
> - `dialogs-x`：对话列表（x 为段落序号，可有多段）。每行格式为 `说话人（可选表情/动作）：台词`。**旁白只描述场景和故事线，不涉及人物对话**。这是**剧本撰写阶段的中间格式**，运行时由 `narrative-scenes.json.nodes` 节点图承载。
>
> - `dialogs-x-分支`：dialogs-x 结束后出现的分支选择表。列：`id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs）`。
>
>   - **奖励 Reward**：玩家获得的奖励描述（人读格式），不重复 Handler 中的实现代码。
>
>   - **处理 Handler**：非对话的处理逻辑（旗标置位、势力关系变更、生成实体等），不重复 Reward 中已描述的奖励。
>
>   - **剧情走向（dialogs）**：选择后的对话内容，格式同 `dialogs-x`，包含罗兰（玩家）的回应对话及其他角色的回应。非对话的旗标/后果/解锁不放在此列，统一放到 Handler。
>
> - **运行时数据结构（节点图）**：剧本落库时由 `narrative-scenes.json.nodes` 字段定义场景的完整拓扑。每个节点是 `dialogue`（播语音+字幕，`next` 跳转或 `end: true` 结束）或 `choice`（弹选项框，`choices[].next` 跳转）类型。`dialogs-1` 的多段语音按段拆分到多个 `dialogue` 节点（如 `intro_1(s1) → intro_2(s2) → choose → resp_*`），实现多轮对话支持。节点图是有向图，理论上支持任意拓扑（如 `intro → choose → resp → choose_2 → resp_2` 多分支穿插），当前 19 个 scene 的拓扑为单轮结构但引擎层已就绪。详见 `docs/story-node-graph-design.md`。
>
> - 触发约定：Boss 演出在英雄移动到 Boss 实体相邻格时 `queueNarrativeScene(...)`；幕间演出在上一幕 `unlocks` 任务完成、任务链解析器检测到 `storyFlags` 时触发。`dialogue` 模式节点（`end: true`）播完后 5 秒自动关闭或用户点击"继续"立即关闭；`choice` 节点弹出选项框，必须用户选择后才能继续。
>
> - 语音生成：根据 `dialogue` 节点的 `voices` 数组中每个 voiceId 在 `dialog_voice.json` 中的 `characterId` 字段，使用 `characters.json` 中对应的音色参数**按人物分别生成**该说话人的语音片段。旁白用 `narrator` 音色，角色用各自 `characterId` 对应音色。
>
> - 图片生成：根据 `出场人员` 和场景描述，使用 `src/assets/data/image_prompt.txt` 中的提示词生成场景图；角色全身像与头像图须先生成作为视觉锚点。详见 §5.1.5 资源生成流程。

### 5.1 角色声音总表（撰写口径 · 扩充）
| 角色 | 口吻 | 样例 |
| --- | --- | --- |
| 罗兰（玩家） | 坚定、略带自省 | "剑会回应改变这片土地的人——那便从我脚下的路开始。" |
| 摄政官阿德里安 | 苍老、郑重，偶带迟疑 | "北境三股暗影正在合拢，孩子。你不是来夺权的，你是来缝合大陆的。"（迟疑时）"……至于那把剑的真意，等你能握住它时再说罢。" |
| 狮鹫骑士团团长·伊泽尔 | 直率、骑士本分 | "罗兰，誓言立国三百年，不是为了让你今天破誓换个兵种。" |
| 巫妖之王 | 空洞、"吾等"，回避本名 | "凡躯的君王啊，你收走的每一片寒霜，都是吾从英雄王尸骨上剥下的。" |
| 死亡骑士·卡尔萨斯 | 沉默、字少而重，偶现残忆 | "……我曾为王持剑。如今……记不清了。杀了我罢。" |
| 赤焰龙皇 | 傲慢、炽烈，背后藏悲 | "本皇焚过百座王城。你的狮鹫，不过是下一道加餐的炭火。"（低声）"……但本皇也曾在火山口为部落守过千年。" |
| 暗影女王·薇拉 | 隐忍、欲言又止 | "龙皇要盟约，我便给。族人不死，比什么都重要。你不会懂的，罗兰。" |
| 大主教·赛拉菲姆 | 阴鸷、教条 | "血祭乃封印之基。停止献祭的那天，便是龙皇挣脱之时——你想看到的，是这个吗？" |
| 深渊魔王 | 回响、蛊惑，初露孤独 | "魔王在裂隙那端低语——他允诺，把这片大陆烧成献给你我的祭坛。"（独白）"……我曾是辉光下的暗影，被压了一千年。" |
| 大祭司·伊格尼斯 | 盲目、虔诚到令人不安 | "魔王不是灾，魔王是答案。你听不见裂隙的回响，是因为你还闭着眼睛。" |
| 流亡铸剑师·格瑞姆 | 粗豪、悔恨 | "我屠过村子，也救过村子。罗兰，给我一条路走——我不要做炼狱武士长了。" |
| 帝王魂魄 | 远古、慈悲而威严，渐显温度 | "吾以剑魂之姿守望千年。重铸吾身者，须先决定：以吾之力镇世，还是与吾共分这山河？"（后半段）"……孩子，你比奥兰多更像他的孙子，而非他的继承人。" |
| 异界统帅 | 冷峻、外来者，存旧忆 | "你们的王座之争，不过是给我们的登陆铺了红毯。南方，从现在起姓'异界'。"（停顿）"……三百年了。我们等了三百年。" |
| 盲眼先知 | 谜语、押韵 | "三灾未醒时，剑已在等主。莫问归路远，问心能承苦。" |
| 沙下商队领队 | 世故、带着沙漠口音 | "客官，沙下有智者的旧梦，也有死人的新怨——你想买哪一种？" |
| 旁白 | 全知视角、沉稳 | "风自狮鹫崖的海面吹上城墙，吹动了你加冕披风的金边。" |

---

### 5.1.5 资源生成流程（语音 / 场景图 / 角色图 / 头像图）

> 本节是**剧情资源的唯一权威生成规则**。下次新增/修改剧情时，只需根据本节规则即可重新生成以下文件（全部位于 `src/assets/data/`）：
>
> 1. `src/assets/data/image_prompt.txt` —— SDXL 图片提示词清单（角色全身像 + 角色头像图 + 场景图 + 结局图）。
> 2. `src/assets/data/dialog_voice.json` —— Edge TTS 语音生成清单 + 运行时索引（按角色音色 + 情感标注；合并原 `voice-index.json`）。
> 3. `src/assets/data/` 下的运行时数据文件：
>    - `characters.json`（角色音色 + 视觉特征事实源）
>    - `narrative-scenes.json`（主线场景 + 结局场景，**节点图格式**，由 `scripts/lib/convert-to-node-graph.mjs` 自动转换生成）
>    - `random-events.json`（随机事件）
>    - `tasks.json`（任务树，**已合并原 side-quests**）
>    - `story-effects.json`（奖罚指数映射表）
>    - `resource-manifest.json`（图片/BGM/SFX 资源清单）
>
> 生成脚本（位于 `scripts/`）：
> - `generate-dialog-voice.mjs` → 生成 `dialog_voice.json`（**其他脚本依赖此文件**，必须最先运行）
> - `generate-pic-prompt.mjs` → 生成 `image_prompt.txt`
> - `generate-resource-manifest.mjs` → 生成 `resource-manifest.json` / `characters.json`
> - `generate-story-data.mjs` → 生成 `narrative-scenes.json` / `random-events.json` / `tasks.json` / `story-effects.json`（**依赖 `dialog_voice.json`**，由 `scripts/lib/convert-to-node-graph.mjs` 自动把旧格式 + `playbackSequences` 转换为节点图，详见下方 F 小节）
>
> 生成产物路径：图片 → `src/assets/images/{portraits,scenes,endings}/`；语音 → `src/assets/voice/{scenes,events,endings}/`。运行时由 `resource-manifest.json` 与 `dialog_voice.json` 的 `index` 字段查询，不在运行时加载 `image_prompt.txt` 本身。
>
> **v2.0.0 重大变更**：
> - `dialog_voice.txt` → `dialog_voice.json`（格式从 txt 改为 json，路径从 `src/assets/voice/` 改为 `src/assets/data/`，合并原 `voice-index.json` 的运行时索引功能）
> - `pic_prompt.txt` → `image_prompt.txt`（路径从 `src/assets/images/` 改为 `src/assets/data/`）
> - 新增 `story-effects.json`（奖罚指数映射表，数据驱动剧情选择的奖罚执行）
> - `voice-index.json` 已合并到 `dialog_voice.json`，不再单独存在
> - **v2.1.0 变更**：`side-quests.json` 已合并入 `tasks.json`（不再单独生成）；`narrative-scenes.json` 由 `scripts/lib/convert-to-node-graph.mjs` 自动从旧格式 + `dialog_voice.json.playbackSequences` 转换为节点图格式（dialogue/choice 节点有向图），转换规则见 F 小节；脚本依赖顺序见 G 小节

#### A. 角色图与头像图（生成顺序：最先）

**用途分工**

| 类型 | 文件后缀 | 路径 | 比例 | 用途 |
| --- | --- | --- | --- | --- |
| 角色全身像 | `<id>.jpg` / `<id>_<装束>.jpg` | `src/assets/images/portraits/` | 3:4 | 设定图视觉锚点；剧情对话框备用大图；场景/结局图复用其视觉特征 |
| 角色头像图 | `<id>_avatar.jpg` / `<id>_<装束>_avatar.jpg` | `src/assets/images/portraits/` | 1:1 或 4:5 | 对话框头像、事件弹窗肖像、地图 UI 头像，运行时主要使用 |

> **关键变更（v2.0.0）**：每个角色除全身像外，**必须再生成一张头像图**——只画上半身（head to chest/waist），无背景（透明 PNG 或纯白背景由后处理统一裁切），便于在对话框与 UI 中直接使用。换装角色（罗兰默认/加冕/铸剑）同样**每套服装各生成一张全身像 + 一张头像图**。

**全身像专用规则**

1. 背景：**纯白背景（pure white background）**，无任何其他元素。
2. 构图：**全身像（full body portrait, head to toe）**，从头到脚完整描述。
3. 必须明确写出每一项：头部（发型/发色/头饰/王冠/兜帽/面部特征/表情）、上身（上衣款式/颜色/材质/肩饰/披风）、下身（裤装/裙装/腰带/靴子）、手持（武器/法杖/书本）、整体（年龄/身形/姿态）。
4. 换装规则：同一角色不同服装须为每套服装单独生成一张全身像，文件名加 `_后缀`（如 `roland_coronation.jpg` / `roland_forge.jpg`）。

**头像图专用规则**

1. 背景：**透明背景（transparent background）** 或纯白背景（生成后用 Photoshop/GIMP 抠图为 PNG 透明）。
2. 构图：**半身胸像（half body portrait, head to chest or waist）**，画面从头顶到胸部/腰部为止，**不画下半身、不画腿**。
3. 角色面部特征必须与全身像完全一致（发型、发色、头饰、面部特征、表情基调）。
4. 上身只画到胸部/腰部：保留上衣领口、肩饰、披风上半段、手持物的上半部分（如剑柄、法杖顶端）即可。
5. 头部占比 50%–60%，便于小尺寸 UI 缩略图使用。
6. 文件名后缀必须为 `_avatar`：如 `roland_avatar.jpg`、`roland_coronation_avatar.jpg`、`roland_forge_avatar.jpg`、`adrian_avatar.jpg`。
7. 换装角色须为每套服装各生成一张头像图。

**角色视觉特征锚点表（场景/结局图复用）**

> 以下特征描述须直接复制到所有出现该角色的场景图与结局图 Prompt 中，保持跨图角色识别稳定。

| 角色 | 关键视觉特征（直接复制到场景图 Prompt 中） |
| --- | --- |
| 罗兰（默认） | young king wearing silver plate armor with griffin emblem, royal blue cape, silver crown, short dark blonde hair, blue eyes with faint starlight |
| 罗兰（加冕） | young king in white and gold coronation robes, tall golden crown with griffin motifs, ceremonial scepter |
| 罗兰（铸剑） | young king in brown leather apron over white shirt, holding blacksmith hammer, silver crown on head |
| 阿德里安 | elderly regent with long white beard, dark purple and gold ceremonial robes, ancient signet ring |
| 伊泽尔 | knight commander in polished silver plate armor with griffin crest, red cape, battle scar on cheek |
| 巫妖之王 | ancient lich king, skeletal face, glowing blue eye sockets, tattered dark purple robes, frozen bone crown |
| 卡尔萨斯 | death knight in blackened armor with frost patterns, cold blue glowing eyes, tattered grey cloak |
| 赤焰龙皇 | massive ancient red dragon, molten lava scales, furnace-burning eyes, sharp backward-curving horns |
| 薇拉 | young shadow queen, long dark hair with silver streaks, black and silver gown with dragon scale shoulders |
| 赛拉菲姆 | sinister archbishop, gaunt face, red and black ceremonial robes with dragon cult symbols, tall mitre |
| 深渊魔王 | demonic lord, shadowy form, glowing purple eyes, twisted upward horns, cracked obsidian skin |
| 伊格尼斯 | blind high priest, eyes scarred shut with ritual scars, deep red ceremonial robes, glowing purple staff |
| 格瑞姆 | burly blacksmith, burn scars on face, leather apron over grey shirt, holding blacksmith hammer |
| 帝王魂魄 | translucent spectral king, ancient crown floating above head, glowing golden-white form, spectral sword from chest |
| 异界统帅 | foreign commander, exotic high cheekbones, deep green and bronze foreign armor, peculiar helmet |
| 盲眼先知 | ancient blind prophetess, white blindfold, long grey hair, tattered grey robes, carved wooden staff |
| 商队领队 | desert caravan leader, tan turban, earth-toned merchant robes, leather satchel, brass compass |

**通用负面提示词**

- 场景图/结局图：`blurry, low quality, watermark, signature, text, jpeg artifacts, distorted face, extra limbs, deformed hands, modern clothing, modern weapons, anime style, cartoon style, oversaturated, flat lighting, boring composition, empty background, simple background`
- 角色全身像（不禁止 simple background，因需要纯白背景）：上述负面词去掉 `empty background, simple background`，并增加 `scenery, landscape, furniture, props, other characters, decorative borders, colored background, gradient background, complex background, dramatic lighting`
- 角色头像图：与全身像相同，并额外增加 `full body, legs, lower body, feet, distant shot, small face`，确保只画上半身

**推荐生成参数**

- 采样器：DPM++ 2M Karras 或 Euler a
- 步数：30-40 步
- CFG Scale：7-8
- 尺寸：
  - 角色全身像：768×1024 或 832×1216（3:4）
  - 角色头像图：768×768 或 832×832（1:1）
  - 场景图/结局图：1344×768 或 1536×640（16:9）

**命名规范**

- 角色全身像：`<character_id>.jpg`（如 `roland.jpg` / `adrian.jpg`）
- 换装全身像：`<character_id>_<装束名>.jpg`（如 `roland_coronation.jpg` / `roland_forge.jpg`）
- 角色头像图：`<character_id>_avatar.jpg`（如 `roland_avatar.jpg`）
- 换装头像图：`<character_id>_<装束名>_avatar.jpg`（如 `roland_coronation_avatar.jpg`）
- 场景图：与场景 id 一致（如 `prologue.jpg` / `boss_lich.jpg`）
- 结局图：与结局 id 一致（如 `end_monarch.jpg` / `end_refusal.jpg`）
- 文件名严格遵循 `resource-manifest.json` 中的 key，扩展名 `.jpg`，**禁止中文文件名**

**后处理**

- 所有图片生成后建议在 Photoshop/GIMP 中：
  1. 调整对比度（+10）和饱和度（-5）以匹配暗色调。
  2. 场景图/结局图添加轻微 vignette（暗角）增强电影感（**角色全身像与头像图保持纯白/透明背景不加暗角**）。
  3. 头像图须用抠图工具去除背景，导出为透明 PNG（如生成工具支持则直接生成 transparent PNG，否则用 Photoshop「主体选择」+「删除背景」处理）。运行时若仍以 `.jpg` 命名引用，则在生成时将背景填白后输出 JPG。
  4. 全身像与场景/结局图输出 JPG 格式；头像图视运行时需要可同时输出 PNG（透明）与 JPG（白底）两个版本。

#### B. 场景图片生成（在角色图之后）

**数据链路**

1. **提示词事实源**：`src/assets/data/image_prompt.txt` 第二部分——含每个主线场景的 SDXL 提示词（中英双语）。
2. **生成工具**：任意 SDXL 兼容工具（Stable Diffusion / Midjourney / 阿里通义万相 / 即梦）。
3. **输出路径**：`src/assets/images/scenes/`（16:9）。
4. **运行时清单**：`src/assets/data/resource-manifest.json` 的 `imageManifest.scenes`——游戏通过 `bgImage` key 查询图片路径。

**生成顺序**

1. **先生成全部角色全身像 + 头像图**：建立所有角色的视觉锚点（含换装）。
2. **再生成场景图**：场景图中出现角色时，必须复制角色图对应的关键视觉特征描述（见上文「角色视觉特征锚点表」），保持跨图角色识别稳定。
3. **最后生成结局图**：结局图多基于已生成的角色组合。

**场景图多图切换规则**

- **切换时机约定**：当一段 `dialogs-x` 对话中场景发生空间转移（如角色推门进入新房间、镜头从远景切到近景、时间流逝导致光照变化），或对话从 `dialogs-x` 进入 `dialogs-x-分支` 的「剧情走向（dialogs）」且语义场景不同时，需要切换场景图。同一空间内的对话轮替不切换图片。
- **切换标记**：在 `narrative-scenes.json` 的场景对象中使用 `bgImageSwitch` 数组标记切换点，每项含 `{ atVoice: "<voice_id>", switchTo: "scenes/<key>" }`，运行时按 voice_id 播放完毕后切换 bgImage。
- **目前唯一的多图主线场景**：SC-3 帝王魂魄战前需 2 张场景图——
  - 图1 `boss_emperor.jpg`：魂渊深处，帝王魂魄 + 罗兰
  - 图2 `boss_emperor_reveal.jpg`：同场景，摄政官推门加入
  - 切换时机：dialogs-1 中旁白「摄政官阿德里安推门——他不该出现在地下城，可他来了」播放完毕后切换到图2

**主线剧情场景图片需求表**：

| 场景 | 图片数 | 上场人员 | 切换时机（多图场景标注） |
| --- | --- | --- | --- |
| SC-0 序章 | 1 | 罗兰（加冕装）、阿德里安 | 无切换（加冕大厅全程） |
| SC-1 Act I | 1 | 罗兰、阿德里安、伊泽尔 | 无切换（作战室全程） |
| SC-T1 过渡 | 1 | 罗兰、阿德里安 | 无切换（城堡阳台夜晚全程） |
| SC-T2 过渡 | 1 | 阿德里安、伊泽尔、罗兰 | 无切换（书房全程） |
| SC-T3 过渡 | 1 | 罗兰、阿德里安、伊泽尔、格瑞姆、帝王魂魄（光球） | 无切换（铸剑炉前全程） |
| SC-P1 巫妖前传 | 1 | 卡尔萨斯、沙下商队老者、罗兰 | 无切换（沙漠绿洲残塔全程） |
| SC-P2 龙皇前传 | 1 | 薇拉密使、焰峰老祭司、罗兰 | 无切换（火山口祭坛全程） |
| SC-P3 魔王前传 | 1 | 伊格尼斯、海雾渔夫、罗兰 | 无切换（海雾裂隙全程） |
| SC-B1 巫妖战前 | 1 | 巫妖之王、罗兰 | 无切换（冰封王座对峙） |
| SC-B2 龙皇战前 | 1 | 赤焰龙皇、罗兰 | 无切换（火山王座对峙） |
| SC-B3 魔王战前 | 1 | 深渊魔王、罗兰 | 无切换（裂隙对峙） |
| SC-2 魂渊之门 | 1 | 帝王魂魄（远响）、盲眼先知、罗兰 | 无切换（地下巨大门前） |
| SC-3 帝王魂魄战前 | **2** | 图1：帝王魂魄、罗兰 ｜ 图2：帝王魂魄、罗兰、阿德里安 | **切换时机**：dialogs-1 中"旁白：摄政官阿德里安推门——他不该出现在地下城，可他来了"之后切换到图2（摄政官加入画面） |
| SC-3.5 反转揭密 | 1 | 阿德里安、罗兰 | 无切换（烛光房间全程） |
| SC-4 收复帝王魂魄 | 1 | 帝王魂魄、罗兰 | 无切换（魂渊深处全程，复用 SC-3 图1 背景） |
| SC-5 重铸仪式 | 1 | 帝王魂魄、阿德里安、罗兰、格瑞姆 | 无切换（铸剑炉前全程，与 SC-T3 同场景但魂魄已实体化） |
| SC-6 局势判定 | 1 | 罗兰、史官 | 无切换（史官铺卷轴） |
| SC-7a 统一大陆 | 1 | 阿德里安、罗兰 | 无切换（广角大陆俯瞰） |
| SC-7b 异军突起 | 1 | 异界统帅、罗兰 | 无切换（南方海岸海雾舰队） |
| SC-8 多结局 | 9 | 按结局不同（见结局图清单） | 每个结局独立1张图 |
| SC-9 终章尾声 | 0（复用） | 按结局复用对应 SC-8 结局图 | 无需新增（复用结局图） |

**结局图生成**

- 输出路径：`src/assets/images/endings/`（16:9）。
- 共 9 张：`end_monarch` / `end_republic` / `end_uprising_monarch` / `end_uprising_republic` / `end_purify_mercy` / `end_refusal` / `end_regent` / `end_lonely` / `end_defeat`。
- 结局图中出现角色时同样必须复用角色视觉特征锚点表中的描述。

**随机事件图片需求**

随机事件使用通用事件弹窗 UI（角色头像 + 文字框），**不生成专门场景图**。原因为：
1. 随机事件在地图任意位置触发，场景不固定；
2. 事件弹窗 UI 以 `portrait` 图标 + 角色头像图为主，不需要 16:9 背景图；
3. 生成 13 个事件的场景图成本过高且收益低。

随机事件的视觉资源仅需要：
- `portrait` 字段对应的 emoji 图标（运行时渲染，无需图片文件）；
- 出场角色的头像图（`src/assets/images/portraits/<id>_avatar.jpg`，已在角色图阶段生成）；
- 若后续需要为 E20b 连锁事件增加专门的揭示场景图，可追加 `event_missing_reveal.jpg`。

#### C. 语音生成（在场景图之后）

**数据链路**

1. **音色事实源**：`src/assets/data/characters.json`——每个角色含 `voice.edgeVoice / rate / pitch / volume` 参数，旁白对应 `characterId = narrator`。该文件**仅用于语音生成参考**，运行时不加载。
2. **语音清单（生成用 + 运行时索引）**：`src/assets/data/dialog_voice.json`——JSON 格式，含 `voices`（生成清单数组）与 `index`（运行时索引对象）两个顶层字段。每条语音记录字段为 `voice_id / character_id / edge_voice / rate / pitch / volume / emotion / text / output_path`。新增/修改 `dialogs-x` 或 `剧情走向（dialogs）` 后，须同步在此清单追加对应条目；生成脚本会自动维护 `index` 字段。
3. **生成工具**：任意 Edge TTS 兼容工具（推荐 `edge-tts` Python 库），按清单逐条调用。
4. **输出路径**：`src/assets/voice/{scenes,events,endings,narration}/`，文件名与 `voice_id` 末段一致，扩展名 `.mp3`。
5. **运行时索引**：已合并入 `dialog_voice.json` 的 `index` 字段——游戏通过 `voice_id` 查询已生成 mp3 的相对路径（原 `voice-index.json` 已废弃，不再单独存在）。

**按人物分别生成**

- 解析 `dialogs-x` 与 `剧情走向（dialogs）` 中每行的 `说话人（可选表情/动作）：台词`。
- 按说话人查 `characters.json` 取音色参数：旁白 → `narrator`；角色 → 对应 `characterId`（如 `roland` / `adrian` / `lich_king`）。
- 同一段 `dialogs-x` 中多名说话人 → 拆成多条 `voice_id` 分别生成，运行时按顺序拼接播放。
- 表情/动作描述（括号内文字）**不朗读**，仅作语音情感参考；`text` 字段只保留实际台词。
- **emotion 字段**用于指导 TTS 情感处理：可选值 `neutral / calm / serious / determined / sad / angry / fearful / hesitant / mysterious / passionate / solemn / narrative`，需与角色口吻及台词情境匹配。

**情感标注参考表（按角色口吻）**

| 角色 | 默认情感 | 情感变化场景 |
| --- | --- | --- |
| 罗兰 | `determined` | 迟疑→`hesitant`；悲悯→`sad`；激昂→`passionate` |
| 阿德里安 | `solemn` | 迟疑→`hesitant`；动情→`sad`；揭示真相→`serious` |
| 伊泽尔 | `serious` | 怒其不争→`angry`； oath 场景→`solemn` |
| 巫妖之王 | `mysterious` | 全程空洞回响 |
| 卡尔萨斯 | `hesitant` | 残忆显形→`sad`；求死→`fearful` |
| 赤焰龙皇 | `angry` | 背后藏悲→`sad`；傲慢→`passionate` |
| 薇拉 | `hesitant` | 隐忍→`sad`；决意→`determined` |
| 赛拉菲姆 | `solemn` | 阴鸷→`angry`；教条→`serious` |
| 深渊魔王 | `mysterious` | 孤独显形→`sad`；蛊惑→`passionate` |
| 伊格尼斯 | `passionate` | 虔诚→`solemn` |
| 格瑞姆 | `sad` | 粗豪→`angry`；悔恨→`fearful` |
| 帝王魂魄 | `solemn` | 慈悲→`sad`；威严→`serious` |
| 异界统帅 | `serious` | 旧忆→`sad`；冷峻→`angry` |
| 盲眼先知 | `mysterious` | 全程谜语押韵 |
| 商队领队 | `neutral` | 世故→`passionate`（推销时） |
| 旁白 | `narrative` | 全程沉稳叙事 |

**生成命令示例**

```bash
# 安装 edge-tts
pip install edge-tts

# 按清单逐条生成（伪代码，实际可用 Python 脚本读取 dialog_voice.json 解析后批量调用）
edge-tts --voice zh-CN-YunjianNeural --rate "+5%" --pitch "-5Hz" --volume "+5%" \
  --text "剑会回应改变这片土地的人——那便从我脚下的路开始。" \
  --write-to-media src/assets/voice/scenes/sc0_intro.mp3
```

> 仓库已提供 `scripts/generate-dialog-voice.mjs`，可直接运行 `node scripts/generate-dialog-voice.mjs` 重新生成 `src/assets/data/dialog_voice.json`（含 `voices` 清单与 `index` 运行时索引）。实际语音文件需用 edge-tts 按 `voices` 数组中的参数逐条生成到 `output_path` 指定路径。

**新增对话的语音生成步骤**

1. 在本文件 `dialogs-x` 或 `剧情走向（dialogs）` 中写好台词，确认 `说话人`。
2. 运行 `node scripts/generate-dialog-voice.mjs` 重新生成 `src/assets/data/dialog_voice.json`，脚本会解析本文件所有对话并自动维护 `voices` 清单与 `index` 索引；`voice_id` 按场景前缀命名（如 `scenes/sc0_xxx` / `events/exx_xxx` / `endings/end_xxx`）。
3. 调用 edge-tts 按 `dialog_voice.json` 中 `voices` 数组的参数生成单条或批量语音到 `output_path`。
4. 在 `narrative-scenes.json` / `random-events.json` 的对应分支 `voice` 字段引用该 `voice_id`（运行时通过 `dialog_voice.json` 的 `index` 字段解析路径）。

#### D. 出场人员与资源生成的联动

- **出场人员**字段用于校验：场景图中应出现的角色必须与 `出场人员` 列表一致；若 `出场人员` 含某角色但该角色在 `dialogs-x` 中无台词，仍需在场景图 Prompt 中描述其视觉特征（如 SC-T3 / SC-5 的格瑞姆虽无台词但须在铸剑炉前出现）。
- **speaker** 字段用于语音生成：仅 `speaker` 中列出的人物需要生成语音；`出场人员` 中未在 `speaker` 列出的人物不生成语音（如无台词的格瑞姆、狮鹫骑士团群演）。
- 新增场景时，须同时更新四处：
  1. `出场人员`（决定场景图角色）与 `speaker`（决定语音生成）—— 写在 `docs/story-script.md` 的对应场景脚本中。
  2. `src/assets/data/image_prompt.txt`（追加场景图 Prompt，必要时追加新角色全身像 + 头像图）；运行 `node scripts/generate-pic-prompt.mjs` 可重新生成。
  3. `src/assets/data/dialog_voice.json`（追加语音条目，按说话人拆分）；运行 `node scripts/generate-dialog-voice.mjs` 可重新生成（含 `voices` 清单与 `index` 索引）。
  4. `src/assets/data/narrative-scenes.json` 或 `random-events.json` 或 `side-quests.json`（追加运行时场景对象，含 `voice` / `bgImage` 字段引用）；并在 `src/assets/data/resource-manifest.json` 中登记新图片资源（运行 `node scripts/generate-resource-manifest.mjs` 可重新生成）。

#### E. 一键再生成流程（下次修改剧情后）

1. **修改剧情**：在 `docs/story-script.md` 中修改/新增 `dialogs-x` 与 `剧情走向（dialogs）`，确认 `speaker` 与 `出场人员`。
2. **重新生成 image_prompt.txt**：运行 `node scripts/generate-pic-prompt.mjs`，按本节 A、B 规则重新生成 `src/assets/data/image_prompt.txt`，更新角色全身像、头像图、场景图、结局图的 Prompt。注意保持编号连续与文件名与 `resource-manifest.json` 一致。
3. **重新生成 dialog_voice.json**：运行 `node scripts/generate-dialog-voice.mjs`，按本节 C 规则解析 `docs/story-script.md` 中所有 `dialogs-x` 与 `剧情走向（dialogs）` 的说话人与台词，结合 `characters.json` 的音色参数，重新生成 `src/assets/data/dialog_voice.json`（含 `voices` 清单与 `index` 运行时索引），每条语音含 `voice_id / character_id / edge_voice / rate / pitch / volume / emotion / text / output_path`。
4. **同步 data 文件**：运行 `node scripts/generate-story-data.mjs` 重新生成 `src/assets/data/narrative-scenes.json` / `random-events.json` / `tasks.json` / `story-effects.json`（`narrative-scenes.json` 由 `scripts/lib/convert-to-node-graph.mjs` 自动从旧格式 + `dialog_voice.json.playbackSequences` 转换为节点图格式，详见 F 小节）；运行 `node scripts/generate-resource-manifest.mjs` 重新生成 `resource-manifest.json` 与 `characters.json`，将新增图片 key 登记到 `resource-manifest.json`。
5. **执行生成**：调用 SDXL 工具按 `image_prompt.txt` 生成图片；调用 edge-tts 按 `dialog_voice.json` 的 `voices` 数组生成语音。
6. **格式校验**：执行 `git diff --check` 确认无空白错误；执行 `node scripts/audit-story-loading.mjs` 确认节点图结构与资源引用通过审计；执行 `npm.cmd run build` 确认 TypeScript 通过。

#### F. 节点图自动生成逻辑（narrative-scenes.json 转换规则）

> 本小节描述 `scripts/lib/convert-to-node-graph.mjs` 的转换规则。该模块是**纯函数**，导出 `convertNarrativeScenesToNodeGraph(src, dialogVoice)`，输入旧格式 narrative-scenes 对象 + dialogVoice 对象，输出节点图格式对象。由 `scripts/generate-story-data.mjs` 调用。

**数据流**：

```
.dbg/git-ns.json（旧格式，含 text/mode/choices，无 nodes/startNodeId）
        +
src/assets/data/dialog_voice.json.playbackSequences（含 <sceneId>.dialogs-1 / <sceneId>.<choiceId> / gameOver.<endingId>）
        │
        ▼
convertNarrativeScenesToNodeGraph(src, dialogVoice)
        │
        ▼
src/assets/data/narrative-scenes.json（节点图格式，含 startNodeId/nodes[]，无 text/mode/choices/introVoice）
```

**转换规则**：

1. **开场白拆分（intro 节点）**：从 `playbackSequences[sceneId + '.dialogs-1']` 取 `voiceId[]` 数组，**每段 voiceId 拆分为独立的 `dialogue` 节点**，按顺序用 `next` 串接：
   - 节点 ID：`intro_1` / `intro_2` / ... / `intro_<n>`
   - 最后一段：若 scene 有 choices 则 `next: 'choose'`；若无 choices（纯对话场景如 `story_regent_truth`）则 `end: true`
2. **选择节点（choose 节点）**：从旧 `scene.choices[]` 构造 `choice` 节点：
   - 节点 ID：`choose`
   - 每个 choice 保留 `id/label/voice/handler/storyFlag/storyDirection`，移除 `description` 与 `reward`（选择框只用 `label`）
   - 每个 choice 的 `voice` 字段：优先用 `CHOICE_VOICE_OVERRIDE` 字典覆盖（处理 noOp 选项等特殊情况，如 `story_soul_abyss.soul_direct` → `scenes/sc2_soul_enter`），否则保留旧 `choice.voice`
   - `next` 指向：若 `playbackSequences[sceneId + '.' + choiceId]` 非空则 `resp_<choiceId>`，否则 `end_<choiceId>`
3. **回应节点（resp / end 节点）**：从 `playbackSequences[sceneId + '.' + choiceId]` 取 `voiceId[]` 数组构造 `dialogue` 节点：
   - 有回应语音：节点 ID `resp_<choiceId>`，`voices: voiceId[]`，`end: true`
   - 无回应语音 fallback：节点 ID `end_<choiceId>`，`voices: []`，`text` 取自 `RESP_TEXT_FALLBACK` 字典（目前仅 `story_soul_abyss.soul_direct` 一条，过渡字幕"你不再言语，提剑直入魂渊深处..."）
4. **纯对话场景兜底（无 dialogs-1 语音且无 choices）**：构造 1 个 `dialogue` 节点 `intro_1`，`voices: []`，`text: scene.text` 作为字幕兜底，`end: true`。目前仅 `story_epilogue` 触发此分支（按结局旗标动态选取，无对应语音）。
5. **结局场景精简**：`endingScenes[]` 仅保留 6 个核心字段：`id/triggerCondition/title/portrait/bgImage/bgm`；移除 `text/mode/choices/introVoice`。
6. **scene 级旧字段清理**：每个 scene 移除 `text/mode/choices/introVoice`，新增 `startNodeId/nodes`；保留元数据字段 `id/act/trigger/triggerCondition/speaker/characterId/title/portrait/bgImage/bgm/mandatory/continueLabel` 等。

**节点 ID 命名规范**：

- `intro_<n>`：开场白第 n 段（n=1,2,...）
- `choose`：选择节点（唯一）
- `resp_<choiceId>`：有回应语音的选择回应节点
- `end_<choiceId>`：无回应语音的选择终结节点

**依赖关系**：必须先运行 `generate-dialog-voice.mjs` 生成 `dialog_voice.json`，再运行 `generate-story-data.mjs` 才能完成节点图转换。`generate-story-data.mjs` 的 `generateNarrativeScenes()` 会调用 `readData('dialog_voice.json')` 读取已生成的 `dialog_voice.json`；若缺失则跳过 narrative-scenes.json 生成并打印警告。

**后续扩展**：当剧本需要多轮穿插分支（如 `intro → choose → resp → choose_2 → resp_2`）时，需手工编辑 `narrative-scenes.json` 或扩展 `convertScene()` 函数；当前 19 个 scene 拓扑为单轮结构，但运行时引擎（`useNarrativeNode`/`resolveNarrativeChoice`）已就绪支持任意拓扑。详见 `docs/story-node-graph-design.md`。

#### G. 脚本依赖图与调用顺序

**依赖图**：

```
generate-dialog-voice.mjs ──► dialog_voice.json ─────────────────┐
                                                                   │
                                                                   ▼
generate-pic-prompt.mjs ───► image_prompt.txt ──────────► (无下游)

generate-resource-manifest.mjs ──► characters.json + resource-manifest.json (无下游)

.dbg/git-ns.json + dialog_voice.json ──► generate-story-data.mjs ──► narrative-scenes.json
.dbg/git-re.json ─────────────────────────────────────────────────► random-events.json
.dbg/git-tasks.json ───────────────────────────────────────────────► tasks.json
storyEffects 静态映射 ─────────────────────────────────────────────► story-effects.json
```

**调用顺序**（按依赖关系）：

```powershell
# 1. 先生成 dialog_voice.json（其他脚本依赖此文件，必须最先运行）
node scripts/generate-dialog-voice.mjs

# 2. 并行生成图片提示词 + 资源清单（无相互依赖，可并行）
node scripts/generate-pic-prompt.mjs
node scripts/generate-resource-manifest.mjs

# 3. 最后生成剧情数据文件（依赖 dialog_voice.json，由 convert-to-node-graph.mjs 自动转换节点图）
node scripts/generate-story-data.mjs
```

**全量重新生成一键命令**（PowerShell）：

```powershell
node scripts/generate-dialog-voice.mjs; node scripts/generate-pic-prompt.mjs; node scripts/generate-resource-manifest.mjs; node scripts/generate-story-data.mjs
```

**数据源说明**：

- `docs/story-script.md`：唯一事实源（剧本撰写口径）
- `.dbg/` 下的 JSON（`git-ns.json` / `git-re.json` / `git-tasks.json`）：git HEAD 导出的旧格式数据化产物参考，作为生成脚本的数据化输入；这是**旧字段格式**（含 `text/mode/choices`，无 `nodes/startNodeId`），由 `convert-to-node-graph.mjs` 转换为节点图格式
- `.dbg/git-sq.json`：已废弃（side-quests 已合并入 `tasks.json`，不再单独生成 `side-quests.json`）
- 生成脚本不对 `.dbg/` 进行回写；如需更新 `.dbg/`，需手工执行 `git show HEAD:src/assets/data/<file>.json > .dbg/<file>.json`

**验证命令**（重新生成后必须执行）：

```powershell
# 节点图结构与资源引用审计（关键，确保不破坏节点图迁移成果）
node scripts/audit-story-loading.mjs
# 预期：19/19 scene 通过 9 项节点图结构审计，0 issue；运行时模拟 19/19 通过

# TypeScript 编译检查
npm.cmd run build

# 格式校验
git diff --check
```

---

### 5.2 序章与幕间脚本

#### SC-0 · 序章「狮鹫的黎明」  `story_prologue`
- **触发**：新游戏开始（`gameStore` 初始 `narrativeScene`）。`mode:'choice'`，`mandatory:true`。
- **speaker**：旁白、摄政官阿德里安、罗兰 ｜ **出场人员**：罗兰（被加冕者）、摄政官阿德里安（主持加冕并与罗兰对话） ｜ **portrait**：👑
- **dialogs-1**：
> 旁白：风自狮鹫崖的海面吹上城墙，吹动了你加冕披风的金边。今夜你正式登基。北境的暗影王国、西南的亡灵军团、东南的深渊教团，三家同时扩军；赤焰龙皇、巫妖之王、深渊魔王各率混编军团盘踞地图三角。
>
> 摄政官阿德里安（垂下眼）：孩子，三百年前先王奥兰多留下那句"剑在则王在"——可他没说，**剑魂若不愿认你呢**？今夜你眼中那点星辉，或许是个征兆，或许是……罢了。出征前，王国有两件事想听你的意思。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `prologue_ready` | 接受使命，领兵出征 | +500 金币（远征军费） | 置 `flag.pragmatic`（务实路线） | 罗兰：给我军费，剑锋自会开路。<br>摄政官阿德里安：务实如你，倒像先王年轻时的模样。 |
  | `prologue_people` | 先安顿百姓 | +100 食物 + 城堡人口 +20 | 置 `flag.benevolent`（仁政路线）；Act I 朝贡任务初始好感 +10 | 罗兰：没有粮仓的远征，只是送死。<br>摄政官阿德里安：仁政先于王政，孩子，你比先王更早想通这件事。 |
  | `prologue_lore` | 追问古剑传说 | +50 金币（古物津贴） | 置 `flag.seekSword`；Act III 魂渊演出额外揭示"剑魂往事"支线台词；§2.4 伏笔的第一次显形 | 罗兰：摄政官，那把剑…真的还能找回来吗？<br>摄政官阿德里安（迟疑）：…… |

#### SC-1 · Act I 开启「外交奠基」  `story_act1`
- **触发**：`task_1` 与 `task_2` 均完成 → 任务链解析器 `addTask('Q_tribute')` 并 `queueNarrativeScene(story_act1)`。`mode:'choice'`，`mandatory:true`。
- **speaker**：旁白、摄政官阿德里安、伊泽尔、罗兰 ｜ **出场人员**：罗兰（被征询者）、摄政官阿德里安（展开旧地图）、伊泽尔（推门进来带边境霜尘） ｜ **portrait**：📜
- **dialogs-1**：
  > 旁白：摄政官展开一张旧地图，边角已经磨损。狮鹫骑士团团长伊泽尔推门进来，铠甲还带着边境的霜。
  >
  > 摄政官阿德里安：探马回报，三股暗影之外，南方八支部落各自为政，谁先拢住他们，谁就多一分底气。
  >
  > 伊泽尔：罗兰，你登基三月，三种决议都已备好，只等你一句话。你要从哪一手开始？

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `act1_internal` | 稳固内政，厚植根基 | +200 金币 +50 木材 | 置 `flag.act1_econ`；Q_tribute 朝贡成本 -10% | 罗兰：先把家底做实。 |
  | `act1_diplo` | 主动外联，试探诸国 | 对某非战势力 relation +15 | 置 `flag.act1_diplo`；`task_3` 同盟门槛降低 | 罗兰：先礼后兵。 |
  | `act1_raid` | 出兵试探边境 | 揭示 1 个邻近弱怪营地（地图标记） | 置 `flag.act1_raid`；在玩家 6–12 格生成弱怪并 `forcePassable`；该势力 `relation -5` | 罗兰：用剑说话最实在。<br>伊泽尔：破誓容易，补誓难，罗兰。 |

### 5.2.1 幕间过渡场景（新增 · 让节奏有呼吸）

> 设计目的：原版 Act 之间仅靠任务 `unlocks` 机械驱动，节奏生硬。本节增加 **SC-T1/T2/T3 三场过渡演出**，让玩家在主线节奏之间感受到**时间流逝、人物心境、地图演化、悬念铺垫**。三场均为 `mode:'choice'` 但非强制（`mandatory:false`），只影响后续台词与旗标细节。

#### SC-T1 · Act I → Act II 过渡「剑选之夜」  `story_transition_1`
- **触发**：Q_tribute 完成、task_3 同盟完成（Act I 全清）。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、罗兰、摄政官阿德里安 ｜ **出场人员**：罗兰（阳台上独白）、摄政官阿德里安（端温酒来） ｜ **portrait**：🌙
- **dialogs-1**：
  > 旁白：夜，城堡阳台，月未圆。摄政官推门，端来一碗温酒。
  >
  > 罗兰（独白）：朝贡已成，盟友已立，按理我该轻松。可那夜登基时摄政官说"剑魂若不愿认你"——这话像根刺，扎在心口三月不化。
  >
  > 摄政官阿德里安：孩子，今夜不必想那么多。先王也曾在这阳台上站过整夜——他第二天告诉我，他不是想明白的，是**走明白的**。剑选其主，从来不靠想，靠走。
  >
  > 旁白：罗兰接过酒，望向东方火光。
  >
  > 罗兰：那么我先去走巫妖那一程。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `t1_resolve` | 立誓出征，先走巫妖 | 英雄 +5 ATK（信念加持，永久） | 置 `flag.t1_resolve`；SC-B1 巫妖战前台词改变 | 罗兰：走明白的，比想明白的更稳。 |
  | `t1_doubt` | 自问是否够格 | 解锁**额外支线**："王陵祭拜"（前往先王墓触发 SC-S0 前传） | 置 `flag.t1_doubt`；`addTask('Q_royal_tomb')`；SC-3 魂魄战前多一项"以疑者之心问剑魂"分支 | 罗兰：若剑魂不认我，我做的这一切算什么？ |
  | `t1_pray` | 默祷先王 | 英雄 +10 最大生命（心境平和） | 置 `flag.t1_pray`；SC-2 魂渊之门台词改变（魂魄对罗兰"你比奥兰多安静"） | 罗兰（无台词，只是饮酒，向先王祈祷） |

#### SC-T2 · Act II → Act III 过渡「焰中往事」  `story_transition_2`
- **触发**：三大 Boss 任一被击杀（碎片≥1）后。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、摄政官阿德里安、伊泽尔 ｜ **出场人员**：摄政官阿德里安（书房盯着碎片）、伊泽尔（推门带来卡尔萨斯/薇拉传话）、罗兰（被伊泽尔/摄政官对话的对象） ｜ **portrait**：🔥
- **dialogs-1**：
  > 旁白：城堡书房，烛火跳动。摄政官盯着桌上的本源碎片，像在看一个旧友。伊泽尔推门进来。
  >
  > 摄政官阿德里安：孩子，这碎片里……有记忆。寒霜里是哈伦没死前的智者梦，炎核里是龙皇守火口的日子，深渊之核……先王不愿提它，说那是他的错。
  >
  > 伊泽尔：罗兰，骑士团有消息——卡尔萨斯残部派人传话，说想见你一面，谈"沙下智者"的事。还带话——薇拉女王也派了密使，要谈"龙皇盟约的真相"。
  >
  > 摄政官阿德里安（低声）：碎片集齐三块前，你有时间挑一处走。但去之前，听老臣一句——**三灾不是没理由作恶的**。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `t2_lich` | 前往见卡尔萨斯残部 | 解锁 SC-P1；卡尔萨斯 +3 残忆兵加入（若 SC-P1 后续选择释放） | 置 `flag.knowsLichOrigin`；`addTask('Q_lich_origin')`；SC-B1 已战则补一场残忆对话，未战则 SC-B1 战前增加"残忆共鸣"选项 | 罗兰：走一趟沙下旧居，揭开巫妖前传。 |
  | `t2_dragon` | 前往见薇拉密使 | 解锁 SC-P2；薇拉暗中倒戈，统一线暗影可招降 | 置 `flag.knowsDragonOrigin`；`addTask('Q_dragon_origin')`；SC-B2 战前多一项"质问盟约真相"分支 | 罗兰：走一趟焰峰祭坛，揭开龙皇前传。 |
  | `t2_regent` | 留下问摄政官身世 | 揭示 §2.4 第一伏笔 | 置 `flag.knowsRegent`；SC-3 魂魄战前台词改"摄政官……你也是从那时活下来的？" | 罗兰：你为何活了一千年？<br>摄政官阿德里安：我曾随先王巡礼……（回避"为何活了一千年"） |
  | `t2_rest` | 不听，直接走主线 | 无 | 三灾前传支线**永久关闭**；结局语气偏向"冷酷铁王" | 罗兰：这些事打完再说。 |

#### SC-T3 · Act III → Act IV 过渡「剑坯将成」  `story_transition_3`
- **触发**：SC-4 帝王魂魄抉择完成、SC-5 重铸仪式前。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、罗兰、摄政官阿德里安、伊泽尔 ｜ **出场人员**：罗兰（铸剑炉前独白）、摄政官阿德里安（答罗兰的“剑魂之问”）、伊泽尔（推门带海雾之地消息）、格瑞姆（铸剑师，炉前待命准备重铸）、帝王魂魄（魂魄之光浮动） ｜ **portrait**：⚔️
- **dialogs-1**：
  > 旁白：铸剑炉前，三碎片 + 魂魄之光浮动。
  >
  > 罗兰（独白）：碎片归位，魂魄已收。可重铸不是把碎铁敲回去——是要决定，这把剑**为谁而铸**。
  >
  > 摄政官阿德里安：孩子，你曾问过我"剑魂若不愿认你"。今夜，我答你——剑魂不是不愿，是**在等**。等你决定，是用它镇世，还是与它共治。
  >
  > 伊泽尔（推门，面色凝重）：罗兰，南方海雾之地传来消息——**有什么东西，在海雾里等了很久**。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `t3_king` | 立志为镇世之王 | 剑坯 +5 攻击（王权加持） | 置 `flag.t3_king`；倾向君主专权结局；SC-5 重铸仪式台词改"以王之名" | 罗兰：剑为镇世而铸，不为扬名。 |
  | `t3_republic` | 立志为共治之约 | 解锁**额外支线**："联邦之约"（与所有盟友共签） | `addTask('Q_federation_pact')`；倾向共和国联邦结局；SC-5 重铸仪式台词改"以约之名" | 罗兰：剑不应只属于一人。 |
  | `t3_warning` | 警惕南方异动 | 提前揭示异军伏笔 | 置 `flag.knowsForeignEarly`；SC-7b 异军突起台词增加"我等了你三百年"；异军突起线最终战力 +5%（玩家准备更充分） | 罗兰：海雾里有什么？我要去看看。 |

### 5.2.2 Boss 前传场景（新增 · 让反派立体）

> 设计目的：原版 Boss 战前仅一句嘲讽，反派扁平。本节增加 **SC-P1/P2/P3 三场前传**，揭示三灾**堕落前是谁**、**为何至此**，让玩家胜负都带哀感。三场均为 `mode:'choice'`，非强制，由 SC-T2 解锁。

#### SC-P1 · 巫妖前传「沙下智者」  `story_pre_lich`
- **触发**：SC-T2 选择 `t2_lich` 后，前往 (8,72) 巫妖之王的"沙下旧居"。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、卡尔萨斯、沙下商队老者 ｜ **出场人员**：卡尔萨斯（盯着塔门）、沙下商队老者（推门、揭哈伦命匣之秘）、罗兰（被告知者、选择是否打碎命匣） ｜ **portrait**：🏺
- **dialogs-1**：
  > 旁白：沙漠绿洲，残破的石塔下。卡尔萨斯站着不动，盯着塔门。
  >
  > 卡尔萨斯：……这里曾是哈伦的居所。三百年前，他是"沙下智者"，治沙、医人、写书。后来他妻子死了，他开始研究"复活"。
  >
  > 旁白：沙下老者推门。
  >
  > 沙下商队老者：客官，您来迟了。哈伦早死了——可他的魂没死。被钉在命匣里。他曾哀求巫妖之王放他走，巫妖之王答他："你不许死，你不许忘，你不许停。"
  >
  > 卡尔萨斯（低头）：他不是不记恨。他是**不能记恨**。命匣在，他便只能"吾等"。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `p1_free` | 答应打碎命匣释放哈伦 | SC-B1 战前卡尔萨斯暗中倒戈（命匣弱化 10%，`bossHp *= 0.9`） | 置 `flag.p1_freePromise`；SC-B1 后碎片演出多一句"哈伦谢你"；置 `flag.lichFreed`，结局语气偏慈悲 | 罗兰：我战时不杀他，战后为他解咒。 |
  | `p1_kill` | 拒绝，仍以剑问罪 | 无 | SC-B1 标准开战；卡尔萨斯台词改"你不会懂的，罗兰" | 罗兰：他若不杀，便不会乱。 |
  | `p1_doubt` | 询问哈伦是否还能救 | 揭示"哈伦人性残存但已不可逆" | 置 `flag.p1_doubt`；SC-B1 战后多一段"哈伦最后一句人话"演出 | 罗兰：若他还有一丝人性呢？ |

#### SC-P2 · 龙皇前传「焰主守火」  `story_pre_dragon`
- **触发**：SC-T2 选择 `t2_dragon` 后，前往 (72,8) 龙皇旧日的"焰峰祭坛"。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、薇拉密使、焰峰部落老祭司 ｜ **出场人员**：薇拉密使（低声开口揭狮鹫王室分支）、焰峰部落老祭司（揭龙皇堕化真相）、罗兰（被对话、决定是否寻两全之法） ｜ **portrait**：🌋
- **dialogs-1**：
  > 旁白：焰峰高地，火山口旁。薇拉密使低声开口。
  >
  > 薇拉密使：罗兰，本该是我姑祖母来见你，但她被困在教廷。三百年前，我们狮鹫王室分了两支——我这一支被龙皇要走了盟约，你那一支留在了崖上。
  >
  > 焰峰部落老祭司：龙皇曾是"焰主"，守这火山口千年。后来教廷来了，要献祭——血祭能让封印更稳，但龙皇会被堕化。先王奥兰多曾反对，但教廷不听。龙皇堕化那夜，他烧了七座城，可**烧的第一座，是教廷的祭坛**。
  >
  > 薇拉密使：我们不是不能倒戈，罗兰。但龙皇封印在我族血脉里——他死，我们也死。除非……

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `p2_promise` | 答应寻找"两全之法" | SC-B2 战前薇拉暗中倒戈（教廷兵 30% 撤退，`enemyRetreat = 0.3`） | 置 `flag.p2_promise`；SC-B2 后多一段演出"龙皇低吼'本皇谢你，孩子。'"；统一线暗影可招降 | 罗兰：我会找不杀龙皇也能解放薇拉一族的方法。 |
  | `p2_kill` | 拒绝，"两全之法"不存在 | 薇拉 `relation -20` | 置 `flag.p2_refused`；SC-B2 战前薇拉含泪离去；统一线暗影不可招降 | 罗兰：薇拉，我知道你心疼族人，但龙皇不能留。 |
  | `p2_research` | 提议先研究封印 | 解锁支线 `Q_seal_research`（前往地下城图书馆） | `addTask('Q_seal_research')`；完成后 SC-B2 多一项"以典籍解除血脉封印"分支 | 罗兰：给我时间，我去查典籍。 |

#### SC-P3 · 魔王前传「辉光下的暗影」  `story_pre_demon`
- **触发**：SC-T2 选择 SC-P3（若 SC-T2 未触发，则由 SC-T3 `t3_warning` 间接解锁）。`mode:'choice'`，`mandatory:false`。
- **speaker**：旁白、大祭司伊格尼斯、海雾之地渔夫 ｜ **出场人员**：大祭司伊格尼斯（盲眼向海、揭魔王为“辉光下的暗影”）、海雾之地渔夫（跪地报海雾之声变化）、罗兰（被伊格尼斯传话、决定是否承认暗影） ｜ **portrait**：🌊
- **dialogs-1**：
  > 旁白：南方海雾之地，裂隙边缘。伊格尼斯盲眼向海。
  >
  > 大祭司伊格尼斯：罗兰，你不该来这里。可你来了，便听我一言。魔王不是灾，魔王是**辉光下的暗影**——他被压在裂隙里一千年，因为创世时他被诸神选作"影子"。
  >
  > 旁白：渔夫跪地。
  >
  > 海雾之地渔夫：客官，海雾里常传来"另一种语言"的声音。我家祖父说，他爷爷那辈听见的是哀求，现在听见的是叫好。
  >
  > 大祭司伊格尼斯（低声）：魔王堕化前，曾对先王奥兰多一句话——"你照了我的光，便也要照我的影。"先王没答。所以他等了三百年，等一个能答的人。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `p3_acknowledge` | 承认暗影也是大陆一部分 | SC-B3 战前台词改"魔王，我答奥兰多未答之问"；战斗 `bossHp *= 0.92`（魔王听到答案，松懈） | 置 `flag.p3_acknowledge`；SC-B3 后碎片演出多一句"魔王回响'……三百年，终于有人答了'"；异军突起线可策反偏师 | 罗兰：光与影本就该共生。我若胜魔王，会给他一个位置。 |
  | `p3_seal` | 坚持重新封印 | 无 | SC-B3 标准开战；异军突起线无策反分支 | 罗兰：暗影不能上桌，只能锁。 |
  | `p3_ask_origin` | 询问魔王与异界的关系 | 揭示异界伏笔——魔王"听见海外三百年" | 置 `flag.knowsForeignOrigin`；SC-7b 异军统帅台词改"我们等了三百年——魔王告诉过你，对吗？" | 罗兰：魔王，你听见海外之声了吗？ |

---

### 5.3 三大 Boss 战前演出（每个均含"质问/强攻"双分支）

> 三场均为 `mode:'choice'`、`mandatory:true`，在英雄与 Boss 相邻格触发。两分支都进入战斗；差异在**战术奖励 + 旗标**，影响终章帝王魂魄的难度与台词。

#### SC-B1 · 巫妖之王「寒霜低语」  `story_boss_lich`
- **speaker**：巫妖之王 ｜ **出场人员**：巫妖之王（命匣嵌寒霜碎片）、罗兰（被嘲讽的“凡躯君王”、Boss 对垳者） ｜ **portrait**：💀 ｜ **坐标** (8,72)
- **dialogs-1**：
  > 巫妖之王：凡躯的君王啊。你收走的每一片寒霜，都是吾从英雄王尸骨上剥下的。寒霜碎片就嵌在吾的命匣里——但你若以为夺下它便算赢，便太小看这千年的雪了。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `boss_lich_parley` | 质问亡灵秘术，逼问魂渊线索 | 战后额外获得 `flag.knowsSoulAbyss`（揭示 `dungeon_3` 入口坐标）+ 本场战斗巫妖首回合伤害 -30%（`enemyFirstStrike *= 0.7`） | 置 `flag.lichLore`；SC-3 帝王魂魄战前可多一项"以巫妖之秘削弱魂魄"选项 | 罗兰：吾等为何不杀英雄王？说出魂渊真相。 |
  | `boss_lich_fight` | 不作多言，以剑问罪 | 无额外，标准开战 | 直接 `enterBattle`；置 `flag.lichSlain`；掉 `iceShard` | 罗兰：碎片我要，命匣也要砸。 |

#### SC-B2 · 赤焰龙皇「焚野之傲」  `story_boss_dragon`
- **speaker**：赤焰龙皇 ｜ **出场人员**：赤焰龙皇（心口嵌炎核碎片）、罗兰（被嘲讽的“狮鹫”主人、Boss 对垳者） ｜ **portrait**：🐉 ｜ **坐标** (72,8)
- **dialogs-1**：
  > 赤焰龙皇：本皇焚过百座王城。你的狮鹫，不过是下一道加餐的炭火。炎核碎片在吾心口燃烧——想要它，先熬过这场火。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `boss_dragon_parley` | 嘲讽其孤军，诱其说出暗影盟约 | 战后获得 `flag.dragonLore`（揭示 enemy_1 与龙皇的盟约，对暗影王国后续作战 `relation` 处置更优） | 置 `flag.dragonLore`；统一大陆线中暗影王国更易被"招降"而非全灭 | 罗兰：你曾是守火口的焰主。谁让你堕化的？ |
  | `boss_dragon_fight` | 正面强攻 | 无额外，标准开战 | 直接 `enterBattle`；置 `flag.dragonSlain`；掉 `fireShard` | 罗兰：你这把老骨头，今日便烧成灰。 |

#### SC-B3 · 深渊魔王「裂隙回响」  `story_boss_demon`
- **speaker**：深渊魔王 ｜ **出场人员**：深渊魔王（掌心嵌深渊之核）、罗兰（被挑衅“过来拿”的对手、Boss 对垳者） ｜ **portrait**：🔥 ｜ **坐标** (72,72)
- **dialogs-1**：
  > 深渊魔王：魔王在裂隙那端低语——他允诺，把这片大陆烧成献给你我的祭坛。深渊之核就在吾掌心。过来拿。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `boss_demon_parley` | 反问裂隙另一端是谁 | 战后获得 `flag.demonLore`（揭示 enemy_3 教团真意，异军突起线中外来军团可被"策反"一支） | 置 `flag.demonLore`；异军突起线可解锁"招安异界偏师"分支 | 罗兰：我照了你的光，也照你的影。但暗影不该上桌。 |
  | `boss_demon_fight` | 以剑封喉 | 无额外，标准开战 | 直接 `enterBattle`；置 `flag.demonSlain`；掉 `abyssShard` | 罗兰：我不答神的问题，我只拔剑。 |

> **碎片拾取演出**（三场通用）：击杀后 `battleResultActions.ts` 置 `killedBosses` 并 `queueNarrativeScene(story_shard_pickup)`（`mode:'dialogue'`），文案如"寒霜碎片自巫妖命匣脱出，没入你的行囊——魂渊之门已向你敞开一线。"，置 `flag.iceShard/fireShard/abyssShard`。

---

### 5.4 终章前置：魂渊与帝王魂魄

#### SC-2 · 魂渊之门「本源共鸣」  `story_soul_abyss`
- **触发**：三碎片齐（`iceShard&&fireShard&&abyssShard`）→ 任务链解析器 `addTask('主线四')` 并 `queueNarrativeScene(story_soul_abyss)`。`mode:'choice'`，`mandatory:true`。
- **speaker**：帝王魂魄（远响） ｜ **出场人员**：帝王魂魄（远响引路）、罗兰（被邀请入魂渊） ｜ **portrait**：🌟
- **dialogs-1**：
  > 帝王魂魄（远响）：三片本源归位，地心的封印开始松动。魂渊就在你脚下——但门后是我沉睡千年的剑魂。进来，或者带着碎片另寻他法，都由你。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `soul_enter` | 携碎片直入魂渊 | 进入 `dungeon_3`（标准） | `enterDungeon('dungeon_3', heroId)`；置 `flag.soulEntered` | 罗兰：祭告是仪式，剑是答案。 |
  | `soul_pray` | 先祭告英灵，求剑魂庇佑 | 英雄临时最大生命 +15（仪式加持，本场地下城有效） | `hero.maxHp += 15`；`enterDungeon`；置 `flag.soulPray`；SC-3 魂魄战前多一项"以祭告之诚降伏魂魄"选项 | 罗兰：我要让先王知道，我来了。 |

#### SC-3 · 帝王魂魄战前「剑魂本源 · 反转揭密」  `story_boss_emperor`
- **触发**：进入 `dungeon_3` 深处，Boss 实体相邻。`mode:'choice'`，`mandatory:true`。
- **speaker**：旁白、帝王魂魄、摄政官阿德里安 ｜ **出场人员**：帝王魂魄（以剑魂之姿守望）、摄政官阿德里安（推门意外现身、揭示千年守剑之誓）、罗兰（被对话的继任者人选） ｜ **portrait**：👑
- **dialogs-1**：
  > 旁白：魂渊深处，无光，只有剑魂自照。
  >
  > 帝王魂魄：吾以剑魂之姿守望千年。三灾合力将吾封入地心，只为阻止有人重握全大陆的本源。
  >
  > 帝王魂魄（停顿，光晕变柔）：但孩子，你既走到这里，便该知道一个真相——**吾从未被封**。是吾自己选择留下。
  >
  > 旁白：摄政官阿德里安推门——他不该出现在地下城，可他来了。
  >
  > 摄政官阿德里安：罗兰，他说的是真的。先王临终托我守这剑魂，等一位"能答两难之人"。三百年我等的就是你。
  >
  > 帝王魂魄：孩子，**重铸吾身不是修复剑——是选择继任者**。奥兰多之后无人能承辉光血脉，但你的眼中有星。迎战前，你尚有一丝余地——也可在此放下剑，让大陆自行走完它的命运。

- **dialogs-1-分支**（前置旗标解锁额外项 · 反转后新增"放下"分支）：
  | id | label | 条件 | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- | --- |
  | `emperor_fight` | 以镇世之志迎战 | 始终可用 | 标准开战 | 直接 `enterBattle`；置 `flag.emperorSlain` | 罗兰：剑选其主，今日便战。 |
  | `emperor_resonate` | 以三灾之秘共鸣，削弱剑魂 | 需 `lichLore\|\|dragonLore\|\|demonLore` | 帝王魂魄 HP -15%（`bossHp *= 0.85`） | 置 `flag.emperorResonance`；SC-4 收复抉择"融合"线额外 +10% 全属性 | 罗兰：我已知三灾之名，魂魄你松一松。 |
  | `emperor_pray` | 以祭告之诚降伏 | 需 `soulPray` | 帝王魂魄首回合不行动（`bossSkipTurn1 = true`，赐你先手） | 置 `flag.emperorPray`；SC-4"净化"线额外 +治疗光环 | 罗兰：先王，让我试试看。 |
  | `emperor_regent`（新增） | 询问摄政官真实身份 | 需 `flag.knowsRegent` | 揭示摄政官=奥兰多生前侍从，活一千年守剑魂；摄政官战后加入 | 置 `flag.regentRevealed`；战后 `addHero('regent_adrian')`；SC-4 多一项"以侍从之诚共铸"分支；结局语气偏"传承守护" | 罗兰：阿德里安，你为何活了一千年？ |
  | `emperor_refuse`（新增） | 放下剑，让大陆自走 | 始终可用 | 跳过帝王魂魄战 | 置 `flag.refusedSword`；触发隐藏结局 `end_refusal` | 罗兰：这把剑，我不铸了。 |

#### SC-3.5 · 反转揭密「侍从千年」  `story_regent_truth`（新增）
- **触发**：`flag.regentRevealed` 置位后，离开 `dungeon_3` 时自动 `queueNarrativeScene`。`mode:'dialogue'`，无分支。
- **speaker**：摄政官阿德里安、罗兰 ｜ **出场人员**：摄政官阿德里安（担白千年誓约）、罗兰（被告知者） ｜ **portrait**：🕰️
- **dialogs-1**：
  > 摄政官阿德里安：罗兰，你既已知，老臣便不再瞒。三百年前，先王临终握着我的手说——"阿德里安，剑魂会等一个人。你替我守到他来。"我便守了。守了王城陷落、守了三灾分治、守了你父亲战死、守了你长大。我活一千年不是诅咒，是誓言。剑魂认了你，老臣的誓言便满了。今后，**你不必再叫我摄政官**——叫我阿德里安就好。
  >
  > 罗兰（低头）：阿德里安……你比任何王都更像王。

#### SC-4 · 收复帝王魂魄「净化 / 融合」  `story_soul_recover`
- **触发**：`BossEmperorSoul` 被击败后 `queueNarrativeScene(story_soul_recover)`。`mode:'choice'`，`mandatory:true`。**这是决定结局气质的关键分支。**
- **speaker**：帝王魂魄（将散未散） ｜ **出场人员**：帝王魂魄（将散未散、授取舍之权）、罗兰（被授予重铸抉择权） ｜ **portrait**：✨
- **dialogs-1**：
  > 帝王魂魄：剑身可铸，剑魂难驯。你既胜我，便握有取舍之权：将吾净化，收为镇世之器；或与吾融合，让本源与你共治山河。此念，将决定这片大陆此后百年的模样。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward（剑之属性） | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `soul_purify` | 净化魂魄，镇世之剑 | 帝王之剑获「净化」属性：全军每回合 +5% 治疗/修复 | 置 `flag.soulPurified`；`hasEmperorSword = true`；置 `flag.swordReforged = true`（解锁 SC-5）；终章偏君主专权/秩序基调 | 罗兰：你守了千年，该歇了。 |
  | `soul_merge` | 与魂魄融合，共治之剑 | 帝王之剑获「融合」属性：同盟/附属势力出兵 +15% | 置 `flag.soulMerged`；`hasEmperorSword = true`；置 `flag.swordReforged = true`（解锁 SC-5）；终章偏共和国/联邦共治基调 | 罗兰：我不要你歇，我要你同行。 |

#### SC-5 · 重铸帝王之剑「仪式」  `story_reforge`
- **触发**：`swordReforged` 置位后 `queueNarrativeScene(story_reforge)`。`mode:'choice'`，`mandatory:true`。
- **speaker**：帝王魂魄、摄政官阿德里安 ｜ **出场人员**：帝王魂魄（发问“最后一锤”）、摄政官阿德里安（说明铸地含义）、罗兰（决定铸地）、格瑞姆（铸剑师，炉前持锤待铸） ｜ **portrait**：⚔️
- **dialogs-1**：
  > 帝王魂魄：孩子，最后一锤。这把剑将重归完整——但选何处铸，将决定它的归宿。
  >
  > 摄政官阿德里安：王座之上铸剑，王权永固；野外祭坛铸剑，与山河共约。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `reforge_castle` | 于狮鹫城堡加冕式重铸 | 城堡防御 +10%（王权象征） | 置 `flag.reforgeAtCastle`；君主专权结局权重 + | 罗兰：以王之名，铸此剑。 |
  | `reforge_field` | 于古战场露天重铸，诸国共睹 | 全势力 relation +8（威望） | 置 `flag.reforgeAtField`；共和国联邦结局权重 + | 罗兰：以约之名，铸此剑。 |

---

### 5.5 终章分支与多结局

#### SC-6 · 局势判定「大陆局势」  `story_endgame_branch`
- **触发**：`swordReforged` 后，任务链解析器检测剩余势力：
  - 若仍有 `diplomacyStatus!=='alliance'` 的中立/敌对势力 → `queueNarrativeScene(story_unify_intro)`（统一大陆线）。
  - 若已全灭或仅余同盟国 → `queueNarrativeScene(story_uprising_intro)`（异军突起线）。
- **speaker**：旁白 ｜ **出场人员**：罗兰（被史官等待的执笔者）、史官（铺开空白的卷轴） ｜ **portrait**：🗺️
- **dialogs-1**：
  > 旁白：剑已重铸。大陆的版图尚未定笔——仍有旗号未伏，或有暗流未显。史官铺开空白的卷轴，等你的下一笔。

- 本场为 `mode:'dialogue'`，仅叙事，无分支。

#### SC-7a · 统一大陆开启「王业或公约」  `story_unify_intro`
- `mode:'choice'`，`mandatory:true`。**speaker**：摄政官阿德里安、罗兰 ｜ **出场人员**：摄政官阿德里安（进言统一路径）、罗兰（决定王业/公约） ｜ **portrait**：🗺️
- **dialogs-1**：
  > 摄政官阿德里安：王上，剑已成，但大陆未尽。八支部落、三家敌国，未服者尚多。你既要镇世，便要一一平定——或者，与他们立下共治之约。

- **dialogs-1-分支**：
  | id | label | 条件 | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- | --- |
  | `unify_solo` | 御驾亲征，单人统一 | 无 | 开启统一主线 | 置 `flag.unify_solo`；`objectives = 消灭中立/敌对`；→ 结局 SC-8 `end_monarch`（若无盟友） | 罗兰：剑已成，山河自归。 |
  | `unify_allied` | 号令同盟，公约共治 | 需存在同盟国 | 开启联邦主线 | 置 `flag.unify_allied`；`objectives = 同盟协同消灭`；→ 结局 SC-8 `end_republic` | 罗兰：山河不应一人之力。 |

#### SC-7b · 异军突起开启「南方的红毯」  `story_uprising_intro`
- `mode:'choice'`，`mandatory:true`。**speaker**：异界统帅、罗兰 ｜ **出场人员**：异界统帅（宣示异界军团岶陆）、罗兰（被宣战的对手） ｜ **portrait**：🌋
- **dialogs-1**：
  > 异界统帅：你们的王座之争，不过是给我们的登陆铺了红毯。南方，从现在起姓"异界"。这片大陆的结局，得先过了我们这关。

- **dialogs-1-分支**（生成临时势力 `enemy_foreign`，占南方，≈玩家 130% 战力）：
  | id | label | 条件 | 奖励 Reward | 处理 Handler | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- | --- |
  | `uprising_solo` | 独力平叛 | 无 | 开启异军主线（无盟友） | 置 `flag.unify_solo`；`spawnEnemyForeign()`；→ 结局 SC-8 `end_uprising_monarch`（若无盟友） | 罗兰：外来者，到此为止。 |
  | `uprising_allied` | 盟军协战 | 需存在同盟国 | 开启异军主线（有盟友支援） | 置 `flag.unify_allied`；`requestAllianceWar`；→ 结局 SC-8 `end_uprising_republic` | 罗兰：异军来犯，请诸国共御外侮。 |

#### SC-8 · 多结局演出  `story_game_*`（`gameOver` 处按 `storyFlags` 选场景，替换现有二元文案）
- **speaker**：旁白 ｜ **出场人员**：罗兰（结局主角）；按结局旗标不同可含摄政官阿德里安、卡尔萨斯（残忆）、异界统帅（渐远）、龙皇、魔王等 ｜ **portrait**：按结局而定
- **dialogs-1-分支**（按 `storyFlags` 推导 `end_*` 并 `queueNarrativeScene`，结局判定优先级：`end_refusal` > `end_purify_mercy` > `end_regent` > `end_uprising_*` > `end_monarch`/`end_republic` > `end_lonely` > `end_defeat`）：
  | 结局 id | 触发条件 | 气质 | 标题 / 肖像 | 剧情走向（dialogs） |
  | --- | --- | --- | --- | --- |
  | `end_monarch` | `swordReforged` + `unify_solo` + 无同盟国 | 铁王座、绝对君主 | 君主专权国家 👑 | 旁白：你以一剑平定了所有旗号。狮鹫旗下的王座，从此再无第二声号令。大陆在你手中，成为一个名字——但夜深时，你常听见摄政官那一句"剑魂若不愿认你"。 |
  | `end_republic` | `swordReforged` + `unify_allied`（或 `uprising_allied`）+ 有同盟国 | 共治议会、联邦 | 共和国·联邦共治 🤝 | 旁白：你重铸的不只是剑，还有诸国共治的契约。帝王之剑悬于议会穹顶，再不专属于一人。薇拉、伊格尼斯、卡尔萨斯——他们的旗，也插在你议会的座席上。 |
  | `end_uprising_monarch` | `swordReforged` + 异军突起线 + 无盟友 | 外敌已平、王权更固 | 异军·君主专权 ⚔️ | 旁白：外来者尽数沉入南方海沟。经此一役，你的王权比统一时更不可撼动——也比你登基时更孤独。海雾里再没有声音，但你常去那片海岸站着。 |
  | `end_uprising_republic` | `swordReforged` + 异军突起线 + 有盟友 | 共御外侮、结盟建国 | 异军·共和国联邦 🕊️ | 旁白：你与盟友并肩把异界军团赶下海。共御外侮的友谊，铸成了联邦的基石。异界统帅临死前说"我们等了三百年，等的就是一个能答你的人"——你答了。 |
  | `end_purify_mercy`（新增） | `soulPurified` + `flag.lichFreed` + `flag.p2_promise` + `flag.p3_acknowledge` | 慈悲之主、三灾归位 | 慈悲净化者 🌟 | 旁白：你不仅重铸了剑，还重铸了三灾。哈伦的命匣碎了，龙皇回火口守火，魔王的暗影在裂隙里有了位置。剑选的不只是王，是缝合者。 |
  | `end_refusal`（新增隐藏） | `flag.refusedSword` | 放剑归隐 | 放剑者 🍃 | 旁白：你在魂渊深处放下了剑。大陆没了王，但也没了三灾。三百年后，史官只写了一句："有王弃剑，国自安。"罗兰这个名字，再没人提起。 |
  | `end_regent`（新增） | `flag.regentRevealed` + `swordReforged` + 同盟 ≥2 | 侍从继志、传承 | 千年侍从 ⚜️ | 旁白：摄政官阿德里安随你走完了最后一段。登基台上，他不肯坐——他说"老臣守的是剑，不是王座"。你把他的名字刻在剑柄背面，与奥兰多并列。 |
  | `end_lonely` | 全灭势力但 `Q_tribute` 未完成（部落尽失） | 冷酷、孤独 | 孤王 🥀 | 旁白：大陆再无对手，也无臣民。你赢了，却只剩剑与回声。摄政官的那句"剑魂若不愿认你"，终于成了你夜里的回响。（备选，低概率） |
  | `end_defeat` | 玩家城堡/英雄全灭 | 失败 | 王国陷落 🔥 | 旁白：摄政官倒在城门下，手握的剑坯滚落尘埃——剑魂仍在等下一个走明白的人。 |

#### SC-9 · 终章尾声「剑归何方」  `story_epilogue`（新增）
- **触发**：任一 `end_*` 结局演出完成后，若玩家选择“继续观看”。`mode:'dialogue'`，无分支。
- **speaker**：旁白、罗兰、阿德里安（如存活）/ 史官 ｜ **出场人员**：罗兰（史书第一句的执笔者）、史官（提问者）；按结局分支可含阿德里安（千年侍从尾声）、卡尔萨斯（残忆谢词）、异界统帅（渐远告别）、龙皇、魔王等 ｜ **portrait**：📜
- **dialogs-1**（按结局旗标动态选取）：
  > 旁白（统一线尾声）：大陆的版图重画了三次，最后定在你这一笔。史官问你：王上，史书第一句怎么写？
  >
  > 罗兰：**"罗兰拔剑之日，山河重起之时。"**
  >
  > 旁白（异军线尾声）：海雾散了，南方的海岸重见日光。异界统帅的剑插在浅滩上，被海浪一天天磨平。你站在海边，听见了三百年来第一句来自海外的——
  >
  > 异界统帅（渐远）：**"再见。"**
  >
  > 旁白（慈悲净化尾声）：哈伦的命匣被你亲手打碎。他临散前说——
  >
  > 卡尔萨斯（残忆）：谢谢你记得我叫哈伦。
  >
  > 旁白（慈悲净化尾声续）：龙皇回了火口，魔王的暗影在裂隙里有了座位。剑上多了一道纹——是三灾的徽记，不是王徽。
  >
  > 旁白（放剑者尾声）：你走了，没人知道去了哪。剑坯留在魂渊深处，被水滴一天天磨。三百年后，有个孩子走错了路，看见了一把没锈的剑。
  >
  > 旁白（千年侍从尾声）：阿德里安在你登基后退到了书房。他终于可以死了——可他没死。
  >
  > 阿德里安：王上，老臣还得守着这剑，等下一个走明白的人。
  >
  > 罗兰：**"那你再守一千年。"**

---

### 5.6 剧情走向汇总（分支 → 旗标 → 后果 对照表 · 扩充）
| 脚本 | 选择 | 置位旗标 | 即时奖励 | 剧情走向 / 解锁 |
| --- | --- | --- | --- | --- |
| SC-0 | prologue_ready | `pragmatic` | +500 金 | 务实基调；摄政官台词改 |
| SC-0 | prologue_people | `benevolent` | +100 粮 +20 人口 | Act I 部落好感 +10；摄政官台词改 |
| SC-0 | prologue_lore | `seekSword` | +50 金 | SC-3 额外"剑魂往事"支线；伏笔显形 |
| SC-1 | act1_internal | `act1_econ` | +200 金 +50 木 | Q_tribute 成本 -10% |
| SC-1 | act1_diplo | `act1_diplo` | 某势力 +15 关系 | task_3 同盟更易 |
| SC-1 | act1_raid | `act1_raid` | 揭示弱怪 | 该势力 -5 关系；伊泽尔台词改 |
| **SC-T1** | **t1_resolve** | `t1_resolve` | 英雄 +5 ATK | SC-B1 罗兰先开口"哈伦" |
| **SC-T1** | **t1_doubt** | `t1_doubt` | 解锁 Q_royal_tomb | SC-3 多"以疑者之心问剑魂" |
| **SC-T1** | **t1_pray** | `t1_pray` | 英雄 +10 maxHp | SC-2 魂魄台词改 |
| **SC-T2** | **t2_lich** | `knowsLichOrigin` | 解锁 SC-P1 | SC-B1 增"残忆共鸣"选项 |
| **SC-T2** | **t2_dragon** | `knowsDragonOrigin` | 解锁 SC-P2 | SC-B2 增"质问盟约真相" |
| **SC-T2** | **t2_regent** | `knowsRegent` | 揭示第一伏笔 | SC-3 增"emperor_regent"分支 |
| **SC-T2** | **t2_rest** | — | 无 | 三灾前传**永久关闭**；偏冷酷铁王 |
| **SC-P1** | **p1_free** | `p1_freePromise` `lichFreed` | SC-B1 命匣弱化 10% | SC-B1 后哈伦谢；偏慈悲 |
| **SC-P2** | **p2_promise** | `p2_promise` | SC-B2 教廷兵 30% 撤退 | 统一线暗影可招降 |
| **SC-P2** | **p2_research** | — | 解锁 Q_seal_research | SC-B2 增"典籍解封"分支 |
| **SC-P3** | **p3_acknowledge** | `p3_acknowledge` | SC-B3 魔王松懈 | 异军线可策反偏师；慈悲结局旗标 |
| **SC-P3** | **p3_ask_origin** | `knowsForeignOrigin` | 揭示异界伏笔 | SC-7b 异军统帅台词改 |
| SC-B1 | boss_lich_parley | `knowsSoulAbyss` `lichLore` | 巫妖首伤 -30% | 揭示 dungeon_3；SC-3 可削弱魂魄 |
| SC-B2 | boss_dragon_parley | `dragonLore` | — | 暗影王国可招降 |
| SC-B3 | boss_demon_parley | `demonLore` | — | 异军线可策反偏师 |
| SC-2 | soul_pray | `soulPray` | 英雄 +15 最大生命 | SC-3 可降伏 |
| **SC-3** | **emperor_regent** | `regentRevealed` | 摄政官战后加入 | SC-3.5；偏"传承守护" |
| **SC-3** | **emperor_refuse** | `refusedSword` | 跳过帝王魂魄战 | 触发隐藏结局 `end_refusal` |
| SC-3 | emperor_resonate | `emperorResonance` | 魂魄 HP -15% | SC-4 融合线 +10% 全属性 |
| SC-3 | emperor_pray | `emperorPray` | 魂魄首回合不行动 | SC-4 净化线 +治疗 |
| SC-4 | soul_purify | `soulPurified` | 剑+治疗 | 偏君主专权；慈悲结局旗标 |
| SC-4 | soul_merge | `soulMerged` | 剑+盟军出兵 | 偏共和国联邦 |
| **SC-T3** | **t3_king** | `t3_king` | 剑坯 +5 ATK | 偏君主专权 |
| **SC-T3** | **t3_republic** | — | 解锁 Q_federation_pact | 偏共和国联邦 |
| **SC-T3** | **t3_warning** | `knowsForeignEarly` | 揭示异界伏笔 | 异军线最终战力 +5% |
| SC-5 | reforge_castle | `reforgeAtCastle` | 城堡防御 +10% | 君主权重 + |
| SC-5 | reforge_field | `reforgeAtField` | 全势力 +8 关系 | 联邦权重 + |
| SC-7a/7b | unify_solo / uprising_solo | `unify_solo` | — | end_monarch / end_uprising_monarch |
| SC-7a/7b | unify_allied / uprising_allied | `unify_allied` | — | end_republic / end_uprising_republic |
| **SC-8** | (隐藏) | `regentRevealed`+`soulPurified`+`lichFreed`+`p2_promise`+`p3_acknowledge` | — | **end_purify_mercy**（慈悲结局） |
| **SC-8** | (隐藏) | `refusedSword` | — | **end_refusal**（放剑者） |
| **SC-8** | (隐藏) | `regentRevealed` + 同盟≥2 | — | **end_regent**（千年侍从） |

---

## 6. 随机事件脚本全集（含处理方案 · 奖励 / 惩罚）

> 本章重写 `createRandomNarrative` 的全部事件。每个事件含**完整脚本** + **处理方案（Handler，对接 `resolveNarrativeChoice`）+ 奖励 / 惩罚**。触发约定：沿用现有「第 10 回合起、每回合 10% 概率、且当前无 `narrativeScene` 时」；建议扩充为「按 `storyFlags`/资源状态加权抽取」，并在 §6.4 给出联动规则。所有数值均为示例，落地时可调。
>
> 数据结构同 §5：`dialogs-x` 对话列表 + `dialogs-x-分支` 分支表。分支表列为：`id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler`。Handler 不重复 Reward/Penalty 中已描述的奖惩内容，仅保留旗标置位等非奖惩逻辑。
>
> **触发属性**：每个事件标注 `发生阶段`（全局/经营期/战云期/动荡期/季节性）、`一次性/多次性`（含冷却回合数）、`触发权重`（1–10）。E11–E17 建议转为支线任务（详见 §6.2.1），不参与随机抽取。

### 6.1 事件处理约定
- **入口**：`createRandomNarrative(turn, state)` 返回 `NarrativeScene`；处理集中在 `resolveNarrativeChoice(choiceId)`（建议迁移为 `resolveEventChoice` 分类，但复用同一函数即可）。
- **惩罚落地**：惩罚统一通过 `Math.max(0, ...)` 钳制，避免负资源；兵力惩罚用 `army.slots` 按比例削减并 `filter(count>0)`。
- **旗标联动**：涉及主线的事件（如使者、铸剑师）写入 `state.storyFlags`，供 §5 剧情读取。
- **演出节奏**：随机事件均为 `mode:'choice'`、`mandatory:true`（不可跳过，保证"世界在动"的体感），但数值型轻微事件可后续合并进 `turnNotifications`。

### 6.2 事件总表（扩充 · 10 → 20 个）
> 维度新增：**神秘现象**（呼应世界观）、**英雄个人线**（深化罗兰）、**季节性**（时间感）、**连锁事件**（前后呼应）。
>
> **触发属性说明**：
> - **发生阶段**：`全局` = 任意回合可触发；`经营期` = 第 10–25 回合；`战云期` = 第 25 回合后且 `swordReforged` 前；`动荡期` = `swordReforged` 后；`季节性` = 按季节限定（见下方季节计算）。
> - **一次性/多次性**：`一次性` = 触发后永久移出候选池；`多次性` = 可重复触发（部分有冷却回合数）。
> - **触发权重**：1–10 整数，每次有随机事件时按权重加权抽取，权重越高翻牌概率越高。`—` 表示不参与随机抽取（连锁自动触发或转为支线任务）。
> - **建议归类**：`随机事件` = 保留为随机抽取；`→ 支线任务` = 建议转为剧情支线任务（详见 §6.2.1）。

**季节计算**：游戏 80 回合 = 1 年，四季平分各 20 回合。
- 春季：`turn % 80 ∈ [1, 20]`
- 夏季：`turn % 80 ∈ [21, 40]`
- 秋季：`turn % 80 ∈ [41, 60]`
- 冬季：`turn % 80 ∈ [61, 80]`（含 0，即第 80 回合为冬季末）

季节性事件每年只触发一次，在对应季节窗口内优先抽取。

| 编号 | 事件 | 维度 | 核心张力 | 发生阶段 | 一次性/多次性 | 触发权重 | 建议归类 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 迷途商队 | 经济 | 出资护送（亏钱换物资）vs 征税（赚快钱失物资） | 全局（经营期偏重） | 多次性（冷却 15 回合） | 10 | 随机事件 |
| E2 | 边城疫病 | 民生/军 | 隔离（花钱）vs 放任（人口+兵力受损） | 全局 | 多次性（冷却 20 回合） | 8 | 随机事件 |
| E3 | 不请自来的使者 | 外交 | 款待（关系+）vs 羞辱（可能立即宣战） | 全局（Act I 后、存在非战势力时） | 多次性（冷却 25 回合） | 8 | 随机事件 |
| E4 | 边境义勇军 | 军力 | 编入（兵力+，受带兵上限）vs 守备（金币+） | 全局（经营期偏重） | 多次性（冷却 20 回合） | 8 | 随机事件 |
| E5 | 流亡铸剑师 | 装备 | 委托锻造（花钱+随机良品）vs 拒之门外（无） | 全局（经营期） | 一次性 | 6 | 随机事件 |
| E6 | 古老预言 | 情报 | 求问（揭示 Boss 弱点/碎片线索）vs 不屑（浪费时机） | 全局（碎片≥1 前） | 一次性 | 6 | 随机事件 |
| E7 | 蝗灾歉收 | 经济 | 开仓赈灾（花钱保粮）vs 无视（粮食+人口受损） | 季节性（夏秋交替：夏季末/秋季初） | 多次性（每年 1 次） | 7 | 随机事件 |
| E8 | 被俘斥候 | 军/外交 | 招募（兵力+但关系-）vs 处决（该势力可能宣战） | 全局（存在非战势力时） | 多次性（冷却 20 回合） | 8 | 随机事件 |
| E9 | 异端祭典 | 道德/军 | 捣毁（战斗胜则兵力+）vs 旁观（关系+但声望-） | 全局（Act I 后） | 多次性（冷却 25 回合） | 6 | 随机事件 |
| E10 | 流浪商人 | 经济 | 购入（折扣资源）vs 谨慎回避（无，但防骗） | 全局 | 多次性（冷却 12 回合） | 10 | 随机事件 |
| **E11** | **辉光残响** | 神秘/英雄 | 触摸（揭示血脉）vs 退避（无） | → 英雄等级≥5 时触发 | 一次性 | — | → 支线任务 |
| **E12** | **海雾之歌** | 神秘/伏笔 | 派船查探（揭示异界伏笔）vs 焚港（防患但失声望） | → 探索南方海雾之地时触发 | 一次性 | — | → 支线任务 |
| **E13** | **沙下古墓** | 神秘/装备 | 入墓探险（高风险高回报）vs 封墓（保平安） | → 探索西南沙下死域时触发 | 一次性 | — | → 支线任务 |
| **E14** | **裂隙低语** | 神秘/伏笔 | 倾听（揭示魔王真相）vs 拒听（无） | → Act II 后、靠近东南深渊教团区域时触发 | 一次性 | — | → 支线任务 |
| **E15** | **旧友遗书** | 英雄/情感 | 公开（声望+但心痛）vs 私藏（无） | → 英雄等级≥8 或 Act II 开始时触发 | 一次性 | — | → 支线任务 |
| **E16** | **辉光之梦** | 英雄/成长 | 受梦指引（属性+）vs 拒梦（保现在） | → 英雄等级≥10 且 `flag.glowAwakened` 时触发 | 一次性 | — | → 支线任务 |
| **E17** | **誓言之夜** | 英雄/道德 | 重立三誓（属性+）vs 不立（无） | → 月圆之夜（`turn % 80 ∈ {20,40,60,80}`）且 Act I 完成后 | 一次性 | — | → 支线任务 |
| E18 | 冬至祭典 | 季节/民生 | 举办（民心+）vs 节俭（资源+） | 季节性（冬季：`turn%80∈[61,80]`） | 多次性（每年 1 次） | 9 | 随机事件 |
| E19 | 春汛洪水 | 季节/经济 | 筑堤（保农田）vs 疏导（保人口但失农田） | 季节性（春季：`turn%80∈[1,20]`） | 多次性（每年 1 次） | 9 | 随机事件 |
| E20 | 连串失踪 | 连锁 | 调查（开启 E20b 连锁）vs 搁置（隐患埋下） | 全局（战云期偏重） | 一次性 | 7 | 随机事件 |
| E20b | 暗影真凶 | 连锁 | 借机宣战/勒索/拉拢 | 连锁触发（E20 选调查后 3-5 回合） | 一次性 | — | 连锁自动触发 |

> **E20b 连锁说明**：若 E20 选"调查"，3-5 回合后自动触发 **E20b · 暗影真凶**——揭示失踪与某势力有关，进一步触发外交危机或同盟契机，与 E3/E8 形成纵深呼应。不参与随机抽取。

---

### 6.2.1 支线任务转化建议（E11–E17）

> **分析依据**：随机事件适合**轻量、可重复、无强剧情因果**的遭遇；支线任务适合**一次性、有前置条件、影响主线旗标与台词**的深度内容。E11–E17 具备以下特征，更适合作为**支线任务**而非随机事件：
> 1. **一次性触发**，错过即永久关闭——放入随机池会让玩家因概率不中而焦虑。
> 2. **有明确的前置条件**（英雄等级、地理位置、主线进度），不适合纯随机。
> 3. **直接影响主线旗标与台词**（`glowAwakened` / `knowsForeignSong` / `oath_renewed` 等），因果链重，不应被随机性打断。
> 4. **叙事篇幅较长**，含多段对话和情感转折，作为支线任务能给玩家更好的节奏感。

| 原编号 | 建议支线任务 ID | 触发条件 | 任务目标 | 完成奖励 / 旗标影响 | 与主线联动 |
| --- | --- | --- | --- | --- | --- |
| E11 → Q_glow_echo | `Q_glow_echo` | 英雄等级≥5；自动出现在城堡事件队列 | 城门下流浪者临终交付辉光水晶，选择触摸/封存/退避 | `flag.glowAwakened`（血脉显形）或获得道具"辉光水晶" | SC-T1"剑选其主"征兆显形；SC-3 魂魄战台词 |
| E12 → Q_sea_mist | `Q_sea_mist` | 探索南方海雾之地（地图区域）或英雄靠近南方海岸 | 渔夫报海雾之歌，选择派船/焚港/记录 | `flag.knowsForeignSong` / `flag.mist_burned` / `flag.mist_recorded` | SC-7b 异军统帅台词改"你听过我们的歌"；SC-T3 选项增强 |
| E13 → Q_sand_tomb | `Q_sand_tomb` | 探索西南沙下死域（地图区域）或商队向导带话 | 沙下古墓探险，选择入墓/封墓/盗墓 | 稀有装备"沙下智者之杖"或 `flag.tomb_sealed` / `flag.tomb_violator` | 失誓者判定（与 Q_oath_night 联动） |
| E14 → Q_rift_whisper | `Q_rift_whisper` | Act II 开始后；靠近东南深渊教团区域 | 教团逃亡学徒跪求庇护，选择倾听/拒绝/拘留 | `flag.riftListened` / `flag.rift_refused` / `flag.rift_jailed` | SC-B3 魔王战前多一项"以倾听者之心问魔王" |
| E15 → Q_old_friend | `Q_old_friend_letter` | 英雄等级≥8 或 Act II 开始时自动触发 | 旧友遗书送达，选择公开/私藏/焚信 | `flag.letter_public` / `flag.letter_kept` / `flag.letter_burned` | SC-3 魂魄战前台词改；失誓者判定 |
| E16 → Q_glow_dream | `Q_glow_dream` | 英雄等级≥10 且 `flag.glowAwakened` 已置位 | 夜梦奥兰多残影，选择接受/拒绝/反问 | `flag.dreamAccepted` / `flag.dreamRefused` / `flag.knowsEmperorEssence` | SC-3 魂魄战前多一项"以问者之心问剑魂" |
| E17 → Q_oath_night | `Q_oath_night` | 月圆之夜（`turn%80∈{20,40,60,80}`）且 Act I 完成后 | 伊泽尔率骑士团请罗兰重立三誓 | `flag.oath_renewed` / `flag.oath_modified` / `flag.oath_skipped` | E13/E15 失誓惩罚 ×2；伊泽尔后续台词 |

> **转化后的随机事件池**：移除 E11–E17 后，随机事件池保留 E1–E10、E18–E20 共 13 个事件（含 E20b 连锁），其中 E5/E6/E20 为一次性，E18/E19 为季节性，其余为多次性。随机池更轻量，深度内容通过支线任务按条件触发，节奏更可控。

---

### 6.3 各事件脚本 + 处理 + 奖励/惩罚

#### E1 · 迷途商队  `event_caravan`
- **speaker**：旁白、商队领队 ｜ **出场人员**：罗兰（被领队讨价决策）、商队领队（驻足城外、戴皮帽中年人） ｜ **portrait**：🐫
- **发生阶段**：全局（经营期偏重） ｜ **一次性/多次性**：多次性（冷却 15 回合） ｜ **触发权重**：10
- **dialogs-1**：
  > 旁白：黄昏时分，一支挂着旧狮鹫纹章的商队在城堡外驻足。领队是个戴皮帽的中年人，满脸风沙。
  >
  > 商队领队：罗兰大人，我们从西北海岸而来，本想走旧商道——可边境怪物营地堵了路。护送要垫付路费，征我们的税则立竿见影。但您若税我们，这条商道往后便不再走了。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_caravan_guard` | 出资护送 | +25 木材 +20 矿石 | -300 金币 | 无 |
  | `event_caravan_tax` | 征收通行税 | +650 金币 | 后续该商队路线不再来，失去稳定木材来源 | 置 `flag.caravan_taxed` |

#### E2 · 边城疫病  `event_plague`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决策隔离/放任）、医师（警告疫病可能蔓延） ｜ **portrait**：🩺
- **发生阶段**：全局 ｜ **一次性/多次性**：多次性（冷却 20 回合） ｜ **触发权重**：8
- **dialogs-1**：
  > 旁白：城堡居民区出现疫病，医师警告它可能蔓延到罗兰的部队。立即隔离代价高昂，放任则会损失城堡人口与现有兵力。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_plague_quarantine` | 立即隔离 | 控制疫情 | -400 金币，-5 人口 | 无 |
  | `event_plague_ignore` | 维持生产 | 短期产能不减 | -25 人口，-20 英雄生命，全军 -10% 数量 | 军队 `slots` 各 ×0.9 过滤 |

#### E3 · 不请自来的使者  `event_envoy`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定礼遇/羞辱）、某邻近势力的使者（抵达城堡试探边境驻军态度） ｜ **portrait**：📜
- **发生阶段**：全局（Act I 后、存在非战势力时） ｜ **一次性/多次性**：多次性（冷却 25 回合） ｜ **触发权重**：8
- **dialogs-1**：
  > 旁白：某邻近势力的使者抵达城堡，试探你对边境驻军的态度。礼遇改善与该势力关系，羞辱则可能让真实地图上的这支势力立即宣战。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_envoy_welcome` | 设宴款待 | 全势力 +12 关系 | -250 金币 | 无 |
  | `event_envoy_insult` | 逐出使者 | 无 | 立即与一个势力进入战争状态（重大惩罚） | 选一个非战势力 `declareWar(target,'player')`；若已全战则置 `flag.envoy_insulted`（声望-） |

#### E4 · 边境义勇军  `event_volunteers`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定是否接纳）、枪兵义勇军（城堡周边村落组织、希望加入） ｜ **portrait**：🛡️
- **发生阶段**：全局（经营期偏重） ｜ **一次性/多次性**：多次性（冷却 20 回合） ｜ **触发权重**：8
- **dialogs-1**：
  > 旁白：城堡周边村落组织了枪兵义勇军，希望加入罗兰的队伍。能否全部接纳，取决于英雄领导术提供的真实带兵上限。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_volunteers_accept` | 编入军队 | +最多 18 枪兵（受上限钳制） | 无（若满员则 0 人，需提示） | 在 `capacity-count` 内加入至多 18 名 `pikeman` |
  | `event_volunteers_pay` | 安排守备 | +350 金币（地方捐助） | 失去兵力成长的窗口 | 无 |

#### E5 · 流亡铸剑师  `event_smith`（新增）
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定是否委托）、流亡铸剑师（被故国放逐、来到城下愿重锻兵器） ｜ **portrait**：⚒️
- **发生阶段**：全局（经营期） ｜ **一次性/多次性**：一次性（触发后永久移出候选池） ｜ **触发权重**：6
- **dialogs-1**：
  > 旁白：一位被故国放逐的铸剑师来到城下，愿为你重锻一件兵器。他手艺精湛，但索价不菲——且 drunken 时偶尔会锻出残次。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_smith_forge` | 委托锻造（花 400 金） | 70% 概率武器 +5 攻击 / 30% 仅 +2 | -400 金币（残次则亏） | `Math.random()<0.7` → 英雄主武器 `+ATK 5`；否则 `+ATK 2`（残次） |
  | `event_smith_refuse` | 婉拒 | 无 | 无（错失强化窗口） | 无 |

#### E6 · 古老预言  `event_oracle`（新增）
- **speaker**：旁白、盲眼先知 ｜ **出场人员**：罗兰（被先知问“愿否以虔诚换天机”）、盲眼先知（城门口喃喃） ｜ **portrait**：🔮
- **发生阶段**：全局（碎片≥1 前） ｜ **一次性/多次性**：一次性（触发后永久移出候选池） ｜ **触发权重**：6
- **dialogs-1**：
  > 旁白：盲眼先知在城门口喃喃。
  >
  > 盲眼先知：三灾之核各有命门，魂渊之门需本源引路。你愿否以虔诚换一线天机？

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_oracle_ask` | 求问天机 | 战术情报（下场 Boss 减血 / 入口提示） | 无直接资源惩罚 | 若未集齐碎片：置 `flag.oracleHint`（下一战该 Boss `-10% HP`）；若已集齐：揭示 `dungeon_3` 入口 |
  | `event_oracle_dismiss` | 不屑一顾 | 无 | 失去本可获得的战术优势（机会成本） | 无 |

#### E7 · 蝗灾歉收  `event_locust`（新增）
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定开仓赈灾/坐视） ｜ **portrait**：🦗
- **发生阶段**：季节性（夏秋交替：`turn%80∈[35,45]`） ｜ **一次性/多次性**：多次性（每年 1 次） ｜ **触发权重**：7
- **dialogs-1**：
  > 旁白：蝗群自南方压境，粮田告急。开仓赈灾可保住收成，却要动用国库；坐视则粮仓与人口同遭蚕食。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_locust_relief` | 开仓赈灾 | 稳住粮产 | -350 金 -50 粮 | 无 |
  | `event_locust_ignore` | 无视天灾 | 省下开支 | -150 粮食 -15 人口（可能引发逃亡） | 无 |

#### E8 · 被俘斥候  `event_scout`（新增）
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定招募/处决）、被俘斥候（巡逻队俘获的敌方势力斥候） ｜ **portrait**：🔗
- **发生阶段**：全局（存在非战势力时） ｜ **一次性/多次性**：多次性（冷却 20 回合） ｜ **触发权重**：8
- **dialogs-1**：
  > 旁白：巡逻队俘获一名敌方势力斥候。招募他可添一员向导，却会触怒其主君；处决则立威，但那家势力必视为挑衅。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_scout_recruit` | 招为向导 | +8 轻步兵 | 与该势力关系 -10 | 在带兵上限内 +8 `scout`（轻步）；该势力 `relation-10` |
  | `event_scout_execute` | 就地处决 | 立威（无资源） | 可能立即与该势力开战 | 该非战势力 `declareWar`（若已战则置 `flag.scout_executed` 声望-） |

#### E9 · 异端祭典  `event_cult`（新增）
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定捣毁/佯作不知）、邪教徒（城郊崇拜魔王、献牲畜聚亡命徒） ｜ **portrait**：🕯️
- **发生阶段**：全局（Act I 后） ｜ **一次性/多次性**：多次性（冷却 25 回合） ｜ **触发权重**：6
- **dialogs-1**：
  > 旁白：城郊出现崇拜深渊魔王的秘密祭典，正在献祭牲畜、聚拢亡命徒。捣毁可除患，却要动武；旁观则诸国视你默许邪祀。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_cult_raid` | 带队捣毁 | 胜战获 +12 兵力 | 战斗有伤亡风险（英雄可能掉血） | 触发一场弱怪战斗（`enterBattle`，胜则 `+12 枪兵` 缴获） |
  | `event_cult_ignore` | 佯作不知 | 无 | 全势力 -8 关系（声望受损） | 所有非玩家势力 `relation-8`；置 `flag.cult_tolerated` |

#### E10 · 流浪商人  `event_merchant`（新增）
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定购入/回避）、流浪商人（兜售“折价军资”） ｜ **portrait**：💰
- **发生阶段**：全局 ｜ **一次性/多次性**：多次性（冷却 12 回合） ｜ **触发权重**：10
- **dialogs-1**：
  > 旁白：一名流浪商人兜售"折价军资"，言明童叟无欺。眼力好的能捡漏，莽撞的恐遇骗局。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `event_merchant_buy` | 购入折价物资 | 80% 概率 +40 木 +40 矿 / 20% 仅 +10 木 | -200 金（被骗则亏） | `Math.random()<0.8` → `ore+=40; wood+=40`，否则被骗仅得 `wood+=10` |
  | `event_merchant_pass` | 谨慎回避 | 无 | 无（错失折扣） | 无 |

---

### 6.3.1 新增事件脚本 E11-E20（神秘 / 英雄 / 季节 / 连锁）

#### E11 · 辉光残响  `event_glow_echo`
- **speaker**：旁白、无名流浪者 ｜ **出场人员**：罗兰（被流浪者遗言指向、决定如何处理水晶）、无名流浪者（披旧王纹章斗篷、临终抱发光水晶） ｜ **portrait**：✨
- **⚠ 建议转为支线任务** `Q_glow_echo`：发生阶段→英雄等级≥5 时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：一位披着旧王纹章斗篷的流浪者倒在城门下，怀中抱着一颗微微发光的水晶。
  >
  > 无名流浪者（临终前）：王上……您的眼里也有这光。
  >
  > 旁白：水晶触手即温，是辉光残响——旧王血脉的征兆。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `glow_touch` | 触摸水晶，感知血脉 | +25 最大生命；SC-T1 中"剑选其主"征兆显形 | 短暂晕眩（本回合行动力 -1） | 置 `flag.glowAwakened`；英雄 `maxHp += 25`；揭示罗兰"星辉血脉"伏笔（呼应 §2.4） |
  | `glow_seal` | 封存水晶，留待后用 | 稀有道具（后续 SC-3 可投入熔炉 +5% 重铸成功率） | 无 | 获得道具"辉光水晶" |
  | `glow_avoid` | 退避不受 | 无 | 失去揭示血脉的机会（伏笔显形推迟至 SC-3） | 流浪者遗骸被骑士团安葬；水晶转交教会 |

#### E12 · 海雾之歌  `event_sea_mist`
- **speaker**：旁白、海雾渔夫 ｜ **出场人员**：罗兰（决定派船/焚港/记录）、海雾渔夫（连夜奔来城堡跪地报异歌） ｜ **portrait**：🌫️
- **⚠ 建议转为支线任务** `Q_sea_mist`：发生阶段→探索南方海雾之地时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：南方海雾之地的渔夫连夜奔来城堡，跪地说。
  >
  > 海雾渔夫：海雾里传来歌声，**不是我们的语言**，但旋律像极了旧王登基的颂歌。祖父说，他爷爷那辈也听过一次——后来就有了三灾。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `mist_explore` | 派船查探 | 揭示异界伏笔（前） | 40% 概率失船+士气 -5 | 派遣 1 艘小船入海雾；`Math.random()<0.6` → 置 `flag.knowsForeignSong`，SC-7b 异军统帅台词改"你听过我们的歌" |
  | `mist_burn` | 焚港封海，防患未然 | 杜绝异界伏笔显形 | 声望 -10；南方中立部落 `favor -15`（"焚港即弃民"） | 烧毁南方小港；置 `flag.mist_burned` |
  | `mist_record` | 仅记录在册，不动 | 后续 SC-T3 选项增强 | 无 | 置 `flag.mist_recorded`；SC-T3 `t3_warning` 多一项"我曾听渔夫说海雾之歌" |

#### E13 · 沙下古墓  `event_sand_tomb`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定入墓/封墓/盗墓）、沙下商队向导（带话古墓位置、非亡灵军团管辖） ｜ **portrait**：🏺
- **⚠ 建议转为支线任务** `Q_sand_tomb`：发生阶段→探索西南沙下死域时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：沙下商队的向导带话说，西南沙下死域新露出一座古墓——不是亡灵军团管的，是更古老的"沙下智者"时代的墓。入墓风险高，但若得旧王时代的兵器，比当今神器还利。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `tomb_explore` | 入墓探险 | 稀有装备"沙下智者之杖"（英雄法术伤害 +20%） | 战斗伤亡；英雄 50% 概率掉血 30 | 触发一场中难度战斗（亡灵系+古老陷阱） |
  | `tomb_seal` | 封墓保平安 | 区域减怪（该区域亡灵族活动 -30%） | 错失装备 | 与商队向导立约封墓；置 `flag.tomb_sealed` |
  | `tomb_rob` | 派盗墓贼盗取 | 50% 获金（200-500 金 + 普通装备） | 失誓者标记（"绝不绝祭祀"破坏） | `Math.random()<0.5` → 得 200-500 金 + 普通装备；`<0.5` → 触发亡灵反扑，触发战斗；置 `flag.tomb_violator` |

#### E14 · 裂隙低语  `event_rift_whisper`
- **speaker**：旁白、深渊教团逃亡学徒 ｜ **出场人员**：罗兰（决定倾听/拒绝/拘留）、深渊教团逃亡学徒（跪求庇护、转述魔王低语） ｜ **portrait**：🕯️
- **⚠ 建议转为支线任务** `Q_rift_whisper`：发生阶段→Act II 后、靠近东南深渊教团区域时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：一名深渊教团的年轻学徒逃至城下，跪求庇护。
  >
  > 深渊教团逃亡学徒：我曾听见裂隙低语——魔王对我说过一句"我不是灾，我是被遗弃的影"。我恳求您倾听一次，再决定是否剿灭教团。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `rift_listen` | 倾听学徒所言 | 揭示魔王真相（提前解锁 SC-P3） | 学徒入城堡，部分骑士团不悦（士气 -3） | 置 `flag.riftListened`；SC-B3 战前多一项"以倾听者之心问魔王" |
  | `rift_dismiss` | 拒绝倾听 | 无 | SC-P3 支线无法提前解锁；魔王伏笔推迟至 SC-3 | 学徒被送回教团；置 `flag.rift_refused` |
  | `rift_jail` | 拘留学徒以防泄密 | 暂时无外交风险 | 后续可能引发教团报复事件（10% 概率出现"教团劫狱"） | 学徒被关入地牢；置 `flag.rift_jailed` |

#### E15 · 旧友遗书  `event_old_friend_letter`
- **speaker**：旁白、旧友（遗书） ｜ **出场人员**：罗兰（收信人、决定公开/私藏/焚信）、旧友（已阵亡、以遗书参与场景） ｜ **portrait**：✉️
- **⚠ 建议转为支线任务** `Q_old_friend_letter`：发生阶段→英雄等级≥8 或 Act II 开始时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：一封陈旧信件送达城堡——是你登基前一同长大的旧友留下的。他在边境之战中阵亡，临终前写了一封信。
  >
  > 旧友（遗书）：罗兰，我至死相信你能成王，但我也至死相信，**剑选的不是最聪明的人，是最敢承担的人**。这封信要不要公开？

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `letter_public` | 公开朗读，激励军心 | +20 声望 +10 士气 | 罗兰心境受冲击（10 回合内决策台词多带"我那位旧友曾言..."） | 置 `flag.letter_public` |
  | `letter_keep` | 私藏，独自承担 | +3 ATK | 无外在奖励 | 英雄 `atk += 3`；置 `flag.letter_kept`；SC-3 魂魄战前台词改"我那位旧友说，剑选最敢承担的人" |
  | `letter_burn` | 焚信，不愿回首 | 无 | 失誓者标记（"不焚书卷"破坏）；声望 -15 | 置 `flag.letter_burned` |

#### E16 · 辉光之梦  `event_glow_dream`
- **speaker**：旁白、罗兰、奥兰多（残影） ｜ **出场人员**：罗兰（梦中被选者）、奥兰多残影（星辉之海对面、授先王之力/提问） ｜ **portrait**：🌌
- **⚠ 建议转为支线任务** `Q_glow_dream`：发生阶段→英雄等级≥10 且 `flag.glowAwakened` 时触发 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：罗兰夜梦：他站在一片星辉之海中，对面是奥兰多的残影。
  >
  > 奥兰多（残影）：孩子，你既承辉光，便有一个选择——继续走你的路，或借我一程。借一程者，得先王之力，但失自己一段记忆。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `dream_accept` | 接受先王之力 | +8 ATK +30 maxHp | 失去一段记忆：随机 1 个已学技能被遗忘（`forgetRandomSkill()`） | 置 `flag.dreamAccepted` |
  | `dream_refuse` | 拒绝，走自己的路 | +10 声望（"自食其力"） | 失去先王加持 | 置 `flag.dreamRefused` |
  | `dream_question` | 反问先王"为何留下剑魂" | 伏笔显形（揭示 §2.4 第二伏笔：帝王魂魄本质） | 无直接奖励 | 置 `flag.knowsEmperorEssence`；SC-3 魂魄战前多一项"以问者之心问剑魂" |

#### E17 · 誓言之夜  `event_oath_night`
- **speaker**：旁白、伊泽尔 ｜ **出场人员**：罗兰（被请重立三誓）、伊泽尔（率骑士团点起火把请誓）、狮鹫骑士团（在场火把列阵） ｜ **portrait**：⚔️
- **⚠ 建议转为支线任务** `Q_oath_night`：发生阶段→月圆之夜（`turn%80∈{20,40,60,80}`）且 Act I 完成后 ｜ 一次性 ｜ 不参与随机抽取（详见 §6.2.1）
- **dialogs-1**：
  > 旁白：月圆之夜，伊泽尔率骑士团在城堡前点起火把，请罗兰重立"三誓"——不屠降者、不焚书卷、不绝祭祀。
  >
  > 伊泽尔：王上，先王立誓在月圆之夜，今夜你也立一次，骑士团便再无迟疑。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `oath_renew` | 重立三誓 | 全军 +5 ATK +15 士气 | 此后若选 E13 `tomb_rob` / E15 `letter_burn` 等"失誓"分支，惩罚 ×2 | 置 `flag.oath_renewed` |
  | `oath_modify` | 修订誓言，加入"护同盟者" | 同盟好感 +10 | 失誓者判定标准变更——盟友受袭若不援，亦为失誓 | 置 `flag.oath_modified`；同盟/附属势力 `favor += 10` |
  | `oath_skip` | 不立，认为誓言是束缚 | 无 | 骑士团士气 -5 | 置 `flag.oath_skipped`；伊泽尔台词改"罗兰，你比我想象的更像凡人。" |

#### E18 · 冬至祭典  `event_winter_solstice`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定大办/节俭/与同盟共庆）、城堡管家（请罗兰定夺祭典规模） ｜ **portrait**：❄️
- **发生阶段**：季节性（冬季：`turn%80∈[61,80]`） ｜ **一次性/多次性**：多次性（每年 1 次） ｜ **触发权重**：9
- **dialogs-1**：
  > 旁白：冬至将至，城堡管家请罗兰定夺今年的祭典——旧王时代，冬至是"祈春"之日，要办得热闹；可国库吃紧，节俭也是美德。臣民的目光在您身上。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `solstice_grand` | 大办祭典 | +10 人口 +15 声望 | -300 金 -50 粮 | 无 |
  | `solstice_frugal` | 节俭从简 | +200 金 +30 粮 | 声望 -5（臣民略失望） | 无 |
  | `solstice_shared` | 与同盟国共庆 | 同盟关系 +15 | -100 金（赠礼） | 需有同盟国；解锁"联邦之约"前置条件 |

#### E19 · 春汛洪水  `event_spring_flood`
- **speaker**：旁白、田官 ｜ **出场人员**：罗兰（决定筑堤/疏导/任由）、田官（问“今年的粮靠田还是靠人”） ｜ **portrait**：🌊
- **发生阶段**：季节性（春季：`turn%80∈[1,20]`） ｜ **一次性/多次性**：多次性（每年 1 次） ｜ **触发权重**：9
- **dialogs-1**：
  > 旁白：春汛突至，城下河堤告急。筑堤可保住即将成熟的麦田，疏导则保住下游村庄但失一部分农田。两难之际，田官问——
  >
  > 田官：王上，今年的粮靠田还是靠人？

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `flood_dike` | 筑堤保田 | +80 粮食 | -400 金；下游村庄人口 -8 | 无 |
  | `flood_divert` | 疏导保人 | +15 人口 | -100 粮 | 无 |
  | `flood_natural` | 任由天灾 | 省下开支 | -200 粮 -20 人口（严重） | 无 |

#### E20 · 连串失踪  `event_missing_chain`
- **speaker**：旁白 ｜ **出场人员**：罗兰（决定调查/搁置/嫁祸）、巡夜队长（怀疑某势力暗中操作） ｜ **portrait**：🔦
- **发生阶段**：全局（战云期偏重） ｜ **一次性/多次性**：一次性（触发后永久移出候选池） ｜ **触发权重**：7
- **dialogs-1**：
  > 旁白：近月城堡周边村落连串失踪人口——不是被怪物掳走，尸首也无伤口。巡夜队长怀疑是某势力的人在暗中操作。罗兰可选择深入调查，或暂时搁置、加强守备。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `missing_investigate` | 派骑士团深入调查 | 开启 E20b 连锁 | 短期兵力 -5（骑士外派） | 派 1 队骑士调查；3-5 回合后触发 E20b；置 `flag.missing_investigated` |
  | `missing_ignore` | 搁置，加强守备 | +5% 城堡防御 | E20b 不触发，但后续可能爆发更大危机（10% 概率某势力突袭） | 置 `flag.missing_ignored` |
  | `missing_blame` | 嫁祸某势力 | 转移矛盾（暂） | 该势力关系 -30；可能误判，后续真相揭穿时声望 -20 | 选一非战势力 `relation -30`；置 `flag.missing_blamed` |

#### E20b · 暗影真凶  `event_missing_reveal`（连锁事件）
- **触发**：E20 选 `missing_investigate` 后 3-5 回合自动 `queueNarrativeScene`。不参与随机抽取。
- **speaker**：旁白、调查骑士 ｜ **出场人员**：罗兰（决定宣战/勒索/拉拢）、调查骑士（回报失踪案真相、某势力大臣自作主张） ｜ **portrait**：🗡️
- **发生阶段**：连锁触发（E20 选调查后 3-5 回合） ｜ **一次性/多次性**：一次性 ｜ **触发权重**：—（自动触发）
- **dialogs-1**：
  > 旁白：调查骑士回报。
  >
  > 调查骑士：王上，失踪案查明了——是 [随机某非玩家势力] 暗中操作，意图制造恐慌、瓦解我国后勤。但他们不是奉君主之命，是某位大臣自作主张。这给了我们一个外交筹码——可借机发难，也可借机拉拢。

- **dialogs-1-分支**：
  | id | label | 奖励 Reward | 惩罚 Penalty | 处理 Handler |
  | --- | --- | --- | --- | --- |
  | `reveal_war` | 借机宣战 | +10 声望（"为民除害"） | 失去外交斡旋窗口 | 选该势力 `declareWar` |
  | `reveal_blackmail` | 借机勒索 | +800 金 | 该势力后续可能报复（30% 概率触发突袭） | 该势力 `relation -20` |
  | `reveal_alliance` | 借机拉拢，立约修好 | +20 关系 | 失去民众怒气宣泄口（声望 -5） | 若已 `relation ≥ 50` 则置 `flag.secret_alliance`（"秘密同盟"前置） |

### 6.4 事件与主线 / 旗标的联动建议（扩充）

#### 6.4.1 加权抽取（按权重 + 回合阶段 + 季节）

**抽取算法**：每回合（第 10 回合起、当前无 `narrativeScene` 时）以 10% 概率触发随机事件。触发时从候选池中按 `触发权重` 加权随机抽取一个事件。候选池过滤规则：

1. **阶段过滤**：仅 `发生阶段` 包含当前回合的事件进入候选池。
2. **季节过滤**：季节性事件（E7/E18/E19）仅在对应季节窗口内进入候选池，且每年只触发一次。
3. **一次性移除**：已触发过的一次性事件（E5/E6/E20）永久移出候选池。
4. **冷却过滤**：多次性事件若距上次触发未过冷却回合数，不进入候选池。
5. **条件过滤**：需特定条件的事件（如 E3/E8 需存在非战势力）若条件不满足则不进入候选池。
6. **支线任务排除**：E11–E17 已转为支线任务（详见 §6.2.1），不进入随机候选池，由各自触发条件独立判定后 `queueNarrativeScene`。
7. **连锁优先**：若 `flag.missing_investigated` 已置位，**强制 3-5 回合后触发 E20b**（不受随机概率影响，跳过加权抽取）。

**各阶段候选池与权重分布**：

- **经营期（第 10–25 回合）**：E1(10) / E2(8) / E4(8) / E5(6,一次性) / E10(10) 为主要候选；若为春季加入 E19(9)，夏秋交替加入 E7(7)。
- **战云期（第 25 回合后、`swordReforged` 前）**：E1(10) / E2(8) / E3(8) / E6(6,一次性) / E8(8) / E9(6) / E10(10) / E20(7,一次性) 为主要候选；冬季加入 E18(9)，春季加入 E19(9)。
- **动荡期（`swordReforged` 后）**：E1(10) / E2(8) / E3(8) / E8(8) / E9(6) / E10(10) 为主要候选；冬季加入 E18(9)，春季加入 E19(9)。

> **权重示例**：经营期春季，候选池为 E1(10)/E2(8)/E4(8)/E5(6)/E10(10)/E19(9)，总权重 51。E1 和 E10 各有 10/51 ≈ 19.6% 的抽取概率，E19 有 9/51 ≈ 17.6%，E5 有 6/51 ≈ 11.8%。

**支线任务触发（独立于随机池）**：

| 支线任务 | 触发条件 | 说明 |
| --- | --- | --- |
| `Q_glow_echo` | 英雄等级≥5 | 满足条件后下回合自动加入事件队列 |
| `Q_sea_mist` | 英雄进入南方海雾之地地图区域 | 地图探索触发 |
| `Q_sand_tomb` | 英雄进入西南沙下死域地图区域 | 地图探索触发 |
| `Q_rift_whisper` | Act II 开始后、英雄靠近东南深渊教团区域 | 地图探索 + 主线进度触发 |
| `Q_old_friend_letter` | 英雄等级≥8 或 Act II 开始 | 满足条件后自动触发 |
| `Q_glow_dream` | 英雄等级≥10 且 `flag.glowAwakened` | 需先完成 Q_glow_echo |
| `Q_oath_night` | `turn%80∈{20,40,60,80}` 且 Act I 完成 | 月圆之夜自动触发 |

#### 6.4.2 旗标副作用对照表
| 旗标 | 来源 | 副作用 | 影响 |
| --- | --- | --- | --- |
| `caravan_taxed` | E1 | 后续木材来源 -1；该商道不再来 | 经济 |
| `cult_tolerated` | E9 | 全势力关系 -8；中立部落初始好感 -5 | Q_tribute 受阻 |
| `envoy_insulted` / `scout_executed` | E3 / E8 | 全势力关系下降；task_3 同盟更难 | 外交 |
| `tomb_violator` | Q_sand_tomb（原 E13） | "绝不绝祭祀"破坏；失誓者标记 | 结局语气偏冷酷 |
| `letter_burned` | Q_old_friend_letter（原 E15） | "不焚书卷"破坏；声望 -15；失誓者标记 | 同上 |
| `glowAwakened` | Q_glow_echo（原 E11） | 揭示罗兰血脉；SC-T1 "剑选其主"显形 | 主线呼应 |
| `knowsForeignSong` / `knowsForeignOrigin` | Q_sea_mist / Q_rift_whisper（原 E12 / E14）/ SC-P3 | 异界伏笔提前显形；SC-7b 台词改 | 终章气质 |
| `dreamAccepted` | Q_glow_dream（原 E16） | 罗兰承先王之力；遗忘 1 技能 | 英雄弧光 |
| `oath_renewed` | Q_oath_night（原 E17） | 全军 +5 ATK；但失誓惩罚 ×2 | 道德约束 |
| `missing_blamed` | E20 | 嫁祸某势力；后续真相揭穿声望 -20 | 隐患 |

#### 6.4.3 与剧情互补的复合收益
- **E6 预言 × SC-B1~B3 parley**：E6 提供"下一场 Boss -10% HP"，与 SC-B1~B3 的 `parley` 减益可叠加——**情报 + 质问 = 复合战术收益**。
- **E3/E8 外交风险 × SC-1 act1_diplo**：E3/E8 的关系损失与 SC-1 `act1_diplo` 的"关系+"形成权衡；若 E3 羞辱后想补救，必须依赖 SC-1 或 Q_tribute 朝贡。
- **Q_glow_echo / Q_glow_dream 神秘现象 × SC-T1/SC-3 血脉伏笔**：Q_glow_echo 触摸水晶 / Q_glow_dream 接受梦境 = 罗兰血脉显形，直接影响 SC-T1 "剑选其主" 与 SC-3 魂魄战的台词与可选分支。
- **Q_sea_mist / Q_rift_whisper 异界伏笔 × SC-7b 异军突起**：Q_sea_mist 海雾之歌 / Q_rift_whisper 裂隙低语 / SC-P3 魔王前传三处伏笔，最终在 SC-7b 异军统帅台词中**显形并回收**——若三个伏笔均触发，异军统帅台词改"你听过我们的歌、听过魔王的影、听过裂隙的回响——你比我们想象的更了解我们"。
- **E20/E20b 连锁 × E3/E8 外交纵深**：E20b 揭示某势力涉失踪案，可与 E3（使者）/ E8（斥候）形成"外交危机 → 真相揭穿 → 战或盟"三段式叙事。
- **Q_oath_night 誓言 × Q_sand_tomb/Q_old_friend 失誓判定**：Q_oath_night 立三誓后，Q_sand_tomb 盗墓 / Q_old_friend 焚信等"失誓"分支惩罚 ×2，形成"道德成本随信念加深而加重"的纵深。

#### 6.4.4 重玩杠杆（呼应 [quest-design-report.md](quest-design-report.md) §5）
- 同一局中，玩家若同时集齐 `glowAwakened` + `dreamAccepted` + `letter_kept` + `oath_renewed` + `lichFreed` + `p2_promise` + `p3_acknowledge` —— 触发**隐藏结局 `end_purify_mercy`**（慈悲净化者），是设计的"全善路线"奖励。
- 反之，若同时集齐 `caravan_taxed` + `cult_tolerated` + `tomb_violator` + `letter_burned` + `missing_blamed` —— 触发**隐藏结局 `end_lonely`**（孤王），是设计的"全冷酷路线"代价。
## 7. 地图支线：父亲的遗物

- 触发位置：主地图隐藏宝箱 `(12,2)`；玩家接近两格时显形，进入宝箱格后触发。
- 必经守卫：唯一入口 `(12,5)`，固定约 30,000 战力，未击败前无法进入遗物密室。
- 剧情：罗兰在狮鹫王徽宝箱中发现先王留下的遗言，决定继承父亲守护人民的誓言。
- 奖励：皇家宝剑（攻击 +50、普通攻击吸血 10%）与皇家宝甲（防御 +10、生命 +100），均进入开启宝箱英雄的背包。
- 运行时场景：`map_event_father_legacy`，使用显式三段 dialogue 节点，不依赖新增语音或图片资源。
