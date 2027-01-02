// app/lib/__tests__/miss-layer.test.ts — 2027-01-01 作業員W1（台帳 #2217）外れた判断の番ごとの層と連携の切れ目の純関数
//   実行: npx tsx app/lib/__tests__/miss-layer.test.ts
//   値は全部つくり物（会話・お客様の言葉は使わない）。構造（主の層の順・消去法と分からないの分け・一致の番との比べ・切れ目の並び・台帳の行・続いた朝・
//   竹内さんの言葉の字）を見る。壊れた印を止める自己点検（checkMissLayerMark）も当てる。
import {
  missLayerOf, missLayerTally, missLayerQdRows, missLayerOwnedQdRows, missLayerLinesOf, missLayerOwnedBy, ownedDaysOf, checkMissLayerMark, controlVerdictOf,
  missBreakKeyOf, missBreakJaOf, MISS_LAYER_ORDER, MISS_LAYER_JA, MISS_LAYER_OWNER, ELIMINATION_NEEDS, LINK_STAGE_JA, LINK_BREAK_JA, MISS_LAYER_TITLE_HEAD, MISS_LAYER_OWNER_ITEMS, MISS_LAYER_OWNER_ITEM_IDS,
  type LayerFlag, type MissLayerInput, type MissLayerMark, type MissLayerId,
} from "../miss-layer";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const F = (layer: MissLayerId, sub: string, part: string, stage: LayerFlag["stage"]): LayerFlag => ({ layer, sub, part, stage });
const seenAll: MissLayerId[] = [...ELIMINATION_NEEDS];
const miss = (flags: LayerFlag[], seen: MissLayerId[] = seenAll): MissLayerInput => ({ ok: false, flags, seen });
const hit = (flags: LayerFlag[], seen: MissLayerId[] = seenAll): MissLayerInput => ({ ok: true, flags, seen });

console.log("■ 竹内さんの言葉の字（名前をそのまま出す）");
t("竹内さんの4つ: 駅・木・部品の届き・考え方", MISS_LAYER_JA.station === "駅" && MISS_LAYER_JA.tree === "木" && MISS_LAYER_JA.parts === "部品の届き" && MISS_LAYER_JA.thinking === "考え方");
t("足した4つ: 外す（正解の揺れ）・判断が届かない（時間）・出口・書き手・分からない", MISS_LAYER_JA.set_aside === "外す（正解の揺れ）" && MISS_LAYER_JA.no_decision === "判断が届かない（時間）" && MISS_LAYER_JA.exit_writer === "出口・書き手" && MISS_LAYER_JA.unknown === "分からない");
t("連携の切れ目＝持つ／届く／使う／反映（part-reach と同じ字）", LINK_BREAK_JA === "連携の切れ目" && Object.values(LINK_STAGE_JA).join("／") === "持つ／届く／使う／反映");
t("順: 外す→判断が届かない→駅→木→部品の届き→出口・書き手→考え方→分からない", MISS_LAYER_ORDER.map((l) => MISS_LAYER_JA[l]).join("→") === "外す（正解の揺れ）→判断が届かない（時間）→駅→木→部品の届き→出口・書き手→考え方→分からない");
t("持ち主の案: 駅・木＝柱4／部品の届き・出口と書き手＝柱3／考え方＝柱7", MISS_LAYER_OWNER.station.pillar === "柱4" && MISS_LAYER_OWNER.tree.pillar === "柱4" && MISS_LAYER_OWNER.parts.pillar === "柱3" && MISS_LAYER_OWNER.exit_writer.pillar === "柱3" && MISS_LAYER_OWNER.thinking.pillar === "柱7");

console.log("■ 主の層は順で1つ・ほかの印も番に残す");
const all: MissLayerMark[] = [];
const run = (x: MissLayerInput) => { const m = missLayerOf(x); all.push(m); return m; };
{
  const m = run(miss([F("parts", "fact_cut:money", "sentProps+companyFacts", "has"), F("station", "sg_differs", "駅", "has")]));
  t("駅と部品の届きの両方 → 主は駅（順が先）", m.layer === "station" && m.sub === "sg_differs");
  t("主でない部品の届きの印も残る", m.flags.some((f) => f.layer === "parts"));
  t("切れ目＝駅×持つ", missBreakJaOf(m.brk) === "駅×持つ");
}
{
  const m = run(miss([F("thinking", "unused:check_promise_flow", "check_promise_flow", "used"), F("set_aside", "verdict_uncertain", "正解", null)]));
  t("外すは一番先・切れ目なし", m.layer === "set_aside" && m.brk == null);
}
{
  const m = run(miss([F("exit_writer", "rule:rule_x", "出口", "reflected"), F("thinking", "unused:p", "p", "used")]));
  t("出口・書き手は考え方より先", m.layer === "exit_writer" && missBreakJaOf(m.brk) === "出口×反映");
}
{
  const m = run(miss([F("no_decision", "stale", "判断", "delivered"), F("tree", "thin_node", "木", "has")]));
  t("判断が届かない（時間）は駅・木より先", m.layer === "no_decision" && m.brk?.stage === "delivered");
}

console.log("■ 消去法の考え方と分からないを分ける（推測で埋めない）");
{
  const m = run(miss([]));
  t("全部見て当たりが無い → 考え方（消去法）・判断×使う", m.layer === "thinking" && m.sub === "elimination" && missBreakJaOf(m.brk) === "判断×使う");
}
{
  const m = run(miss([], ["no_decision", "station", "parts", "exit_writer"]));
  t("木を見ていない → 分からない・見ていない層に木", m.layer === "unknown" && m.unseen.includes("tree") && m.brk == null && m.sub === "unseen:tree");
}
{
  const m = run(miss([F("tree", "branch_thin", "木", "has")], ["no_decision"]));
  t("当たりがあれば見ていない層が残っても主の層は付く（見ていない層は残す）", m.layer === "tree" && m.unseen.includes("station") && m.unseen.includes("parts"));
}
{
  const m = run(hit([F("station", "sg_differs", "駅", "has")]));
  t("一致の番は層を付けない・印は残す（比べの側）", m.ok && m.layer == null && m.flags.length === 1);
}

console.log("■ 一致の番との比べ（外れにだけ多い層＝原因の候補・同じくらい＝土台の穴）");
{
  const marks: MissLayerMark[] = [];
  // 外れ10番: 駅の印6・部品3（うち2は駅と重なる）・木0・消去法1
  for (let i = 0; i < 6; i++) marks.push(missLayerOf(miss([F("station", "sg_differs", "駅", "has"), ...(i < 2 ? [F("parts", "sent_props_cut", "sentProps", "delivered")] : [])])));
  marks.push(missLayerOf(miss([F("parts", "sent_props_cut", "sentProps", "delivered")])));
  marks.push(missLayerOf(miss([])));
  marks.push(missLayerOf(miss([], ["no_decision"])));
  marks.push(missLayerOf(miss([F("set_aside", "verdict_uncertain", "正解", null)])));
  // 一致10番: 駅の印1・部品3
  for (let i = 0; i < 10; i++) marks.push(missLayerOf(hit(i === 0 ? [F("station", "sg_differs", "駅", "has")] : i <= 3 ? [F("parts", "sent_props_cut", "sentProps", "delivered")] : [])));
  const T = missLayerTally(marks);
  const c = (l: MissLayerId) => T.control.find((x) => x.layer === l)!;
  t("外れ10・一致10", T.misses === 10 && T.hits === 10);
  t("主の層の合計＝外れの数", Object.values(T.byLayer).reduce((a, b) => a + b, 0) === T.misses);
  t("付いた割合＝分からない以外（9/10＝90%）", T.covered === 9 && T.coverage === 90);
  t("駅: 外れ 60% ／一致 10% → 外れに多い", c("station").missShare === 60 && c("station").hitShare === 10 && c("station").verdict === "外れに多い");
  t("部品の届き: 外れ 30% ／一致 30% → 同じくらい（主でない印も数える）", c("parts").missShare === 30 && c("parts").hitShare === 30 && c("parts").verdict === "同じくらい");
  t("木: どちらも 0 → どちらも少ない（土台の穴と呼ばない）", c("tree").verdict === "どちらも少ない");
  t("消去法の数を分けて数える", T.elimination === 1 && T.byLayer.thinking === 1);
  t("分からない番で見ていない層を数える", (T.unseenOfUnknown.tree ?? 0) === 1 && (T.unseenOfUnknown.station ?? 0) === 1);
  t("切れ目の並び: 一番多いのは 駅×持つ（6）・外すと分からないは入れない", T.breaks[0]?.key === "miss_layer/station/駅:has" && T.breaks[0]?.n === 6 && !T.breaks.some((b) => b.layer === "unknown" || b.layer === "set_aside"));
  t("切れ目の鍵の形", missBreakKeyOf("parts", { part: "sentProps", stage: "delivered" }) === "miss_layer/parts/sentProps:delivered");
  const L = missLayerLinesOf(T, { label: "本番（竹内さんの番・28日）", owned: null }).join("\n");
  t("朝の1枚に一致の番との比べが並ぶ（外れ n%／一致 n%）", /駅: 主 6・印のある番 外れ 60%／一致 10%＝外れに多い（原因の候補）/.test(L) && /部品の届き: 主 1・印のある番 外れ 30%／一致 30%＝同じくらい（土台の穴）/.test(L));
  t("朝の1枚に 連携の切れ目 と台帳の行が無い時の足し方", L.includes("一番多い所: 駅・連携の切れ目 駅×持つ（6番）") && L.includes(`${MISS_LAYER_TITLE_HEAD} 駅`) && L.includes("柱4"));
  const L2 = missLayerLinesOf(T, { label: "x", owned: { id: 9999, stage: "building", owner: "作業員W1", title: "t" } }).join("\n");
  t("台帳の行がある時は行の番号と持ち主", L2.includes("→ #9999（作業員W1）"));
  t("朝の1枚に 消去法の数", L.includes("考え方: 主 1（うち消去法 1）"));
  const qd = missLayerQdRows(T, { day: "2027-01-01", scope: "takeuchi", source: "test", owned: null });
  t("quality_daily: coverage・top・層ごと8つ", qd.length === 2 + MISS_LAYER_ORDER.length && qd[0].metric === "miss_layer:coverage" && qd[0].value === 90 && qd[1].metric === "miss_layer:top" && qd[1].value === 6);
  t("quality_daily の detail に番の id が無い（数と鍵だけ）", !JSON.stringify(qd).match(/"id"/));
  t("層ごとの行の値＝主の層の数", qd.find((r) => r.metric === "miss_layer:layer:station")?.value === 6 && qd.find((r) => r.metric === "miss_layer:layer:unknown")?.value === 1);
}
t("比べの線: どちらかが3番より少ない → 数が少ない", controlVerdictOf(2, 2, 0, 10) === "数が少ない" && controlVerdictOf(1, 10, 0, 2) === "数が少ない");
t("比べの線: 一致に多い", controlVerdictOf(0, 10, 3, 10) === "一致に多い");

console.log("■ 台帳の行と持ち主・続いた朝");
{
  const top = { key: "miss_layer/station/駅:has", layer: "station" as const };
  const items = [
    { id: 1, stage: "done", owner: "作業員W1", title: `${MISS_LAYER_TITLE_HEAD} 駅`, forecast_leaf: top.key },
    { id: 2, stage: "building", owner: null, title: `${MISS_LAYER_TITLE_HEAD} 駅`, forecast_leaf: top.key },
    { id: 3, stage: "not_started", owner: "作業員W1", title: `${MISS_LAYER_TITLE_HEAD} 駅の読み違い`, forecast_leaf: null },
    { id: 4, stage: "testing", owner: "作業員W1", title: "別の行", forecast_leaf: "miss_layer/station" },
  ];
  t("閉じた行・持ち主の無い行は数えない・層の鍵が題より先", missLayerOwnedBy(top, items)?.id === 4);
  // 2027-01-02 W1（統括役の頼み）: 題では結ばない（題を変えても持ち主は変わらない・題に層の字が入った別の行が黙って持ち主にならない）
  t("題の頭と層の名前だけの行は持ち主にしない（題では決めない）", missLayerOwnedBy(top, items.filter((x) => x.id !== 4), []) === null);
  t("行が無ければ null", missLayerOwnedBy(top, items.filter((x) => x.id <= 2)) === null && missLayerOwnedBy(null, items) === null);
  // 決め打ちの表（型 → 行の id）
  const tree = { key: "miss_layer/tree/木:delivered", layer: "tree" as const };
  const tbl = [{ key: tree.key, item: 2289 }, { key: "miss_layer/unknown", item: 2290 }];
  const rows = [
    { id: 2289, stage: "todo", owner: "作業員W1", title: `${MISS_LAYER_TITLE_HEAD} 木×届く`, forecast_leaf: null },
    { id: 2290, stage: "building", owner: "作業員W1", title: `${MISS_LAYER_TITLE_HEAD} 試験の分からない 20番（木を読んでいない）`, forecast_leaf: null },
  ];
  t("表の鍵で持ち主が決まる", missLayerOwnedBy(tree, rows, tbl)?.id === 2289);
  t("題を変えても持ち主は変わらない", missLayerOwnedBy(tree, rows.map((r) => ({ ...r, title: "題を全部書き換えた行" })), tbl)?.id === 2289);
  t("表の行が閉じたら、題に「木」のある別の行（#2290 の形）に黙って移らず持ち主なし", missLayerOwnedBy(tree, rows.map((r) => (r.id === 2289 ? { ...r, stage: "done" } : r)), tbl) === null);
  t("層だけの鍵も表で決まる（分からない → #2290）", missLayerOwnedBy({ key: "miss_layer/unknown", layer: "unknown" }, rows, tbl)?.id === 2290);
  t("葉（forecast_leaf）は表より先", missLayerOwnedBy(tree, [...rows, { id: 7, stage: "todo", owner: "統括役", title: "x", forecast_leaf: tree.key }], tbl)?.id === 7);
  t("既定の表: 鍵は重ならず・id は正の数・今の3つの型を持つ", new Set(MISS_LAYER_OWNER_ITEMS.map((x) => x.key)).size === MISS_LAYER_OWNER_ITEMS.length && MISS_LAYER_OWNER_ITEMS.every((x) => x.item > 0 && x.key.startsWith("miss_layer/")) && MISS_LAYER_OWNER_ITEM_IDS.length >= 3 && MISS_LAYER_OWNER_ITEMS.some((x) => x.key === "miss_layer/thinking/now_fulfillable:used"));
  // 2027-01-02 作業員W1（#2289 の (a)）: 事実だけの外れを 出口・書き手 に付けた後の本番の一番多い型（書き手×反映）にも持ち主の行がある（#2301）
  t("既定の表: 出口・書き手×反映 の鍵は missBreakKeyOf の形で #2301", MISS_LAYER_OWNER_ITEMS.find((x) => x.key === missBreakKeyOf("exit_writer", { part: "書き手", stage: "reflected" }))?.item === 2301);
  const h = [{ day: "2026-12-31", value: 1 }, { day: "2026-12-30", value: 1 }, { day: "2026-12-29", value: 0 }, { day: "2026-12-28", value: 1 }];
  t("続いた朝: 今日＋前の2日（途中の 0 で切れる）＝3", ownedDaysOf("2027-01-01", true, h) === 3);
  t("今日が無ければ 0", ownedDaysOf("2027-01-01", false, h) === 0);
  t("前の日が抜けていれば 1", ownedDaysOf("2027-01-01", true, [{ day: "2026-12-30", value: 1 }]) === 1);
  const q = missLayerOwnedQdRows({ day: "2027-01-01", owned: true, days: 3, source: "test" });
  t("top_owned_days は scope all（【線】の項 miss_layer:top_owned_days ≧ 7 が読む形）", q.some((r) => r.metric === "miss_layer:top_owned_days" && r.scope === "all" && r.value === 3));
}

console.log("■ 自己点検（壊れた印を止める）");
t("作った印は全部 壊れ 0", all.every((m) => checkMissLayerMark(m).length === 0));
const brk = (m: Partial<MissLayerMark>): string[] => checkMissLayerMark({ ok: false, layer: "station", sub: "x", brk: { part: "駅", stage: "has" }, flags: [F("station", "x", "駅", "has")], unseen: [], notes: [], ...m });
t("壊れた印: 主の層より前の層に印（順が崩れた）", brk({ flags: [F("station", "x", "駅", "has"), F("no_decision", "stale", "判断", "delivered")] }).some((s) => s.includes("順が崩れた")));
t("壊れた印: 主の層に印が無い", brk({ flags: [F("tree", "thin_node", "木", "has")] }).some((s) => s.includes("主の層に印が無い")));
t("壊れた印: 外すに切れ目", brk({ layer: "set_aside", flags: [F("set_aside", "verdict_uncertain", "正解", null)] }).some((s) => s.includes("外すに切れ目")));
t("壊れた印: 切れ目が無い", brk({ brk: null }).some((s) => s.includes("切れ目が無い")));
t("壊れた印: 印があるのに分からない", brk({ layer: "unknown", brk: null }).some((s) => s.includes("印があるのに分からない")));
t("壊れた印: 見ていない層があるのに消去法", brk({ layer: "thinking", sub: "elimination", brk: { part: "判断", stage: "used" }, flags: [], unseen: ["tree"] }).some((s) => s.includes("消去法")));
t("壊れた印: 段が4つに無い", brk({ flags: [F("station", "x", "駅", "sent" as unknown as LayerFlag["stage"])] }).some((s) => s.includes("段が4つに無い")));
t("壊れた印: 順に無い層", brk({ layer: "map" as unknown as MissLayerId }).some((s) => s.includes("順に無い")));
t("壊れた印: 一致の番に層", checkMissLayerMark({ ok: true, layer: "station", sub: null, brk: null, flags: [], unseen: [], notes: [] }).some((s) => s.includes("一致の番に層")));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
