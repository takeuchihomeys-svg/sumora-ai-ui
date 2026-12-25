// scripts/lib/flow-ledger-sync.ts — 改善の流れの点検の赤い行を、台帳 work_items の行にして取りこぼさない（純関数・LLM なし）
//
// 2026-12-23 竹内さん「整ってない部分の土台とかがあれば、見つかったらそこもちゃんと整えるようにしていく…足りていない部分があったら、もう全部やっていける形が理想」
//   （KB ec8cb2ad 止まりを見逃さない・c6a9eb08 作業の完了はマスト）。
//   点検が赤を出しても、報告に1行出るだけでは、読んだ人が手を付けなければ流れて消える（12/14〜22 の朝の報告が走っていなかった9日間と同じ形）。
//   赤い行は台帳に1行（題は毎朝の自己改善と同じ「改善の流れの詰まり: <行の名>」・stage todo・優先0・完了の条件＝その行の must）を作り、
//   見回りが手の空いた作業員へ渡す。緑に戻った時だけ done にして閉じる（作業員が「直した」と言っただけでは閉じない＝点検が緑になった事が完了の証拠）。
//   赤のままの行には触れない（更新の時刻が動くと、投げ出しの見張り（16行目）が「動いている」と取り違える。理由の更新は毎朝の自己改善がする）。
//   正本の行の名を変えた・行を消した時の古い題の行は、黙って残さず dropped（理由つき）で閉じる。
import { flowLedgerTitle, type FlowResult } from "./improve-flow-bottlenecks";

export const FLOW_LEDGER_PREFIX = "改善の流れの詰まり: ";
const CLOSED = new Set(["on", "done", "dropped"]);

export type FlowLedgerRow = { id: number; title: string; stage: string };
export type FlowLedgerCreate = { flowId: string; title: string; must: string; next: string; why: string };
export type FlowLedgerClose = { ledgerId: number; flowId: string | null; why: string; stage: "done" | "dropped" };
/** 赤で、数を作る作業の行（FlowResult.ledgerItem）が開いている＝新しく作らずその行に結んだ（12/24 W2 #1648・書かない＝その行の更新の時刻を動かさない） */
export type FlowLedgerLink = { flowId: string; ledgerId: number };

/**
 * results は judgeFlow の全行（正本の行は毎回全部出る）。
 *   赤で台帳に開いた行が無い → 作る ／ 緑で開いた行がある → done で閉じる ／ ？（読めなかった）・赤で開いた行がある → 触れない
 *   開いた行の題が今の正本のどの行にも当たらない（行の名を変えた・消した）→ dropped で閉じる
 *   一度閉じた後にまた赤になれば、新しい行を作る（同じ詰まりの再発が台帳に見える）。
 */
/** 12/24 W2（#1648）: ledger には、題が流れの点検の物に加えて、赤い行の ledgerItem の行（題は何でも）も入れてよい。ledgerItem の行が開いていれば作らずに結ぶ（linked）・
 *  閉じている（on・done・dropped）か ledger に無い（読めなかった・消えた）時は、今まで通り流れの点検の台帳の行を作る（取りこぼさない） */
export function planFlowLedger(results: ReadonlyArray<FlowResult>, ledger: ReadonlyArray<FlowLedgerRow>, mustOf: (flowId: string) => string): { create: FlowLedgerCreate[]; close: FlowLedgerClose[]; linked: FlowLedgerLink[] } {
  const byId = new Map(ledger.map((row) => [row.id, row] as const));
  const byTitle = new Map(results.map((r) => [flowLedgerTitle(r), r] as const));
  const open = new Map<string, FlowLedgerRow[]>();
  const close: FlowLedgerClose[] = [];
  for (const row of ledger) {
    if (!row.title.startsWith(FLOW_LEDGER_PREFIX) || CLOSED.has(row.stage)) continue;
    const r = byTitle.get(row.title);
    if (!r) { close.push({ ledgerId: row.id, flowId: null, why: "正本（scripts/lib/improve-flow-bottlenecks.ts）にこの題の行がもう無い（行の名を変えたか消した）＝今の題の行で見る", stage: "dropped" }); continue; }
    open.set(r.id, [...(open.get(r.id) ?? []), row]);
  }
  const create: FlowLedgerCreate[] = [];
  const linked: FlowLedgerLink[] = [];
  for (const r of results) {
    const rows = open.get(r.id) ?? [];
    if (r.state === "bad" && !rows.length) {
      const item = r.ledgerItem != null ? byId.get(r.ledgerItem) : undefined;
      if (item && !CLOSED.has(item.stage)) linked.push({ flowId: r.id, ledgerId: item.id });
      else create.push({ flowId: r.id, title: flowLedgerTitle(r), must: mustOf(r.id), next: r.next, why: r.why });
    }
    if (r.state === "ok") for (const row of rows) close.push({ ledgerId: row.id, flowId: r.id, why: r.why, stage: "done" });
  }
  return { create, close, linked };
}
