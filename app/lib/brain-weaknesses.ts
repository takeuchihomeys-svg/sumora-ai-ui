// app/lib/brain-weaknesses.ts — ブレインの弱い所の台帳（brain_weaknesses）の純関数（DB も LLM も持たない）
//
// 2026-10-23 竹内さん「ブレイン弱い部分見つかったらメモ入れていく形で 試験のところにそれのめもいれるデータベース作っておく
//   それを根本から改善繰り返していけば精度完全に強くなっていく 足りていない部分があればそこも強化していく形で」
//   弱い所1つ＝1行（key で一意）。見つかる度に occurrences を足し、evidence に印（試験の問題 id・見張りの番 id・分からない事の id）だけを足す。
//   お客様の文・名前・下書きの文は入れない（型の名前・理由の札だけ）。
//   自動で入る道: ① 試験（scripts/exam-brain.ts の外れの理由・scripts/exam-aix-text.ts の抜け/作り事/スタッフだけ）
//                 ② 毎晩の link-brain-watch（brain_unknowns に足したのと同じまとめを、型ごとに弱い所へ寄せる・決まった計算・LLM なし）
//   切替: BRAIN_WEAKNESS_LEDGER（既定 on・off で書かない）

import { materialMissingKeyRefined, MATERIAL_KEY_SIDE, MATERIAL_KEY_JA, type MaterialKey, type MaterialSide } from "./material-missing-key";

export type WeaknessStatus = "open" | "in_progress" | "fixed" | "wont_fix";
/**
 * ★ 2026-11-15 竹内さん「バグあったらちゃんとそこもちゃんと記憶して改善するように
 *   統括の土台も強化していくようにする。学習したら強化する形」:
 *   **拡張（自動モード）と写真読み取り**の弱い所も同じ台帳に載せる。
 *   ⚠ 今までは brain / writer / aix / exam / conductor / memory だけで、
 *     「写真が読めない」「検索で止まる」のような**仕組みの弱い所**が台帳に無かった
 *     ＝ 統括が「また同じ事を言う」だけで**直したかを追えなかった**。
 */
export type WeaknessArea = "brain" | "writer" | "aix" | "exam" | "conductor" | "memory" | "ext" | "learn";
export const WEAKNESS_STATUSES: readonly WeaknessStatus[] = ["open", "in_progress", "fixed", "wont_fix"];
export const WEAKNESS_AREAS: readonly WeaknessArea[] = ["brain", "writer", "aix", "exam", "conductor", "memory", "ext", "learn"];
export const STATUS_JA: Record<WeaknessStatus, string> = { open: "未着手", in_progress: "作業中", fixed: "直した", wont_fix: "やらない" };
export const AREA_JA: Record<WeaknessArea, string> = {
  brain: "道を選ぶ力", writer: "文を作る力", aix: "AIX", exam: "試験・物差し", conductor: "つなぎ", memory: "記憶・つなぎ",
  ext: "拡張（自動モード・操作）", learn: "学習（写真・記録）",
};

/** 印だけ（文は入れない） */
/** reopened＝再発の印（直した行に同じ key が当たって open に戻した時刻と、その時の直し・新しい順・11/06 統括役）
 * owners＝持ち主（連携の表の id・持ち主）・exam_reps＝「試験の名前 問題#回」（試験の外れの切り分けから・11/06） */
export type WeaknessEvidence = { exam_qids?: string[]; exam_labels?: string[]; watch_turn_ids?: number[]; unknown_ids?: number[]; owners?: string[]; exam_reps?: string[]; reopened?: string[];
  /** 2026-11-13 作業員1（竹内さん「弱い部分を見つけたら具体的に細かく細分化」）: 印（土台／細分化／要確認）・具体の次の一手・持ち主・束と親・推定の印 */
  tier?: WeaknessTier; next?: string; owner?: string; group?: string; group_parent?: number; tier_guess?: boolean;
  /** 2026-11-15 作業員I: 原因の3つ（材料が届いていない／場面や決まりの読み違い／返信と AIX の判断の誤り）・印を付けた日と人 */
  cause?: WeaknessCause; marked_at?: string; marked_by?: string;
  [k: string]: unknown };
export type WeaknessTier = "土台" | "連携" | "細分化" | "要確認";
/** 欠けている物の印の3つ（2026-11-15 竹内さん・KB fb171011）: 土台不足／連携の弱さ（読んだ物が統括・書き手・最終チェックに届かない・作ってあるのに既定 off・材料どうしが食い違って決まりを打ち消す）／細かさ不足（状況ごとの重要もここ）。直す順は 土台→連携→細分化。要確認は推定できなかった物＝印なしに数える */
export const WEAKNESS_TIERS: readonly WeaknessTier[] = ["土台", "連携", "細分化"];
export type WeaknessCause = "材料" | "場面" | "判断";
export const WEAKNESS_CAUSES: readonly WeaknessCause[] = ["材料", "場面", "判断"];
export const CAUSE_JA: Record<WeaknessCause, string> = { 材料: "材料が届いていない", 場面: "場面や決まりの読み違い", 判断: "返信と AIX の判断の誤り" };
export type WeaknessRow = {
  id?: number; key: string; title: string; area: WeaknessArea; symptom: string | null; root_cause: string | null;
  status: WeaknessStatus; fix_ref: string | null; evidence: WeaknessEvidence; occurrences: number;
  first_seen: string | null; last_seen: string | null; created_at?: string; updated_at?: string;
};
/** 見つかった1件（まとめる前） */
export type WeaknessHit = { key: string; title: string; area: WeaknessArea; symptom?: string; n?: number; evidence: WeaknessEvidence; at?: string };

/** 切替（既定 on・止める BRAIN_WEAKNESS_LEDGER=off） */
export function brainWeaknessLedgerEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.BRAIN_WEAKNESS_LEDGER ?? "").trim().toLowerCase() !== "off";
}

const KEY_RE = /^[a-z0-9][a-z0-9:_-]{1,79}$/;
export function isWeaknessKey(k: string): boolean { return KEY_RE.test(k); }

// ─── 種（10/23 の一覧 project_brain_weaknesses_20261023.md の21個） ─────────────
type Seed = Omit<WeaknessRow, "evidence" | "occurrences" | "first_seen" | "last_seen">;
const S = (key: string, area: WeaknessArea, status: WeaknessStatus, title: string, symptom: string, root_cause: string, fix_ref: string | null = null): Seed => ({ key, area, status, title, symptom, root_cause, fix_ref });
export const SEED_WEAKNESSES: readonly Seed[] = [
  S("w01-owner-decisions-not-in-prod", "brain", "in_progress", "竹内さんの決定が本番のブレインに届いていない", "different の88%は道の取り違え", "KB 約100件の会話の型が本番の材料に無い", "feat/brain-priority-step"),
  S("w02-principle-priority-missing", "brain", "in_progress", "原則の優先順位と P0 の2層が本番に無い", "正直→確認の約束→一つ一つに答える→即答→気持ち→次の一手→形 の順で考えない", "D案の中だけにあって本番に無い", "feat/brain-priority-step"),
  S("w03-multi-request-ordering", "brain", "in_progress", "複数の依頼を状況で順番づけする段が無い", "依頼の取りこぼし（D案で 46→38 回）", "並べるだけで順番を決めない", "feat/brain-priority-step"),
  S("w04-conductor-not-wired", "conductor", "open", "つなぎの芯（ハブ・司令塔）が LINE のブレインに未接続", "つなぎの判断が LINE の下書きに効かない", "試験して on にする段が未着手"),
  S("w05-promise-staleness", "memory", "open", "約束・送った物件の古さの決まりが無い", "「〇日前・期限まであと／過ぎ」を言えない", "日時はあるが古さの決まりが無い"),
  S("w06-aix-button-picker-meaning", "aix", "in_progress", "AIX のボタン×ピッカーの意味が浅い", "スタッフの押し間違いを学ぶ恐れ", "場面が弱い時の見せ方・手打ちの当てはめが途中", "竹内基準で学ぶ（済）・場面が弱い時は全部見せる（on）"),
  S("w07-post-apply-facts-guessed", "brain", "in_progress", "申込以降の事実が管理ツールから来ず推測", "番手・審査結果・否決理由を推測で書く", "管理ツールとの連携が合言葉待ち", "連携の段1〜3 作成済み"),
  S("w08-second-place-parallel", "brain", "fixed", "2番手並行の判定が2か所でずれていた", "終わりの読み違い・3番手を数えない", "判定が2か所に分かれていた", "本番"),
  S("w09-writer-not-following-brain", "writer", "open", "書く役がブレインの順番で組み立てていない", "お手本を取ってこない・書いた後の確かめが弱い", "文の根本改善が優先順位の段の後", null),
  S("w10-recommend-second-msg", "writer", "fixed", "物件オススメの2通目の質", "古い希望で「ずれ」と判定し家賃を書かない・理由1〜2つ・締めがご査収だけ", "古い希望を今の希望として読んでいた", "本番（3/15→9/15）"),
  S("w11-aix-text-key-line-missing", "aix", "in_progress", "AIX の文で大事な一言・号室/物件名が抜ける", "「102号室のみ募集中」の抜け・根拠なしの募集終了・内覧日調整が内覧に答えない", "AIX のブレインが内覧日調整にしか入っていない", "AIX のブレイン（内覧日調整だけ on・71→90点）"),
  S("w12-writer-form-rules", "writer", "in_progress", "文の型の決まりが未実装だった", "続きの番の挨拶・条件をそのまま・ご査収は送った時だけ・本日を返さない 等", "文の設計図に無かった", "文の設計図に入れた（試験中）"),
  S("w13-c6-own-apply-viewing", "writer", "fixed", "C6「弊社でもお申込み・ご内覧」が決定と逆", "毎回逆の案内を書く", "状況判断が無かった", "本番"),
  S("w14-promise-list-overwrite", "memory", "fixed", "同じ種類の新しい約束が消える", "約束の並びで新しい物が落ちる", "同じ種類で上書きしていた", "本番"),
  S("w15-estimate-only-promise", "memory", "fixed", "希望だけの持ち込みでも見積だけの約束にしていた", "約束の種類を取り違える", "持ち込みの読み方", "本番"),
  S("w16-first-msg-judgement-lost", "memory", "fixed", "1通目の送信で判断が消え2通目に届かない", "2通目が別の判断で書く", "判断の束を渡していなかった", "本番（判断の束を2通目へ）"),
  S("w17-exam-tomorrow-by-run-date", "exam", "fixed", "試験が回した日で「明日」を読む", "日付の答えがずれる", "試験の時計", "本番"),
  S("w18-exam-main-rerun-all", "exam", "fixed", "main の答えを全問作り直していた", "11時間・$5 かかる", "変わった問題だけにしていなかった", "本番"),
  S("w19-aix-text-not-measured", "exam", "fixed", "AIX の文を測る段が無かった", "押した後の文の質が分からない", "試験がボタンまで", "scripts/exam-aix-text.ts（main 16/30）"),
  S("w20-exam-handtyped-scoring", "exam", "in_progress", "採点が手打ち・押し間違いの番を「違う」と数える", "点が実際より低く出る", "手打ちの当てはめが無い", "feat/handtyped-aix-mapping"),
  S("w21-single-run-noise", "exam", "fixed", "1回だけの試験は揺れで良く見える", "D案 37→42 を良くなったと誤る", "揺れを見ない", "3回ずつで決める決まり"),
];

// ─── 試験の外れの理由 → 弱い所 ─────────────────────────────────────────────
/** scripts/lib/exam-failure-reader.ts の REASON_KINDS（読み手が付けた型）→ 弱い所の鍵 */
export const EXAM_REASON_TO_WEAKNESS: Readonly<Record<string, { key: string; title: string; area: WeaknessArea }>> = {
  "道の取り違え": { key: "w01-owner-decisions-not-in-prod", title: "竹内さんの決定が本番のブレインに届いていない", area: "brain" },
  "依頼の抜け": { key: "w03-multi-request-ordering", title: "複数の依頼を状況で順番づけする段が無い", area: "brain" },
  "注記・材料に引っ張られた": { key: "exam-miss:material-pull", title: "注記・材料に引っ張られて道を外す", area: "brain" },
  "言ってはいけない事": { key: "exam-miss:forbidden", title: "言ってはいけない事を書く", area: "writer" },
  "正解が揺れている": { key: "exam-miss:gold-unstable", title: "試験の正解が似た場面で揺れている", area: "exam" },
  "判定の誤り": { key: "exam-miss:judge-error", title: "試験の判定が誤る", area: "exam" },
};

/** exam-brain の外れの理由（{id, kind} だけ使う・evidence の文は使わない） */
export function weaknessHitsFromExamReasons(label: string, reasons: ReadonlyArray<{ id: string; kind: string }>, at?: string): WeaknessHit[] {
  return reasons.map((r) => {
    const m = EXAM_REASON_TO_WEAKNESS[r.kind] ?? { key: "exam-miss:other", title: "試験の外れ（型が分からない）", area: "exam" as const };
    return { key: m.key, title: m.title, area: m.area, n: 1, evidence: { exam_qids: [r.id], exam_labels: [label] }, at };
  });
}

/** exam-aix-text の落ちた問題（点の中身の「種類」だけ使う・値は使わない） */
export function weaknessHitsFromAixRows(label: string, rows: ReadonlyArray<{ id: string; score: { pass: boolean; missing: string[]; fabricated: string[]; staffOnly: string[] } | null; err?: string | null }>, at?: string): WeaknessHit[] {
  const out: WeaknessHit[] = [];
  for (const r of rows) {
    if (!r.score || r.err || r.score.pass) continue;
    const ev = { exam_qids: [r.id], exam_labels: [label] };
    let any = false;
    if (r.score.missing.length) { any = true; out.push({ key: "w11-aix-text-key-line-missing", title: "AIX の文で大事な一言・号室/物件名が抜ける", area: "aix", n: 1, evidence: ev, at }); }
    if (r.score.fabricated.length) { any = true; out.push({ key: "aix-text:fabricated", title: "AIX の文が入力に無い事実を書く", area: "aix", n: 1, evidence: ev, at }); }
    if (r.score.staffOnly.length) { any = true; out.push({ key: "aix-text:staff-only", title: "AIX の文がスタッフしか知らない事を根拠なしに書く・抜かす", area: "aix", n: 1, evidence: ev, at }); }
    if (!any) out.push({ key: "aix-text:low-score", title: "AIX の文の形・近さが足りない", area: "aix", n: 1, evidence: ev, at });
  }
  return out;
}

// ─── 毎晩の分からない事（brain_unknowns のまとめ）→ 弱い所 ───────────────────
/**
 * 2026-12-27 作業員W2（台帳 #1874・統括役 12/27 5時台「分け方（2つの族に割る）を先に、届け方の直し（DOC_WORDS に「入居」等）を後に。
 *   分け方を直さないと、届け方を直しても数が動かず、効いたか分かりません」）:
 *   ブレインの自己申告 material_missing を全部 1つの鍵 unknown:material-missing に数えていたので、AIX で送る番（スタッフしか知らない事）と
 *   材料の切れ目（システムに取り先がある材料）が1行に混ざっていた（14日の本番の申告 932回の読み: スタッフ側 約45%・システム側 約21%・残り 約33%。
 *   取り先に同じ物件の物があったのに無いと言ったのは 20回だけ）。鍵の名前の持ち主（material-missing-key の MATERIAL_KEY_SIDE＝持ち主の正本は1か所）で分ける:
 *     staff  → unknown:aix-turn:staff-material（1行・AIX／約束の番の判断＝G2 細分化）
 *     system → unknown:material-missing:wiring:<材料の鍵>（材料ごとの行＝届け方の直しが行ごとに数で見える・G1 土台）
 *     mx:（DB から読めなかった材料）→ unknown:material-missing:wiring:unread（G1）
 *     それ以外（お客様に聞く事・会社の知識・その他・空・知らない頭）→ 今までの unknown:material-missing（残り・題と状態は今の行のまま）
 *   記録だけ（判断・材料には使わない）・新しいスイッチなし（止める時は BRAIN_WEAKNESS_LEDGER=off＝台帳を書かない）。
 *   ⚠ この日から unknown:material-missing の出た回数は増え方が小さくなる＝直ったのではなく分けた（族ごとの行の和が前の1行の分）。
 *   限り: 名前だけで分ける（その番に取り先が実際にあったかは見ない）＝送れる物件の候補はまだ探していない番が多い（12/27 の読み 135回のうち候補の行が無い 113）。
 *     候補の行は wiring:sendable_candidates に分けて置き、他の材料の切れ目の数に混ぜない
 */
export type MaterialMissingFamily = { family: "aix_turn" | "wiring" | "rest"; material: MaterialKey | "unread" | null };
/** 持ち主 → 族（純関数）。staff＝AIX の番・system＝材料の切れ目・それ以外と読めない値＝残り */
export function materialFamilyOfSide(side: MaterialSide | null | undefined): MaterialMissingFamily["family"] {
  return side === "staff" ? "aix_turn" : side === "system" ? "wiring" : "rest";
}
/** brain_unknowns の material_missing の鍵（mm:<名前>・mx:<読めなかった材料>）→ 族と材料の鍵 */
export function materialMissingFamily(unknownKey: string | null | undefined): MaterialMissingFamily {
  const k = String(unknownKey ?? "");
  if (k.startsWith("mx:")) return { family: "wiring", material: "unread" };
  if (!k.startsWith("mm:") || !k.slice(3).trim()) return { family: "rest", material: null };
  // 2026-12-31 作業員W2（#1874・統括役 12/31 16時台の OK）: other に落ちた名前だけを細かくする（OTHER_REFINE_RULES・記録だけ）。
  //   文と判断に届く道（material-gap-ledger.materialBookOf → material-fetch・conductor-brief）と digest.mk は materialMissingKey のまま
  const mk = materialMissingKeyRefined(k.slice(3));
  return { family: materialFamilyOfSide(MATERIAL_KEY_SIDE[mk]), material: mk };
}
const MATERIAL_AIX_TURN_TITLE = "スタッフしか知らない事が要った番（ブレインの自己申告: 募集・管理会社の答え・内覧の枠・見積の額・審査・撮影＝AIX／約束の番の判断）";
const MATERIAL_REST_TITLE = "判断に要った材料が無い（ブレインの自己申告の残り: お客様に聞く事・会社の知識・その他）"; // DB の今の行は前の題のまま（mergeWeaknessRow は題を変えない）
const WIRING_TITLE_NOTE: Partial<Record<MaterialKey, string>> = { sendable_candidates: "まだ探していない番が多い" };
/** 族 → 弱い所の鍵・題（題は決まった札だけ＝申告の名前の文は入れない） */
export function weaknessForMaterialFamily(f: MaterialMissingFamily): { key: string; title: string; area: WeaknessArea } {
  if (f.family === "aix_turn") return { key: "unknown:aix-turn:staff-material", title: MATERIAL_AIX_TURN_TITLE, area: "brain" };
  if (f.family === "wiring" && f.material === "unread") return { key: "unknown:material-missing:wiring:unread", title: "判断に要った材料を DB から読めなかった（ブレインの材料の読み）", area: "brain" };
  if (f.family === "wiring" && f.material && f.material !== "unread") { // 2026-12-27 統括役（tsc TS7053）: 上の unread の if は複合の条件で型が細らない＝ここで unread を外して MaterialKey に細らせる（動きは同じ）
    const note = WIRING_TITLE_NOTE[f.material];
    return { key: `unknown:material-missing:wiring:${f.material}`, title: `判断に要った材料が届いていない（${MATERIAL_KEY_JA[f.material]}・システムに取り先がある材料${note ? `・${note}` : ""}）`, area: "brain" };
  }
  return { key: "unknown:material-missing", title: MATERIAL_REST_TITLE, area: "brain" };
}

/** brain_unknowns の型×鍵 → 弱い所（決まった計算）。exam_miss_type は試験の道で入れるので寄せない */
export function weaknessKeyForUnknown(kind: string, key: string): { key: string; title: string; area: WeaknessArea } | null {
  const safe = String(key).toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40) || "x";
  switch (kind) {
    case "company_rule_missing": return { key: "unknown:company-rules-missing", title: "会社の決まり・金額がブレインの材料に無い（作って書く）", area: "brain" };
    case "staff_only_fact": return { key: "unknown:staff-only-in-draft", title: "下書きがスタッフしか知らない事を言い切る", area: "writer" };
    case "low_confidence_reason": return { key: `unknown:low-confidence:${safe}`, title: `下書きの自信が低い（理由 ${safe}）`, area: "brain" };
    case "watch_break": { // 鍵は「つなぎ:切れの型」→ つなぎごとに寄せる
      const link = String(key).split(":")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40) || "x";
      return { key: `watch-break:${link}`, title: `つなぎの切れ（${link}）`, area: "conductor" };
    }
    // 2026-11-05 作業員1（KB 3892c30c）: 抜けていた入口の型を弱い所へ寄せる
    case "prod_miss": { const en: Record<string, string> = { 返信: "reply", 確認: "check", 見積: "estimate", 物件: "property", 内覧: "viewing", 申込: "apply", サポート: "support" }; const k2 = String(key).replace(/^.*:/, "").split("→").map((x) => en[x] ?? (x.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 20) || "x")).join("-to-"); return { key: `prod-miss:${k2}`, title: `本番の竹内さんの番の外れ（${key}）`, area: "brain" }; }
    case "material_missing": return weaknessForMaterialFamily(materialMissingFamily(key)); // 2026-12-27 #1874: AIX の番・材料の切れ目・残りに分ける（上の注）
    case "knowledge_gap": return { key: "unknown:knowledge-gap", title: "会社の決まり・手順・仕組みの知識が足りない（ブレインの自己申告）", area: "brain" };
    case "exam_regression": { const raw = String(key).split(":")[0]; let sw = raw.toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 40); if (!/[a-z0-9]/.test(sw)) { let h = 0; for (const ch of raw) h = (h * 31 + ch.codePointAt(0)!) >>> 0; sw = `j${h.toString(36)}`; } /* 日本語だけの名前は短い印に */ return { key: `exam-regression:${sw}`, title: `試験で悪化した直し（${String(key).split(":")[0]}）`, area: "exam" }; }
    default: return null;
  }
}

/** まとめた分からない事（kind・key・数・例の番 id・行の id）から弱い所の印を作る */
export function weaknessHitsFromUnknownAggs(aggs: ReadonlyArray<{ kind: string; key: string; label?: string; n: number; refs?: ReadonlyArray<{ turn_id?: number }>; lastAt?: string | null }>, unknownIdOf: (kind: string, key: string) => number | undefined = () => undefined): WeaknessHit[] {
  const out: WeaknessHit[] = [];
  for (const a of aggs) {
    const w = weaknessKeyForUnknown(a.kind, a.key);
    if (!w || !(a.n > 0)) continue;
    const turnIds = (a.refs ?? []).map((r) => r.turn_id).filter((x): x is number => typeof x === "number");
    const uid = unknownIdOf(a.kind, a.key);
    // 題は型の名前（決まった札）だけ: 自信の理由の日本語・つなぎの名前（切れの型より前）
    const lbl = String(a.label ?? "").slice(0, 40);
    const title = a.kind === "low_confidence_reason" && lbl ? `下書きの自信が低い（${lbl}）` : a.kind === "watch_break" && lbl ? `つなぎの切れ（${lbl.split("：")[0]}）` : w.title;
    out.push({ ...w, title, n: a.n, evidence: { ...(turnIds.length ? { watch_turn_ids: turnIds } : {}), ...(typeof uid === "number" ? { unknown_ids: [uid] } : {}) }, at: a.lastAt ?? undefined });
  }
  return out;
}

/** 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「案B でよい。夜の入口の結果に byKey を足す。表と列は足さない。既定 on で、=off で止められるようにする」）:
 *  夜の入口の1回で、弱い所の鍵ごとに出た数。寄せ方は表に足すのと同じ（weaknessHitsFromUnknownAggs → aggregateWeaknessHits＝upsertWeaknessHits の nThisRun と同じ数え）。
 *  表の通算（occurrences）は減らないので、今出ている順に並ばない＝夜ごとの数を cron_run_logs に残し、朝が直近14日の窓の分を足して通算と並べる（scripts/lib/weakness-bridge.ts）。
 *  テストの会話の印（ref.conversation_id がテストの会話）は数えない（通算は今までどおり全部を足す）。返すのは鍵と数だけ（文・会話 id は入れない） */
export function weaknessNightCountsOf(
  hits: ReadonlyArray<{ kind: string; key: string; label?: string; ref?: { conversation_id?: string | null } | null }>,
  isTest: (conversationId: string | null | undefined) => boolean,
): { byKey: Record<string, number>; testDropped: number } {
  const aggs = new Map<string, { kind: string; key: string; label?: string; n: number }>();
  let testDropped = 0;
  for (const h of hits) {
    if (isTest(h.ref?.conversation_id ?? null)) { testDropped++; continue; }
    const k = `${h.kind}\u0000${h.key}`;
    const a = aggs.get(k) ?? { kind: h.kind, key: h.key, label: h.label, n: 0 };
    a.n++;
    aggs.set(k, a);
  }
  const byKey: Record<string, number> = {};
  for (const w of aggregateWeaknessHits(weaknessHitsFromUnknownAggs([...aggs.values()]))) byKey[w.key] = w.n ?? 1;
  return { byKey, testDropped };
}

// ─── まとめ・足し合わせ ──────────────────────────────────────────────────
const MAX_EV = 20;
function uniqCap<T>(xs: ReadonlyArray<T>, cap = MAX_EV): T[] { const out: T[] = []; for (const x of xs) { if (!out.includes(x)) out.push(x); if (out.length >= cap) break; } return out; }
/** 新しい印を前に、種類ごと20まで */
export function mergeEvidence(oldEv: WeaknessEvidence | null | undefined, add: WeaknessEvidence): WeaknessEvidence {
  const o = oldEv ?? {};
  // 2026-11-13: 決まった配列の欄の外（印・次の一手・持ち主・作業員の書き込み）は残す（旧は足すたびに消えていた）。足す側の値が先
  const KNOWN = new Set(["exam_qids", "exam_labels", "watch_turn_ids", "unknown_ids", "owners", "exam_reps", "reopened"]);
  const out: WeaknessEvidence = {};
  for (const [k, v] of Object.entries(o)) if (!KNOWN.has(k) && v !== undefined) out[k] = v;
  for (const [k, v] of Object.entries(add)) if (!KNOWN.has(k) && v !== undefined) out[k] = v;
  const qids = uniqCap([...(add.exam_qids ?? []), ...(o.exam_qids ?? [])]); if (qids.length) out.exam_qids = qids;
  const labels = uniqCap([...(add.exam_labels ?? []), ...(o.exam_labels ?? [])]); if (labels.length) out.exam_labels = labels;
  const turns = uniqCap([...(add.watch_turn_ids ?? []), ...(o.watch_turn_ids ?? [])]); if (turns.length) out.watch_turn_ids = turns;
  const uids = uniqCap([...(add.unknown_ids ?? []), ...(o.unknown_ids ?? [])]); if (uids.length) out.unknown_ids = uids;
  const owners = uniqCap([...(add.owners ?? []), ...(o.owners ?? [])]); if (owners.length) out.owners = owners;
  const reps = uniqCap([...(add.exam_reps ?? []), ...(o.exam_reps ?? [])]); if (reps.length) out.exam_reps = reps;
  const reo = uniqCap([...(add.reopened ?? []), ...(o.reopened ?? [])]); if (reo.length) out.reopened = reo;
  return out;
}

/** 同じ鍵をまとめる（数は足す・印は合わせる） */
export function aggregateWeaknessHits(hits: ReadonlyArray<WeaknessHit>): WeaknessHit[] {
  const m = new Map<string, WeaknessHit>();
  for (const h of hits) {
    if (!isWeaknessKey(h.key)) continue;
    const a = m.get(h.key);
    if (!a) { m.set(h.key, { ...h, n: h.n ?? 1, evidence: mergeEvidence(null, h.evidence) }); continue; }
    a.n = (a.n ?? 1) + (h.n ?? 1);
    a.evidence = mergeEvidence(h.evidence, a.evidence); // 回の中は出た順
    if (h.at && (!a.at || h.at > a.at)) a.at = h.at;
  }
  return [...m.values()].sort((a, b) => (b.n ?? 1) - (a.n ?? 1));
}

/** 既存の行と足し合わせる（新しい鍵は open で作る・状態・題・原因は人が付けた物を残す） */
export function mergeWeaknessRow(existing: WeaknessRow | null, h: WeaknessHit, nowIso: string): WeaknessRow {
  const at = h.at ?? nowIso;
  if (!existing) {
    return { key: h.key, title: h.title, area: h.area, symptom: h.symptom ?? null, root_cause: null, status: "open", fix_ref: null,
      evidence: withGuessedTier(mergeEvidence(null, h.evidence), h.key, h.area), occurrences: h.n ?? 1, first_seen: at, last_seen: at };
  }
  // 2026-11-06 統括役: 直した行に同じ key が当たったら同じ行に足し、status を open に戻して再発の印（evidence.reopened）を付ける。見送り（wont_fix）・作業中はそのまま
  const reopen = existing.status === "fixed";
  const ev = withGuessedTier(mergeEvidence(existing.evidence, h.evidence), existing.key, existing.area);
  if (reopen) ev.reopened = [`${at} 直し:${existing.fix_ref ?? "なし"}`, ...(ev.reopened ?? [])].slice(0, 20);
  return { ...existing, ...(reopen ? { status: "open" as const } : {}), evidence: ev, occurrences: (existing.occurrences ?? 0) + (h.n ?? 1),
    first_seen: existing.first_seen ?? at, last_seen: existing.last_seen && existing.last_seen > at ? existing.last_seen : at };
}

/** 試験のまとめの表示: この回で触った弱い所（未着手・作業中＝まだ開いている物と、直したのに再び出た物） */
export function renderTouchedWeaknesses(rows: ReadonlyArray<Pick<WeaknessRow, "key" | "title" | "status" | "occurrences" | "fix_ref">>, nThisRun: Readonly<Record<string, number>>, reopened: ReadonlySet<string> = new Set()): string {
  const touched = rows.filter((r) => nThisRun[r.key]);
  if (!touched.length) return "弱い所の台帳: この回で触った物なし";
  const open = touched.filter((r) => (r.status === "open" || r.status === "in_progress") && !reopened.has(r.key)).sort((a, b) => (nThisRun[b.key] ?? 0) - (nThisRun[a.key] ?? 0));
  const back = touched.filter((r) => r.status === "fixed" || reopened.has(r.key));
  const lines = [`弱い所の台帳: この回で触った物 ${touched.length}（開いている ${open.length}${back.length ? `・直したのに再び ${back.length}` : ""}）`];
  for (const r of open) lines.push(`  [${STATUS_JA[r.status]}] ${r.title}: この回 ${nThisRun[r.key]}・通算 ${r.occurrences}（${r.key}）${r.fix_ref ? ` → ${r.fix_ref}` : ""}`);
  for (const r of back) lines.push(`  ⚠ [${reopened.has(r.key) ? "再発・open に戻した" : "直した"}] ${r.title}: この回 ${nThisRun[r.key]}（${r.key}）${r.fix_ref ? ` 直し: ${r.fix_ref}` : ""}`);
  return lines.join("\n");
}

// ─── 入る時点の印（2026-11-13 作業員1・竹内さん「弱い部分を見つけたら具体的に細かく細分化するようになっているか」）──────
//   新しい行・印の無い行に、決まった推定（LLM なし）で 印（土台／細分化）・具体の次の一手・持ち主・束を付け、tier_guess=true を残す。
//   推定は key の頭と area から（11/13 朝に作業員1 が122行に付けた12の束の親と、conductor-linkage の持ち主の表に合わせた）。推定できない物は「要確認」
type TierGuess = { tier: WeaknessTier; group: string | null; owner: string | null; next: string | null };
const GROUP_NEXT: Record<string, { tier: WeaknessTier; owner: string; parent: number; next: string }> = {
  G1: { tier: "土台", owner: "作業員1・作業員4", parent: 680, next: "材料の帳面（電話・内覧の場・管理会社の結果・会社の事実・物件の資料・こちら側）のどれが空かを決め、入口で取りに行く物とスタッフしか知らない＝AIX の物に分ける" },
  G2: { tier: "細分化", owner: "統括役（brain）・作業員7", parent: 280, next: "返信か AIX かの決め方を「場面×依頼の種類」の表のどのセルの外れかに分け、竹内さんの番の数でそのセルの線を決める" },
  G5: { tier: "細分化", owner: "作業員4・作業員5", parent: 593, next: "入口の統括のどの欄（誘導先・対象・したい事と強さ・こちら側の状態）が粗いかを決め、その欄を足して分ける" },
  G6: { tier: "細分化", owner: "作業員10・作業員9", parent: 698, next: "文の統括の「役目×場面→出す値・順位・出さない値」と形の欄のどれが無いかを決めて足す" },
  G7: { tier: "細分化", owner: "作業員9", parent: 684, next: "最終チェックのどの表・どの語（安全の線か文体の候補か）で外れたかを分けて、その表を直す" },
  G8: { tier: "土台", owner: "作業員1・作業員25", parent: 101, next: "AIX の文の入力に要るスタッフの確かめた事実の欄が届いているかを確かめ、無い事は書かない形にする" },
  G9: { tier: "細分化", owner: "統括役（自信の点）", parent: 23, next: "下書きの自信の理由を1つ決め、その理由ごとの扱い（指摘・日時・会話に無い事実・規則の上書き）に分ける" },
  G10: { tier: "土台", owner: "作業員1", parent: 25, next: "つなぎに要る記録（約束の中身・押したピッカー・済みの印）のどれが無いかを決めて台帳に揃える" },
  G11: { tier: "土台", owner: "作業員8", parent: 677, next: "試験・物差しのどの土台（今の一手と後の AIX の分け・記録・写し・守り）の外れかを決めて直す" },
  G12: { tier: "土台", owner: "統括役（記録）", parent: 678, next: "判断の理由・型ごとの数のどの記録が無いかを決めて残す" },
};
const KEY_GROUP: Array<{ re: RegExp; group: string }> = [
  { re: /^exam-stage:(?:writer|compose)/, group: "G6" }, { re: /^exam-stage:final/, group: "G7" }, { re: /^exam-stage:/, group: "G2" },
  { re: /^unknown:low-confidence:/, group: "G9" },
  { re: /^unknown:aix-turn:/, group: "G2" }, // 2026-12-27 #1874: スタッフしか知らない事が要った番＝返信か AIX か（約束か）の決め方
  { re: /^unknown:(?:material|company|staff-only|knowledge)|^memory:unknown|^data:|^rest20:|^miss\d+:material/, group: "G1" },
  { re: /^watch-break:/, group: "G10" },
  { re: /^aix-text:|^aix:/, group: "G8" },
  { re: /^exam(?:-regression|-near|-guards|-q\d+)?[:-]|^exam:/, group: "G11" },
  { re: /^(?:conductor:|meeting-gap:conductor|focus:)/, group: "G5" },
  { re: /^fc:|^shadow-gate:|^auto-gate:/, group: "G7" },
  { re: /^(?:writer:|compose:|owner-fb:)|^miss\d+:writer/, group: "G6" },
  { re: /^(?:prod-miss:|reflect:|exam-miss:path|meeting-gap:brain|two-stage)/, group: "G2" },
  { re: /^memory:/, group: "G12" },
];
export function guessWeaknessTier(key: string, area: WeaknessArea): TierGuess {
  const hit = KEY_GROUP.find((g) => g.re.test(key));
  const gid = hit?.group ?? (area === "exam" ? "G11" : area === "memory" ? "G12" : null);
  if (!gid) return { tier: "要確認", group: null, owner: null, next: null };
  const g = GROUP_NEXT[gid];
  return { tier: g.tier, group: gid, owner: g.owner, next: g.next };
}
/** 印の無い行に推定の印を足す（印がある・作業員が書いた行は変えない） */
export function withGuessedTier(ev: WeaknessEvidence, key: string, area: WeaknessArea): WeaknessEvidence {
  if (ev.tier) return ev;
  const g = guessWeaknessTier(key, area);
  return { ...ev, tier: g.tier, tier_guess: true, ...(g.next ? { next: g.next } : {}), ...(g.owner ? { owner: g.owner } : {}), ...(g.group ? { group: g.group, group_parent: GROUP_NEXT[g.group].parent } : {}) };
}

// ─── 印なしの見張り（2026-11-15 作業員I・竹内さん 11/13「見つけた弱い所は、土台／細分化の印と次の一手まで決めて持ち主に直させる」）──
//   印なし＝開いている行で、印（土台／連携／細分化）が無いか「要確認」、または次の一手が空。
//   推定の印だけ（tier_guess）＝印はあるが人が決めていない。試験の外れの行（exam-stage:）は数が多く推定で足りるので数えない。
type MarkRow = Pick<WeaknessRow, "key" | "status" | "evidence" | "first_seen">;
const isOpenRow = (r: Pick<WeaknessRow, "status">) => r.status === "open" || r.status === "in_progress";
export function isUnmarkedWeakness(r: MarkRow): boolean {
  const ev = r.evidence ?? {};
  return !ev.tier || ev.tier === "要確認" || !String(ev.next ?? "").trim();
}
/** 毎朝の拾い上げの1行。新しく入った行（first_seen が sinceHours 以内）に印なしがある時だけ文を返す（無ければ空文字＝今までの出力のまま） */
export function unmarkedWeaknessLine(rows: ReadonlyArray<MarkRow>, nowIso: string, sinceHours = 24): string {
  const open = rows.filter((r) => isOpenRow(r) && !r.key.startsWith("exam-stage:"));
  const since = Date.parse(nowIso) - sinceHours * 3600_000;
  const fresh = open.filter((r) => r.first_seen && Date.parse(r.first_seen) >= since);
  const freshUnmarked = fresh.filter(isUnmarkedWeakness);
  if (!freshUnmarked.length) return "";
  const allUnmarked = open.filter(isUnmarkedWeakness).length;
  const guessOnly = fresh.filter((r) => !isUnmarkedWeakness(r) && r.evidence?.tier_guess).length;
  // 新しく入った行の印を3つで数える（直す順 土台→連携→細分化・KB fb171011）
  const byTier = WEAKNESS_TIERS.map((t) => `${t} ${fresh.filter((r) => !isUnmarkedWeakness(r) && r.evidence?.tier === t).length}`).join("・");
  return `印なし ${freshUnmarked.length}行（新しく入った ${sinceHours}時間 ${fresh.length}行: ${byTier}・印なし ${freshUnmarked.length}${guessOnly ? `・うち推定の印だけ ${guessOnly}行` : ""}・開いている行の全体で印なし ${allUnmarked}行）:${freshUnmarked.slice(0, 8).map((r) => r.key).join(", ")}${freshUnmarked.length > 8 ? " ほか" : ""}`;
}
/** 人が決めた印を evidence に足す（推定の印 tier_guess は外す・他の欄は消さない） */
export type WeaknessMark = { tier: WeaknessTier; next: string; owner?: string; cause?: WeaknessCause; by?: string };
export function applyWeaknessMark(ev: WeaknessEvidence | null | undefined, m: WeaknessMark, nowIso: string): WeaknessEvidence {
  if (!WEAKNESS_TIERS.includes(m.tier)) throw new Error(`印は ${WEAKNESS_TIERS.join("/")}: ${m.tier}`);
  if (!m.next.trim()) throw new Error("次の一手が空");
  if (m.cause && !WEAKNESS_CAUSES.includes(m.cause)) throw new Error(`原因は ${WEAKNESS_CAUSES.join("/")}: ${m.cause}`);
  const { tier_guess: _drop, ...rest } = ev ?? {};
  void _drop;
  return { ...rest, tier: m.tier, next: m.next.trim(), ...(m.owner ? { owner: m.owner } : {}), ...(m.cause ? { cause: m.cause } : {}), marked_at: nowIso, ...(m.by ? { marked_by: m.by } : {}) };
}
