#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
英雄无敌式战棋游戏 · 剧情对白语音批量生成脚本
=================================================
功能：
  1. 读取 scripts/voice/dialog_voice.txt 解析所有语音条目
  2. 调用 Microsoft Edge TTS（免费）批量生成 mp3 语音
  3. 按角色音色参数（rate/pitch/volume）写入 src/assets/voice/ 对应路径
  4. 提供进度反馈、失败重试、生成报告

依赖：
  pip install edge-tts
  Python 3.8+

用法：
  python scripts/voice/generate-voice.py                 # 生成全部
  python scripts/voice/generate-voice.py --dry-run       # 仅预览不生成
  python scripts/voice/generate-voice.py --only scenes    # 仅生成主线剧情
  python scripts/voice/generate-voice.py --only events    # 仅生成随机事件
  python scripts/voice/generate-voice.py --only endings  # 仅生成结局旁白
  python scripts/voice/generate-voice.py --retry-failed  # 仅重试上次失败的条目
  python scripts/voice/generate-voice.py --voice sc0_prologue_ready  # 仅生成单条

数据来源：
  scripts/voice/dialog_voice.txt  - 语音条目清单（管道分隔格式）
  src/assets/data/characters.json - 角色音色参数（备用核对）

输出路径：
  src/assets/voice/scenes/、events/、endings/、narration/
"""

import argparse
import asyncio
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional

# 注意：edge_tts 在生成阶段才按需导入，--dry-run 预览模式无需安装依赖。


# ============================================================================
# 配置
# ============================================================================

# 项目根目录（脚本位于 scripts/voice/，需要回退两级）
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent

# 输入文件
DIALOG_VOICE_FILE = SCRIPT_DIR / "dialog_voice.txt"
CHARACTERS_FILE = PROJECT_ROOT / "src" / "assets" / "data" / "characters.json"

# 输出根目录
VOICE_OUTPUT_ROOT = PROJECT_ROOT / "src" / "assets" / "voice"

# 日志与报告
LOG_FILE = SCRIPT_DIR / "generate-voice.log"
REPORT_FILE = SCRIPT_DIR / "generate-voice-report.json"
FAILED_LIST_FILE = SCRIPT_DIR / "failed-voices.txt"

# 生成参数
RETRY_TIMES = 3                # 单条失败重试次数
INTERVAL_BETWEEN_ITEMS = 0.5   # 条目间隔（秒），避免限频
SUPPORTED_CATEGORIES = ["scenes", "endings", "events", "quests", "narration"]


# ============================================================================
# 数据结构
# ============================================================================

@dataclass
class VoiceEntry:
    """单条语音条目"""
    voice_id: str           # 语音 ID（如 scenes/sc0_prologue_ready）
    character_id: str       # 角色 ID（如 roland）
    edge_voice: str         # 微软音色名（如 zh-CN-YunxiNeural）
    rate: str               # 语速（如 +5%）
    pitch: str              # 音调（如 +0Hz）
    volume: str             # 音量（如 +0%）
    text: str               # 朗读文本
    output_path: str        # 输出路径（相对项目根目录）

    @property
    def category(self) -> str:
        """从 voice_id 推断分类"""
        if "/" in self.voice_id:
            return self.voice_id.split("/")[0]
        return "scenes"


@dataclass
class GenerationResult:
    """生成结果"""
    voice_id: str
    success: bool
    output_path: str = ""
    error: str = ""
    duration_sec: float = 0.0
    file_size_kb: float = 0.0


# ============================================================================
# 解析 dialog_voice.txt
# ============================================================================

# 匹配格式：voice_id | character_id | edge_voice | rate | pitch | volume | text | output_path
# 文本字段中可能含管道符，因此从两端向中间解析
LINE_PATTERN = re.compile(
    r"^\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*$"
)


def parse_dialog_voice_file(file_path: Path) -> List[VoiceEntry]:
    """解析 dialog_voice.txt 文件，返回所有语音条目"""
    if not file_path.exists():
        raise FileNotFoundError(f"找不到语音清单文件：{file_path}")

    entries: List[VoiceEntry] = []
    line_count = 0
    parsed_count = 0

    with open(file_path, "r", encoding="utf-8") as f:
        for line_num, line in enumerate(f, start=1):
            line_count += 1
            line = line.rstrip("\n").rstrip("\r")

            # 跳过空行、注释、章节标题
            if not line.strip():
                continue
            if line.strip().startswith("#"):
                continue
            if line.strip().startswith("="):
                continue
            if line.strip().startswith("----"):
                continue

            # 尝试匹配管道分隔格式
            match = LINE_PATTERN.match(line)
            if not match:
                # 跳过非数据行（说明、统计等）
                continue

            voice_id = match.group(1).strip()
            character_id = match.group(2).strip()
            edge_voice = match.group(3).strip()
            rate = match.group(4).strip()
            pitch = match.group(5).strip()
            volume = match.group(6).strip()
            text = match.group(7).strip()
            output_path = match.group(8).strip()

            # 跳过示例行（以"voice_id"等占位符开头）
            if voice_id in ("voice_id", "[voice_id]"):
                continue
            if edge_voice.startswith("[") or edge_voice == "edge_voice":
                continue

            entries.append(VoiceEntry(
                voice_id=voice_id,
                character_id=character_id,
                edge_voice=edge_voice,
                rate=rate,
                pitch=pitch,
                volume=volume,
                text=text,
                output_path=output_path,
            ))
            parsed_count += 1

    print(f"解析完成：共扫描 {line_count} 行，识别 {parsed_count} 条语音条目")
    return entries


# ============================================================================
# 加载 characters.json 备用核对
# ============================================================================

def load_characters(file_path: Path) -> dict:
    """加载 characters.json，返回 character_id -> voice 参数的字典"""
    if not file_path.exists():
        print(f"警告：未找到 {file_path}，将直接使用 dialog_voice.txt 中的参数")
        return {}

    with open(file_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    result = {}
    for char in data.get("characters", []):
        voice = char.get("voice", {})
        result[char["id"]] = {
            "edge_voice": voice.get("edgeVoice", ""),
            "rate": voice.get("rate", "+0%"),
            "pitch": voice.get("pitch", "+0Hz"),
            "volume": voice.get("volume", "+0%"),
        }
    return result


# ============================================================================
# 单条语音生成
# ============================================================================

async def generate_single_voice(entry: VoiceEntry) -> GenerationResult:
    """生成单条语音"""
    # 按需导入 edge_tts，--dry-run 模式不会触发此函数。
    try:
        import edge_tts
    except ImportError:
        print("错误：未安装 edge-tts 库")
        print("请先执行：pip install edge-tts")
        return GenerationResult(voice_id=entry.voice_id, success=False, error="missing edge-tts")

    result = GenerationResult(
        voice_id=entry.voice_id,
        success=False,
    )

    # 计算绝对输出路径
    abs_output = PROJECT_ROOT / entry.output_path
    abs_output.parent.mkdir(parents=True, exist_ok=True)

    # 重试循环
    for attempt in range(1, RETRY_TIMES + 1):
        try:
            start_time = time.time()

            communicate = edge_tts.Communicate(
                text=entry.text,
                voice=entry.edge_voice,
                rate=entry.rate,
                pitch=entry.pitch,
                volume=entry.volume,
            )

            await communicate.save(str(abs_output))

            elapsed = time.time() - start_time
            file_size = abs_output.stat().st_size / 1024 if abs_output.exists() else 0

            if file_size < 0.5:
                raise RuntimeError(f"生成文件过小（{file_size:.2f} KB），疑似空白")

            result.success = True
            result.output_path = str(abs_output)
            result.duration_sec = round(elapsed, 2)
            result.file_size_kb = round(file_size, 2)
            return result

        except Exception as e:
            error_msg = f"第 {attempt}/{RETRY_TIMES} 次尝试失败：{type(e).__name__}: {e}"
            if attempt < RETRY_TIMES:
                await asyncio.sleep(1.0 * attempt)  # 递增等待
            else:
                result.error = error_msg
                return result

    return result


# ============================================================================
# 批量生成
# ============================================================================

async def generate_batch(
    entries: List[VoiceEntry],
    dry_run: bool = False,
) -> List[GenerationResult]:
    """批量生成所有语音条目"""
    results: List[GenerationResult] = []
    total = len(entries)
    success_count = 0
    fail_count = 0

    print(f"\n{'='*70}")
    print(f"开始批量生成语音")
    print(f"总条目数：{total}")
    print(f"输出根目录：{VOICE_OUTPUT_ROOT}")
    print(f"{'='*70}\n")

    if dry_run:
        print("【DRY-RUN 模式】仅预览，不实际生成\n")

    for idx, entry in enumerate(entries, start=1):
        prefix = f"[{idx:>3}/{total}]"
        print(f"{prefix} {entry.voice_id} ({entry.character_id}) ", end="", flush=True)

        if dry_run:
            print(f"→ 预览：{entry.edge_voice} | rate={entry.rate} | text='{entry.text[:30]}...'")
            results.append(GenerationResult(
                voice_id=entry.voice_id,
                success=True,
                output_path="(dry-run)",
            ))
            success_count += 1
            continue

        result = await generate_single_voice(entry)
        results.append(result)

        if result.success:
            print(f"✓ 成功 ({result.file_size_kb} KB, {result.duration_sec}s)")
            success_count += 1
        else:
            print(f"✗ 失败：{result.error}")
            fail_count += 1

        # 间隔，避免限频
        await asyncio.sleep(INTERVAL_BETWEEN_ITEMS)

    print(f"\n{'='*70}")
    print(f"生成完成")
    print(f"成功：{success_count} 条")
    print(f"失败：{fail_count} 条")
    print(f"{'='*70}\n")

    return results


# ============================================================================
# 过滤逻辑
# ============================================================================

def filter_entries(
    entries: List[VoiceEntry],
    only: Optional[str] = None,
    voice_id: Optional[str] = None,
    retry_failed: bool = False,
) -> List[VoiceEntry]:
    """按条件过滤条目"""
    filtered = entries

    if voice_id:
        # 单条生成：精确匹配 voice_id 末段
        target = voice_id.split("/")[-1]
        filtered = [e for e in filtered if e.voice_id.endswith(target)]
        if not filtered:
            print(f"错误：找不到 voice_id 包含 '{voice_id}' 的条目")
            sys.exit(1)
        return filtered

    if retry_failed:
        # 仅重试上次失败的条目
        if not FAILED_LIST_FILE.exists():
            print(f"错误：找不到失败清单 {FAILED_LIST_FILE}，请先正常生成一次")
            sys.exit(1)
        with open(FAILED_LIST_FILE, "r", encoding="utf-8") as f:
            failed_ids = set(line.strip() for line in f if line.strip())
        filtered = [e for e in filtered if e.voice_id in failed_ids]
        print(f"重试模式：从失败清单中读取 {len(failed_ids)} 条，匹配到 {len(filtered)} 条")
        return filtered

    if only:
        # 按分类过滤
        if only not in SUPPORTED_CATEGORIES:
            print(f"错误：不支持的分类 '{only}'，可选：{SUPPORTED_CATEGORIES}")
            sys.exit(1)
        filtered = [e for e in filtered if e.category == only or e.voice_id.startswith(only + "/")]
        return filtered

    return filtered


# ============================================================================
# 生成报告
# ============================================================================

def write_report(results: List[GenerationResult], output_file: Path):
    """生成 JSON 报告"""
    report = {
        "generated_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "total": len(results),
        "success": sum(1 for r in results if r.success),
        "failed": sum(1 for r in results if not r.success),
        "results": [
            {
                "voice_id": r.voice_id,
                "success": r.success,
                "output_path": r.output_path,
                "error": r.error,
                "duration_sec": r.duration_sec,
                "file_size_kb": r.file_size_kb,
            }
            for r in results
        ],
    }

    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    print(f"报告已写入：{output_file}")

    # 单独写失败清单，便于下次重试
    failed = [r.voice_id for r in results if not r.success]
    with open(FAILED_LIST_FILE, "w", encoding="utf-8") as f:
        for vid in failed:
            f.write(vid + "\n")
    if failed:
        print(f"失败清单：{FAILED_LIST_FILE}（{len(failed)} 条）")


def write_log(message: str):
    """追加日志"""
    with open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {message}\n")


# ============================================================================
# 主入口
# ============================================================================

async def main():
    parser = argparse.ArgumentParser(
        description="英雄无敌式战棋游戏 · 剧情对白语音批量生成",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例：
  python scripts/voice/generate-voice.py                      # 生成全部
  python scripts/voice/generate-voice.py --dry-run            # 仅预览
  python scripts/voice/generate-voice.py --only scenes        # 仅生成主线剧情
  python scripts/voice/generate-voice.py --only events       # 仅生成随机事件
  python scripts/voice/generate-voice.py --voice sc0_prologue_ready  # 仅生成单条
  python scripts/voice/generate-voice.py --retry-failed       # 重试失败条目
        """.strip()
    )
    parser.add_argument("--dry-run", action="store_true", help="仅预览不生成")
    parser.add_argument("--only", choices=SUPPORTED_CATEGORIES,
                        help="仅生成指定分类")
    parser.add_argument("--voice", type=str,
                        help="仅生成指定 voice_id 的单条语音")
    parser.add_argument("--retry-failed", action="store_true",
                        help="仅重试上次失败的条目")

    args = parser.parse_args()

    # 清空旧日志
    if LOG_FILE.exists():
        LOG_FILE.unlink()

    write_log(f"开始执行：{sys.argv}")

    # 解析清单
    print(f"读取清单：{DIALOG_VOICE_FILE}")
    entries = parse_dialog_voice_file(DIALOG_VOICE_FILE)

    # 加载角色配置（备用核对，不强制）
    characters = load_characters(CHARACTERS_FILE)
    if characters:
        print(f"已加载 {len(characters)} 个角色音色配置")

    # 过滤
    entries = filter_entries(
        entries,
        only=args.only,
        voice_id=args.voice,
        retry_failed=args.retry_failed,
    )
    print(f"过滤后剩余：{len(entries)} 条")

    if not entries:
        print("没有可生成的条目")
        return

    # 批量生成
    results = await generate_batch(entries, dry_run=args.dry_run)

    # 写报告
    if not args.dry_run:
        write_report(results, REPORT_FILE)

    write_log(f"执行完成：成功 {sum(1 for r in results if r.success)}/{len(results)}")

    # 返回码
    failed = sum(1 for r in results if not r.success)
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    asyncio.run(main())
