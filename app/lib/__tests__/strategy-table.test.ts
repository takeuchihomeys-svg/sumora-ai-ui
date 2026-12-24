// app/lib/__tests__/strategy-table.test.ts — 作戦の表の正本の形の試験（台帳 #1681 段1・2026-12-25 作業員W1・純関数・DB/LLM なし）
// 実行: npx tsx app/lib/__tests__/strategy-table.test.ts（リポジトリの根から）
// 見る物: 形（手／分かれ道／合流・どの葉も合流に着く・駅ごとに進める葉と待つ葉）・AIX とピッカーの値が AIX の一覧に在る・地図の駅と分かれ道の次の一手が葉にある・
//   駅の中の状態が全部葉に振り分けてある・入れ物の名がコードに実在する・守りの型が spec に在る・作ったまま off の割り当ての赤・当て方・悪い表を止める自己点検
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  STRATEGY_LEAVES, STRATEGIES, STRATEGY_STATIONS, STRATEGY_CONTAINERS, STRATEGY_SUBSTATE_LEAF, STRATEGY_BUILT_OFF, STRATEGY_BUILT_OFF_EXCLUDED,
  STRATEGY_GUARD_EXAM_TYPES, STRATEGY_CHAIN, STRATEGY_MEASURE,
  checkStrategyTable, checkStrategyCompanions, matchStrategyLeaf, strategyHoleOf, leavesAt, strategyPathToJoin, leafDefaultPick, strategyLeaf, leafFirstActs,
  builtOffUnassigned, type StrategyLeaf, type StrategyAixIndex, type BuiltOffRow, type Strategy, type StrategyMove,
} from "../strategy-table";
import { AIX_CATALOG, MAIN_PICKER_FIELD } from "../aix-catalog";
import { MAIN_ROUTE, ROUTE_NODES, ROUTE_BRANCHES, type RouteBranchId } from "../apply-route-map";
import { SUBSTATES } from "../apply-route-substate";

let ok = 0;
let ng = 0;
const t = (name: string, cond: boolean, info?: unknown) => {
  if (cond) ok++;
  else { ng++; console.error(`NG ${name}`, info === undefined ? "" : JSON.stringify(info)); }
};
const aixOf = (ms: readonly StrategyMove[]) => ms.filter((m): m is Extract<StrategyMove, { kind: "aix" }> => m.kind === "aix").map((m) => m.aix);
const leafAix = (l: StrategyLeaf) => new Set(aixOf([...l.moves, ...(l.alt ?? [])]));

// ── AIX の一覧（aix-catalog から） ──
const aixIndex: StrategyAixIndex = {
  types: new Set(AIX_CATALOG.map((e) => e.aixType)),
  keys: new Set(AIX_CATALOG.filter((e) => e.picker).map((e) => e.key)),
  withPicker: new Set(Object.keys(MAIN_PICKER_FIELD).filter((ty) => AIX_CATALOG.some((e) => e.aixType === ty && e.picker))),
};

// ── 1. 正本の形 ──
{
  const errs = checkStrategyTable(STRATEGY_LEAVES, STRATEGIES, aixIndex);
  t("正本の形の点検が空（AIX の一覧つき）", errs.length === 0, errs.slice(0, 12));
  const errs2 = checkStrategyCompanions();
  t("振り分け・割り当て・つなぎの点検が空", errs2.length === 0, errs2.slice(0, 12));
  t("進める葉も待つ葉もある", STRATEGY_LEAVES.some((l) => l.push === "進める") && STRATEGY_LEAVES.some((l) => l.push === "待つ"));
  t("葉は 30 以上（作戦9つ・合流1つ）", STRATEGY_LEAVES.length >= 30 && Object.keys(STRATEGIES).length === 9, STRATEGY_LEAVES.length);
  t("主の物差しは N 日以内・10件未満は順位なし", STRATEGY_MEASURE.days === 7 && STRATEGY_MEASURE.minRankN === 10);
  t("読み手のたどりは7つ（ブレイン→…→試験）", STRATEGY_CHAIN.length === 7 && STRATEGY_CHAIN[0] === "brain" && STRATEGY_CHAIN[6] === "exam");
}

// ── 2. 地図とそろう ──
{
  const expect = MAIN_ROUTE.filter((n) => n !== "applying" && n !== "won");
  t("葉の駅は地図の本線から申込以降を除いた物（同じ順）", JSON.stringify(expect) === JSON.stringify(STRATEGY_STATIONS), { expect, STRATEGY_STATIONS });
  for (const st of STRATEGY_STATIONS) {
    const have = new Set(STRATEGY_LEAVES.filter((l) => l.stations.includes(st)).flatMap((l) => [...leafAix(l)]));
    for (const a of ROUTE_NODES[st].next.aix) t(`駅 ${st} の地図の次の一手 ${a} が、その駅の葉の手にある`, have.has(a));
  }
  for (const b of Object.keys(ROUTE_BRANCHES) as RouteBranchId[]) {
    const here = STRATEGY_LEAVES.filter((l) => (l.branches ?? []).includes(b));
    t(`地図の分かれ道 ${b} から入る葉がある`, here.length > 0);
    const have = new Set(here.flatMap((l) => [...leafAix(l)]));
    for (const a of ROUTE_BRANCHES[b].next.aix) t(`分かれ道 ${b} の次の一手 ${a} が、その分かれ道の葉の手にある`, have.has(a));
    // 12/25 読み出しの穴から: 手の2つ目以降にあるだけでは、その番の一手として選べない（先頭か別の形に要る）
    const first = new Set(here.flatMap((l) => leafFirstActs(l)));
    for (const a of ROUTE_BRANCHES[b].next.aix) t(`分かれ道 ${b} の次の一手 ${a} を、その分かれ道でこの番の一手に選べる`, first.has(`aix:${a}`));
  }
  for (const st of STRATEGY_STATIONS) {
    const first = new Set(STRATEGY_LEAVES.filter((l) => l.stations.includes(st)).flatMap((l) => leafFirstActs(l)));
    for (const a of ROUTE_NODES[st].next.aix) t(`駅 ${st} の地図の次の一手 ${a} を、その駅でこの番の一手に選べる`, first.has(`aix:${a}`));
  }
  for (const l of STRATEGY_LEAVES) {
    const p = strategyPathToJoin(l.id);
    t(`${l.id} から次の手だけで合流まで道がある（逆算の計画の元）`, !!p && p[0] === l.id && p[p.length - 1] === "join_apply", p);
  }
}

// ── 3. 振り分け・割り当ての中身 ──
{
  const subIds = SUBSTATES.map((s) => s.id).sort();
  t("駅の中の状態は全部葉に振り分けた（SUBSTATES と同じ名）", JSON.stringify(subIds) === JSON.stringify(Object.keys(STRATEGY_SUBSTATE_LEAF).sort()), subIds);
  const root = process.cwd();
  for (const c of STRATEGY_CONTAINERS) {
    const p = join(root, c.file);
    const has = existsSync(p);
    t(`入れ物「${c.name}」のファイル ${c.file} がある`, has);
    if (has) t(`入れ物「${c.name}」の名 ${c.symbol} がコードにある`, readFileSync(p, "utf8").includes(c.symbol));
  }
  const specPath = join(root, "scripts", "brain-exam", "spec.json");
  t("試験の spec がある（守りの型を読む）", existsSync(specPath));
  if (existsSync(specPath)) {
    const spec = JSON.parse(readFileSync(specPath, "utf8")) as { type?: string }[];
    for (const ty of STRATEGY_GUARD_EXAM_TYPES) t(`守りの型「${ty}」が spec にある`, spec.some((p) => p.type === ty));
  }
  t("作ったまま off は 12/25 の30件を全部、割り当てか外すにした", STRATEGY_BUILT_OFF.length + STRATEGY_BUILT_OFF_EXCLUDED.length === 30);
  t("外したのは地図でない物だけ（好みの地図・物件検索・試験・返信の一致）", STRATEGY_BUILT_OFF_EXCLUDED.every((e) => /^PREF_MAP_|^AREA_MODE|^EXAM_|^REPLY_MATCH/.test(e.sw)));
  const rows: BuiltOffRow[] = [
    { id: 617, stage: "built_off", switch_name: "APPLY_ROUTE_NEXT_BY_TURN", area: "ブレイン", title: "地図の次の一手" },
    { id: 99001, stage: "built_off", switch_name: "SOME_ROUTE_LINE", area: null, title: "x" },
    { id: 99002, stage: "built_off", switch_name: "SOME_LINE", area: null, title: "駅の新しい1行" },
    { id: 99003, stage: "done", switch_name: "SOME_ROUTE_DONE", area: "地図", title: "地図" },
    { id: 99004, stage: "built_off", switch_name: "OTHER", area: "文", title: "関係ない" },
    { id: 1231, stage: "built_off", switch_name: "PREF_MAP_RANK", area: null, title: "好みの地図" },
    { id: 99005, stage: "built_off", switch_name: null, area: "申込までの地図", title: null },
  ];
  const un = builtOffUnassigned(rows).map((r) => r.id);
  t("条件に当たって割り当ても外す訳も無い行だけが赤", JSON.stringify(un) === JSON.stringify([99001, 99002, 99005]), un);
}

// ── 4. 当て方（合成の番） ──
{
  const m = (station: string | null, branch: string | null, signals: string[], act: string) => matchStrategyLeaf({ station, branch, signals, act })?.leaf.id ?? null;
  t("見積の駅で費用を気にする答え→見積の後の答え", m("estimate", null, ["費用を気にする"], "reply:answer") === "ec_answer");
  t("見積の駅で合図の無い答え→答えて待つ", m("estimate", null, ["その他"], "reply:answer") === "aw_answer");
  t("ヒアリングの約束→探す約束", m("hearing", null, [], "reply:promise") === "pc_promise");
  t("持ち込みの分かれ道の約束→確認の約束（分かれ道が強い）", m("proposing", "brought_property", [], "reply:promise") === "cr_promise");
  t("音信不通の分かれ道の追客→返事が止まった（合図が無くても分かれ道で入る）", m(null, "silent", [], "aix:followup_revive") === "kr_silent");
  t("提案の駅で返事が止まった合図の追客→返事が止まった", m("proposing", null, ["返事が止まった"], "aix:followup_revive") === "kr_silent");
  t("提案の駅で合図の無い追客は入らない", m("proposing", null, ["その他"], "aix:followup_revive") === null);
  t("部屋を見たい合図の内覧の誘い→見たい人は内覧へ", m("proposing", null, ["部屋を見たい"], "reply:invite_viewing") === "wv_invite");
  t("合図の無い内覧の誘い→こちらから内覧へ", m("estimate", null, ["その他"], "reply:invite_viewing") === "va_invite");
  t("番手のご案内の申込へ→番手で抑える", m("proposing", "rank_offered", [], "aix:application_push") === "hf_rank");
  t("番手のご案内で代わりの1件を先に→番手で抑える（別の形）", m("interested", "rank_offered", ["費用を気にする"], "aix:property_recommendation") === "hf_rank");
  t("見積の駅で内覧日調整を先に押す→こちらから内覧へ（地図の見積の次）", m("estimate", null, ["その他"], "aix:viewing_invite") === "va_invite");
  t("条件の言い直しで物件を送る→物件を送る（分かれ道 条件変更の次）", m("viewing_arrange", "condition_change", [], "aix:property_send") === "pc_send");
  t("条件の言い直しの約束→新しい条件で探す約束", m("proposing", "condition_change", [], "reply:promise") === "rh_change");
  const h = (station: string | null, branch: string | null, signals: string[], act: string | null) => strategyHoleOf({ station, branch, signals, act });
  t("穴: 合図が合わない", h("proposing", null, ["その他"], "aix:followup_revive") === "signal_mismatch");
  t("穴: 駅に一手が無い", h("inquiry", null, [], "aix:meeting_place") === "move_not_in_table");
  t("穴: 駅も分かれ道も無い", h(null, null, [], "reply:answer") === "no_station");
  t("穴: 申込以降の駅に葉は無い", h("applying", null, [], "reply:answer") === "no_leaf_at_station");
  t("穴: 一手が読めない", h("estimate", null, [], "aix:unknown") === "no_act" && h("estimate", null, [], null) === "no_act");
  t("入る番は穴でない", h("estimate", null, ["費用を気にする"], "reply:answer") === null);
  const at = leavesAt({ station: "estimate", branch: null, signals: ["その他"] });
  t("見積の駅の候補に進める葉と待つ葉の両方", at.some((l) => l.push === "進める") && at.some((l) => l.push === "待つ"), at.map((l) => l.id));
  const pc = strategyLeaf("pc_recommend");
  const cr = strategyLeaf("cr_result");
  t("葉だけで決まる既定のピッカー（送った中から1件）", !!pc && leafDefaultPick(pc, "property_recommendation") === "継続ピックアップ");
  t("既定が無い葉はおすすめを付けない（確かめた結果）", !!cr && leafDefaultPick(cr, "property_check_result") === null);
}

// ── 5. 悪い表を止める（自己点検） ──
{
  const S: Record<string, Strategy> = { answer_wait: { id: "answer_wait", name: "x", seed: "x", goal: "x", first: "a", kb: [] } };
  const base = (o: Partial<StrategyLeaf> & { id: string }): StrategyLeaf => ({
    strategy: "answer_wait", kind: "step", label: "x", stations: ["inquiry"], signals: ["*"], mode: "wait", push: "待つ", why: "x",
    moves: [{ kind: "reply", close: "answer", label: "x" }], say: "x", next: ["j"], switchOn: [], waitOn: [], kb: [], ...o,
  });
  const J = base({ id: "j", kind: "join", mode: "advance", push: "進める", next: [] });
  const has = (errs: string[], part: string) => errs.some((e) => e.includes(part));
  t("自己点検: 合流が無い", has(checkStrategyTable([base({ id: "a", next: ["a"] })], S), "合流（join）は1つだけ"));
  t("自己点検: 駅に進める葉だけ（凍結の訳）", has(checkStrategyTable([base({ id: "a", mode: "advance", push: "進める" }), J], S), "駅 inquiry に待つ葉が無い"));
  t("自己点検: 考え方が待つなのに進める", has(checkStrategyTable([base({ id: "a", push: "進める" }), J], S), "考え方が待つなのに"));
  t("自己点検: 行き止まりの手", has(checkStrategyTable([base({ id: "a", next: [] }), J], S), "次の手が無い"));
  t("自己点検: 合流に着かない", has(checkStrategyTable([base({ id: "a", next: ["b"] }), base({ id: "b", next: ["a"] }), J], S), "合流（j）に着かない"));
  t("自己点検: 言い方に金額", has(checkStrategyTable([base({ id: "a", say: "5万円お得です" }), J], S), "金額・日付"));
  const sendMove: StrategyMove = { kind: "aix", aix: "property_send", label: "x" };
  t("自己点検: 主のピッカーがあるのに選びが無い", has(checkStrategyTable([base({ id: "a", moves: [sendMove] }), J], S, aixIndex), "主のピッカーがあるのに"));
  t("自己点検: AIX の一覧に無いピッカーの値", has(checkStrategyTable([base({ id: "a", moves: [sendMove], pick: { property_send: [{ value: "bogus_mode", when: "x" }] } }), J], S, aixIndex), "が AIX の一覧に無い"));
  t("自己点検: 葉の手に無い AIX の選び", has(checkStrategyTable([base({ id: "a", pick: { estimate_sheet: [{ value: "single", when: "x" }] } }), J], S), "葉の手に無い AIX"));
  t("自己点検: 既定が2つ", has(checkStrategyTable([base({ id: "a", moves: [sendMove], pick: { property_send: [{ value: "normal", when: "x", default: true }, { value: "widen", when: "y", default: true }] } }), J], S), "既定が2つ以上"));
  t("自己点検: 同じ作戦へ替える", has(checkStrategyTable([base({ id: "a", switchOn: [{ when: ["遠方"], why: "x", to: "b" }] }), base({ id: "b" }), J], S), "同じ作戦の手"));
  t("自己点検: 待つ合図の先が待つ葉でない", has(checkStrategyTable([base({ id: "a", waitOn: [{ when: ["家族と相談"], why: "x", to: "b" }] }), base({ id: "b", mode: "advance", push: "進める" }), J], S), "待つ考え方の葉ではない"));
  const noJoin = STRATEGY_LEAVES.filter((l) => l.id !== "join_apply");
  t("自己点検: 振り分けが実在しない葉を指す", has(checkStrategyCompanions(noJoin), "の葉 join_apply が実在しない"));
}

console.log(`strategy-table: ${ok} ok / ${ng} ng`);
if (ng) process.exit(1);
