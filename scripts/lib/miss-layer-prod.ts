// scripts/lib/miss-layer-prod.ts — 本番の見張りの番 → 外れの層の入力（台帳 #2217・純関数・DB/LLM なし・本文を読まない）
//
// 2027-01-01 作業員W1（統括役 01/01 の答え＝ア・app/lib/miss-layer の書面）: 番は reply_match_28d と同じ（scripts/audit-reply-match-tree の絞り＝竹内さん本人・
//   判定あり・na と試しの会話を外す）。一致＝same／same_meaning（REPLY_MATCH_OK）。外れの番にも一致の番にも同じ印を付ける（一致の番は比べの側）。
//   層ごとの材料と印（部品の表は新しく作らない＝今ある正本を呼ぶ）:
//   外す（正解の揺れ）… 見張りの判定が不確か（verdict_detail.uncertain・line-watch-judge が「LLM を足すならここ」と付けた番）verdict_uncertain
//   判断が届かない（時間）… aix-miss-layer の H8（timingNet）: 判断が無い no_brain＝判断×持つ・古い番を読んだ stale＝判断×届く（スタッフの後 after_staff は注だけ＝
//        文の一致は遅れても下書きと比べる）
//   駅 … 表の行（conductor_turn_vectors・会話の頭8字・turn_at が customer_turn_at の±2分で一番近い行＝scripts/lib/map-tree-hit と同じ結び）。
//        表の行に駅が無い no_station＝駅×持つ（申込の後の行は地図の外＝注）・ブレインに渡した段（digest.sg）と地図の駅が違う sg_differs＝駅×持つ
//        （app/lib/route-record の sameStation＝flex-daily の route:sg_match と同じ線）・H3（phaseNet）: ブレインの段が2段以上ずれた phase_ahead／behind＝駅×使う・
//        節目の AIX の後に段が遅れた stage_behind＝駅×持つ
//   木 … 今の木（map_tree_nodes の is_current・本線の枝 reply）。3段目の節（駅 > 場面 > お客様の通）が無い・薄い node_thin＝木×持つ・
//        竹内さんの一手の枝が薄い branch_thin＝木×持つ（AIX は aix:／both:<種類>・返信は節の返信の枝の合計＝表の行に返信の意図が無い・意図は全部の記録の番にしか無い）・
//        枝は厚いのに木の印（material_marks の map_tree＝MAP_TREE_LINE）が無い not_delivered＝木×届く。木は竹内さんの全部の番から組む＝その番も節に入っている（薄いの線 n5・会話3）
//        2027-01-02 W1（#2289）: not_delivered は木の1行がその番で on だった時だけ（off の番は注 tree_switch_off・下の MISS_LAYER_SWITCH_GATED）
//   部品の届き … H2（materialNet）: 前に押した事実の塊が空 aix_history_cut・sent_props_cut・viewing_cut＝<塊>×届く／竹内さんの文の事実の種類（verdict_detail.facts の
//        staffOnly と conflict の種類の字）の塊が全部空 fact_cut:<種類>＝<塊>×持つ・H1（catalogNet）: AIX の一覧が空 catalog_cut＝aixCatalog×届く・
//        part-reach: 印があるのに届いていない部品（速い道で塊を渡さなかった）＝<部品>×届く
//   出口・書き手 … 決まりが LLM の AIX を変え、竹内さんは LLM の方だった rule_override＝出口×反映（app/lib/brain-gap-finder の rule_override と同じ線）・
//        言い回しだけの外れ（reason wording_far）wording＝書き手×反映
//   考え方 … part-reach の (a): 届いた部品の勧めをブレインが使わず（used false）、竹内さんは勧めどおり（reflected true）unused:<部品>＝<部品>×使う
//   見た層: 時間（番の時刻が読める）・駅（表の行に結べた）・木（駅があり木を読めた）・部品（判断の記録と塊がある）・出口と書き手（判断の記録がある）
//   自己申告（digest.mm＝ブレインが書いた材料の不足）は注だけ（一致 74%・外れ 59%＝原因の印にならない）
import { conditionNetsOf, FACT_KIND_BLOCKS, type MissHit } from "../../app/lib/aix-miss-layer";
import { missLayerOf, type LayerFlag, type MissLayerId, type MissLayerInput, type MissLayerMark } from "../../app/lib/miss-layer";
import { REPLY_MATCH_OK } from "../../app/lib/reply-match-map";
import { partReachOf, PART_ROWS, type PartReach, type ReachTurn } from "../../app/lib/part-reach";
import { sameStation } from "../../app/lib/route-record";
import { ROUTE_NODES } from "../../app/lib/apply-route-map";
import { mapTreeKeysOf, mapTreeThick, MAP_TREE_JOIN } from "../../app/lib/map-tree-key";
import { MAP_TREE_MARK, MAP_TREE_SWITCH, MAP_TREE_TIMEOUT_MARK } from "../../app/lib/map-tree-read";
import { watchConditionOf, type DecisionRow, type PressRow, type WatchConditionRow } from "./aix-miss-watch";
import { prodReachTurns, staffAixTypesOf } from "./part-reach-inputs";
import { DIRECTION_AFTER_APPLY } from "./turn-backdata";

/** 見張りの番（読む欄だけ・本文は持たない） */
export type ProdWatchRow = WatchConditionRow & {
  id: number | string; decision_id: string | null; verdict: string | null; reason: string | null;
  /** verdict_detail.uncertain */
  uncertain?: boolean | null;
  /** 見張りの番のスタッフの AIX（jsonb の並び・要素の aix_type） */
  staff_aix?: unknown;
  /** verdict_detail.facts の staffOnly と conflict の種類の字（money／datetime／property／name） */
  factKinds?: readonly string[] | null;
  /** verdict_detail.missing_acts・extra_acts（一手の違い・文の番だけ。事実の外れが一手の合った番かを見る・#2289） */
  missing_acts?: unknown;
  extra_acts?: unknown;
};
/** 表の行（conductor_turn_vectors の要る列だけ） */
export type ProdTableRow = { conv8: string; atMs: number; station: string | null; scene: string | null; ck: string | null; actKind: string | null; aixType: string | null; direction: string | null };
/** 木の節（map_tree_nodes の要る列だけ） */
export type TreeNodeLite = { key: string; depth: number; act: string | null; parent: string | null; n: number; convs: number };
export type ProdTree = { byKey: ReadonlyMap<string, TreeNodeLite>; kids: ReadonlyMap<string, readonly TreeNodeLite[]> };
export function prodTreeOf(nodes: readonly TreeNodeLite[]): ProdTree {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const kids = new Map<string, TreeNodeLite[]>();
  for (const n of nodes) if (n.parent) { const xs = kids.get(n.parent); if (xs) xs.push(n); else kids.set(n.parent, [n]); }
  return { byKey, kids };
}

/** 結びの幅（scripts/lib/map-tree-hit の MAP_TREE_HIT_LINK_MS と同じ 2分） */
export const PROD_LINK_MS = 2 * 60_000;
/** 見張りの番 → 表の行（同じ会話の頭8字で turn_at が一番近い行・±2分） */
export function linkTableRow(w: Pick<ProdWatchRow, "conversation_id" | "customer_turn_at">, byConv: ReadonlyMap<string, readonly ProdTableRow[]>, linkMs = PROD_LINK_MS): ProdTableRow | null {
  const t = Date.parse(String(w.customer_turn_at ?? ""));
  if (!Number.isFinite(t)) return null;
  let best: ProdTableRow | null = null, bd = Infinity;
  for (const r of byConv.get(String(w.conversation_id ?? "").slice(0, 8)) ?? []) { const d = Math.abs(r.atMs - t); if (d < bd) { bd = d; best = r; } }
  return best && bd <= linkMs ? best : null;
}

const s0 = (v: unknown): string => String(v ?? "").trim();
const mtkOf = (d: Record<string, unknown> | null | undefined): string[] => s0(d?.mtk).split(",").map((x) => x.trim()).filter(Boolean);
/**
 * 「届く」の段の印のうち、スイッチがその番で on の時しか届けようの無い部品（正本はここ1つ・純関数の表）。
 *   2027-01-02 作業員W1（#2289・統括役の決め 01/02 問1 ア「off の番は注 tree_switch_off にして型にしない・同じ形の誤りを層の表の全部で確かめる」）:
 *   01/01 の晩の外れの層で、木の1行（MAP_TREE_LINE・本番 off）の not_delivered が太い枝の番の全部（本番 56番のうち 28・一致の番 18）に付き、
 *   一番多い型（木×届く 9番）になって持ち主（#2289）を誤らせていた＝物差しの誤り。9番を1通ずつ読むと、本当の訳は 決めが届かない3・書き手3・判断3。
 *   off の番は届かないのが当たり前＝外れの訳にしない（印を付けず注だけ）。on かどうかは番の記録で決める（env でなく番ごと＝段階の on・影の比べの on の番も効く）。
 *   層の表の全部の「届く」の印を見た結果（01/02）:
 *     木 not_delivered … 当たる（off で全部の番に付く）→ この表で止める
 *     部品 part_cut:<部品>（part-reach）… has＝材料の印がある番だけ（off の部品は印を書かない＝has false・印なし）→ 当たらない
 *     部品 H2 aix_history_cut・sent_props_cut・viewing_cut・fact_cut … 塊が「ある・空」の時だけ（作らない塊＝absent は数えない）→ 当たらない
 *     部品 H1 catalog_cut … BRAIN_AIX_CATALOG=off なら AIX の一覧の塊が空になり全部の番に付く形（今の本番は on＝当たっていない・番の記録に on の印が無く表に入れられない＝注で残す）
 *     判断 stale（H8）… 時刻だけ（スイッチによらない）→ 当たらない
 */
export type SwitchGatedStage = "on" | "off";
export const MISS_LAYER_SWITCH_GATED: ReadonlyArray<{ layer: "tree"; sub: "not_delivered"; switch: string; note: string }> = [
  { layer: "tree", sub: "not_delivered", switch: MAP_TREE_SWITCH, note: "tree_switch_off" },
];
export const TREE_SWITCH_OFF_NOTE = MISS_LAYER_SWITCH_GATED[0].note;
/**
 * 木の1行のその番の段（番の記録から・純関数）: 木の印 map_tree／読みの時間切れの印 map_tree_timeout／読みの時間 mtt（本番は digest.mtt・答案は brain.flow_marks.mtt）の
 *   どれかがあれば on（読みに行った）・どれも無ければ off。mtt は MAP_TREE_LINE が on の番だけ付く（brain-layers の digest・#2004 ④）
 */
export function mapTreeStageOf(mtk: readonly string[], mtt: unknown): SwitchGatedStage {
  return mtk.includes(MAP_TREE_MARK) || mtk.includes(MAP_TREE_TIMEOUT_MARK) || s0(mtt) !== "" ? "on" : "off";
}
const actsOf = (v: unknown): string[] | null => (Array.isArray(v) ? v.map((x) => s0(x)).filter(Boolean) : null);
/**
 * 一手が合って事実だけが違う外れ（純関数・#2289）: fact_one_side は一手の比べの後に付く＝一手は同じ。fact_conflict は一手の比べより前に付く（line-watch-judge）ので、
 *   missing_acts と extra_acts が両方とも空の番だけ（欄が無い番は分からない＝false）
 */
export function factOnlyMissOf(w: Pick<ProdWatchRow, "reason" | "missing_acts" | "extra_acts">): boolean {
  const r = s0(w.reason);
  if (r === "fact_one_side") return true;
  if (r !== "fact_conflict") return false;
  const ma = actsOf(w.missing_acts), ea = actsOf(w.extra_acts);
  return !!ma && !!ea && ma.length === 0 && ea.length === 0;
}
/** 部品の短い名前（part-reach の表の名前の括弧の前） */
const PART_NAME = new Map(PART_ROWS.map((r) => [r.key, r.name.replace(/[（(].*$/, "").trim() || r.key]));

/** 種類によらない網の当たり → 層の印（H8→時間・H2／H1→部品の届き・H3→駅）。after_staff は注 */
export function netFlagsOf(hits: readonly MissHit[]): { flags: LayerFlag[]; notes: string[] } {
  const flags: LayerFlag[] = [], notes: string[] = [];
  for (const h of hits) {
    if (h.layer === "H8") {
      if (h.sub === "no_brain") flags.push({ layer: "no_decision", sub: "no_brain", part: "判断", stage: "has" });
      else if (h.sub === "stale") flags.push({ layer: "no_decision", sub: "stale", part: "判断", stage: "delivered" });
      else notes.push(h.sub);
    } else if (h.layer === "H2") {
      if (h.sub.startsWith("fact_cut:")) { const k = h.sub.slice(9); flags.push({ layer: "parts", sub: h.sub, part: (FACT_KIND_BLOCKS[k] ?? [k]).join("+"), stage: "has" }); }
      else flags.push({ layer: "parts", sub: h.sub, part: h.sub === "aix_history_cut" ? "aixHistory" : h.sub === "sent_props_cut" ? "sentProps" : h.sub === "viewing_cut" ? "viewings" : h.sub, stage: "delivered" });
    } else if (h.layer === "H1") {
      if (h.sub === "catalog_cut") flags.push({ layer: "parts", sub: h.sub, part: "aixCatalog", stage: "delivered" });
      else flags.push({ layer: "parts", sub: h.sub, part: "辞書", stage: "has" });
    } else if (h.layer === "H3") {
      flags.push({ layer: "station", sub: h.sub, part: "駅", stage: h.sub === "stage_behind" ? "has" : "used" });
    }
  }
  return { flags, notes };
}

/** 木の印（純関数）。返すのは印と「見たか」（木の節の鍵が作れない番は見ていない） */
export function treeFlagsOf(row: ProdTableRow, tree: ProdTree, mtk: readonly string[], stage: SwitchGatedStage): { flags: LayerFlag[]; seen: boolean; notes: string[] } {
  const keys = mapTreeKeysOf({ station: row.station, scene: row.scene, ck: row.ck, act: null, actOwn: false }, ROUTE_NODES);
  if (!keys) return { flags: [], seen: false, notes: ["tree_no_key"] };
  const k3 = keys[2];
  const node = tree.byKey.get(k3);
  if (!node || !mapTreeThick(node.n, node.convs)) return { flags: [{ layer: "tree", sub: "node_thin", part: "木", stage: "has" }], seen: true, notes: [] };
  const kids = tree.kids.get(k3) ?? [];
  const kind = s0(row.actKind), ax = s0(row.aixType);
  let branch: { n: number; convs: number } | null = null;
  if (kind === "aix" || kind === "both") {
    const b = ax ? tree.byKey.get(`${k3}${MAP_TREE_JOIN}${kind === "both" ? "both:" : "aix:"}${ax}`) : undefined;
    branch = b ? { n: b.n, convs: b.convs } : { n: 0, convs: 0 };
  } else if (kind === "reply") {
    const rs = kids.filter((x) => s0(x.act).startsWith("reply:"));
    branch = { n: rs.reduce((a, x) => a + x.n, 0), convs: Math.max(0, ...rs.map((x) => x.convs)) };
  }
  if (!branch) return { flags: [], seen: true, notes: ["tree_move_unknown"] };
  if (!mapTreeThick(branch.n, branch.convs)) return { flags: [{ layer: "tree", sub: "branch_thin", part: "木", stage: "has" }], seen: true, notes: [] };
  if (mtk.includes(MAP_TREE_MARK)) return { flags: [], seen: true, notes: [] };
  // 2027-01-02 #2289: 木の1行がその番で off なら届かないのが当たり前＝印にしない（注だけ）。on なのに届かない番だけ木×届く
  if (stage === "off") return { flags: [], seen: true, notes: [TREE_SWITCH_OFF_NOTE] };
  return { flags: [{ layer: "tree", sub: "not_delivered", part: "木", stage: "delivered" }], seen: true, notes: [] };
}

/**
 * part-reach の切れ（届く false＝部品の届き・(a) の使う false で勧めが正しかった＝考え方）。勧めが正しかったか＝本番は反映 true（竹内さんは勧めどおり）・
 *   試験は rightRec（勧めの一手が正解の道に入るか）で見る
 */
export function partFlagsOf(rs: readonly PartReach[], rightRec?: (rec: string | null) => boolean | null): LayerFlag[] {
  const out: LayerFlag[] = [];
  for (const p of rs) {
    if (!p.has) continue;
    const partJa = PART_NAME.get(p.key);
    const right = rightRec ? rightRec(p.rec) === true : p.reflected === true;
    if (p.delivered === false) out.push({ layer: "parts", sub: `part_cut:${p.key}`, part: p.key, stage: "delivered", ...(partJa ? { partJa } : {}) });
    else if (p.kind === "move" && p.used === false && right) out.push({ layer: "thinking", sub: `unused:${p.key}`, part: p.key, stage: "used", ...(partJa ? { partJa } : {}) });
  }
  return out;
}

const RULE_SRC = /^(?:rule|correction)[:_]/;
/** 出口の上書き（brain-gap-finder の rule_override と同じ線）: 決まりが LLM の AIX を変え、竹内さんは LLM の方（LLM が AIX なしならスタッフも AIX なし） */
export function ruleOverrideOf(dg: Record<string, unknown> | null | undefined, staffAix: readonly string[]): string | null {
  const ds = s0(dg?.ds), la = s0(dg?.la), fin = s0(dg?.aix);
  if (!RULE_SRC.test(ds) || la === fin) return null;
  if (fin && staffAix.includes(fin)) return null;
  const followedLlm = !!la && staffAix.includes(la);
  const textWhenLlmNone = !la && staffAix.length === 0;
  return followedLlm || textWhenLlmNone ? `rule_override:${ds.replace(/[(（].*$/, "").slice(0, 40)}` : null;
}

export type ProdBuildOpts = { table?: ReadonlyMap<string, readonly ProdTableRow[]> | null; tree?: ProdTree | null };
/**
 * 1番の入力（純関数）。d＝判断の記録（無い番は null）・presses＝この会話の押した AIX（前の14日を見る・判断の後2時間は反映＝part-reach-inputs と同じ窓）・
 *   o.table＝会話の頭8字 → 表の行（読んでいない時は null＝駅と木は見ていない）・o.tree＝今の木
 */
export function prodMissLayerInputOf(w: ProdWatchRow, d: DecisionRow | null, presses: readonly PressRow[], o: ProdBuildOpts = {}): MissLayerInput {
  const flags: LayerFlag[] = [], seen: MissLayerId[] = [], notes: string[] = [];
  const ok = REPLY_MATCH_OK.has(s0(w.verdict));
  const dg = d?.digest ?? null;
  const staffAix = staffAixTypesOf(w.staff_aix);
  if (w.uncertain === true) flags.push({ layer: "set_aside", sub: "verdict_uncertain", part: "正解", stage: null });
  // 時間・部品の塊・AIX の意味・段（種類によらない網）
  const cond = watchConditionOf(w, d, presses);
  if (cond) {
    const nets = conditionNetsOf({ ...cond, factKinds: w.factKinds ?? null });
    const nf = netFlagsOf(nets.hits);
    flags.push(...nf.flags); notes.push(...nf.notes);
    if (!nets.unseen.includes("H8")) seen.push("no_decision");
  }
  // 駅・木（表の行）
  const row = o.table ? linkTableRow(w, o.table) : null;
  if (!o.table) notes.push("table_not_read");
  else if (!row) notes.push("table_unlinked");
  else if (row.direction === DIRECTION_AFTER_APPLY) { seen.push("station"); notes.push("after_apply"); }
  else {
    seen.push("station");
    if (!row.station) flags.push({ layer: "station", sub: "no_station", part: "駅", stage: "has" });
    else {
      const sg = s0(dg?.sg) || null;
      if (sg && sameStation(row.station, sg) === false) flags.push({ layer: "station", sub: "sg_differs", part: "駅", stage: "has" });
      if (o.tree) {
        const tf = treeFlagsOf(row, o.tree, mtkOf(dg), mapTreeStageOf(mtkOf(dg), dg?.mtt)); // 2027-01-02 #2289: その番の木の1行の段（off は注だけ）
        flags.push(...tf.flags); notes.push(...tf.notes);
        if (tf.seen) seen.push("tree");
      } else notes.push("tree_not_read");
    }
  }
  // 部品の届き・考え方（part-reach）・出口と書き手
  if (d && dg) {
    if (cond?.blocks) seen.push("parts");
    const at = s0(w.brain_at) || s0(w.customer_turn_at);
    const conv = s0(w.conversation_id);
    const sentAix = presses.filter((p) => p.conversation_id === conv && !!p.aix_type).map((p) => ({ conv, at: p.created_at, type: String(p.aix_type) }));
    const turn: ReachTurn = prodReachTurns([{ id: d.id, conv, at, digest: dg }], [{ decisionId: d.id, verdict: w.verdict, staffAix, draft: null }], sentAix)[0];
    flags.push(...partFlagsOf(partReachOf(turn)));
    seen.push("exit_writer");
    const ro = ruleOverrideOf(dg, staffAix);
    if (ro) flags.push({ layer: "exit_writer", sub: ro, part: "出口", stage: "reflected" });
    const reason = s0(w.reason);
    if (reason === "wording_far" || reason === "wording_far_v2") flags.push({ layer: "exit_writer", sub: "wording", part: "書き手", stage: "reflected" });
    const mm = dg.mm;
    if ((Array.isArray(mm) && mm.length) || (typeof mm === "string" && mm.trim())) notes.push("self_report_mm");
  } else notes.push("no_decision_log");
  // 2027-01-02 作業員W1（#2289・統括役の決め 01/02 問1 ア）: 一手が合って事実だけが違う外れは書き手（exit_writer:fact＝書き手×反映）。
  //   一手の層（駅・木）では説明できない＝印を注に下げる（<層>:<印>@fact_only）。部品の届き（事実の塊が空 等）は事実の外れの訳になりうるので残す。
  //   01/01 の晩: 22003・24051・28133 が木×届くに数えられていた（3番とも一手は同じ・違いは条件の復唱・家賃の書き方と呼び名・連絡の日）
  if (!ok && factOnlyMissOf(w)) {
    seen.push("exit_writer");
    for (const f of flags.filter((x) => x.layer === "station" || x.layer === "tree")) notes.push(`${f.layer}:${f.sub}@fact_only`);
    const kept = flags.filter((x) => x.layer !== "station" && x.layer !== "tree");
    flags.length = 0;
    flags.push(...kept, { layer: "exit_writer", sub: "fact", part: "書き手", stage: "reflected" });
  }
  return { ok, flags, seen: [...new Set(seen)], notes: [...new Set(notes)] };
}

/** 番の印（入力を作って層を付ける・純関数） */
export function prodMissLayerOf(w: ProdWatchRow, d: DecisionRow | null, presses: readonly PressRow[], o: ProdBuildOpts = {}): MissLayerMark {
  return missLayerOf(prodMissLayerInputOf(w, d, presses, o));
}
