// scripts/lib/exam-fix-loop.ts — 試験を直しの輪にする（台帳 #1786・柱3・作業員W1・2026-12-26・純関数・LLM なし・DB なし）
//   竹内さん 12/26 2時: 試験で見つけた弱い所を「質・土台・整理・連携」の4つに分けて柱の子へ（同じ型は今ある行に束ねる）。
//   直した後は、同じ問題と連携の4つの数（持つ→届く→使う→反映）で確かめ、反映まで出た物だけ済みにする。
//   ① 束の型 → 4つと柱（LOOP_TYPES・loopTypeOfMiss）
//   ② 今ある行に束ねる／無い時だけ柱の子を1行（placeBundle）
//   ③ 済みの関所（fixDoneVerdict・#1770 の partReachTable の数）
//   ④ 毎朝の数（loopMetrics → quality_daily exam_loop:*）
//   ⑤ 流れの点検の1行（loopFlowCheck・置き場は統括役の check-improve-flow＝案として渡す）
// 理解の書面（ルール8）:
//   ①形: 順に行う手（見つける→分ける→柱へ→直す→確かめる→済み）。中に分かれ道が2つ（束ねる｜新しい子、反映が出た｜出ない）。どちらも「朝の数」に合流する。
//   ②前提: 入口は3つ（試験の答案の外れ・決めのブレインへの届き・部品の数え）。出口は台帳の行と quality_daily。
//       例外は 4つに入らない・柱が無い・数えられない。どれも捨てずに「止まった」に数える。
//   ③入れ物: 台帳（parent_id・pillar_order）は束ねる先を表せる。済みの関所は stage の外にある＝この関数の答えを流れの点検が読む。
//   ④言い直し: 「試験で外れた型ごとに、質・土台・整理・連携のどれで、どの柱の仕事かを決めて、同じ型の行に足す。直した行は、連携の4つで反映まで見えた時だけ済み」。
// 試験の外れの層（exam-miss-layer）のうち「連携」の 158回（7日・68問）を道で数え直すと、約 105回は AIX の番か AIX のボタンの判断だった
//   （材料の不足を書いたのは AIX を選んだ訳）。なので層だけで4つを決めず、正解の道に返信が入るか（返信で答えられる番か）で分ける。
//   返信で答えられる番に材料の不足を書いた物だけを連携にする。持っているかの確かめ（持つ）は足す前に測る（分析強化の原則）＝確かめるまでは連携のまま。
import { routeClassOf, type MissLayer } from "./exam-miss-layer";
import { isOpenStage, titleHeadOf } from "./ledger-dedup";

export type LoopKind = "quality" | "foundation" | "tidy" | "linkage";
export const LOOP_KINDS: readonly LoopKind[] = ["quality", "foundation", "tidy", "linkage"];
export const LOOP_KIND_JA: Readonly<Record<LoopKind, string>> = { quality: "質", foundation: "土台", tidy: "整理", linkage: "連携" };
/** 柱の番号 → 台帳の行（【絶対・柱N】・12/26 の表） */
export const PILLAR_ROW: Readonly<Record<number, number>> = { 1: 1776, 2: 1777, 3: 1778, 4: 1779, 5: 1780, 6: 1781, 7: 1782, 8: 1783, 9: 1785 };

export type LoopTypeKey =
  | "q.reply_aix" | "q.aix_kind" | "q.promise_mix" | "q.conductor" | "q.reply_text" | "q.aix_text"
  | "l.material_said_missing" | "l.decision_reach" | "l.part_unreached" | "l.part_uncounted"
  | "f.material_absent" | "f.rule_absent" | "f.map_hole" | "f.map_leaf_bare"
  | "t.gold_conflict" | "t.part_untyped";
/** 型 → 4つ・柱・束ねる先（row＝今ある子の行・閉じていれば head の同じ開いた行・無ければ新しい子）。ask＝台帳でなく竹内さんに聞く候補 */
export type LoopType = { kind: LoopKind; pillar: number; row: number | null; head: string; ja: string; ask?: boolean };
export const LOOP_TYPES: Readonly<Record<LoopTypeKey, LoopType>> = {
  "q.reply_aix": { kind: "quality", pillar: 6, row: 598, head: "試験の輪: 返信か AIX かの取り違え", ja: "返信か AIX かの取り違え（AIX の番を返信にした・逆）" },
  "q.aix_kind": { kind: "quality", pillar: 6, row: 1727, head: "試験の輪: AIX のボタンの取り違え", ja: "AIX の種類（ボタン・ピッカー）の取り違え" },
  "q.promise_mix": { kind: "quality", pillar: 6, row: 478, head: "試験の輪: 2段の約束の判断の取り違え", ja: "2段（約束の返信と AIX の組）の判断の取り違え" },
  "q.conductor": { kind: "quality", pillar: 2, row: 1720, head: "試験の輪: 統括の重点が外れの道を指した", ja: "統括の重点が外れの道を指した" },
  "q.reply_text": { kind: "quality", pillar: 4, row: 1760, head: "試験の輪: 道は合っているのに返信の文が外れ", ja: "道は合っているのに返信の文が外れ" },
  "q.aix_text": { kind: "quality", pillar: 6, row: null, head: "試験の輪: 道は合っているのに AIX の文が外れ", ja: "道は合っているのに AIX の文が外れ" },
  "l.material_said_missing": { kind: "linkage", pillar: 3, row: 662, head: "試験の輪: 返信で答えられる番に材料の不足を書いた", ja: "返信で答えられる番に、ブレインが材料の不足を書いた（持つの確かめ待ち）" },
  "l.decision_reach": { kind: "linkage", pillar: 3, row: 1775, head: "試験の輪: 竹内さんの決めがブレインに届いていない", ja: "竹内さんの決めがブレインに届いていない" },
  "l.part_unreached": { kind: "linkage", pillar: 3, row: 662, head: "試験の輪: 部品を持つのに届かない・使われない", ja: "部品を持つのに届かない・使われない" },
  "l.part_uncounted": { kind: "linkage", pillar: 3, row: 662, head: "試験の輪: 部品の使う・反映を数えられない", ja: "部品の使う・反映を数えられない（目印が無い）" },
  "f.material_absent": { kind: "foundation", pillar: 1, row: null, head: "試験の輪: 答えに要る材料がどこにも無い", ja: "答えに要る材料がどこにも無い（持つが 0 と確かめた）" },
  "f.rule_absent": { kind: "foundation", pillar: 7, row: null, head: "試験の輪: 正解を決める竹内さんの決めが無い", ja: "正解を決める竹内さんの決めが無い（聞く候補）", ask: true },
  // 2026-12-26 作業員W1（台帳 #1763 (c)・考え em:map_axis_check・KB 632f50ea「地図を軸に、足りない土台・連携の弱い所・統括・把握を洗い出して整える」）:
  //   地図の点検の束（試験の答案でなく作戦の表の読み出し＝竹内さんの全部の記録の番）。束ねる先は柱4 の子 #1762（地図を軸の点検・統括役）。作り方は mapBundlesOf
  "f.map_hole": { kind: "foundation", pillar: 4, row: 1762, head: "試験の輪: 地図に竹内さんの番が当てはまらない", ja: "地図（作戦の表）に竹内さんの番が当てはまらない（駅が分からない・一手が表に無い・合図が合わない・一手が読めない）" },
  "f.map_leaf_bare": { kind: "foundation", pillar: 4, row: 1762, head: "試験の輪: 作戦の表の葉に決まりが無い・使われない", ja: "作戦の表の葉に竹内さんの決まり（P0〜P1）が無い・全部の記録で一度も使われない" },
  "t.gold_conflict": { kind: "tidy", pillar: 9, row: 1787, head: "試験の輪: 試験の正解が決めと食い違う・古い", ja: "試験の正解が竹内さんの決めと食い違う・退役した決めのまま" },
  // 2026-12-26 統括役（柱3 の子 #1828「部品の型が表に無い部品を PART_SPEC に入れる」を作った・W1 へ「型が表に無い物はここへ束ねて」）: 新しい子でなく #1828 に束ねる
  "t.part_untyped": { kind: "tidy", pillar: 3, row: 1828, head: "試験の輪: 連携の部品の型が表に無い", ja: "連携の部品の型が表（PART_SPEC）に無い" },
};
/** 束ねる先の子の行 → その親（柱）の行（12/26 の台帳。表の行の柱が台帳と食い違っていないかを試験で止める） */
export const KNOWN_CHILD_PARENT: Readonly<Record<number, number>> = { 598: 1781, 1727: 1781, 478: 1781, 1720: 1777, 1760: 1779, 662: 1778, 1775: 1778, 1787: 1785, 1828: 1778, 1762: 1779 };

/**
 * 2026-12-26 作業員W1（台帳 #1763 (c)・統括役「(c) は新しい台本にせず、試験の輪の束に考えの id を付けてください（em:connect_first「足すより先につなぐ」のとおり）」）:
 *   束の型 → 第2の竹内の仕事の進め方の考え（scripts/lib/second-takeuchi-thoughts.ts の workThoughts・場面 work の em:）。見つけた型を「どの考えで直すか」を束と一言に付ける。
 *   4つごとの考え（LOOP_KIND_THOUGHTS）に、型ごとに足す考え（LOOP_TYPE_THOUGHTS）を重ねる。
 *   自己点検 loopThoughtProblems（試験と台本が使う）: どの型にも1つ以上・知らない考えの id が無い・柱4（地図の土台）の型は地図の点検（em:map_axis_check）を持つ
 */
export const LOOP_KIND_THOUGHTS: Readonly<Record<LoopKind, readonly string[]>> = {
  quality: ["em:root_first", "em:cause_by_numbers"], // 12/27 統括役（KB ecfbebff）: 質の型は根本から＋原因を 土台→届き→判断 の順に数で確かめる
  linkage: ["em:connect_first", "em:exam_linkage"],
  foundation: ["em:foundation_subdivide"],
  tidy: [],
};
export const MAP_AXIS_THOUGHT = "em:map_axis_check";
export const LOOP_TYPE_THOUGHTS: Readonly<Partial<Record<LoopTypeKey, readonly string[]>>> = {
  "q.conductor": [MAP_AXIS_THOUGHT], // 統括（その駅で候補を絞れているか）は地図を軸の点検の4つの1つ
  "q.reply_text": [MAP_AXIS_THOUGHT], // 柱4（返信の地図 #1760）
  "f.map_hole": [MAP_AXIS_THOUGHT],
  "f.map_leaf_bare": [MAP_AXIS_THOUGHT],
  "t.gold_conflict": ["em:near_takeuchi"], // 正解は「竹内さんならこの一手」に作り直す
  "t.part_untyped": ["em:exam_linkage"], // 型が無い部品は 持つ→届く→使う→反映 を数えられない
};
/** 型 → 考えの id（4つの考え＋型の考え・重ねない）。型が表に無ければ空 */
export function loopThoughtsOf(
  type: string,
  types: Readonly<Record<string, LoopType>> = LOOP_TYPES,
  kindThoughts: Readonly<Record<string, readonly string[]>> = LOOP_KIND_THOUGHTS,
  typeThoughts: Readonly<Record<string, readonly string[] | undefined>> = LOOP_TYPE_THOUGHTS,
): string[] {
  const t = types[type];
  if (!t) return [];
  return [...new Set([...(kindThoughts[t.kind] ?? []), ...(typeThoughts[type] ?? [])])];
}
/** 自己点検: 考えの無い型・知らない考え（knownIds＝workThoughts の id）・柱4 の型に地図の点検が無い・型の表に無い型に付けた考え。空なら合格 */
export function loopThoughtProblems(
  knownIds: readonly string[],
  types: Readonly<Record<string, LoopType>> = LOOP_TYPES,
  kindThoughts: Readonly<Record<string, readonly string[]>> = LOOP_KIND_THOUGHTS,
  typeThoughts: Readonly<Record<string, readonly string[] | undefined>> = LOOP_TYPE_THOUGHTS,
): string[] {
  const known = new Set(knownIds);
  const out: string[] = [];
  for (const [k, t] of Object.entries(types)) {
    const th = loopThoughtsOf(k, types, kindThoughts, typeThoughts);
    if (!th.length) out.push(`${k}: 考えが無い`);
    for (const id of th) if (!known.has(id)) out.push(`${k}: 知らない考え ${id}`);
    if (t.pillar === 4 && !th.includes(MAP_AXIS_THOUGHT)) out.push(`${k}: 柱4（地図の土台）なのに ${MAP_AXIS_THOUGHT} が無い`);
  }
  for (const k of Object.keys(typeThoughts)) if (!(k in types)) out.push(`${k}: 型の表に無い型に考えを付けた`);
  return out;
}

type RouteClass = "reply" | "aix" | "promise";
/** 外れた1回の答案の事実（exam-miss-layer の層＋道）。held＝答えに要る材料を持っているか（true／false＝無いと確かめた／null＝まだ） */
export type MissFacts = { layer: MissLayer; got: string | null; accept: readonly string[]; held?: boolean | null };
/** 外れた1回 → 型（4つに入らない時は null） */
/** 2択（A｜B）の道はブレインが先に挙げた道 A で分ける（12/26 の7日の外れで「4つに入らない」9回が全部 2択 だった）。2択でなければそのまま */
export function primaryRouteOf(code: string | null | undefined): string | null {
  const c = String(code ?? "").trim();
  const m = c.match(/^2択[（(]\s*([^｜|）)]+?)\s*[｜|）)]/);
  return m ? m[1] : c || null;
}
export function loopTypeOfMiss(f: MissFacts): LoopTypeKey | null {
  const got = routeClassOf(primaryRouteOf(f.got));
  const want = new Set(f.accept.map(routeClassOf).filter((x): x is RouteClass => !!x));
  if (f.layer === "writer") return got === "aix" ? "q.aix_text" : got ? "q.reply_text" : null;
  if (f.layer === "conductor") return "q.conductor";
  if (!got || !want.size) return null;
  // 返信で答えられる番に材料の不足を書いた＝連携（無いと確かめた時だけ土台）。それ以外の「不足」は AIX・2段を選んだ訳＝判断（質）で見る
  if (f.layer === "linkage" && want.has("reply") && got !== "reply") return f.held === false ? "f.material_absent" : "l.material_said_missing";
  if (want.has(got)) return got === "aix" ? "q.aix_kind" : got === "promise" ? "q.promise_mix" : "q.reply_aix";
  if (got === "promise" || [...want].every((w) => w === "promise")) return "q.promise_mix";
  return "q.reply_aix";
}

export type LoopSource = "exam_miss" | "decision_reach" | "part_reach" | "gold_conflict" | "map_check";
export type LoopCell = { foundation: string | null; scene: string | null; n: number };
/** 1つの型の束（その朝の数・問題か部品の id は最大 8・土台×場面の内訳） */
export type LoopBundle = { type: LoopTypeKey; source: LoopSource; n: number; ids: string[]; cells: LoopCell[]; why: string };
/** 4つに入らない・型が表に無い物（捨てずに数える） */
export type LoopUnplaced = { source: LoopSource; why: string; n: number; ids: string[] };
export type MissItem = MissFacts & { id: string; foundation: string | null; scene: string | null };
const ID_MAX = 8;
const pushId = (ids: string[], id: string) => { if (!ids.includes(id) && ids.length < ID_MAX) ids.push(id); };
/** 答案の外れ → 型ごとの束（同じ問題の何回もの外れは回の数で数える） */
export function missBundlesOf(items: readonly MissItem[]): { bundles: LoopBundle[]; unplaced: LoopUnplaced[] } {
  const by = new Map<LoopTypeKey, { b: LoopBundle; cells: Map<string, LoopCell> }>();
  const un: LoopUnplaced = { source: "exam_miss", why: "4つに入らない（道が読めない・正解の道が無い）", n: 0, ids: [] };
  for (const it of items) {
    const t = loopTypeOfMiss(it);
    if (!t) { un.n++; pushId(un.ids, it.id); continue; }
    const g = by.get(t) ?? { b: { type: t, source: "exam_miss" as const, n: 0, ids: [], cells: [], why: LOOP_TYPES[t].ja }, cells: new Map<string, LoopCell>() };
    g.b.n++; pushId(g.b.ids, it.id);
    const ck = `${it.foundation ?? "-"}|${it.scene ?? "-"}`;
    const c = g.cells.get(ck) ?? { foundation: it.foundation, scene: it.scene, n: 0 };
    c.n++; g.cells.set(ck, c);
    by.set(t, g);
  }
  const bundles = [...by.values()].map(({ b, cells }) => ({ ...b, cells: [...cells.values()].sort((x, y) => y.n - x.n).slice(0, 5) })).sort((a, b) => b.n - a.n);
  return { bundles, unplaced: un.n ? [un] : [] };
}

/** 決めの届き（decision-exam-align.json の gaps: 「決め<id8>がブレインに届いていない」）→ 1つの束 */
export type AlignGapLite = { what?: string | null; count?: number | null; examIds?: readonly string[] | null };
export function decisionBundleOf(gaps: readonly AlignGapLite[]): LoopBundle | null {
  const hit = gaps.filter((g) => /決め[0-9a-f]{8}がブレインに届いていない/.test(String(g.what ?? "")));
  if (!hit.length) return null;
  const ids: string[] = [];
  for (const g of hit) for (const id of g.examIds ?? []) pushId(ids, id);
  const decisions = hit.map((g) => String(g.what).match(/決め([0-9a-f]{8})/)?.[1]).filter((x): x is string => !!x);
  return { type: "l.decision_reach", source: "decision_reach", n: hit.length, ids, cells: [], why: `${LOOP_TYPES["l.decision_reach"].ja}（決め ${decisions.length}本・頭 ${decisions.slice(0, 5).join(",")}）` };
}
/** 試験の正解と決めの食い違い・退役した決めのまま（decision-exam-align.json の field）→ 1つの束 */
/** 数か一覧（decision-exam-align.json の field は conflicts が数・retired が一覧） */
const countOf = (v: unknown): number => (Array.isArray(v) ? v.length : Math.max(0, Number(v ?? 0) || 0));
export function goldConflictBundleOf(field: { conflicts?: number | readonly unknown[] | null; retired?: number | readonly unknown[] | null } | null | undefined): LoopBundle | null {
  const c = countOf(field?.conflicts), r = countOf(field?.retired);
  if (!c && !r) return null;
  return { type: "t.gold_conflict", source: "gold_conflict", n: c + r, ids: [], cells: [], why: `${LOOP_TYPES["t.gold_conflict"].ja}（食い違い ${c}・退役 ${r}）` };
}

/** 部品の数え（#1770 の partReachTable の行）。ここで使う欄だけ */
export type PartRowLite = {
  key: string; name: string; hold: number;
  delivered: { ok: number; of: number }; used: { ok: number; of: number }; reflected: { ok: number; of: number };
  pair: { of: number; toward: number } | null; lift: { verdict: string }; gaps: readonly string[];
  /** 外へ渡す部品（intake＝入口の統括へ・desk＝AIX の統括へ・record＝記録だけ） */
  via?: string | null;
};
/** 部品の数え → 束（型が表に無い＝整理／目印が無く数えられない・持つのに届かない・使われない＝連携）。持つのある部品だけ */
//   型が表に無い＝PART_SPEC に無い部品。一覧（audit-exam-part-reach の coverage.untyped）がある時はそれで決める。無い時は欠けの「型: (a)(b)(c) が決まらない」で。
//   欠けの「型: 仕組みの印（…）」は表で型が決まっている（使うを数えない・lift だけ）＝数えない（12/26 の晩 1225 で 40件のうち 14件がこれだった）
export const UNTYPED_GAP_HEAD = "型: (a)(b)(c)";
export function partBundlesOf(rows: readonly PartRowLite[], untypedKeys?: readonly string[] | null): LoopBundle[] {
  const make = (type: LoopTypeKey, keys: string[], extra: string): LoopBundle | null => (keys.length ? { type, source: "part_reach", n: keys.length, ids: keys.slice(0, ID_MAX), cells: [], why: `${LOOP_TYPES[type].ja}（${extra}）` } : null);
  const held = rows.filter((r) => r.hold > 0);
  const notInTable = untypedKeys ? new Set(untypedKeys) : null;
  const untyped = held.filter((r) => (notInTable ? notInTable.has(r.key) : r.gaps.some((g) => g.startsWith(UNTYPED_GAP_HEAD)))).map((r) => r.key);
  const uncounted = held.filter((r) => !untyped.includes(r.key) && r.gaps.some((g) => /^(使う|反映|届く)/.test(g))).map((r) => r.key);
  const unreached = held.filter((r) => (r.delivered.of > 0 && r.delivered.ok === 0) || (r.used.of > 0 && r.used.ok === 0)).map((r) => r.key);
  return [
    make("t.part_untyped", untyped, `部品 ${untyped.length}`),
    make("l.part_uncounted", uncounted, `部品 ${uncounted.length}`),
    make("l.part_unreached", unreached, `部品 ${unreached.length}`),
  ].filter((b): b is LoopBundle => !!b);
}

/**
 * 2026-12-26 作業員W1（台帳 #1763 (c)・考え em:map_axis_check）: 地図の点検の束（純関数）。
 *   元は晩の鎖の作戦の表の読み出し（scripts/strategy-table-readout.ts の holes.json・summary.json の leaves.unused）と scripts/strategy-kb-link.ts の kb-links.json（ruleless）。
 *   ①形: 穴の種類（駅が分からない・一手が表に無い・合図が合わない・一手が読めない）は分かれ道で、どれも f.map_hole の1束に合流する（数＝番）。
 *         葉の穴（決まりが無い・使われない）は数の単位が葉なので別の束 f.map_leaf_bare。
 *   ②前提: 合流の葉（join・申込へ）は申込の後の番で全部の記録の対象の外＝使われないに数えない。読めない・無い元は渡さない（束を作らない＝入口が無い晩）。
 *   持つのは種類・駅・分かれ道・一手の名・葉の id と数だけ（会話の id・本文は無い）
 */
export type MapHoleTop = { kind: string; station: string | null; branch: string | null; act?: string | null; n: number };
export function mapBundlesOf(o: { holes?: Readonly<Record<string, number>> | null; top?: readonly MapHoleTop[] | null; unused?: readonly string[] | null; ruleless?: readonly string[] | null; joins?: readonly string[] | null }): LoopBundle[] {
  const out: LoopBundle[] = [];
  const byKind = new Map<string, number>();
  // holes.json の鍵は「no_act（一手が読めない）」の形＝頭の英字が種類
  for (const [k, v] of Object.entries(o.holes ?? {})) {
    const kind = /^[a-z_]+/.exec(k)?.[0] ?? "";
    const c = Math.max(0, Math.floor(Number(v) || 0));
    if (kind && c) byKind.set(kind, (byKind.get(kind) ?? 0) + c);
  }
  const total = [...byKind.values()].reduce((a, b) => a + b, 0);
  if (total) {
    const cells: LoopCell[] = (o.top ?? []).filter((h) => h.n > 0).slice().sort((a, b) => b.n - a.n).slice(0, 5)
      .map((h) => ({ foundation: h.kind, scene: [h.station ?? "-", h.branch ?? "-", ...(h.act && h.act !== "aix:unknown" ? [h.act] : [])].join("|"), n: h.n }));
    const kinds = [...byKind.entries()].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join("・");
    out.push({ type: "f.map_hole", source: "map_check", n: total, ids: [], cells, why: `${LOOP_TYPES["f.map_hole"].ja}（${kinds}）` });
  }
  const joins = new Set(o.joins ?? []);
  const ruleless = [...new Set(o.ruleless ?? [])];
  const unused = [...new Set(o.unused ?? [])].filter((x) => !joins.has(x));
  const leaves = [...new Set([...ruleless, ...unused])];
  if (leaves.length) out.push({ type: "f.map_leaf_bare", source: "map_check", n: leaves.length, ids: leaves.slice(0, ID_MAX), cells: [], why: `${LOOP_TYPES["f.map_leaf_bare"].ja}（決まりの無い葉 ${ruleless.length}・使われない葉 ${unused.length}）` });
  return out;
}

/** 台帳の行（ここで使う欄だけ） */
export type LedgerRowLite = { id: number; title: string; stage: string; parent_id?: number | null; switch_name?: string | null; next_step?: string | null };
export type LoopAction = "bundle" | "new_child" | "ask";
export type LoopPlacement = {
  type: LoopTypeKey; kind: LoopKind; pillar: number; parentId: number | null; action: LoopAction;
  /** 束ねる先の行（bundle の時）・新しい子の題（new_child の時） */
  rowId: number | null; title: string | null; why: string;
  /** 表の柱と台帳の親が食い違う・柱の行が無い（止まった に数える） */
  problem?: "pillar_mismatch" | "no_pillar" | "unknown_type";
};
/** 束 → 束ねる先（純関数）。表の row が開いていればそこ／閉じていれば題の頭が同じ開いた行（同じ柱の下）／無ければ柱の新しい子 */
export function placeBundle(b: Pick<LoopBundle, "type">, rows: readonly LedgerRowLite[], types: Readonly<Record<string, LoopType>> = LOOP_TYPES): LoopPlacement {
  const t = types[b.type];
  if (!t) return { type: b.type, kind: "quality", pillar: 0, parentId: null, action: "bundle", rowId: null, title: null, why: "型が表に無い", problem: "unknown_type" };
  const parentId = PILLAR_ROW[t.pillar] ?? null;
  const base = { type: b.type, kind: t.kind, pillar: t.pillar, parentId };
  if (parentId == null) return { ...base, action: "bundle", rowId: null, title: null, why: `柱 ${t.pillar} の行が無い`, problem: "no_pillar" };
  if (t.ask) return { ...base, action: "ask", rowId: null, title: null, why: "台帳でなく竹内さんに聞く候補（正解を決める決めが無い）" };
  const open = rows.filter((r) => isOpenStage(r.stage));
  if (t.row != null) {
    const r = open.find((x) => x.id === t.row);
    if (r) {
      const mismatch = r.parent_id != null && r.parent_id !== parentId;
      return { ...base, action: "bundle", rowId: r.id, title: null, why: `表の行 #${r.id} に束ねる`, ...(mismatch ? { problem: "pillar_mismatch" as const } : {}) };
    }
  }
  const same = open.filter((x) => titleHeadOf(x.title) === t.head && (x.parent_id == null || x.parent_id === parentId)).sort((x, y) => x.id - y.id)[0];
  if (same) return { ...base, action: "bundle", rowId: same.id, title: null, why: `題の頭が同じ行 #${same.id} に束ねる` };
  return { ...base, action: "new_child", rowId: null, title: `${t.head}（#1786 試験の輪が足した・${LOOP_KIND_JA[t.kind]}・柱${t.pillar}）`, why: t.row != null ? `表の行 #${t.row} が閉じている・同じ頭の行も無い＝柱の子を1行` : "同じ型の行が無い＝柱の子を1行" };
}

/** 束ねる時の一言（本文・お客様の言葉は持たない＝数と id だけ）。12/26 #1763: 最後に直す時の考えの id（loopThoughtsOf）を付ける（数の読み戻し loopNotesOf は最初の「: N回|件」だけを読む） */
export function loopNoteOf(b: LoopBundle, day: string): string {
  const cells = b.cells.length ? `・${b.source === "map_check" ? "穴×駅|分かれ道" : "土台×場面"}の上位 ${b.cells.slice(0, 3).map((c) => `${c.foundation ?? "-"}×${c.scene ?? "-"} ${c.n}`).join("／")}` : "";
  const th = loopThoughtsOf(b.type);
  return `[${day} 試験の輪 #1786 ${b.type}] ${LOOP_KIND_JA[LOOP_TYPES[b.type].kind]}・${b.why}: ${b.n}${b.source === "exam_miss" ? "回" : "件"}${b.ids.length ? `（${b.ids.join(",")}）` : ""}${cells}${th.length ? `・考え ${th.join(",")}` : ""}`;
}
/** 次の一手に足す（前の文は消さない・同じ日の同じ型の一言（頭の [日 試験の輪 #1786 型] が同じ）が既にあれば null＝朝に2回流しても1行） */
export function appendLoopNote(old: string | null | undefined, note: string): string | null {
  const prev = String(old ?? "");
  const head = note.startsWith("[") && note.includes("]") ? note.slice(0, note.indexOf("]") + 1) : "";
  if (!head || prev.split("\n").some((l) => l.trim().startsWith(head))) return null;
  return prev ? `${prev}\n${note}` : note;
}

/** ③ 済みの関所: 直しのスイッチの部品が、連携の4つで反映まで出たか */
export type DoneVerdict = "reflected" | "reflected_no_drop" | "not_reflected" | "unmeasured" | "not_held" | "no_part";
export const DONE_VERDICT_JA: Readonly<Record<DoneVerdict, string>> = {
  reflected: "反映まで出た", reflected_no_drop: "反映は出たが同じ問題の外れが減らない", not_reflected: "数えたが反映が出ない",
  unmeasured: "まだ数えられていない", not_held: "部品を持つ番が無い", no_part: "直しのスイッチが部品の表に無い（反映を数えられない）",
};
/** 部品の名に入ったスイッチ名（部品の表の名は「逆算の計画（APPLY_ROUTE_BACKPLAN）」の形・下線の無い AIX や RAG だけの語は数えない） */
export const partSwitchesOf = (name: string): string[] => [...new Set(name.match(/[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+/g) ?? [])];
export function fixDoneVerdict(switchName: string | null | undefined, parts: readonly PartRowLite[], sameProblems?: { before: number; after: number } | null): { verdict: DoneVerdict; keys: string[]; why: string } {
  const names = String(switchName ?? "").split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  const hit = parts.filter((p) => names.includes(p.key) || partSwitchesOf(p.name).some((x) => names.includes(x)));
  const keys = hit.map((p) => p.key);
  const out = (verdict: DoneVerdict, why: string) => ({ verdict, keys, why: `${DONE_VERDICT_JA[verdict]}${why ? `（${why}）` : ""}` });
  if (!names.length && sameProblems) {
    // スイッチの無い直し（試験の正解の作り直し・決めの届き 等）は同じ型の外れの数だけで見る（スイッチのある直しは部品の数が要る＝下）
    const sp = `同じ型の外れ ${sameProblems.before}→${sameProblems.after}`;
    return sameProblems.after < sameProblems.before ? out("reflected", sp) : out("not_reflected", sp);
  }
  if (!names.length || !hit.length) return out("no_part", names.join(",") || "スイッチ名なし");
  const held = hit.filter((p) => p.hold > 0);
  if (!held.length) return out("not_held", keys.join(","));
  const refl = held.filter((p) => p.reflected.ok > 0 || (p.pair?.toward ?? 0) > 0 || p.lift.verdict === "近づいた");
  if (refl.length) {
    const drop = !sameProblems || sameProblems.after < sameProblems.before;
    const sp = sameProblems ? `同じ問題の外れ ${sameProblems.before}→${sameProblems.after}` : "";
    return drop ? out("reflected", [refl.map((p) => p.key).join(","), sp].filter(Boolean).join("・")) : out("reflected_no_drop", sp);
  }
  const measured = held.some((p) => p.reflected.of > 0 || (p.pair?.of ?? 0) > 0 || p.lift.verdict === "遠のいた" || p.lift.verdict === "同じ");
  return measured ? out("not_reflected", held.map((p) => p.key).join(",")) : out("unmeasured", held.map((p) => p.key).join(","));
}
export const mayCloseFix = (v: DoneVerdict): boolean => v === "reflected";

/** 台帳の次の一手に足した輪の一言（loopNoteOf の形）を読み戻す（日・型・その時の数） */
export type LoopNoteLite = { day: string; type: LoopTypeKey; n: number };
const NOTE_RE = /^\[(\d{2}\/\d{2}|\d{4}-\d{2}-\d{2}) 試験の輪 #1786 ([a-z]\.[a-z_]+)\][^\n]*?: (\d+)(?:回|件)/;
export function loopNotesOf(nextStep: string | null | undefined): LoopNoteLite[] {
  const out: LoopNoteLite[] = [];
  for (const l of String(nextStep ?? "").split("\n")) {
    const m = l.trim().match(NOTE_RE);
    if (m && m[2] in LOOP_TYPES) out.push({ day: m[1], type: m[2] as LoopTypeKey, n: Number(m[3]) });
  }
  return out;
}
/** 輪が触った行の型（最初の一言の型・一言が無ければ題の頭が型の頭と同じ行＝輪が足した子）。触っていない行は null */
export function loopTypeOfRow(r: Pick<LedgerRowLite, "title" | "next_step">): LoopTypeKey | null {
  const notes = loopNotesOf(r.next_step);
  if (notes.length) return notes[0].type;
  const head = titleHeadOf(r.title);
  return (Object.keys(LOOP_TYPES) as LoopTypeKey[]).find((k) => LOOP_TYPES[k].head === head) ?? null;
}
/**
 * ③ 輪が触った行の済みの関所（純関数）。on・done の行だけ見る（直しが本番に出た後）。
 *   同じ型の外れ: その行の型の最初の一言の数 → 今朝の束の数（今朝その型の束が無ければ 0）
 */
export type RowDoneCheck = DoneCheck & { type: LoopTypeKey; why: string };
export function doneChecksOf(rows: readonly LedgerRowLite[], parts: readonly PartRowLite[], todayN: Readonly<Partial<Record<LoopTypeKey, number>>>): RowDoneCheck[] {
  const out: RowDoneCheck[] = [];
  for (const r of rows) {
    if (r.stage !== "on" && r.stage !== "done") continue;
    const type = loopTypeOfRow(r);
    if (!type) continue;
    const first = loopNotesOf(r.next_step).find((x) => x.type === type);
    const same = first ? { before: first.n, after: todayN[type] ?? 0 } : null;
    const v = fixDoneVerdict(r.switch_name, parts, same);
    out.push({ rowId: r.id, stage: r.stage, verdict: v.verdict, type, why: v.why });
  }
  return out;
}

/**
 * 03:51 統括役「連携の確かめでは、試験の読みに本番の段ごとの遅れ（中央値・p90）を足す選択を入れる（新しい行は作らない）」:
 *   本番の判断の記録 digest.itm（入口を始めた秒|材料を組み終えた秒|その時に入口の答えがあったか）→ 段ごとの中央値・p90 と間に合った割合。
 *   入口の統括へ渡す部品（via=intake）は、本番で入口の答えが間に合わない番では届かない＝試験の「届く」をそのまま本番の届きと読まない
 */
export const pctl = (xs: readonly number[], q: number): number | null => {
  const a = xs.filter((x) => Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round((a[lo] + (a[hi] - a[lo]) * (i - lo)) * 100) / 100;
};
export type Spread = { p50: number | null; p90: number | null };
// 2026-12-26 作業員W1（#1830・統括役「ブレインの材料には間に合わない・記録には届く 212/215 の言い直しもその通りで」）:
//   ready（材料を組み終えた時に入口の答えがあったか＝ブレインの材料に間に合ったか）と recorded（digest.ci＝入口の答えが判断の記録に入ったか）は別の数。
//   core:intake_reach:in_time は ci を数えていて「間に合った」と読める（#749 を 11/28 に 100% で閉じた）＝2つを並べて出し、取り違えないようにする
//   12/26 #1830 ③ から朝の in_time は ready で数え、ci の数は core:intake_reach:recorded（intakeReachCounts）
export type ItmStat = { n: number; start: Spread; mat: Spread; gap: Spread; ready: { ok: number; of: number }; recorded: { ok: number; of: number } | null };
/** itms と同じ並びで ci（その番の digest.ci があるか）を渡すと recorded も数える。並びの長さが違う・渡さない時は recorded=null（数えない） */
export function itmStatsOf(itms: ReadonlyArray<string | null | undefined>, ci: ReadonlyArray<boolean> | null = null): ItmStat {
  const st: number[] = [], me: number[] = [], gp: number[] = [];
  let ok = 0, of = 0, rec = 0;
  const withCi = !!ci && ci.length === itms.length;
  itms.forEach((raw, i) => {
    const [a, b, c] = String(raw ?? "").split("|");
    const m = b != null && b !== "" ? Number(b) : NaN;
    if (!Number.isFinite(m)) return;
    const s0 = a != null && a !== "" && a !== "-" ? Number(a) : NaN;
    me.push(m); of++; if (c === "1") ok++;
    if (withCi && ci![i] === true) rec++;
    if (Number.isFinite(s0)) { st.push(s0); gp.push(m - s0); }
  });
  const sp = (xs: number[]): Spread => ({ p50: pctl(xs, 0.5), p90: pctl(xs, 0.9) });
  return { n: of, start: sp(st), mat: sp(me), gap: sp(gp), ready: { ok, of }, recorded: withCi ? { ok: rec, of } : null };
}
/**
 * 2026-12-26 作業員W1（#1830 ③・統括役「core:intake_reach:in_time を itm の ready で数え直す。#749 に『誤って閉じた』と書きました」）:
 *   朝の数（scripts/self-improve.ts）の元。渡すのは入口を呼ぶ番だけ（申込以降と、最後の通がこちらの番を除いた判断）。
 *   inTime＝材料を組み終えた時（ブレインの呼び出しの直前）に入口の答えがあった番（digest.itm の3つ目が 1）／recorded＝判断の記録に入口の答えが入った番（digest.ci）／
 *   noItm＝itm の無い番（入口を流していない・形が違う）。分母はどれも渡した番の全部＝itm の無い番は間に合っていない側（前の in_time は recorded と同じ数え方だった）
 */
export type IntakeReachCounts = { n: number; inTime: number; recorded: number; noItm: number };
export function intakeReachCounts(rows: ReadonlyArray<{ itm?: unknown; ci?: unknown }>): IntakeReachCounts {
  let inTime = 0, recorded = 0, noItm = 0;
  for (const r of rows) {
    const p = typeof r.itm === "string" ? r.itm.split("|") : null;
    if (!p || p.length !== 3 || !Number.isFinite(Number(p[1])) || p[1] === "") noItm++;
    else if (p[2] === "1") inTime++;
    if (typeof r.ci === "string" && r.ci !== "") recorded++;
  }
  return { n: rows.length, inTime, recorded, noItm };
}
/** 朝の1行の句（in_time と recorded を並べる・取り違えない言い方） */
export function intakeReachCountsPhrase(c: IntakeReachCounts): string {
  const p = (a: number) => (c.n ? `${Math.round((a / c.n) * 100)}%` : "—");
  return `入口の読みがブレインの材料に間に合った ${p(c.inTime)}（${c.inTime}/${c.n}）・記録には届く ${p(c.recorded)}（${c.recorded}/${c.n}）${c.noItm ? `・時刻の記録なし ${c.noItm}` : ""}`;
}
/** ready と recorded の1句（朝の1行・注意の1行で同じ言い方） */
export function intakeReachPhrase(st: ItmStat): string {
  return `ブレインの材料に間に合った ${st.ready.ok}/${st.ready.of}${st.recorded ? `（記録には届く ${st.recorded.ok}/${st.recorded.of}）` : ""}`;
}
/** 試験で持った入口の部品のうち、本番では入口の答えが間に合わない番が多い物（間に合った割合が半分より下）。新しい行は作らない＝朝の1行と計画だけ */
export function intakeCaveatOf(parts: readonly PartRowLite[], st: ItmStat): { keys: string[]; rate: number; line: string } | null {
  if (!st.ready.of) return null;
  const rate = st.ready.ok / st.ready.of;
  const keys = parts.filter((p) => p.via === "intake" && p.hold > 0).map((p) => p.key);
  if (!keys.length || rate >= 0.5) return null;
  const f = (x: number | null) => (x == null ? "-" : x.toFixed(1));
  return { keys, rate, line: `本番の段ごとの遅れ（${st.n}番）: 入口の始まり 中央値 ${f(st.start.p50)}秒・p90 ${f(st.start.p90)}秒／材料の組み終わり ${f(st.mat.p50)}秒・${f(st.mat.p90)}秒＝入口の答えは${intakeReachPhrase(st)}。入口へ渡す部品 ${keys.length}（${keys.slice(0, 5).join(",")}）は試験で持っても、本番ではブレインの材料に間に合わない番が多い（書き手・最後の点検・記録には届く）` };
}

/** ④ 毎朝の数（quality_daily exam_loop:*） */
export type DoneCheck = { rowId: number; stage: string; verdict: DoneVerdict };
export type LoopMetrics = { found: number; placed: number; bundled: number; newChild: number; ask: number; unplaced: number; problems: number; reflected: number; doneChecked: number; doneNoReflect: number; stalled: number };
export function loopMetrics(placements: readonly LoopPlacement[], unplaced: readonly LoopUnplaced[], done: readonly DoneCheck[]): LoopMetrics {
  const ok = placements.filter((p) => !p.problem);
  const doneNoReflect = done.filter((d) => d.stage === "done" && !mayCloseFix(d.verdict)).length;
  const problems = placements.length - ok.length;
  return {
    found: placements.length + unplaced.length,
    placed: ok.length,
    bundled: ok.filter((p) => p.action === "bundle").length,
    newChild: ok.filter((p) => p.action === "new_child").length,
    ask: ok.filter((p) => p.action === "ask").length,
    unplaced: unplaced.length, problems,
    reflected: done.filter((d) => mayCloseFix(d.verdict)).length,
    doneChecked: done.length, doneNoReflect,
    stalled: unplaced.length + problems + doneNoReflect,
  };
}
export function loopMorningLine(m: LoopMetrics, byKind: Readonly<Partial<Record<LoopKind, number>>>): string {
  const kinds = LOOP_KINDS.map((k) => `${LOOP_KIND_JA[k]} ${byKind[k] ?? 0}`).join("・");
  return `- 試験の輪（#1786）: 見つけた型 ${m.found}（${kinds}）・柱へ入れた ${m.placed}（束ねた ${m.bundled}・新しい子 ${m.newChild}・聞く候補 ${m.ask}）・反映まで出た ${m.reflected}/${m.doneChecked}・止まった ${m.stalled}（4つに入らない ${m.unplaced}・柱の食い違い ${m.problems}・反映が出ないのに済み ${m.doneNoReflect}）`;
}
/** ⑤ 流れの点検の1行の案（見つけたのに柱へ入らない・反映が出ないのに済み が 0 なら緑） */
export function loopFlowCheck(m: LoopMetrics): { key: string; ok: boolean; line: string } {
  const bad = m.unplaced + m.problems + m.doneNoReflect;
  return { key: "exam_loop_closed", ok: bad === 0, line: bad === 0 ? "試験の輪: 見つけた型は全部柱へ・済みの行は全部反映まで出た" : `試験の輪: 柱へ入らない ${m.unplaced + m.problems}・反映が出ないのに済み ${m.doneNoReflect}` };
}
/** quality_daily の行（day・metric・scope・value・n・detail・source） */
export function loopQualityRows(m: LoopMetrics, byKind: Readonly<Partial<Record<LoopKind, number>>>, day: string, source: string): Array<Record<string, unknown>> {
  const row = (metric: string, value: number, detail?: Record<string, unknown>) => ({ day, metric: `exam_loop:${metric}`, scope: "all", value, n: m.found, ...(detail ? { detail } : {}), source });
  return [
    row("found", m.found, { byKind }),
    row("placed", m.placed, { bundled: m.bundled, newChild: m.newChild, ask: m.ask }),
    row("bundled", m.bundled),
    row("reflected", m.reflected, { doneChecked: m.doneChecked }),
    row("stalled", m.stalled, { unplaced: m.unplaced, problems: m.problems, doneNoReflect: m.doneNoReflect }),
  ];
}
