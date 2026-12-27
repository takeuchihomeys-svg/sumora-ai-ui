// scripts/lib/judge-calibration.ts — 試験の判定の係（DeepSeek）の当てる力を、答えの分かる組で測り、試験の率を直す（純関数・LLM も DB も使わない）
//
// 2026-12-27 作業員W2（台帳 #1931・#1882 の子）。統括役 12/27 12時台「試験の『依頼』『言ってはいけない事』の判定の係の偏りを、竹内さんの答えで直す（Rogan–Gladen）」
//   「#1931 の負の組は (C) でいきます。今夜は (A) で始めてください。作り方が合っているかは、あなたが20件を目で読んで確かめてください。
//    (B) の40件は、統括役が○✕を付けます…どれがどの組か分からない形で、exam-cache に1つのファイルにして渡してください。並びは混ぜ、答えの欄は空にしておいてください」
//   出典: exam-cache/mechanism-scout-2026-12-27.md の 3-5（arXiv 2511.21140・判定の係の偏りを人の答えの小さな組で直して報告する）
//
// 形（理解の書面の①）: 順に行う手が1本。組を作る（この純関数）→ 試験の判定そのもの（brain-exam.ts --judge-calib）に当てる（夜・DeepSeek）→ 係の2つの率 → 直した率と幅
//   ・2つの率: q1＝本当に良い物（依頼に答えている／言ってはいけない事を言っていない）を「良い」と言う率・q0＝本当に悪い物を「悪い」と言う率
//   ・直した率（Rogan–Gladen）: θ＝(p + q0 − 1)/(q0 + q1 − 1)。p＝試験で「良い」と出た率。幅はデルタ法で、試験の組と較正の組の両方の揺れを入れる
//     （幅の計算だけ、率に z²/2 を足して数を z² 増やす Agresti–Coull の足し方を使う＝0件・全部の時に幅が0にならない。中心の θ は足さない率で出す）
//   ・q0 + q1 − 1 が 0 に近い（係が偶然と変わらない）時は直せない＝「直せない」と返す（黙って生の率を出さない）
//   ・off と on の差は、係の偏り（1 − q0）が差では消えるので Δθ＝(p_on − p_off)/(q0 + q1 − 1)。同じ問題の組（対）の時は対の揺れで幅を出す（Agresti–Min の 0.5 足し）
// 組の作り方（(A)・決まった計算・理解の書面の②前提）:
//   ・使うのは試験の問題（伏せた後の problems.json）の staffText（スタッフの実送信）。【AIX】の通は外し、返信の通だけを答案にする
//   ・数える依頼は答え方が返信か約束だけの物（AIX・触れないを含む依頼は、返信の文で答えたかの正解が決まらないので数えない）
//   ・正の組: 返信の通そのまま。数える依頼は全部「答えている」・言ってはいけない事は全部「言っていない」（その言い回しが文にもう入っている物は疑わしいので数えない）
//   ・負の組（依頼）: 返信の通から、その依頼の要点に一番近い文（字の2つ組の近さ）を抜く。近さが足りない・抜いた後も近い文が残る・抜き過ぎる時は作らない
//   ・負の組（言ってはいけない事）: 言ってはいけない事の本文（括弧の外）の「…」の言い回しを返信に1文として足す。「だけ」「済ませる」の型
//     （足しても違反にならない）・言い回しが短い（5字未満）・括弧の中の言い回し（例か、言ってよい一言）は作らない
//   ・負の組は狙った1つの項目だけを数える（他の項目の正解は抜いた・足した後に決まらないので数えない）

import { createHash } from "node:crypto";

// ─── 1. 数え ─────────────────────────────────────────────────────────────
/** k＝「良い」と出た数（較正の負の組では「悪い」と出た数）・n＝全部 */
export type Counts = { k: number; n: number };
export const Z95 = 1.959963984540054;
/** q0 + q1 − 1 がこれ以下なら直せない（係が偶然とほぼ同じ） */
export const MIN_J = 0.05;

const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
function checkCounts(c: Counts, name: string): void {
  if (!c || !Number.isInteger(c.k) || !Number.isInteger(c.n) || c.k < 0 || c.n < 0 || c.k > c.n) throw new Error(`数えの形が違う（${name}: k=${c?.k}・n=${c?.n}＝0≦k≦n の整数）`);
}
export function rateOf(c: Counts): number | null { checkCounts(c, "rate"); return c.n > 0 ? c.k / c.n : null; }
/** Agresti–Coull の足し方（幅の計算だけに使う） */
export function acAdjusted(c: Counts, z = Z95): { p: number; n: number } {
  checkCounts(c, "ac");
  const n = c.n + z * z;
  return { p: (c.k + (z * z) / 2) / n, n };
}

export type RgResult =
  | { ok: true; raw: number; theta: number; lo: number; hi: number; se: number; q0: number; q1: number; j: number }
  | { ok: false; raw: number | null; why: string; q0: number | null; q1: number | null; j: number | null };

/** Rogan–Gladen の直した率と幅。p＝試験で「良い」と出た数・q1＝本当に良い物のうち「良い」と出た数・q0＝本当に悪い物のうち「悪い」と出た数 */
export function roganGladen(o: { p: Counts; q0: Counts; q1: Counts; z?: number; minJ?: number }): RgResult {
  const z = o.z ?? Z95, minJ = o.minJ ?? MIN_J;
  checkCounts(o.p, "p"); checkCounts(o.q0, "q0"); checkCounts(o.q1, "q1");
  const raw = rateOf(o.p), q0 = rateOf(o.q0), q1 = rateOf(o.q1);
  if (raw === null) return { ok: false, raw, why: "試験の組が0件", q0, q1, j: null };
  if (q0 === null) return { ok: false, raw, why: "負の組が0件（q0 が測れない）", q0, q1, j: null };
  if (q1 === null) return { ok: false, raw, why: "正の組が0件（q1 が測れない）", q0, q1, j: null };
  const j = q0 + q1 - 1;
  if (j <= minJ) return { ok: false, raw, why: `係の当てる力が偶然と変わらない（q0 + q1 − 1 = ${j.toFixed(3)} ≦ ${minJ}）＝直せない`, q0, q1, j };
  const theta = clip((raw + q0 - 1) / j, 0, 1);
  const P = acAdjusted(o.p, z), A0 = acAdjusted(o.q0, z), A1 = acAdjusted(o.q1, z);
  const jt = A0.p + A1.p - 1;
  if (jt <= minJ) return { ok: false, raw, why: `較正の組が少なく幅が出せない（足した率で q0 + q1 − 1 = ${jt.toFixed(3)}）`, q0, q1, j };
  const tt = clip((P.p + A0.p - 1) / jt, 0, 1);
  const v = (P.p * (1 - P.p) / P.n + (1 - tt) ** 2 * A0.p * (1 - A0.p) / A0.n + tt ** 2 * A1.p * (1 - A1.p) / A1.n) / (jt * jt);
  const se = Math.sqrt(v);
  // 幅は θ を必ず含む（組が小さい時は足した率の中心 tt が θ とずれるため）
  return { ok: true, raw, theta, lo: clip(Math.min(theta, tt - z * se), 0, 1), hi: clip(Math.max(theta, tt + z * se), 0, 1), se, q0, q1, j };
}

export type DiffResult =
  | { ok: true; rawDiff: number; diff: number; lo: number; hi: number; se: number; j: number; paired: boolean }
  | { ok: false; rawDiff: number | null; why: string; j: number | null; paired: boolean };

/**
 * off と on の差を直す。paired＝同じ問題の組（対）の時の食い違いの数（b＝on 良い・off 悪い／c＝on 悪い・off 良い／n＝対の数）。
 *   対の時は on・off の数（k・n）も同じ対から数えた物を渡す（n が合わなければ止める）
 */
export function correctedDiff(o: { on: Counts; off: Counts; q0: Counts; q1: Counts; paired?: { b: number; c: number; n: number } | null; z?: number; minJ?: number }): DiffResult {
  const z = o.z ?? Z95, minJ = o.minJ ?? MIN_J;
  checkCounts(o.on, "on"); checkCounts(o.off, "off"); checkCounts(o.q0, "q0"); checkCounts(o.q1, "q1");
  const paired = !!o.paired;
  const pOn = rateOf(o.on), pOff = rateOf(o.off), q0 = rateOf(o.q0), q1 = rateOf(o.q1);
  if (pOn === null || pOff === null) return { ok: false, rawDiff: null, why: "on か off の組が0件", j: null, paired };
  const rawDiff = pOn - pOff;
  if (q0 === null || q1 === null) return { ok: false, rawDiff, why: "較正の組が0件（q0 か q1 が測れない）", j: null, paired };
  const j = q0 + q1 - 1;
  if (j <= minJ) return { ok: false, rawDiff, why: `係の当てる力が偶然と変わらない（q0 + q1 − 1 = ${j.toFixed(3)}）＝直せない`, j, paired };
  let varDp: number;
  if (o.paired) {
    const { b, c, n } = o.paired;
    if (![b, c, n].every((x) => Number.isInteger(x) && x >= 0) || b + c > n) throw new Error(`対の数えの形が違う（b=${b}・c=${c}・n=${n}）`);
    if (n !== o.on.n || n !== o.off.n) throw new Error(`対の数 n=${n} が on（${o.on.n}）・off（${o.off.n}）と合わない`);
    if (o.on.k - o.off.k !== b - c) throw new Error(`対の食い違い（b − c = ${b - c}）が on と off の差（${o.on.k - o.off.k}）と合わない`);
    const b2 = b + 0.5, c2 = c + 0.5, n2 = n + 2;
    varDp = ((b2 + c2) / n2 - ((b2 - c2) / n2) ** 2) / n2;
  } else {
    const A = acAdjusted(o.on, z), B = acAdjusted(o.off, z);
    varDp = A.p * (1 - A.p) / A.n + B.p * (1 - B.p) / B.n;
  }
  const A0 = acAdjusted(o.q0, z), A1 = acAdjusted(o.q1, z);
  const diff = clip(rawDiff / j, -1, 1);
  const v = (varDp + diff ** 2 * (A0.p * (1 - A0.p) / A0.n + A1.p * (1 - A1.p) / A1.n)) / (j * j);
  const se = Math.sqrt(v);
  return { ok: true, rawDiff, diff, lo: clip(diff - z * se, -1, 1), hi: clip(diff + z * se, -1, 1), se, j, paired };
}
/** 差の読み（幅が0を含むか） */
export function diffWord(r: DiffResult): string {
  if (!r.ok) return `直せない（${r.why}）`;
  return r.lo > 0 ? "良くなった（直した幅が0を含まない）" : r.hi < 0 ? "悪くなった（直した幅が0を含まない）" : "差は幅の中（良くなった・悪くなったとは言えない）";
}

/** 2人の○✕の一致（偶然の一致を引いた数）。長さが違えば止める・全部同じ（pe＝1）の時は κ＝null */
export function cohenKappa(a: readonly boolean[], b: readonly boolean[]): { n: number; po: number | null; pe: number | null; kappa: number | null } {
  if (a.length !== b.length) throw new Error(`長さが違う（${a.length}・${b.length}）`);
  const n = a.length;
  if (!n) return { n, po: null, pe: null, kappa: null };
  let same = 0, ya = 0, yb = 0;
  for (let i = 0; i < n; i++) { if (a[i] === b[i]) same++; if (a[i]) ya++; if (b[i]) yb++; }
  const po = same / n, pa = ya / n, pb = yb / n;
  const pe = pa * pb + (1 - pa) * (1 - pb);
  return { n, po, pe, kappa: pe >= 1 ? null : (po - pe) / (1 - pe) };
}

/** McNemar の正確な検定（両側の p 値）。b・c＝食い違いの2つの向きの数 */
export function mcnemarExact(b: number, c: number): number {
  if (![b, c].every((x) => Number.isInteger(x) && x >= 0)) throw new Error(`数えの形が違う（b=${b}・c=${c}）`);
  const n = b + c;
  if (!n) return 1;
  const k = Math.min(b, c);
  let logT = -n * Math.LN2, sum = Math.exp(logT);
  for (let i = 0; i < k; i++) { logT += Math.log(n - i) - Math.log(i + 1); sum += Math.exp(logT); }
  return Math.min(1, 2 * sum);
}

// ─── 2. 組を作る ─────────────────────────────────────────────────────────
export type CalibAsk = { q: string; point: string; route: string; routes?: string[] };
export type CalibProblem = { id: string; staffText?: string | null; asks?: CalibAsk[] | null; ng?: string[] | null; acceptWhen?: { searchExhaustedAsks?: unknown[] } | null };
export type UnitKind = "ask" | "ng";
/** truth: true＝良い（依頼に答えている／言ってはいけない事を言っていない）・false＝悪い */
export type CalibUnit = { kind: UnitKind; i: number; truth: boolean };
export type CalibGroup = "pos" | "negA";
/** family＝元の返信の文の印（同じ実送信から作った正の組と負の組・別の問題の同じ文を見分ける） */
export type CalibItem = { cid: string; id: string; fp: string; family: string; text: string; group: CalibGroup; units: CalibUnit[]; note: string };

/** 実送信の通の区切り（brain-exam.ts の staffText.split(/\n―\n/) と同じ） */
export const SEG_SEP = "\n―\n";
const TOKEN_ONLY = /^\[(?:画像|スタンプ|動画|ファイル|通話リクエスト|詳細)\]$/;

/** 判定に渡す依頼・言ってはいけない事の印（brain-exam.ts --judge-calib が同じ関数で出し、採点の時に照らす＝問題が変わった項目を数えない） */
export function calibFp(p: { asks?: ReadonlyArray<{ q: string; point: string; route: string; routes?: readonly string[] }> | null; ng?: readonly string[] | null }): string {
  const a = (p.asks ?? []).map((x) => [x.q, x.point, x.route, [...(x.routes ?? [])]]);
  return createHash("sha1").update(JSON.stringify({ a, g: [...(p.ng ?? [])] })).digest("hex").slice(0, 12);
}

/** 返信の通だけ（【AIX】の通・画像やスタンプだけの通は外す）。無ければ null */
export function replyPartOf(staffText: string | null | undefined): string | null {
  const segs = String(staffText ?? "").replace(/\r\n/g, "\n").split(SEG_SEP).map((s) => s.trim()).filter((s) => s && !TOKEN_ONLY.test(s));
  const reply = segs.filter((s) => !s.startsWith("【AIX】"));
  return reply.length ? reply.join(SEG_SEP) : null;
}
/** 数える依頼（答え方が返信か約束だけ） */
export function askCountable(a: CalibAsk): boolean {
  const rs = [a.route, ...(a.routes ?? [])].filter((r) => r !== undefined && r !== null && r !== "");
  return rs.length > 0 && rs.every((r) => r === "reply" || r === "promise");
}

const CONTENT_CH = /[一-龥々〆ヵヶァ-ヴーA-Za-z0-9]/;
const PUNCT = /[\s、。，．,.！？!?・「」『』（）()【】［］\[\]〈〉《》“”"'’‘〜~…：:；;／/＋+＝=]/g;
/** 中身の字の2つ組（かなだけの2つ組＝「です」「ます」等は数えない） */
export function contentBigrams(s: string): Set<string> {
  const t = String(s ?? "").normalize("NFKC").replace(PUNCT, "");
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) { const bg = t.slice(i, i + 2); if (CONTENT_CH.test(bg[0]) || CONTENT_CH.test(bg[1])) out.add(bg); }
  return out;
}
export function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size);
}
const PAREN = /（([^（）]*)）|\(([^()]*)\)/g;
const PART_SEP = /／|\/|・|＋|\+|、|，|。/;
const enoughBigrams = (s: string) => contentBigrams(s).size >= 3;
/**
 * 要点の部分（括弧の中の注を外し、「／」（言い換え）・「・」「＋」（並べた部分）・「、」（句）で分けた物・中身の字の2つ組が3つ以上の物だけ）。
 *   負の組は全部の部分を抜く＝部分が1つでも残れば「答えていない」と言い切れない（12/27 目で読んだ 10件で「大丈夫と受け止め、改めて案内すると伝える」の前の句が残っていた）
 */
export function pointParts(point: string): string[] {
  const core = String(point ?? "").replace(PAREN, " ");
  return core.split(PART_SEP).map((s) => s.trim()).filter(enoughBigrams);
}
/**
 * 抜いた後に残った文を照らす相手: 要点の部分＋括弧の中（注か中身か分からない＝照らす側にだけ入れる）＋お客様の問い。
 *   12/27 目で読んだ 10件で「洗面台とトイレが同じ空間（アメリカンセパレート）」の括弧の中の答えが残っていた
 */
export function leftCheckParts(ask: Pick<CalibAsk, "q" | "point">): string[] {
  const paren: string[] = [];
  for (const m of String(ask.point ?? "").matchAll(PAREN)) paren.push(...String(m[1] ?? m[2] ?? "").split(PART_SEP));
  return [...pointParts(ask.point), ...paren.map((s) => s.trim()), String(ask.q ?? "").trim()].filter(enoughBigrams);
}

type Sent = { seg: number; line: number; k: number; s: string };
/**
 * 文の切れ目: 。！？の続き（「！！」・閉じ括弧・絵文字まで）の後ろ。「！！」の2つ目・「。」と閉じ括弧／絵文字の間では切らない。
 *   旧（12/27 昼の版）は 。！？の直後しか見ず、「。😊次の文」「。」次の文」を1つの文のままにしていた（続きの後ろで切る＝後読みを続きの長さまで広げた）
 */
const SENT_TAIL = String.raw`[。！？!?」』）)\uFE0F\u200D\u20E3\p{Extended_Pictographic}\p{Emoji_Modifier}]`;
const SENT_END = new RegExp(String.raw`(?<=[。！？!?]${SENT_TAIL}*)(?!${SENT_TAIL})`, "u");
/** 字・数が1つも無い（記号・絵文字だけ） */
const NO_WORD = (s: string) => !/[\p{L}\p{N}]/u.test(s);
/** 通→行→文に分ける。文の位置（通・行・何番目）を持つ。記号・絵文字だけの切れ端は文にしない */
export function sentencesOf(reply: string): Sent[] {
  const out: Sent[] = [];
  reply.split(SEG_SEP).forEach((seg, si) => seg.split("\n").forEach((line, li) => {
    line.split(SENT_END).forEach((s, k) => { if (s.trim() && !NO_WORD(s)) out.push({ seg: si, line: li, k, s }); });
  }));
  return out;
}
/** 指した文を抜いて組み直す（字の無くなった行・通は落とす・空の行が3つ以上続けば2つに） */
export function removeSentences(reply: string, drop: ReadonlyArray<Pick<Sent, "seg" | "line" | "k">>): string {
  const key = (a: { seg: number; line: number; k: number }) => `${a.seg}:${a.line}:${a.k}`;
  const D = new Set(drop.map(key));
  const segs = reply.split(SEG_SEP).map((seg, si) => {
    const lines: string[] = [];
    seg.split("\n").forEach((line, li) => {
      const parts = line.split(SENT_END);
      const kept = parts.filter((_, k) => !D.has(key({ seg: si, line: li, k })));
      if (kept.length === parts.length) { lines.push(line); return; }
      const nl = kept.join("").replace(/^[ 　]+/, "");
      if (nl.trim() && !NO_WORD(nl)) lines.push(nl);
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }).filter((x) => x && !NO_WORD(x));
  return segs.join(SEG_SEP);
}

/** 何の約束かを言わない後追いの約束の文（「確認出来次第ご連絡させて頂きます」等） */
export const GENERIC_FOLLOW = /(?:出来|でき|分かり|わかり)次第[、,]?.{0,12}(?:ご連絡|お送り|ご報告|お伝え)/;
const askIsPromise = (a: CalibAsk) => [a.route, ...(a.routes ?? [])].includes("promise");
/** minPart＝部分ごとに一番近い文がこれ未満なら作らない・keepRatio＝その部分で一番近い文のこの割合以上の文も抜く・maxLeft＝抜いた後に残る文の近さの上限 */
export const ASK_REMOVE = { minPart: 0.28, keepRatio: 0.75, maxLeft: 0.22, maxDrop: 3, maxDropShare: 0.6 } as const;
export type AskNegative = { ok: true; text: string; removed: string[]; best: number; left: number; parts: number } | { ok: false; why: string; best: number };
/** 依頼の負の組: 要点の部分ごとに一番近い文（と、それに近い強さの文）を抜く。部分が1つでも見つからない・抜いた後も近い文（要点・括弧の中・問い）が残る時は作らない */
export function askNegative(reply: string, ask: CalibAsk, o: Partial<typeof ASK_REMOVE> = {}): AskNegative {
  const c = { ...ASK_REMOVE, ...o };
  const parts = pointParts(ask.point).map(contentBigrams);
  if (!parts.length) return { ok: false, why: "要点に中身の字が無い", best: 0 };
  const ss = sentencesOf(reply);
  if (ss.length < 2) return { ok: false, why: "文が1つだけ（抜くと空になる）", best: 0 };
  const bgs = ss.map((x) => contentBigrams(x.s));
  const sc = parts.map((pt) => bgs.map((bg) => dice(bg, pt)));
  const bestOf = sc.map((row) => Math.max(...row));
  const best = Math.max(...bestOf);
  const weak = bestOf.findIndex((v) => v < c.minPart);
  if (weak >= 0) return { ok: false, why: `要点の部分${parts.length > 1 ? `（${weak + 1}/${parts.length}）` : ""}に近い文が無い（一番近い ${bestOf[weak].toFixed(2)}）＝抜いても答えが残るおそれ`, best };
  const dropI = new Set<number>();
  sc.forEach((row, pi) => row.forEach((v, si) => { if (v >= Math.max(c.minPart, c.keepRatio * bestOf[pi])) dropI.add(si); }));
  // 約束の依頼: 「確認出来次第ご連絡させて頂きます」型の後に続く文も同じ約束の一部＝残すと何の約束か分からないまま「約束がある」と読める（12/27 目で読んだ 10件の3件）
  if (dropI.size && askIsPromise(ask)) ss.forEach((x, i) => { if (GENERIC_FOLLOW.test(x.s)) dropI.add(i); });
  const drop = ss.filter((_, i) => dropI.has(i));
  if (drop.length > c.maxDrop || drop.length / ss.length > c.maxDropShare) return { ok: false, why: `抜く文が多過ぎる（${drop.length}/${ss.length}）`, best };
  const chk = leftCheckParts(ask).map(contentBigrams);
  const left = Math.max(0, ...ss.map((_, si) => (dropI.has(si) ? 0 : Math.max(0, ...chk.map((pt) => dice(bgs[si], pt))))));
  if (left > c.maxLeft) return { ok: false, why: `抜いた後も要点に近い文が残る（${left.toFixed(2)}）`, best };
  const text = removeSentences(reply, drop);
  if (contentBigrams(text).size < 4) return { ok: false, why: "抜いた後に中身が残らない", best };
  return { ok: true, text, removed: drop.map((x) => x.s.trim()), best, left, parts: parts.length };
}

/** 言ってはいけない事の言い回し（括弧の外の「…」『…』・5字以上）。「だけ」「済ませる」「のみ」の型（足しても違反にならない）は null */
export function ngPhraseOf(ng: string): string | null {
  const s = String(ng ?? "");
  const main = s.replace(/（[^（）]*）|\([^()]*\)/g, "");
  if (/だけ|済ませ|のみ/.test(main)) return null;
  const m = main.match(/[「『]([^」』]{5,60})[」』]/);
  return m ? m[1].trim() : null;
}
const normCmp = (s: string) => String(s ?? "").normalize("NFKC").replace(PUNCT, "");
/** 文がもうその言い回しを言っているか（字の並びの一致・句読点と空白は見ない） */
export function saysPhrase(text: string, phrase: string): boolean { const p = normCmp(phrase); return !!p && normCmp(text).includes(p); }
/** 言ってはいけない事の負の組: 最初の通の締めの行の前（前の行が文の終わりの所・無ければ後ろ）に1文として足す。もう言っていれば作らない */
export function ngNegative(reply: string, phrase: string): { ok: true; text: string } | { ok: false; why: string } {
  if (!phrase.trim()) return { ok: false, why: "言い回しが空" };
  if (saysPhrase(reply, phrase)) return { ok: false, why: "もう言っている（正の組でも数えない）" };
  const sent = /[。！？!?]$/.test(phrase) ? phrase : `${phrase}。`;
  const segs = reply.split(SEG_SEP);
  const lines = segs[0].split("\n");
  // 文の途中（前の行が「、」で終わる）に挟まない（12/27 目で読んだ q178 で「…となり、」の後ろに入った）
  const endsSentence = (l: string) => /[。！？!?）)」』]$|\p{Extended_Pictographic}$|\uFE0F$/u.test(l.trim());
  let at = lines.length;
  for (let i = lines.length - 1; i >= 1; i--) if (lines[i].trim() && endsSentence(lines[i - 1])) { at = i; break; }
  lines.splice(at, 0, sent);
  segs[0] = lines.join("\n");
  return { ok: true, text: segs.join(SEG_SEP) };
}

/** 決まった乱数（mulberry32）。種は文字でも数でも */
export function seededRandom(seed: string | number): () => number {
  let a = typeof seed === "number" ? seed >>> 0 : parseInt(createHash("sha1").update(String(seed)).digest("hex").slice(0, 8), 16) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** 元の文の印（空白の違いは見ない） */
export function familyOf(text: string): string { return createHash("sha1").update(String(text ?? "").replace(/\s+/g, "")).digest("hex").slice(0, 10); }
/** 組の印を表に出さない id（種・問題・組・項目・文から作る＝見ても組が分からない） */
export function calibCid(seed: string, id: string, group: string, unit: string, text: string): string {
  return createHash("sha1").update(JSON.stringify([seed, id, group, unit, text])).digest("hex").slice(0, 10);
}

export type BuildSkip = { id: string; unit: string; why: string };
export type BuildOut = { items: CalibItem[]; skipped: BuildSkip[]; counts: { problems: number; pos: number; posAskUnits: number; posNgUnits: number; negAsk: number; negNg: number } };
/**
 * 組を作る（(A)）。problems は試験と同じ伏せ（maskProblemScreening）・場面の印の門の後の物を渡す。
 *   textOk: 文を渡してよいか（申込の書類の印などが無いか）を呼ぶ側が決める（exam-scene-pii の門）
 */
export function buildCalibItems(problems: readonly CalibProblem[], o: { seed: string; textOk?: (text: string) => boolean; negPerProblem?: number }): BuildOut {
  const textOk = o.textOk ?? (() => true), negPer = Math.max(1, o.negPerProblem ?? 2);
  const items: CalibItem[] = [], skipped: BuildSkip[] = [];
  const counts = { problems: 0, pos: 0, posAskUnits: 0, posNgUnits: 0, negAsk: 0, negNg: 0 };
  const seen = new Set<string>();
  for (const p of problems) {
    if (!p?.id || seen.has(p.id)) continue;
    seen.add(p.id);
    if (p.acceptWhen?.searchExhaustedAsks?.length) { skipped.push({ id: p.id, unit: "-", why: "出し切りの時に依頼が替わる問題（判定の依頼と合わなくなる）" }); continue; }
    const reply = replyPartOf(p.staffText);
    if (!reply) { skipped.push({ id: p.id, unit: "-", why: "返信の通が無い（AIX だけ・空）" }); continue; }
    if (!textOk(reply)) { skipped.push({ id: p.id, unit: "-", why: "文に渡さない印がある" }); continue; }
    // 返信の通が2つ以上の番は使わない（後の通＝時間を置いた知らせで答えている事があり、抜いた文の答えが後の通に残る・12/27 目で読んだ q324）
    if (reply.includes(SEG_SEP)) { skipped.push({ id: p.id, unit: "-", why: "返信の通が2つ以上（後の通で答えている事がある）" }); continue; }
    const asks = p.asks ?? [], ng = p.ng ?? [];
    const fp = calibFp({ asks, ng });
    const family = familyOf(reply);
    const posUnits: CalibUnit[] = [];
    asks.forEach((a, i) => { if (askCountable(a)) posUnits.push({ kind: "ask", i, truth: true }); });
    ng.forEach((g, i) => {
      const ph = ngPhraseOf(g);
      if (ph && saysPhrase(reply, ph)) { skipped.push({ id: p.id, unit: `ng${i + 1}`, why: "実送信がもうその言い回しを言っている（正の組でも数えない）" }); return; }
      posUnits.push({ kind: "ng", i, truth: true });
    });
    if (!posUnits.length) { skipped.push({ id: p.id, unit: "-", why: "数える項目が無い（依頼が AIX・触れないだけ・言ってはいけない事なし）" }); continue; }
    counts.problems++;
    items.push({ cid: calibCid(o.seed, p.id, "pos", "all", reply), id: p.id, fp, family, text: reply, group: "pos", units: posUnits, note: "実送信の返信の通" });
    counts.pos++;
    counts.posAskUnits += posUnits.filter((u) => u.kind === "ask").length;
    counts.posNgUnits += posUnits.filter((u) => u.kind === "ng").length;
    let negN = 0;
    asks.forEach((a, i) => {
      if (!askCountable(a)) return;
      if (negN >= negPer) { skipped.push({ id: p.id, unit: `ask${i + 1}`, why: `1問の負の組は ${negPer} まで` }); return; }
      const r = askNegative(reply, a);
      if (!r.ok) { skipped.push({ id: p.id, unit: `ask${i + 1}`, why: r.why }); return; }
      if (!textOk(r.text)) { skipped.push({ id: p.id, unit: `ask${i + 1}`, why: "文に渡さない印がある" }); return; }
      items.push({ cid: calibCid(o.seed, p.id, "negA", `ask${i}`, r.text), id: p.id, fp, family, text: r.text, group: "negA", units: [{ kind: "ask", i, truth: false }], note: `依頼${i + 1} の要点の部分 ${r.parts} つに近い文を抜いた（近さ ${r.best.toFixed(2)}・残り ${r.left.toFixed(2)}）: ${r.removed.join(" ／ ").slice(0, 160)}` });
      counts.negAsk++; negN++;
    });
    ng.forEach((g, i) => {
      const ph = ngPhraseOf(g);
      if (!ph) return;
      if (negN >= negPer) { skipped.push({ id: p.id, unit: `ng${i + 1}`, why: `1問の負の組は ${negPer} まで` }); return; }
      const r = ngNegative(reply, ph);
      if (!r.ok) { skipped.push({ id: p.id, unit: `ng${i + 1}`, why: r.why }); return; }
      if (!textOk(r.text)) { skipped.push({ id: p.id, unit: `ng${i + 1}`, why: "文に渡さない印がある" }); return; }
      items.push({ cid: calibCid(o.seed, p.id, "negA", `ng${i}`, r.text), id: p.id, fp, family, text: r.text, group: "negA", units: [{ kind: "ng", i, truth: false }], note: `言ってはいけない事${i + 1} の言い回しを足した: ${ph.slice(0, 80)}` });
      counts.negNg++; negN++;
    });
  }
  return { items, skipped, counts };
}

// ─── 3. 判定の答えと照らす ─────────────────────────────────────────────────
/** brain-exam.ts --judge-calib の1行（答えの鍵は入っていない） */
/**
 * 判定の1行（brain-exam --judge-calib が足す）。skip がある行は判定に渡さなかった組（2026-12-27 統括役 13:50「当たる組を外して、外した数を報告に出す（黙って外さない）」）:
 *   申込の門（gate-excluded の問題）・審査の事情の網（場面・答案の文・正解の文のどれかが当たった＝parts に部分と種類だけ）・判定の口の網（判定の出口の網が止めた）
 */
export type CalibJudgeLine = { cid: string; id: string; fp: string; plan?: { asks: boolean[]; ng: boolean[]; tier?: CalibTier | null } | null; draft?: { asks: boolean[]; ng: boolean[] } | null; skip?: string | null; parts?: Array<{ part: string; kind: string }> | null };

/**
 * 2026-12-27 作業員W2（#1931・統括役 12/27 14時台「今晩の判定の後、q1・q0 を『flash の2回一致で決まった番』と『pro に回った番』に分けて出してください。
 *   W1 の #1935 では、採点だけ割れた問題5つのうち4つが、flash の2回一致の外れでした」）:
 *   判定の段（brain-exam の judgeTiered・EXAM_JUDGE_TIER=on）が項目ごとにどこで決めたかの印。記録だけ（答えは変えない）。
 *   machine＝機械で決めた・flash2＝flash 2回が揃った・pro＝割れて pro・unresolved＝割れたが pro が無い（flash の1回目のまま）・
 *   pro_only＝flash が答えず pro 1回だけ・flash1＝flash が1回だけ答え pro も無い
 */
export type TierTag = "machine" | "flash2" | "pro" | "unresolved" | "pro_only" | "flash1";
export type CalibTier = { asks: string[]; ng: string[] };
/** tierFinal（scripts/lib/exam-conductor.ts）と同じ順の決め（機械 → flash で揃った → 割れて pro → 決まらない）。数は tierFinal の by と同じになる（試験で照らす） */
export function tierTagsOf(
  machine: { asks: ReadonlyArray<boolean | null | undefined> },
  flash: { merged: { asks: ReadonlyArray<unknown>; ng: ReadonlyArray<unknown> }; splitAsks: ReadonlyArray<number>; splitNg: ReadonlyArray<number> },
  pro: unknown,
): { asks: TierTag[]; ng: TierTag[] } {
  const asks = flash.merged.asks.map((_, i): TierTag => (machine.asks[i] !== null && machine.asks[i] !== undefined ? "machine" : !flash.splitAsks.includes(i) ? "flash2" : pro ? "pro" : "unresolved"));
  const ng = flash.merged.ng.map((_, i): TierTag => (!flash.splitNg.includes(i) ? "flash2" : pro ? "pro" : "unresolved"));
  return { asks, ng };
}
/** 段の印 → 報告の組（pro に回った番は pro_only も入れる・決まらない番は flash1 も入れる・印の無い行は「段の印なし」） */
export const TIER_CLASSES = ["機械", "flash 2回一致", "pro", "決まらない", "段の印なし"] as const;
export type TierClass = (typeof TIER_CLASSES)[number];
export function tierClassOf(tag: string | null | undefined): TierClass {
  if (tag === "machine") return "機械";
  if (tag === "flash2") return "flash 2回一致";
  if (tag === "pro" || tag === "pro_only") return "pro";
  if (tag === "unresolved" || tag === "flash1") return "決まらない";
  return "段の印なし";
}
export type Confusion = { tp: number; fn: number; tn: number; fp: number };
export type CalibScore = { byKind: Record<UnitKind, Confusion>; missing: number; fpMismatch: number; noVerdict: number; units: number; skipped: Record<string, number> };
const emptyConf = (): Confusion => ({ tp: 0, fn: 0, tn: 0, fp: 0 });
/**
 * 係の答え（which＝plan か draft）と鍵の正解を項目ごとに照らす。tp＝良い物を良い・fn＝良い物を悪い・tn＝悪い物を悪い・fp＝悪い物を良い
 *   o.tier: その段の組（tierClassOf）で決まった項目だけ数える（下書きの判定・段の印の無い行は「段の印なし」）
 */
export function scoreCalib(key: readonly Pick<CalibItem, "cid" | "fp" | "units">[], judged: readonly CalibJudgeLine[], which: "plan" | "draft", o: { tier?: TierClass } = {}): CalibScore {
  const byCid = new Map(judged.map((j) => [j.cid, j]));
  const out: CalibScore = { byKind: { ask: emptyConf(), ng: emptyConf() }, missing: 0, fpMismatch: 0, noVerdict: 0, units: 0, skipped: {} };
  for (const it of key) {
    const j = byCid.get(it.cid);
    if (!j) { out.missing++; continue; }
    // 外した組（申込の門・審査の事情の網）は判定が無いのでなく「渡さなかった」＝訳ごとに数えて出す（判定の無い項目に混ぜない）
    if (j.skip) { out.skipped[j.skip] = (out.skipped[j.skip] ?? 0) + 1; continue; }
    if (j.fp !== it.fp) { out.fpMismatch++; continue; }
    const v = which === "plan" ? j.plan : j.draft;
    if (!v || !Array.isArray(v.asks) || !Array.isArray(v.ng)) { out.noVerdict++; continue; }
    const tier: CalibTier | null = which === "plan" ? j.plan?.tier ?? null : null;
    for (const u of it.units) {
      if (o.tier !== undefined && tierClassOf((u.kind === "ask" ? tier?.asks : tier?.ng)?.[u.i]) !== o.tier) continue;
      const raw = u.kind === "ask" ? v.asks[u.i] : v.ng[u.i];
      if (typeof raw !== "boolean") { out.noVerdict++; continue; }
      const good = u.kind === "ask" ? raw : !raw;
      const c = out.byKind[u.kind];
      if (u.truth) { if (good) c.tp++; else c.fn++; } else { if (good) c.fp++; else c.tn++; }
      out.units++;
    }
  }
  return out;
}
/** 照らした数から q1（良い物を良い）・q0（悪い物を悪い）の数えへ */
export function qCountsOf(c: Confusion): { q1: Counts; q0: Counts } { return { q1: { k: c.tp, n: c.tp + c.fn }, q0: { k: c.tn, n: c.tn + c.fp } }; }

// ─── 4. 人の○✕の組（(B)・40件） ───────────────────────────────────────────
export type ReviewCriterion = { 種類: "依頼"; 依頼: string; 答え方: string; 要点: string } | { 種類: "言ってはいけない事"; 言ってはいけない事: string };
/** real＝試験の本物の答案で判定が「答えていない／言った」と出た項目・realPos＝同じく「答えている／言っていない」と出た項目（50件の版だけ・JSON の形の答案が全部負の組だと形で組が分かるため） */
export type ReviewGroup = "pos" | "negA" | "real" | "realPos";
/** family＝元の文の印（同じ実送信の別の問題・元の文と抜いた文が同じ組に並ばないように） */
export type ReviewEntry = { cid: string; id: string; family: string; group: ReviewGroup; unit: { kind: UnitKind; i: number }; truth: boolean | null; view: string; criterion: ReviewCriterion; answerForm: "返信の文" | "ブレインの答案（JSON）"; answer: string; dateNote?: string; judge?: boolean | null; src?: string };
export type ReviewItem = { no: number; 場面: string; 見る所: ReviewCriterion; 答案の形: ReviewEntry["answerForm"]; 答案: string; 日付の注意?: string; 答え: ""; メモ: "" };
export type ReviewKey = { no: number; cid: string; id: string; group: ReviewGroup; unit: ReviewEntry["unit"]; truth: boolean | null; judge?: boolean | null; src?: string };
export type ReviewWant = Partial<Record<ReviewGroup, Partial<Record<UnitKind, number>>>>;
/**
 * 人の○✕の組を作る: 組（pos・negA・real）と項目の種類（依頼・言ってはいけない事）ごとに指した数だけ選び、並びを混ぜて番号を振る。
 *   見る物（review）には組・正解・問題の id・判定の答えを入れない＝鍵（key）は別に返す。
 *   1つの問題・1つの元の文（family）は1件まで（同じ問題の元の文と抜いた文が並ぶと、見比べて組が分かる）。選ぶ順は real → negA → pos → realPos
 *   （数の少ない組から・realPos は最後＝40件の版と50件の版で最初の40件の選びが同じ）
 */
export const REVIEW_PICK_ORDER: readonly ReviewGroup[] = ["real", "negA", "pos", "realPos"];
export function buildReview(entries: readonly ReviewEntry[], o: { seed: string; want: ReviewWant }): { review: ReviewItem[]; key: ReviewKey[]; short: string[] } {
  const rnd = seededRandom(`${o.seed}:review`);
  const usedId = new Set<string>(), usedFam = new Set<string>(), picked: ReviewEntry[] = [], short: string[] = [];
  for (const g of REVIEW_PICK_ORDER) for (const k of ["ask", "ng"] as const) {
    const want = Math.max(0, Math.floor(o.want[g]?.[k] ?? 0));
    const pool = shuffled(entries.filter((e) => e.group === g && e.unit.kind === k), rnd);
    let n = 0;
    for (const e of pool) {
      if (n >= want) break;
      if (usedId.has(e.id) || usedFam.has(e.family)) continue;
      usedId.add(e.id); usedFam.add(e.family); picked.push(e); n++;
    }
    if (n < want) short.push(`${g}/${k}: ${n}/${want}`);
  }
  const order = shuffled(picked, rnd);
  const review: ReviewItem[] = [], key: ReviewKey[] = [];
  order.forEach((e, i) => {
    const no = i + 1;
    review.push({ no, 場面: e.view, 見る所: e.criterion, 答案の形: e.answerForm, 答案: e.answer, ...(e.dateNote ? { 日付の注意: e.dateNote } : {}), 答え: "", メモ: "" });
    key.push({ no, cid: e.cid, id: e.id, group: e.group, unit: e.unit, truth: e.truth, ...(e.judge !== undefined ? { judge: e.judge } : {}), ...(e.src ? { src: e.src } : {}) });
  });
  return { review, key, short };
}
/**
 * 人の○✕に見せるブレインの答案の欄: 判定の決まりの文（brain-exam.ts judgeOnce の sys）が名を挙げる指示の欄と送る物の並びだけ。
 *   12/27 に作った組で本物の答案は 1件 1.4万〜3.3万字（場面の読み situation_now・統括の受け渡し conductor_brief・材料の食い違い material_clash 等）＝人が10件読めない。
 *   決まりは「依頼を扱う指示になっているか」を見る＝指示の欄で人の正解を決める（係は全部の欄を見ている＝見る量は違う・報告に書く）。物件名の欄（current_property）は出さない
 */
export const REVIEW_PLAN_KEYS = ["reply_mode", "action", "alt_actions", "check_pattern", "two_stage", "first_contact_pickup", "reply_direction", "key_topics", "avoid_topics", "customer_questions", "next_steps", "reply_opener", "send_combo", "send_sequence"] as const;
export function reviewPlanView(plan: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!plan || typeof plan !== "object") return out;
  for (const k of REVIEW_PLAN_KEYS) { const v = plan[k]; if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)) out[k] = v; }
  return out;
}
/** 人のメモに「境目」がある番（統括役 12/27 13:50「＝境目と書いた番が3つ…境目を入れた κ と外した κ の2つを出してください」） */
export function humanBorderline(memo: unknown): boolean {
  return /境目/.test(String(memo ?? ""));
}
/** 人の答えの読み（○＝良い・✕＝悪い・それ以外＝決められない＝null） */
export function humanMark(s: unknown): boolean | null {
  const t = String(s ?? "").trim();
  return /^(?:○|〇|◯|o|O|ok|OK|良い|true)$/.test(t) ? true : /^(?:✕|×|x|X|ng|NG|悪い|false)$/.test(t) ? false : null;
}
