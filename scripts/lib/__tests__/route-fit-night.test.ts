// scripts/lib/__tests__/route-fit-night.test.ts — #2003 L2 4段目の答えの晩の数え（純関数・作り物の行だけ・お客様の文なし・本番の DB は読まない）
// 実行: npx tsx scripts/lib/__tests__/route-fit-night.test.ts
// 2026-12-31 6時台 作業員W1（統括役 12/31 5時台の決め 1〜4）: 分け（段なし／読めない／食い違い／向かわない／向かう）・①②③・迷う3つの2つの読み・
//   5段目の線（迷いの無い駅だけ）・食い違いの駅ごと・other の印・悪い入力・元の番の近い行（本線だけ・前後 2分・一番近い）と、
//   ブレインの答え（brain-route-answer）→ 答案（planOf）→ 晩の数え の道を通しで見る。数の行き先は1つずつ（分母の足し算がそろう）も見る。
import assert from "node:assert/strict";
import {
  ROUTE_FIT_LEAD_SURE, ROUTE_FIT_LEAD_UNSURE, ROUTE_FIT_OTHER_SHARE_LINE, ROUTE_FIT_STAGE5_DIFF_PT, ROUTE_FIT_STAGE5_LEAD_RATE, ROUTE_FIT_TURN_NEAR_MS,
  routeFitAnswerOf, routeFitCaseOf, routeFitNightLine, routeFitNightOf, routeFitTurnOf, stationLeadOf,
  type RouteFitNight, type RouteFitNightRow,
} from "../route-fit-night";
import { planOf } from "../exam-plan-keys";
import { BRAIN_ROUTE_FIT_CLASH_MARK, BRAIN_ROUTE_FIT_WHY, brainRouteAnswerOf } from "../../../app/lib/brain-route-answer";
import { ROUTE_NODES } from "../../../app/lib/apply-route-map";
import { LEAD_TOS } from "../../../app/lib/compose-sentence-plan";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`ok - ${name}`); };

// 作り物の案内の文（書き手の案内 reply_direction の読み leadFromDirection に当たる短い字）
const DIR = { viewing: "内覧にご案内する", apply: "お申込みへ進める", estimate: "見積をお送りする", keep: "ピックアップを続ける", ask_send: "ご希望を伺う", answer_only: "質問に答える" } as const;
type W = (typeof BRAIN_ROUTE_FIT_WHY)[number];
const road = (via: string, fit: "yes" | "no", why: W, n = 1) => ({ n, via, fit, why });
/** 1問の作り物（vias＝見せた道の駅・to＝向かう道の番号・null は食い違い／読めない） */
function row(id: string, o: { vias?: string[]; roads?: unknown; to?: number | null; clash?: boolean; dir?: string | null; found?: boolean; cur?: string | null; next?: string | null; routeFit?: unknown }): RouteFitNightRow {
  const vias = o.vias ?? [];
  const routeFit = "routeFit" in o ? o.routeFit : { roads: o.roads, to: o.to };
  return {
    id, rfc: vias.length ? vias.join(",") : null, routeFit, marks: o.clash ? { brain_route_fit: 1, [BRAIN_ROUTE_FIT_CLASH_MARK]: 1 } : { brain_route_fit: 1 },
    dir: o.dir ?? null, found: o.found ?? true, cur: o.cur ?? null, next: o.next ?? null,
  };
}

/** 分母の足し算（向かう番は ① と ② のどれか1つずつに入る・段を見せた番は5つの分けのどれか1つ） */
function sums(s: RouteFitNight): void {
  assert.equal(s.shown, s.unread + s.clash + s.none + s.to, "段を見せた番＝読めない＋食い違い＋向かわない＋向かう");
  const un = Object.values(s.lead.unsure).reduce((a, u) => a + u.n, 0);
  assert.equal(s.to, s.lead.n + s.lead.noDir + s.lead.unknownVia + un, "① の行き先は1つずつ");
  assert.equal(s.to, s.next.n + s.next.notFound + s.next.noNext + s.next.noDir + s.next.unknown + s.next.unsure.n, "② の行き先は1つずつ");
  assert.equal(s.next.unsure.n, s.next.unsure.a.n, "迷う駅が入る番は全部 A で読める");
  assert.equal(s.next.unsure.n, s.next.unsure.b.n + s.next.unsure.b.noRead, "B は読めるか読みなし");
  assert.equal(Object.values(s.clashByStation).reduce((a, b) => a + b, 0), s.clash, "食い違いの駅ごとの足し算");
  assert.equal(Object.values(s.why).reduce((a, b) => a + b, 0), s.whyRoads, "札の足し算");
  for (const [k, v] of Object.entries({ lh: [s.lead.hit, s.lead.n], nr: [s.next.route, s.next.n], ng: [s.next.guide, s.next.n], ne: [s.next.exact, s.next.n] })) assert.ok(v[0] <= v[1], `当たりは分母以下 ${k}`);
}

t("駅の対応: 迷いの無い駅は決め 3 のとおり・迷う3つは別・地図の駅は全部どちらか1つ（知らない駅が出ない）・向かう先は正本の7つの中", () => {
  assert.deepEqual({ ...ROUTE_FIT_LEAD_SURE }, {
    viewing_arrange: "viewing", viewing_scheduled: "viewing", apply_prep: "apply", applying: "apply", estimate: "estimate",
    inquiry: "ask_send", hearing: "ask_send", pickup: "keep", won: "none",
  });
  assert.deepEqual({ ...ROUTE_FIT_LEAD_UNSURE }, { viewed: { a: "viewing", b: "apply" }, interested: { a: "keep", b: "viewing" }, proposing: { a: "keep", b: null } });
  const nodes = Object.keys(ROUTE_NODES).sort();
  assert.deepEqual([...Object.keys(ROUTE_FIT_LEAD_SURE), ...Object.keys(ROUTE_FIT_LEAD_UNSURE)].sort(), nodes, "地図の駅＝迷いの無い駅＋迷う駅（重なりなし）");
  for (const k of nodes) assert.notEqual(stationLeadOf(k).kind, "unknown", k);
  const leads = new Set<string>(LEAD_TOS);
  for (const v of Object.values(ROUTE_FIT_LEAD_SURE)) assert.ok(leads.has(v), v);
  for (const u of Object.values(ROUTE_FIT_LEAD_UNSURE)) { assert.ok(leads.has(u.a)); if (u.b !== null) assert.ok(leads.has(u.b)); }
  assert.deepEqual(stationLeadOf("end:lost"), { kind: "sure", lead: "none" }, "終わりは none");
  assert.deepEqual(stationLeadOf("viewed"), { kind: "unsure", a: "viewing", b: "apply" });
  for (const bad of [null, undefined, "", "foo", "Viewed", "end"]) assert.deepEqual(stationLeadOf(bad), { kind: "unknown" }, String(bad));
  assert.equal(ROUTE_FIT_STAGE5_DIFF_PT, 5); assert.equal(ROUTE_FIT_STAGE5_LEAD_RATE, 0.8); assert.equal(ROUTE_FIT_OTHER_SHARE_LINE, 0.2);
});

t("1問の分け: 段なし／読めない（形の誤り・道の数・駅の取り違え・札の外・to の外）／食い違い（印がある時だけ）／向かわない／向かう", () => {
  const ok = [road("estimate", "yes", "words", 1), road("viewing_arrange", "no", "facts", 2)];
  const vias = ["estimate", "viewing_arrange"];
  const c = (o: Parameters<typeof row>[1]) => routeFitCaseOf(row("x", o)).k;
  assert.equal(c({ roads: ok, to: 1 }), "no_seg", "段を見せていない番");
  assert.equal(routeFitCaseOf({ rfc: "Estimate", routeFit: { roads: [ok[0]], to: 1 }, marks: null }).k, "no_seg", "rfc の形の誤り＝段なし");
  assert.equal(routeFitCaseOf({ rfc: "a,b,c,d,e,f,g,h,i,j", routeFit: null, marks: null }).k, "no_seg", "丸数字の外の本数＝段なし");
  assert.equal(c({ vias, routeFit: undefined }), "unread", "答えなし");
  assert.equal(c({ vias, routeFit: null }), "unread");
  assert.equal(c({ vias, routeFit: [ok] }), "unread", "配列");
  assert.equal(c({ vias, routeFit: "estimate" }), "unread", "字");
  assert.equal(c({ vias, roads: [ok[0]], to: 1 }), "unread", "道の数が違う");
  assert.equal(c({ vias, roads: [ok[1], ok[0]], to: 1 }), "unread", "駅の順の取り違え");
  assert.equal(c({ vias, roads: [ok[0], { ...ok[1], fit: "maybe" }], to: 1 }), "unread", "fit の外");
  assert.equal(c({ vias, roads: [ok[0], { ...ok[1], why: "feel" }], to: 1 }), "unread", "札の外");
  assert.equal(c({ vias, roads: [ok[0], null], to: 1 }), "unread", "道が物でない");
  for (const to of [3, -1, 1.5, "1", undefined]) assert.equal(c({ vias, roads: ok, to: to as number }), "unread", `to の外 ${String(to)}`);
  assert.equal(c({ vias, roads: ok, to: null }), "unread", "to が null で印なし＝読めない（食い違いにしない）");
  assert.equal(c({ vias, roads: ok, to: null, clash: true }), "clash");
  assert.equal(c({ vias, roads: ok, to: 0 }), "none");
  assert.deepEqual(routeFitCaseOf(row("x", { vias, roads: ok, to: 1 })), { k: "to", via: "estimate", roads: [{ via: "estimate", fit: "yes", why: "words" }, { via: "viewing_arrange", fit: "no", why: "facts" }] });
  assert.equal((routeFitCaseOf(row("x", { vias, roads: ok, to: 2 })) as { via?: string }).via, "viewing_arrange", "to は1から数える");
});

// 作り物の13問（数えの全部の枝を1回以上通す）
const SET: RouteFitNightRow[] = [
  row("r01", { roads: [], to: 0 }), // 段なし
  row("r02", { vias: ["estimate"], routeFit: null }), // 読めない
  row("r03", { vias: ["estimate"], roads: [road("estimate", "no", "words")], to: null, clash: true, cur: "proposing" }),
  row("r04", { vias: ["viewed"], roads: [road("viewed", "no", "facts")], to: null, clash: true, cur: null }),
  row("r05", { vias: ["pickup"], roads: [road("pickup", "no", "mood")], to: 0 }),
  row("r06", { vias: ["estimate", "viewing_arrange"], roads: [road("estimate", "yes", "timing", 1), road("viewing_arrange", "no", "numbers", 2)], to: 1, dir: DIR.estimate, next: "estimate" }),
  row("r07", { vias: ["viewing_arrange"], roads: [road("viewing_arrange", "yes", "other")], to: 1, dir: DIR.ask_send, next: "viewing_scheduled" }),
  row("r08", { vias: ["viewed"], roads: [road("viewed", "yes", "other")], to: 1, dir: DIR.apply, next: "applying" }),
  row("r09", { vias: ["proposing"], roads: [road("proposing", "yes", "words")], to: 1, dir: DIR.keep, found: false }),
  row("r10", { vias: ["apply_prep"], roads: [road("apply_prep", "yes", "words")], to: 1, dir: "", next: null }),
  row("r11", { vias: ["foo_station"], roads: [road("foo_station", "yes", "facts")], to: 1, dir: DIR.estimate, next: "estimate" }),
  row("r12", { vias: ["pickup"], roads: [road("pickup", "yes", "other")], to: 1, dir: DIR.keep, next: "mystery" }),
  row("r13", { vias: ["hearing"], roads: [road("hearing", "yes", "numbers")], to: 1, dir: null, next: "pickup" }),
];

t("晩の数え: 分け・食い違いの駅ごと・① 案内・② 実際の次の駅（同じ番で道と案内）・迷う駅の A と B・③ 札・5段目の線", () => {
  const s = routeFitNightOf(SET);
  sums(s);
  assert.deepEqual([s.rows, s.shown, s.unread, s.clash, s.none, s.to], [13, 12, 1, 2, 1, 8]);
  assert.deepEqual(s.clashByStation, { proposing: 1, "-": 1 }, "食い違いは元の番の駅（cur）ごと・駅が引けない番は -");
  assert.deepEqual(s.lead, { n: 3, hit: 2, noDir: 2, unknownVia: 1, unsure: { viewed: { n: 1, a: 0, b: 1 }, proposing: { n: 1, a: 1, b: null } } });
  assert.deepEqual(s.next, {
    n: 2, route: 2, guide: 1, exact: 1, notFound: 1, noNext: 1, noDir: 1, unknown: 2,
    unsure: { n: 1, a: { n: 1, route: 0, guide: 1 }, b: { n: 1, route: 1, guide: 1, noRead: 0 } },
  });
  assert.deepEqual(s.why, { words: 3, facts: 2, timing: 1, mood: 1, numbers: 2, other: 3 });
  assert.equal(s.whyRoads, 12, "食い違い・向かわないの番の道も札に数える（読めない番は数えない）");
  assert.deepEqual(s.stage5, { leadRate: 2 / 3, routeRate: 1, guideRate: 0.5, diffPt: 50, go: true });
});

t("② は実際の次の駅（next）で比べる・元の番の駅（cur）では比べない／迷う駅は ① でも ② でも迷いの無い駅の分母に入れない", () => {
  const a = routeFitNightOf([row("a", { vias: ["estimate"], roads: [road("estimate", "yes", "words")], to: 1, dir: DIR.viewing, cur: "estimate", next: "viewing_arrange" })]);
  assert.deepEqual([a.next.n, a.next.route, a.next.guide, a.next.exact], [1, 0, 1, 0], "道は外れ・案内は当たり（cur と同じ駅でも当たりにしない）");
  const b = routeFitNightOf([row("b", { vias: ["interested"], roads: [road("interested", "yes", "mood")], to: 1, dir: DIR.viewing, next: "viewed" })]);
  assert.deepEqual([b.lead.n, b.next.n], [0, 0]);
  assert.deepEqual(b.lead.unsure, { interested: { n: 1, a: 0, b: 1 } }, "A＝keep・B＝viewing");
  assert.deepEqual(b.next.unsure, { n: 1, a: { n: 1, route: 0, guide: 1 }, b: { n: 1, route: 0, guide: 0, noRead: 0 } }, "A: keep 対 viewing・B: viewing 対 apply");
  const c = routeFitNightOf([row("c", { vias: ["estimate"], roads: [road("estimate", "yes", "words")], to: 1, dir: DIR.estimate, next: "proposing" })]);
  assert.deepEqual(c.next.unsure, { n: 1, a: { n: 1, route: 0, guide: 0 }, b: { n: 0, route: 0, guide: 0, noRead: 1 } }, "次の駅が proposing の B は読みなし");
  assert.equal(c.stage5.routeRate, null, "迷いの無い駅の番が0なら線は null");
  sums(a); sums(b); sums(c);
});

t("5段目の線: 差が 5点以上 かつ ① が 80% 未満 の時だけ届く（境目・道が下・空）", () => {
  // 道の駅は全部 estimate。x＝① 当たり・道 当たり・案内 当たり／q＝① 外れ・道 当たり・案内 外れ／p＝① 外れ・道 外れ・案内 当たり／r＝全部外れ
  const mix = (x: number, q: number, p: number, r: number) => {
    const out: RouteFitNightRow[] = [];
    const add = (k: number, dir: string, next: string) => { for (let j = 0; j < k; j++) out.push(row(`m${out.length}`, { vias: ["estimate"], roads: [road("estimate", "yes", "words")], to: 1, dir, next })); };
    add(x, DIR.estimate, "estimate"); add(q, DIR.viewing, "estimate"); add(p, DIR.viewing, "viewing_arrange"); add(r, DIR.keep, "viewing_arrange");
    const s = routeFitNightOf(out);
    sums(s);
    return s.stage5;
  };
  assert.deepEqual(mix(20, 0, 0, 0), { leadRate: 1, routeRate: 1, guideRate: 1, diffPt: 0, go: false }, "全部当たり");
  assert.deepEqual(mix(16, 4, 0, 0), { leadRate: 0.8, routeRate: 1, guideRate: 0.8, diffPt: 20, go: false }, "① が 80% ちょうどは届かない");
  assert.deepEqual(mix(15, 5, 0, 0), { leadRate: 0.75, routeRate: 1, guideRate: 0.75, diffPt: 25, go: true });
  assert.deepEqual(mix(50, 25, 20, 5), { leadRate: 0.5, routeRate: 0.75, guideRate: 0.7, diffPt: 5, go: true }, "差 5点ちょうどは届く");
  assert.deepEqual(mix(50, 24, 20, 6), { leadRate: 0.5, routeRate: 0.74, guideRate: 0.7, diffPt: 4, go: false }, "差 4点は届かない");
  assert.deepEqual(mix(50, 20, 26, 4), { leadRate: 0.5, routeRate: 0.7, guideRate: 0.76, diffPt: -6, go: false }, "道が案内より下");
  const empty = routeFitNightOf([]);
  assert.deepEqual(empty.stage5, { leadRate: null, routeRate: null, guideRate: null, diffPt: null, go: false });
  assert.deepEqual([empty.rows, empty.shown, empty.whyRoads], [0, 0, 0]);
  sums(empty);
});

t("晩の1行: 数・駅ごと・迷う駅の番の数と A／B・other の印・線の言葉（手元のファイルに写す字）", () => {
  const line = routeFitNightLine("rt-on-x", routeFitNightOf(SET));
  const ls = line.split("\n");
  assert.equal(ls.length, 5, "5行");
  assert.ok(ls[0].includes("段を見せた番 12/13・読めない 1・食い違い 2（元の番の駅ごと - 1・proposing 1）・向かわない 1・向かう 8"), ls[0]);
  assert.ok(ls[1].includes("① 案内と同じ（迷いの無い駅） 2/3（66.7%）・案内が読めない 2・知らない駅 1｜迷う駅 proposing 1番 A 1・B 読みなし／viewed 1番 A 0・B 1"), ls[1]);
  assert.ok(ls[2].includes("同じ 2番）: 道 100%・案内 50%・差 +50点・駅のまま 50%"), ls[2]);
  assert.ok(ls[2].includes("元の番なし 1・次の駅なし 1・案内なし 1・知らない駅 2｜迷う駅が入る番 1（A: 道 0%・案内 100%／B 1番: 道 100%・案内 100%・読みなし 0）"), ls[2]);
  assert.ok(ls[3].startsWith("③ 訳の札（道 12本） words 25%・facts 16.7%・timing 8.3%・mood 8.3%・numbers 16.7%・other 25%・other が 20% を超えた"), ls[3]);
  assert.ok(ls[4].includes("届く＝plan に切り替える案を出す（自動では切り替えない）"), ls[4]);
  const quiet = routeFitNightLine("x", routeFitNightOf([row("q", { vias: ["estimate"], roads: [road("estimate", "yes", "words")], to: 1, dir: DIR.estimate, next: "estimate" })]));
  assert.ok(!quiet.includes("other が"), "other が線以下なら印なし");
  assert.ok(quiet.includes("食い違い 0（元の番の駅ごと なし）") && quiet.includes("迷う駅 なし") && quiet.endsWith("届かない"), quiet);
  const none = routeFitNightLine("x", routeFitNightOf([]));
  assert.ok(none.includes("① 案内と同じ（迷いの無い駅） 0/0（-）") && none.includes("道 -・案内 -・差 -"), none);
});

t("答案の1行の読み: id が無い・物でない行は null／brain が無い行は欄が空（段なし）", () => {
  assert.equal(routeFitAnswerOf(null), null);
  assert.equal(routeFitAnswerOf([]), null);
  assert.equal(routeFitAnswerOf("x"), null);
  assert.equal(routeFitAnswerOf({ brain: {} }), null, "id なし");
  assert.deepEqual(routeFitAnswerOf({ id: "q1" }), { id: "q1", rfc: null, routeFit: undefined, marks: null, dir: null });
  assert.equal(routeFitCaseOf(routeFitAnswerOf({ id: "q1" })!).k, "no_seg");
  const a = routeFitAnswerOf({ id: "q2", brain: { flow_marks: { rfc: "estimate", mtt: "c|1" }, route_fit: { roads: [], to: 0 }, material_marks: { brain_route_fit: 1 }, reply_direction: DIR.estimate } });
  assert.deepEqual(a, { id: "q2", rfc: "estimate", routeFit: { roads: [], to: 0 }, marks: { brain_route_fit: 1 }, dir: DIR.estimate });
});

t("通しの道: ブレインの答え（brain-route-answer）→ meta → 答案（planOf）→ 晩の数えの分け（向かう・食い違い・形の誤り・頼んでいない番）", () => {
  const flow = { rfc: "estimate,viewing_arrange" };
  const through = (route_fit: unknown, f: object | null = flow) => {
    const marks: Record<string, number> = { brain_route_fit: 1 };
    const answer = brainRouteAnswerOf({ route_fit }, f, marks);
    const meta: Record<string, unknown> = { flow_marks: f ?? undefined, route_fit: answer, material_marks: marks, reply_direction: DIR.estimate };
    return routeFitCaseOf(routeFitAnswerOf({ id: "w", brain: planOf(meta) })!);
  };
  const roads = [{ n: 1, fit: "yes", why: "words" }, { n: 2, fit: "no", why: "facts" }];
  assert.deepEqual(through({ roads, to: 1 }), { k: "to", via: "estimate", roads: [{ via: "estimate", fit: "yes", why: "words" }, { via: "viewing_arrange", fit: "no", why: "facts" }] });
  assert.equal(through({ roads, to: 2 }).k, "clash", "当てはまらない道を指した番＝to が null と印");
  assert.equal(through({ roads, to: 0 }).k, "none");
  assert.equal(through({ roads: [roads[0]], to: 1 }).k, "unread", "形の誤り＝meta で null＝答案に欄なし");
  assert.equal(through(undefined).k, "unread", "答えなし");
  assert.equal(through({ roads, to: 1 }, null).k, "no_seg", "頼んでいない番");
});

t("元の番の近い行: 本線だけ（A3 と読めない型は外す）・前後 2分の中・一番近い・同じ近さは先の行・駅と次の駅（later[0].n）", () => {
  const at = Date.parse("2026-12-01T03:00:00.000Z");
  const iso = (ms: number) => new Date(at + ms).toISOString();
  // 表の読みと同じ時刻の順（order turn_at）
  const rows = [
    { turn_at: iso(-90_000), route_node: "hearing", later: [{ n: "pickup", d: 1 }], turn: null },
    { turn_at: iso(-20_000), route_node: "inquiry", later: [{ n: "hearing", d: 1 }], turn: undefined },
    { turn_at: iso(-10_000), route_node: "proposing", later: [{ n: "viewing_arrange", d: 2 }], turn: "followup" },
    { turn_at: iso(5_000), route_node: "pickup", later: [], turn: "" },
    { turn_at: iso(20_000), route_node: "estimate", later: [{ n: "viewing_arrange", d: 0.5 }, { n: "viewed", d: 3 }] },
  ];
  assert.deepEqual(routeFitTurnOf(rows, at), { found: true, cur: "inquiry", next: "hearing" }, "同じ 20秒は先の行（時刻の早い方）・A3（10秒）と読めない型（5秒）は外す");
  assert.deepEqual(routeFitTurnOf(rows.filter((r) => r.route_node !== "inquiry"), at), { found: true, cur: "estimate", next: "viewing_arrange" }, "近い方（20秒と90秒）・次の駅は later の1つ目");
  assert.deepEqual(routeFitTurnOf([{ turn_at: iso(ROUTE_FIT_TURN_NEAR_MS), route_node: "won", later: null }], at), { found: true, cur: "won", next: null }, "2分ちょうどは入る・later が無い＝次の駅なし");
  assert.deepEqual(routeFitTurnOf([{ turn_at: iso(ROUTE_FIT_TURN_NEAR_MS + 1), route_node: "won", later: [{ n: "x", d: 1 }] }], at), { found: false, cur: null, next: null }, "2分の外");
  assert.deepEqual(routeFitTurnOf([{ turn_at: "not a time", route_node: "won" }, { route_node: "won" }], at), { found: false, cur: null, next: null }, "時刻の読めない行");
  assert.deepEqual(routeFitTurnOf(rows, NaN), { found: false, cur: null, next: null }, "問題の時刻が読めない");
  assert.deepEqual(routeFitTurnOf([], at), { found: false, cur: null, next: null });
  assert.deepEqual(routeFitTurnOf([{ turn_at: iso(0), route_node: "", later: [{ n: "", d: 1 }] }], at), { found: true, cur: null, next: null }, "空の駅は null");
});

t("悪い入力の束: 何が来ても投げない・分母の足し算がそろう（作り物を決まった乱数で200行）", () => {
  let seed = 7;
  const rnd = (k: number) => { seed = (seed * 48271) % 2147483647; return seed % k; };
  const stations = [...Object.keys(ROUTE_NODES), "end:lost", "foo_station", "Bad", ""];
  const values: unknown[] = [null, undefined, 0, 1, 2, -1, "1", [], {}, "x"];
  const out: RouteFitNightRow[] = [];
  for (let i = 0; i < 200; i++) {
    const vias = Array.from({ length: rnd(4) }, () => stations[rnd(stations.length)]);
    const roads = rnd(5) === 0 ? values[rnd(values.length)] : vias.map((v, j) => (rnd(6) === 0 ? values[rnd(values.length)] : road(rnd(8) === 0 ? "zzz" : v, rnd(2) ? "yes" : "no", BRAIN_ROUTE_FIT_WHY[rnd(6)], j + 1)));
    const to = rnd(4) === 0 ? values[rnd(values.length)] : rnd(3) === 0 ? null : rnd(vias.length + 1);
    out.push({
      id: `z${i}`, rfc: rnd(10) === 0 ? values[rnd(values.length)] : vias.join(","), routeFit: rnd(10) === 0 ? values[rnd(values.length)] : { roads, to },
      marks: rnd(3) === 0 ? { [BRAIN_ROUTE_FIT_CLASH_MARK]: 1 } : rnd(5) === 0 ? values[rnd(values.length)] : {},
      dir: [null, "", DIR.viewing, DIR.apply, DIR.keep, DIR.answer_only, 3][rnd(7)], found: rnd(5) !== 0,
      cur: rnd(4) === 0 ? null : stations[rnd(stations.length)], next: rnd(4) === 0 ? null : stations[rnd(stations.length)],
    });
  }
  const s = routeFitNightOf(out);
  sums(s);
  assert.ok(s.unread > 0 && s.to > 0 && s.rows - s.shown > 0, "乱数の束で段なし・読めない・向かうが出る");
  assert.equal(routeFitNightLine("z", s).split("\n").length, 5);
  const both = routeFitNightOf([...out, ...SET]);
  sums(both);
  assert.equal(both.rows, 200 + SET.length);
});

console.log(`route-fit-night ok ${pass}`);
process.exitCode = 0;
