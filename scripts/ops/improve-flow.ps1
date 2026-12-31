# scripts/ops/improve-flow.ps1 — 改善を回す流れの点検（scripts/check-improve-flow.ts --ledger）を Windows の予定から3時間ごとに回す
#
# 2026-12-24 夜 作業員W1（台帳 #1642・統括役 12/24 20時「流れの点検…も、同じく係の予定へ（作業員への仕事渡しの見回りだけはこのセッションに残る）」・KB 9e0ef8e5）:
#   3時間ごとの流れの点検は、セッションの中の予約だけで回っていた（セッションが止まると一緒に止まる）。
#   予定 \sumora\improve-flow（3時間ごと・PC が切れていたら点いた時に回す・30分で打ち切り）から回す。
#   LLM なし・軽い読みだけ（昼も可・check-improve-flow.ts の頭）。--ledger は赤い行を台帳に作り、緑に戻った行を閉じる（同じ題は重ねない）。
#   置き場の文字を持たない（このファイルの場所から作業ツリーを決める）。記録は <exam-cache>/ops/improve-flow-task.log（末尾40行だけ写す）。
#   止める印: <exam-cache>/ops/improve-flow.off。登録は scripts/ops/install-daily-tasks.sh（統括役）。
param([string]$LogDir = "")
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wt = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if (-not $LogDir) { $LogDir = Join-Path $wt "..\..\exam-cache\ops" }
New-Item -ItemType Directory -Force $LogDir | Out-Null
$log = Join-Path $LogDir "improve-flow-task.log"
if (Test-Path (Join-Path $LogDir "improve-flow.off")) { ("=== " + (Get-Date -Format o) + " 止める印（improve-flow.off）が有る＝回さない") | Out-File -Append -Encoding utf8 $log; exit 0 }
Set-Location $wt
("=== " + (Get-Date -Format o) + " start " + $wt) | Out-File -Append -Encoding utf8 $log
$npx = Join-Path $env:ProgramFiles "nodejs\npx.cmd"
& $npx tsx --env-file=.env.local scripts/check-improve-flow.ts --ledger 2>&1 | ForEach-Object { "$_" } | Select-Object -Last 40 | Out-File -Append -Encoding utf8 $log
("=== " + (Get-Date -Format o) + " end rc=" + $LASTEXITCODE) | Out-File -Append -Encoding utf8 $log
