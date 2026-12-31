// scripts/lib/exam-pre-decision-same.ts — off と on の答案（brain-exam の結果の jsonl の行）から、判断の前の材料が off と on で1字も同じかを数える（純関数・LLM 0・DB 0）
//
// 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「網 v2 の off/on の点検を試験の側で作る案（ブレインの呼び出しの要求の写しの鍵を off と on で比べる）は OK です。
//   brain-core は直さないでください」・その前の決め「off/on の試験を積む時は「判断の前の材料が off と on で1字も同じ」ことを試験の中で確かめる点検を1つ入れてください
//   （凍結の外であることを、言葉でなく数で示すため）」）
// ■ 何を比べるか
//   各行の llmCalls（録音の控え・brain-exam の既定 LLM_CASSETTE=record で入る）のうち、最後の判断の呼び出し（brain-core の名札 brain_fresh・brain_full・
//   作り直しの brain_fresh_claude＝DECISION_ACTIONS）までを「判断の前の呼び出し」とする
//   （ブレインは前の呼び出しの答えと材料を全部読んでから判断する＝そこまでの要求が同じなら判断の前の材料は同じ）。
//   要求の鍵 pk は llm-cassette の鍵（宛先＋名札＋本文。毎回変わる日時・UUID・時刻だけ伏せる＝金額・物件・会話・材料の文は伏せない）。
// ■ 12/27 の本物の組で確かめた事（読むだけ・作業員W2 12/30）
//   別々に流した2回は、同じ off どうし（tml-off-1227 と 1227b）でも最初のブレインの呼び出し（brain_full）の鍵が 12/12 違った。違いは本文の
//   「N日経過」「N日前」の数だけ（試験の時計は回ごとに進む＝相対の時刻が1刻みずれる・exam-pin-time-tolerant と同じ型）。
//   → 鍵が違う時は、呼ぶ側が本文を渡せれば（CLI の --cassette-dir＝録音の normBody）相対の時刻の数だけの違いかを見て「時刻の数だけ違う」に分ける（スイッチのせいではない）。
//   → 別々に呼んだ答え（sha）が違えば、その先の要求はスイッチのせいか分からない＝そこで止める。答えを分け合う組（LLM_CASSETTE=probe の同じコミットの off/on・
//      前の main の答えの控え）なら最後の判断まで比べられる。
//   名札の無い呼び出し（埋め込み・小さな見分けなど）は回ごとに数が 0〜4 個ずれた（同じ off どうしの q406#1: 判断の前に 6個と 2個）＝並べの比べに入れない。
//      その答えが材料を変えれば、名札のある呼び出し（ブレインの要求）の本文に出る＝名札のある呼び出しの鍵で見れば足りる。失敗（miss・fail）だけは名札が無くても数える。
// ■ 分け方（問題×回ごと）
//   同じ … 判断の前の呼び出しの鍵が off と on で全部同じ（並びだけ違う＝同時に呼んだ物の順は同じと数える）
//   時刻の数だけ違う … 鍵の違いが相対の時刻の数だけ（全部見た／その先は答えが別々で見ていない、を分ける）
//   違う … それより前は鍵も答えも同じ（または時刻の数だけ）で、ある呼び出しの要求が変わった＝スイッチが変えた（名札を出す）
//   比べられない … 行が無い・失敗（行の error・窓の中の録音で止まった miss・呼び出しの失敗 fail）・判断の呼び出しが無い・
//                  鍵が違う所より前に、鍵は同じで答えが違う呼び出しがある（別々に呼んだ答えの揺れ）
//   凍結の外と言えるのは「違う 0・時刻の先を見ていない行 0・同じ 1以上」の時だけ（比べられない行は数に出す・同じに数えない）。
// 実行: npx tsx scripts/exam-pre-decision-same.ts <off.jsonl> <on.jsonl> [--cassette-dir=<録音の置き場>] [--label=<名前>] [--json=<出す先>] [--save]（読むだけ・--save は数えを置き場に残す・凍結の外と言えない時は exit 1）
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** 判断の呼び出しの名札（brain-core の LLM_ACTION_HEADER に付ける字・試験が brain-core の中に実在を見る）。
 *  ルーティングの isBrainRouteName（brain・brain_*）は使わない: brain_checkpoint（セーブデータ作り）・brain_strategy なども含み、判断の後ろの呼び出しまで窓に入るため。
 *  温め brain-warm は判断ではない（前に来れば窓の中に入るだけ） */
export const DECISION_ACTIONS: ReadonlySet<string> = new Set(["brain_fresh", "brain_full", "brain_fresh_claude"]);

export type PreCall = { pk: string; key?: string | null; sha?: string | null; action?: string | null; src?: string | null };
export type PreRow = { id: string; rep?: number | null; error?: unknown; llmCalls?: ReadonlyArray<PreCall> | null };
export type PreUnusableWhy = "行が無い" | "失敗" | "判断の呼び出しが無い" | "前の段の答えが違う";
export const PRE_UNUSABLE_WHYS: readonly PreUnusableWhy[] = ["行が無い", "失敗", "判断の呼び出しが無い", "前の段の答えが違う"];
/** 鍵の違う2つの呼び出しが、相対の時刻の数だけの違いか（呼ぶ側が本文を読んで答える・分からない時は false） */
export type RelTimeOnly = (off: PreCall, on: PreCall) => boolean;
export type PrePair =
  | { kind: "same" }
  | { kind: "time"; at: string; full: boolean }
  | { kind: "differ"; at: string }
  | { kind: "unusable"; why: PreUnusableWhy };
export type PreResult = {
  n: number;
  same: string[];
  time: Array<{ key: string; at: string; full: boolean }>;
  differ: Array<{ key: string; at: string }>;
  unusable: Array<{ key: string; why: PreUnusableWhy }>;
  /** 凍結の外と言えるか（違う 0・時刻の先を見ていない行 0・同じ 1以上） */
  ok: boolean;
};

/** 判断の前の呼び出し＝最後の判断の呼び出しまで（判断の呼び出しが無ければ null） */
export function preDecisionCalls(calls: ReadonlyArray<PreCall> | null | undefined): PreCall[] | null {
  const a = calls ?? [];
  let last = -1;
  a.forEach((c, i) => { if (DECISION_ACTIONS.has(c.action ?? "")) last = i; });
  return last < 0 ? null : a.slice(0, last + 1);
}

const keyOf = (r: PreRow) => `${r.id}#${r.rep ?? 1}`;
const stoppedCall = (c: PreCall) => c.src === "miss" || c.src === "fail";
const sortedPks = (a: ReadonlyArray<PreCall>) => a.map((c) => c.pk).sort().join("\n");
const nameOf = (c: PreCall | undefined) => c?.action ?? "名札なし";

/** 1組の分け（純関数・relTimeOnly は呼ぶ側が渡す本文の見比べ） */
export function comparePreDecisionPair(off: PreRow | undefined, on: PreRow | undefined, relTimeOnly?: RelTimeOnly): PrePair {
  if (!off || !on) return { kind: "unusable", why: "行が無い" };
  if (off.error || on.error) return { kind: "unusable", why: "失敗" };
  const a = preDecisionCalls(off.llmCalls), b = preDecisionCalls(on.llmCalls);
  if (!a || !b) return { kind: "unusable", why: "判断の呼び出しが無い" };
  if (a.some(stoppedCall) || b.some(stoppedCall)) return { kind: "unusable", why: "失敗" };
  return compareNamed(a.filter((c) => !!c.action), b.filter((c) => !!c.action), relTimeOnly);
}

/** 名札のある判断の前の呼び出しどうしを比べる（純関数） */
function compareNamed(a: ReadonlyArray<PreCall>, b: ReadonlyArray<PreCall>, relTimeOnly?: RelTimeOnly): PrePair {
  if (a.length === b.length && sortedPks(a) === sortedPks(b)) return { kind: "same" };
  let timeAt: string | null = null;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i], y = b[i];
    const sameAnswer = (x.sha ?? null) === (y.sha ?? null);
    if (x.pk === y.pk) {
      if (sameAnswer) continue;
      return timeAt ? { kind: "time", at: timeAt, full: false } : { kind: "unusable", why: "前の段の答えが違う" };
    }
    if (relTimeOnly?.(x, y)) {
      timeAt ??= nameOf(y);
      if (sameAnswer) continue;
      return { kind: "time", at: timeAt, full: false };
    }
    return { kind: "differ", at: nameOf(y) };
  }
  if (a.length !== b.length) return { kind: "differ", at: nameOf(b[a.length] ?? a[b.length]) };
  return timeAt ? { kind: "time", at: timeAt, full: true } : { kind: "same" };
}

/** off と on の行（問題×回）を比べる（純関数）。同じ問題×回が2行あれば先の行 */
export function comparePreDecision(offRows: ReadonlyArray<PreRow>, onRows: ReadonlyArray<PreRow>, relTimeOnly?: RelTimeOnly): PreResult {
  const by = (rows: ReadonlyArray<PreRow>) => { const m = new Map<string, PreRow>(); for (const r of rows) if (!m.has(keyOf(r))) m.set(keyOf(r), r); return m; };
  const A = by(offRows), B = by(onRows);
  const keys = [...new Set([...A.keys(), ...B.keys()])].sort();
  const out: PreResult = { n: keys.length, same: [], time: [], differ: [], unusable: [], ok: false };
  for (const k of keys) {
    const r = comparePreDecisionPair(A.get(k), B.get(k), relTimeOnly);
    if (r.kind === "same") out.same.push(k);
    else if (r.kind === "time") out.time.push({ key: k, at: r.at, full: r.full });
    else if (r.kind === "differ") out.differ.push({ key: k, at: r.at });
    else out.unusable.push({ key: k, why: r.why });
  }
  out.ok = out.differ.length === 0 && out.time.every((x) => x.full) && out.same.length > 0;
  return out;
}

// ── 組を流した版（2026-12-30 作業員W2・台帳 #2114・統括役 12/30 12時台「良い案です。#2108 の子の案として」）:
//    別の版（コミット）で流した off と on は、ブレインへの要求の文が版のせいで変わる＝スイッチのせいか分からない。
//    版が違う組は「同じ」「違う」のどちらにも数えない（比べられない・版が違う）。版が読めない組は数は出すが言い切らない（言い切れない・版が読めない）
/** 組を流した版（brain-exam の <label>.meta.json の head・読めない側は null） */
export type PreHeads = { off: string | null; on: string | null };
/** 版の見比べ（純関数）: 両方読めて同じ（短い sha と長い sha は頭7字以上で頭が合えば同じ）＝same・両方読めて違う＝differ・どちらか読めない＝unknown */
export function headsVerdictOf(h: PreHeads | null | undefined): "same" | "differ" | "unknown" {
  const a = typeof h?.off === "string" ? h.off.trim() : "", b = typeof h?.on === "string" ? h.on.trim() : "";
  if (!a || !b) return "unknown";
  if (a === b) return "same";
  return Math.min(a.length, b.length) >= 7 && (a.startsWith(b) || b.startsWith(a)) ? "same" : "differ";
}
const shortHead = (s: string | null | undefined): string => (typeof s === "string" && s.trim() ? s.trim().slice(0, 9) : "?");
/** 版の1行（CLI が数えの前に出す・純関数） */
export function preDecisionHeadsLine(h: PreHeads): string {
  const v = headsVerdictOf(h);
  return `  流した版: off ${shortHead(h.off)}・on ${shortHead(h.on)}${v === "same" ? "（同じ）" : v === "differ" ? "（違う＝比べられない・同じ・違うに数えない）" : "（読めない＝数は出すが言い切らない）"}`;
}

// ── 組の env（2026-12-30 作業員W2・台帳 #2115・統括役 12/30 12時台「違う名前の集まりが --switch の名前とちょうど同じ組だけを数える形で良いです。
//    値を残さず、KEY・SECRET・TOKEN の形の名前は名前も残さない所もそのままで」）:
//    off と on は試すスイッチで env が違うのが当たり前＝指紋の hash（env 全体）は使わない。meta.json の envFp.pairs（.env.local と値の違う名前と値・
//    試験の道具の名前と鍵の形の名前は brain-exam が先に外す）と switches（brain-exam が残すスイッチの形の名前と値）を off と on で比べ、
//    値の違う名前の集まりが試すスイッチの名前とちょうど同じ組だけ数える。道具の env（LLM_CASSETTE・LLM_TEST_MODE・EXAM_DB_SNAPSHOT_DAY など）は envFp の外なので、
//    meta.json の回の設定の欄（cassette・model など）と DB の写しの日（<label>.matmiss.json の day）も比べる。値は比べにだけ使い、残さない（残すのは違った名前と欄の名前だけ）。
//    見ていない物（限り）: meta に残らない道具の env（EXAM_INPUT_DIFF など）と段の表（DB）の変わり＝同じ1つの積み方（--env の並び）で守る
/** meta.json の回の設定の欄（off と on で同じでないと比べられない）。startedAt・head（版は別に比べる）・floorGaps（流した時の数え）は入れない */
export const PRE_META_RUN_FIELDS = ["cassette", "stage", "layer", "conv", "model", "draft", "ledger", "concurrency", "providerProfiles", "problemsFile", "layer1Same", "exhaustedRule", "inject", "basis", "prefMapSeed"] as const;
/** DB の写しの日の欄（meta.json の外・<label>.matmiss.json の day を呼ぶ側が渡す） */
export const PRE_SNAP_FIELD = "dbSnapshotDay";
/** 比べる回の設定の欄の全部 */
export const PRE_RUN_FIELDS: readonly string[] = [...PRE_META_RUN_FIELDS, PRE_SNAP_FIELD];
/** 名前も残さない鍵の形（統括役: KEY・SECRET・TOKEN の形の名前は名前も残さない） */
export const PRE_SECRET_NAME_RE = /KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL/i;
/** 1つの回の env の写し（値は比べにだけ使う・残さない）。読めない欄は null */
export type PreEnvSide = { pairs: Record<string, string> | null; switches: Record<string, string> | null; run: Record<string, string> | null };
/** 組の env の見比べ（残す形・名前だけ）: same＝試すスイッチだけ違う・differ＝ほかの名前か回の設定も違う・switch_same＝試すスイッチが違わない・unknown＝読めない／試すスイッチの名前が無い */
export type PreEnvVerdict = "same" | "differ" | "switch_same" | "unknown";
export type PreEnvCheck = { verdict: PreEnvVerdict; tested: string[]; others: string[]; run: string[]; hidden: number };
const PRE_ENV_VERDICTS: readonly PreEnvVerdict[] = ["same", "differ", "switch_same", "unknown"];
const valStr = (x: unknown): string => (x === null || x === undefined ? "" : typeof x === "object" ? JSON.stringify(x) : String(x));
const strMap = (v: unknown): Record<string, string> | null => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (k) out[k] = valStr(x);
  return out;
};
/** envFp.pairs の読み: meta.json は名前→値の表（brain-exam が Object.fromEntries で書く）・[名前, 値] の並びも読む（形の違う並びは読めない＝null） */
const pairsOf = (v: unknown): Record<string, string> | null => {
  if (!Array.isArray(v)) return strMap(v);
  const out: Record<string, string> = {};
  for (const p of v) {
    if (!Array.isArray(p) || typeof p[0] !== "string" || !p[0]) return null;
    out[p[0]] = valStr(p[1]);
  }
  return out;
};
/** meta.json の中身から env の写し（純関数）。snapDay＝<label>.matmiss.json の day（無い・読めない時は呼ぶ側が null） */
export function preEnvSideOf(meta: unknown, snapDay?: string | null): PreEnvSide {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return { pairs: null, switches: null, run: null };
  const m = meta as Record<string, unknown>;
  const fp = m.envFp && typeof m.envFp === "object" && !Array.isArray(m.envFp) ? (m.envFp as { pairs?: unknown }) : null;
  const run: Record<string, string> = {};
  for (const f of PRE_META_RUN_FIELDS) run[f] = valStr(m[f]);
  run[PRE_SNAP_FIELD] = valStr(snapDay);
  return { pairs: fp ? pairsOf(fp.pairs) : null, switches: strMap(m.switches), run };
}
const NOT_SET = "\u0000既定";
const diffNames = (a: Record<string, string>, b: Record<string, string>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a[k] ?? NOT_SET) !== (b[k] ?? NOT_SET));
const notSecret = (k: string) => !PRE_SECRET_NAME_RE.test(k);
/** 組の env の見比べ（純関数）。tested＝試すスイッチの名前（--switch・複数可） */
export function envCheckOf(off: PreEnvSide | null | undefined, on: PreEnvSide | null | undefined, tested: readonly string[]): PreEnvCheck {
  const t = [...new Set(tested.map((x) => x.trim()).filter(Boolean))].sort();
  const base: PreEnvCheck = { verdict: "unknown", tested: t.filter(notSecret), others: [], run: [], hidden: 0 };
  if (!off?.pairs || !on?.pairs || !off.run || !on.run) return base;
  const offRun = off.run, onRun = on.run;
  const run = PRE_RUN_FIELDS.filter((f) => (offRun[f] ?? "") !== (onRun[f] ?? ""));
  const all = new Set(diffNames(off.pairs, on.pairs));
  if (off.switches && on.switches) for (const k of diffNames(off.switches, on.switches)) all.add(k);
  const othersRaw = [...all].filter((k) => !t.includes(k));
  const others = othersRaw.filter(notSecret).sort();
  const out: PreEnvCheck = { ...base, others, run: [...run], hidden: othersRaw.length - others.length };
  if (run.length) return { ...out, verdict: "differ" };
  if (!t.length) return { ...out, verdict: all.size ? "unknown" : "switch_same" };
  if (othersRaw.length) return { ...out, verdict: "differ" };
  if (!t.every((k) => all.has(k))) return { ...out, verdict: "switch_same" };
  return { ...out, verdict: "same" };
}
const envWhy = (e: PreEnvCheck): string => [
  e.others.length ? `名前 ${e.others.slice(0, 6).join("・")}${e.others.length > 6 ? ` ほか ${e.others.length - 6}` : ""}` : "",
  e.hidden ? `鍵の形の名前 ${e.hidden}` : "",
  e.run.length ? `回の設定 ${e.run.join("・")}` : "",
].filter(Boolean).join("・");
const testedOf = (e: PreEnvCheck | null | undefined): string => (e?.tested.length ? e.tested.join("・") : "?");
/** env の1行（CLI が数えの前に出す・純関数） */
export function preDecisionEnvLine(e: PreEnvCheck): string {
  const sw = e.tested.length ? e.tested.join("・") : "（--switch なし）";
  const tail = e.verdict === "same" ? "（ほかの名前と回の設定は同じ）"
    : e.verdict === "differ" ? `（ほかも違う＝比べられない・同じ・違うに数えない: ${envWhy(e)}）`
    : e.verdict === "switch_same" ? "（試すスイッチが off と on で同じ＝比べられない）"
    : `（読めない＝数は出すが言い切らない${envWhy(e) ? `・${envWhy(e)}` : ""}）`;
  return `  組の env: 試すスイッチ ${sw}${tail}`;
}

/** 1行（問題×回と名札と数だけ・文は出さない）。heads を渡すと版の分かれ道を通す（版が違う＝数を出さず比べられない・読めない＝言い切らない・渡さない＝今までの形）。
 *  env を渡すと組の env の分かれ道も通す（ほかも違う・試すスイッチが同じ＝数を出さず比べられない・読めない＝言い切らない・渡さない＝今までの形） */
export function preDecisionLine(r: PreResult, label = "", heads?: PreHeads | null, env?: PreEnvCheck | null): string {
  const title = `- 判断の前の材料（判断の呼び出しまでの要求の鍵）が off と on で1字も同じか${label ? `（${label}）` : ""}`;
  const hv = heads === undefined ? null : headsVerdictOf(heads);
  if (hv === "differ") return `${title}: 比べられない（版が違う off ${shortHead(heads?.off)}・on ${shortHead(heads?.on)}＝同じ・違うに数えない・${r.n} 組）`;
  const ev: PreEnvVerdict | null = env === undefined ? null : env?.verdict ?? "unknown";
  if (ev === "differ") return `${title}: 比べられない（env が違う ${envWhy(env!)}＝同じ・違うに数えない・${r.n} 組）`;
  if (ev === "switch_same") return `${title}: 比べられない（試すスイッチ ${testedOf(env)} が off と on で同じ・${r.n} 組）`;
  const why = PRE_UNUSABLE_WHYS.map((w) => `${w} ${r.unusable.filter((u) => u.why === w).length}`).join("・");
  const diff = r.differ.length ? `（${r.differ.slice(0, 8).map((d) => `${d.key}: ${d.at} から`).join("・")}${r.differ.length > 8 ? " …" : ""}）` : "";
  const notFull = r.time.filter((x) => !x.full).length;
  const time = `・時刻の数だけ違う ${r.time.length}${r.time.length ? `（全部見た ${r.time.length - notFull}・その先は答えが別々で見ていない ${notFull}）` : ""}`;
  const verdict = hv === "unknown" ? "＝言い切れない（流した版が読めない）"
    : ev === "unknown" ? "＝言い切れない（組の env が読めない）"
    : r.ok ? "＝判断の前の材料は off と on で同じ（凍結の外）"
    : r.differ.length ? "＝判断の前の材料が変わった（凍結に触れる・統括役の確かめが要る）"
    : notFull ? "＝時刻のずれの先を見ていない番がある（答えを分け合う組＝probe の off/on で確かめ直す）"
    : "＝比べられた番が無い（数が出ていない）";
  return `${title}: 同じ ${r.same.length}/${r.n}${time}・違う ${r.differ.length}${diff}・比べられない ${r.unusable.length}（${why}）${verdict}`;
}

// ── 毎朝の1行の隣（2026-12-30 作業員W2・統括役の決め 12/30 10時台「地図の案（毎朝の「判断の前に網を読む道」の1行の隣に数を出す）も OK です。
//    ただし probe の組が無い日は 0 と書かず「未（組なし）」と出してください」「報告では「同じ」と「時刻の数だけ違う」を足さずに、分けて書いてください」）
/** 段を上げる前の off/on の数えを残す置き場（試験の取り置きの根の下・倉庫に上げない）。根は呼ぶ側が渡す（llm-cassette.examCacheRoot） */
export const preDecisionSaveDir = (examCacheRootDir: string): string => join(examCacheRootDir, "pre-decision-same");
/** heads は 12/30 午後から（#2114）。無い物（前の形）は版が読めない扱い＝言い切らない。env は 12/30 午後から（#2115・名前だけ）。無い物は env が読めない扱い＝言い切らない */
export type PreSaved = { label: string; at: string; off: string; on: string; probe: boolean; result: PreResult; heads?: PreHeads; env?: PreEnvCheck };
/** 答えを分け合う組（probe）か: 両方の窓の名札のある呼び出しに、本当に呼んで録った物（record）が1つも無い（純関数） */
export function probeLikeOf(offRows: ReadonlyArray<PreRow>, onRows: ReadonlyArray<PreRow>): boolean {
  let calls = 0;
  for (const r of [...offRows, ...onRows]) for (const c of (preDecisionCalls(r.llmCalls) ?? []).filter((x) => !!x.action)) { calls++; if (c.src === "record") return false; }
  return calls > 0;
}
/** 残す形（純関数・ファイルの名前は置き場の外の道を持たない＝名前だけ） */
export function preDecisionSavedOf(o: { label: string; atIso: string; offFile: string; onFile: string; offRows: ReadonlyArray<PreRow>; onRows: ReadonlyArray<PreRow>; result: PreResult; heads?: PreHeads; env?: PreEnvCheck }): PreSaved {
  const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const env = o.env ? envOfSaved(o.env) : undefined;
  return { label: o.label, at: o.atIso, off: base(o.offFile), on: base(o.onFile), probe: probeLikeOf(o.offRows, o.onRows), result: o.result, ...(o.heads ? { heads: { off: o.heads.off ?? null, on: o.heads.on ?? null } } : {}), ...(env ? { env } : {}) };
}
/** 置き場の heads の読み（純関数）: 無い＝undefined（前の形）・欄が字でない側は null（読めない） */
const headsOfSaved = (v: unknown): PreHeads | undefined => {
  if (v === undefined) return undefined;
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return { off: typeof o.off === "string" ? o.off : null, on: typeof o.on === "string" ? o.on : null };
};
/** 置き場の env の読みと書きの前の洗い（純関数）: 無い＝undefined（前の形）・判定が4つの外は unknown・名前は字だけで鍵の形を落とす・欄は PRE_RUN_FIELDS だけ・値は持たない */
const envOfSaved = (v: unknown): PreEnvCheck | undefined => {
  if (v === undefined) return undefined;
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const names = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && !!s && notSecret(s)) : []);
  const verdict = PRE_ENV_VERDICTS.find((x) => x === o.verdict) ?? "unknown";
  const hidden = typeof o.hidden === "number" && Number.isInteger(o.hidden) && o.hidden > 0 ? o.hidden : 0;
  return { verdict, tested: names(o.tested), others: names(o.others), run: names(o.run).filter((f) => PRE_RUN_FIELDS.includes(f)), hidden };
};
/** 置き場の *.json を読む（読めない物は飛ばす・形の合う物だけ） */
export function loadPreDecisionSaved(dir: string): PreSaved[] {
  if (!existsSync(dir)) return [];
  const out: PreSaved[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    try {
      const j = JSON.parse(readFileSync(join(dir, f), "utf8")) as PreSaved;
      if (typeof j?.label === "string" && typeof j.at === "string" && j.result && typeof j.result.n === "number" && Array.isArray(j.result.same) && Array.isArray(j.result.time) && Array.isArray(j.result.differ) && Array.isArray(j.result.unusable)) {
        const heads = headsOfSaved((j as { heads?: unknown }).heads);
        const env = envOfSaved((j as { env?: unknown }).env);
        const { heads: _drop, env: _dropEnv, ...rest } = j as PreSaved;
        void _drop; void _dropEnv;
        out.push({ ...rest, ...(heads === undefined ? {} : { heads }), ...(env === undefined ? {} : { env }) });
      }
    } catch { /* 飛ばす */ }
  }
  return out;
}
const jstShort = (iso: string) => { const d = new Date(Date.parse(iso) + 9 * 3_600_000).toISOString(); return `${d.slice(5, 7)}/${d.slice(8, 10)} ${d.slice(11, 16)}`; };
/** 毎朝の1行の隣の字（純関数）。直近 windowH 時間の probe の組のうち一番新しい物。無ければ「未（組なし）」（0 と書かない）・読めない時は null を渡す */
export function preDecisionMorningPart(saved: ReadonlyArray<PreSaved> | null, nowMs: number, windowH = 24): string {
  const head = "段を上げる前の off/on（probe の組）の判断の前の材料";
  if (!saved) return `${head}: 未（置き場を読めない）`;
  const probe = saved.filter((s) => s.probe && Number.isFinite(Date.parse(s.at))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const hit = probe.find((s) => nowMs - Date.parse(s.at) <= windowH * 3_600_000 && Date.parse(s.at) <= nowMs);
  if (!hit) return `${head}: 未（組なし${probe[0] ? `・最後の組 ${probe[0].label} ${jstShort(probe[0].at)}` : ""}）`;
  // 版の分かれ道（#2114）: 版が違う組は数を出さない（同じ・違うに数えない）・版が読めない組（前の形を含む）は数を出すが言い切らない
  const hv = headsVerdictOf(hit.heads);
  const where = `${hit.label}・${jstShort(hit.at)}`;
  if (hv === "differ") return `${head}: 比べられない（版が違う off ${shortHead(hit.heads?.off)}・on ${shortHead(hit.heads?.on)}＝同じ・違うに数えない・${where}）`;
  // env の分かれ道（#2115）: ほかの名前か回の設定も違う組・試すスイッチが違わない組は数を出さない・env の無い組（前の形を含む）は数を出すが言い切らない
  const ev: PreEnvVerdict = hit.env?.verdict ?? "unknown";
  if (ev === "differ") return `${head}: 比べられない（env が違う ${envWhy(hit.env!)}＝同じ・違うに数えない・${where}）`;
  if (ev === "switch_same") return `${head}: 比べられない（試すスイッチ ${testedOf(hit.env)} が off と on で同じ・${where}）`;
  const r = hit.result;
  const notFull = r.time.filter((x) => !x.full).length;
  const ver = hv === "same" ? `・版 ${shortHead(hit.heads?.off)}` : "・版 読めない";
  const sw = ev === "same" ? `・試す ${testedOf(hit.env)}` : "・env 読めない";
  const verdict = hv === "unknown" ? "＝言い切れない（版が読めない）" : ev === "unknown" ? "＝言い切れない（env が読めない）" : r.ok ? "＝同じ（凍結の外）" : r.differ.length ? "＝変わった（凍結に触れる）" : "＝言い切れない";
  return `${head}: 同じ ${r.same.length}・時刻の数だけ違う ${r.time.length}${notFull ? `（先を見ていない ${notFull}）` : ""}・違う ${r.differ.length}${r.differ.length ? `（${r.differ.slice(0, 4).map((d) => `${d.key}: ${d.at}`).join("・")}${r.differ.length > 4 ? " …" : ""}）` : ""}・比べられない ${r.unusable.length}／${r.n}（${where}${ver}${sw}）${verdict}`;
}

// ── 7日の訳の数（2026-12-30 作業員W2・台帳 #2117・#2114 の子・統括役 12/30 12時台「良い案です。#2114 の子として台帳に todo で1行にしてください。作るのは #2116 の後です」）
//   理解の書面: ①形＝順に行う手（7日の probe の組を数える）。組ごとの訳は毎朝の1行の隣（preDecisionMorningPart）と同じ分かれ道の順で1つ
//     （版が違う → env が違う（回の設定が違う／env の名前が違う） → 試すスイッチが同じ → 版が読めない → env が読めない → 比べられた）。
//   ②前提＝前: 置き場の組（loadPreDecisionSaved・probe の印のある組だけ＝毎朝の1行と同じ）。後: 毎朝の網の道の1行の隣（check-linkage の netLine の一番新しい組の字の後ろ）。
//     例外: 7日に組が無い＝「未（組なし）」（0 と書かない）・置き場を読めない＝「読めない」・時刻の読めない組と今より先の組は数えない
//   ③入れ物: 1行の字だけ（数と訳の名だけ・値と文は持たない）。比べられたはいつも出し、ほかの訳は多い順に3つまで（朝の1行を長くしない・残りは「ほか」）。
//     比べられた組が 0 で2組以上＝⚠（毎晩同じ訳で比べられないままの型）
//   ④私の要約: 朝の1行は一番新しい1組の訳しか出さないので、7日の訳の数を隣に足し、比べられないままの型を早く見つける
export type PreKind = "比べられた" | "版が違う" | "回の設定が違う" | "env の名前が違う" | "試すスイッチが同じ" | "版が読めない" | "env が読めない";
export const PRE_KINDS: readonly PreKind[] = ["比べられた", "版が違う", "回の設定が違う", "env の名前が違う", "試すスイッチが同じ", "版が読めない", "env が読めない"];
export const PRE_WEEK_DAYS = 7;
export const PRE_WEEK_TOP = 3;
/** 組の訳（純関数・毎朝の1行の隣と同じ分かれ道の順）。env が違う組は回の設定が違えば回の設定（envCheckOf も回の設定を先に見る）・違わなければ名前（鍵の形の名前を含む） */
export function preKindOf(s: Pick<PreSaved, "heads" | "env">): PreKind {
  const hv = headsVerdictOf(s.heads);
  if (hv === "differ") return "版が違う";
  const ev: PreEnvVerdict = s.env?.verdict ?? "unknown";
  if (ev === "differ") return s.env?.run.length ? "回の設定が違う" : "env の名前が違う";
  if (ev === "switch_same") return "試すスイッチが同じ";
  if (hv === "unknown") return "版が読めない";
  if (ev === "unknown") return "env が読めない";
  return "比べられた";
}
/** 7日の probe の組の訳ごとの数（純関数・今より先と時刻の読めない組は数えない・ちょうど7日は入る） */
export function preKindCountsOf(saved: ReadonlyArray<PreSaved>, nowMs: number, days = PRE_WEEK_DAYS): { n: number; by: Record<PreKind, number> } {
  const by = Object.fromEntries(PRE_KINDS.map((k) => [k, 0])) as Record<PreKind, number>;
  let n = 0;
  for (const s of saved) {
    if (!s.probe) continue;
    const at = Date.parse(s.at);
    if (!Number.isFinite(at) || at > nowMs || nowMs - at > days * 86_400_000) continue;
    by[preKindOf(s)]++;
    n++;
  }
  return { n, by };
}
/** 毎朝の1行の隣の、7日の訳の数（純関数・preDecisionMorningPart の後ろに付ける字・「／」で始まる） */
export function preDecisionWeekPart(saved: ReadonlyArray<PreSaved> | null, nowMs: number, days = PRE_WEEK_DAYS): string {
  const head = `${days}日の probe の組`;
  if (!saved) return `／${head}: 読めない`;
  const c = preKindCountsOf(saved, nowMs, days);
  if (!c.n) return `／${head}: 未（組なし）`;
  const others = PRE_KINDS.filter((k) => k !== "比べられた" && c.by[k] > 0).sort((a, b) => c.by[b] - c.by[a] || PRE_KINDS.indexOf(a) - PRE_KINDS.indexOf(b));
  const rest = others.slice(PRE_WEEK_TOP).reduce((s, k) => s + c.by[k], 0);
  const warn = c.by["比べられた"] === 0 && c.n >= 2;
  return `／${warn ? "⚠ " : ""}${head} ${c.n}: 比べられた ${c.by["比べられた"]}${others.slice(0, PRE_WEEK_TOP).map((k) => `・${k} ${c.by[k]}`).join("")}${rest ? `・ほか ${rest}` : ""}${warn ? "（比べられないまま）" : ""}`;
}
