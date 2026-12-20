// app/lib/rent-mgmt-flag.ts — 家賃の上限が「管理費込み」か「家賃だけ」かを列 rent_max_includes_mgmt に持つ（純関数＋スイッチ・DB/ネット/LLM に触れない）
//   2026-12-11 作業員F（竹内さんの答え 12/11 16時台 Q5「区別する（列を足す）」・KB 8f6b32df・DDL は竹内さんの承認済み＝統括役が当てる）
//   列 property_customers.rent_max_includes_mgmt BOOLEAN（null＝言い方が無い＝今まで通り／true＝管理費込み／false＝家賃だけ・管理費は別）
//   本番 90日の実物（property_customers 164人）: 条件の文に「管理費込み・共益費込み」 preferences 2・other_requests 14・additional_conditions 5・フォームの原文 21。
//     「管理費別・家賃のみ」の言い方は 0（437人の全期間で 1）。条件ヒアリングのフォームの見出し自体が「②ご希望家賃（管理費込み）」。
//   書く口: 関所 gatePrefMapPath の入口（format・p4 の書き込み）で、新しく足された文字（preferences・other_requests）から読む。スイッチ RENT_MAX_MGMT_FLAG_STORE（既定 off）
//   読む側: property-brain judgeProperty の家賃の比べ。今は既に 家賃＋管理費 で上限と比べている（＝true と同じ）。
//     false（家賃だけ）の時だけ 家賃 で比べる。スイッチ RENT_MAX_MGMT_FLAG_READ（既定 off）。null・true は今まで通り
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const rentMgmtFlagStoreOn = (env?: Env) => stagedOnGlobal("RENT_MAX_MGMT_FLAG_STORE", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）
export const rentMgmtFlagReadOn = (env?: Env) => stagedOnGlobal("RENT_MAX_MGMT_FLAG_READ", env);

export const RENT_MGMT_COLUMN = "rent_max_includes_mgmt";

const MGMT = "(?:管理費|共益費)";
// 込み: 「管理費込み」「共益費込」「管理費・共益費込み」「管理費共益費込み」「家賃+管理費込み」「家賃•共益•管理費込み」「管理費込み込み」
const INCL_RE = new RegExp(`${MGMT}(?:[・•、/]?(?:管理費|共益費|共益))*\\s*(?:込|含む|含め|含んで)`);
// 別: 「管理費別」「管理費は別」「管理費を含まない」「管理費抜き」「管理費除く」「家賃のみで〇万」「家賃だけで〇万」
const EXCL_RE = new RegExp(`${MGMT}\\s*(?:は|を)?\\s*(?:別|含まない|含まず|含めない|含めず|抜き|除く|除いて)|家賃(?:のみ|だけ)(?:で|は)?\\s*[0-9.]+\\s*(?:万|円)`);
/** 家賃以外の額の節（初期費用・敷礼・見積・収入）は見ない */
const NOT_RENT_RE = /初期費用|敷金|礼金|仲介手数料|見積|年収|月収|給料|貯金|駐車場代/;

function clauses(text: string): string[] {
  return text.normalize("NFKC").split(/[、,。\n]|・(?!(?:管理費|共益費?)(?:[・•]?(?:管理費|共益費?))*\s*込)/).map((x) => x.trim()).filter(Boolean);
}

/** 文から家賃の上限の言い方を読む（純関数）。true＝管理費込み・false＝家賃だけ・null＝言い方が無い／両方ある */
export function rentMgmtFlagFromText(text: string | null | undefined): { value: boolean; quote: string } | null {
  let inc: string | null = null, exc: string | null = null;
  for (const c of clauses(String(text ?? ""))) {
    if (NOT_RENT_RE.test(c)) continue;
    if (EXCL_RE.test(c)) exc = exc ?? c;
    else if (INCL_RE.test(c)) inc = inc ?? c;
  }
  if (inc && exc) return null;
  if (inc) return { value: true, quote: inc };
  if (exc) return { value: false, quote: exc };
  return null;
}

/** 関所の入口から1行で呼ぶ: on の時、新しく足された文字（preferences・other_requests）から列を足した写しを返す。書き込みが列を持つ時は触らない */
export function withRentMgmtFlagFill(
  conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined,
  addedText: (prev: unknown, next: unknown) => string, o: { convId?: string | null; writer?: string; env?: Env } = {},
): Record<string, unknown> {
  if (!rentMgmtFlagStoreOn(o.env)) return conds;
  if (RENT_MGMT_COLUMN in conds) return conds;
  const added = (["preferences", "other_requests"] as const).filter((f) => f in conds).map((f) => addedText(current?.[f], conds[f])).filter(Boolean).join("・");
  if (!added) return conds;
  const r = rentMgmtFlagFromText(added);
  if (!r || current?.[RENT_MGMT_COLUMN] === r.value) return conds;
  console.log(JSON.stringify({ tag: "condition:rent-mgmt-flag", convId: o.convId ?? null, writer: o.writer ?? null, value: r.value }));
  return { ...conds, [RENT_MGMT_COLUMN]: r.value };
}

/** 読む側（純関数）: 上限と比べる家賃。false（家賃だけ）かつ on の時だけ家賃、それ以外は家賃＋管理費（今まで通り） */
export function rentForMaxCompare(rentYen: number, adminFeeYen: number | null, includesMgmt: boolean | null | undefined, on: boolean): number {
  if (on && includesMgmt === false) return rentYen;
  return rentYen + (adminFeeYen ?? 0);
}

/** 採点の口が顧客の行を読む時に足す列（読む口が on の時だけ・列が無い DB でも off なら今の select のまま） */
export function rentMgmtExtraColumns(env?: Env): string { return rentMgmtFlagReadOn(env) ? ", rent_max_includes_mgmt" : ""; }
