// app/lib/customer-merged.ts — 写しのお客様の行（同じ LINE の人の重複の行）の印（作業員D・2026-12-09・竹内さんの決め 12/09 案(2)）
//
// 竹内さんの決め: 重複している行は、送った物件・会話などを本物の行に寄せ、写しの行は印を付けて残す（消さない）。
// 印は既存の列で付ける（新しい列なし・DDL なし）:
//   - status = "merged"（status は自由な字の列・制約なし）
//   - property_memo の先頭に「写し: 本物 <id> に寄せた（…）」の1行（どの行に寄せたかを残す）
// 読む側: 一覧（property-customers の一覧）・自動の物件検索（auto-search-plan / auto-search-schedule の EXCLUDED_STATUS）・
//   同じ LINE の人の行を探す所（sync-from-screening・auto-customer-from-sent・aix-action-items）は印の行を外す。
//   なぜ: 写しの行は作った時刻が本物より数ミリ秒古い物があり（a19e2aed・f379adf3）、「古い方」を選ぶ所が写しを選んでいた。
//   自動の物件検索は写しの行も毎回積んでいた（f379adf3 が 12/06〜12/08 の命令に入っていた）。
export const MERGED_STATUS = "merged";
export const MERGED_MEMO_HEAD = "写し: 本物 ";
export const isMergedStatus = (s: unknown) => s === MERGED_STATUS;
/** supabase の .or() に渡す「印の無い行」（status が空の行も残す。.neq だけだと空の行も外れる） */
export const NOT_MERGED_OR = `status.is.null,status.neq.${MERGED_STATUS}`;
/** property_memo の先頭に足す1行（同じ行が既にあれば足さない） */
export function withMergedMemo(memo: string | null | undefined, realId: string, why: string): string {
  const line = `${MERGED_MEMO_HEAD}${realId} に寄せた（${why}）`;
  const cur = String(memo ?? "");
  if (cur.split(/\r?\n/).some((l) => l.startsWith(MERGED_MEMO_HEAD))) return cur;
  return cur.trim() ? `${line}\n${cur}` : line;
}
/** 写しの行の寄せ先（memo の1行から・無ければ null） */
export function mergedIntoOf(memo: string | null | undefined): string | null {
  const l = String(memo ?? "").split(/\r?\n/).find((x) => x.startsWith(MERGED_MEMO_HEAD));
  const m = l?.match(/^写し: 本物 ([0-9a-f-]{36})/);
  return m ? m[1] : null;
}
