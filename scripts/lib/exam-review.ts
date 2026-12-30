// scripts/lib/exam-review.ts — 試験のたびの振り返りの1枚（#2079・統括役 12/30・純関数・LLM 0・DB 0）
//
// 竹内さん 12/29「試験のたびの振り返りを作ってよいで」（KB 8c118a18）・台帳 #2079 の【線】:
//   毎晩の本物の外れの組と off/on の比べの組の全部で、終わるたびに振り返りの1枚が出る・拾ったおかしい所が5つの訳のどれかに分かれる（分けられない 0）・
//   同じ型2回以上は柱の子の行・7日で1本以上の案が比べられる。
// 理解の書面:
//   ① 形＝順に行う手（② 拾う → ③ 分ける → 1枚に書く）。③ は分かれ道（上から最初に当たった訳を1つだけ）。
//   ② 前提＝入口は同じ回の off（main）と on の答案（scripts/brain-exam/results/<label>.jsonl）と meta。出口は数と問題の id だけ（文は残さない）。
//      例外: 片方に答案が無い問題は「比べられない」に数えて分けない（W2 #1918 (c) の一部落ちと同じ物）・対の env がスイッチの外で違う・版が違う。
//   ③ 入れ物＝この純関数と台本 scripts/exam-review.ts。訳は5つ＋分けられない（分けられない物も捨てずに数える＝④ 第2の竹内へ）。
//   ④ 言い直し＝試験のたびに「どこがおかしかったか」を拾い、「なぜか」を5つの訳に分け、同じ型が2回以上なら柱の子の行にする。
// ② 拾う（PickKind）:
//   worse      悪くなった（exam-brain の compareProblem が worse）
//   stuck      効くはずで変わらない（on で不合格のまま・試すスイッチの目当ての印が on で新しく出た＝直しは届いたのに外れ）
//   notReached 届かず（効くはずの問題 targets なのに、試すスイッチの目当ての印が on に1つも出ない）
// ③ 分ける（ReviewReason・上から最初に当たった物）:
//   物差しの誤り        対の env がスイッチの外で違う・版が違う・試すスイッチが off と on で同じ／片方の答案が失敗だけ／off の回の中で揺れる・前の回で揺れた問題／
//                       正解に疑いがある問題／採点の後に正解が変わった問題（今の正解で照らし直すと合否が変わる行がある・(F)）／
//                       試すスイッチが1本でその印が出ていないのに悪くなった（揺れか印の抜け）
//   届いていない        届かず（印が on に無い）／on の答案でブレインが材料の不足を書いた（exam-miss-layer の linkage）
//   組み合わせのぶつかり 悪くなった問題で、違うスイッチ2本以上の目当ての印（別々の印）が on で新しく出た
//   順番                後の手がブレインの正しい答え（生の答えの種類が正解）を外れに書き換えた／道は AIX のまま後の手が AIX の種類かピッカーだけを変えた（(C)）／
//                       統括の重点が外れの道を指した（exam-miss-layer の conductor）
//   土台が足りない      届いていて上書きも無いのに外れ（exam-miss-layer の brain＝判断・writer＝文）
//   分けられない        どれにも当たらない（悪くなった問題で印のある試すスイッチが1本も届いていない 等）
// 最初の見つけ（12/30）: 晩の組の答案に統括の重点（conductor_focus）が 0＝候補の表が CONDUCTOR_FOCUS を両方の組で =off にしていた（a720297b9 で直した）。
//   この振り返りの「順番:統括」は、その直しの後の晩から数えられる。
import { brainPathCode, judgePath, type BrainExamOutput, type PathCode } from "./brain-exam-score";
import { compareProblem, type Cmp, type RowLite } from "./exam-brain";
import { missLayerOf, routeClassOf, type MissRow } from "./exam-miss-layer";
import { rowMarksOf, targetMarkOf } from "./exam-snapshot-need";
import { headsVerdictOf, PRE_SECRET_NAME_RE, type PreEnvCheck, type PreEnvSide, type PreHeads } from "./exam-pre-decision-same";
import type { NullRow } from "./exam-null-watch";

export const REVIEW_REASONS = ["届いていない", "順番", "組み合わせのぶつかり", "土台が足りない", "物差しの誤り", "分けられない"] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];
export const PICK_KINDS = ["worse", "stuck", "notReached"] as const;
export type PickKind = (typeof PICK_KINDS)[number];
export const PICK_KIND_JA: Record<PickKind, string> = { worse: "悪くなった", stuck: "効くはずで変わらない", notReached: "届かず" };

type RouteClass = NonNullable<ReturnType<typeof routeClassOf>>;
/** 答案の1行（brain-exam の結果の行のうち、振り返りが読む欄だけ） */
export type ReviewRow = {
  id: string; rep: number; error?: string;
  path?: { code?: string; ok?: boolean };
  score?: { pass?: boolean; path?: boolean };
  raw?: { reply_mode?: string | null; two_stage?: unknown; aix?: string | null; check_pattern?: string | null } | null;
  trace?: { decision_source_no_aix?: unknown } | null;
  brain?: { turn_contract?: unknown; material_missing?: unknown; conductor_focus?: { focus?: string | null } | null; check_order_type?: string | null; material_marks?: Record<string, unknown> | null } | null;
  draft?: { code?: string; pass?: boolean; ok?: boolean; marks?: Record<string, unknown> | null } | null;
  writerMarks?: Record<string, unknown> | null;
  /** 材料の差の印（その問題の鍵が要る読みの欠けの数の差・dbSnap の回だけ・#1938・RowLite と同じ形） */
  matGap?: number;
};
const asRowLite = (r: ReviewRow): RowLite => r;
const asMissRow = (r: ReviewRow): MissRow => r;

const valid = (rs: readonly ReviewRow[]) => rs.filter((r) => !r.error);
const okCount = (rs: readonly ReviewRow[]) => { const v = valid(rs); return `道 ○${v.filter((r) => !!r.path?.ok).length}/${v.length}`; };
/** 回ごとに道の合否が揺れる（2回以上で ○ と ✕ が混ざる） */
export const pathMixed = (rs: readonly ReviewRow[]): boolean => { const v = valid(rs); return v.length > 1 && new Set(v.map((r) => !!r.path?.ok)).size > 1; };
/** 過半数が不合格 */
export const mostlyFailing = (rs: readonly ReviewRow[]): boolean => { const v = valid(rs); return v.length > 0 && v.filter((r) => r.score?.pass === false).length * 2 > v.length; };

/** ブレインの生の答えの種類（raw.reply_mode・raw.two_stage・純関数）。読めない時は null */
export function rawRouteClassOf(raw: ReviewRow["raw"]): RouteClass | null {
  if (!raw) return null;
  const ts = raw.two_stage;
  if (ts === true || (typeof ts === "string" && ts.trim() && ts.trim() !== "null") || (!!ts && typeof ts === "object" && Object.keys(ts as object).length > 0)) return "promise";
  const m = String(raw.reply_mode ?? "").trim();
  if (m === "aix") return "aix";
  if (m === "auto_reply" || m === "reply") return "reply";
  return null;
}
/** 後の手の上書き（純関数）: ブレインの生の答えの種類と最後の道の種類が違う。harm＝生が正解の種類・最後が正解の外（後の手が外れに書き換えた） */
/**
 * 書き換えた手の名前（答案の trace.decision_source_no_aix・純関数）: 決まりの名前の形（rule:two_stage_promise(check_question)・brain:aix_follows_contract(reply)）はそのまま、
 *   LLM が決めた番（llm で始まる文）は "llm"、ほかの形は "?"（文は1枚に残さない）・無ければ null
 */
export function overrideRuleOf(r: ReviewRow): string | null {
  const v = String(r?.trace?.decision_source_no_aix ?? "").trim();
  if (!v) return null;
  const m = /^([a-z_]+:[A-Za-z0-9_]+(?:\([A-Za-z0-9_,|]+\))?)/.exec(v);
  if (m) return m[1];
  return /^llm/i.test(v) ? "llm" : "?";
}
export function overrideOf(r: ReviewRow, accept: readonly string[]): { raw: RouteClass | null; final: RouteClass | null; overridden: boolean; harm: boolean } {
  const raw = rawRouteClassOf(r.raw), fin = routeClassOf(r.path?.code);
  const want = new Set(accept.map(routeClassOf).filter((x): x is RouteClass => !!x));
  const overridden = !!raw && !!fin && raw !== fin;
  return { raw, final: fin, overridden, harm: overridden && want.has(raw as RouteClass) && !want.has(fin as RouteClass) };
}
/** 決まった鍵の形（英小文字と _ だけ）。ブレインの生の答えの自由な文は照らさない・1枚に残さない */
const KEY_RE = /^[a-z][a-z0-9_]*$/;
/**
 * ブレインの生の答えの AIX の道の符号（#2079 (C)・純関数）: raw.reply_mode=aix の番だけ、raw.aix（AIX の種類）と raw.check_pattern（ピッカー）を
 *   採点と同じ brainPathCode に通す（生の答えでは AIX の種類は aix の欄・action は自由文＝brain-exam の RAW_KEYS の注）。鍵の形でない・AIX でない時は null
 */
export function rawAixCodeOf(raw: ReviewRow["raw"]): PathCode | null {
  if (!raw || String(raw.reply_mode ?? "").trim() !== "aix") return null;
  const a = String(raw.aix ?? "").trim();
  if (!KEY_RE.test(a)) return null;
  const cp = String(raw.check_pattern ?? "").trim();
  const b: BrainExamOutput = { reply_mode: "aix", action: a, check_pattern: KEY_RE.test(cp) ? cp : null };
  return brainPathCode(b);
}
/** 道の符号の名前を1枚に残す形に（AIX: と末尾の全角の注を落とし、鍵の形の字 [A-Za-z0-9_/:] だけ・それ以外の字は ? ＝自由な文を残さない） */
const codeKeyOf = (label: string): string => label.replace(/（[^）]*）$/, "").trim().replace(/^AIX:/, "").replace(/[^A-Za-z0-9_/:]/g, "?").slice(0, 60) || "?";
/**
 * AIX の種類の上書き（#2079 (C)・12/30 W1 #2125 (C)・純関数）: overrideOf は道の種類（返信・AIX・約束）しか比べない＝
 *   ブレインの生の答えも最後の道も AIX で、後の手が AIX の種類かピッカーだけを変えた番（例: 出口の名簿に無いピッカーが消える・q682 の床の色）は
 *   「土台が足りない:種類」に入っていた。生の答えの符号が今の正解に当たり、最後の道（AIX）が不合格の時に { 生・最後 } を返す。ほかは null
 */
export function kindOverrideOf(r: ReviewRow, accept: readonly string[], mustNot: readonly string[] = []): { raw: string; final: string } | null {
  if (r.path?.ok !== false || routeClassOf(r.path?.code) !== "aix" || !accept.length) return null;
  const code = rawAixCodeOf(r.raw);
  if (!code || !judgePath(code, accept, mustNot).ok) return null;
  return { raw: codeKeyOf(code.label), final: codeKeyOf(String(r.path?.code ?? "")) };
}
/** 問題の正解（problems.json の accept・mustNot・出し切りの時の acceptWhen.searchExhausted＝brain-exam の acceptOf が使う方） */
export type Gold = { accept: readonly string[]; mustNot?: readonly string[]; alt?: readonly string[] | null };
/**
 * 答案の道の名前（path.code）→ 採点の符号（純関数）。AIX の名前（AIX:<種類>/<ピッカー>）は採点と同じ brainPathCode に通し直す
 *   （名前のピッカーは物件確認した 以外では符号に入らない・物件確認した は topicKey にそろえる＝名前をそのまま符号にすると採点と違う）。
 *   名前から戻せない形は null: 2択（両方の側の符号）・返信（分からない事は確認の約束）（2段の符号も持つ）・2段:photo（2段:check も持つ）・
 *   （左右）と全力サポート（AIX:左右 の有無が env の分けた採点で変わる）・ブレインが null
 */
export function codesOfPathLabel(label: unknown): string[] | null {
  const s = String(label ?? "").trim();
  if (!s || s.startsWith("2択") || s.startsWith("返信（") || s.includes("（左右）") || s === "2段:photo" || s === "ブレインが null" || s.startsWith("(なし")) return null;
  const k = s.replace(/（[^）]*）$/, "").trim();
  if (k.startsWith("AIX:")) {
    const [a, cp] = k.slice(4).split("/");
    if (!a || a === "zenryoku_support") return null;
    return brainPathCode({ reply_mode: "aix", action: a, check_pattern: cp ?? null }).codes;
  }
  if (k.startsWith("2段")) return [...new Set([k, "2段"])];
  return [k];
}
/**
 * 採点の時の正解が今の正解と違う答案の行の数（#2079 (F)・12/30 W1 #2125 (F)・純関数）: 答案の道の名前を今の正解で照らし直し、残っている合否と食い違う行を数える。
 *   12/30: q638 は正解に後から「2段:check」が足され、それより前の答案 3行（2段:check）は ✕ のまま＝比べの元が古い正解だった。
 *   戻せない名前と失敗の行は数えない。正解の候補（accept と出し切りの acceptWhen）のどれで照らしても食い違う時だけ数える（どちらで採点したか分からない＝安全側）
 */
export function goldDriftOf(rows: readonly ReviewRow[], g: Gold | null | undefined): number {
  if (!g || !g.accept.length) return 0;
  const sets = [g.accept, ...(g.alt?.length ? [g.alt] : [])];
  let n = 0;
  for (const r of valid(rows)) {
    const ok = r.path?.ok;
    if (typeof ok !== "boolean") continue;
    const codes = codesOfPathLabel(r.path?.code);
    if (!codes) continue;
    const code: PathCode = { codes, hard: codes, label: String(r.path?.code) };
    if (sets.every((acc) => judgePath(code, acc, g.mustNot ?? []).ok !== ok)) n++;
  }
  return n;
}
/** on の回で新しく出た印（on のどれかの回で >0・off のどの回でも出ていない・失敗の行は見ない・純関数） */
export function newMarksOf(onRows: readonly ReviewRow[], offRows: readonly ReviewRow[]): Set<string> {
  const lit = (rs: readonly ReviewRow[]) => { const s = new Set<string>(); for (const r of valid(rs)) for (const [k, v] of Object.entries(rowMarksOf(r) ?? {})) if (Number(v ?? 0) > 0) s.add(k); return s; };
  const off = lit(offRows);
  return new Set([...lit(onRows)].filter((k) => !off.has(k)));
}
/** 1枚に出す名前（鍵の形の名前は伏せる・W2 の PRE_SECRET_NAME_RE と同じ線。NEAR_MAP_KEY のようなスイッチも伏せる＝安全側） */
export const maskName = (n: string): string => (PRE_SECRET_NAME_RE.test(n) ? "鍵の形の名前" : n);
/**
 * 頼みのスイッチ（--switch・宣言）より、off と on で実際に値の違うスイッチが多い時の注（純関数）。束で比べた＝1本の効きとは言えない。
 *   12/30: W1 の cat1943e・q003r は頼みが AIX_CATALOG_DECIDED だけで、on の組の env に DOC_FACT_AIX=on・CHECK_SOURCE_AXIS=on も入っていた（off は3本とも既定）
 */
export function bundleNoteOf(declared: readonly string[], actual: readonly string[]): string | null {
  const d = new Set(switchBaseNames(declared)), a = switchBaseNames(actual);
  const extra = a.filter((x) => !d.has(x));
  if (!d.size || !extra.length) return null;
  return `頼みのスイッチは ${[...d].map(maskName).join("・")} だけ・off と on で値の違うスイッチは ${a.length} 本（ほかに ${extra.slice(0, 4).map(maskName).join("・")}${extra.length > 4 ? ` ほか ${extra.length - 4}` : ""}）＝束で比べた（1本の効きとは言えない）`;
}
/**
 * スイッチの名前（_STAGE は本体の名前に・重ねない・並べる・純関数）。
 *   12/30: 名前そのものが _STAGE で終わる本物（ESTIMATE_NEXT_BY_STAGE・FIRST_CONTACT_READY_TWO_STAGE）は外さない。
 *   台本は本体と段を並べて渡す（X と X_STAGE）ので、X_STAGE_STAGE が並ぶ名前は本物と分かる。並びが無い時は isReal（印の名簿）で見る。
 *   外し過ぎると、無い名前（ESTIMATE_NEXT_BY）が1本増え、1本の比べが2本に見えて「印の抜け」を拾えなかった（12/28 の組で 330→332）。
 */
export function switchBaseNames(names: readonly string[], isReal?: (n: string) => boolean): string[] {
  const all = new Set(names.map((n) => String(n ?? "").trim()).filter(Boolean));
  const baseOf = (n: string): string => {
    const b = n.replace(/_STAGE$/, "");
    if (b === n || all.has(b)) return b; // 本体の名前・本体と並ぶ段の名前
    if (all.has(`${n}_STAGE`)) return n; // 本体と段が並ぶ本物（名前そのものが _STAGE で終わる）
    if (isReal?.(n) && !isReal(b)) return n; // 印の名簿で本物と分かる
    return b; // 段の名前だけが違う（本体は同じ値か無い）
  };
  return [...new Set([...all].map(baseOf))].sort();
}
export type MarkOf = (sw: string) => string | null;
/** 2つの回の env の写しで値の違う名前（envFp.pairs と switches の両方・純関数・W2 の envCheckOf と同じ集め方）。読めない時は null */
export function envDiffNamesOf(off: PreEnvSide | null | undefined, on: PreEnvSide | null | undefined): Set<string> | null {
  if (!off?.pairs || !on?.pairs) return null;
  const NOT = "\u0000";
  const d = (a: Record<string, string>, b: Record<string, string>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a[k] ?? NOT) !== (b[k] ?? NOT));
  const all = new Set(d(off.pairs, on.pairs));
  if (off.switches && on.switches) for (const k of d(off.switches, on.switches)) all.add(k);
  return all;
}
/** 目当ての印が on で新しく出た試すスイッチ（純関数） */
export function reachedSwitches(switches: readonly string[], newMarks: ReadonlySet<string>, markOf: MarkOf = targetMarkOf): string[] {
  return switches.filter((sw) => { const m = markOf(sw); return !!m && newMarks.has(m); });
}

/** 試験が読むファイルの中身の鍵（exam-scope の examStageKeys の段の鍵・版ごと）。読めない側は null。
 *  toolChanged＝2つの版の間で変わった試験の道具（scripts/brain-exam*・scripts/lib の試験でない物）の数（鍵は道具を見ないので別に数える・読めない時は null） */
export type ExamKeys = { off: string | null; on: string | null; toolChanged?: number | null };
/**
 * 対の全体で物差しが違うか（純関数）: 止める訳（あれば全部の拾いが物差しの誤り）と注意。
 * 版（meta.head）が違っても、試験が読むファイルの中身の鍵（examKeys）が同じなら止めない（注だけ）。
 *   12/28 の晩は main と全部 on の間に拡張のコミット 1本（c2d220905）が入り版が違ったが、変わったのは拡張と手順の表だけ＝ブレインの試験の中身は同じ。
 *   鍵が違う・読めない時は今まで通り止める（安全側）
 */
export function sheetMeasureOf(env: PreEnvCheck | null | undefined, heads: PreHeads | null | undefined, examKeys?: ExamKeys | null, testedDiff?: number | null): { stop: string | null; warn: string[] } {
  const warn: string[] = [];
  let stop: string | null = null;
  if (heads !== undefined) {
    const hv = headsVerdictOf(heads);
    const hs = `off ${String(heads?.off ?? "").slice(0, 9)}・on ${String(heads?.on ?? "").slice(0, 9)}`;
    if (hv === "differ") {
      const k = examKeys ?? null;
      const toolOk = k?.toolChanged === 0;
      if (k?.off && k.on && k.off === k.on && toolOk) warn.push(`版は違う（${hs}）が、試験が読むファイルの中身と試験の道具は同じ（鍵 ${k.off.slice(0, 10)}）`);
      else stop = `版が違う（${hs}）${!k?.off || !k.on ? "・試験が読む中身を確かめられない" : k.off !== k.on ? "・試験が読むファイルの中身も違う" : typeof k.toolChanged === "number" ? `・試験の道具が ${k.toolChanged} 本変わった` : "・試験の道具の変わりを確かめられない"}`;
    } else if (hv === "unknown") warn.push("版を読めない（言い切らない）");
  } else warn.push("版を見ていない");
  if (env === undefined) warn.push("env を見ていない");
  else if (!env || env.verdict === "unknown") warn.push("env を読めない（言い切らない）");
  else if (env.verdict === "differ" && !stop) {
    const parts = [env.others.length ? `名前 ${env.others.slice(0, 4).join("・")}${env.others.length > 4 ? ` ほか ${env.others.length - 4}` : ""}` : "", env.hidden ? `鍵の形の名前 ${env.hidden}` : "", env.run.length ? `回の設定 ${env.run.join("・")}` : ""].filter(Boolean);
    stop = `対の env がスイッチの外で違う（${parts.join("・") || "?"}）`;
  } else if (env.verdict === "switch_same" && !stop) {
    // W2 の envCheckOf の switch_same は「試すスイッチが全部は違わない」（1〜2本の比べ向け）。全部 on の組（330 本）は _STAGE の無い名前でも当たるので、
    //   違う名前の数（testedDiff）が分かる時は 0 本の時だけ止め、一部だけ同じなら注にする（読めない時は今まで通り止める）
    if (typeof testedDiff === "number" && testedDiff > 0) warn.push(`試すスイッチの名前（_STAGE を含む）のうち off と on で値の違う物は ${testedDiff}（残りは両方で同じ値か両方に無い）`);
    else stop = "試すスイッチが off と on で同じ";
  }
  return { stop, warn };
}

export type ReviewPick = { id: string; kind: PickKind; reason: ReviewReason; type: string; why: string; switches: string[] };
export type PickCtx = {
  id: string; kind: PickKind; on: readonly ReviewRow[]; off: readonly ReviewRow[]; accept: readonly string[];
  switches: readonly string[]; reached: readonly string[]; reachedMarks: readonly string[];
  sheetStop?: string | null; flaky?: boolean; goldDoubt?: boolean; markOf?: MarkOf;
  /** どちらかの回で比べに使えない問題（"網の止まり"・"ブレインが null"・out.log の parseNullRows から・measureDoubtOf／"片方だけ材料の欠け"・matmiss から／"参考の問題"・竹内さんの基準の札から） */
  measureDoubt?: string | null;
  /** 今の正解の言ってはいけない道（problems.json の mustNot・(C) の生の答えの照らしに使う） */
  mustNot?: readonly string[];
  /** 採点の時の正解が今の正解と違う答案の行の数（on と off の両方・goldDriftOf・(F)） */
  goldDrift?: number;
};
/**
 * 係の out.log の行（W2 の exam-null-watch の parseNullRows）→ 比べに使えない問題（純関数）。
 *   どちらかの回で網（[llm-alt] 本文に審査の事情）に止まった問題＝"網の止まり"、ブレインが null の問題＝"ブレインが null"（網が先）。
 *   W2 の本物の外れの比べ（realmiss-table-run の netStopIdsOf）と同じ扱い。当たった語は1枚に残さない
 */
export function measureDoubtOf(onRows: readonly NullRow[] | null | undefined, offRows: readonly NullRow[] | null | undefined): Map<string, string> {
  const m = new Map<string, string>();
  const all = [...(onRows ?? []), ...(offRows ?? [])];
  for (const r of all) if (r?.id && r.screenStop) m.set(r.id, "網の止まり");
  for (const r of all) if (r?.id && r.brainNull && !m.has(r.id)) m.set(r.id, "ブレインが null");
  return m;
}
/**
 * 答案の鍵が要る読みの欠け（<名札>.matmiss.json の byProblem・係が脚ごとに書く・W2 #1698 頼み5）→ 片方の脚だけ材料が欠けた問題（純関数）。
 *   12/30 15時台: 12/29 の nmk1890 は on の脚だけ 25問で鍵が要る読み（match_conductor_focus・conductor_turn_vectors）が欠け（off は 0）、
 *   拾った 12問が全部その問題だった（届いていない 6・順番 4・土台 2 と読んでいた）＝スイッチの効きでなく比べの形の誤り（流れの点検の赤と同じ物）。
 *   欠けの数が off と on で違う問題＝"片方だけ材料の欠け"（両方で同じ数だけ欠けた問題は比べの形としては揃っている）。
 *   どちらかの控えが無い・読めない時は何も言わない（空・呼ぶ側が注を出す）
 */
export function matMissDoubtOf(onMM: unknown, offMM: unknown): Map<string, string> {
  const bp = (x: unknown): Record<string, unknown> | null => {
    const b = x && typeof x === "object" ? (x as { byProblem?: unknown }).byProblem : null;
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  };
  const on = bp(onMM), off = bp(offMM);
  const m = new Map<string, string>();
  if (!on || !off) return m;
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
  for (const id of new Set([...Object.keys(on), ...Object.keys(off)])) if (id && n(on[id]) !== n(off[id])) m.set(id, "片方だけ材料の欠け");
  return m;
}
/**
 * 材料の差の印（答案の行の matGap）と控え（<名札>.matmiss.json の byProblem）の食い違い（純関数・12/30 19時台・#1938 の見張り）。
 *   12/27 まで matGap は回全体の欠けの数の差で、並べて流すと別の問題の欠けが混ざり、悪化を「材料の差」へ逃がしていた（a9375ab4d で問題ごとに直した）。
 *   matGap>0 なのに byProblem にその問題の欠けが無い行＝同じ型の戻り（12/29 の晩〜12/30 朝の 10 名札・130 行では 0）。
 *   控えが無い・読めない・byProblem が無い時は null（数えない・呼ぶ側は「控えを読めない」の注を別に出す）。失敗の行・id の無い行は数えない
 */
export function matGapMismatchOf(rows: readonly ReviewRow[], mm: unknown): { rows: number; ids: string[] } | null {
  const b = mm && typeof mm === "object" ? (mm as { byProblem?: unknown }).byProblem : null;
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const bp = b as Record<string, unknown>;
  const pos = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0; };
  const ids = new Set<string>();
  let n = 0;
  for (const r of valid(rows)) {
    if (!r?.id || !pos(r.matGap) || pos(bp[r.id])) continue;
    n++; ids.add(String(r.id));
  }
  return { rows: n, ids: [...ids].sort() };
}
/**
 * 材料の不足の文 → 決まった種類の名前（純関数・12/30 16時台・#2079）。ブレインの書く材料の不足は自由な文で物件名も混ざる（例: 「〇〇号室の御見積書」）＝
 *   1枚には文を残さず、この表の名前だけを残す（当たらない文は "その他"・同じ名前は1回・出た順）。表は 12/30 の8日の答案 926件の多い書き方から。
 *   上から最初に当たった物（駐車場の空き＝駐車場・初期費用の見積書＝見積書・持ち込み物件の募集状況＝募集状況・空き）
 */
export const MATERIAL_KINDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["駐車場", /駐車場|駐輪/],
  ["見積書", /見積|初期費用|費用の明細|明細|クリーニング/],
  ["募集状況・空き", /募集状況|空き|空室|退去予定|入居可能日|申込状況|申込み状況/],
  ["送れる物件の候補", /送れる物件|物件の?候補|候補の物件/],
  ["内覧の日時", /内覧/],
  ["交渉の結果", /減額|フリーレント|交渉|値下げ|値引/],
  ["審査", /審査|保証会社|保証人/],
  ["確認の結果", /確認結果|確認の結果|回答|現況/],
  ["お客様の条件", /希望|家賃|予算|入居時期|条件|エリア|間取り|駅/],
  ["物件の資料", /資料|図面|詳細|写真|設備|床|フローリング|広さ|色/],
  ["物件の特定", /物件名|号室|対象物件|物件の指定|部屋の特定|物件の特定|URL/],
  ["周辺の情報", /治安|周辺|環境|学区/],
];
export function materialKindsOf(missing: unknown): string[] {
  if (!Array.isArray(missing)) return [];
  const out: string[] = [];
  for (const x of missing) {
    const s = (typeof x === "string" ? x : x && typeof x === "object" ? JSON.stringify(x) : String(x ?? "")).trim();
    if (!s) continue;
    const k = MATERIAL_KINDS.find(([, re]) => re.test(s))?.[0] ?? "その他";
    if (!out.includes(k)) out.push(k);
  }
  return out;
}
/** 比べに使えない問題の訳 → 1枚の訳の文（measureDoubt の4つ） */
const MEASURE_DOUBT_WHY: Readonly<Record<string, string>> = {
  網の止まり: "どちらかの回で網（本文に審査の事情）に止まった問題＝比べに使えない",
  "ブレインが null": "どちらかの回でブレインが null の問題＝比べに使えない",
  片方だけ材料の欠け: "鍵が要る読みの欠けが off と on で違う問題（片方の脚だけ材料が無い）＝スイッチの効きと比べられない",
  参考の問題: "正解の元が従業員の送信か分からない問題＝竹内さんの基準では参考（c6366918・2cea51db: 第2の竹内の一手に作り直すまで良くなった・悪くなったに数えない）",
};
/**
 * 比べに使わない問題の訳を1つにまとめる（純関数・12/30 16時台・#2079）。先に渡した物が勝つ（同じ問題に2つの訳がある時は前の訳）。
 *   並べ方は呼ぶ側で: 答案そのものの壊れ（網の止まり・ブレインが null）→ 正解の元（参考の問題・回によらない問題の性質）→ 片方だけ材料の欠け（その回の形）。
 *   12/30: 8日の拾った 241 のうち、正解の元が参考の問題を「土台が足りない:判断」に数えていた（判断 56 のうち 36 が書き手:従業員の札＝私の物差しの誤り）
 */
export function mergeDoubts(...maps: ReadonlyArray<ReadonlyMap<string, string>>): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of maps) for (const [id, v] of x) if (id && v && !m.has(id)) m.set(id, v);
  return m;
}
/** 拾った1問を5つの訳のどれかに分ける（上から最初に当たった物・純関数） */
export function classifyPick(c: PickCtx): ReviewPick {
  const out = (reason: ReviewReason, sub: string, why: string): ReviewPick => ({ id: c.id, kind: c.kind, reason, type: `${reason}:${sub}`, why: why.slice(0, 160), switches: [...c.reached].slice(0, 5).map(maskName) });
  const shown = c.reached.map(maskName);
  const markOf = c.markOf ?? targetMarkOf;
  if (c.sheetStop) return out("物差しの誤り", "対", c.sheetStop);
  if (!valid(c.on).length || !valid(c.off).length) return out("物差しの誤り", "答案なし", "片方の答案が失敗だけ");
  if (pathMixed(c.off)) return out("物差しの誤り", "揺れ", `off の回の中で道が揺れる（${okCount(c.off)}）`);
  if (c.flaky) return out("物差しの誤り", "揺れ", "前の回で揺れた問題");
  if (c.goldDoubt) return out("物差しの誤り", "正解", "正解に疑いがある問題（決めと食い違う）");
  // (F) 12/30 W1 #2125 (F): 採点の後に正解を直した問題（q638 は 2段:check を後から足した）＝残っている合否は古い正解の物
  if (c.goldDrift) return out("物差しの誤り", "正解が変わった", `採点の時の正解が今の正解と違う答案 ${c.goldDrift} 行（今の正解で照らし直すと合否が変わる＝正解を直す前の採点）`);
  if (c.measureDoubt) return out("物差しの誤り", c.measureDoubt, MEASURE_DOUBT_WHY[c.measureDoubt] ?? `比べに使えない問題（${c.measureDoubt}）`);
  if (c.kind === "notReached") {
    const ms = [...new Set(c.switches.map(markOf).filter((x): x is string => !!x))];
    return out("届いていない", "印なし", `目当ての印（${ms.slice(0, 3).join("・") || "-"}）が on に出ない`);
  }
  // 12/30 の目読み（rt-on-1228-m 対 rt-main-1228-m）で決めた順: 答案の1行で言える訳（上書き→種類→材料の不足→統括）を先に、印から推す訳（組み合わせ）を後に。
  //   材料の不足を先にすると、ブレインの生の答えは正解なのに後の手が書き換えた番（q554・q662・q682・q796）まで「届いていない」に入っていた
  const fr = valid(c.on).find((r) => r.score?.pass === false) ?? valid(c.on)[0];
  const ml = missLayerOf(asMissRow(fr), c.accept);
  const want = new Set(c.accept.map(routeClassOf).filter((x): x is RouteClass => !!x));
  const ov = overrideOf(fr, c.accept);
  if (ov.harm) {
    // 12/30: 書き換えた手の名前（trace.decision_source_no_aix）があれば型はその名前（直す相手は決まり・元と先は訳の文に）＝
    //   7日の束ねが「どの決まりが何問を書き換えたか」になり、そのまま直す行の元になる。名前が無い時は今まで通り 元→先
    const rule = overrideRuleOf(fr);
    return out("順番", rule ? `上書き:${rule}` : `上書き:${ov.raw}→${ov.final}`, `ブレインの生の答え（${ov.raw}）は正解の種類・後の手${rule ? `（${rule}）` : ""}が ${ov.final} に書き換えた`);
  }
  // (C) 12/30 W1 #2125 (C): 道の種類は同じ AIX のまま、後の手が AIX の種類かピッカーを変えた（生の答えは今の正解に当たる）＝「土台が足りない:種類」より先。
  //   型は 生→最後 の鍵（直す相手＝どのピッカー・種類が出口で消えるか・変わるかが7日の束ねにそのまま出る）
  const ko = kindOverrideOf(fr, c.accept, c.mustNot ?? []);
  if (ko) return out("順番", `上書き:種類:${ko.raw}→${ko.final}`, `ブレインの生の答え（${ko.raw}）は正解の種類・最後の道（${ko.final}）で AIX の種類かピッカーが変わった`);
  const finCls = routeClassOf(fr.path?.code);
  if (finCls && want.has(finCls) && fr.path?.ok === false) return out("土台が足りない", "種類", `道の種類（${finCls}）は合う・AIX か約束の種類が違う`);
  const missing = Array.isArray(fr.brain?.material_missing) ? (fr.brain!.material_missing as unknown[]).filter((x) => String(x ?? "").trim()).length : 0;
  if (missing) {
    // 12/30 16時台（#2079 の線「同じ型が2回以上の物は柱の子の行」）: 型に材料の種類（決まった名前だけ・下の materialKindsOf）を足す＝束ねが「どの材料が何問で届かないか」になる。
    //   1枚に残すのは種類の名前と件数だけ（材料の不足の文・物件名は残さない）
    const kinds = materialKindsOf(fr.brain?.material_missing);
    const kindTail = `（${missing} 件${kinds.length ? `: ${kinds.join("・")}` : ""}）`;
    const kind = kinds.find((k) => k !== "その他") ?? "その他"; // 型は「その他」でない最初の種類（先頭が表に無い書き方でも後ろの種類で束ねる）
    // 人だけが知る事（空き・募集状況・確認の結果 等）は AIX か確認の約束で送る（P0 ca55d42b）＝正解が人に頼む道で、ブレインが返信にした番は届きでなく判断
    if (rawRouteClassOf(fr.raw) === "reply" && (want.has("aix") || want.has("promise"))) return out("土台が足りない", `不足→人へ:${kind}`, `ブレインが材料の不足を書いた${kindTail}のに返信にした・正解は人に頼む道（AIX か確認の約束）`);
    return out("届いていない", `材料:${kind}`, `ブレインが材料の不足を書いた${kindTail}`);
  }
  if (ml?.layer === "conductor") return out("順番", "統括", ml.why);
  if (c.kind === "worse" && c.reachedMarks.length >= 2) {
    // 印が 2〜3 種なら名前を挙げて「ぶつかり」。それより多い（全部 on の組で 20〜34 種）と1本に絞れない＝半分ずつ on で分ける（realmiss-table-run --bisect）
    if (c.reachedMarks.length <= 3) return out("組み合わせのぶつかり", shown.slice(0, 2).join("+"), `違うスイッチ ${c.reached.length} 本の印（${c.reachedMarks.length} 種）が on で新しく出た（${shown.slice(0, 3).join("・")}）`);
    return out("分けられない", "絞れない", `on で新しく出た印が ${c.reachedMarks.length} 種（スイッチ ${c.reached.length} 本）＝1本に絞れない（半分ずつ on で分ける）`);
  }
  if (c.kind === "worse" && !c.reached.length) {
    if (c.switches.length === 1 && markOf(c.switches[0])) return out("物差しの誤り", "印の抜け", `試すスイッチ ${maskName(c.switches[0])} の印が出ていないのに悪くなった（揺れか印の抜け）`);
    return out("分けられない", "印なし", `印のある試すスイッチが1本も届いていない（試すスイッチ ${c.switches.length} 本・印の無いスイッチの差か揺れ）`);
  }
  if (ml?.layer === "brain") return out("土台が足りない", "判断", ml.why);
  if (ml?.layer === "writer") return out("土台が足りない", "文", ml.why);
  return out("分けられない", "?", ml ? ml.why : "外れの層が読めない（不合格の行が無い・答案の欄が無い）");
}

export type ReviewInput = {
  on: { label: string; rows: readonly ReviewRow[] };
  off: { label: string; rows: readonly ReviewRow[] };
  /** 問題 → 正解の道（problems.json の accept） */
  accept: ReadonlyMap<string, readonly string[]>;
  /** on で試すスイッチ（--switch・全部 on の組は off と on で値の違う名前。_STAGE は本体の名前にそろえる） */
  switches: readonly string[];
  /** 効くはずの問題（--only の問題・無ければ「届かず」は拾わない） */
  targets?: readonly string[];
  /** 対の env（W2 の envCheckOf）・undefined＝見ていない */
  env?: PreEnvCheck | null;
  /** 版（meta.head）・undefined＝見ていない */
  heads?: PreHeads | null;
  /** 版が違う時の、試験が読むファイルの中身の鍵（同じなら止めない） */
  examKeys?: ExamKeys | null;
  /** 試すスイッチ（_STAGE を含む）のうち off と on で値が違う名前の数（env の写しから・読めない時は null） */
  testedDiff?: number | null;
  flaky?: ReadonlySet<string>;
  /** 比べに使えない問題（measureDoubtOf・id → 訳） */
  measureDoubt?: ReadonlyMap<string, string>;
  /** 問題 → 今の正解（accept・mustNot・出し切りの acceptWhen）。(C) の mustNot と (F) の照らし直しに使う・無い問題は照らさない */
  gold?: ReadonlyMap<string, Gold>;
  goldDoubt?: ReadonlySet<string>;
  markOf?: MarkOf;
};
export type ReviewType = { type: string; reason: ReviewReason; n: number; ids: string[] };
export type ReviewSheet = {
  on: string; off: string;
  problems: { on: number; off: number; compared: number; uncomparable: number; doubt?: number };
  cmp: Partial<Record<Cmp, number>>;
  better: string[]; uncomparable: string[];
  picks: ReviewPick[];
  byKind: Record<PickKind, number>;
  byReason: Record<ReviewReason, number>;
  types: ReviewType[];
  switches: { n: number; marked: number };
  warnings: string[];
};
const groupById = (rows: readonly ReviewRow[]) => { const m = new Map<string, ReviewRow[]>(); for (const r of rows) { const id = String(r?.id ?? "").trim(); if (!id) continue; const a = m.get(id) ?? []; a.push(r); m.set(id, a); } return m; };
const dupCount = (rows: readonly ReviewRow[]) => { const s = new Set<string>(); let d = 0; for (const r of rows) { const k = `${r?.id}|${r?.rep}`; if (s.has(k)) d++; s.add(k); } return d; };

/** 振り返りの1枚（純関数） */
export function examReviewOf(i: ReviewInput): ReviewSheet {
  const markOf = i.markOf ?? targetMarkOf;
  const switches = switchBaseNames(i.switches, (n) => !!markOf(n));
  const marked = switches.filter((sw) => !!markOf(sw));
  const warnings: string[] = [];
  if (i.on.label && i.on.label === i.off.label) warnings.push(`on と off が同じ名札（${i.on.label}）`);
  for (const [side, rows] of [["on", i.on.rows], ["off", i.off.rows]] as const) {
    const noId = rows.filter((r) => !String(r?.id ?? "").trim()).length;
    if (noId) warnings.push(`${side} に問題の id の無い行 ${noId}（読まない）`);
    const d = dupCount(rows);
    if (d) warnings.push(`${side} に同じ問題と回の行が重なる ${d}`);
  }
  if (!switches.length) warnings.push("試すスイッチが無い（印で届きを数えられない）");
  else if (!marked.length) warnings.push(`試すスイッチ ${switches.length} 本に目当ての印が1つも無い（届き・効くはずで変わらないを数えられない）`);
  const sm = sheetMeasureOf(i.env, i.heads, i.examKeys, i.testedDiff);
  warnings.push(...sm.warn);
  if (sm.stop) warnings.push(`⚠ 物差し: ${sm.stop}＝拾った物は全部「物差しの誤り」`);
  const on = groupById(i.on.rows), off = groupById(i.off.rows);
  const targets = new Set((i.targets ?? []).map((x) => String(x).trim()).filter(Boolean));
  const ids = [...new Set([...on.keys(), ...off.keys()])].sort();
  const cmp: Partial<Record<Cmp, number>> = {};
  const better: string[] = [], uncomparable: string[] = [], picks: ReviewPick[] = [];
  const drifted = new Set<string>();
  for (const id of ids) {
    const onRows = on.get(id) ?? [], offRows = off.get(id) ?? [];
    const c = compareProblem(onRows.map(asRowLite), offRows.map(asRowLite)).cmp;
    cmp[c] = (cmp[c] ?? 0) + 1;
    if (c === "nocur" || c === "nobase") { uncomparable.push(id); continue; }
    const g = i.gold?.get(id);
    const goldDrift = goldDriftOf([...onRows, ...offRows], g);
    if (goldDrift) drifted.add(id);
    if (c === "better") { better.push(id); continue; }
    const nm = newMarksOf(onRows, offRows);
    const reached = reachedSwitches(switches, nm, markOf);
    const reachedMarks = [...new Set(reached.map(markOf).filter((x): x is string => !!x))];
    let kind: PickKind | null = null;
    if (c === "worse") kind = "worse";
    else if (reached.length && mostlyFailing(onRows)) kind = "stuck";
    else if (targets.has(id) && marked.length && !reached.length) kind = "notReached";
    if (!kind) continue;
    picks.push(classifyPick({ id, kind, on: onRows, off: offRows, accept: i.accept.get(id) ?? [], switches, reached, reachedMarks, sheetStop: sm.stop, flaky: i.flaky?.has(id), goldDoubt: i.goldDoubt?.has(id), measureDoubt: i.measureDoubt?.get(id) ?? null, mustNot: g?.mustNot ?? [], goldDrift, markOf }));
  }
  const byKind = Object.fromEntries(PICK_KINDS.map((k) => [k, picks.filter((p) => p.kind === k).length])) as Record<PickKind, number>;
  const byReason = Object.fromEntries(REVIEW_REASONS.map((k) => [k, picks.filter((p) => p.reason === k).length])) as Record<ReviewReason, number>;
  const tm = new Map<string, ReviewType>();
  for (const p of picks) { const t = tm.get(p.type) ?? { type: p.type, reason: p.reason, n: 0, ids: [] }; t.n++; if (t.ids.length < 8) t.ids.push(p.id); tm.set(p.type, t); }
  const types = [...tm.values()].sort((a, b) => b.n - a.n || (a.type < b.type ? -1 : 1));
  if (drifted.size) warnings.push(`採点の時の正解が今の正解と違う問題 ${drifted.size}（${[...drifted].slice(0, 8).join("・")}）＝拾った時は「物差しの誤り:正解が変わった」`);
  return { on: i.on.label, off: i.off.label, problems: { on: on.size, off: off.size, compared: ids.length - uncomparable.length, uncomparable: uncomparable.length, doubt: ids.filter((id) => !uncomparable.includes(id) && (!!i.measureDoubt?.has(id) || drifted.has(id))).length }, cmp, better, uncomparable, picks, byKind, byReason, types, switches: { n: switches.length, marked: marked.length }, warnings };
}

/** 同じ型が2回以上（柱の子の行にする候補・純関数） */
export const repeatedTypes = (s: ReviewSheet, min = 2): ReviewType[] => s.types.filter((t) => t.n >= min);

/** 振り返りの1枚の短い形（数と問題の id だけ・純関数） */
export function reviewLines(s: ReviewSheet): string[] {
  const c = s.cmp;
  const lines = [
    `- 振り返り（on ${s.on} 対 off ${s.off}）: 比べた ${s.problems.compared} 問${s.problems.doubt ? `（うち比べに使わない ${s.problems.doubt}＝網の止まり・ブレインの null・片方だけ材料の欠け・参考の問題・正解が変わった）` : ""}（悪くなった ${c.worse ?? 0}・良くなった ${c.better ?? 0}・同じ ${c.same ?? 0}・判断だけ変わった ${(c.changed ?? 0) + (c.shape ?? 0)}）・比べられない ${s.problems.uncomparable}（片方に答案が無い）`,
    `  拾った ${s.picks.length}（${PICK_KINDS.map((k) => `${PICK_KIND_JA[k]} ${s.byKind[k]}`).join("・")}）・試すスイッチ ${s.switches.n} 本（目当ての印あり ${s.switches.marked}）`,
    `  訳: ${REVIEW_REASONS.map((r) => `${r} ${s.byReason[r]}`).join("・")}`,
  ];
  const rep = repeatedTypes(s);
  lines.push(rep.length ? `  同じ型2回以上（柱の子の行の候補）: ${rep.slice(0, 6).map((t) => `${t.type} ${t.n}（${t.ids.slice(0, 4).join("・")}${t.n > 4 ? "…" : ""}）`).join("／")}` : "  同じ型2回以上: なし");
  for (const w of s.warnings) lines.push(`  注: ${w}`);
  return lines;
}

// ─── 追いつき（#2079 の線「振り返りが出ない試験 0」・統括役 12/30） ───
// 理解の書面:
//   ①形＝繰り返し（対ごとに同じ手: 対を見つける→係が両方終えたか→1枚が答案より新しければ飛ばす→書く）、最後に合流（7日の同じ型を束ねる）
//   ②前提＝入口は答案の置き場の名札（rt-on-<晩>-<部分> と rt-main-<晩>-<部分>・X-on-Y と X-off-Y）と係の結果の名札（rt は部分を外した名札）。
//     出口は exam-review/<on>.json と _index.json（数と問題の id だけ）。
//     例外＝片方の答案が無い（流れていない・失敗）→注付きで書く／係が終えていない→飛ばして次の回に／相手の無い名札・on と off の字が両方ある名札→対にしない（数と名札を出す）
//   ③入れ物＝この純関数（名札→対・型の束ね）と台本の --catch-up（読むだけ・書くのは exam-review の置き場だけ・LLM 0・DB 0）
//   ④言い直し＝試験が終わるたびに1枚が出る＝出ていない対を数えて0にする（飛ばした物も数で見せる）
const RT_PART_RE = /^rt-(on|main)-(\d{4}[a-z]?)-(m|a|g)$/;
/** 答案の名札の相手と係の頼みの名札（rt-on-<晩>-m ↔ rt-main-<晩>-m・X-on-Y ↔ X-off-Y）。対の形でなければ null（純関数） */
export function pairSideOf(label: string): { side: "on" | "off"; partner: string; job: string; partnerJob: string } | null {
  const rt = RT_PART_RE.exec(label);
  if (rt) {
    const side = rt[1] === "on" ? "on" : "off", other = side === "on" ? "main" : "on";
    return { side, partner: `rt-${other}-${rt[2]}-${rt[3]}`, job: `rt-${rt[1]}-${rt[2]}`, partnerJob: `rt-${other}-${rt[2]}` };
  }
  if (/^rt-(?:on|main)-/.test(label)) return null; // 部分の無い rt の名札は係の頼み（答案の名札ではない）
  const t = label.split("-");
  const i = t.findIndex((x) => x === "on" || x === "off");
  if (i < 0 || t.some((x, k) => k !== i && (x === "on" || x === "off"))) return null; // on と off の字が2つある名札は分けない
  const side = t[i] === "on" ? "on" : "off";
  const p = [...t]; p[i] = side === "on" ? "off" : "on";
  const partner = p.join("-");
  return { side, partner, job: label, partnerJob: partner };
}
export type PairPlan = { on: string; off: string; onJob: string; offJob: string; running: boolean };
/**
 * 試すスイッチの決める順（純関数）: --switch → 本物の外れの晩の組の控えの on → 係の頼みの env の違い → off と on の写しの env の違い →
 *   （どちらかの写しが無い時だけ）係の頼みの switch → meta.switches の違い。_STAGE も同じスイッチとして足す（写しの env の違いは足さない＝そのまま）。
 *   12/30 15時台: 係の比べの元の写し（<名札>.base-snap）と組んだ対は off の写しも env も無く、meta.switches の違いが on の全部（17本）になっていた
 */
export function testedSwitchesOf(i: { given: readonly string[]; noteOn: readonly string[] | null; jobSw: readonly string[]; actualSw: readonly string[] | null; declared: readonly string[]; metaMissing: boolean; metaDiff: () => string[] }): { tested: string[]; from: string } {
  const withStage = (ns: readonly string[]) => [...new Set(ns.flatMap((n) => [n, `${n}_STAGE`]))];
  if (i.given.length) return { tested: withStage(i.given), from: "--switch" };
  if (i.noteOn) return { tested: withStage(i.noteOn), from: "晩の組の控え" };
  if (i.jobSw.length) return { tested: withStage(i.jobSw), from: "係の頼みの env の違い" };
  if (i.actualSw?.length) return { tested: [...i.actualSw], from: "off と on の写しの env の違い" };
  if (i.metaMissing && i.declared.length) return { tested: withStage(i.declared), from: "係の頼みの switch（片方の写しが無い）" };
  return { tested: i.metaDiff(), from: "meta.switches の違い" };
}
/** 係の比べの元の名札（<名札>.baseline.json の {commit, cfg} → main-<版の7字>-<設定>・exam-conductor の baseLabelOf と同じ式・読めなければ null・純関数） */
export function baselineLabelOf(j: unknown): string | null {
  if (!j || typeof j !== "object") return null;
  const { commit, cfg } = j as { commit?: unknown; cfg?: unknown };
  return typeof commit === "string" && typeof cfg === "string" && commit.trim() && cfg.trim() ? `main-${commit.trim().slice(0, 7)}-${cfg.trim()}` : null;
}
/**
 * 答案の名札（と係が終えた頼みの名札）→ off/on の対。running＝どちらかの係がまだ終えていない（飛ばして次の回に）。lone＝相手の無い名札（純関数）
 *   12/30 15時台（#2079 の線「出ない試験 0」）: 名前の相手（-off）が無い on の名札は、係の比べの元（baseOf＝答案のある元の名札・無ければ null）を
 *   off にして組む（係の判定と同じ相手・srdc-on-1223b・voa-on-1223b）。元は main-<版>-<設定> が後の回で上書きされるので、呼ぶ側が
 *   <名札>.base-merged → <名札>.base-snap（係がその時に使った元の写し）→ main-<版>-<設定> の順で答案のある物を返す（exam-base-snap の注）。
 *   名前の相手がある時は名前の相手を使う。off の名札は元と組まない（元は on の比べの相手）。「.」の入った名札（控え）は答案の名札として数えない
 */
export function reviewPairsOf(answers: readonly string[], finished: ReadonlySet<string>, baseOf?: (label: string) => string | null): { pairs: PairPlan[]; lone: string[] } {
  const have = new Set(answers.map((s) => String(s ?? "").trim()).filter((s) => !!s && !s.includes(".")));
  const m = new Map<string, PairPlan>();
  const lone: string[] = [];
  for (const l of [...have].sort()) {
    const s = pairSideOf(l);
    if (!s) continue;
    if (!have.has(s.partner) && !finished.has(s.partnerJob)) {
      const base = s.side === "on" ? baseOf?.(l) ?? null : null;
      if (base && base !== l) { if (!m.has(l)) m.set(l, { on: l, off: base, onJob: l, offJob: base, running: !finished.has(l) }); continue; }
      lone.push(l); continue;
    }
    const on = s.side === "on" ? l : s.partner, off = s.side === "on" ? s.partner : l;
    const onJob = s.side === "on" ? s.job : s.partnerJob, offJob = s.side === "on" ? s.partnerJob : s.job;
    if (!m.has(on)) m.set(on, { on, off, onJob, offJob, running: !finished.has(onJob) || !finished.has(offJob) });
  }
  return { pairs: [...m.values()], lone };
}
/**
 * 係の頼みの env（exam-queue/done/<時刻>-<名札>.json の env・名前→値）の off と on の違い（純関数）。読めない側があれば null。
 *   12/30: 1本ずつの比べの組（nmk1890・nfe1227 等）は答案の写し（meta の envFp は教材の文を変える名前だけ・switches は決まった 16 本）に
 *   試すスイッチの値が無く、W2 の envCheckOf が「試すスイッチが違わない」と答えて1枚が全部「物差しの誤り」になっていた（見えないのを同じと読んだ）。
 *   switches＝スイッチの形の名前・run＝回の設定（EXAM_*・LLM_TEST_*・頼みごとに変わる EXAM_STOP_FILE は見ない）
 */
export function jobEnvDiffOf(off: Readonly<Record<string, unknown>> | null | undefined, on: Readonly<Record<string, unknown>> | null | undefined): { switches: string[]; run: string[] } | null {
  if (!off || !on || typeof off !== "object" || typeof on !== "object") return null;
  const s = (x: unknown) => (x === null || x === undefined ? "\u0000" : typeof x === "object" ? JSON.stringify(x) : String(x));
  const names = [...new Set([...Object.keys(off), ...Object.keys(on)])].filter((k) => k !== "EXAM_STOP_FILE" && s(off[k]) !== s(on[k])).sort();
  const isRun = (k: string) => /^(?:EXAM_|LLM_TEST_)/.test(k);
  return { switches: names.filter((k) => !isRun(k) && /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(k)), run: names.filter(isRun) };
}
/**
 * 答案の写しに試すスイッチの値が無い時の env の見比べの決め直し（純関数）。
 *   switch_same で、試すスイッチが off と on の写し（pairs・switches）のどちらにも無い時だけ、係の頼みの env の違い（jobEnvDiffOf）で決め直す:
 *   頼みの env で違う → same（注）／頼みの env でも違わない → switch_same のまま（止める）／頼みの env が読めない → unknown（注・止めない）
 *   写しにある時（本物の外れの晩の組・教材の文を変えるスイッチ）は今まで通り
 */
export function envWithJobOf(env: PreEnvCheck | null, off: PreEnvSide | null | undefined, on: PreEnvSide | null | undefined, tested: readonly string[], job: { switches: readonly string[] } | null): { env: PreEnvCheck | null; testedDiff: number | null; note: string | null } {
  if (!env || env.verdict !== "switch_same" || !tested.length) return { env, testedDiff: null, note: null };
  const seen = (n: string) => [off?.pairs, on?.pairs, off?.switches, on?.switches].some((m) => !!m && Object.prototype.hasOwnProperty.call(m, n));
  if (tested.some(seen)) return { env, testedDiff: null, note: null };
  const names = switchBaseNames(tested).map(maskName).join("・");
  if (!job) return { env: { ...env, verdict: "unknown" }, testedDiff: null, note: `試すスイッチ（${names}）の値が答案の写しに無く、係の頼みの env も読めない＝off と on で違ったかを確かめられない（物差しで止めない）` };
  const hit = tested.filter((n) => job.switches.includes(n)).length;
  if (!hit) return { env, testedDiff: 0, note: `試すスイッチ（${names}）は係の頼みの env でも off と on で違わない` };
  return { env: { ...env, verdict: "same" }, testedDiff: hit, note: `試すスイッチ（${names}）の値は答案の写しに無い＝係の頼みの env で off と on の違いを確かめた` };
}
export type CrossType = { type: string; reason: ReviewReason; pairs: number; n: number; ids: string[] };
/** 何枚かの1枚の型を束ねる（7日の同じ型・柱の子の行の候補・数の多い順・純関数） */
export function crossTypesOf(sheets: ReadonlyArray<{ types?: readonly ReviewType[] | null }>): CrossType[] {
  const m = new Map<string, CrossType>();
  for (const s of sheets) for (const t of s?.types ?? []) {
    if (!t?.type) continue;
    const c = m.get(t.type) ?? { type: t.type, reason: t.reason, pairs: 0, n: 0, ids: [] };
    c.pairs++; c.n += Number(t.n) || 0;
    for (const id of t.ids ?? []) if (c.ids.length < 8 && !c.ids.includes(id)) c.ids.push(id);
    m.set(t.type, c);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.pairs - a.pairs || (a.type < b.type ? -1 : 1));
}

/**
 * 2026-12-30 統括役（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」・流れの点検 exam_review_types_ledger の中身・純関数）
 *   12/30 23時台に数えた: 8日の同じ型（2回以上）18 のうち、#2079 の外の行に型の字が無い型 10（材料の種類4・上書きの決まり3・揺れ・正解が変わった・見積書の不足→人へ）
 *   ＝線③が統括役の記憶頼みだった（1枚は「柱の子の行の候補」を字で出すだけで、行になったかは誰も見ていなかった）。
 * 理解の書面（決まり8）
 *   ① 形＝合流（対ごとの1枚 → 7日の同じ型を束ねる → 台帳の行）。分かれ道ではない。
 *   ② 前提＝入口は 7日の対の1枚の types を crossTypesOf で束ねた型（2回以上）・出口は台帳の行に型の字がある。
 *      例外: 型の家（最後を「:*」にした字・例「届いていない:材料:*」）で書いた行はその家の型を全部覆う／#2079 自身の行は覆わない（1枚の作り手の覚え書き＝子の行ではない）／
 *      閉じた行（done・on）は、閉じた時刻が型の最後に出た時刻より後の時だけ覆う（直したのにまた出る型は赤に戻る）・dropped と withdrawn は覆わない／
 *      入れない決め（「振り返りの型」の字と型と 入れない・見送り・取り下げ が同じ1行・どの行でも・#2079 でも可）は数だけ
 *   ③ 入れ物＝流れの点検の1行（事実→判定・台帳 #2079 に結ぶ）。束ね方は追いつきと同じ crossTypesOf（2つ目を作らない）
 *   ④ 言い直し＝「試験のたびに拾った同じ型が2回以上なら、台帳の行にして直す」を記憶に頼らず、行の無い型を赤にする
 */
export type ReviewTypeLedgerRow = { id: number; stage: string | null; title: string | null; next_step?: string | null; done_at?: string | null; progress_at?: string | null };
export type ReviewTypeSeen = CrossType & { lastAt?: string | null; firstAt?: string | null };
/** firstAt＝型が初めて出た対の時刻（線④の「次の試験」の基準・1枚を作り直しても動かない）。古い事実には無い */
export type ReviewTypeLink = { type: string; reason: ReviewReason; n: number; pairs: number; ids: string[]; lastAt: string | null; firstAt?: string | null; rows: number[] };
export type ReviewTypeLinks = { types: number; linked: ReviewTypeLink[]; decided: ReviewTypeLink[]; unlinked: ReviewTypeLink[] };
/** 束ねる窓（日・1枚の「7日の同じ型」と同じ） */
export const REVIEW_TYPE_DAYS = 7;
/** 台帳の行にする線（7日の拾いの数の合計） */
export const REVIEW_TYPE_MIN_N = 2;
/** 振り返りの1枚の作り手の行（覆う行に数えない） */
export const REVIEW_TYPE_SELF_ITEM = 2079;
const REVIEW_TYPE_DECIDE_RE = /入れない|見送り|取り下げ/;
const REVIEW_TYPE_CONT_RE = /[:(A-Za-z0-9_]/;
const REVIEW_TYPE_CLOSED = new Set(["dropped", "withdrawn"]);
/** 字にある型の家（「<頭>:*」の頭・区切りは空白・句読点・括弧・＝・・） */
export function reviewTypeFamiliesOf(text: string | null | undefined): string[] {
  return [...String(text ?? "").matchAll(/([^\s、。，,（）()「」【】＝・]+):\*/g)].map((m) => m[1]).filter(Boolean);
}
/** 字が型を名指すか: 型の字そのもの（後ろが型の続き「:」「(」英数でない）か、型の家（「<頭>:*」） */
export function reviewTypeHit(text: string | null | undefined, type: string): boolean {
  const s = String(text ?? "");
  if (!type || !s) return false;
  for (let i = s.indexOf(type); i >= 0; i = s.indexOf(type, i + 1)) {
    const nx = s.charAt(i + type.length);
    if (!nx || !REVIEW_TYPE_CONT_RE.test(nx)) return true;
  }
  return reviewTypeFamiliesOf(s).some((h) => type.startsWith(`${h}:`));
}
/** 対ごとの1枚（at＝対の答案と頼みの結果の一番新しい時刻 ms）→ 束ねた型に最後に出た時刻と初めて出た時刻を付ける（純関数） */
export function reviewTypesSeenOf(sheets: ReadonlyArray<{ at: number; sheet: { types?: readonly ReviewType[] | null } }>): ReviewTypeSeen[] {
  const last = new Map<string, number>(), first = new Map<string, number>();
  for (const x of sheets) for (const t of x?.sheet?.types ?? []) {
    if (!t?.type || !Number.isFinite(x.at) || x.at <= 0) continue;
    last.set(t.type, Math.max(last.get(t.type) ?? 0, x.at));
    first.set(t.type, Math.min(first.get(t.type) ?? Infinity, x.at));
  }
  const iso = (ms: number | undefined) => (ms && Number.isFinite(ms) ? new Date(ms).toISOString() : null);
  return crossTypesOf(sheets.map((x) => x.sheet)).map((c) => ({ ...c, lastAt: iso(last.get(c.type)), firstAt: iso(first.get(c.type)) }));
}
/** 同じ型（minN 回以上）ごとに、覆う台帳の行・入れない決め・行の無い型に分ける（純関数・中身は上の理解の書面） */
export function reviewTypeLinksOf(seen: readonly ReviewTypeSeen[], rows: readonly ReviewTypeLedgerRow[], o: { minN?: number; selfId?: number } = {}): ReviewTypeLinks {
  const minN = o.minN ?? REVIEW_TYPE_MIN_N, self = o.selfId ?? REVIEW_TYPE_SELF_ITEM;
  const isDecideLine = (l: string) => l.includes("振り返りの型") && REVIEW_TYPE_DECIDE_RE.test(l);
  const texts = rows.map((r) => {
    const lines = `${r.title ?? ""}\n${r.next_step ?? ""}`.split(/\r?\n/);
    return { r, link: lines.filter((l) => !isDecideLine(l)).join("\n"), decide: lines.filter(isDecideLine) };
  });
  const out: ReviewTypeLinks = { types: 0, linked: [], decided: [], unlinked: [] };
  for (const t of seen) {
    if ((Number(t.n) || 0) < minN) continue;
    out.types++;
    const lastMs = t.lastAt ? Date.parse(t.lastAt) : NaN;
    const covers = (r: ReviewTypeLedgerRow) => {
      if (r.id === self || REVIEW_TYPE_CLOSED.has(String(r.stage ?? ""))) return false;
      if (r.stage !== "done" && r.stage !== "on") return true;
      // 済み・本番で on（柱の読みと同じく閉じた扱い）: 閉じた時刻（done_at・無ければ段の動いた progress_at）が型の最後に出た時刻より後の時だけ覆う＝閉じた後にまた出た型は覆わない
      const d = Date.parse(r.done_at ?? r.progress_at ?? "");
      return Number.isFinite(d) && Number.isFinite(lastMs) && d > lastMs;
    };
    const base = { type: t.type, reason: t.reason, n: t.n, pairs: t.pairs, ids: [...(t.ids ?? [])], lastAt: t.lastAt ?? null, firstAt: t.firstAt ?? null };
    const linkRows = texts.filter((x) => covers(x.r) && reviewTypeHit(x.link, t.type)).map((x) => x.r.id);
    if (linkRows.length) { out.linked.push({ ...base, rows: linkRows }); continue; }
    const decideRows = texts.filter((x) => x.decide.some((l) => reviewTypeHit(l, t.type))).map((x) => x.r.id);
    if (decideRows.length) { out.decided.push({ ...base, rows: decideRows }); continue; }
    out.unlinked.push({ ...base, rows: [] });
  }
  return out;
}

/**
 * 2026-12-30 統括役（#2079 の線④「その行から既定 off の案が次の試験で比べられる（7日で1本以上）」・流れの点検 exam_review_types_tried の中身・純関数）
 * 理解の書面（決まり8）
 *   ① 形＝合流の後の確かめ（型 → 台帳の行（線③）→ 行かその子の行の案 → 係の試験）。分かれ道ではない。
 *   ② 前提＝入口は線③で型を覆った行（linked の rows）と、その子の行（parent_id が型の行）・出口は行の exam_labels の名札の試験が窓の内に終わっている。
 *      名札は係が試したスイッチの行に自分で付ける（exam-ledger-attach・結果でない回は付けない）か、人が work-items.ts --exam で付ける。
 *      「次の」試験＝型が初めて出た対（firstAt）より後に終わった試験。基準は行の型の firstAt の一番早い物（子の行は親の型の物も）。
 *        1枚を作った時刻（追いつきで後から書く・作り直す）ではなく、対の時刻にする＝作り直しても動かない。
 *      例外: 結果でない回（tsc・合流＝名札の頭か係の runner）は数えない／型が出る前の試験（次の試験でない・12/30 の初回は #598 の 12/27 の名札で緑に見えた）は数えない／
 *        終わった時刻の読めない名札・窓の外・先の時刻は数えない／型が初めて出た時刻の読めない行は数えない（甘くしない）／型の行が無い時は数えられない
 *   ③ 入れ物＝流れの点検の1行（事実→判定・台帳 #2079 に結ぶ）。名札の終わりは係の済みの結果（exam-queue/results/<名札>.json）＝呼ぶ側が渡す
 *   ④ 言い直し＝「振り返りで見つけた型を行にしたら、その行の案を次の試験で比べる」が 7日で1本も無ければ赤（行にしただけで止まっていないか）
 */
export type ReviewTriedRow = { id: number; parent_id?: number | null; exam_labels?: readonly string[] | null };
export type ReviewTypeTried = { rows: number; tried: Array<{ id: number; label: string; at: string }> };
export const REVIEW_TRIED_SKIP_RUNNERS: ReadonlySet<string> = new Set(["tsc", "tsc-gh", "tsc-remote", "merge"]);
const REVIEW_TRIED_SKIP_LABEL_RE = /^(?:tsc|merge)(?:-|$)/i;
export function reviewTypeTriedOf(links: Pick<ReviewTypeLinks, "linked">, rows: readonly ReviewTriedRow[], finished: (label: string) => { at: number; runner?: string | null } | null, nowMs: number, days = REVIEW_TYPE_DAYS): ReviewTypeTried {
  const typeRows = new Set(links.linked.flatMap((x) => x.rows));
  // 型の行ごとの「型が初めて出た時刻」の一番早い物（読めない型は基準にしない）
  const firstOf = new Map<number, number>();
  for (const x of links.linked) {
    const ms = Date.parse(x.firstAt ?? "");
    if (!Number.isFinite(ms)) continue;
    for (const id of x.rows) firstOf.set(id, Math.min(firstOf.get(id) ?? Infinity, ms));
  }
  const fam = rows.filter((r) => typeRows.has(r.id) || (r.parent_id != null && typeRows.has(Number(r.parent_id))));
  const since = nowMs - days * 86_400_000;
  const tried: ReviewTypeTried["tried"] = [];
  for (const r of fam) {
    const after = Math.min(firstOf.get(r.id) ?? Infinity, r.parent_id != null ? firstOf.get(Number(r.parent_id)) ?? Infinity : Infinity);
    if (!Number.isFinite(after)) continue; // 型が初めて出た時刻が読めない＝次の試験か分からない（数えない）
    let best: { label: string; at: number } | null = null;
    for (const l of r.exam_labels ?? []) {
      const lab = String(l ?? "").trim();
      if (!lab || REVIEW_TRIED_SKIP_LABEL_RE.test(lab)) continue;
      const f = finished(lab);
      if (!f || !Number.isFinite(f.at) || f.at < since || f.at > nowMs + 60_000 || f.at <= after) continue;
      if (f.runner && REVIEW_TRIED_SKIP_RUNNERS.has(String(f.runner))) continue;
      if (!best || f.at > best.at) best = { label: lab, at: f.at };
    }
    if (best) tried.push({ id: r.id, label: best.label, at: new Date(best.at).toISOString() });
  }
  return { rows: fam.length, tried: tried.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id - b.id)) };
}
