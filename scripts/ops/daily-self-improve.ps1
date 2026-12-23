# scripts/ops/daily-self-improve.ps1 — 毎朝の自己改善（scripts/self-improve.ts --write）を Windows の予定から回す
#
# 2026-12-23 統括役（竹内さんの決め c735abee「仕組みとして日々強化されていくように」・改善の流れの点検 morning_report_daily）:
#   朝の自己改善はセッションの中の予約（7:53）だけで動いていて、セッションが止まると一緒に止まった（12/14〜12/22 は朝の1枚が0日）。
#   Windows の予定（\sumora\self-improve・毎朝 7:30・PC が切れていたら点いた時に回す）からも回す。同じ日の分が6時間以内に書けていれば
#   self-improve.ts 側で飛ばすので、セッションの予約と重ならない。登録は scripts/ops/install-daily-tasks.sh。
#   置き場の文字を持たない（このファイルの場所から作業ツリーを決める＝日本語の名前を文字で書かない）。記録は .claude/exam-cache/ops/self-improve-task.log
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wt = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$logDir = Join-Path $wt "..\..\exam-cache\ops"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "self-improve-task.log"
Set-Location $wt
("=== " + (Get-Date -Format o) + " start " + $wt) | Out-File -Append -Encoding utf8 $log
$npx = Join-Path $env:ProgramFiles "nodejs\npx.cmd"
& $npx tsx --env-file=.env.local scripts/self-improve.ts --write 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
("=== " + (Get-Date -Format o) + " end rc=" + $LASTEXITCODE) | Out-File -Append -Encoding utf8 $log
