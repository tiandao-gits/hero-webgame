#!/usr/bin/env python3
"""
批量生成剧情语音 mp3 文件

数据来源：src/assets/data/dialog_voice.json
输出目录：src/assets/voice/

使用 Edge TTS（edge-tts Python 包）生成语音。
支持并发生成（默认 8 并发），自动重试失败项，输出生成报告。

用法:
    .venv/bin/python.exe scripts/generate-voice.py [--concurrency N] [--force] [--filter PREFIX]

参数:
    --concurrency N   并发数（默认 8）
    --force           强制重新生成已存在的文件
    --filter PREFIX   只生成 voiceId 以 PREFIX 开头的语音（如 "scenes/sc0"）
    --list-only       只列出待生成项，不实际生成
"""
import argparse
import asyncio
import json
import os
import sys
import time
from pathlib import Path

# 项目根目录
ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "src" / "assets" / "data" / "dialog_voice.json"
OUTPUT_BASE = ROOT / "src" / "assets"

# 颜色输出（Windows Terminal 支持 ANSI）
class C:
    GREEN = "\033[92m"
    YELLOW = "\033[93m"
    RED = "\033[91m"
    CYAN = "\033[96m"
    DIM = "\033[2m"
    RESET = "\033[0m"

def cprint(color, msg):
    print(f"{color}{msg}{C.RESET}")

async def generate_one(voice_entry, force=False, retry_count=3):
    """
    生成单条语音。返回 (voice_id, success, error_msg, file_size)
    """
    voice_id = voice_entry["voiceId"]
    text = voice_entry.get("text", "").strip()
    output_path = voice_entry.get("outputPath", "")
    edge_voice = voice_entry.get("edgeVoice", "zh-CN-YunjianNeural")
    rate = voice_entry.get("rate", "+0%")
    pitch = voice_entry.get("pitch", "+0Hz")
    volume = voice_entry.get("volume", "+0%")

    if not text:
        return (voice_id, False, "空文本", 0)

    if not output_path:
        return (voice_id, False, "无 outputPath", 0)

    # outputPath 格式: voice/scenes/sc0_d1_s1.mp3
    abs_output = OUTPUT_BASE / output_path.replace("/", os.sep)
    abs_output.parent.mkdir(parents=True, exist_ok=True)

    # 检查文件是否已存在
    if abs_output.exists() and not force:
        size = abs_output.stat().st_size
        if size > 0:
            return (voice_id, True, "skip (已存在)", size)

    # edge-tts 的 rate/pitch/volume 格式: "+0%", "-5Hz", "+0%"
    # edge_tts.Communicate 接受 rate, pitch, volume 参数
    import edge_tts

    for attempt in range(1, retry_count + 1):
        try:
            communicate = edge_tts.Communicate(
                text=text,
                voice=edge_voice,
                rate=rate,
                pitch=pitch,
                volume=volume,
            )
            await communicate.save(str(abs_output))

            size = abs_output.stat().st_size
            if size > 0:
                return (voice_id, True, f"ok ({size} bytes)", size)
            else:
                # 空文件，删除后重试
                abs_output.unlink(missing_ok=True)
                raise RuntimeError(f"生成文件为空 (0 bytes)")
        except Exception as e:
            if attempt < retry_count:
                # 指数退避
                wait = 2 ** attempt
                cprint(C.YELLOW, f"  ⚠️  {voice_id} 第 {attempt}/{retry_count} 次失败: {e}，{wait}s 后重试")
                await asyncio.sleep(wait)
            else:
                # 清理可能的空文件
                abs_output.unlink(missing_ok=True)
                return (voice_id, False, str(e), 0)

async def main():
    parser = argparse.ArgumentParser(description="批量生成剧情语音")
    parser.add_argument("--concurrency", type=int, default=8, help="并发数（默认 8）")
    parser.add_argument("--force", action="store_true", help="强制重新生成已存在的文件")
    parser.add_argument("--filter", type=str, default="", help="只生成 voiceId 以指定前缀开头的语音")
    parser.add_argument("--list-only", action="store_true", help="只列出待生成项，不实际生成")
    args = parser.parse_args()

    # 读取 dialog_voice.json
    if not DATA_FILE.exists():
        cprint(C.RED, f"❌ 找不到 {DATA_FILE}")
        sys.exit(1)

    with open(DATA_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)

    voices = data.get("voices", [])
    total = len(voices)
    version = data.get("version", "?")

    cprint(C.CYAN, f"📋 dialog_voice.json v{version} — 共 {total} 条语音")

    # 过滤
    todo = []
    for v in voices:
        if args.filter and not v["voiceId"].startswith(args.filter):
            continue
        if args.filter and not v.get("outputPath", "").startswith(args.filter.replace("scenes/", "voice/scenes/").replace("events/", "voice/events/").replace("endings/", "voice/endings/")):
            # filter 直接匹配 voiceId 即可，outputPath 前缀不同
            pass
        todo.append(v)

    if args.filter:
        cprint(C.CYAN, f"🔍 过滤前缀 '{args.filter}' — 匹配 {len(todo)}/{total} 条")

    if args.list_only:
        for v in todo:
            exists = (OUTPUT_BASE / v.get("outputPath", "").replace("/", os.sep)).exists()
            mark = "✅" if exists else "❌"
            print(f"  {mark} {v['voiceId']:50s} {v.get('outputPath', ''):50s} [{v.get('characterId', '?')}] {v.get('text', '')[:30]}...")
        return

    cprint(C.CYAN, f"🔊 开始生成（并发 {args.concurrency}，force={args.force}）")
    cprint(C.DIM, f"   输出目录: {OUTPUT_BASE / 'voice'}")
    start_time = time.time()

    # 信号量控制并发
    semaphore = asyncio.Semaphore(args.concurrency)
    results = {"ok": [], "skip": [], "fail": []}
    processed = 0
    total_todo = len(todo)

    async def run_one(entry):
        nonlocal processed
        async with semaphore:
            voice_id, success, msg, size = await generate_one(entry, force=args.force)
            processed += 1
            status = "ok" if success and "skip" not in msg else ("skip" if "skip" in msg else "fail")
            results[status].append((voice_id, msg, size))

            # 进度输出
            pct = processed * 100 // total_todo
            if status == "ok":
                cprint(C.GREEN, f"  [{processed}/{total_todo} {pct}%] ✅ {voice_id} — {msg}")
            elif status == "skip":
                cprint(C.DIM, f"  [{processed}/{total_todo} {pct}%] ⏭️  {voice_id} — {msg}")
            else:
                cprint(C.RED, f"  [{processed}/{total_todo} {pct}%] ❌ {voice_id} — {msg}")

    # 并发执行
    tasks = [asyncio.create_task(run_one(v)) for v in todo]
    await asyncio.gather(*tasks)

    elapsed = time.time() - start_time

    # 生成报告
    ok_count = len(results["ok"])
    skip_count = len(results["skip"])
    fail_count = len(results["fail"])
    total_bytes = sum(s for _, _, s in results["ok"]) + sum(s for _, _, s in results["skip"])

    print()
    cprint(C.CYAN, "=" * 60)
    cprint(C.GREEN, f"✅ 生成完成 — 耗时 {elapsed:.1f}s")
    cprint(C.GREEN, f"   成功: {ok_count}  跳过: {skip_count}  失败: {fail_count}")
    cprint(C.DIM, f"   总大小: {total_bytes / 1024 / 1024:.1f} MB")

    if fail_count > 0:
        cprint(C.RED, f"\n❌ 失败列表 ({fail_count} 条):")
        for voice_id, msg, _ in results["fail"]:
            cprint(C.RED, f"   {voice_id}: {msg}")

    # 写入报告文件
    report = {
        "generatedAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "version": version,
        "total": total_todo,
        "success": ok_count,
        "skipped": skip_count,
        "failed": fail_count,
        "elapsedSeconds": round(elapsed, 1),
        "totalBytes": total_bytes,
        "failures": [{"voiceId": vid, "error": msg} for vid, msg, _ in results["fail"]],
    }
    report_path = ROOT / "scripts" / "generate-voice-report.json"
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    cprint(C.DIM, f"\n📊 报告已写入: {report_path}")

    if fail_count > 0:
        sys.exit(1)

if __name__ == "__main__":
    asyncio.run(main())
