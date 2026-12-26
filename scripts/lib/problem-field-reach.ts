// scripts/lib/problem-field-reach.ts — 正解の元（spec.json）の欄が問題集（problems.json）に届いているかを欄ごとに数え、問題の中身でない欄を写す（純関数・LLM なし・DB なし・import なし）
//
// 2026-12-26 作業員W2（台帳 #1887・柱1・統括役 12/26 19時20分「問題集の欄 thoughts/decisions/strategy の数を spec.json と比べて流れの点検に出す」・KB 70417c22・9e0ef8e5）:
//   問題集は brain-exam-add --rebuild が spec.json から作るが、共有の置き場と前の問題は正解の欄（exam-problems-store.SPEC_KEYS）の hash で選ぶ
//   ＝後から spec.json に足した欄（試す決め decisions・作戦の欄 strategy ほか）は、正解の欄が同じ問題には届かない。
//   12/26 19時の係の作業ツリー exam-night（両方にある 623問）: 作戦の欄 spec 420・問題集 6／試す決め 118・7／見張りの欄 watch 118・31。
//   今の読み手（fit-why・exam-greeting-decision・build-problem-prod-marks ほか）は spec.json を読むので壊れていないが、問題集を読む読み手（W1 の考えの採点 thought-score ほか）は黙って空を読む。
//   ① 形: 順に行う手（spec と問題集を id で突き合わせる → 写す欄を写す → 写した後の数を欄ごとに出す）。分かれ道は2つ:
//      builtAt の無い問題（古い形）は写さない（中身の印が欄込みになる）／spec に無い問題（外した問題）は触らない。
//   ② 写す欄（MIRROR_FIELDS）＝問題の中身の印 3つ（brain-exam-baseline.problemHash＝前の取り置きと揺れの記録・exam-writer-labels.problemHash＝W1 の書き手の札・
//      exam-owner-standard.writerLabelHash＝夜の判定の数え）が全部外す欄だけ＝写しても前の取り置き・札を作り直さない。外さない式が1つでもあれば試験 problem-field-reach.test.ts が止める。
//   ③ 数える欄＝写す欄＋考えの欄（thoughts・表 takeuchi_thought_problems から・exam-problem-thoughts）。写した後に足りない・違う・余る欄があれば流れの点検 problem_fields_reach が赤。
//      写さない欄（watch・writer・writerNote ほか＝問題の中身の印に入る）は数えて知らせるだけ（写すと前の取り置きが作り直しになる＝決めてから別の行で）。
//   ④ 言い直し: 「spec.json の決め・作戦の欄と表の考えを毎晩問題集に写し、欄ごとに spec と同じ数か数えて、足りなければ赤にする」。
// 書く口: scripts/exam-problem-fields.ts（毎晩の費用0の仕事・欄だけ）・scripts/brain-exam-add.ts --rebuild（作り直しの時）
// 読む口: scripts/check-improve-flow.ts problemFieldFacts（問題集の隣の problem-fields.json だけ・50MB の問題集は更新の時刻だけ）
// 止める: EXAM_PROBLEM_FIELDS=off（写さない・数えるだけ＝流れの点検は赤のまま）
// テスト: scripts/lib/__tests__/problem-field-reach.test.ts

type Row = Record<string, unknown>;

/** 作戦の欄（exam-strategy-fields.STRATEGY_FIELD_KEYS と同じ名・あちらは重い import を持つので写す・同じかは試験が見る） */
export const STRATEGY_KEYS = ["strategy", "station", "aimStation", "nextMoves", "outcome"] as const;
/** spec.json から問題集に写す欄（問題の中身の印 3つが全部外す欄だけ） */
export const MIRROR_FIELDS: readonly string[] = ["decisions", ...STRATEGY_KEYS];
/** 考えの欄（exam-problem-thoughts.PROBLEM_THOUGHTS_FIELD と同じ名・表から写す） */
export const THOUGHTS_FIELD = "thoughts";
/** 正解の欄（exam-problems-store.SPEC_KEYS と同じ名・あちらは llm-cassette を import する＝台本の LLM 0 の点検に掛かるので写す・同じかは試験が見る）。写さない欄の数えで外す */
export const ANSWER_KEYS: readonly string[] = ["id", "type", "tags", "source", "conv", "at", "accept", "mustNot", "asks", "ng", "why", "addedAt", "addedBy", "acceptWhen", "acceptStrict", "noDateShift", "property", "stage"];
/** 数える欄（写す欄＋考えの欄） */
export const COUNT_FIELDS: readonly string[] = [...MIRROR_FIELDS, THOUGHTS_FIELD];
/** 数の表（problems.json の隣・.gitignore） */
export const PROBLEM_FIELDS_FILE = "problem-fields.json";
export const PROBLEM_FIELDS_VERSION = 1;
/** 最後の晩からこの時間を過ぎたら止まりの赤（毎晩1回＋1晩の抜け＝writer-labels と同じ線） */
export const PROBLEM_FIELDS_STALE_H = 50;
export const FIELD_JA: Readonly<Record<string, string>> = {
  decisions: "試す決め", strategy: "作戦", station: "駅", aimStation: "狙いの駅", nextMoves: "次の手", outcome: "結果", thoughts: "考え",
};

/** 写すか（既定 on・止める EXAM_PROBLEM_FIELDS=off＝数えるだけ） */
export function problemFieldsOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_PROBLEM_FIELDS ?? "").trim().toLowerCase() !== "off";
}

const has = (o: Row, k: string) => o[k] !== undefined;
const sameVal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const copyVal = (v: unknown): unknown => (v === null || typeof v !== "object" ? v : JSON.parse(JSON.stringify(v)));
const isRow = (x: unknown): x is Row => !!x && typeof x === "object" && !Array.isArray(x);
const idOf = (x: Row) => (typeof x.id === "string" ? x.id : null);
/** builtAt のある問題だけ写す（無い古い形は中身の印が欄込み＝写すと前の取り置きが外れる） */
export const mirrorSafe = (p: Row) => "builtAt" in p;

export type MirrorResult<P> = { problems: P[]; changed: number; set: Record<string, number>; cleared: Record<string, number>; noBuiltAt: number; noSpec: number };

/**
 * spec の欄を問題集に写す（入れた物は書き換えない・変わった問題だけ新しい物にする・並びと数は変えない）。
 *   spec にある欄 → 同じ値に（set）／spec に無い欄が問題集にある → 消す（cleared＝spec から外した欄を残さない）
 */
export function mirrorSpecFields<P>(problems: ReadonlyArray<P>, spec: ReadonlyArray<unknown>, fields: readonly string[] = MIRROR_FIELDS): MirrorResult<P> {
  const byId = new Map<string, Row>();
  for (const s of spec) if (isRow(s) && idOf(s)) byId.set(idOf(s)!, s);
  const set: Record<string, number> = Object.fromEntries(fields.map((f) => [f, 0]));
  const cleared: Record<string, number> = Object.fromEntries(fields.map((f) => [f, 0]));
  let changed = 0, noBuiltAt = 0, noSpec = 0;
  const out = problems.map((p) => {
    if (!isRow(p) || !idOf(p)) return p;
    const s = byId.get(idOf(p)!);
    if (!s) { noSpec++; return p; }
    if (!mirrorSafe(p)) { noBuiltAt++; return p; }
    let next: Row | null = null;
    for (const f of fields) {
      if (!has(s, f)) { if (has(p, f)) { next ??= { ...p }; delete next[f]; cleared[f]++; } continue; }
      if (has(p, f) && sameVal(p[f], s[f])) continue;
      next ??= { ...p }; next[f] = copyVal(s[f]); set[f]++;
    }
    if (!next) return p;
    changed++;
    return next as P;
  });
  return { problems: out, changed, set, cleared, noBuiltAt, noSpec };
}

/** 写した結果のうち、builtAt の無い問題は元のまま（考えの欄の写し withProblemThoughts は並びを変えない＝同じ番の物で戻す） */
export function keepUnsafeAsIs<P>(orig: ReadonlyArray<P>, next: ReadonlyArray<P>): { problems: P[]; kept: number } {
  if (orig.length !== next.length) throw new Error(`写しの前と後で問題の数が違う（${orig.length}→${next.length}）`);
  let kept = 0;
  const out = next.map((p, i) => { const o = orig[i]; if (isRow(o) && !mirrorSafe(o) && p !== o) { kept++; return o; } return p; });
  return { problems: out, kept };
}

export type FieldCount = { field: string; want: number; has: number; same: number; missing: number; differ: number; extra: number };
export type FieldCounts = { problems: number; spec: number; both: number; specOnlyIds: number; noBuiltAt: number; fields: FieldCount[] };
const normList = (xs: unknown) => (Array.isArray(xs) ? [...new Set(xs.map((x) => String(x ?? "").trim()).filter(Boolean))].sort() : []);

/**
 * 欄ごとの届き。写す欄は両方にある問題（builtAt のある物）で spec の値と比べる。考えの欄は表の結び（thoughts）がある時だけ、問題集の全部の問題で比べる。
 *   want＝あるべき数・has＝問題集にある数・same＝同じ値・missing＝足りない・differ＝値が違う・extra＝あってはいけない所にある
 */
export function fieldCountsOf(problems: ReadonlyArray<unknown>, spec: ReadonlyArray<unknown>, o: { fields?: readonly string[]; thoughts?: ReadonlyMap<string, ReadonlyArray<string>> | null } = {}): FieldCounts {
  const fields = o.fields ?? MIRROR_FIELDS;
  const byId = new Map<string, Row>();
  for (const s of spec) if (isRow(s) && idOf(s)) byId.set(idOf(s)!, s);
  const ps = problems.filter((p): p is Row => isRow(p) && !!idOf(p));
  const both = ps.filter((p) => byId.has(idOf(p)!));
  const safe = both.filter(mirrorSafe);
  const out: FieldCount[] = [];
  for (const f of fields) {
    const c: FieldCount = { field: f, want: 0, has: 0, same: 0, missing: 0, differ: 0, extra: 0 };
    for (const p of safe) {
      const s = byId.get(idOf(p)!)!;
      const a = has(s, f), b = has(p, f);
      if (a) c.want++;
      if (b) c.has++;
      if (a && b) { if (sameVal(s[f], p[f])) c.same++; else c.differ++; }
      else if (a) c.missing++;
      else if (b) c.extra++;
    }
    out.push(c);
  }
  if (o.thoughts) {
    const c: FieldCount = { field: THOUGHTS_FIELD, want: 0, has: 0, same: 0, missing: 0, differ: 0, extra: 0 };
    for (const p of ps.filter(mirrorSafe)) {
      const want = normList(o.thoughts.get(idOf(p)!)), cur = p[THOUGHTS_FIELD];
      const a = want.length > 0, b = cur !== undefined;
      if (a) c.want++;
      if (b) c.has++;
      if (a && b) { if (Array.isArray(cur) && sameVal(cur, want)) c.same++; else c.differ++; }
      else if (a) c.missing++;
      else if (b) c.extra++;
    }
    out.push(c);
  }
  const specIds = new Set(byId.keys());
  const inProblems = new Set(ps.map((p) => idOf(p)!));
  return { problems: ps.length, spec: specIds.size, both: both.length, specOnlyIds: [...specIds].filter((id) => !inProblems.has(id)).length, noBuiltAt: both.length - safe.length, fields: out };
}

/** 写さない欄（正解の欄でも写す欄でもない＝問題の中身の印に入る）のうち、spec にあって問題集に無い・違う問題の数（知らせるだけ・多い順） */
export function otherSpecFieldsOf(problems: ReadonlyArray<unknown>, spec: ReadonlyArray<unknown>, specKeys: readonly string[] = ANSWER_KEYS, limit = 12): Array<{ field: string; missing: number; differ: number }> {
  const skip = new Set<string>([...specKeys, ...MIRROR_FIELDS, THOUGHTS_FIELD]);
  const byId = new Map<string, Row>();
  for (const p of problems) if (isRow(p) && idOf(p)) byId.set(idOf(p)!, p);
  const acc = new Map<string, { missing: number; differ: number }>();
  for (const s of spec) {
    if (!isRow(s) || !idOf(s)) continue;
    const p = byId.get(idOf(s)!);
    if (!p) continue;
    for (const k of Object.keys(s)) {
      if (skip.has(k) || s[k] === undefined) continue;
      const a = acc.get(k) ?? { missing: 0, differ: 0 };
      if (!has(p, k)) a.missing++;
      else if (!sameVal(s[k], p[k])) a.differ++;
      acc.set(k, a);
    }
  }
  return [...acc].map(([field, v]) => ({ field, ...v })).filter((x) => x.missing + x.differ > 0)
    .sort((a, b) => (b.missing + b.differ) - (a.missing + a.differ) || (a.field < b.field ? -1 : 1)).slice(0, limit);
}

/** 写した後に欄が届いていない数（足りない＋違う＋余る） */
export const gapOf = (c: Pick<FieldCount, "missing" | "differ" | "extra">) => c.missing + c.differ + c.extra;

/** 問題集の隣に置く数の表（数と問題の番号だけ・本文なし） */
export type ProblemFieldsFile = {
  version: number; builtAt: string; problemsFile: string;
  /** 写したか（EXAM_PROBLEM_FIELDS=off は false＝数えるだけ）・問題集を書いたか */
  mirrorOn: boolean; wrote: boolean;
  /** 写す前の数と写した後の数（写した後に足りない欄があれば赤） */
  before: FieldCounts; after: FieldCounts;
  /** 考えの欄: 止めた（EXAM_PROBLEM_THOUGHTS=off）・表を読めたか・読めない訳・問題集に無い結びの問題 */
  thoughts: { off: boolean; read: boolean; why: string | null; rows: number | null; notInProblems: string[] };
  /** 写さない欄の届き（知らせるだけ） */
  other: Array<{ field: string; missing: number; differ: number }>;
};
export type ProblemFieldsFact = { dir: string; file: ProblemFieldsFile | null; error: string | null; problemsMtimeMs: number | null };
export type FlowVerdict = { state: "ok" | "bad" | "unknown"; why: string };

const fieldGapText = (c: FieldCount) => `${FIELD_JA[c.field] ?? c.field} ${c.same}/${c.want}${c.differ ? `（違う ${c.differ}）` : ""}${c.extra ? `（余る ${c.extra}）` : ""}`;

/** 流れの点検の判定（problem_fields_reach）。無い＝？・読めない・古い・写していない・写した後に足りない＝赤 */
export function problemFieldsVerdict(f: ProblemFieldsFact | null | undefined, nowMs: number): FlowVerdict {
  if (f === undefined) return { state: "unknown", why: "問題集の欄の数を集めていない" };
  if (f === null) return { state: "unknown", why: `まだ数えていない（係の作業ツリーの問題集の隣に ${PROBLEM_FIELDS_FILE} が無い＝夜の手 scripts/exam-problem-fields.ts がまだ回っていない）` };
  if (f.error || !f.file) return { state: "bad", why: `${PROBLEM_FIELDS_FILE} が読めない（${f.error ?? "空"}・${f.dir}）` };
  const x = f.file;
  const at = Date.parse(x.builtAt);
  if (!Number.isFinite(at)) return { state: "bad", why: `${PROBLEM_FIELDS_FILE} の時刻が読めない（${x.builtAt}）` };
  const ageH = (nowMs - at) / 3_600_000;
  const head = `最後の晩 ${x.builtAt.slice(0, 16)}（${Math.max(0, Math.round(ageH))}時間前）・両方にある ${x.after.both}問`;
  const tail: string[] = [];
  if (x.other.length) tail.push(`写さない欄（中身の印に入る・知らせるだけ）: ${x.other.slice(0, 5).map((o) => `${o.field} ${o.missing + o.differ}`).join("・")}`);
  if (f.problemsMtimeMs != null && f.problemsMtimeMs > at + 60_000) tail.push("数えた後に問題集が書き直された（次の晩に数え直す）");
  const tailText = tail.length ? `｜${tail.join("｜")}` : "";
  if (ageH > PROBLEM_FIELDS_STALE_H) return { state: "bad", why: `${head}＝${PROBLEM_FIELDS_STALE_H}時間を過ぎた（夜の手が止まっている・係の晩の費用0の仕事の出力を見る）${tailText}` };
  if (!x.mirrorOn) return { state: "bad", why: `${head}・EXAM_PROBLEM_FIELDS=off＝写していない（数えるだけ）${tailText}` };
  const gaps = x.after.fields.filter((c) => gapOf(c) > 0);
  const thoughtsBad = !x.thoughts.off && !x.thoughts.read;
  const done = x.after.fields.filter((c) => c.want > 0).map(fieldGapText).join("・");
  if (gaps.length || thoughtsBad) {
    const parts = [...(gaps.length ? [`写した後も届いていない欄: ${gaps.map(fieldGapText).join("・")}`] : []), ...(thoughtsBad ? [`考えの表が読めない（${x.thoughts.why ?? "?"}）`] : [])];
    return { state: "bad", why: `${head}・${parts.join("・")}${tailText}` };
  }
  const th = x.thoughts.off ? "・考えの欄は止めてある（EXAM_PROBLEM_THOUGHTS=off）" : "";
  return { state: "ok", why: `${head}・届いている: ${done || "写す欄の値のある問題なし"}${th}${tailText}` };
}

/** 晩の記録の1行（欄ごとの 前→後・問題の番号だけ） */
export function problemFieldsLine(x: Pick<ProblemFieldsFile, "before" | "after" | "wrote" | "mirrorOn" | "thoughts">, dry: boolean): string {
  const b = new Map(x.before.fields.map((c) => [c.field, c]));
  const per = x.after.fields.filter((c) => c.want > 0 || c.has > 0).map((c) => {
    const p = b.get(c.field);
    return `${FIELD_JA[c.field] ?? c.field} ${p ? p.same : "?"}→${c.same}/${c.want}`;
  }).join("・");
  const th = x.thoughts.off ? "・考えは止めてある" : x.thoughts.read ? "" : `・考えの表が読めない（${x.thoughts.why ?? "?"}）`;
  const how = !x.mirrorOn ? "写していない（EXAM_PROBLEM_FIELDS=off）" : dry ? "書いていない（下見）" : x.wrote ? "書いた" : "変わりなし";
  return `問題集の欄（#1887）: 両方にある ${x.after.both}問 ${per || "写す欄なし"}${th}・${how}`;
}
