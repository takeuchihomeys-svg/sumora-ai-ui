// app/lib/aix-family.ts — AIX の系統（どの族の AIX か）の名前を1か所に（純関数・台帳 #313 の②「記録の型を見張り・物差し・試験で同じ名前に」）
//
// 2026-11-22 作業員K2（統括役の頼み・竹内さん 11/13「AIX の種類などの記録も、土台を作って細かい部分は細分化して強化する」）。
//   同じ「AIX の系統」を、3か所が別々の名前・別々の線で持っていた:
//     見張り   line-watch-judge.aixContentFamily … 物件（送る・オススメ・探す・ピックアップ・全力サポート）／確認（物件確認した・確認した・保証会社）／費用（見積書・費用の説明）／内覧（内覧・待ち合わせ）／電話／他はそのまま
//     物差し   scripts/lib/prod-yardstick-db.aixFamily … 確認／見積（← 費用）／物件（全力サポートは入れない＝サポート）／内覧／申込／サポート／保証会社はそのまま
//     試験     scripts/lib/brain-exam-score.aixFamily … 物件（4種）／acknowledge_check は property_check_result／他（見積書も）はそのまま
//   同じ番を、見張りは「当たり」・物差しは「外れ」と数える所があった（全力サポート・保証会社・見積の名前）。
// 決め: 見張りの系統（2026-10-13 v7・竹内さんの番を読んで決めた線）を元にし、物差しにだけあった 申込 を足す。名前は 物件／確認／費用／内覧／電話／申込。
//   既定はどこも今まで通り（AIX_FAMILY_ONE=on の時だけ、物差しもこの関数で数える）。見張りの系統の種類にはこの関数も同じ答えを返す（テストで固定）。
//   試験の採点（brain-exam-score.aixFamily）は正解の文字（AIX:物件・AIX:property_check_result）と照らす鍵なので変えない（名前を変えると正解と合わなくなる）。
// 2026-12-31 作業員W1（台帳 #2149・統括役の OK 案 甲・書面は台帳の行）: 家に入らない種類を「家」か「訳つきの名簿」のどちらかにした（版 f2）。
//   内覧挨拶 greeting_viewing → 内覧（中身が内覧 6c38daca・fca29a19・ブレインが選べ場面は待ち合わせ場所と同じ・毎日の first_move／aix_edit は前から内覧）
//   電話の後のまとめ phone_followup → 電話（本番の番 0）／条件ヒアリング・追客は名簿 AIX_FAMILY_OUTSIDE（訳つき・種類のまま返す）
//   図録 AIX_CATALOG と aix-pickers の種類は全部「家か名簿」の一方（試験で固定・新しいボタンは試験が止める）。
//   見張りの aixContentFamily（判定の層）は変えない＝内覧挨拶だけ見張りと答えが違う（見張りの判定では 30日でブレインの内覧挨拶 0・aix-content-gate はこの種類を出さない）。
//   毎日の数 growth:aix_fresh:内覧 は f2 から内覧挨拶を含む（数え方の変わり・質の変わりではない）。種類の行 growth:aix_fresh:greeting_viewing は AIX_FAMILY_MOVED で続ける。
// テスト: app/lib/__tests__/aix-family.test.ts
type Env = Record<string, string | undefined>;
export function aixFamilyOneOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 2026-11-29 作業員L（統括役の決め・「印が無い」の仕分け 1・記録だけ）: 既定 on（=off で止まる）
  return String(env.AIX_FAMILY_ONE ?? "").trim().toLowerCase() !== "off";
}
export const AIX_FAMILIES = ["物件", "確認", "費用", "内覧", "電話", "申込"] as const;
/** AIX の種類（"ボタン" か "ボタン/ピッカー"）→ 系統。系統に入らない物は種類のまま */
export function aixFamilyOf(keyOrAix: string | null | undefined): string {
  const a = String(keyOrAix ?? "").split("/")[0].trim();
  if (/^property_(?:send|recommendation|search|pickup)$/.test(a) || a === "zenryoku_support" || a === "new_arrival") return "物件";
  if (a === "property_check_result" || a === "acknowledge_check" || a === "guarantor_info") return "確認";
  if (a === "estimate_sheet" || a === "cost_breakdown" || a === "cost_explain") return "費用";
  if (a === "meeting_place" || a === "viewing_invite" || a === "greeting_viewing") return "内覧";
  if (a === "phone_call" || a === "phone_followup") return "電話";
  if (a === "application_push" || a === "application_form") return "申込";
  return a;
}

/** 家の版（f2＝2026-12-31 #2149: 内覧挨拶→内覧・電話の後のまとめ→電話・条件ヒアリングと追客は名簿） */
export const AIX_FAMILY_V = "f2-2026-12-31";
/** 家に入れない種類と訳（aixFamilyOf は種類のまま返す）。足す時は訳を書く（空の訳は試験が止める） */
export const AIX_FAMILY_OUTSIDE: Readonly<Record<string, string>> = {
  condition_hearing: "条件をそろえる前の一手。物件の家に入れると、条件がそろう前のピックアップ（0f158fe3）の外れが家の当たりに消える（毎日の aix_miss:pair:条件ヒアリング→物件ピックアップ_30d が見る分かれ目）。新しい家にしても名前が変わるだけで数は同じ",
  followup_revive: "中身がピッカーで別の家に分かれる（申込の書類の催促＝申込／探し続けるかの声かけ＝物件・物件の追客は物件の側のボタン 7ea3753e）。押した記録と表の種類はボタンだけでピッカーを持たず、ボタンで家を決められない",
};
/** f2 で家に移した種類（前は種類のまま数えていた）→ 移した先の家。毎日の数の種類の行を切らないために、家の行と一緒に種類の行も数える（aixFreshKeysOf） */
export const AIX_FAMILY_MOVED: Readonly<Record<string, string>> = { greeting_viewing: "内覧", phone_followup: "電話" };

export type AixFamilyPlace = "家" | "名簿" | "穴";
const buttonOf = (keyOrAix: string | null | undefined) => String(keyOrAix ?? "").split("/")[0].trim();
const own = (o: Readonly<Record<string, string>>, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/** 種類の置き場（家／名簿／穴）。空は null（種類の記録の抜け＝家の話と別に数える） */
export function aixFamilyPlaceOf(keyOrAix: string | null | undefined): AixFamilyPlace | null {
  const a = buttonOf(keyOrAix);
  if (!a) return null;
  if ((AIX_FAMILIES as readonly string[]).includes(aixFamilyOf(a))) return "家";
  return own(AIX_FAMILY_OUTSIDE, a) ? "名簿" : "穴";
}
/** 押した AIX の数えの行（家の行・f2 で家に移した種類は種類の行も＝毎日の数の名前を切らない） */
export function aixFreshKeysOf(keyOrAix: string | null | undefined): string[] {
  const a = buttonOf(keyOrAix);
  const fam = aixFamilyOf(a);
  return own(AIX_FAMILY_MOVED, a) && fam !== a ? [fam, a] : [fam];
}
export type AixFamilyGap = { v: string; n: number; family: number; listed: number; gap: number; empty: number; gapKinds: Record<string, number>; listedKinds: Record<string, number> };
/** 種類の並び（押した AIX など）の家の穴の数（純関数・本文なし）。穴＝家にも名簿にも無い種類 */
export function aixFamilyGapOf(kinds: ReadonlyArray<string | null | undefined>): AixFamilyGap {
  const out: AixFamilyGap = { v: AIX_FAMILY_V, n: 0, family: 0, listed: 0, gap: 0, empty: 0, gapKinds: {}, listedKinds: {} };
  for (const k of kinds) {
    out.n++;
    const p = aixFamilyPlaceOf(k);
    const a = buttonOf(k);
    if (p === null) out.empty++;
    else if (p === "家") out.family++;
    else if (p === "名簿") { out.listed++; out.listedKinds[a] = (out.listedKinds[a] ?? 0) + 1; }
    else { out.gap++; out.gapKinds[a] = (out.gapKinds[a] ?? 0) + 1; }
  }
  return out;
}
