#!/usr/bin/env bash
# scripts/ops/install-daily-tasks.sh — 日々の回しを Windows の予定に登録する（何度流しても同じ・schtasks の XML で登録＝日本語の置き場でも壊れない）
#
# 2026-12-23 統括役（竹内さんの決め c735abee「仕組みとして日々強化されていくように」）:
#   セッションの中の予約（CronCreate）はセッションが止まると止まる。止まっても動く所（Windows の予定）に、決まった台本（LLM なし）だけを置く。
#   \sumora\self-improve … 毎朝 7:30 に scripts/ops/daily-self-improve.ps1（PC が切れていたら点いた時に回す・2時間で打ち切り）
# 2026-12-24 夜 作業員W1（台帳 #1642・統括役 12/24 20時「流れの点検・朝の段上げ・晩の仕事の起動も、同じく係の予定へ」）:
#   \sumora\exam-runner-<レーン> … 15分ごとに scripts/ops/exam-runner.ps1。係（exam-conductor --run）がいなければ起こす（いれば係がすぐ帰る）。
#     同じ物は重ねない・時間の上限なし（係はこの予定の中で動き続ける）。朝の1枚・朝の段上げ・晩の費用0の仕事は係の中で回るので、係が戻れば全部戻る。
#     レーンは RUNNER_LANES（既定 "main remote-1 remote-2"＝今の3本の鍵 run.lock・run-remote-1.lock・run-remote-2.lock）。
#   \sumora\improve-flow … 3時間ごとに scripts/ops/improve-flow.ps1（check-improve-flow.ts --ledger・LLM なし・30分で打ち切り）。
#   作業員への仕事渡しの見回りだけはセッションに残る（統括役 12/24）。
#   使い方（Git Bash）: bash scripts/ops/install-daily-tasks.sh [--dry] [<作業ツリーの置き場>]   既定はこのファイルのある作業ツリー（ふつうは exam-night）
#     --dry … XML を出すだけ（登録しない）
#   確かめ: schtasks //Query //TN "sumora\exam-runner-main" //V //FO LIST ／ 外す: schtasks //Delete //TN "sumora\exam-runner-main" //F
#   引き金の XML は、この PC の Export-ScheduledTask と同じ並び（StartBoundary → Repetition）にする
#   止める（登録は残す）: <exam-cache>/ops/exam-runner.off（全部のレーン）・exam-runner-<レーン>.off・improve-flow.off
set -euo pipefail
DRY=0
POS=()
for a in "$@"; do case "$a" in --dry) DRY=1 ;; *) POS+=("$a") ;; esac; done
WT="${POS[0]:-$(cd "$(dirname "$0")/../.." && pwd)}"
LANES="${RUNNER_LANES:-main remote-1 remote-2}"
TMP="$(mktemp -d)"
TODAY="$(date +%Y-%m-%d)"
# 2026-12-25 統括役: 毎朝 7:30 の初回は「次の 7:30」。夜中（0時〜7時半）に流すと翌日にずれ、その朝の分が抜けていた
if [ "$(date +%H%M)" -lt 0730 ]; then NEXT_0730="$TODAY"; else NEXT_0730="$(date -d tomorrow +%Y-%m-%d)"; fi

# schtasks の XML は UTF-16（BOM 付き）。Git Bash に iconv が無い PC（12/23 の事務所の PC）は node で変える
to_u16() {
  if command -v iconv >/dev/null 2>&1; then
    ( printf '\xff\xfe'; iconv -f UTF-8 -t UTF-16LE "$1" ) > "$2"
  else
    node -e 'const fs=require("fs");const s=fs.readFileSync(process.argv[1],"utf8");fs.writeFileSync(process.argv[2],Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(s,"utf16le")]))' "$(cygpath -w "$1")" "$(cygpath -w "$2")"
  fi
}
# task_xml <説明> <引き金の XML> <時間の上限> <ps1（Windows の道）> <ps1 の引数（頭に空白）>
task_xml() {
  cat <<EOF
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>$1</Description></RegistrationInfo>
  <Triggers>
$2
  </Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>$3</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$4"$5</Arguments>
    </Exec>
  </Actions>
</Task>
EOF
}
# register <予定の名（sumora\x）> <ファイルの名> <XML>
register() {
  local name="$1" f="$TMP/$2.xml"
  printf '%s\n' "$3" > "$f"
  if [ "$DRY" = 1 ]; then echo "--- \\$name（--dry・登録しない）"; cat "$f"; return 0; fi
  to_u16 "$f" "$TMP/$2.u16.xml"
  schtasks //Create //TN "$name" //XML "$(cygpath -w "$TMP/$2.u16.xml")" //F
  echo "登録した: \\$name"
}
need() { [ -f "$WT/scripts/ops/$1" ] || echo "注意: $WT にまだ $1 が無い（合流の後に入る・それまではセッションが回す）"; }

# ① 毎朝の自己改善（12/23 統括役・今までと同じ）
need daily-self-improve.ps1
register 'sumora\self-improve' self-improve "$(task_xml 'sumora-ai-ui 毎朝の自己改善（scripts/self-improve.ts --write・セッションが止まっても動く・KB c735abee）' \
"    <CalendarTrigger>
      <StartBoundary>${NEXT_0730}T07:30:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>" PT2H "$(cygpath -w "$WT/scripts/ops/daily-self-improve.ps1")" '')"

# ② 係（試験・tsc の流す役）を15分ごとに見て、いなければ起こす（#1642）
need exam-runner.ps1
for lane in $LANES; do
  case "$lane" in main|remote-1|remote-2) ;; *) echo "知らないレーン: $lane（main・remote-1・remote-2）"; exit 1 ;; esac
  register "sumora\\exam-runner-$lane" "exam-runner-$lane" "$(task_xml "sumora-ai-ui 試験・tsc の係（exam-conductor --run・$lane）がいなければ起こす・15分ごと・#1642" \
"    <TimeTrigger>
      <StartBoundary>${TODAY}T00:00:00</StartBoundary>
      <Repetition><Interval>PT15M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </TimeTrigger>" PT0S "$(cygpath -w "$WT/scripts/ops/exam-runner.ps1")" " -Lane $lane")"
done

# ③ 改善を回す流れの点検を3時間ごと（#1642）
need improve-flow.ps1
register 'sumora\improve-flow' improve-flow "$(task_xml 'sumora-ai-ui 改善を回す流れの点検（check-improve-flow.ts --ledger・3時間ごと・LLM なし・#1642）' \
"    <TimeTrigger>
      <StartBoundary>${TODAY}T00:17:00</StartBoundary>
      <Repetition><Interval>PT3H</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </TimeTrigger>" PT30M "$(cygpath -w "$WT/scripts/ops/improve-flow.ps1")" '')"

rm -rf "$TMP"
[ "$DRY" = 1 ] && echo "（--dry: 何も登録していない）" || echo "登録した: 毎朝 7:30 の自己改善・係 ${LANES}（15分ごと）・流れの点検（3時間ごと）"
