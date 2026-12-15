// app/lib/pickup-card-warn.ts — AIX ツールの物件カードの「送付済み」「NG: 理由」の札（純関数・保存済みの判定だけ・LLM なし）
// 2026-12-16 作業員W4（竹内さん「その順でおけ」・KB ad4efacc 案3）: カードを開かなくても、送ってはいけない・送り直しになる物件が分かるように。
//   送付済み＝この行が送信済み、またはこのお客様に同じ部屋（建物名＋号室の完全一致・sent-room-match）を別の回で届けた（pickup-review-order.sentBeforeIds と同じ線）。
//   NG＝保存済みの理由コードのうちお客様の NG 条件に当たる物（property-brain.ngHitCodes・AD の低さは入れない）を日本語で2つまで
import { ngHitCodes, reasonJa } from "./property-brain";

export type PickupCardWarn = { sent: boolean; ng: string[]; ngMore: number };

export function pickupCardWarn(
  it: { id: number; status: string; reason_codes?: ReadonlyArray<string> | null },
  sentBefore: ReadonlySet<number>,
  maxNg = 2,
): PickupCardWarn {
  const sent = it.status === "sent" || sentBefore.has(it.id);
  const labels: string[] = [];
  for (const c of ngHitCodes(it.reason_codes ?? null)) {
    const j = reasonJa(c);
    if (j && !labels.includes(j)) labels.push(j);
  }
  return { sent, ng: labels.slice(0, maxNg), ngMore: Math.max(0, labels.length - maxNg) };
}

/** 1件を物件オススメで送る前の確かめの文（誤送信防止）。送付済み・NG はその旨を足す */
export function singleRecommendConfirm(name: string, warn: PickupCardWarn): string {
  const lines = [`「${name}」の1件だけを AIX【物件オススメ】で送る画面に進みます。`];
  if (warn.sent) lines.push("⚠ このお客様に送付済みの部屋です。");
  if (warn.ng.length) lines.push(`⚠ NG 条件: ${warn.ng.join("・")}${warn.ngMore ? ` ほか${warn.ngMore}件` : ""}`);
  lines.push("進みますか？（トーク画面の AIX で中身を確かめてから送ります）");
  return lines.join("\n");
}
