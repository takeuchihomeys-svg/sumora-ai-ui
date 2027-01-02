// app/lib/aix-set-ack.ts — 「AIX をセットした後のお礼・了承だけの番」を、ブレインの材料・2段・見積の書き換え・出口の守りに同じ見分けで渡す口（純関数＋スイッチ1本）
//
// 2027-01-02 統括役（台帳 #2307・設計知見 1bc0c0fa）。竹内さん 01/02:「AIX セットして、で、他に LINE 来ても返信してない部分とかっていうの分かってるんかな。…根本的に理解する必要がある。セットするっていう。」
// なぜ1本にまとめるか（本番 60日・余計な返信が出た番を1番ずつ読んだ結果）:
//   ① 決めは4回ある（10/21 2d0f33cf・11/25・12/09 d9dbb756・12/31 4caa9324）のに、見分けの網が部品ごとに別で、番によって外れていた
//      （2段の ackOnly は「確認させていただきます」付きのお礼・スタンプを外す・見積の書き換え estimate_to_reply は「費用を聞いていない」だけを見て、見積の約束の後の「お願いします」を返信にしていた）
//   ② 退役した決定 C（お礼に短く返信）の1文が、約束の材料の行の中にまだ残っている（STAFF_PROMISE_C_NOTE_FOLLOW は既定 off）
//   ③ 12/31 の決め「条件が揃っていない時も今ある条件で」が、もう on の ACK_PICKUP_SEARCH_NOW の線（条件そろい）に届いていない
// → 見分けは aix-set-turn.ts の1つ。試験の正解（scripts/lib/ack-set-gold.ts）も同じ物を使う＝本番と試験の基準がずれない
// 決めるのはブレイン（c6e35b5d）: 渡すのは材料の1行。出口では、ブレインが選んだ「約束を果たす AIX」を後ろの決まりが返信に書き換えないだけ（AIX を選ばせる書き換えはしない）
// スイッチ AIX_SET_ACK_TURN（既定 off・段階で読む）・印 material_marks.aix_set_ack（この番に来たら off でも1＝試験で当たる番だけを比べる）・aix_set_ack_line（1行を渡した字数）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { aixSetTurnOfMessages, type AixSetTurn, type SetPromiseKind } from "./aix-set-turn";

type Env = Record<string, string | undefined>;
export const aixSetAckOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_SET_ACK_TURN", env, STAGE_OFF);

/** 約束の種類ごとの、果たす AIX（画面のボタンの名前と鍵）。確認と見積の両方なら 物件確認した に御見積書を同封（aix-task-link と同じ） */
const LINE_AIX: Record<SetPromiseKind, string> = {
  check: "物件確認した（property_check_result・結果が揃ったら送る。内覧できるかの確認なら内覧調整 viewing_invite）",
  estimate: "見積書送る（estimate_sheet）",
  pickup: "物件ピックアップした（property_send・1件だけなら物件オススメ property_recommendation）",
};
const PROMISE_JA: Record<SetPromiseKind, string> = { check: "確認してご連絡する", estimate: "御見積書をお送りする", pickup: "物件をピックアップしてお送りする" };
/** 先に果たす順（確認 → 見積 → ピックアップ・resolveStaffPromiseAix の向き） */
const ORDER: readonly SetPromiseKind[] = ["check", "estimate", "pickup"];
/** ブレインが選んだら守る AIX（その約束を果たす物だけ。別の種類の AIX は今まで通りの決まりに任せる） */
const KEEP: Record<SetPromiseKind, RegExp> = {
  check: /^(?:property_check_result|acknowledge_check|viewing_invite)$/,
  estimate: /^(?:estimate_sheet|property_check_result)$/,
  pickup: /^(?:property_send|property_recommendation|property_search)$/,
};
/** 退役した決定 C の1文（override-demote の staffPromiseMaterialLine の中・10/21 2d0f33cf で改めた） */
const OLD_C_NOTE_RE = /（ただしピックアップの約束の直後のお礼・了承だけの番は、竹内さんの決定 C で返信＝物件の AIX はその後）/g;

/** 材料の1行（先頭の改行つき） */
export function aixSetAckLine(t: AixSetTurn): string {
  const ks = ORDER.filter((k) => t.promises.includes(k));
  if (!t.noReply || !ks.length) return "";
  const both = ks.includes("check") && ks.includes("estimate");
  const aix = both ? ["物件確認した（property_check_result・御見積書も一緒に）", ...ks.filter((k) => k === "pickup").map((k) => LINE_AIX[k])] : ks.map((k) => LINE_AIX[k]);
  return `\n\n【今の番（竹内さんの決め 10/21・12/09・12/31）: AIX をセットした後のお礼・了承だけ】こちらは直前の文で「${ks.map((k) => PROMISE_JA[k]).join("・")}」の約束をもう返してある。お客様の今の発言はお礼・了承だけ＝あとは約束を果たすだけ。`
    + "同じ約束をもう一度返す返信・短い受けの返信・足りない条件を聞く返信は書かない（不要な返信）。"
    + `この番の aix は ${aix.join(" → ")}${aix.length > 1 ? " の順で先の1つ" : ""}（turn_contract の依頼も route=aix・返信の下書きは作らない）。`
    + (ks.includes("pickup") ? "送れる候補がまだ無い・条件が全部は揃っていない（例: 間取りがまだ）時も、今ある条件で探して送る。" : "");
}

export type AixSetNow = {
  /** この番か（スイッチに関係なく） */ hit: boolean;
  /** この番で、スイッチも on */ on: boolean;
  /** on で、開いている約束に「探す」がある */ pickup: boolean;
  /** 材料の1行（on の時だけ・先頭の改行つき） */ line: string;
  /** 印（off でも aix_set_ack は立つ） */ marks: Record<string, number>;
  /** on で、その AIX がこの約束を果たす物か（後ろの決まりで返信に書き換えない） */ keeps: (aix: string | null | undefined) => boolean;
  /** on なら true・off なら渡した値のまま */ or: (v: boolean) => boolean;
  /** on で「探す」の約束なら true・それ以外は渡した値のまま */ pickupOr: (v: boolean) => boolean;
  /** on の時だけ、退役した決定 C の1文を外す */ clean: (s: string) => string;
  /** 守る AIX の番の出所を「約束を果たす AIX」（promise:*）として渡す＝依頼が約束だけの番を返信に戻す決まり（aix-follows-contract ④ promise_only）が当たらない。それ以外は渡した値のまま */ source: (aix: string | null | undefined, v: string | null | undefined) => string | null | undefined;
  /** 守る AIX の番なら書き換えの判定をしない（yes=false） */ guard: (aix: string | null | undefined, f: () => { yes: boolean; why: string }) => { yes: boolean; why: string };
};
/** brain-core から呼ぶ1つの口。失敗・申込以降・この番でない時は、今までと同じ値を返す形 */
export function aixSetNowOf(newestFirst: ReadonlyArray<{ sender: string; text: string | null }>, postApply: boolean, env?: Env): AixSetNow {
  let t: AixSetTurn | null = null, on = false;
  try { t = postApply ? null : aixSetTurnOfMessages(newestFirst); on = !!t?.noReply && aixSetAckOn(env); } catch { t = null; on = false; }
  const hit = !!t?.noReply, promises = t?.promises ?? [], line = on && t ? aixSetAckLine(t) : "";
  const keeps = (aix: string | null | undefined): boolean => on && promises.some((k) => KEEP[k].test(String(aix ?? "").trim()));
  return {
    hit, on, pickup: on && promises.includes("pickup"), line,
    marks: { ...(hit ? { aix_set_ack: 1 } : {}), ...(line ? { aix_set_ack_line: line.length } : {}) },
    keeps,
    or: (v) => on || v,
    pickupOr: (v) => (on && promises.includes("pickup")) || v,
    clean: (s) => (on ? s.replace(OLD_C_NOTE_RE, "") : s),
    source: (aix, v) => (keeps(aix) ? "promise:aix_set" : v),
    guard: (aix, f) => (keeps(aix) ? { yes: false, why: "AIX をセットした後のお礼・了承だけ（約束を果たす AIX のまま）" } : f()),
  };
}
