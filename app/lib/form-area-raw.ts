// app/lib/form-area-raw.ts — 埋まったヒアリングのフォームの⑤エリアの答えを、元の言葉のまま desired_area に残す（純関数＋スイッチ・決定論・LLM 費用0）
//
// 2026-12-02 作業員D（統括役の決め「なども は案A」・竹内さん「物件出しの条件の読み取りを最優先」）:
//   受信の要約（line-webhook-text の PARSE_FORMAT_SYSTEM_PROMPT・Sonnet 5）は【エリアと駅名の扱い】の手本どおり、
//   つなぎの言葉を消して「・」でつなぐ（「京橋行きやすいエリア、東淀川なども」→「京橋行きやすいエリア・東淀川」）。
//   その結果 area-want の和集合（「〜も・なども」）や「〜も検討可」（エリアの第二）が列から読めなかった。
//   埋まったフォームの時だけ、⑤の答えを元の言葉のまま desired_area に入れる。フォームでない文は今まで通り LLM の要約。DB の列は変えない。
//
// ■ 拡張の語の分解との相性（chrome-extension/popup.js・resolution-core.js の parseAreaTokens を読んだ・12/02）
//   「京橋行きやすいエリア、東淀川なども」→ 語は「京橋行きやすい」「東淀川」「も」。京橋・東淀川は今と同じに読めるが、
//   「など」で切った後の「も」（1文字の助詞）が余計な語として残る（駅・区に当たらない語＝未解決の語）。
//   → Cursor への手順書（AUTO_MODE_HANDOFF.md 12章）に「1文字の助詞の語を捨てる」を足した。拡張が condition_tiers を読むか、
//     その直しが入るまではスイッチ FORM_AREA_RAW_KEEP は off のまま。
import { analyzeSumoraForm } from "./condition-format";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const formAreaRawKeepOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("FORM_AREA_RAW_KEEP", env, STAGE_OFF);

/** つなぎの言葉（これがある時だけ元の言葉が要約より多くを持つ） */
export const AREA_CONNECTIVE_RE = /(?:など|なんか|とか)?も(?![^、,。\s]{0,1}[のな])|検討|できれば|出来れば|行きやす|出やす|通いやす|まで|[1１一]本|乗り?換|周辺|付近|辺り|あたり|沿線|沿い|以内|圏内/;
/** 指定なしの言い方（元の言葉にしない＝今まで通り） */
const NONE_RE = /^(?:指定なし|特に(?:なし|無し|ない)|なし|無し|どこでも|こだわらない|お任せ|おまかせ|未定)[。.！!]*$/;

/**
 * フォームの⑤の元の言葉（純関数）。埋まったフォームで、⑤があり、つなぎの言葉がある時だけ返す。それ以外は null（今まで通り LLM の要約）。
 */
export function formAreaRaw(formText: string | null | undefined): string | null {
  const v = analyzeSumoraForm(formText);
  if (!v.isFilledForm) return null;
  const a = String(v.values.area ?? "").normalize("NFKC").replace(/[。．.！!]+$/, "").trim();
  if (!a || NONE_RE.test(a) || a.length > 80) return null;
  return AREA_CONNECTIVE_RE.test(a) ? a : null;
}

/** 受信の所の1行用: スイッチが on で元の言葉がある時だけ desired_area を置き換える（parsed を直接書く） */
export function keepFormAreaRaw(parsed: Record<string, unknown>, formText: string | null | undefined, env?: Env): boolean {
  if (!formAreaRawKeepOn(env)) return false;
  const raw = formAreaRaw(formText);
  if (!raw) return false;
  parsed.desired_area = raw;
  return true;
}
