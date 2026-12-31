// app/lib/__tests__/apply-route-substate.test.ts — 地図の2段目（細かい状態）・この番の目的と仕込み（turn_aims）・受け渡し
//   実行: npx tsx app/lib/__tests__/apply-route-substate.test.ts
import { readFileSync } from "node:fs";
import { SUBSTATES, substatesFor, buildSubstateBrainText, substateBrainTextIfEnabled, applyRouteSubstateOn, SUBSTATE_SKIP_MOVE_IN_RE, SUBSTATE_TABLE_ONLY, SUBSTATE_BY_SCENE, sceneSubstateOf, SUBSTATE_SCENE, substateSceneOf } from "../apply-route-substate";
import { REPLY_SCENE_JA } from "../reply-scene";
import { STRATEGY_LEAVES, STRATEGY_SUBSTATE_LEAF } from "../strategy-table";
import { PLANT_NOT_PROMISE_RE, turnAimsOn, normalizeTurnAims, BRAIN_TURN_AIMS_RULES, BRAIN_TURN_AIMS_FIELD, turnAimsDigest } from "../brain-turn-aims";
import { buildHandoff, handoffNote } from "../conductor-handoff";
import { ROUTE_NODES, ROUTE_BRANCHES } from "../apply-route-map";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error(`NG ${name}`); } };

// 表
t("状態の置き場は今の地図の駅か分かれ道", SUBSTATES.every((s) => s.at in ROUTE_NODES || s.at in ROUTE_BRANCHES));
t("深さの数は通数と合う", SUBSTATES.every((s) => s.depthCount[0] + s.depthCount[1] + s.depthCount[2] === s.n));
t("例が少ない印（n<4）", SUBSTATES.every((s) => (s.n < 4) === !!s.few));
t("id は重ならない", new Set(SUBSTATES.map((s) => s.id)).size === SUBSTATES.length);
// 候補
t("内覧調整の駅は日時・内見できない・内覧なしの3つ", substatesFor({ node: "viewing_arrange", branch: null }).map((s) => s.id).join(",") === "viewing_dates,viewing_cannot,viewing_no_view_doubt");
t("分かれ道（検討）も拾う", substatesFor({ node: "proposing", branch: "considering" }).some((s) => s.id === "proposing_considering"));
t("位置が無ければ空", substatesFor(null).length === 0 && buildSubstateBrainText({ node: null, branch: null }) === "");
const txt = buildSubstateBrainText({ node: "viewing_arrange", branch: null });
t("材料の文: 目的・中期・先読み・仕込み・道は決めない", ["目的=", "中期=", "先読み=", "仕込み=", "道（返信か AIX か）はこの表で決めない"].every((w) => txt.includes(w)) && txt.length <= 900);
// 既定 off
t("既定 off は1字も足さない", !applyRouteSubstateOn({}) && substateBrainTextIfEnabled({ node: "viewing_arrange", branch: null }, {}) === "");
t("on で足す", substateBrainTextIfEnabled({ node: "viewing_arrange", branch: null }, { APPLY_ROUTE_SUBSTATE: "on" }) === txt);
// turn_aims
t("turn_aims 既定 off", !turnAimsOn({}) && turnAimsOn({ BRAIN_TURN_AIMS: "on" }));
t("決まりは判断の後・道を変えない", BRAIN_TURN_AIMS_RULES.includes("判断を変えない") && BRAIN_TURN_AIMS_RULES.includes("書き終えた後"));
t("欄の形", BRAIN_TURN_AIMS_FIELD.startsWith('"turn_aims": {'));
const ta = normalizeTurnAims({ state: "内覧の日時の希望・都合", depth: "2", depth_why: "日時が決まれば次は申込", turn_aim: "日時を決める", mid_aim: "待ち合わせ→申込", plant: "1部屋のみ" });
t("normalize", !!ta && ta.depth === 2 && ta.plant === "1部屋のみ" && turnAimsDigest(ta) === "d2|仕内覧の日時の希望・都");
t("空なら null", normalizeTurnAims({ state: "", turn_aim: "null", mid_aim: "", plant: "none" }) === null && normalizeTurnAims("x") === null);
t("深さが範囲外は null", normalizeTurnAims({ turn_aim: "a", depth: 5 })?.depth === null);
// 受け渡し
const h = handoffNote(buildHandoff({ to: "compose", meta: { action: "reply", turn_aims: ta } }));
t("受け渡しに目的・狙い・仕込み", h.includes("この番の目的: 日時を決める") && h.includes("次の2〜3番の狙い: 待ち合わせ→申込") && h.includes("入れる仕込み: 1部屋のみ"));
t("turn_aims が無ければ今まで通り", !handoffNote(buildHandoff({ to: "compose", meta: { action: "reply" } })).includes("この番の目的"));
// 配線
const core = readFileSync("app/lib/brain-core.ts", "utf8");
t("今回の発言の層（fresh）でも turn_aims を書く（11/12: q425・q426 で欄が出なかった原因）", core.includes("このモードでも出力の最後に turn_aims"));
t("brain-core に配線（材料・出力の欄・決まり・meta）", core.includes("ar.text + substateBrainTextIfEnabled(ar.loc, undefined, { procedureTurn: isProcedureReplyQuestion(detectProcedureQuestion(unrepliedTurn.text ?? \"\")) || SUBSTATE_SKIP_MOVE_IN_RE.test(") && core.includes('BRAIN_TURN_AIMS_ON ? ", " + BRAIN_TURN_AIMS_FIELD') && core.includes("BRAIN_TURN_AIMS_ON ? BRAIN_TURN_AIMS_RULES") && core.includes("turn_aims: BRAIN_TURN_AIMS_ON ? (normalizeTurnAims("));

// 11/12 統括役の決め ①②（q065: on 0/4・off 4/4）
t("① 手続きの問いの番は状態の候補を出さない", substateBrainTextIfEnabled({ node: "pickup", branch: null }, { APPLY_ROUTE_SUBSTATE: "on" }, { procedureTurn: true }) === "");
t("① q065 の文（最速で入居）は網に当たる・q057 の文は当たらない", SUBSTATE_SKIP_MOVE_IN_RE.test("ありがとうございます\n最速で入居できるとしていつくらいになりそうですか？") && SUBSTATE_SKIP_MOVE_IN_RE.test("最短でも入居可能日は11月中旬でしょうか？") && !SUBSTATE_SKIP_MOVE_IN_RE.test("内見はできない感じってことですかね？"));
t("② 仕込みに確認・約束を入れない（q065 の実物）", normalizeTurnAims({ turn_aim: "a", plant: "最速入居日は管理会社に確認してすぐ連絡する" })?.plant === "" && PLANT_NOT_PROMISE_RE.test("入居時期は確認させて頂きご連絡"));
t("② 事実・線の仕込みは残す", normalizeTurnAims({ turn_aim: "a", plant: "1部屋のみの募集" })?.plant === "1部屋のみの募集" && normalizeTurnAims({ turn_aim: "a", plant: "即入居可のお部屋を優先" })?.plant === "即入居可のお部屋を優先");
t("② 決まりの文に確認・約束は書かない", BRAIN_TURN_AIMS_RULES.includes("確認・約束（管理会社に確認・確認してご連絡 等）は書かない"));
// 2026-12-27 作業員W2（#1941 2d）: 表の札だけの状態（初期費用の確認）は正本にあるが、ブレインの材料の候補・網には出ない（本番の材料は1字も変わらない）
{
  const FROZEN15 = "apply_intent,apply_screening_worry,apply_timing,brought_vacancy,cost_installment,cost_over_budget,cost_too_cheap,hearing_many_conditions,proposing_considering,proposing_detail_question,proposing_liked_one,proposing_mismatch,viewing_cannot,viewing_dates,viewing_no_view_doubt";
  const locs = [...new Set([...SUBSTATES.map((s) => s.at as string), ...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)])];
  const envs = [{}, { SUBSTATE_MULTI_STATION: "on" }, { SUBSTATE_MULTI_STATION: "on", ACK_SOFT_NEXT: "on" }];
  const seen = new Set<string>();
  for (const e of envs) for (const n of [null, ...locs]) for (const b of [null, ...locs]) for (const s of substatesFor({ node: n, branch: b } as never, e)) seen.add(s.id);
  t("2d: 候補（substatesFor）に出る状態は前からの15だけ（どの駅・分かれ道・スイッチでも）", [...seen].sort().join(",") === FROZEN15);
  const ci = SUBSTATES.find((s) => s.id === "cost_initial_question");
  t("2d: 初期費用の確認は正本にあり、表の札だけ（ほかの表の札だけは ⓪-1 の場面の表＝下で数える）", !!ci && ci.at === "proposing" && SUBSTATE_TABLE_ONLY.has("cost_initial_question"));
  t("2d: 表の札だけの印は正本の名だけ", [...SUBSTATE_TABLE_ONLY].every((id) => SUBSTATES.some((s) => s.id === id)));
  t("2d: 材料の文に出ない（提案中の駅・材料 on でも）", !substateBrainTextIfEnabled({ node: "proposing", branch: null }, { APPLY_ROUTE_SUBSTATE: "on" }).includes("初期費用の確認"));
  t("2d: 網（turn-aims-after の MATCH）に入れていない", !readFileSync("app/lib/turn-aims-after.ts", "utf8").includes("cost_initial_question"));
}
// 2026-12-28 作業員W2（#1966 ⓪-1）: 物件ピックアップ・内覧予定の場面から作った状態（表の札だけ・11/12 の凍結を守る）
{
  const bySc = Object.entries(SUBSTATE_BY_SCENE).flatMap(([st, m]) => Object.entries(m ?? {}).map(([sc, id]) => ({ st, sc, id: String(id) })));
  const ids = bySc.map((x) => x.id);
  const subOf = (id: string) => SUBSTATES.find((s) => s.id === id);
  t("⓪-1: 場面の表は物件ピックアップ 5・内覧予定 2・問い合わせ 3 の10個（駅は3つだけ）", bySc.length === 10 && Object.keys(SUBSTATE_BY_SCENE).sort().join(",") === "inquiry,pickup,viewing_scheduled" && bySc.filter((x) => x.st === "pickup").length === 5 && bySc.filter((x) => x.st === "inquiry").length === 3);
  t("⓪-1: 場面の表の状態は重ならない（1つの状態は1つの駅・場面）", new Set(ids).size === ids.length);
  t("⓪-1: 場面の表の状態は正本にあり、置き場はその駅", bySc.every((x) => subOf(x.id)?.at === x.st));
  t("⓪-1: 場面の名は reply-scene の場面（その他は作らない）", bySc.every((x) => Object.prototype.hasOwnProperty.call(REPLY_SCENE_JA, x.sc) && x.sc !== "other"));
  t("⓪-1: 表の札だけ＝初期費用の確認＋場面の表 ちょうど", [...SUBSTATE_TABLE_ONLY].sort().join(",") === ["cost_initial_question", ...ids].sort().join(","));
  t("⓪-1: 物件ピックアップ・内覧予定・問い合わせに置く状態は場面の表の物だけ", SUBSTATES.filter((s) => s.at === "pickup" || s.at === "viewing_scheduled" || s.at === "inquiry").map((s) => s.id).sort().join(",") === [...ids].sort().join(","));
  t("⓪-1: 深さは数の一番多い深さ", ids.every((id) => { const s = subOf(id)!; return s.depthCount[s.depth - 1] === Math.max(...s.depthCount); }));
  t("⓪-1: 深さが同じ数の時は浅い方（押さない側・問い合わせの質問 [4,3,4]＝1）", ids.every((id) => { const s = subOf(id)!; return s.depth === s.depthCount.indexOf(Math.max(...s.depthCount)) + 1; }) && subOf("inquiry_question")?.depth === 1);
  t("⓪-1: 10番以上の場面だけ（細い枝を作らない）", ids.every((id) => (subOf(id)?.n ?? 0) >= 10));
  t("⓪-1: 仕込みは記録に無い＝空", ids.every((id) => subOf(id)!.plants.length === 0));
  // 引き方
  t("⓪-1: 引き方（駅と場面→状態）", sceneSubstateOf("pickup", "ack") === "pickup_waiting" && sceneSubstateOf("pickup", "property_share") === "pickup_brought" && sceneSubstateOf("pickup", "cost") === "pickup_cost_worry" && sceneSubstateOf("viewing_scheduled", "ack") === "viewing_set_ack" && sceneSubstateOf("viewing_scheduled", "viewing") === "viewing_set_detail" && sceneSubstateOf("inquiry", "property_share") === "inquiry_brought" && sceneSubstateOf("inquiry", "conditions") === "inquiry_conditions");
  t("⓪-1: 表の全部の組で引ける", bySc.every((x) => sceneSubstateOf(x.st, x.sc) === x.id));
  t("⓪-1: 作っていない駅・場面は null（申込・検討・その他・内覧予定の質問・問い合わせの費用・内覧後・提案中）", sceneSubstateOf("inquiry", "cost") === null && sceneSubstateOf("viewed", "ack") === null && sceneSubstateOf("pickup", "apply") === null && sceneSubstateOf("pickup", "considering") === null && sceneSubstateOf("pickup", "other") === null && sceneSubstateOf("viewing_scheduled", "question") === null && sceneSubstateOf("proposing", "ack") === null && sceneSubstateOf("brought_property", "property_share") === null);
  const bad: Array<[string | null | undefined, string | null | undefined]> = [["", "ack"], ["pickup", ""], [null, "ack"], ["pickup", null], [undefined, undefined], ["constructor", "ack"], ["constructor", "name"], ["__proto__", "ack"], ["__proto__", "constructor"], ["pickup", "constructor"], ["pickup", "__proto__"], ["pickup", "toString"], ["hasOwnProperty", "ack"], ["Pickup", "ack"], ["pickup", "ACK"], [" pickup", "ack"]];
  t("⓪-1: 悪い入力は null（空・null・未定義・名前の欄の外の鍵・大文字・空白）", bad.every(([a, b]) => sceneSubstateOf(a, b) === null));
  // 凍結（ブレインの材料・網に出ない）
  const labels = ids.map((id) => subOf(id)!.label);
  const envs2 = [{ APPLY_ROUTE_SUBSTATE: "on" }, { APPLY_ROUTE_SUBSTATE: "on", SUBSTATE_MULTI_STATION: "on" }, { APPLY_ROUTE_SUBSTATE: "on", SUBSTATE_MULTI_STATION: "on", ACK_SOFT_NEXT: "on" }];
  let leak = 0, texts = 0;
  for (const e of envs2) for (const node of ["pickup", "viewing_scheduled", "hearing", "proposing", "viewing_arrange", "inquiry"]) for (const branch of [null, "brought_property", "considering"]) {
    const s = substateBrainTextIfEnabled({ node, branch } as never, e);
    if (s) texts++;
    if (labels.some((l) => s.includes(l)) || ids.some((id) => s.includes(id))) leak++;
  }
  t("⓪-1: 材料の文に出ない（材料 on・足した駅 on でも）", leak === 0 && texts > 0);
  const taa = readFileSync("app/lib/turn-aims-after.ts", "utf8");
  t("⓪-1: 網（turn-aims-after の MATCH）に入れていない", ids.every((id) => !taa.includes(id)));
  // 作戦の表への畳み（その駅か分かれ道 持ち込み に入る葉だけ）
  const VIA_BRANCH: Record<string, string> = { pickup_brought: "brought_property" }; // 持ち込みの番は分かれ道 持ち込み でも入る（記録の31番のうち 16）
  const leafOk = (id: string) => {
    const s = subOf(id)!;
    const ls = STRATEGY_SUBSTATE_LEAF[id] ?? [];
    return ls.length > 0 && ls.every((lid) => {
      const l = STRATEGY_LEAVES.find((x) => x.id === lid);
      if (!l) return false;
      if ((l.stations as readonly string[]).includes(s.at)) return true;
      const vb = Object.prototype.hasOwnProperty.call(VIA_BRANCH, id) ? VIA_BRANCH[id] : null;
      return !!vb && !!l.branches && (l.branches as readonly string[]).includes(vb);
    });
  };
  t("⓪-1: 作戦の表の畳み先は、その駅（持ち込みは分かれ道 持ち込み）に入る葉だけ", ids.every(leafOk));
  t("⓪-1: 畳みの点検は悪い葉で止まる（駅に入らない葉・無い葉）", (() => {
    const keep = STRATEGY_SUBSTATE_LEAF.pickup_waiting;
    const tbl = STRATEGY_SUBSTATE_LEAF as Record<string, readonly string[]>;
    try { tbl.pickup_waiting = ["va_meet"]; const a = leafOk("pickup_waiting"); tbl.pickup_waiting = ["no_such_leaf"]; const b = leafOk("pickup_waiting"); tbl.pickup_waiting = []; const c = leafOk("pickup_waiting"); return !a && !b && !c; }
    finally { tbl.pickup_waiting = keep; }
  })());
}
// #1966 ③（12/28・統括役「札→場面の辞書は静的なのでコードに置いて構いません（正本は1つ）。辞書に無い札が出たら「束ねない」に落ち…静かに消さない」）
{
  const SCENES = Object.keys(REPLY_SCENE_JA).filter((s) => s !== "other");
  t("③: 全部の札が辞書に1つずつ（札を足したら辞書にも足す）", SUBSTATES.every((s) => substateSceneOf(s.id).inDict) && Object.keys(SUBSTATE_SCENE).length === SUBSTATES.length);
  t("③: 辞書にだけある名が無い（辞書の札は全部正本の札）", Object.keys(SUBSTATE_SCENE).every((id) => SUBSTATES.some((s) => s.id === id)));
  t("③: 場面は reply-scene の場面（other は使わない）か null", Object.values(SUBSTATE_SCENE).every((v) => v === null || SCENES.includes(v)));
  t("③: 場面から作った状態は SUBSTATE_BY_SCENE の逆（字を2つに書かない）", Object.entries(SUBSTATE_BY_SCENE).every(([st, m]) => Object.entries(m ?? {}).every(([sc, id]) => !!id && substateSceneOf(id).scene === sc && sceneSubstateOf(st, sc) === id)) && Object.values(SUBSTATE_BY_SCENE).reduce((a, m) => a + Object.keys(m ?? {}).length, 0) === 10);
  t("③: 例（費用の4つは cost・内覧調整の3つは viewing・申込の3つは apply・1件に好意は辞書にあるが束ねない）", ["cost_over_budget", "cost_too_cheap", "cost_installment", "cost_initial_question"].every((id) => substateSceneOf(id).scene === "cost") && ["viewing_dates", "viewing_cannot", "viewing_no_view_doubt"].every((id) => substateSceneOf(id).scene === "viewing") && ["apply_screening_worry", "apply_timing", "apply_intent"].every((id) => substateSceneOf(id).scene === "apply") && substateSceneOf("proposing_liked_one").inDict && substateSceneOf("proposing_liked_one").scene === null);
  t("③: 束ねない札は1件に好意だけ", Object.entries(SUBSTATE_SCENE).filter(([, v]) => v === null).map(([k]) => k).join(",") === "proposing_liked_one");
  const badIds: Array<string | null | undefined> = ["", " ", null, undefined, "constructor", "__proto__", "toString", "hasOwnProperty", "rent_check", "COST_OVER_BUDGET", " cost_over_budget", "cost_over_budget ", 3 as unknown as string];
  t("③: 悪い入力は辞書に無い＝束ねない（空・null・名前の欄の外の鍵・正本に無い名・大文字・空白・字でない）", badIds.every((x) => { const r = substateSceneOf(x); return !r.inDict && r.scene === null; }));
  t("③: 辞書は凍っている（読む側が書き換えられない）", Object.isFrozen(SUBSTATE_SCENE));
  // 凍結の守り（11/12）: 材料の関数は辞書を読まない（候補・材料の文は前のまま＝上の「候補に出る状態」「材料の文」の試験も同じ答え）
  const src = readFileSync("app/lib/apply-route-substate.ts", "utf8").replace(/\r\n/g, "\n");
  const body = (name: string) => { const i = src.indexOf(`export function ${name}(`); if (i < 0) return ""; const j = src.indexOf("\nexport ", i + 1); return src.slice(i, j < 0 ? undefined : j); };
  t("③: 材料の関数（substatesFor・buildSubstateBrainText・substateBrainTextIfEnabled）は辞書を読まない", ["substatesFor", "buildSubstateBrainText", "substateBrainTextIfEnabled"].every((f) => { const b = body(f); return b.length > 40 && !b.includes("SUBSTATE_SCENE") && !b.includes("substateSceneOf"); }));
}
console.log(`apply-route-substate: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
