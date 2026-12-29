// scripts/cost-link-plan.ts — 輪の表「費用の④つなぎ」: 費用の見張りが 統括・試験の計画・振り分け のどこに届いているか／届いていないかの案（作業員A・2026-11-30・統括役の頼み）
//   コードを読むだけ（DB を読まない・LLM なし・記録だけ）。L の #670（LLM_BUDGET_ROUTE・PROVIDER_SCENE_TABLE・provider-shadow）と重ねない＝振り分けの中身は触らず、届き方だけを見る。
//   届いたかはコードの決まった確かめ（読む側のファイルに見張りの名前があるか）で決め、届いていない所を gap-types の穴の形で出し、つなぐ案を付ける。
// 実行: npx tsx scripts/cost-link-plan.ts [--json=<file>]
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gapKeyOf, mergeGaps, type Gap } from "./lib/gap-types";
import { costLinkDecidedOf } from "./lib/cost-link-decided"; // 2026-12-01 作業員D（統括役の頼み）: 作らないと決め済みの物は穴に数えない（一覧は lib/cost-link-decided.ts・COST_LINKS は変えない）

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ROOT = join(__dirname, "..");
const src = (rel: string) => { const p = join(ROOT, rel); return existsSync(p) ? readFileSync(p, "utf8") : ""; };

/** 見張り（作り手）→ 届け先（読む側）の1本。reached は読む側のファイルに印の語があるか（決まった確かめ） */
export type CostLink = {
  id: string; monitor: string; monitorWhere: string; dest: "振り分け" | "試験の計画" | "統括" | "朝の1枚";
  destWhere: string; probe: RegExp; files: string[];
  /** 読む側の部品がこの作業ツリーにあるかの印（無ければ「この作業ツリーでは確かめられない」＝合わせの後に見る） */
  presence?: RegExp;
  /** 確かめる所をこの関数の中だけにする（朝の1枚の行など、同じファイルの別の所の語に当てない） */
  within?: string;
  /** 届いていない時のつなぐ案 */
  plan: string; measure: string; switchName: string; mark: string;
  /** お金の向き（品質と費用のどちらを先にするか）を決める所＝竹内さんの決めが要る */
  needsOwner: boolean; question?: string;
};
export const COST_LINKS: readonly CostLink[] = [
  { id: "spend_to_route", monitor: "今月の実際の使用額（llm_usage_logs・会社ごと）", monitorWhere: "app/lib/llm-budget-route-server.ts", dest: "振り分け", destWhere: "LLM_BUDGET_ROUTE（llm-alt-provider の budgetDecisionFor）", probe: /budgetDecisionFor/, files: ["app/lib/llm-alt-provider.ts"], plan: "（届いている）", measure: "—", switchName: "—", mark: "—", needsOwner: false },
  { id: "spend_to_scene", monitor: "今月の実際の使用額（予算の決め）", monitorWhere: "app/lib/llm-budget-route.ts", dest: "振り分け", destWhere: "PROVIDER_SCENE_TABLE（場面ごとの切り替え・予算で回っていない番だけ）", probe: /PROVIDER_SCENE_TABLE/, files: ["app/lib/provider-scene-route.ts", "app/lib/llm-alt-provider.ts"], presence: /PROVIDER_SCENE_TABLE/, plan: "（届いている・L の #670）", measure: "—", switchName: "—", mark: "—", needsOwner: false },
  { id: "exam_actual_to_gate", monitor: "晩ごとの試験の実際の費用（exam_cost_by_night・quality_daily exam_cost:*）", monitorWhere: "scripts/audit-exam-cost-daily.ts", dest: "試験の計画", destWhere: "試験の係の晩の上限の関所（exam-cost-gate.nightBudgetGate）", probe: /exam_cost/, files: ["scripts/lib/exam-cost-gate.ts", "scripts/exam-conductor.ts"],
    plan: "関所は依頼の見込み（plan.cost.usd）だけで数え、前の晩の実際の費用を見ない（11/21: 実際 約 $2 の晩を見込みで $19.80 と数えた例）。前の3晩の 実際÷見込み の比を見込みに掛けてから上限と比べる（比は 0.2〜1.5 に丸める・読めない時は今まで通り）",
    measure: "晩ごとの 見込み と 実際 の差（exam_cost:* と係の結果の usd）・関所で止めた組のうち実際なら入った組の数", switchName: "EXAM_GATE_ACTUAL_RATIO", mark: "（係のログ）gate:actual_ratio", needsOwner: false },
  { id: "forecast_to_route", monitor: "月の見込み（llm-route-plan・brain-health の月の見込み）", monitorWhere: "scripts/lib/llm-route-plan.ts", dest: "振り分け", destWhere: "LLM_BUDGET_ROUTE の線（CLAUDE_SWITCH_AT_USD・OpenAI の枠の 95%）", probe: /forecast|見込み/, files: ["app/lib/llm-budget-route.ts"], within: "export function budgetDecision",
    plan: "振り分けの線は今の使用額だけで決まり、月の見込み（このままだと月末に枠を超えるか）を見ない。見込みが枠を超える日が月末より前に来る時だけ、朝の1枚に「線を前に動かす案」を出す（線は自動では動かさない）",
    measure: "月末の実際の使用額と枠の差・枠を超えた日の有無", switchName: "BUDGET_FORECAST_ADVICE", mark: "（朝の1枚）budget:forecast_advice", needsOwner: true,
    question: "Claude の月の枠に月末より前に届きそうな時、線（OpenAI へ回し始める額）を早めに動かしてよいですか？（A: 見込みで自動に動かす／B: 朝の1枚に案だけ出して人が決める／C: 今まで通り線は固定）" },
  { id: "spend_to_conductor", monitor: "今月の使用額・番ごとの費用", monitorWhere: "app/lib/llm-budget-route-server.ts", dest: "統括", destWhere: "統括の判断（重点・確かめる順番・何層のブレインを回すか）", probe: /budget|llm_usage|費用の枠/, files: ["app/lib/conductor-brief.ts", "app/lib/conductor-intake.ts", "app/lib/conductor-focus.ts"],
    plan: "統括は費用を見ない（質を先にする今の決まりと合う）。つなぐなら「枠に近い日は2層目のブレインを回す番を絞る」等だが、質を落とす向きなので竹内さんの決め無しには作らない",
    measure: "—（決めの後に）", switchName: "（決めの後に）", mark: "—", needsOwner: true,
    question: "費用の枠に近い日に、統括が「ブレインの深い読み（2層目）を回す番」を絞って費用を抑えるのは、質より費用を先にする事になります。この向きは取りますか？（A: 取らない＝今まで通り質を先に／B: 枠の9割を超えた日だけ取る）" },
  { id: "exam_to_morning", monitor: "晩ごとの試験の費用", monitorWhere: "scripts/audit-exam-cost-daily.ts", dest: "朝の1枚", destWhere: "self-improve の費用の欄", probe: /exam_cost:/, files: ["scripts/self-improve.ts"], plan: "（届いている）", measure: "—", switchName: "—", mark: "—", needsOwner: false },
  // 2026-12-29 作業員W2（台帳 #2037・統括役の決め3）: 費用の記録と払い（DeepSeek の残高）の差の見張り → 朝の頁の1行（連携の地図 next.cost_record_watch）
  { id: "cost_watch_to_morning", monitor: "費用の記録と払い（DeepSeek の残高）の差（cost-watch/summary.json）", monitorWhere: "scripts/cost-record-watch.ts", dest: "朝の1枚", destWhere: "self-improve の費用の見張りの1行（costWatchSummaryLineOf）", probe: /costWatchSummaryLineOf/, files: ["scripts/self-improve.ts"], plan: "（届いている）", measure: "—", switchName: "—", mark: "—", needsOwner: false },
];

export function costLinkStatus(l: CostLink, read: (rel: string) => string = src): "届く" | "届かない" | "確かめられない" {
  if (l.presence && !l.files.some((f) => l.presence!.test(read(f)))) return "確かめられない";
  const part = (t: string) => { if (!l.within) return t; const i = t.indexOf(l.within); if (i < 0) return ""; const m = /\r?\n\}\r?\n/.exec(t.slice(i)); return t.slice(i, m ? i + m.index : undefined); }; // 関数の終わり（行頭の } ）まで
  return l.files.some((f) => l.probe.test(part(read(f)))) ? "届く" : "届かない";
}

if (require.main === module) {
  const now = new Date().toISOString();
  const rows = COST_LINKS.map((l) => ({ l, st: costLinkStatus(l), dec: costLinkDecidedOf(l.id) })).map((x) => ({ ...x, reached: x.st !== "届かない" || !!x.dec }));
  const gaps: Gap[] = mergeGaps(rows.filter((r) => !r.reached).map((r) => ({ source: "duty_coverage" as const, foundation: "cost", scene: null, station: null, cause: "material" as const, what: `${r.l.dest}に届かない: ${r.l.id}`, count: 1, convs: [], examIds: [], firstSeen: now, lastSeen: now, fixSwitch: r.l.switchName })));
  console.log("費用の④つなぎ（コードを読むだけ）:");
  for (const { l, st, reached, dec } of rows) console.log(`- ${dec && st === "届かない" ? `― 作らない（決め済み ${dec.decidedAt}・${dec.by}: ${dec.reason}）` : st === "届く" ? "✓ 届く" : st === "届かない" ? "✗ 届かない" : "？ この作業ツリーでは確かめられない（合わせの後に見る）"} ${l.monitor} → ${l.dest}（${l.destWhere}）${reached ? "" : `\n    案: ${l.plan}\n    物差し: ${l.measure}・名前の案: ${l.switchName}${l.needsOwner ? `\n    竹内さんの決めが要る: ${l.question}` : ""}`}`);
  console.log(`\n穴 ${gaps.length}（gap-types の形・source=duty_coverage・土台 cost）: ${gaps.map((g) => g.key).join(" ／ ")}`);
  const json = arg("json"); if (json) { writeFileSync(json, JSON.stringify({ builtAt: now, links: rows.map(({ l, reached }) => ({ ...l, probe: String(l.probe), reached })), gaps })); console.log(`書いた: ${json}`); }
}
