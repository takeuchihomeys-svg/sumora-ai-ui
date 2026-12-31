// app/lib/near-opinion-line.ts — 近い番の意見を「読む所」の1つの口と、meta に置く読む側の1行（純関数・import なし・画面の束に入れてよい形）
//
// 2026-12-26 作業員W1（台帳 #1793・柱2・統括役の 05:00 の合図「nop は変えない・意見の番だけ meta.near_opinion_line・読む所を1つの関数に」）:
//   見つけ（12/26 04:42・本番のコードを読んだ事実）: meta.near_opinion はブレインの材料の1行ではなく digest の符号（"timeout"／"-|束の数"／
//     "AIX:ボタン:数:割合|束"／"返信/種類:数:割合|束"／上位2つ "T2/…"）。本番で LLM に届く道は文の統括の設計図の注記だけ
//     （compose-sentence-plan の readComposeContext の near → composeContextLines → sentencePlanNote → generate-reply の note0＝返信の書き手）。
//     AIX の札選び（conductor-decided の decidedNote）は本番に配線なし（試験の台本だけ）。統括役の数え（48時間の判断 67番）: timeout 43・-|n 11・
//     なし 11・意見 2＝約8割の番で書き手に「近い番の意見: timeout」等の符号が入る形。読む側（decided-subfields.nearParts・delivery-check の確かめ）は
//     1行の形（「N件のうち M件（P%）」「最初の一手は」「一番近い番:」）を待つ＝符号では一度も当たらない（11/11〜11/13 から書く側と読む側の形が食い違い）。
//   ① 形: 順に行う手の1つ（近い番の意見を読む → 書き手の注記の1行）の「読む物」を替える。分かれ道・合流は足さない。
//   ② 前提: 入口＝ブレインが材料に受け取った意見（読みが時計より先に終え、意見があった番だけ）。時間切れ・-|n（意見なし）・読まない番は何も渡さない。
//      digest.nop（記録・見張り・ext-speed-daily の時間切れの数え）は今のまま（meta.near_opinion は変えない）。
//   ③ 入れ物: meta.near_opinion_line（読む側の形の1行・conductor-near-opinion.nearOpinionReadLine が同じ意見から作る）。ブレインの材料の1行と違い、
//      一番近い番のお客様の言葉と竹内さんの実際の文は入れない（meta は会話の行 suggested_aix_meta・last_brain_meta に残り、書き手が他の方の言葉を写さない）。
//      上位2つ（NEAR_OPINION_TOP2）も同じ形（nearParts と届いたかの確かめが読める）。読む口は nearOpinionTextOf の1つ（下の NEAR_OPINION_READERS）。
//   ④ 言い直し: 書き手に符号を渡さず、意見がある番だけ「近い竹内さんの番 N件のうち M件（P%）で、竹内さんの最初の一手は X」を渡す。
//   切替: NEAR_OPINION_LINE_TO_COMPOSE（段で読む・既定 all（12/28 から・前は off）。off＝読む口は今の meta.near_opinion をそのまま返す＝書き手の注記は1字も同じ）。
//      2026-12-27 作業員W1（#1793・10/28 の決まり「悪化0を確かめた直しは既定を on」・統括役の頼み）: 試験 nlc1227 p1〜p3 と取り直し nlc1227r で悪化0 → 既定 all。戻し方: 表（rollout_overrides）の行を off（段で読む）か env の =off
//      meta.near_opinion_line は切替に関わらず意見の番に置く（記録だけ・on/off の比べと本番の数え用・LLM には読む口が on の時だけ）。
//   印（12/26 統括役の頼み・switch-mark-coverage）: 書き手の印 near_opinion_line＝on で1行が書き手に渡す設計図の注記に実際に載った番だけ
//      （writer-part-marks が composePlanForWriter の注記を見て付ける・表 scripts/lib/writer-marks-table.ts・記録だけ＝本文もプロンプトも変えない）。
// テスト: app/lib/__tests__/near-opinion-line.test.ts

type Env = Record<string, string | undefined>;

export const NEAR_OPINION_LINE_SWITCH = "NEAR_OPINION_LINE_TO_COMPOSE";

/** 読む口を meta.near_opinion_line に替えるか（#1793・段で読む・既定 all＝12/28 から）。画面からも読まれ得るので switch-stage を import せず、
 *  サーバーで置かれる globalThis.__switchStagedOn の口を使う（aix-boundary と同じ）。口が無い所は env の =off で止まるだけ（既定 all） */
export function nearOpinionLineToComposeOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" } | { kind: "all" }) => boolean }).__switchStagedOn;
  return g ? g("NEAR_OPINION_LINE_TO_COMPOSE", env, { kind: "all" }) : (env.NEAR_OPINION_LINE_TO_COMPOSE ?? "").trim().toLowerCase() !== "off";
}

/** digest の符号の形（brain-core の nearOpinionNote: "timeout"／nearOpinionDigest + "|束の数"）。読む口はこの形の文字を書き手に渡さない */
export const NEAR_OPINION_CODE_RE = /^(?:timeout$|-\|\d+$|T2\/|AIX:[^\s:]*:\d+:[\d.]+|返信(?:\/[a-z_]+)?:\d+:[\d.]+)/;
export const isNearOpinionCode = (v: unknown): boolean => typeof v === "string" && NEAR_OPINION_CODE_RE.test(v.trim());

/**
 * 読む所の1つの口（#1793）: off（既定）＝meta.near_opinion をそのまま（今と1字も同じ・符号のまま）／on＝meta.near_opinion_line（意見の番だけの読む側の1行）。
 *   on で1行が無い・文字でない・空・符号の形の時は undefined（何も渡さない）。読む側は今まで通り自分の字数で切る（設計図 120・届いた確かめ 60・AIX の統括 80）。
 */
export function nearOpinionTextOf(meta: unknown, env?: Env): unknown {
  const m = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : null;
  if (!m) return undefined;
  if (!nearOpinionLineToComposeOn(env)) return m.near_opinion;
  const v = m.near_opinion_line;
  return typeof v === "string" && v.trim() && !isNearOpinionCode(v) ? v : undefined;
}

/** meta に置く1行の上限（読む側の形は 80〜170字ほど・長すぎる物は切る） */
export const NEAR_OPINION_LINE_MAX = 240;

/**
 * brain-core の meta の1鍵（#1793）: 読みが時計より先に終えた番（note が "timeout" でない文字）で、読みが trace に置いた読む側の1行（read）がある時だけ。
 *   時間切れ（note "timeout"）の後に読みが遅れて書いた1行＝ブレインが見ていない物は入れない。意見なし（"-|n"）の番は読みが read を置かない。
 *   trace の型は brain-core の mpNearTrace（stage・ms・end）をそのまま受ける（read は conductor-near-opinion-server が書く）
 */
export function nearOpinionLineForMeta(trace: { stage: string; read?: unknown } | null | undefined, note: string | null | undefined): string | undefined {
  if (typeof note !== "string" || !note || note === "timeout") return undefined;
  const v = trace?.read;
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim();
  return t && !isNearOpinionCode(t) ? t.slice(0, NEAR_OPINION_LINE_MAX) : undefined;
}

/**
 * 読む所の一覧（#1793・テストがコードの nearOpinionTextOf の呼び出しと突き合わせる＝読む所を足したらここに1行・LLM に届くかを書く）。
 *   llm＝その読みが本番で LLM の入力に入るか（12/26 の配線で）。届くのは文の統括の設計図の注記だけ。
 */
export const NEAR_OPINION_READERS: ReadonlyArray<{ file: string; where: string; llm: boolean; note: string }> = [
  { file: "app/lib/compose-sentence-plan.ts", where: "readComposeContext の near → composeContextLines → sentencePlanNote", llm: true, note: "generate-reply の note0（COMPOSE_SENTENCE_PLAN・COMPOSE_DECIDED 既定 on）＝返信の書き手。本番で LLM に届く唯一の道" },
  { file: "app/lib/compose-sentence-plan.ts", where: "HANDOFF_FIELDS の near_opinion（受け渡しの数え handoffCarried・handoffLeaks）", llm: false, note: "記録だけ（generate-reply の受け渡しの数え）" },
  { file: "app/lib/delivery-check.ts", where: "DELIVERY_FIELDS の near（届いたかの確かめ）", llm: false, note: "記録だけ（digest.dv）" },
  { file: "app/lib/decided-subfields.ts", where: "SUB_FIELDS の near.type・near.move・near.why（nearParts）", llm: false, note: "届いたかの確かめの下の欄（記録だけ）" },
  { file: "app/lib/conductor-decided.ts", where: "DELIVER_FIELDS の near（AIX の統括の受け渡し decidedNote）", llm: false, note: "本番に配線なし（decidedNote は scripts/test-conductor-decided.ts だけ・DECIDED_TO_AIX は定義だけ）" },
];

/** 設計図の注記の「近い番の意見」の行の頭（compose-sentence-plan の composeContextLines が書く・書き手の印が同じ頭で探す＝正本はここ1つ） */
export const NEAR_OPINION_PLAN_ROW = "- 近い番の意見（竹内さんの似た番）: ";

/**
 * 書き手の印 near_opinion_line を付けるか（#1793・記録だけ・統括役 12/26「スイッチが on で意見の1行が実際に書き手の読みに入った番だけ」）:
 *   NEAR_OPINION_LINE_TO_COMPOSE が on で、書き手に渡す設計図の注記（composePlanForWriter の note）に近い番の意見の行があり、値が符号でない時だけ true。
 *   off の番は行があっても値は今の符号（meta.near_opinion）＝印なし。注記が無い・行が無い（意見なし・時間切れ・COMPOSE_DECIDED off）も印なし。
 */
export function nearOpinionLineInWriterNote(note: string | null | undefined, env?: Env): boolean {
  if (typeof note !== "string" || !note.includes(NEAR_OPINION_PLAN_ROW) || !nearOpinionLineToComposeOn(env)) return false;
  return note.split("\n").some((ln) => { if (!ln.startsWith(NEAR_OPINION_PLAN_ROW)) return false; const v = ln.slice(NEAR_OPINION_PLAN_ROW.length).trim(); return !!v && !isNearOpinionCode(v); });
}
