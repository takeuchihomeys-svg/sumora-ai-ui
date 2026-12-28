// app/lib/watch-money-same.ts — 見張りの物差し V2f: 金額の食い違いを「値」と「会話」で比べ直す（純関数・DB/LLM なし）
//   2026-12-28 統括役: on は見張りの判定（line-watch-judge の money の食い違い）を変える＝90% の数（reply_match_28d）が動く。前の「記録だけ」は誤り（台帳 #1575）
//
// 2026-12-24 作業員W2（統括役の頼み・KB 246945a7「本物の外れの型の『事実』7番と『答える中身』6番を根本で束ねて直す」）:
//   12/02〜19 の本物の外れ 13番を1番ずつ本番 DB で読んだ（line_watch_turns・messages・brain_decision_logs）。
//   そのうち3番（19892 51bdf318 12/04・23012 c5cda84c 12/12・24051 d3f3003e 12/16）は、こちらの一手がスタッフと同じ（3番ともピックアップの約束・
//   似ている度 0.62／0.21／0.88）なのに、金額の語の形が違うだけで「事実（金額）の食い違い＝different」に数えられていた:
//     ① 単位の書き方だけ違う: 下書き「13万以内」・スタッフ「13万円まで」→ 語の集まりでは「13万」と「13万円」が別の物（edit-diff の tokenSet は文字のまま）
//     ② 下書きだけがお客様の言った額も言う: 下書き「家賃10万円〜11万円」（お客様「10万円〜11万円程度」）・スタッフ「家賃11万円以内」
//        下書き「13万以内…12万以内で〜は限りがありますが」（お客様「12万位内は厳しいですか… 13万とかでも」）・スタッフ「13万円まで上げ」
//     ③ スタッフが幅の言い方: 下書き「家賃6.3万以内」（条件の記録 6.3万以下）・スタッフ「家賃6万円前半台」
//   factDiffOf は「下書きの語が1つでもスタッフの語に無ければ食い違い」で、V2e（下書きだけが言う金額が会話にある→片側にしない）は
//   スタッフが金額を言わない番だけに効く（両方が金額を言うと conflict に入り、V2e の外）。
//   → 両方が金額を言った番の食い違いを値で比べ直す:
//     (a) スタッフの金額は全部、下書きに同じ値がある（「13万」＝「13万円」＝130,000円）か、スタッフの幅の言い方（N万円前半／後半／台）の中に下書きの値がある
//     (b) 下書きの金額は全部、スタッフの金額（値・幅）に当たるか、番までの会話（ground）に同じ値がある（お客様・こちらが言った額の言い直し＝V2e と同じ考え）
//     両方を満たす時だけ金額の食い違いにしない。読めない語（値に直せない）が1つでもあれば今まで通り（食い違いのまま）。
//   守り（本物の食い違いは残す）:
//     スタッフが下書きに無い額を言った（お客様が 12万→13万に上げたのに下書きが 12万のまま）→ (a) で外れない
//     下書きが会話にも無い額を言った（作った額）→ (b) で外れない
//     幅の外（下書き 6.8万・スタッフ 6万円前半台）→ (a) で外れない
//   スイッチ LINE_WATCH_MONEY_SAME（段階で読む・既定 off）。off は今と1文字も変わらない（呼ぶ側が money の食い違いの時だけ呼ぶ）。
//   on にする時は judge の版（JUDGE_VERSION）を上げて夜に付け直す（line-watch-rejudge --same-as-cron）＝30日で何番が変わるかを目で読んでから。
// テスト: npx tsx app/lib/__tests__/watch-money-same.test.ts
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const watchMoneySameOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOnGlobal("LINE_WATCH_MONEY_SAME", env);

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
/** edit-diff の MONEY_RES と同じ語の形（数字＋万円／万／円）＋すぐ後の幅の言い方 */
const MONEY_WITH_RANGE_RE = /([0-9][0-9,.]*)(万円|万|円)(前半台?|後半台?|台)?/g;

export type MoneyMention = { value: number; lo: number; hi: number; raw: string };

/** 「13万」「13万円」「6.3万」「65,000円」→ 円の数。読めない時は null */
export function moneyValueOf(num: string, unit: string): number | null {
  const n = Number(String(num).replace(/[,，]/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  const v = unit === "円" ? n : n * 10_000;
  return Math.round(v);
}

/** 文の金額（値と幅）。幅の言い方は「万」の時だけ（N万円前半＝N〜N.5万未満・後半＝N.5〜N+1万未満・台＝N〜N+1万未満）。
 *  lenient＝読めない語は飛ばす（会話の側）。既定は読めない語が1つでもあれば null（下書き・スタッフの側は比べ直さない） */
export function moneyMentionsOf(text: string | null | undefined, o: { lenient?: boolean } = {}): MoneyMention[] | null {
  const out: MoneyMention[] = [];
  for (const m of nfkc(text).matchAll(MONEY_WITH_RANGE_RE)) {
    const v = moneyValueOf(m[1], m[2]);
    if (v == null) { if (o.lenient) continue; return null; } // 読めない語がある＝比べ直さない
    let lo = v, hi = v;
    const r = m[3] ?? "";
    if (r && m[2] !== "円") {
      if (r.startsWith("前半")) { lo = v; hi = v + 5_000 - 1; }
      else if (r.startsWith("後半")) { lo = v + 5_000; hi = v + 10_000 - 1; }
      else if (r === "台") { lo = v; hi = v + 10_000 - 1; }
    }
    out.push({ value: v, lo, hi, raw: m[0] });
  }
  return out;
}

const hits = (d: number, s: MoneyMention) => d === s.value || (s.lo !== s.hi && d >= s.lo && d <= s.hi);

/**
 * 両方が金額を言って factDiffOf が金額を食い違いにした番で、値で比べると食い違いでないか。
 * @returns true＝金額の食い違いから外してよい（(a)(b) の両方を満たす）・false＝今まで通り
 */
export function moneyConflictRelaxed(draft: string, staff: string, ground: string | null | undefined): boolean {
  const D = moneyMentionsOf(draft), S = moneyMentionsOf(staff);
  if (!D || !S || !D.length || !S.length) return false;
  // (a) スタッフの金額は全部、下書きに同じ値（幅の言い方なら幅の中の値）がある
  if (!S.every((s) => D.some((d) => hits(d.value, s)))) return false;
  // (b) 下書きの金額は全部、スタッフの金額に当たるか、番までの会話に同じ値がある
  const G = moneyMentionsOf(ground ?? "", { lenient: true }) ?? [];
  const inGround = (v: number) => G.some((g) => g.value === v);
  return D.every((d) => S.some((s) => hits(d.value, s)) || inGround(d.value));
}
