// app/lib/screening-static-texts-extra.ts — 網に通す前に取り除く、こちらの決まった文の足し分（作業員C・2026-12-10・統括役の決め）
//   12/09 晩の試験で「前の基準なし」と出た14問のうち13問は、前も今もブレインが null だった。元は審査の事情の網（screening-sensitive）が
//   こちらの道具の文（材料の欄の「答えの出所」・決まりの文の「夜職」等）に当たり、brain_fresh／brain_full を Claude に回して試験の歯止めで止まった事。
//   ここに置くのは、試験（testMode）のログ（llm-alt-provider の screeningHitLineForTest の line）で**本当に当たった文**だけ。
//   一字でも違えば残る（お客様の文は消えない）。網の語（RULES）は変えない。
//   今の表（screening-static-texts.ts の SCREENING_STATIC_TEXTS・既定で効く）には足さない: 本番で効かせると呼び先が Claude→DeepSeek に変わり答えが変わる。
//   スイッチ SCREENING_STATIC_TEXTS_EXTRA（既定 off・試験の係の examEnv で on → 試験で悪化0を見てから上げる）。
//   画面からも読まれ得る＝switch-stage を読まず、サーバーで置かれる globalThis.__switchStagedOn を使う（reply-context と同じ）
type StagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
export function screeningStaticExtraOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  const name = "SCREENING_STATIC_TEXTS_EXTRA";
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}

/** 取り除く決まった文（testMode のログで当たった文だけ・出どころのファイルを添える）。8字未満は置かない（お客様の文と重なり得る） */
const EXTRA_RAW: string[] = [
];
export const SCREENING_STATIC_TEXTS_EXTRA: readonly string[] = EXTRA_RAW.filter((s) => typeof s === "string" && s.length >= 8);

export function stripScreeningStaticExtra(text: string, on: boolean = screeningStaticExtraOn()): string {
  if (!on) return text;
  let t = String(text ?? "");
  for (const s of SCREENING_STATIC_TEXTS_EXTRA) if (t.includes(s)) t = t.split(s).join(" ");
  return t;
}
