// app/lib/aix-catalog-boundary-notes.ts — AIX の一覧（catalogBlockForBrain）に足す「隣の AIX との境目」の決まった行（台帳 #688・竹内さん 11/25「ここ大切に」）
//
// 2026-12-12 作業員R1（統括役の頼み）: ブレインが AIX の種類ごとの「使う時・前提・隣の AIX との境目」を分かるように、静的な説明をここに置く（純関数・文字列だけ・DB/LLM なし）。
//   brain-core に行は足さない。catalogBlockForBrain（aix-catalog.ts）がスイッチ on の時だけ、各ボタンの行の下に1行ずつ足す。
//
// ■ 30日の本番（brain_decision_logs・ブレインもスタッフも AIX の番 120・同じ 81・違う 39）で隣の AIX と分かれた番を読んで、境目の欠けと結び付けた
//   ① 見積書送る → 物件確認した→物件あった 15番（110b3053・ea847738・72dd34a6 …）: 13番は 物件あった（御見積書同封）＝届けた中身は同じ御見積書。
//      2番は 物件なかった（見積る物件が無い＝結果はスタッフだけが知る）。一覧は結果のピッカーを1行にまとめ、物件あった が御見積書を同封する事が
//      ブレインに見えていなかった（PICKER_KNOW の staffOnly にだけ書いてあった）。→ N_CHECK_RESULT
//   ② 物件確認した／見積書送る → 物件ピックアップした 6番（8739fa57・37677382・fff5b6a3・3690ac6d・dbe2cf9c・af1911b6）:
//      前の確認＋見積の約束を 物件確認した（物件なかった・専任 を含む）で返した後に「ピックアップしてお送り」と約束した番で、古い確認・見積の約束を
//      果たそうとした。竹内さん 10/20（KB 29807264）: 確認と見積を送った後のピックアップの約束は次の一手が 物件ピックアップ。→ N_ESTIMATE・N_PICKUP
//      ※ この型の多くは約束の決め打ち（aix-task-link resolveStaffPromiseAix の PROMISE_ORDER_CHECK_FIRST・お礼だけの番）が AIX を決めていて、
//        材料だけでは変わらない（直すなら決め打ちの側・別の頼みで）。材料はブレインが自分で決める番（中身のある番）の境目。
//   ③ 内覧調整 → 待ち合わせ場所 4番（fff5b6a3・36bb96d9 …）: 候補日を幅（「13:00〜17:00でご案内可能です」）で出した後にお客様が
//      「13:00から可能でしょうか」「その時間帯でお願いいたします」と返した番。一覧の待ち合わせは「日時を選んだ・了承した」だけで、幅の中の時刻を
//      選んだ形が書かれていない。→ N_MEETING
//   見積書送る⇄物件確認した の「持ち込みの物件はどちらか」は竹内さん本人で割れる（9〜12月 持ち込み 見積だけ 68・確認＋見積 33／11〜12月は 6・9）。
//      竹内さんの決め（a092eb66 約束の中身で分ける・9de893ed 送った部屋は見積書）と ESTIMATE_CHECK_FIRST（off）が受け持つので、ここでは書かない。
//
// ■ 置き方: 書くのは隣の AIX との違い（事実の確かめ）だけ。「迷ったら AIX」「押す」は書かない（aix-catalog-map と同じ向き）。
// ■ スイッチ AIX_CATALOG_BOUNDARY_NOTES（段の表で読む・既定 off＝catalogBlockForBrain は1文字も変わらない）。
//   ⚠ on にするとブレインの一覧の文が変わる＝pct の間は会話ごとにキャッシュの前置きが2通り（BRAIN_AIX_CATALOG_MAP と同じ）。
// テスト: app/lib/__tests__/aix-catalog-boundary-notes.test.ts ／ 30日の当て: scripts/audit-aix-catalog-boundary-notes.ts
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

export function aixCatalogBoundaryNotesOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_CATALOG_BOUNDARY_NOTES", env);
}

/** 物件確認した の結果のピッカー（物件あった／なかった）の行に足す */
export const N_CHECK_RESULT =
  "物件あった は最大限割引の御見積書を同封して送る＝「募集状況の確認＋御見積書」の約束はこの1回で果たす（後から見積書送るを重ねない）。物件なかった・専任で返した物件は見積る物件が無い＝その物件の見積の約束は果たし済み";
/** 見積書送る の行に足す */
export const N_ESTIMATE =
  "見積の約束が残って見えても、その物件を 物件確認した（物件あった＝御見積書同封／物件なかった・専任）で返した後なら見積書送るは選ばない。その後に「ピックアップしてお送り」と約束していれば次は 物件ピックアップした（竹内さん 10/20・29807264）";
/** 物件ピックアップした の行に足す */
export const N_PICKUP =
  "前の確認・見積の約束を 物件確認した で返した後に「ピックアップしてお送り」と約束した番を果たすのは 物件ピックアップした（古い確認・見積の約束はもう果たした。同じ時に確認と探すを約束して結果をまだ返していない時は 物件確認した が先）";
/** 待ち合わせ場所 の行に足す */
export const N_MEETING =
  "候補日を幅（例「13:00〜17:00でご案内可能です」）で出した後に、お客様がその中の時刻（「13:00から可能でしょうか」）や「その時間帯でお願いします」と返したのも日時が決まった番＝待ち合わせ場所（別の日・時間を尋ねたのは内覧調整）";

/** ボタン（aixType）→ 足す行。property_check_result は結果のピッカーの行（RESULT_PICKERS の1行）に付ける */
export const AIX_CATALOG_BOUNDARY_NOTES: Readonly<Record<string, string>> = {
  property_check_result: N_CHECK_RESULT,
  estimate_sheet: N_ESTIMATE,
  property_send: N_PICKUP,
  meeting_place: N_MEETING,
};

/** そのボタンに足す行（off の時・行が無い時は ""） */
export function boundaryNoteFor(aixType: string, env?: Env): string {
  if (!aixCatalogBoundaryNotesOn(env)) return "";
  return AIX_CATALOG_BOUNDARY_NOTES[aixType] ?? "";
}

// ─── 30日の当てに使う読み（材料には使わない・scripts/audit-aix-catalog-boundary-notes.ts とテストだけ） ─────────────────
/** こちらの候補日が幅（13:00〜17:00）で、お客様の都合を聞く形か */
export function isRangeSlotOffer(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  return /\d{1,2}:\d{2}\s*[〜~～\-－]\s*\d{1,2}:\d{2}/.test(t) && /ご案内可能/.test(t) && /ご都合/.test(t);
}
/** お客様が幅の中の時刻・「その時間帯で」を選んだ形か（別の日・難しいは除く） */
export function isPickWithinOffer(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (/難しい|厳しい|別の日|他の日|ほかの日|以外|無理/.test(t)) return false;
  if (/その時間(帯)?で/.test(t)) return true;
  return /\d{1,2}(:\d{2}|時)(半)?(から|〜|~|で|に)/.test(t) && /お願い|可能でしょうか|大丈夫|伺|行けます|いけます/.test(t);
}
/** 確認（＋見積）の約束の文か */
export const CHECK_PROMISE_RE = /募集状況(の)?確認させて頂き|募集状況(の)?確認させていただき|確認(出来|でき)次第/;
/** 物件確認した の結果の文か */
export const CHECK_RESULT_RE = /確認させて(頂|いただ)きましたところ|現在募集中|募集に出ていない|専任(の)?(お部屋|物件)|御見積書同封|お見積書同封/;
/** 探す約束だけの文か（確認・見積の約束を含まない） */
export function isPickupOnlyPromise(text: string | null | undefined): boolean {
  const t = String(text ?? "");
  return /ピックアップ/.test(t) && /お送り|させて(頂|いただ)きます/.test(t) && !CHECK_PROMISE_RE.test(t) && !/見積/.test(t) && !CHECK_RESULT_RE.test(t);
}
/**
 * 最後のこちらの文が探す約束だけで、それより前の確認（＋見積）の約束がもう結果の文で返されているか（N_ESTIMATE・N_PICKUP が当たる番）。
 *   staffOldestFirst: こちらの文（手打ち・AIX の本文）を古い順に。最後の確認の約束より後に結果の文が無ければ false（結果がまだ＝物件確認した が先）
 */
export function pickupAfterCheckResult(staffOldestFirst: ReadonlyArray<string | null | undefined>): boolean {
  const xs = staffOldestFirst.map((s) => String(s ?? "")).filter((s) => s.trim() && !/^\[(画像|動画|スタンプ|ファイル)\]/.test(s.trim()));
  if (!xs.length || !isPickupOnlyPromise(xs[xs.length - 1])) return false;
  let lastPromise = -1;
  for (let i = 0; i < xs.length - 1; i++) if (CHECK_PROMISE_RE.test(xs[i]) && !CHECK_RESULT_RE.test(xs[i])) lastPromise = i;
  if (lastPromise < 0) return false;
  for (let i = lastPromise + 1; i < xs.length - 1; i++) if (CHECK_RESULT_RE.test(xs[i])) return true;
  return false;
}
