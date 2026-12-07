// app/lib/implicit-move-back.ts — 申込から取りやめ・審査落ちで探し直しに戻った会話で「戻す」の記録が無い時の、戻した時刻（純関数・台帳 #882・まだ shadow の数えだけが読む）
//
// 2026-11-29 作業員A（竹内さんの決定 11/29・KB b12dfc4b P1）:
//   申込（申込へ・本人確認書類・記入済みフォーム）の後に探し直しに戻った会話で、status_manual_back_at・deepseek_cutoff_at の「戻す」の記録が無い時は、
//   自動で戻した扱いにする。戻した時刻＝「キャンセルの文の時刻」と「状態が探し直しに戻った時刻」の早い方。その後の会話を対象に戻し、申込中の部分は今まで通り読まない。
//   既定 off・段階で読む・まず shadow（戻すはずの会話と時刻を記録だけ＝scripts/audit-implicit-move-back.ts）で目で確かめてから on。
//   実物（#882 ①）: 331b0338（8/23 申込へ＋本人確認書類 → 8/31 17:44 お客様「今回は辞退させていただきます」→ 19:52 スタッフ「お部屋のお申込みキャンセルさせていただきます」・今は内覧）
//              8b260f7e（7/17 申込へ・その後の取りやめの文も段階の記録も無い・今は内覧）。65c2df5b は申込の記録が無く、申込の線が null の訳は別（2番手の申込中）＝この形ではない
// ⚠ ここは時刻を決めるだけ。申込中の部分（申込の記録〜戻した時刻）は今まで通り DeepSeek に渡さない＝線（deepseekSafeCutoff の戻り値）を戻した時刻にするのは呼ぶ側（on の後）。

/** 探し直しの段（申込の前の段） */
export const BROWSE_STATUSES = new Set(["first_reply", "hearing", "proposing", "property_recommendation", "availability_check", "viewing"]);
/** 申込を取りやめた文（スタッフの確かめ・お客様の辞退）。審査落ちの知らせも含める */
export const CANCEL_TEXT_RE = /(?:お申込み?|お申し込み|申込|申し込み)[^。\n]{0,10}(?:キャンセル|取り下げ|取下げ|取りやめ|取り止め)|(?:今回は|今回の(?:お申込み?|申込))[^。\n]{0,10}(?:辞退|キャンセル|見送)|審査[^。\n]{0,8}(?:否決|通過(?:でき|出来)(?:ず|ませんでした)|落ち|通らなかった)/;

/**
 * 2026-11-29 夜 作業員A（shadow の本文の読みで見つけた誤り・統括役の頼み）: 取りやめを確かめる約束（217a4b44 8/31「明日お申込みやキャンセル可能か含め確認させていただきます」）は
 *   取りやめではない＝同じ文に「可能か・できるか・確認させて／いたし／します」がある時は外す（文ごとに見る）
 */
export const CANCEL_CHECK_RE = /(?:可能|でき|出来)(?:る)?か|確認(?:させて|いたし|致し|します|して)|お調べ|問い?合わせ/;
export function isCancelText(text: string | null | undefined): boolean {
  const sentences = String(text ?? "").normalize("NFKC").split(/(?<=[。！!？?\n])/);
  return sentences.some((s) => CANCEL_TEXT_RE.test(s) && !CANCEL_CHECK_RE.test(s));
}

export type MoveBackInput = {
  status: string | null | undefined;
  isPostApply?: boolean | null;
  statusManualBackAt?: string | null;
  deepseekCutoffAt?: string | null;
  /** 申込の記録（申込へ・本人確認書類・記入済みフォーム）の最後の時刻（無ければ null） */
  applicationAt: string | null;
  /** 会話の通（時刻・送り手・文） */
  messages: ReadonlyArray<{ at: string; sender: string; text: string | null }>;
  /** 段階の記録（conversation_stage_history の changed_at・to_status） */
  stageHistory: ReadonlyArray<{ at: string; toStatus: string | null }>;
};
export type MoveBack = { backAt: string; basis: "cancel_text"; cancelAt: string | null; /** 参考（根拠にしない） */ stageAt: string | null } | null;

const ms = (s: string | null | undefined) => { const t = Date.parse(String(s ?? "")); return Number.isFinite(t) ? t : null; };

/**
 * 戻した時刻（純関数）。当てる時: 申込の記録があり・今の段が探し直しの段・スタッフの印（is_post_apply）が無く・戻すの記録が申込の記録より後に無い。
 * 申込の記録より後の最初の「取りやめの文」の時刻（11/29 夜 竹内さん: 根拠は取りやめの文だけ・段階の記録は参考）。無い時は null（推測で時刻を作らない＝8b260f7e は戻さない）。
 */
export function implicitMoveBackAt(i: MoveBackInput): MoveBack {
  const app = ms(i.applicationAt);
  if (app === null || i.isPostApply === true || !BROWSE_STATUSES.has(String(i.status ?? "").trim())) return null;
  const backs = [ms(i.statusManualBackAt), ms(i.deepseekCutoffAt)].filter((x): x is number => x !== null);
  if (backs.some((b) => b > app)) return null; // もう戻しの記録がある
  const cancel = [...i.messages].filter((m) => { const t = ms(m.at); return t !== null && t > app && isCancelText(m.text); })
    .sort((a, b) => ms(a.at)! - ms(b.at)!)[0];
  // 段階の記録は shadow の参考に出すだけ（根拠にしない）
  const stage = [...i.stageHistory].filter((h) => { const t = ms(h.at); return t !== null && t > app && BROWSE_STATUSES.has(String(h.toStatus ?? "")); })
    .sort((a, b) => ms(a.at)! - ms(b.at)!)[0];
  // 2026-11-30 作業員A（竹内さんの答え 11/29 夜 AskUserQuestion）: 根拠は「取りやめの文だけ」。状態の変化だけでは戻さない
  //   （shadow の本文の読みで、申込・契約の中なのに status が proposing のままの会話＝84b560f4・c024b7b9 があった＝状態の時刻を根拠にすると誤って戻す）
  if (!cancel) return null;
  return { backAt: new Date(ms(cancel.at)!).toISOString(), basis: "cancel_text", cancelAt: cancel.at, stageAt: stage?.at ?? null };
}
