#!/usr/bin/env bash
# scripts/ops/install-daily-tasks.sh — 日々の回しを Windows の予定に登録する（何度流しても同じ・schtasks の XML で登録＝日本語の置き場でも壊れない）
#
# 2026-12-23 統括役（竹内さんの決め c735abee「仕組みとして日々強化されていくように」）:
#   セッションの中の予約（CronCreate）はセッションが止まると止まる。止まっても動く所（Windows の予定）に、決まった台本（LLM なし）だけを置く。
#   今あるもの: \sumora\self-improve … 毎朝 7:30 に scripts/ops/daily-self-improve.ps1（PC が切れていたら点いた時に回す・2時間で打ち切り）
#   使い方（Git Bash）: bash scripts/ops/install-daily-tasks.sh [<作業ツリーの置き場>]   既定はこのファイルのある作業ツリー（ふつうは exam-night）
#   確かめ: schtasks //Query //TN "sumora\self-improve" //V //FO LIST ／ 外す: schtasks //Delete //TN "sumora\self-improve" //F
set -euo pipefail
WT="${1:-$(cd "$(dirname "$0")/../.." && pwd)}"
PS1_WIN="$(cygpath -w "$WT/scripts/ops/daily-self-improve.ps1")"
[ -f "$WT/scripts/ops/daily-self-improve.ps1" ] || echo "注意: $WT にまだ daily-self-improve.ps1 が無い（今夜の合流の後に入る・それまではセッションの予約が回す）"
TMP="$(mktemp -d)"
START="$(date -d tomorrow +%Y-%m-%d)T07:30:00"
cat > "$TMP/self-improve.xml" <<EOF
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>sumora-ai-ui 毎朝の自己改善（scripts/self-improve.ts --write・セッションが止まっても動く・KB c735abee）</Description></RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>${START}</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>powershell.exe</Command>
      <Arguments>-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${PS1_WIN}"</Arguments>
    </Exec>
  </Actions>
</Task>
EOF
# schtasks の XML は UTF-16（BOM 付き）。Git Bash に iconv が無い PC（12/23 の事務所の PC）は node で変える
if command -v iconv >/dev/null 2>&1; then
  ( printf '\xff\xfe'; iconv -f UTF-8 -t UTF-16LE "$TMP/self-improve.xml" ) > "$TMP/self-improve.u16.xml"
else
  node -e 'const fs=require("fs");const s=fs.readFileSync(process.argv[1],"utf8");fs.writeFileSync(process.argv[2],Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from(s,"utf16le")]))' "$(cygpath -w "$TMP/self-improve.xml")" "$(cygpath -w "$TMP/self-improve.u16.xml")"
fi
schtasks //Create //TN "sumora\\self-improve" //XML "$(cygpath -w "$TMP/self-improve.u16.xml")" //F
rm -rf "$TMP"
echo "登録した: \\sumora\\self-improve（毎朝 7:30・$PS1_WIN）"
