# scripts/ops/exam-runner.ps1 — 試験・tsc の係（exam-conductor --run）を Windows の予定から起こす（セッションが止まっても係が戻る）
#
# 2026-12-24 夜 作業員W1（台帳 #1642・統括役 12/24 20時「流れの点検・朝の段上げ・晩の仕事の起動も、同じく係の予定へ」・KB 9e0ef8e5）:
#   11/21〜12/24 の34日で芯の点検（quality_daily core:*）が抜けた日は12日。そのうち6日は、係の本線が朝の窓にいなかった
#   （12/06・12/14・12/15・12/17・12/18・12/19）。係を起こし直すのはセッションの手だけで、watchRunners は知らせるだけだった。
#   朝の1枚・朝の段上げ（前の晩の結果の読み）・晩の費用0の仕事は、全部この係の中で回る。係が戻れば、どれも戻る。
#   予定（\sumora\exam-runner-<レーン>）が15分ごとにこの台本を起こす:
#     - 係が動いていれば、exam-conductor が「別の流す役が動いている」と言ってすぐ帰る（鍵 run.lock 等・runner-lock.ts）。
#     - いなければ、この台本の中で係が動き続ける（予定は「同じ物は重ねない（IgnoreNew）」・時間の上限なし）。
#   係の画面の出力は捨てる（係は conductor.log に自分で書く）。起動の時に落ちた訳（stderr）は <ops>/exam-runner-<レーン>.err に残し、末尾20行をログに写す
#   （12/15〜12/22 の「鍵が無い」で落ちた時は訳がどこにも残らなかった）。
#   止める印: <exam-cache>/ops/exam-runner.off（全部のレーン）か exam-runner-<レーン>.off。登録は scripts/ops/install-daily-tasks.sh（統括役）。
#   置き場の文字を持たない（このファイルの場所から作業ツリーを決める＝日本語の名前を文字で書かない）。
param(
  [ValidateSet("main", "remote-1", "remote-2")][string]$Lane = "main",
  [string]$LogDir = ""
)
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$wt = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
if (-not $LogDir) { $LogDir = Join-Path $wt "..\..\exam-cache\ops" }
New-Item -ItemType Directory -Force $LogDir | Out-Null
$log = Join-Path $LogDir "exam-runner-$Lane.log"
$err = Join-Path $LogDir "exam-runner-$Lane.err"
foreach ($off in @("exam-runner.off", "exam-runner-$Lane.off")) {
  if (Test-Path (Join-Path $LogDir $off)) { ("=== " + (Get-Date -Format o) + " 止める印（" + $off + "）が有る＝起こさない") | Out-File -Append -Encoding utf8 $log; exit 0 }
}
$tsx = @("tsx", "--env-file=.env.local", "scripts/exam-conductor.ts", "--run")
if ($Lane -ne "main") { $tsx += @("--remote", ("--lane=" + $Lane.Split("-")[1])) }
# 2026-12-25 統括役（#1642 の登録の前に見つけた抜け）: 係の設定がセッションの起こし直しの手の中にだけあった
#   （型の点検の1日の上限 50＝竹内さんの承認・AIX の文の判定は記録だけ・夜の基準の札が取れない係は積まない・夜の基準を先に流す）。
#   この予定から起こすとコードの既定（上限30・札は warn＝二重に積む・先にしない・記録しない）で戻ってしまう。
#   係の設定はここを正本にする（セッションもこの台本で起こす）。呼ぶ側の env に同じ名前があればそちらを使う（上書きしない）。
$laneEnv = @{
#   2026-12-25 統括役（竹内さんの決め 12/24 KB 061d883d・台帳 #1680）: OpenAI の月の枠 $500（区切り 10日）の余りの内で、審査の事情で DeepSeek に渡せない問題を OpenAI で測る。
#   回数は積む前の関所（scripts/lib/exam-openai-spare.ts・枠×0.95−今の使用−本番と影の見込み・試験の線 $450・1晩 $10 まで＝竹内さんの決め d2c52b34）が決める。止める時は EXAM_OPENAI_SPARE を off に。
#   2026-12-28 統括役（#1953）: 枠（500・10日）と1日の上限の正本は scripts/lib/exam-budget-canon.ts。下の2つは正本と同じ値の上書き（無くても正本で数える）。
  "main"     = [ordered]@{ EXAM_TSC_DAILY_CAP = "50"; EXAM_AIX_FIELD_VERDICT = "shadow"; EXAM_NIGHT_BASE_CLAIM = "on"; EXAM_NIGHT_BASE_FIRST = "on"; EXAM_OPENAI_SPARE = "on"; EXAM_OPENAI_SPARE_ALLOWANCE_USD = "500"; EXAM_OPENAI_SPARE_RESET_DAY = "10" }
  "remote-1" = [ordered]@{ EXAM_TSC_DAILY_CAP = "50" }
  "remote-2" = [ordered]@{ EXAM_TSC_DAILY_CAP = "50" }
}
$npx = Join-Path $env:ProgramFiles "nodejs\npx.cmd"
("=== " + (Get-Date -Format o) + " start " + $Lane + " " + $wt) | Out-File -Append -Encoding utf8 $log
# PowerShell 5.1 は外の物の stderr を包むので、cmd に渡して標準出力は捨て・stderr はファイルへ（引数は1つの字で組む＝引用符を崩さない）
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = Join-Path $env:SystemRoot "System32\cmd.exe"
$psi.Arguments = '/d /c ""' + $npx + '" ' + ($tsx -join ' ') + ' 1>nul 2>"' + $err + '""'
$psi.WorkingDirectory = $wt
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$set = @()
foreach ($k in $laneEnv[$Lane].Keys) {
  if (-not [Environment]::GetEnvironmentVariable($k)) { $psi.EnvironmentVariables[$k] = $laneEnv[$Lane][$k] }
  $set += ($k + "=" + $psi.EnvironmentVariables[$k])
}
("  設定: " + ($set -join " ")) | Out-File -Append -Encoding utf8 $log
$p = [System.Diagnostics.Process]::Start($psi)
$p.WaitForExit()
$rc = $p.ExitCode
if ((Test-Path $err) -and ((Get-Item $err).Length -gt 0)) {
  Get-Content -Encoding utf8 -Tail 20 $err | ForEach-Object { "  stderr: $_" } | Out-File -Append -Encoding utf8 $log
}
("=== " + (Get-Date -Format o) + " end rc=" + $rc) | Out-File -Append -Encoding utf8 $log
