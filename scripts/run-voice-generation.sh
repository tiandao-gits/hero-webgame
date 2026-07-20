#!/usr/bin/env bash
# 在 WSL 下批量重新生成所有剧情语音
# 数据源：src/assets/data/dialog_voice.json (195 voices)
# 输出：src/assets/voice/{scenes,events,endings}/*.mp3
#
# 用法（在 Windows PowerShell 中）:
#   wsl bash /mnt/e/workspaces/games/hero-webgame/scripts/run-voice-generation.sh
#
# 或在 WSL 中直接:
#   bash scripts/run-voice-generation.sh

set -euo pipefail

# 项目根目录（脚本所在目录的父目录）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"

# ANSI 颜色
C_GREEN='\033[92m'
C_YELLOW='\033[93m'
C_RED='\033[91m'
C_CYAN='\033[96m'
C_DIM='\033[2m'
C_RESET='\033[0m'

cprint() { printf "%b%s%b\n" "$1" "$2" "$C_RESET"; }

echo -e "${C_CYAN}════════════════════════════════════════════════════════════${C_RESET}"
echo -e "${C_CYAN}  剧情语音批量重新生成（WSL）${C_RESET}"
echo -e "${C_CYAN}  数据源: src/assets/data/dialog_voice.json${C_RESET}"
echo -e "${C_CYAN}  输出目录: src/assets/voice/${C_RESET}"
echo -e "${C_CYAN}════════════════════════════════════════════════════════════${C_RESET}"
echo ""

# 1. 环境自检
cprint "$C_CYAN" "[1/4] 环境自检"

# 1a. Python 检测（优先 python3，回退 python）
PYTHON=""
if command -v python3 &>/dev/null; then
  PYTHON="python3"
elif command -v python &>/dev/null; then
  PYTHON="python"
else
  cprint "$C_RED" "  ❌ 未找到 Python，请先安装 Python 3.8+"
  exit 1
fi
PY_VERSION="$($PYTHON --version 2>&1)"
cprint "$C_GREEN" "  ✅ Python: $PY_VERSION ($PYTHON)"

# 1b. pip 检测
if ! command -v pip3 &>/dev/null && ! command -v pip &>/dev/null; then
  cprint "$C_RED" "  ❌ 未找到 pip，请先安装 pip"
  exit 1
fi
PIP="$(command -v pip3 || command -v pip)"
cprint "$C_GREEN" "  ✅ pip: $PIP"

# 1c. edge-tts 检测，缺失则自动安装
if ! $PYTHON -c "import edge_tts" 2>/dev/null; then
  cprint "$C_YELLOW" "  ⚠️  edge-tts 未安装，正在自动安装..."
  $PIP install --user --quiet edge-tts
  cprint "$C_GREEN" "  ✅ edge-tts 安装完成"
else
  EDGE_VERSION="$($PYTHON -c 'import edge_tts; print(getattr(edge_tts, "__version__", "unknown"))' 2>/dev/null || echo 'unknown')"
  cprint "$C_GREEN" "  ✅ edge-tts: $EDGE_VERSION"
fi

# 1d. 检查 dialog_voice.json
DATA_FILE="src/assets/data/dialog_voice.json"
if [[ ! -f "$DATA_FILE" ]]; then
  cprint "$C_RED" "  ❌ 找不到 $DATA_FILE"
  exit 1
fi
VOICE_COUNT="$($PYTHON -c "import json; print(len(json.load(open('$DATA_FILE'))['voices']))")"
DATA_VERSION="$($PYTHON -c "import json; print(json.load(open('$DATA_FILE'))).get('version','?'))" 2>/dev/null || echo '?')"
cprint "$C_GREEN" "  ✅ dialog_voice.json: v$DATA_VERSION, $VOICE_COUNT 条语音"

# 1e. 检查 generate-voice.py
GEN_SCRIPT="scripts/generate-voice.py"
if [[ ! -f "$GEN_SCRIPT" ]]; then
  cprint "$C_RED" "  ❌ 找不到 $GEN_SCRIPT"
  exit 1
fi
cprint "$C_GREEN" "  ✅ 生成脚本: $GEN_SCRIPT"
echo ""

# 2. 备份现有语音（可选，避免 --force 直接覆盖）
cprint "$C_CYAN" "[2/4] 统计现有语音文件"
EXISTING_COUNT=$(find src/assets/voice -name "*.mp3" 2>/dev/null | wc -l)
cprint "$C_DIM" "  现有 mp3 文件: $EXISTING_COUNT 个（将被 --force 覆盖）"
echo ""

# 3. 重新生成
cprint "$C_CYAN" "[3/4] 开始全部重新生成（--force 强制覆盖）"
cprint "$C_DIM" "  并发: 8, 重试: 3 次/条, 预计耗时: $((VOICE_COUNT * 3 / 8 / 60)) 分钟"
echo ""

START_TS=$(date +%s)

# 调用 generate-voice.py，--force 强制重新生成
$PYTHON "$GEN_SCRIPT" --force --concurrency 8
GEN_EXIT=$?

END_TS=$(date +%s)
ELAPSED=$((END_TS - START_TS))

echo ""
cprint "$C_CYAN" "[4/4] 生成结果"
cprintf_elapsed=$(printf '%02d:%02d' $((ELAPSED/60)) $((ELAPSED%60)))
cprint "$C_DIM" "  总耗时: $cprintf_elapsed ($ELAPSED 秒)"

if [[ $GEN_EXIT -ne 0 ]]; then
  cprint "$C_RED" "  ❌ 生成过程有失败项，退出码 $GEN_EXIT"
  cprint "$C_YELLOW" "  查看失败列表: scripts/generate-voice-report.json"
  exit $GEN_EXIT
fi

# 4. 校验生成结果
NEW_COUNT=$(find src/assets/voice -name "*.mp3" 2>/dev/null | wc -l)
cprint "$C_GREEN" "  ✅ 磁盘 mp3 文件: $NEW_COUNT 个"
cprint "$C_GREEN" "  ✅ dialog_voice.json 声明: $VOICE_COUNT 个"

if [[ $NEW_COUNT -lt $VOICE_COUNT ]]; then
  DIFF=$((VOICE_COUNT - NEW_COUNT))
  cprint "$C_YELLOW" "  ⚠️  仍缺失 $DIFF 个文件"
elif [[ $NEW_COUNT -ge $VOICE_COUNT ]]; then
  cprint "$C_GREEN" "  ✅ 全部生成完成（磁盘文件数 ≥ 声明数）"
fi

# 显示报告
if [[ -f scripts/generate-voice-report.json ]]; then
  cprint "$C_DIM" ""
  cprint "$C_DIM" "  生成报告:"
  $PYTHON -c "
import json
with open('scripts/generate-voice-report.json') as f:
    r = json.load(f)
print(f\"    生成时间: {r.get('generatedAt')}\")
print(f\"    版本: v{r.get('version')}\")
print(f\"    总数: {r.get('total')}\")
print(f\"    成功: {r.get('success')}\")
print(f\"    跳过: {r.get('skipped')}\")
print(f\"    失败: {r.get('failed')}\")
print(f\"    耗时: {r.get('elapsedSeconds')}s\")
print(f\"    总大小: {r.get('totalBytes', 0) / 1024 / 1024:.1f} MB\")
"
fi

echo ""
cprint "$C_GREEN" "════════════════════════════════════════════════════════════"
cprint "$C_GREEN" "  ✅ 语音全部重新生成完成"
cprint "$C_GREEN" "════════════════════════════════════════════════════════════"
