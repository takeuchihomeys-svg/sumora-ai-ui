// scripts/lib/aix-layer-cross.ts — AIX の外れの2つの層分け（#1727 の H1〜H8 と、作業員D 12/10 の根本の層）を番ごとに突き合わせる（純関数・DB なし・LLM なし）
//
// 2026-12-25 作業員W1（#1727・統括役「今夜の 22:05 の aix_match:all の後に aix-miss-layer と aix-root-layer を1つにする」）:
//   2つは同じ見張りの行（line_watch_turns の aix_verdict が other／not_pressed／unexpected）を別の網で分ける。
//   根本の層（scripts/lib/aix-root-layer.ts）はブレインに「渡った物」（この番を読んだか・読めなかった材料 digest.mx・勝った決まり・昔の行と同じ向き・ピッカー）を、
//   H の網（app/lib/aix-miss-layer.ts）は「行き先と順番」（地図・節目の段・72時間の後の手・AIX の意味）を見る。
//   1つにする前に、同じ番が両方でどこに入るかを数える（記録だけ）。食い違いの多い組が、どちらかの網に見えていない所。
//   入力は scripts/aix-miss-layers.ts --json と scripts/audit-aix-takeuchi-root.ts --json の番ごとの印（本文なし）。突き合わせは見張りの行 id
export type CrossWriter = "竹内さん" | "従業員" | "不明";
export const CROSS_WRITERS: readonly CrossWriter[] = ["竹内さん", "従業員", "不明"];
const WRITER_OF: Readonly<Record<string, CrossWriter>> = { takeuchi: "竹内さん", employee: "従業員", unknown: "不明", 竹内さん: "竹内さん", 従業員: "従業員", 不明: "不明" };
/** 2つの網の書き手の名前（takeuchi／竹内さん 等）を1つに */
export const crossWriterOf = (s: string | null | undefined): CrossWriter => WRITER_OF[String(s ?? "")] ?? "不明";

/** aix-miss-layers --json の1行（使う欄だけ） */
export type MissMarkJ = { id: number; writer: string; cause: string; direction: string | null };
/** audit-aix-takeuchi-root --json の1行（使う欄だけ） */
export type RootMarkJ = { id: number; writer: string; av: string | null; inScope: boolean; match: boolean | null; layer: string | null; key: string | null };

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
/** JSON の1行から使う欄だけを取る（本文や名前の欄が混ざっていても持たない）。id が数でなければ null */
export function pickMiss(o: Record<string, unknown>): MissMarkJ | null {
  const id = Number(o.id);
  if (!Number.isFinite(id)) return null;
  return { id, writer: str(o.writer) ?? "不明", cause: str(o.cause) ?? "unknown", direction: str(o.direction) };
}
export function pickRoot(o: Record<string, unknown>): RootMarkJ | null {
  const id = Number(o.id);
  if (!Number.isFinite(id)) return null;
  return { id, writer: str(o.writer) ?? "unknown", av: str(o.av), inScope: o.inScope === true, match: typeof o.match === "boolean" ? o.match : null, layer: str(o.layer), key: str(o.key) };
}

/** 根本の層の列。外れでない＝根本の網に行はあるが層が無い（合う・分母の外）・窓の外＝根本の網の窓（直近 N 日）に行が無い */
export const ROOT_COLS = ["read", "material", "override", "old_data", "screen", "staff_only", "外れでない", "窓の外"] as const;
export type RootCol = (typeof ROOT_COLS)[number];
/** H の網の行（知らない名前は unknown に寄せる） */
export const H_ROWS = ["H1", "H2", "H3", "H4", "H5", "H6", "H7", "H8", "unknown"] as const;
export type HRow = (typeof H_ROWS)[number];

/** 同じ意味の組（根本の層 → H の原因）。old_data（昔の行と同じ向き）と screen（ピッカーの並び）は H の網に無い＝組なし */
export const SAME_MEANING: Readonly<Record<string, readonly HRow[]>> = {
  material: ["H2", "H8"], override: ["H6"], staff_only: ["H7"], read: ["H1", "H3", "H4", "H5"], old_data: [], screen: [],
};
export type PairKind = "合う" | "食い違い" | "組なし";
export const PAIR_KINDS: readonly PairKind[] = ["合う", "食い違い", "組なし"];
export function pairKindOf(rootLayer: string, cause: string): PairKind {
  const same = SAME_MEANING[rootLayer];
  if (!same || !same.length) return "組なし";
  return (same as readonly string[]).includes(cause) ? "合う" : "食い違い";
}

export type CrossTable = {
  writer: CrossWriter | "all";
  /** H → 根本の列 → 数 */ cells: Record<HRow, Record<RootCol, number>>;
  /** H の行（この書き手・H の書き手で数える） */ missN: number;
  /** そのうち根本の窓に行がある */ joined: number;
  /** 根本の層がある組の 合う／食い違い／組なし */ pair: Record<PairKind, number>;
  /** 根本の網で外れ（分母の内・合わない）なのに H の行に無い（根本の層ごと・根本の書き手で数える） */ rootOnly: Record<string, number>;
  /** 2つの網で書き手が違う番（突き合わせた番の中） */ writerDiff: number;
  /** "根本の層>H" → 見張りの行 id（食い違い・組なしの組だけ・最大 maxEx） */ examples: Record<string, number[]>;
};

export function crossTable(miss: readonly MissMarkJ[], root: readonly RootMarkJ[], writer: CrossWriter | "all", maxEx = 3): CrossTable {
  const inW = (w: string) => writer === "all" || crossWriterOf(w) === writer;
  const rootById = new Map(root.map((r) => [r.id, r]));
  const missIds = new Set(miss.map((m) => m.id));
  const cells = Object.fromEntries(H_ROWS.map((h) => [h, Object.fromEntries(ROOT_COLS.map((c) => [c, 0]))])) as CrossTable["cells"];
  const pair: Record<PairKind, number> = { 合う: 0, 食い違い: 0, 組なし: 0 };
  const examples: Record<string, number[]> = {};
  let missN = 0, joined = 0, writerDiff = 0;
  for (const m of miss) {
    if (!inW(m.writer)) continue;
    missN++;
    const h: HRow = (H_ROWS as readonly string[]).includes(m.cause) ? (m.cause as HRow) : "unknown";
    const r = rootById.get(m.id);
    const known = !!r?.layer && (ROOT_COLS as readonly string[]).includes(r.layer) && r.layer in SAME_MEANING;
    const col: RootCol = !r ? "窓の外" : known ? (r.layer as RootCol) : "外れでない";
    cells[h][col]++;
    if (!r) continue;
    joined++;
    if (crossWriterOf(r.writer) !== crossWriterOf(m.writer)) writerDiff++;
    if (!known) continue;
    const k = pairKindOf(r.layer as string, h);
    pair[k]++;
    if (k !== "合う") { const key = `${r.layer}>${h}`; const xs = (examples[key] ??= []); if (xs.length < maxEx) xs.push(m.id); }
  }
  const rootOnly: Record<string, number> = {};
  for (const r of root) {
    if (!inW(r.writer) || missIds.has(r.id) || !r.inScope || r.match !== false) continue;
    const k = r.layer ?? "なし";
    rootOnly[k] = (rootOnly[k] ?? 0) + 1;
  }
  return { writer, cells, missN, joined, pair, rootOnly, writerDiff, examples };
}

/** 表の自己点検（壊れた表を数えに入れない）。問題の文の一覧（空＝よい） */
export function checkCross(t: CrossTable): string[] {
  const bad: string[] = [];
  const all = H_ROWS.reduce((a, h) => a + ROOT_COLS.reduce((b, c) => b + t.cells[h][c], 0), 0);
  const outside = H_ROWS.reduce((a, h) => a + t.cells[h]["窓の外"], 0);
  const notMiss = H_ROWS.reduce((a, h) => a + t.cells[h]["外れでない"], 0);
  const pairs = PAIR_KINDS.reduce((a, k) => a + t.pair[k], 0);
  if (all !== t.missN) bad.push(`升の計 ${all} が H の行 ${t.missN} と違う`);
  if (t.missN - outside !== t.joined) bad.push(`窓の外を除いた ${t.missN - outside} が突き合わせた ${t.joined} と違う`);
  if (t.joined - notMiss !== pairs) bad.push(`層のある組 ${pairs} が 突き合わせた−外れでない ${t.joined - notMiss} と違う`);
  if (t.writerDiff > t.joined) bad.push(`書き手の違い ${t.writerDiff} が突き合わせた ${t.joined} より多い`);
  for (const [k, xs] of Object.entries(t.examples)) if (!/^[a-z_]+>(?:H[1-8]|unknown)$/.test(k) || !xs.every(Number.isFinite)) bad.push(`例の鍵 ${k} の形が違う`);
  return bad;
}

/** 食い違い・組なしの組を多い順に（"根本の層>H" と数） */
export function topGaps(t: CrossTable, n = 8): Array<{ pair: string; kind: PairKind; n: number; ids: number[] }> {
  const out: Array<{ pair: string; kind: PairKind; n: number; ids: number[] }> = [];
  for (const h of H_ROWS) for (const c of ROOT_COLS) {
    if (!(c in SAME_MEANING) || !t.cells[h][c]) continue;
    const kind = pairKindOf(c, h);
    if (kind === "合う") continue;
    out.push({ pair: `${c}>${h}`, kind, n: t.cells[h][c], ids: t.examples[`${c}>${h}`] ?? [] });
  }
  return out.sort((a, b) => b.n - a.n || a.pair.localeCompare(b.pair)).slice(0, n);
}
