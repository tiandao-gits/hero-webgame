<#
.SYNOPSIS
    英雄无敌式战棋游戏 - 剧情对白语音批量生成（PowerShell 包装脚本）

.DESCRIPTION
    自动检查 Python 与 edge-tts 依赖，调用 generate-voice.py 批量生成语音。
    首次运行会自动安装依赖。

.PARAMETER Mode
    生成模式：
      all      - 生成全部语音（默认）
      scenes   - 仅生成主线剧情对白
      events   - 仅生成随机事件对白
      endings  - 仅生成结局旁白
      quests   - 仅生成支线任务对白
      dry-run  - 仅预览不实际生成
      retry    - 重试上次失败的条目
      single   - 仅生成单条（需配合 -VoiceId 参数）

.PARAMETER VoiceId
    当 Mode=single 时，指定要生成的 voice_id

.EXAMPLE
    .\run-voice-generation.ps1
    .\run-voice-generation.ps1 -Mode scenes
    .\run-voice-generation.ps1 -Mode single -VoiceId sc0_prologue_ready
    .\run-voice-generation.ps1 -Mode retry
#>

param(
    [Parameter(Mandatory=$false)]
    [ValidateSet("all","scenes","events","endings","quests","dry-run","retry","single")]
    [string]$Mode = "all",

    [Parameter(Mandatory=$false)]
    [string]$VoiceId = ""
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent (Split-Path -Parent $ScriptDir)
$PythonScript = Join-Path $ScriptDir "generate-voice.py"

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  英雄无敌式战棋游戏 - 剧情对白语音批量生成" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "项目根目录：$ProjectRoot"
Write-Host "Python 脚本：$PythonScript"
Write-Host "生成模式：$Mode"
if ($VoiceId) { Write-Host "VoiceId：$VoiceId" }
Write-Host ""

# ============================================================================
# 1. 检查 Python
# ============================================================================
Write-Host "[1/4] 检查 Python..." -ForegroundColor Yellow
try {
    $pythonVersion = python --version 2>&1
    Write-Host "  ✓ 已安装 $pythonVersion" -ForegroundColor Green
} catch {
    Write-Host "  ✗ 未找到 Python，请先安装 Python 3.8+" -ForegroundColor Red
    Write-Host "  下载地址：https://www.python.org/downloads/"
    exit 1
}

# ============================================================================
# 2. 检查 edge-tts 依赖
# ============================================================================
Write-Host ""
Write-Host "[2/4] 检查 edge-tts 依赖..." -ForegroundColor Yellow
$edgeTtsInstalled = python -c "import edge_tts; print(edge_tts.__version__)" 2>$null
if ($LASTEXITCODE -ne 0 -or -not $edgeTtsInstalled) {
    Write-Host "  ⚠ 未安装 edge-tts，正在安装..." -ForegroundColor Yellow
    pip install edge-tts
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  ✗ edge-tts 安装失败" -ForegroundColor Red
        Write-Host "  请手动执行：pip install edge-tts"
        exit 1
    }
    Write-Host "  ✓ edge-tts 安装成功" -ForegroundColor Green
} else {
    Write-Host "  ✓ 已安装 edge-tts v$edgeTtsInstalled" -ForegroundColor Green
}

# ============================================================================
# 3. 检查输入文件
# ============================================================================
Write-Host ""
Write-Host "[3/4] 检查输入文件..." -ForegroundColor Yellow
$dialogFile = Join-Path $ScriptDir "dialog_voice.txt"
if (-not (Test-Path $dialogFile)) {
    Write-Host "  ✗ 找不到语音清单：$dialogFile" -ForegroundColor Red
    exit 1
}
Write-Host "  ✓ 语音清单：$dialogFile" -ForegroundColor Green

$voiceRoot = Join-Path $ProjectRoot "src\assets\voice"
if (-not (Test-Path $voiceRoot)) {
    New-Item -ItemType Directory -Path $voiceRoot -Force | Out-Null
    Write-Host "  ✓ 创建输出目录：$voiceRoot" -ForegroundColor Green
} else {
    Write-Host "  ✓ 输出目录存在：$voiceRoot" -ForegroundColor Green
}

# ============================================================================
# 4. 执行生成
# ============================================================================
Write-Host ""
Write-Host "[4/4] 开始执行生成..." -ForegroundColor Yellow
Write-Host ""

$args = @()
switch ($Mode) {
    "all"     { Write-Host "生成全部语音..." -ForegroundColor Cyan }
    "scenes"  { $args += "--only"; $args += "scenes"; Write-Host "仅生成主线剧情..." -ForegroundColor Cyan }
    "events"  { $args += "--only"; $args += "events"; Write-Host "仅生成随机事件..." -ForegroundColor Cyan }
    "endings" { $args += "--only"; $args += "endings"; Write-Host "仅生成结局旁白..." -ForegroundColor Cyan }
    "quests"  { $args += "--only"; $args += "quests"; Write-Host "仅生成支线任务..." -ForegroundColor Cyan }
    "dry-run" { $args += "--dry-run"; Write-Host "预览模式..." -ForegroundColor Cyan }
    "retry"   { $args += "--retry-failed"; Write-Host "重试模式..." -ForegroundColor Cyan }
    "single"  {
        if (-not $VoiceId) {
            Write-Host "✗ Mode=single 需配合 -VoiceId 参数" -ForegroundColor Red
            exit 1
        }
        $args += "--voice"; $args += $VoiceId
        Write-Host "仅生成单条：$VoiceId" -ForegroundColor Cyan
    }
}

$startTime = Get-Date
python $PythonScript @args
$exitCode = $LASTEXITCODE
$elapsed = (Get-Date) - $startTime

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  执行完成" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "耗时：$($elapsed.ToString('mm\:ss'))"
Write-Host "退出码：$exitCode"

if ($exitCode -eq 0) {
    Write-Host "状态：成功" -ForegroundColor Green
} else {
    Write-Host "状态：部分失败，请查看报告 scripts/voice/generate-voice-report.json" -ForegroundColor Yellow
    Write-Host "失败清单：scripts/voice/failed-voices.txt"
    Write-Host "重试命令：.\run-voice-generation.ps1 -Mode retry"
}

Write-Host ""
Write-Host "下一步："
Write-Host "  1. 检查生成的 mp3 文件：src\assets\voice\"
Write-Host "  2. 查看报告：scripts\voice\generate-voice-report.json"
Write-Host "  3. 在游戏中通过 voice_id 字段引用（如 'scenes/sc0_prologue_ready'）"
Write-Host ""
