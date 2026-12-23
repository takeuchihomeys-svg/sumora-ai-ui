// scripts/lib/brain-link-map.ts — 連携の地図（ブレイン）: 統括の役・竹内さんの P1 の決め・材料のスイッチ・後ろの決め打ちを、
//   本番の段・届き・後の段の決め直し・読む量で1枚に並べる（純関数・DB なし・LLM なし）。台本は scripts/brain-link-map.ts。
//
// 2026-12-23 作業員W1（台帳 #1473・#818 の続き・竹内さん 12/23 16時の頼み KB 7c013cf3
//   「これブレイン届いてなかったのさ、何が原因なんかな。…統括とか…全部連携できてるんかな。…統括の部分強化せえへんと、ちゃんとした質にならへん…
//    統括がちゃんと管理とかせえへんと API も…大量に使ってしまう可能性あるから…質を優先してやれるように、徹底的にお願い」）。
//   足す前に測る。既にある物は作り直さずに読む:
//     段: app/lib/rollout.ts の stageOf と同じ順（段の表 → env の NAME_STAGE → env の NAME → コードの既定）。段の表は段で読むスイッチ（STAGED_SWITCHES）だけに効く
//     届き: 本番の digest（brain_decision_logs）の材料の印 mtk・欄の名前・取り寄せた決め pr.pulled.kb
//     決め直し: 勝った決まりは scripts/lib/read-to-use.winnerRule・道の書き換えは digest.rw（la→最終@決まり）・統括の重点との食い違いは conductor-focus.focusConflict
//     （W2 の estimate_to_reply・two_stage_promise の60日の表と同じ形＝決めた番・ブレインと違う番・統括と逆の番・スタッフがどちらと同じか）
//     決めの届く道: app/lib/kb-reach-gap（code／situation／none）に、名前が出るスイッチの本番の段を重ねる（コードの印があっても off なら届かない）
//   出す物: 線ごとの状態（生きている／一部／off／届かず／印なし／道なし）・朝の1行・台帳の行の効き（done なのに off・届かず を点検が読める形）
import type { Stage } from "../../app/lib/rollout";
import { winnerRule } from "./read-to-use";

// ─── 1. 本番の段 ───────────────────────────────────────────────
export type StageKind = "all" | "pct" | "yuma" | "shadow" | "off" | "unknown";
export type ProdStage = { name: string; kind: StageKind; pct: number | null; from: "table" | "env" | "default" | "unknown"; value: string; tableIgnored?: true };
export type StageSrc = {
  /** rollout_overrides（switch_name → stage の字） */
  table: ReadonlyMap<string, string>;
  /** 本番の env の値（brain_switch_versions の最新の行・頭が recordedPrefixes の名前だけ記録される）。読めない時は null */
  env: ReadonlyMap<string, string> | null;
  /** Vercel の本番の env の名前（値は読まない）。無ければ null */
  envNames?: ReadonlySet<string> | null;
  recordedPrefixes: readonly string[];
  /** 段の表を読むスイッチと既定の段（STAGED_SWITCHES） */
  staged: ReadonlyMap<string, Stage>;
  /** コードの既定の値（linkage-switch-defaults の on/off/shadow 等） */
  defaults: ReadonlyMap<string, string>;
  /** 段で読むが、読む所ごとに既定の段が違う（`DEFAULT_ON[f] ? STAGE_ALL : STAGE_OFF` 等）名前＝コードの既定は決められない */
  stagedUnknown?: ReadonlySet<string>;
};

const kindOfStage = (s: Stage): { kind: StageKind; pct: number | null } => (s.kind === "pct" ? { kind: "pct", pct: s.pct } : { kind: s.kind, pct: null });
/** 段の字（all・on・off・yuma・pct:N）→ 段。読めない字は null（rollout.parseStage と同じ） */
export function parseStageText(v: string | null | undefined): Stage | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s === "off") return { kind: "off" };
  if (s === "yuma") return { kind: "yuma" };
  if (s === "all" || s === "on") return { kind: "all" };
  const m = /^pct:(\d{1,3})$/.exec(s);
  if (m) { const p = Math.min(100, Number(m[1])); return p >= 100 ? { kind: "all" } : p <= 0 ? { kind: "yuma" } : { kind: "pct", pct: p }; }
  return null;
}
/** env の値（段で読まないスイッチ）→ 段の種類。off・0・false・なし・空は off、shadow・log・record は記録だけ、それ以外（on・場面の一覧・数）は all */
export function kindOfValue(v: string): { kind: StageKind; pct: number | null } {
  const s = String(v ?? "").trim().toLowerCase();
  if (["off", "0", "false", "なし", "", "no"].includes(s)) return { kind: "off", pct: null };
  if (["shadow", "log", "record", "dry", "記録"].includes(s)) return { kind: "shadow", pct: null };
  const st = parseStageText(s);
  if (st) return kindOfStage(st);
  if (s === "?") return { kind: "unknown", pct: null };
  return { kind: "all", pct: null };
}
const stageText = (s: Stage) => (s.kind === "pct" ? `pct:${s.pct}` : s.kind);

/** 1本のスイッチの本番の段（rollout.stageOf と同じ順） */
export function prodStageOf(name: string, src: StageSrc): ProdStage {
  const staged = src.staged.get(name);
  const t = src.table.get(name);
  if (staged && t != null) { const p = parseStageText(t); if (p) return { name, ...kindOfStage(p), from: "table", value: t }; }
  const ignored = !staged && t != null ? ({ tableIgnored: true } as const) : {};
  if (staged) { const ev = src.env?.get(`${name}_STAGE`); const p = parseStageText(ev); if (ev != null && p) return { name, ...kindOfStage(p), from: "env", value: ev }; }
  const v = src.env?.get(name);
  if (v != null) {
    if (staged) { const s = String(v).trim().toLowerCase(); if (s === "on") return { name, kind: "all", pct: null, from: "env", value: v }; if (s === "off") return { name, kind: "off", pct: null, from: "env", value: v }; }
    else return { name, ...kindOfValue(v), from: "env", value: v, ...ignored };
  }
  const recorded = src.env != null && src.recordedPrefixes.some((p) => name.startsWith(p));
  if (!recorded && src.envNames?.has(name)) return { name, kind: "unknown", pct: null, from: "env", value: "?（名前だけ）", ...ignored };
  if (staged && src.stagedUnknown?.has(name)) return { name, kind: "unknown", pct: null, from: "default", value: "?（読む所で既定が違う）" };
  if (staged) return { name, ...kindOfStage(staged), from: "default", value: stageText(staged) };
  const d = src.defaults.get(name);
  if (d != null) return { name, ...kindOfValue(d), from: "default", value: d, ...ignored };
  return { name, kind: "unknown", pct: null, from: "unknown", value: "?", ...ignored };
}
/** お客様の番に効いているか（all・pct の一部）。yuma・shadow・off・読めないは効いていない */
export const isLive = (s: ProdStage): boolean => s.kind === "all" || (s.kind === "pct" && (s.pct ?? 0) > 0);
export const stageLabel = (s: ProdStage): string => `${s.name}=${s.kind === "pct" ? `pct:${s.pct}` : s.kind}（${s.from === "table" ? "段の表" : s.from === "env" ? "env" : s.from === "default" ? "コードの既定" : "読めない"}${s.tableIgnored ? "・段の表の行は効かない" : ""}）`;

// ─── 2. 本番の番（brain_decision_logs の1行 → 1番） ─────────────────
export type BrainTurn = {
  id: string; conv8: string; at: string;
  /** digest の欄の名前 */
  keys: ReadonlySet<string>;
  /** 材料の印（digest.mtk） */
  marks: ReadonlySet<string>;
  /** 取り寄せた決め（digest.pr.pulled.kb の id8）と、そのブロックの字数 */
  pulledKb: readonly string[]; pulledChars: number | null;
  /** 勝った決まり（decision_source）・LLM の AIX（digest.la）・最終の AIX（reply_mode=aix の action・返信は null）・道の書き換え（digest.rw） */
  ds: string | null; la: string | null; final: string | null; rw: string | null;
  /** 下げた上書き（digest.dm・決まりは当たったがブレインのまま）の数 */
  demoted: number;
  /** 統括の重点（digest.fc の頭・focus の語） */
  fc: string | null;
  /** スタッフの実際の一手（null＝返信・undefined＝まだ） */
  actual: string | null | undefined;
  /** その番の brain_fresh の入力トークン（素＋キャッシュ読み＋書き）。結べなければ null */
  tokens: number | null;
  /** digest の素（使ったの目印 material-priority.USED_MARKERS が読む）。無ければ {} の扱い */
  digest?: Record<string, unknown>;
};
export type DecisionRow = {
  id: string; conversation_id: string; created_at: string; digest: Record<string, unknown> | null;
  suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null; actual_aix_type: string | null; actual_at: string | null;
};
const strOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
export function turnOfRow(r: DecisionRow, tokens: number | null = null): BrainTurn {
  const d = (r.digest ?? {}) as Record<string, unknown>;
  const pr = (d.pr ?? null) as { pulled?: { kb?: unknown; chars?: unknown } } | null;
  const kb = Array.isArray(pr?.pulled?.kb) ? (pr!.pulled!.kb as unknown[]).map(String) : [];
  const fcRaw = strOf(d.fc);
  return {
    id: r.id, conv8: String(r.conversation_id ?? "").slice(0, 8), at: r.created_at,
    keys: new Set(Object.keys(d).filter((k) => d[k] != null && d[k] !== "" && !(Array.isArray(d[k]) && !(d[k] as unknown[]).length))),
    marks: new Set(String(d.mtk ?? "").split(",").map((x) => x.trim()).filter(Boolean)),
    pulledKb: kb, pulledChars: typeof pr?.pulled?.chars === "number" ? (pr!.pulled!.chars as number) : null,
    ds: strOf(r.decision_source) ?? strOf(d.ds), la: strOf(d.la), final: r.suggested_reply_mode === "aix" ? strOf(r.suggested_action) : null, rw: strOf(d.rw),
    demoted: typeof d.dm === "number" ? d.dm : 0,
    fc: fcRaw ? fcRaw.split("|")[0].split(":")[0] : null,
    actual: r.actual_at ? strOf(r.actual_aix_type) : undefined,
    tokens, digest: d,
  };
}

// ─── 3. 届き ───────────────────────────────────────────────────
/** 届いた印: mark＝材料の印（mtk）・key＝digest の欄がある・kb＝取り寄せた決めの id8 */
export type MarkRef = { src: "mark" | "key" | "kb"; key: string };
export type Reach = { n: number; hit: number; rate: number | null };
export function hasMark(t: BrainTurn, m: MarkRef): boolean {
  return m.src === "mark" ? t.marks.has(m.key) : m.src === "key" ? t.keys.has(m.key) : t.pulledKb.includes(m.key.slice(0, 8));
}
/** 印のどれかがある番の割合（印が無い線は null＝測れない） */
export function reachOf(marks: readonly MarkRef[], turns: readonly BrainTurn[]): Reach | null {
  if (!marks.length) return null;
  const hit = turns.filter((t) => marks.some((m) => hasMark(t, m))).length;
  return { n: turns.length, hit, rate: turns.length ? hit / turns.length : null };
}

// ─── 4. 後の段の決め直し（後ろの決め打ちごと・W2 の60日の表と同じ形） ───
export type OverrideCount = {
  rule: string;
  /** ① その決まりが道を決めた番（勝った決まり＝この決まり） */
  decided: number;
  /** ② そのうちブレイン（LLM の AIX）の答えを書き換えた番（digest.rw） */
  changed: number;
  /** ② そのうち統括の重点と食い違う向きに変えた番（ブレインの答えは重点と食い違わず、最終が食い違う） */
  againstConductor: number;
  /** ③ 書き換えた番のスタッフの実際: 決まりと同じ・ブレインと同じ・どちらでもない・まだ */
  withRule: number; withBrain: number; other: number; open: number;
  /** ③ 統括と逆の番のうち、スタッフの実際が統括の重点と食い違わない番 */
  withConductor: number;
  /** 例（会話の頭8字:ブレイン→最終） */
  ex: string[];
  /** 最初に見た decision_source の素（台帳 brain-override-ledger.ledgerOfDs は頭の印 signal: 等で当てる＝winnerRule の値では当たらない行がある） */
  dsSample: string | null;
};
export type OverrideDeps = {
  winnerRule: (ds: string | null | undefined) => string;
  aixKey: (v: string | null | undefined) => string;
  /** conductor-focus.focusConflict（重点と最初の判断の食い違い・無ければ null） */
  focusConflict: (focus: never, first: { aix: string | null }) => string | null;
  isFocus: (v: string) => boolean;
};
/** digest.rw（"estimate_sheet→返信@no_aix:llm+estimate_to_reply"）→ 前と後（返信は null） */
export function parseRw(rw: string | null): { from: string | null; to: string | null; by: string } | null {
  const m = /^(.*?)→(.*?)@(.*)$/.exec(String(rw ?? ""));
  if (!m) return null;
  const v = (s: string) => (s === "返信" || !s.trim() ? null : s.trim());
  return { from: v(m[1]), to: v(m[2]), by: m[3] };
}
export function overrideCounts(turns: readonly BrainTurn[], deps: OverrideDeps, exMax = 3): OverrideCount[] {
  const by = new Map<string, OverrideCount>();
  for (const t of turns) {
    const rule = deps.winnerRule(t.ds);
    if (rule === "llm") continue;
    const c = by.get(rule) ?? { rule, decided: 0, changed: 0, againstConductor: 0, withRule: 0, withBrain: 0, other: 0, open: 0, withConductor: 0, ex: [], dsSample: t.ds };
    by.set(rule, c);
    c.decided++;
    const rw = parseRw(t.rw);
    if (!rw) continue;
    c.changed++;
    const from = deps.aixKey(rw.from), to = deps.aixKey(rw.to);
    if (c.ex.length < exMax) c.ex.push(`${t.conv8}:${from}→${to}`);
    const fcOk = t.fc && deps.isFocus(t.fc);
    const against = !!fcOk && deps.focusConflict(t.fc as never, { aix: rw.to }) != null && deps.focusConflict(t.fc as never, { aix: rw.from }) == null;
    if (against) c.againstConductor++;
    if (t.actual === undefined) { c.open++; continue; }
    const act = deps.aixKey(t.actual);
    if (act === to) c.withRule++; else if (act === from) c.withBrain++; else c.other++;
    if (against && deps.focusConflict(t.fc as never, { aix: t.actual }) == null) c.withConductor++;
  }
  return [...by.values()].sort((a, b) => b.changed - a.changed || b.decided - a.decided);
}
/** 決め直しの害の見込み（スタッフがブレイン側・統括側だった番 − 決まり側だった番）。並べる順に使う */
export const overrideHarm = (c: OverrideCount): number => c.withBrain + c.withConductor - c.withRule;

/** 後ろの決め打ちの台帳（scripts/lib/brain-override-ledger の OVERRIDE_LEDGER）の1行の入力 */
export type OvLedgerIn = { id: string; layer: string; name: string; sw: string; trace: string; safety?: true; measurable: boolean };
/** 台帳の1行を地図の5つの欄で: 本番の段（決め打ちが効くか）・届き＝道を決めた番・使われた＝ブレインを書き換えた番・決め直し＝スタッフがどちら側か・読む量＝決定論で0 */
export type OvLedgerRow = {
  id: string; layer: string; name: string; trace: string; safety: boolean; measurable: boolean;
  switches: string[]; stages: string[];
  /** 決め打ちが本番で効くか（スイッチが無い＝常に・BRAIN_DEMOTE_* は on で下げる＝効かない向き）。読めない段があれば null */
  active: boolean | null;
  fired: number; changed: number; againstConductor: number; withRule: number; withBrain: number; withConductor: number; open: number; harm: number;
  rules: string[]; ex: string[];
};
/** 下げるスイッチ（on で決め打ちを材料に下げる＝決め打ちは効かない） */
export const isDemoteSwitch = (name: string): boolean => /(?:^|_)DEMOTE(?:_|$)/.test(name);
export function overrideLedgerRows(
  ledger: readonly OvLedgerIn[], counts: readonly OverrideCount[], ledgerOf: (ds: string | null | undefined) => { id: string } | null, src: StageSrc, known: ReadonlySet<string>,
): { rows: OvLedgerRow[]; unlisted: OverrideCount[] } {
  const byId = new Map<string, OverrideCount[]>();
  const unlisted: OverrideCount[] = [];
  for (const c of counts) {
    const lr = ledgerOf(c.dsSample ?? c.rule);
    if (!lr) { unlisted.push(c); continue; }
    (byId.get(lr.id) ?? byId.set(lr.id, []).get(lr.id)!).push(c);
  }
  const rows = ledger.map((l): OvLedgerRow => {
    const switches = switchNamesInText(l.sw, known);
    const st = switches.map((s) => prodStageOf(s, src));
    const active = st.some((s) => s.kind === "unknown") ? null : st.every((s) => (isDemoteSwitch(s.name) ? !isLive(s) : isLive(s)));
    const cs = byId.get(l.id) ?? [];
    const sum = (k: "decided" | "changed" | "againstConductor" | "withRule" | "withBrain" | "withConductor" | "open") => cs.reduce((a, c) => a + c[k], 0);
    const r = { fired: sum("decided"), changed: sum("changed"), againstConductor: sum("againstConductor"), withRule: sum("withRule"), withBrain: sum("withBrain"), withConductor: sum("withConductor"), open: sum("open") };
    return { id: l.id, layer: l.layer, name: l.name, trace: l.trace, safety: !!l.safety, measurable: l.measurable, switches, stages: st.map(stageLabel), active, ...r, harm: r.withBrain + r.withConductor - r.withRule, rules: cs.map((c) => c.rule), ex: cs.flatMap((c) => c.ex).slice(0, 3) };
  });
  return { rows, unlisted };
}

// ─── 4b. スイッチ → 材料の印（印の表に無い時はコードの印の名前で当てる） ───────────────
/** コードが書く材料の印のキー（`materialMarks.x =`・`marks.x =`） */
export function codeMarkKeysFromSource(src: string): string[] {
  return [...new Set([...src.matchAll(/\b(?:materialMarks|marks)\.([a-z][a-z0-9_]{2,})\s*=(?!=)/g)].map((m) => m[1]))];
}
/** 印の表（SWITCH_TARGET_MARK・SWITCH_REACH）が先。無ければスイッチ名の小文字（頭の brain_ は外しても）がコードの印にある時だけそれ
 *  （12/23 の昼: CHECK_PARTIAL_ACK_CLOSE・SECOND_RANK_WAIT_CLOSE は印 check_partial_ack_close 等を書くのに表に無く「印なし」と出ていた） */
export function markOfSwitch(sw: string, table: (sw: string) => string | null, codeMarks: ReadonlySet<string>): string | null {
  const t = table(sw);
  if (t) return t;
  const lc = sw.toLowerCase();
  if (codeMarks.has(lc)) return lc;
  const nb = lc.replace(/^brain_/, "");
  return nb !== lc && codeMarks.has(nb) ? nb : null;
}

/** 段で読む読み手（stagedOn・stagedOnGlobal・stageOnNow・stageOn）の名前と、その呼び出しに書いた既定の段（STAGE_ALL・{ kind: "all" }＝all・三項＝?・無し＝off）。
 *  12/23: CONDUCTOR_INTAKE は stageOnNow(…, { kind: "all" }) なのに名簿の外なので既定 off と読み、本番で毎番動いているのに off と出ていた */
export function stagedReaderDefaultsFromSource(src: string): Array<{ name: string; def: "all" | "off" | "?" }> {
  const out: Array<{ name: string; def: "all" | "off" | "?" }> = [];
  // 後ろの字は先読み（?=）で取る＝同じ行の次の呼び出しを食べない
  for (const m of src.matchAll(/\b(?:stagedOn(?:Global)?|stageOnNow|stageOn)\(\s*["'`]([A-Z][A-Z0-9_]+)["'`](?=([^\n]{0,160}))/g)) {
    const args = m[2].split(/\b(?:stagedOn(?:Global)?|stageOnNow|stageOn)\(/)[0].split(")")[0];
    const all = /\bSTAGE_ALL\b|kind:\s*["']all["']/.test(args);
    out.push({ name: m[1], def: all ? (/\?(?!\?)/.test(args.replace(/\?\?/g, "")) ? "?" : "all") : "off" });
  }
  return out;
}

// ─── 4c. コードの既定（env の読み手の形から・段で読まない名前） ─────────────────
/** 読み手の形からコードの既定を決める（`env.X ?? "on"`・`!== "off"`＝on／`=== "on"`・`on(env.X)`＝off）。
 *  同じ名前が on と off の両方の形で読まれていれば決めない（入れない）。process.env.X も env.X に当たる */
export function envReaderDefaults(src: string): Map<string, "on" | "off"> {
  const seen = new Map<string, Set<"on" | "off">>();
  for (const m of src.matchAll(/\benv(?:\.([A-Z][A-Z0-9_]{3,})|\[\s*["']([A-Z][A-Z0-9_]{3,})["']\s*\])/g)) {
    const name = m[1] ?? m[2];
    const at = m.index ?? 0;
    // 同じ行の別の読み（`env.A === "on" || env.B !== "off"`）の形を取らないよう、次の env・|| && ; で切る
    const after = src.slice(at + 3, at + 110).split("\n")[0].split(/\|\||&&|;|\benv[.[]/)[0];
    const before = src.slice(Math.max(0, at - 16), at).split("\n").pop() ?? "";
    let v: "on" | "off" | null = null;
    if (/\?\?\s*["']on["']/.test(after) || /!==?\s*["']off["']/.test(after)) v = "on";
    else if (/===?\s*["'](?:on|1|true)["']/.test(after) || /\bon\(\s*(?:process\.)?$/.test(before)) v = "off";
    if (!v) continue;
    (seen.get(name) ?? seen.set(name, new Set()).get(name)!).add(v);
  }
  const out = new Map<string, "on" | "off">();
  for (const [k, vs] of seen) if (vs.size === 1) out.set(k, [...vs][0]);
  return out;
}

// ─── 5. 読む量 ─────────────────────────────────────────────────
export type ReadCost = { nWith: number; nWithout: number; tokWith: number | null; tokWithout: number | null; diff: number | null };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
/** 印のある番とない番の brain_fresh の入力の平均の差（同じ期間・交絡あり＝番の重さも混ざる） */
export function readCostOf(has: (t: BrainTurn) => boolean, turns: readonly BrainTurn[]): ReadCost {
  const w = turns.filter((t) => t.tokens != null && has(t)).map((t) => t.tokens!);
  const wo = turns.filter((t) => t.tokens != null && !has(t)).map((t) => t.tokens!);
  const a = mean(w), b = mean(wo);
  return { nWith: w.length, nWithout: wo.length, tokWith: a == null ? null : Math.round(a), tokWithout: b == null ? null : Math.round(b), diff: a == null || b == null ? null : Math.round(a - b) };
}
/** 1番あたりのトークンの増え → 月の費用（素の入力の単価・$/100万） */
export function usdPerMonth(tokensPerTurn: number, turnsPerWeek: number, inUsdPerM: number): number {
  return (tokensPerTurn * turnsPerWeek * (30 / 7) * inUsdPerM) / 1e6;
}

// ─── 6. 線と状態 ───────────────────────────────────────────────
export type LineKind = "conductor" | "decision" | "material" | "override" | "table";
export type MapLine = {
  id: string; kind: LineKind; name: string; switches: readonly string[]; marks: readonly MarkRef[]; ledger?: readonly number[]; note?: string; noPath?: boolean;
  /** 届きの印は無いが、スイッチが生きていればコードの道で動く（決めがコードに書かれている）。その理由の字。状態は code＝コードで動く（届きの印なし）。無ければ印なし */
  assume?: string;
  /** 使われたか（届いた番＝印のある番の digest で決める・material-priority.USED_MARKERS の形: true＝使った・false＝使わなかった・null＝決められない）。無ければ測れない */
  used?: (t: BrainTurn) => boolean | null;
};
export type LineStatus = "live" | "partial" | "code" | "off" | "not_reached" | "no_mark" | "no_path";
export const STATUS_JA: Record<LineStatus, string> = { live: "生きている", partial: "一部", code: "コードで動く（届きの印なし）", off: "off", not_reached: "届かず", no_mark: "印なし", no_path: "道なし" };
const ZERO = (): Record<LineStatus, number> => ({ live: 0, partial: 0, code: 0, off: 0, not_reached: 0, no_mark: 0, no_path: 0 });
/** 使われた: 届いた番のうち、使ったの目印が決められた番（of）と使った番（ok） */
export type Use = { of: number; ok: number };
/** 後の段の決め直し（線ごと）: 届いた番（n）のうち、後ろの決め打ちがブレインの道を書き換えた番（rw・digest.rw）と一番多い決め打ち */
export type Redo = { n: number; rw: number; top: string | null };
export function useOf(line: Pick<MapLine, "marks" | "used">, turns: readonly BrainTurn[]): Use | null {
  if (!line.used) return null;
  let of = 0, ok = 0;
  for (const t of turns) {
    if (line.marks.length && !line.marks.some((m) => hasMark(t, m))) continue;
    const u = line.used(t);
    if (u == null) continue;
    of++; if (u) ok++;
  }
  return { of, ok };
}
export function redoOf(marks: readonly MarkRef[], turns: readonly BrainTurn[]): Redo | null {
  if (!marks.length) return null;
  const hit = turns.filter((t) => marks.some((m) => hasMark(t, m)));
  const by = new Map<string, number>();
  let rw = 0;
  for (const t of hit) {
    if (!parseRw(t.rw)) continue;
    rw++;
    const r = winnerRule(t.ds);
    by.set(r, (by.get(r) ?? 0) + 1);
  }
  const top = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return { n: hit.length, rw, top: top ? `${top[0]}×${top[1]}` : null };
}
export type LineRow = Omit<MapLine, "switches" | "marks" | "used"> & { switches: string[]; marks: MarkRef[]; stages: ProdStage[]; live: boolean; reach: Reach | null; use: Use | null; redo: Redo | null; read: ReadCost | null; status: LineStatus; why: string };
/** minTurns: 印0を「届かず」と言うのに要る番の数（少ない番の0は場面が来ていないだけかもしれない＝印なしの扱い）。
 *  段が読めない（unknown）スイッチは off と言わない（12/23 の昼の読みで ROUTE_TO_BRIEF が「読めない」なのに届き 14/14 で off と出ていた）: 印があれば届きで決め、無ければ印なし */
export function lineRowOf(line: MapLine, src: StageSrc, turns: readonly BrainTurn[], o: { minTurns?: number } = {}): LineRow {
  const minTurns = o.minTurns ?? 100;
  const stages = line.switches.map((s) => prodStageOf(s, src));
  const offSt = stages.filter((s) => !isLive(s) && s.kind !== "unknown");
  const unk = stages.filter((s) => s.kind === "unknown");
  const reach = reachOf(line.marks, turns);
  const read = line.marks.length ? readCostOf((t) => line.marks.some((m) => hasMark(t, m)), turns) : null;
  const { used: _u, ...rest } = line;
  void _u;
  const base = { ...rest, switches: [...line.switches], marks: [...line.marks], stages, live: !offSt.length && !unk.length, reach, use: useOf(line, turns), redo: redoOf(line.marks, turns), read };
  if (line.noPath) return { ...base, live: false, status: "no_path", why: line.note ?? "ブレインに届く道が無い" };
  // off なのに届きの印がある＝段の読み違い（コードの既定の読み落とし）か、印がこのスイッチに依らない。状態は off のまま、なぜに出す
  if (offSt.length) return { ...base, status: "off", why: `本番で効いていない: ${offSt.map(stageLabel).join("・")}${reach?.hit ? `・ただし届きの印 ${reach.hit}/${reach.n}（段の読み違いか、印がこのスイッチに依らない）` : ""}` };
  const unkWhy = unk.length ? `段が読めない（${unk.map(stageLabel).join("・")}）・` : "";
  if (unk.length && !reach?.hit) return { ...base, status: "no_mark", why: `${unkWhy}届きの印${reach ? ` 0/${reach.n}` : "なし"}` };
  if (!reach) return line.assume ? { ...base, status: "code", why: line.assume } : { ...base, status: "no_mark", why: `届いたかの印が無い（測れない）${stages.length ? `・${stages.map(stageLabel).join("・")}` : ""}` };
  if (!reach.n) return { ...base, status: "no_mark", why: "本番の番が無い" };
  if (!reach.hit) return reach.n < minTurns ? { ...base, status: "no_mark", why: `番が少ない（${reach.n}番・印0）` } : { ...base, status: "not_reached", why: `on なのに ${reach.n}番で印が0（場面が来ていないか、届いていない）` };
  if (stages.some((s) => s.kind === "pct")) return { ...base, status: "partial", why: `一部の会話だけ（${stages.filter((s) => s.kind === "pct").map(stageLabel).join("・")}）・届き ${reach.hit}/${reach.n}` };
  return { ...base, live: true, status: "live", why: `${unkWhy}届き ${reach.hit}/${reach.n}（${Math.round((reach.rate ?? 0) * 100)}%）` };
}

// ─── 7. 台帳の行の効き（done なのに off・届かず・物差しが止まった を点検が読む形） ─────────
export type LedgerItem = { id: number; title: string; stage: string; switch_name: string | null; next_step: string | null; origin?: string | null; forecast_metric?: string | null };
/** quality_daily の1行（物差し） */
export type MetricRow = { metric: string; day: string; value: number | string | null; n: number | null; scope: string | null };
export type MetricFresh = {
  /** 物差しの名前の頭（core:off_path・writer_link:timeline 等）と出どころ（forecast_metric・本文・子 #N） */
  ref: string; via: string;
  /** 頭に当たる物差しの本数・一番新しい日・止まっているか（一番新しい日が staleDays より前） */
  metrics: number; lastDay: string | null; stale: boolean;
  /** 新しい順の3本（名前・日・値・n・scope） */
  latest: Array<{ metric: string; day: string; value: string; n: number | null; scope: string | null }>;
};
export type LedgerCheck = {
  id: number; stage: string; title: string; origin: string | null;
  /** 行のスイッチ（switch_name・本文に出る名前・本文が指す子の行 #N の switch_name）と出どころ */
  switches: Array<{ name: string; via: string; status: LineStatus | "no_line"; stage: string; reach: string }>;
  /** 行の物差し（forecast_metric・本文に出る quality_daily の名前・子の行の forecast_metric）の新しさ */
  metrics: MetricFresh[];
  verdict: "live" | "partial" | "code" | "off" | "not_reached" | "no_mark" | "no_switch";
  /** 物差しの新しさ: fresh＝staleDays 以内に書かれた物がある・stale＝全部止まっている・none＝物差しが書かれていない */
  metricVerdict: "fresh" | "stale" | "none";
  why: string;
};
/** 本文の #N（台帳の行の番号） */
export function childRefsOf(text: string | null | undefined): number[] {
  return [...new Set([...String(text ?? "").matchAll(/#(\d{2,5})\b/g)].map((m) => Number(m[1])))];
}
/** 本文に出るスイッチ名（ledger-lag.switchNamesIn と同じ: 大文字と _ の語のうち名簿にある物） */
export function switchNamesInText(text: string | null | undefined, known: ReadonlySet<string>): string[] {
  return [...new Set([...String(text ?? "").matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map((m) => m[0]).filter((n) => known.has(n)))];
}
/** 本文に出る物差しの名前の候補（小文字の語を : でつないだ物・末尾の :* は外す）。本当の物差しかは quality_daily に当たるかで決める（metricFreshOf の metrics が 0 なら捨てる） */
export function metricRefsOf(text: string | null | undefined): string[] {
  const out = new Set<string>();
  for (const m of String(text ?? "").matchAll(/(?<![A-Za-z0-9_./])([a-z][a-z0-9_]*(?::(?:[a-z0-9_]+|\*))+)/g)) {
    const ref = m[1].replace(/(?::\*)+$/, "");
    // 頭1語は「automap:*」のように :* で書かれた時だけ（「rule:」のような1語の頭を物差しと取り違えない）
    if (ref.includes(":") || ref !== m[1]) out.add(ref);
  }
  return [...out];
}
/** 1つの頭の物差しの新しさ（todayJst は JST の今日 YYYY-MM-DD） */
export function metricFreshOf(ref: string, via: string, rows: readonly MetricRow[], todayJst: string, staleDays = 3): MetricFresh {
  const last = new Map<string, MetricRow>();
  for (const r of rows) {
    if (r.metric !== ref && !r.metric.startsWith(`${ref}:`)) continue;
    const p = last.get(r.metric);
    if (!p || r.day > p.day) last.set(r.metric, r);
  }
  const xs = [...last.values()].sort((a, b) => b.day.localeCompare(a.day) || a.metric.localeCompare(b.metric));
  const lastDay = xs[0]?.day ?? null;
  const age = lastDay ? (Date.parse(`${todayJst}T00:00:00Z`) - Date.parse(`${lastDay}T00:00:00Z`)) / 86_400_000 : null;
  return { ref, via, metrics: xs.length, lastDay, stale: age != null && age > staleDays, latest: xs.slice(0, 3).map((r) => ({ metric: r.metric, day: r.day, value: String(r.value ?? ""), n: r.n, scope: r.scope })) };
}
export function ledgerChecks(items: readonly LedgerItem[], all: readonly LedgerItem[], rows: readonly LineRow[], known: ReadonlySet<string>, mt: { rows: readonly MetricRow[]; todayJst: string; staleDays?: number } | null = null): LedgerCheck[] {
  const byId = new Map(all.map((x) => [x.id, x]));
  const lineOf = (sw: string) => rows.find((r) => r.kind === "material" && r.switches.includes(sw)) ?? rows.find((r) => r.switches.includes(sw));
  const order: Array<Exclude<LedgerCheck["verdict"], "no_switch">> = ["off", "not_reached", "no_mark", "partial", "code", "live"];
  return items.map((it) => {
    const refs: Array<{ name: string; via: string }> = [];
    const add = (name: string, via: string) => { if (!refs.some((r) => r.name === name)) refs.push({ name, via }); };
    if (it.switch_name) for (const n of it.switch_name.split(/[,、・\s]+/).filter(Boolean)) add(n, "switch_name");
    for (const n of switchNamesInText(`${it.title}\n${it.next_step ?? ""}`, known)) add(n, "本文");
    const kids = childRefsOf(it.next_step).map((c) => byId.get(c)).filter((ch): ch is LedgerItem => !!ch && ch.id !== it.id);
    for (const ch of kids) if (ch.switch_name) for (const n of ch.switch_name.split(/[,、・\s]+/).filter(Boolean)) add(n, `子 #${ch.id}`);
    // 物差し（quality_daily に当たる名前だけ）
    const mrefs: Array<{ ref: string; via: string }> = [];
    const addM = (ref: string, via: string) => { if (ref && !mrefs.some((r) => r.ref === ref)) mrefs.push({ ref, via }); };
    if (it.forecast_metric) addM(it.forecast_metric.trim(), "forecast_metric");
    for (const r of metricRefsOf(`${it.title}\n${it.next_step ?? ""}`)) addM(r, "本文");
    for (const ch of kids) if (ch.forecast_metric) addM(ch.forecast_metric.trim(), `子 #${ch.id}`);
    const metrics = mt ? mrefs.map((r) => metricFreshOf(r.ref, r.via, mt.rows, mt.todayJst, mt.staleDays)).filter((m) => m.metrics > 0) : [];
    const metricVerdict: LedgerCheck["metricVerdict"] = !metrics.length ? "none" : metrics.some((m) => !m.stale) ? "fresh" : "stale";
    const mWhy = metrics.length ? `物差し: ${metrics.map((m) => `${m.ref}（${m.metrics}本・最新 ${m.lastDay}${m.stale ? "・止まっている" : ""}）`).join("・")}` : "物差しが書かれていない";
    const sws = refs.map((r) => {
      const l = lineOf(r.name);
      const st = l?.stages.find((s) => s.name === r.name);
      return { ...r, status: (l?.status ?? "no_line") as LineStatus | "no_line", stage: st ? stageLabel(st) : "?", reach: l?.reach ? `${l.reach.hit}/${l.reach.n}` : "印なし" };
    });
    const base = { id: it.id, stage: it.stage, title: it.title, origin: it.origin ?? null, metrics, metricVerdict };
    if (!sws.length) return { ...base, switches: [], verdict: "no_switch" as const, why: `スイッチが書かれていない（地図の線につなげない）｜${mWhy}` };
    const vs = sws.map((s) => (s.status === "no_line" || s.status === "no_path" ? "no_mark" : s.status) as Exclude<LedgerCheck["verdict"], "no_switch">);
    const verdict = order.find((o) => vs.includes(o)) ?? "no_mark";
    const bad = sws.filter((s) => s.status === verdict || (verdict === "no_mark" && (s.status === "no_line" || s.status === "no_path")));
    // 名簿の行（#870 のように 20本を超える）は why を6本で切る（全部は switches にある）
    const shown = bad.slice(0, 6).map((s) => `${s.name}（${s.stage}・届き ${s.reach}）`).join("・") + (bad.length > 6 ? `・ほか ${bad.length - 6}本` : "");
    return { ...base, switches: sws, verdict, why: `${STATUS_JA[verdict]}: ${shown}｜${mWhy}` };
  });
}
/** 点検の1行の材料: done（終わった）なのに地図では off か届いていない行 */
export function doneButNotLive(checks: readonly LedgerCheck[], doneStages: ReadonlySet<string> = new Set(["done"])): LedgerCheck[] {
  return checks.filter((c) => doneStages.has(c.stage) && (c.verdict === "off" || c.verdict === "not_reached"));
}
/** 竹内さんの頼み（origin=owner_request）が done・on なのに、地図では線が off か届いていない行（notLive）と、物差しが全部止まっている行（metricStale）。
 *  改善の流れの点検（check-improve-flow）が brain-link-map.json の ownerGaps を読んで1行にする形 */
export function ownerRequestGaps(checks: readonly LedgerCheck[], stages: ReadonlySet<string> = new Set(["done", "on"])): { notLive: LedgerCheck[]; metricStale: LedgerCheck[] } {
  const own = checks.filter((c) => c.origin === "owner_request" && stages.has(c.stage));
  return { notLive: own.filter((c) => c.verdict === "off" || c.verdict === "not_reached"), metricStale: own.filter((c) => c.metricVerdict === "stale") };
}

// ─── 7b. 試験の問題の届き（問題の札のスイッチ名・決めの id8 → 地図の線と本番の取り寄せ） ─────────
export type ProblemRef = { ref: string; kind: "kb" | "switch"; line: string | null; status: LineStatus | "no_line"; stage: string | null; why: string; pulled: Reach | null };
export type ProblemLink = { id: string; type: string | null; refs: ProblemRef[]; verdict: LineStatus | "no_line" | "no_ref" };
/** 札（tags）のうち、決めの id8（16進8字）と名簿にあるスイッチ名を地図の線に当てる。決めは本番で取り寄せた番（pr.pulled.kb）も数える */
export function problemLinks(p: { id: string; type?: string | null; tags?: readonly string[] | null }, rows: readonly LineRow[], src: StageSrc, known: ReadonlySet<string>, turns: readonly BrainTurn[]): ProblemLink {
  const refs: ProblemRef[] = [];
  for (const tag of p.tags ?? []) {
    if (/^[0-9a-f]{8}$/.test(tag)) {
      const r = rows.find((x) => x.id === `kb:${tag}`);
      refs.push({ ref: tag, kind: "kb", line: r?.id ?? null, status: r?.status ?? "no_line", stage: r ? r.stages.map(stageLabel).join("・") || "スイッチなし" : null, why: r?.why ?? "返信の P1 の決めの線に無い（P1 でない・返信の決めでない・退役のどれか）", pulled: reachOf([{ src: "kb", key: tag }], turns) });
    } else if (known.has(tag)) {
      const r = rows.find((x) => x.id === `sw:${tag}`) ?? rows.find((x) => x.switches.includes(tag));
      const st = prodStageOf(tag, src);
      refs.push({ ref: tag, kind: "switch", line: r?.id ?? null, status: r?.status ?? "no_line", stage: stageLabel(st), why: r?.why ?? `地図の線に無い（段の名簿・印の表に無い）・${isLive(st) ? "本番で効く" : "本番で効いていない"}`, pulled: null });
    }
  }
  const order: Array<LineStatus | "no_line"> = ["off", "no_path", "not_reached", "no_line", "no_mark", "partial", "code", "live"];
  return { id: p.id, type: p.type ?? null, refs, verdict: refs.length ? order.find((o) => refs.some((r) => r.status === o)) ?? "no_line" : "no_ref" };
}

// ─── 8. 状況の表の効き（1番に引いた行の数・そのトークン・当たり） ─────────
export type PullEval = { label: string; tableRows: number; usedRows: number; problems: number; pulled: number; hits: number; relevant: number; blockChars: number; p1Chars: number };
export function pullEvalView(e: PullEval, tokPerChar: number) {
  const per = e.problems ? e.pulled / e.problems : 0;
  return {
    ...e, perProblem: Math.round(per * 100) / 100,
    precision: e.pulled ? Math.round((100 * e.hits) / e.pulled) : null, recall: e.relevant ? Math.round((100 * e.hits) / e.relevant) : null,
    p1TokPerProblem: e.problems ? Math.round((e.p1Chars / e.problems) * tokPerChar) : 0, blockTokPerProblem: e.problems ? Math.round((e.blockChars / e.problems) * tokPerChar) : 0,
  };
}
export function pullEvalLine(e: PullEval, tokPerChar: number): string {
  const v = pullEvalView(e, tokPerChar);
  return `${e.label}: 表 ${e.tableRows}行（今の決めに残る ${e.usedRows}）・${e.problems}問で引いた P1 ${e.pulled}件（1問 ${v.perProblem}件・約 ${v.p1TokPerProblem} トークン）・当たり ${e.hits}（精度 ${v.precision ?? "-"}%・拾い率 ${v.recall ?? "-"}%）`;
}

// ─── 9. 要約・朝の1行 ───────────────────────────────────────────
export type MapSummary = {
  at: string; days: number; turns: number;
  counts: Record<LineStatus, number>; byKind: Record<string, Record<LineStatus, number>>;
  /** つながっていない線の上位（害の見込み・決めの外れの数の順） */
  top: Array<{ id: string; kind: LineKind; name: string; status: LineStatus; why: string; score: number }>;
  overrides: OverrideCount[];
  /** 竹内さんの P1 の返信の決め: 印で届いた（live+partial）・コードで動く（印なし）・コードの印はあるが off・状況の表だけ・道なし。
   *  situationStage・p1Stage＝決めを取り寄せる2つの道（状況の表 BRAIN_PRIORITY_KB_SITUATION・語で引く BRAIN_PRIORITY_KB_P1）の本番の段 */
  decisions: { n: number; live: number; code: number; codeOff: number; situation: number; none: number; situationStage: string; p1Stage?: string };
  /** 竹内さんの頼み（done・on）の線が off・届かず／物差しが止まった行の数（ownerRequestGaps） */
  owner?: { checked: number; notLive: number; metricStale: number };
  /** 後ろの決め打ちの台帳（overrideLedgerRows）: 行の数・本番で効く・判断の記録で数えられる・この期間に道を変えた行・台帳に無い決め打ちの数 */
  ledger?: { n: number; active: number; measurable: number; changedRows: number; unlisted: number };
  /** 材料のスイッチのうち使ったの目印（USED_MARKERS）のある線の数と、届いた番の使った／決められた番 */
  materialUse?: { lines: number; ok: number; of: number };
};
/** 線の使われたの合計（使ったの目印のある線だけ） */
export function useTotal(rows: readonly LineRow[]): { lines: number; ok: number; of: number } {
  const xs = rows.filter((r) => r.use);
  return { lines: xs.length, ok: xs.reduce((a, r) => a + (r.use?.ok ?? 0), 0), of: xs.reduce((a, r) => a + (r.use?.of ?? 0), 0) };
}
export function countStatus(rows: readonly LineRow[]): Record<LineStatus, number> {
  const c = ZERO();
  for (const r of rows) c[r.status]++;
  return c;
}
/** 朝の1枚の1行（種類ごとに分ける: 統括の役・竹内さんの決め・材料のスイッチ・後ろの決め打ち・竹内さんの頼み） */
export function mapMorningLine(s: MapSummary): string {
  const k = (name: string) => s.byKind[name] ?? ZERO();
  const cd = k("conductor"), mt = k("material");
  const ov = s.overrides.filter((o) => o.changed > 0);
  const ovTot = ov.reduce((a, o) => ({ ch: a.ch + o.changed, b: a.b + o.withBrain, r: a.r + o.withRule, cd: a.cd + o.againstConductor }), { ch: 0, b: 0, r: 0, cd: 0 });
  const top = s.top.slice(0, 3).map((t) => `${t.name}（${STATUS_JA[t.status]}）`).join("・");
  const d = s.decisions;
  const n = (c: Record<LineStatus, number>) => Object.values(c).reduce((a, b) => a + b, 0);
  return `- 連携の地図（ブレイン・${s.days}日・番 ${s.turns}）: 統括の役 ${n(cd)}本（生きている ${cd.live + cd.partial}・off ${cd.off}・届かず ${cd.not_reached}・印なし ${cd.no_mark}）`
    + `｜竹内さんの P1 の決め ${d.n}行（印で届いた ${d.live}・コードで動く ${d.code}・コードの印はあるが off ${d.codeOff}・状況の表だけ ${d.situation}（状況の表 BRAIN_PRIORITY_KB_SITUATION=${d.situationStage}${d.p1Stage ? `・語で引く BRAIN_PRIORITY_KB_P1=${d.p1Stage}` : ""}）・道なし ${d.none}）`
    + `｜材料のスイッチ ${n(mt)}本（生きている ${mt.live + mt.partial}・届かず ${mt.not_reached}・off ${mt.off}・印なし ${mt.no_mark}${s.materialUse?.lines ? `・使ったの目印のある ${s.materialUse.lines}本で使った ${s.materialUse.ok}/${s.materialUse.of}番` : ""}）`
    + (s.ledger ? `｜後ろの決め打ち 台帳 ${s.ledger.n}本（本番で効く ${s.ledger.active}・記録で数えられる ${s.ledger.measurable}・この期間に道を変えた ${s.ledger.changedRows}本・台帳に無い ${s.ledger.unlisted}本）` : "")
    + `｜後ろの決め打ちがブレインの道を変えた番 ${ovTot.ch}（統括と逆 ${ovTot.cd}・スタッフはブレイン側 ${ovTot.b}／決め打ち側 ${ovTot.r}）`
    + (s.owner ? `｜竹内さんの頼み（done・on ${s.owner.checked}行）で線が off・届かず ${s.owner.notLive}・物差しが止まった ${s.owner.metricStale}` : "")
    + (top ? `｜上位: ${top}` : "");
}
/** 朝の1枚: 晩の brain-link-map が書いた JSON（at・line・small）から1行。無い・36時間より古い・昼の小さい読みは、その旨を出す */
export function morningLineOfMapFile(j: { at?: string; line?: string; small?: boolean } | null, nowMs: number, maxAgeH = 36): string {
  if (!j?.line || !j.at) return "- 連携の地図: 晩の結果なし（brain-link-map）";
  const ageH = (nowMs - Date.parse(j.at)) / 3_600_000;
  const at = new Date(Date.parse(j.at) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
  if (!(ageH <= maxAgeH)) return `- 連携の地図: 古い（${at}・晩の brain-link-map が書いていない）`;
  return `${j.line}（${at}${j.small ? "・昼の小さい読み" : ""}）`;
}
