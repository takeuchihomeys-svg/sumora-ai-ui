// app/lib/route-brought-check.ts — 申込までの地図: お客様が送ってきた物件の確認をこちらが約束して、結果がまだの番は 分かれ道「他社物件の持ち込み」を開く（#657・2026-11-30 作業員A）
//
// 統括役の決め 11/30（#657 の追い・試験の q452・q453）: 初回の挨拶の中で「お送り頂きました物件の募集状況確認させて頂きます」と約束し、
//   お客様は「よろしくお願いします」だけ返した番。分かれ道は今の番の型が brought_property の時だけ開くので、地図は ヒアリング と読み、
//   次の一手を「条件がそろったらピックアップ」と出していた（ブレインの一手は正解の 物件確認した だった＝地図の材料だけが外れていた）。
//   開く線（決まった計算・作らない側に倒す）:
//     ① 今の番より前の24時間に、お客様が物件を送ってきた（URL・物件名・画像の通＝check-promise-flow と同じ網）
//     ② 今の番の直前のこちらの通が 確認の約束（aix-usage-context.oursKindOf・v4＝挨拶の中の約束も数える）
//     ③ その約束より後に AIX【物件確認した】がまだ無い
//     ④ 分かれ道がまだ開いていない番だけ（他の分かれ道を上書きしない）
//   BROUGHT_CHECK_PENDING_BRANCH（段階で読む・既定 off）・印 material_marks.brought_check_pending。off の時は同じ物を返す（1文字も変わらない）。サーバーだけで読む
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { buildApplyRouteBrainText, ROUTE_BRANCHES, type ApplyRouteLocation } from "./apply-route-map";
import { BROUGHT_RE } from "./check-promise-flow";
import { oursKindOf } from "./aix-usage-context";

type Env = Record<string, string | undefined>;
export function broughtCheckPendingBranchOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("BROUGHT_CHECK_PENDING_BRANCH", env, STAGE_OFF);
}

type Msg = { sender: string; text: string | null; created_at: string };
/** 確認の約束が開いているか（純関数）。newestFirst＝会話（新しい順）・aix＝AIX の記録 */
export function broughtCheckPendingOf(newestFirst: ReadonlyArray<Msg>, aix: ReadonlyArray<{ aix_type: string | null; created_at: string }>): boolean {
  let i = 0; while (i < newestFirst.length && newestFirst[i].sender === "customer") i++;
  if (i === 0 || i >= newestFirst.length) return false; // 今のお客様の番が無い・こちらの通が無い
  const turnAt = Date.parse(newestFirst[i - 1].created_at);
  const ours = newestFirst[i];
  if (oursKindOf(ours.text) !== "確認の約束") return false;
  const oursAt = Date.parse(ours.created_at);
  const brought = newestFirst.slice(i + 1).some((m) => m.sender === "customer" && turnAt - Date.parse(m.created_at) <= 864e5 && BROUGHT_RE.test(String(m.text ?? "")));
  if (!brought) return false;
  return !aix.some((a) => a.aix_type === "property_check_result" && Date.parse(a.created_at) > oursAt);
}

/** 地図の位置に分かれ道を開く（on で開く時だけ変える・off／開いている分かれ道があれば同じ物） */
export function withBroughtCheckPending(ar: { text: string; loc: ApplyRouteLocation | null }, o: { on: boolean; pending: boolean }): { text: string; loc: ApplyRouteLocation | null; changed: boolean } {
  if (!o.on || !o.pending || !ar.loc || ar.loc.branch) return { ...ar, changed: false };
  const br = ROUTE_BRANCHES.brought_property;
  const loc: ApplyRouteLocation = { ...ar.loc, branch: br.id, next: br.next, wayBack: br.wayBack, aim: br.aim, evidence: [...ar.loc.evidence, "持ち込みの物件の確認を約束・結果はまだ"] };
  return { text: buildApplyRouteBrainText(loc), loc, changed: true };
}
