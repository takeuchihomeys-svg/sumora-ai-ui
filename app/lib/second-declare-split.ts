// app/lib/second-declare-split.ts — 物件オススメの2通目（複数の中から1件）の1文目を「宣言だけ」にし、理由は次の行に書く（純関数・既定 off）
//
// 2026-12-16 作業員W4（竹内さん「AIX物件オススメの２通目におくるAIXテンプレートの質もっとちゃんと上げる…実際竹内が送っているように」「これ最優先で」・KB 2b64e02e）
//   実物: 90日・YUMA を除く物件オススメの2通目（aix-template-generate の下書き）と、20分以内に竹内さんが送った2通目の対 107組。
//     「お送りさせて頂きましたお部屋の中でも」で始めた番: 竹内さん 50・AI 36。
//     そのうち1文目が宣言だけ（「〜が特にオススメ出来るお部屋となります！！」・建物名の後の理由が14字以内）: 竹内さん 38/50（76%）・AI 0/36。
//     竹内さんの形: 1行目 宣言だけ → 2行目 理由2〜4つ＋「、〇〇さんにかなりオススメ出来るお部屋となります！！」→（あれば）3行目に広さ・設備・ネット無料の別の1文 → 締め。
//   根（③古い指示の上書き）: second-message-scene.ts の compare の形が「1段落目は1文: 〜特に〈物件〉が＋理由＋かなりオススメ出来るお部屋となります」
//     ＝竹内さんの少ない方（24%）の形を指示していた。11/12 の分析（aix-second-analysis.md の G3「宣言と理由を分ける」）も同じ欠けを出していたが、
//     その計画（aix-second-brain-plan.ts）は route に配線されないまま（AIX_SECOND_BRAIN_PLAN・未配線）だった。
//   入口だけ（指示と手本の並び）。本文は書き換えない。スイッチ AIX_SECOND_DECLARE_SPLIT（既定 off）。
// テスト: app/lib/__tests__/second-declare-split.test.ts
import { stagedOnGlobal } from "./staged-global";

export function secondDeclareSplitOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_SECOND_DECLARE_SPLIT", env);
}

/** 比べる形（お部屋の中でも）の後、「オススメ」までの間の文字（無ければ null） */
function pickSpan(text: string): string | null {
  const m = String(text ?? "").match(/お部屋の中でも([\s\S]*?)オススメ/);
  return m ? m[1] : null;
}

/**
 * 1文目が宣言だけか（「お部屋の中でも特に〈建物〉が特にオススメ出来るお部屋となります！！」）。
 * 建物名の後（最初の「が」の後）から「オススメ」までが 14字以内なら宣言だけ（「〇〇さんにかなり」「特に」「最も」までは入る）。
 * 比べる形でなければ null（判定しない）。監査と試験の採点で同じ線を使う。
 */
export function isDeclareOnlyFirst(text: string | null | undefined): boolean | null {
  const span = pickSpan(String(text ?? ""));
  if (span == null) return null;
  const body = span.replace(/^[\s\n]*(?:特に)?(?:こちらの)?/, "");
  const ga = body.indexOf("が");
  const rest = ga >= 0 ? body.slice(ga + 1) : body;
  return rest.replace(/\s+/g, "").length <= 14;
}

/** 書き手への形の行（compare の場面・on の時だけ使う）。言い回しの例に資料の語（敷金礼金・費用）を入れない（指示の語は本文に出る） */
export function declareSplitShapeLines(o: { label: string; san: string; appeal: boolean }): string[] {
  const to = o.san ? `${o.san}に` : "";
  return [
    `・1行目は宣言だけ: 「お送りさせて頂きましたお部屋の中でも特に${o.label}が特にオススメ出来るお部屋となります！！」（理由はこの文に入れない＝竹内さんの比べる形の2通目の76%）`,
    `・2行目に理由を${o.appeal ? "2〜4つ" : "1〜3つ"}（上の【資料の事実】と1通目にある事実だけ）＋「、${to}かなりオススメ出来るお部屋となります！！」`,
    "・理由が多い時は、広さ（帖）・設備・ネット無料などを3行目の別の1文にしてよい（「〜となります！！」で結ぶ）。1行に5つ以上を「・」で詰めない。",
  ];
}

/** 手本の並び: on の時は宣言だけの実物を先に（中身は変えない・並びだけ） */
export function orderDeclareFirst<T extends { text: string }>(list: T[]): T[] {
  const a = list.filter((e) => isDeclareOnlyFirst(e.text) === true);
  const b = list.filter((e) => isDeclareOnlyFirst(e.text) !== true);
  return [...a, ...b];
}
