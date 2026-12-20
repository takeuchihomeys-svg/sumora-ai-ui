/**
 * 深く考える正本が壊れないか（2026-12-07）。
 * npx tsx app/lib/__tests__/deep-cause-checklist.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEEP_CAUSE_LAYERS,
  DEEP_CAUSE_MISS_PATTERNS,
  DEEP_CAUSE_QUESTIONS,
  renderDeepCauseChecklist,
} from "../deep-cause-checklist";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

{
  assert(DEEP_CAUSE_LAYERS.length === 5, "層は5つ（押す前〜次客）");
  assert(DEEP_CAUSE_QUESTIONS.length === 9, "9問（Q8いま閉じ・Q9前段ウォークまで）");
  assert(DEEP_CAUSE_QUESTIONS.some((q) => q.n === 8 && /いまの書き手・潰し手/.test(q.title)), "Q8");
  assert(DEEP_CAUSE_QUESTIONS.some((q) => q.n === 9 && /ボトルネックとなる前まで/.test(q.title)), "Q9");
  assert(DEEP_CAUSE_MISS_PATTERNS.length >= 4, "取りこぼし型（本線1本・症状層だけ含む）");
  assert(DEEP_CAUSE_MISS_PATTERNS.some((m) => /本線1か所/.test(m)), "本線1本の取りこぼし");
  assert(DEEP_CAUSE_MISS_PATTERNS.some((m) => /症状層だけ/.test(m)), "前段を洗わない取りこぼし");
  assert(DEEP_CAUSE_MISS_PATTERNS.some((m) => /リセット把握/.test(m)), "検索後リセット把握暴走");
  assert(DEEP_CAUSE_MISS_PATTERNS.some((m) => /物件なし/.test(m)), "取得タイムアウト＝物件なし未把握");
  assert(DEEP_CAUSE_MISS_PATTERNS.some((m) => /LATEST_IMPROVE_GATES|試験置き去り/.test(m)), "仕組みに足さない取りこぼし");
  const t = renderDeepCauseChecklist({ area: "reset" });
  assert(/⑥ 深く考える/.test(t), "見出し");
  assert(/during_press/.test(t) && /before_press/.test(t), "層");
  assert(/時計を全部列挙/.test(t) && /見送り・誤読の門/.test(t), "問いの芯");
  assert(/いまの書き手・潰し手/.test(t) && /ボトルネックとなる前まで/.test(t), "Q8・Q9本文");
  assert(/⑤の連鎖は/.test(t), "⑤の前に洗う注意");
  assert(/panel-now-closure|layer-upstream-sweep/.test(t), "関所への案内");
  console.log("  ✓ 正本の形");
}

{
  const premise = readFileSync(join(process.cwd(), "scripts/change-premise.ts"), "utf8");
  assert(/renderDeepCauseChecklist/.test(premise), "change-premise が深く考える正本を出す");
  assert(/deep-cause-checklist/.test(premise), "正本ファイルを import");
  console.log("  ✓ change-premise 配線");
}

{
  const rules = readFileSync(join(process.cwd(), ".cursor/rules/sumora-ai-ui.mdc"), "utf8");
  assert(/深く考える|deep-cause|⑥/.test(rules), "Cursor ルールに深く考えるが載っている");
  console.log("  ✓ Cursor ルール");
}

console.log("deep-cause-checklist.test OK");
