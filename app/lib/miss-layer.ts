// app/lib/miss-layer.ts — 外れた判断の番ごとの「層」と「連携の切れ目」（台帳 #2217・柱3・純関数・DB/LLM なし・本文を持たない）
//
// 2027-01-01 作業員W1（竹内さん 01/01 10時台・KB a159a2e9・c13ed800・#2190 の子）: 外れた判断の番ごとに、どの層で外れたか（木が無い・駅が足りない・
//   ブレインの一部が届いていない・考え方が違う）と、どの連携が切れた・弱かったか（部品×持つ→届く→使う→反映）を付け、本番と試験の両方の外れで毎朝数え、
//   いちばん多い所を台帳の行と持ち主に結ぶ。統括役 01/01 の答え＝ア: 竹内さんの4つ（木・駅・部品の届き・考え方）に 外す（正解の揺れ）・判断が届かない（時間）・
//   出口・書き手・分からない を足す（竹内さんの言葉は「例えば〜とか」＝4つは例）。主の層は順で1つ・ほかの印も番に残す。
//   竹内さんの4つと「連携の切れ目」は名前をそのまま出す（朝の1枚で竹内さんの言葉と同じ字で読める）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 番ごとの分かれ道（主の層＝下の順で最初に当たった層の1つ）。印は全部番に残す（主でない層も・一致の番も＝比べの側）。
//   ② 前提: 入口は本番の見張りの竹内さんの番（reply_match_28d と同じ番・scripts/lib/miss-layer-prod）と試験の外れの答案（scripts/lib/miss-layer-exam）。
//      印の材料が無い層は「見ていない」（unseen）に入れ、当たりが無く見ていない層が残る番は「分からない」（推測で埋めない）。
//      考え方は、使うの切れ（届いた部品の勧めをブレインが使わず、スタッフはその勧めどおりだった）か、時間・駅・木・部品・出口と書き手を全部見て当たりが無い番
//      （消去法・数を分けて出す＝消去法の多さは印の足りなさの数）。自己申告（ブレインが書いた材料の不足 mm）は一致の番にも多い（本番 一致 74%・外れ 59%）＝層を決めない・注だけ。
//   ③ 入れ物: 朝の木（reply_match_28d の4段目 layer・app/lib/reply-match-map）と quality_daily の miss_layer:*（coverage・top・top_owned_days・層ごと）。
//      一致の番との比べ（層の印が外れの番に何割・一致の番に何割）を朝の1枚に必ず並べる（外れにだけ多い層＝原因の候補・同じくらい＝土台の穴）。
//      部品の表は新しく作らない（統括役 01/01「今ある対応で足りるかを先に見て、足りない分だけをその正本に足す」）: 部品の4つは app/lib/part-reach の partReachOf、
//      材料の塊は app/lib/aix-miss-layer の conditionNetsOf（H8 時間・H2 材料・H1 AIX の意味・H3 今の位置）を呼ぶ。足したのは事実の種類→塊の表（FACT_KIND_BLOCKS）だけ。
//   ④ 竹内さんの言葉の言い直し: 外れたら、どの層のどの連携が切れたかを番ごとに数で残し、一番多い所から台帳と持ち主で直す＝外れが学習になる。

export type MissLayerId = "set_aside" | "no_decision" | "station" | "tree" | "parts" | "exit_writer" | "thinking" | "unknown";
/** 主の層を決める順（最初に当たった層が主）。分からないは当たりが無い番だけ */
export const MISS_LAYER_ORDER: readonly MissLayerId[] = ["set_aside", "no_decision", "station", "tree", "parts", "exit_writer", "thinking", "unknown"];
/** 層の名前（竹内さんの4つ＝駅・木・部品の届き・考え方はそのままの字） */
export const MISS_LAYER_JA: Readonly<Record<MissLayerId, string>> = {
  set_aside: "外す（正解の揺れ）", no_decision: "判断が届かない（時間）", station: "駅", tree: "木", parts: "部品の届き",
  exit_writer: "出口・書き手", thinking: "考え方", unknown: "分からない",
};
/** 消去法の考え方に要る「見た層」（ここが全部見えていて当たりが無い番だけ考え方にする） */
export const ELIMINATION_NEEDS: readonly MissLayerId[] = ["no_decision", "station", "tree", "parts", "exit_writer"];

export type LinkStage = "has" | "delivered" | "used" | "reflected";
/** 連携の4つ（app/lib/part-reach と同じ字） */
export const LINK_STAGE_JA: Readonly<Record<LinkStage, string>> = { has: "持つ", delivered: "届く", used: "使う", reflected: "反映" };
export const LINK_BREAK_JA = "連携の切れ目";

/** 部品の名前（固まった部品と塊の名。part-reach の部品の鍵は呼ぶ側が partJa に名前を入れる） */
export const MISS_PART_JA: Readonly<Record<string, string>> = {
  判断: "判断", 駅: "駅", 木: "木", 出口: "出口", 書き手: "書き手", 辞書: "AIX の辞書", 正解: "正解の印",
  aixHistory: "AIX の履歴", sentProps: "送った物件", viewings: "内覧", companyFacts: "会社の事実", propertySearch: "探した物件", aixCatalog: "AIX の一覧",
  "sentProps+companyFacts": "送った物件・会社の事実", "sentProps+propertySearch": "送った物件・探した物件",
};

/** 1つの印（層・細かい印・部品・連携の段）。段の無い印（外す）は stage null */
export type LayerFlag = { layer: MissLayerId; sub: string; part: string; stage: LinkStage | null; partJa?: string };
/** 1番の入力（本番と試験の組み手が作る）。seen＝見た層（材料が無くて見られなかった層は入れない） */
export type MissLayerInput = { ok: boolean; flags: readonly LayerFlag[]; seen: readonly MissLayerId[]; notes?: readonly string[] };
export type MissBreak = { part: string; stage: LinkStage | null; partJa?: string };
export type MissLayerMark = {
  ok: boolean;
  /** 主の層（一致の番は null） */
  layer: MissLayerId | null;
  sub: string | null;
  /** 連携の切れ目（部品×段・外すと分からないは null） */
  brk: MissBreak | null;
  flags: readonly LayerFlag[];
  unseen: readonly MissLayerId[];
  notes: readonly string[];
};

const uniq = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** 1番の層（純関数）。一致の番は層を付けない（印は比べに使う） */
export function missLayerOf(x: MissLayerInput): MissLayerMark {
  const flags = [...x.flags];
  const seen = new Set<MissLayerId>([...x.seen, ...flags.map((f) => f.layer)]);
  const unseen = MISS_LAYER_ORDER.filter((l) => l !== "set_aside" && l !== "thinking" && l !== "unknown" && !seen.has(l));
  const notes = uniq(x.notes ?? []);
  if (x.ok) return { ok: true, layer: null, sub: null, brk: null, flags, unseen, notes };
  for (const l of MISS_LAYER_ORDER) {
    const f = flags.find((y) => y.layer === l);
    if (!f) continue;
    const brk: MissBreak | null = l === "set_aside" ? null : { part: f.part, stage: f.stage, ...(f.partJa ? { partJa: f.partJa } : {}) };
    return { ok: false, layer: l, sub: f.sub, brk, flags, unseen, notes };
  }
  if (ELIMINATION_NEEDS.every((l) => seen.has(l))) return { ok: false, layer: "thinking", sub: "elimination", brk: { part: "判断", stage: "used" }, flags, unseen, notes };
  return { ok: false, layer: "unknown", sub: unseen.length ? `unseen:${unseen.join("+")}` : "no_flag", brk: null, flags, unseen, notes };
}

/**
 * 印の自己点検（純関数・台本が全部の印に当てて 0 を見る）: 順に無い層・主の層に印が無い（消去法と分からないを除く）・主の層より前の層に印がある（順が崩れた）・
 *   外すに切れ目がある／ほかの層に切れ目が無い・印があるのに分からない・見ていない層があるのに消去法・段が4つに無い
 */
export function checkMissLayerMark(m: MissLayerMark): string[] {
  const bad: string[] = [];
  for (const f of m.flags) {
    if (!MISS_LAYER_ORDER.includes(f.layer)) bad.push(`印の層が順に無い: ${String(f.layer)}`);
    if (f.stage != null && !Object.prototype.hasOwnProperty.call(LINK_STAGE_JA, f.stage)) bad.push(`段が4つに無い: ${String(f.stage)}`);
  }
  if (m.ok) { if (m.layer != null) bad.push("一致の番に層がある"); return bad; }
  if (!m.layer || !MISS_LAYER_ORDER.includes(m.layer)) { bad.push(`主の層が順に無い: ${String(m.layer)}`); return bad; }
  const elim = m.layer === "thinking" && m.sub === "elimination";
  if (m.layer === "unknown" && m.flags.length) bad.push("印があるのに分からない");
  if (m.layer !== "unknown" && !elim && !m.flags.some((f) => f.layer === m.layer)) bad.push("主の層に印が無い");
  const i = MISS_LAYER_ORDER.indexOf(m.layer);
  if (m.flags.some((f) => MISS_LAYER_ORDER.indexOf(f.layer) < i)) bad.push("主の層より前の層に印がある（順が崩れた）");
  if (m.layer === "set_aside" && m.brk) bad.push("外すに切れ目がある");
  if (m.layer !== "set_aside" && m.layer !== "unknown" && !m.brk) bad.push("切れ目が無い");
  if (elim && m.unseen.some((u) => ELIMINATION_NEEDS.includes(u))) bad.push("見ていない層があるのに消去法");
  return bad;
}

/** 切れ目の鍵と名前（台帳の行に結ぶ鍵＝miss_layer/<層>/<部品>:<段>） */
export const missBreakKeyOf = (layer: MissLayerId, brk: MissBreak | null): string => `miss_layer/${layer}${brk ? `/${brk.part}:${brk.stage ?? "-"}` : ""}`;
export function missBreakJaOf(brk: MissBreak | null): string {
  if (!brk) return "—";
  const p = brk.partJa ?? MISS_PART_JA[brk.part] ?? brk.part;
  return `${p}×${brk.stage ? LINK_STAGE_JA[brk.stage] : "—"}`;
}

// ── 数える（一致の番との比べ）──
/** 比べの線: どちらかの番がこれより少なければ「数が少ない」（app/lib/part-reach の LIFT_MIN と同じ 3） */
export const CONTROL_MIN = 3;
/** 外れの番の割合が一致の番よりこれ以上（点）多ければ「外れに多い」＝原因の候補 */
export const CONTROL_GAP_PTS = 10;
/** 両方の割合がこれ未満（%）なら「どちらも少ない」（土台の穴と呼ばない） */
export const CONTROL_RARE_PCT = 5;
export type ControlVerdict = "外れに多い" | "同じくらい" | "一致に多い" | "どちらも少ない" | "数が少ない";
/**
 * tilted＝印の作りが外れの番の形に寄る層（一致の番では付きにくい・呼ぶ側が決める）。例: 試験の考え方（勧めが正解の道なのに使わない＝一致の番は勧めどおりに動くと付かない）・
 *   試験の出口と書き手（外れの答案でだけ付く）。その層の「外れに多い」は原因の候補と呼ばず参考にする（本番の比べで確かめる）
 */
export type LayerControl = { layer: MissLayerId; missFlag: number; hitFlag: number; missShare: number | null; hitShare: number | null; verdict: ControlVerdict; tilted: boolean };
/** 切れ目ごとの比べ（その切れ目の印が1つでもある番の割合・主の層でなくても数える）。消去法の考え方は印でないので比べない（null） */
export type BreakControl = { missFlag: number; hitFlag: number; missShare: number | null; hitShare: number | null; verdict: ControlVerdict; tilted: boolean };
export type BreakCount = { key: string; layer: MissLayerId; brk: MissBreak | null; n: number; control: BreakControl | null };
/** 印から見た切れ目（主の層でない番も入れる）。primary＝主の層の切れ目になった外れの番の数 */
export type FlagBreak = { key: string; layer: MissLayerId; brk: MissBreak; primary: number; control: BreakControl };
export type MissLayerTally = {
  misses: number; hits: number;
  /** 分からない以外の層が付いた外れの番 */
  covered: number; coverage: number | null;
  /** 主の層ごとの外れの番（順は MISS_LAYER_ORDER） */
  byLayer: Record<MissLayerId, number>;
  /** 考え方のうち消去法の番 */
  elimination: number;
  /** 分からない番で見ていない層 */
  unseenOfUnknown: Partial<Record<MissLayerId, number>>;
  /** 外れの番の全部の番で見ていない層（材料の無さの数） */
  unseenAll: Partial<Record<MissLayerId, number>>;
  control: LayerControl[];
  /** 主の層×切れ目（多い順・分からないと外すは入れない＝直す所の並び） */
  breaks: BreakCount[];
  /** 印の切れ目の全部（比べの付き・外れに多い→外れの番の多い順）。一番多い所が土台の穴でも、外れにだけ多い切れ目をここで見る */
  flagBreaks: FlagBreak[];
  /** 細かい印（主の層の sub）の数（多い順・上位） */
  subs: Array<{ layer: MissLayerId; sub: string; n: number }>;
};
const pct1 = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);

export function controlVerdictOf(missFlag: number, misses: number, hitFlag: number, hits: number): ControlVerdict {
  if (misses < CONTROL_MIN || hits < CONTROL_MIN) return "数が少ない";
  const a = (missFlag / misses) * 100, b = (hitFlag / hits) * 100;
  if (a < CONTROL_RARE_PCT && b < CONTROL_RARE_PCT) return "どちらも少ない";
  if (a - b >= CONTROL_GAP_PTS) return "外れに多い";
  if (b - a >= CONTROL_GAP_PTS) return "一致に多い";
  return "同じくらい";
}

/** 印の切れ目の鍵（外すと分からないは切れ目にしない） */
const flagBreakOf = (f: LayerFlag): MissBreak | null => (f.layer === "set_aside" || f.layer === "unknown" ? null : { part: f.part, stage: f.stage, ...(f.partJa ? { partJa: f.partJa } : {}) });
const VERDICT_RANK: Readonly<Record<ControlVerdict, number>> = { 外れに多い: 0, 同じくらい: 1, 一致に多い: 2, どちらも少ない: 3, 数が少ない: 4 };

/**
 * 外れと一致の番をまとめて数える（純関数）。比べは「その層（切れ目）の印が1つでもある番」の割合（主の層でなくても数える）。
 *   o.tilted＝印の作りが外れの番の形に寄る層（LayerControl の説明）
 */
export function missLayerTally(marks: readonly MissLayerMark[], o: { tilted?: readonly MissLayerId[] } = {}): MissLayerTally {
  const miss = marks.filter((m) => !m.ok), hit = marks.filter((m) => m.ok);
  const tilted = new Set(o.tilted ?? []);
  const byLayer = Object.fromEntries(MISS_LAYER_ORDER.map((l) => [l, 0])) as Record<MissLayerId, number>;
  const unseenOfUnknown: Partial<Record<MissLayerId, number>> = {}, unseenAll: Partial<Record<MissLayerId, number>> = {};
  const br = new Map<string, BreakCount>(), subs = new Map<string, { layer: MissLayerId; sub: string; n: number }>();
  let elimination = 0;
  for (const m of miss) {
    const l = m.layer ?? "unknown";
    byLayer[l]++;
    if (l === "thinking" && m.sub === "elimination") elimination++;
    for (const u of m.unseen) { unseenAll[u] = (unseenAll[u] ?? 0) + 1; if (l === "unknown") unseenOfUnknown[u] = (unseenOfUnknown[u] ?? 0) + 1; }
    if (m.sub) { const k = `${l}|${m.sub}`; const s = subs.get(k) ?? { layer: l, sub: m.sub, n: 0 }; s.n++; subs.set(k, s); }
    if (l === "unknown" || l === "set_aside") continue;
    const key = missBreakKeyOf(l, m.brk);
    const b = br.get(key) ?? { key, layer: l, brk: m.brk, n: 0, control: null };
    b.n++;
    br.set(key, b);
  }
  const has = (m: MissLayerMark, l: MissLayerId) => m.flags.some((f) => f.layer === l);
  const ctrlOf = (missFlag: number, hitFlag: number, l: MissLayerId) => ({ missFlag, hitFlag, missShare: pct1(missFlag, miss.length), hitShare: pct1(hitFlag, hit.length), verdict: controlVerdictOf(missFlag, miss.length, hitFlag, hit.length), tilted: tilted.has(l) });
  const control = MISS_LAYER_ORDER.filter((l) => l !== "unknown").map((l): LayerControl => ({ layer: l, ...ctrlOf(miss.filter((m) => has(m, l)).length, hit.filter((m) => has(m, l)).length, l) }));
  // 切れ目ごと: 番ごとに印の切れ目の鍵を1回だけ数える
  const fb = new Map<string, { layer: MissLayerId; brk: MissBreak; miss: number; hit: number }>();
  for (const m of marks) {
    const seenKeys = new Set<string>();
    for (const f of m.flags) {
      const brk = flagBreakOf(f);
      if (!brk) continue;
      const key = missBreakKeyOf(f.layer, brk);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const x = fb.get(key) ?? { layer: f.layer, brk, miss: 0, hit: 0 };
      if (m.ok) x.hit++; else x.miss++;
      fb.set(key, x);
    }
  }
  for (const b of br.values()) { const x = fb.get(b.key); if (x) b.control = ctrlOf(x.miss, x.hit, b.layer); }
  const flagBreaks: FlagBreak[] = [...fb.entries()].map(([key, x]) => ({ key, layer: x.layer, brk: x.brk, primary: br.get(key)?.n ?? 0, control: ctrlOf(x.miss, x.hit, x.layer) }))
    .sort((a, b) => Number(a.control.tilted) - Number(b.control.tilted) || VERDICT_RANK[a.control.verdict] - VERDICT_RANK[b.control.verdict] || b.control.missFlag - a.control.missFlag || a.key.localeCompare(b.key));
  const covered = miss.length - byLayer.unknown;
  const order = (a: BreakCount, b: BreakCount) => b.n - a.n || MISS_LAYER_ORDER.indexOf(a.layer) - MISS_LAYER_ORDER.indexOf(b.layer) || a.key.localeCompare(b.key);
  return {
    misses: miss.length, hits: hit.length, covered, coverage: pct1(covered, miss.length), byLayer, elimination, unseenOfUnknown, unseenAll, control,
    breaks: [...br.values()].sort(order),
    flagBreaks,
    subs: [...subs.values()].sort((a, b) => b.n - a.n || a.sub.localeCompare(b.sub)).slice(0, 12),
  };
}

// ── 持ち主（柱）──
/** 層 → 柱と持ち主の案（統括役 01/01: 駅・木＝柱4／部品の届き・出口と書き手＝柱3／考え方＝柱7・決めは統括役）。判断が届かない・分からないは測りの側＝柱3 */
export const MISS_LAYER_OWNER: Readonly<Record<MissLayerId, { pillar: string; owner: string }>> = {
  set_aside: { pillar: "柱8", owner: "統括役" }, no_decision: { pillar: "柱3", owner: "作業員W1" }, station: { pillar: "柱4", owner: "作業員W1" }, tree: { pillar: "柱4", owner: "作業員W1" },
  parts: { pillar: "柱3", owner: "作業員W1" }, exit_writer: { pillar: "柱3", owner: "作業員W1" }, thinking: { pillar: "柱7", owner: "統括役" }, unknown: { pillar: "柱3", owner: "作業員W1" },
};
/** 台帳の行の形（読むだけ） */
export type LedgerItem = { id: number; stage: string; owner: string | null; title: string | null; forecast_leaf?: string | null };
const LEDGER_DONE: ReadonlySet<string> = new Set(["done", "dropped"]);
/** 外れの層の台帳の行の題の頭（work-items.ts --add で足す行はこの頭で始める） */
export const MISS_LAYER_TITLE_HEAD = "外れの層:";
/**
 * 型（切れ目の鍵 missBreakKeyOf・層だけの鍵 miss_layer/<層>）→ 持ち主の台帳の行（決め打ちの表）。
 * 2027-01-02 作業員W1（統括役の頼み・#2293 の続き）: 題の一致で持ち主を決めると、題に層の名の字（「木」など）が入った別の行が、本当の行が閉じた時に
 *   黙って持ち主になる（#2290「試験の分からない 20番」の題に「木」→ #2289 を閉じると木の型の持ち主になる形）。題を変えても持ち主が変わらないよう、
 *   持ち主は forecast_leaf（DB の列）かこの表の id だけで決める。新しい型に行を作ったら、ここに1行足す（足さない型は持ち主なし＝② の赤で出る）
 */
export const MISS_LAYER_OWNER_ITEMS: ReadonlyArray<{ key: string; item: number; note: string }> = [
  { key: "miss_layer/tree/木:delivered", item: 2289, note: "本番の外れ 9番・木×届く（01/02）" },
  { key: "miss_layer/unknown", item: 2290, note: "試験の分からない 20番（01/02）" },
  { key: "miss_layer/thinking/now_fulfillable:used", item: 2291, note: "試験の外れ 12番・考え方・今果たせる約束×使う（01/02）" },
  // 2027-01-02 作業員W1（#2289 の (a)・統括役の問3）: 一手が合った事実だけの外れを 出口・書き手 に付けた後、本番の一番多い型になった（01/01 の日 4番）。持ち主は統括役（#2301）
  { key: "miss_layer/exit_writer/書き手:reflected", item: 2301, note: "本番の外れ 4番・出口・書き手×反映（一手は合って事実の書き方だけ違う・01/02）" },
];
/** 表の行の id（audit-miss-layer が台帳を読む時に題・葉の条件と一緒に id でも引く） */
export const MISS_LAYER_OWNER_ITEM_IDS: ReadonlyArray<number> = [...new Set(MISS_LAYER_OWNER_ITEMS.map((x) => x.item))];
/**
 * 一番多い切れ目に台帳の行と持ち主があるか（純関数）: 閉じていない・持ち主のある行で、次の順の最初の1つ。
 *   ① forecast_leaf が切れ目の鍵 → ② 表で切れ目の鍵の行 → ③ forecast_leaf が層の鍵（miss_layer/<層>）→ ④ 表で層の鍵の行。
 *   題では決めない（2027-01-02 から・上の表の注）。表の行が閉じていれば、その鍵は持ち主なし（別の行に黙って移らない）
 */
export function missLayerOwnedBy(top: Pick<BreakCount, "key" | "layer"> | null, items: readonly LedgerItem[], table: ReadonlyArray<{ key: string; item: number }> = MISS_LAYER_OWNER_ITEMS): LedgerItem | null {
  if (!top) return null;
  const layerKey = `miss_layer/${top.layer}`;
  const live = items.filter((it) => !LEDGER_DONE.has(it.stage) && !!String(it.owner ?? "").trim());
  const byTable = (k: string) => { const e = table.find((x) => x.key === k); return e ? live.find((it) => it.id === e.item) : undefined; };
  return live.find((it) => it.forecast_leaf === top.key)
    ?? byTable(top.key)
    ?? live.find((it) => it.forecast_leaf === layerKey)
    ?? byTable(layerKey)
    ?? null;
}
/** 続いた朝の数（純関数）: 今日の値＋前の日々の値（day → 1/0）で、今日から切れずに 1 が続いた日数 */
export function ownedDaysOf(today: string, todayOwned: boolean, history: ReadonlyArray<{ day: string; value: number | null }>): number {
  if (!todayOwned) return 0;
  const by = new Map(history.map((h) => [h.day, h.value]));
  let n = 1;
  let ms = Date.parse(`${today}T00:00:00Z`);
  for (;;) {
    ms -= 86_400_000;
    const d = new Date(ms).toISOString().slice(0, 10);
    if (by.get(d) === 1) n++;
    else break;
  }
  return n;
}

// ── quality_daily の行 ──
export type MissLayerScope = "takeuchi" | "exam";
export type MissLayerQdRow = { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> };
/** 1つの出所の行（coverage・top・層ごと）。detail には番の id も本文も入れない（数と鍵だけ） */
export function missLayerQdRows(t: MissLayerTally, o: { day: string; scope: MissLayerScope; source: string; owned?: LedgerItem | null; extra?: Record<string, unknown> }): MissLayerQdRow[] {
  const top = t.breaks[0] ?? null;
  const base = { day: o.day, scope: o.scope, source: o.source };
  const ctrl = Object.fromEntries(t.control.map((c) => [c.layer, { miss: c.missFlag, hit: c.hitFlag, missShare: c.missShare, hitShare: c.hitShare, verdict: c.verdict }]));
  return [
    { ...base, metric: "miss_layer:coverage", value: t.coverage, n: t.misses, detail: { covered: t.covered, hits: t.hits, byLayer: t.byLayer, elimination: t.elimination, unseenOfUnknown: t.unseenOfUnknown, unseenAll: t.unseenAll, control: ctrl, ...(o.extra ?? {}) } },
    { ...base, metric: "miss_layer:top", value: top?.n ?? 0, n: t.misses, detail: top ? { key: top.key, layer: top.layer, layerJa: MISS_LAYER_JA[top.layer], brk: missBreakJaOf(top.brk), owner: MISS_LAYER_OWNER[top.layer], item: o.owned ? { id: o.owned.id, owner: o.owned.owner, stage: o.owned.stage } : null, next: t.breaks.slice(1, 4).map((b) => ({ key: b.key, n: b.n })) } : { key: null } },
    ...MISS_LAYER_ORDER.map((l): MissLayerQdRow => {
      const c = t.control.find((x) => x.layer === l);
      return { ...base, metric: `miss_layer:layer:${l}`, value: t.byLayer[l], n: t.misses, detail: { ja: MISS_LAYER_JA[l], ...(c ? { flagMiss: c.missFlag, flagHit: c.hitFlag, missShare: c.missShare, hitShare: c.hitShare, verdict: c.verdict } : {}), ...(l === "thinking" ? { elimination: t.elimination } : {}) } };
    }),
  ];
}
/** 持ち主の続いた朝（scope all＝本番と試験の一番多い切れ目の両方に行がある朝） */
export function missLayerOwnedQdRows(o: { day: string; owned: boolean; days: number; source: string; detail?: Record<string, unknown> }): MissLayerQdRow[] {
  return [
    { day: o.day, metric: "miss_layer:top_owned", scope: "all", value: o.owned ? 1 : 0, n: 1, source: o.source, detail: o.detail ?? {} },
    { day: o.day, metric: "miss_layer:top_owned_days", scope: "all", value: o.days, n: 1, source: o.source, detail: {} },
  ];
}

// ── 朝の1枚の行 ──
const pctJa = (v: number | null) => (v == null ? "—" : `${v}%`);
/** 朝の1枚（純関数）: 付いた割合・主の層（一致の番との比べを必ず並べる）・一番多い切れ目と台帳の行・見ていない層 */
export function missLayerLinesOf(t: MissLayerTally, o: { label: string; owned?: LedgerItem | null }): string[] {
  const lines: string[] = [];
  lines.push(`- ${o.label}: 外れ ${t.misses}番のうち層が付いた ${t.covered}（${pctJa(t.coverage)}・付かない＝${MISS_LAYER_JA.unknown} ${t.byLayer.unknown}）・比べの一致の番 ${t.hits}`);
  for (const l of MISS_LAYER_ORDER) {
    const c = t.control.find((x) => x.layer === l);
    const n = t.byLayer[l];
    if (!n && !(c && (c.missFlag || c.hitFlag))) continue;
    const elim = l === "thinking" && t.elimination ? `（うち消去法 ${t.elimination}）` : "";
    const cmp = c ? `・印のある番 外れ ${pctJa(c.missShare)}／一致 ${pctJa(c.hitShare)}＝${c.verdict}${c.verdict === "外れに多い" ? "（原因の候補）" : c.verdict === "同じくらい" ? "（土台の穴）" : ""}` : "";
    lines.push(`    ${MISS_LAYER_JA[l]}: 主 ${n}${elim}${cmp}`);
  }
  const top = t.breaks[0] ?? null;
  if (top) {
    const own = MISS_LAYER_OWNER[top.layer];
    lines.push(`    一番多い所: ${MISS_LAYER_JA[top.layer]}・${LINK_BREAK_JA} ${missBreakJaOf(top.brk)}（${top.n}番）→ ${o.owned ? `#${o.owned.id}（${o.owned.owner}）` : `台帳の行が無い（持ち主の案 ${own.pillar}・${own.owner}・work-items.ts --add で「${MISS_LAYER_TITLE_HEAD} ${MISS_LAYER_JA[top.layer]}」の行を作り、miss-layer.ts の MISS_LAYER_OWNER_ITEMS に「${top.key} → 行の id」を1行）`}`);
    const rest = t.breaks.slice(1, 4);
    if (rest.length) lines.push(`    次に多い: ${rest.map((b) => `${MISS_LAYER_JA[b.layer]}・${missBreakJaOf(b.brk)} ${b.n}`).join("／")}`);
  }
  const un = Object.entries(t.unseenOfUnknown).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  if (un.length) lines.push(`    ${MISS_LAYER_JA.unknown}の番で見ていない層: ${un.map(([l, n]) => `${MISS_LAYER_JA[l as MissLayerId]} ${n}`).join("・")}（印の材料を足す所）`);
  return lines;
}
