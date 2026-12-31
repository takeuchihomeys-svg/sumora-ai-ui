// app/lib/__tests__/strategy-table.test.ts — 作戦の表の正本の形の試験（台帳 #1681 段1・2026-12-25 作業員W1・純関数・DB/LLM なし）
// 実行: npx tsx app/lib/__tests__/strategy-table.test.ts（リポジトリの根から）
// 見る物: 形（手／分かれ道／合流・どの葉も合流に着く・駅ごとに進める葉と待つ葉）・AIX とピッカーの値が AIX の一覧に在る・地図の駅と分かれ道の次の一手が葉にある・
//   駅の中の状態が全部葉に振り分けてある・入れ物の名がコードに実在する・守りの型が spec に在る・作ったまま off の割り当ての赤・当て方・悪い表を止める自己点検
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  STRATEGY_LEAVES, STRATEGIES, STRATEGY_STATIONS, STRATEGY_CONTAINERS, STRATEGY_SUBSTATE_LEAF, STRATEGY_BUILT_OFF, STRATEGY_BUILT_OFF_EXCLUDED,
  STRATEGY_GUARD_EXAM_TYPES, STRATEGY_CHAIN, STRATEGY_MEASURE, STRATEGY_READERS, STRATEGY_READER_JA, STRATEGY_LINKS, strategyChainReaders, staleReaderNamesOf,
  type StrategyChainStep,
  checkStrategyTable, checkStrategyCompanions, matchStrategyLeaf, strategyHoleOf, leavesAt, strategyPathToJoin, leafDefaultPick, strategyLeaf, leafFirstActs,
  builtOffUnassigned, type StrategyLeaf, type StrategyAixIndex, type BuiltOffRow, type Strategy, type StrategyMove,
} from "../strategy-table";
import { AIX_CATALOG, MAIN_PICKER_FIELD } from "../aix-catalog";
import { STAGED_SWITCHES } from "../switch-stage";
import { MAIN_ROUTE, ROUTE_NODES, ROUTE_BRANCHES, type RouteBranchId } from "../apply-route-map";
import { SUBSTATES } from "../apply-route-substate";
import { SINK_JA } from "../linkage-gap-matrix";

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
  // 受け取る側の名前とたどり（台帳 #1695 の正本・統括役 12/25 2時）: 形は一本道の中に分かれ道1つ（writer／aix2）＝一列に並べない
  const replyPath = strategyChainReaders("reply").join(">");
  const aixPath = strategyChainReaders("aix").join(">");
  t("返信の1手のたどり brain→aix_button→aix_picker→compose→writer→final→handoff→shadow→exam→second_takeuchi",
    replyPath === "brain>aix_button>aix_picker>compose>writer>final>handoff>shadow>exam>second_takeuchi", replyPath);
  t("AIX の1手のたどりは writer の所が aix2（ほかは同じ順）", aixPath === replyPath.replace(">writer>", ">aix2>"), aixPath);
  t("分かれ道は1つで腕は返信=writer・AIX=aix2（一方の道に他方は出ない）",
    STRATEGY_CHAIN.filter((s) => typeof s !== "string").length === 1 && !replyPath.includes("aix2") && !aixPath.includes("writer"));
  t("分かれ道を開くと両方の腕が出る（10段＋1）", strategyChainReaders().length === 11 && strategyChainReaders().includes("writer") && strategyChainReaders().includes("aix2"));
  t("受け取る側は14（Sink 13＋strategy）・重なりなし", STRATEGY_READERS.length === 14 && new Set(STRATEGY_READERS).size === 14);
  const readerSet = new Set<string>(STRATEGY_READERS);
  t("linkage-gap-matrix の Sink の名前は全部 受け取る側にある（W2 が Sink を広げても揃う）", Object.keys(SINK_JA).every((k) => readerSet.has(k)), Object.keys(SINK_JA).filter((k) => !readerSet.has(k)));
  t("受け取る側の日本語は全部ある", STRATEGY_READERS.every((r) => !!STRATEGY_READER_JA[r]?.trim()));
  t("古い仮の名前（aix・conductor）が残っていない", !readerSet.has("aix") && !readerSet.has("conductor") && staleReaderNamesOf(STRATEGY_BUILT_OFF.map((b) => b.role)).length === 0,
    staleReaderNamesOf(STRATEGY_BUILT_OFF.map((b) => b.role)));
  t("たどりの受け取る側は全部つなぎ（STRATEGY_LINKS）がある", strategyChainReaders().every((r) => STRATEGY_LINKS.some((l) => l.reader === r)),
    strategyChainReaders().filter((r) => !STRATEGY_LINKS.some((l) => l.reader === r)));
  t("正本を受け取る側 strategy のつなぎは段1（決定論の数え）", STRATEGY_LINKS.some((l) => l.reader === "strategy" && l.stage === "段1"));
  // 悪い入力を止める自己点検: 古い名前の役・分かれ道を一列に並べたたどり
  t("自己点検: 役の文の古い名前を拾う", staleReaderNamesOf(["AIX の文へ（読み手 aix・writer）", "入口へ（読み手 conductor）", "（読み手 aix2）"]).join(",") === "aix,conductor");
  const flatChain: StrategyChainStep[] = ["brain", "writer", "aix2", "final"];
  t("自己点検: 分かれ道を一列にしたたどりは返信の道に aix2 が出る（＝形の誤りが見える）", strategyChainReaders("reply", flatChain).includes("aix2"));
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
  // 2026-12-26 作業員W2: 12/25 の30件＋12/26 の #1764（バックデータの表）＋#745（逆算の計画の土台）−built_off でなくなった外す2件（#1400 on・#1587 done）＝30
  // 2026-12-26 統括役: ＋#1445（物件検索の駅・言葉の学び＝外す・改善の流れの点検の赤）＝31
  // 2026-12-27 作業員W1: ＋#1759（地図のブレイン・44aef8a01 の4つ・改善の流れの点検の赤）＝32
  // 2026-12-27 作業員W2（統括役 12/27 の見回り）: −#1764（台帳の段が todo に戻った＝#1400 と同じく割り当てを外した）＋#1665（返信の読み違いの物差し＝外す）＝31
  // 2026-12-27 統括役（合流 e0cbfb262＋1ada6eb15）: 両方を重ねて 31−1（#1764）＋1（#1665）＋1（#1759）＝32
  // 2026-12-29 統括役（改善の流れの点検 15:42 の赤）: −#330（PICKUP_FOCUS_ONE が 12/28 に all＝台帳 on）＋地図の5つ（#1890・#1971・#2003・#2038・#2055）＋物件検索の2つ（#2022・#2024＝外す）＝38
  t("作ったまま off は 12/25 の30件・#745・#1445・#1665・12/27 の #1759・12/29 の7つを全部、割り当てか外すにした（built_off でなくなった #330・#1400・#1587・#1764 は表から消した）",
    STRATEGY_BUILT_OFF.length + STRATEGY_BUILT_OFF_EXCLUDED.length === 38 && STRATEGY_BUILT_OFF.some((b) => b.id === 745) && STRATEGY_BUILT_OFF.some((b) => b.id === 1759) && !STRATEGY_BUILT_OFF_EXCLUDED.some((e) => e.id === 1400 || e.id === 1587)
      && ![...STRATEGY_BUILT_OFF, ...STRATEGY_BUILT_OFF_EXCLUDED].some((x) => x.id === 1764 || x.id === 330) && STRATEGY_BUILT_OFF_EXCLUDED.some((e) => e.id === 1665)
      && [1890, 1971, 2003, 2038, 2055].every((id) => STRATEGY_BUILT_OFF.some((b) => b.id === id)) && [2022, 2024].every((id) => STRATEGY_BUILT_OFF_EXCLUDED.some((e) => e.id === id)));
  // 2026-12-29 統括役: 1つの id は1行（割り当てと外すの両方・2回は赤）・名前のある sw は段の名簿に在る（打ち間違いの名前で割り当てた気にならない）
  { const ids = [...STRATEGY_BUILT_OFF.map((b) => b.id), ...STRATEGY_BUILT_OFF_EXCLUDED.map((e) => e.id)];
    const named = [...STRATEGY_BUILT_OFF.map((b) => b.sw), ...STRATEGY_BUILT_OFF_EXCLUDED.map((e) => e.sw)].filter((s) => s !== "");
    const unknownSw = named.filter((n) => !STAGED_SWITCHES.some((s) => s.name === n) && !/^(PREF_MAP_|REPLY_MATCH_|BACKPLAN_)/.test(n));
    t("1つの id は割り当てか外すのどちらか1行だけ", new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i));
    t("12/29 の7つの sw は段の名簿に在って既定 off（sw が空の2つは役にスイッチ無しと書く）",
      ["NEAR_MAP_KEY", "PROPERTY_STAGE_LINE", "MAP_TREE_ROUTES_LINE", "SITE_STATION_ALIAS_LEARN", "SECOND_PREF_CHILD"].every((n) => STAGED_SWITCHES.find((s) => s.name === n)?.defaultStage.kind === "off")
        && [2038, 2055].every((id) => { const b = STRATEGY_BUILT_OFF.find((x) => x.id === id); return b?.sw === "" && /スイッチ無し/.test(b.role); }), unknownSw);
    t("sw が空の割り当ては役に「スイッチ無し」と書いた物だけ（名前の書き忘れを通さない）", STRATEGY_BUILT_OFF.filter((b) => b.sw === "").every((b) => /スイッチ無し/.test(b.role)) && !/スイッチ無し/.test("地図の次の一手の入れ物")); }
  // 2026-12-27 作業員W1（#1759）: 1つの id に4つのスイッチ＝sw は作戦の表の1行・残り3つは役に。名前だけでなく、4つとも段の名簿に在って既定 off（作ったまま off の行の前提）を見る
  { const b1759 = STRATEGY_BUILT_OFF.find((b) => b.id === 1759);
    const four = ["STRATEGY_TABLE_LINE", "ROUTE_ARMS_LINE", "SCENE_TREE_LINE", "CONDITION_MAP_LINE"];
    const offOf = (n: string) => STAGED_SWITCHES.find((s) => s.name === n)?.defaultStage.kind === "off";
    t("#1759 は地図のブレインの4つ（sw＝作戦の表の1行・残り3つは役・葉は全部・読み手はブレイン）",
      b1759?.sw === "STRATEGY_TABLE_LINE" && b1759.leaves === "all" && four.slice(1).every((n) => b1759.role.includes(n)) && /読み手 brain/.test(b1759.role), b1759);
    t("#1759 の4つのスイッチは段の名簿に在って既定 off", four.every(offOf), four.map((n) => `${n}:${offOf(n)}`));
    t("#1759 の4つのスイッチは他の作ったまま off の行の sw に無い（同じスイッチを2行に書かない）", STRATEGY_BUILT_OFF.filter((b) => four.includes(b.sw)).length === 1); }
  { const b745 = STRATEGY_BUILT_OFF.find((b) => b.id === 745), b873 = STRATEGY_BUILT_OFF.find((b) => b.id === 873);
    t("#745 は書き手への1行のスイッチ（材料の APPLY_ROUTE_BACKPLAN は #873 の行だけ＝同じスイッチを2行に書かない）", b745?.sw === "BACKPLAN_TO_WRITER" && b873?.sw === "APPLY_ROUTE_BACKPLAN" && STRATEGY_BUILT_OFF.filter((b) => b.sw === "APPLY_ROUTE_BACKPLAN").length === 1); }
  // 2026-12-27 作業員W2: スイッチの無い外す行（sw が空）は、記録だけの物差しだけ（#1665 返信の読み違いの物差し）。地図の物を sw 空で外す抜け道にしない
  // 2026-12-29 統括役: 物件検索の名前に SITE_STATION_（駅の札の読み替えの表 #2022）・SECOND_PREF_（第二・第三希望の行 #2024）を足した。物件検索の外す行は訳に「物件検索」も要る
  const excludedOk = (e: { sw: string; why: string }) => (/^PREF_MAP_|^EXAM_|^REPLY_MATCH/.test(e.sw)) || (/^AREA_MODE|^STATION_MAP_|^SITE_STATION_|^SECOND_PREF_/.test(e.sw) && /物件検索/.test(e.why))
    || (e.sw === "" && /物差し/.test(e.why) && /記録だけ/.test(e.why) && /地図ではない/.test(e.why));
  t("外したのは地図でない物だけ（好みの地図・物件検索・試験・返信の一致・スイッチの無い記録だけの物差し）", STRATEGY_BUILT_OFF_EXCLUDED.every(excludedOk), STRATEGY_BUILT_OFF_EXCLUDED.filter((e) => !excludedOk(e)));
  t("自己点検: sw が空でも訳に物差し・記録だけが無い外す行・物件検索の名前でも訳に物件検索が無い外す行は通さない（同じ式に悪い行を当てる）",
    ![{ id: 1, sw: "", why: "地図ではない" }, { id: 2, sw: "", why: "物差し（記録だけ）" }, { id: 3, sw: "SECOND_PREF_X", why: "地図の材料" }, { id: 4, sw: "ROUTE_X_LINE", why: "物件検索" }].some(excludedOk)
      && [{ id: 5, sw: "SITE_STATION_ALIAS_LEARN", why: "物件検索の表" }].every(excludedOk));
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
