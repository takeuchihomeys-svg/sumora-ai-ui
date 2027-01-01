// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「最初の14日は、夜に1回だけ案A の読みで埋める」）: 夜の数の読み・足し・埋めの試験
// 実行: npx tsx scripts/lib/__tests__/weakness-night-counts.test.ts（全 PASS で exit 0）
//   縛る物: ①数の形の点検（崩れた数は欠け）②窓と印の読み ③直近14日は窓の終わりで切る・欠け・埋め・同じ窓は1つ
//   ④埋める晩の選び（数・印のある晩は触らない・記録の数を持つ）⑤点検（合わない所を全部出す）⑥数え直しは夜の入口と同じ順・20時間の決まり
//   ⑦書く物は足すだけ（ほかの欄・元を変えない）⑧手で埋める時間 ⑨台本が夜の入口と同じ関数を使い、合う晩だけ書き、会話 id を出さない
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { YUMA_CONVERSATION_ID, isTestConversation } from "../../../app/lib/test-conversations";
import {
  LINK_HITS_MIN_MS, NIGHT_COUNTS_CRON, NIGHT_FILL_MARK, NIGHT_LOG_SELECT, byKeyOf, byKindOf, fillCheckOf, fillWindowOk, flatOfResult, nightCountRowOf,
  nightsToFill, recentCountsOf, recountNight, withNightCounts, type FillTarget, type NightCountRow, type RecountDeps,
} from "../weakness-night-counts";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const H = 3_600_000, D = 86_400_000;

// ① 数の形
eq(byKeyOf({ "unknown:knowledge-gap": 3, "watch-break:staff_todo": 0 }), { "unknown:knowledge-gap": 3, "watch-break:staff_todo": 0 }, "正しい形はそのまま");
for (const [bad, why] of [
  [{ "Unknown:X": 1 }, "大文字の鍵"], [{ "unknown:knowledge-gap": -1 }, "負の数"], [{ "unknown:knowledge-gap": 1.5 }, "整数でない"],
  [{ "unknown:knowledge-gap": "3" }, "字の数"], [[1, 2], "配列"], [null, "null"], ["x", "字"], [{ "unknown:knowledge-gap": 2, "a b": 1 }, "1つでも崩れた鍵"],
] as Array<[unknown, string]>) ok(byKeyOf(bad) === null, `崩れた形は null（${why}）`);
eq(byKeyOf({}), {}, "空の数は空（その晩は弱い所が出なかった）");

// ② 窓と印
const rj = (from: string, to: string, w: Record<string, unknown> | null, extra: Record<string, unknown> = {}) =>
  ({ links: { staff_todo: { checked: 3, broken: 1, byType: { stale_pending: 1 } } }, unknowns: { from, byKind: { material_missing: 6, watch_break: 1 }, ...(w ? { weaknesses: w } : {}) }, unknowns_to: to, unknowns_self_report: 6, unknowns_prod_miss: 0, ...extra });
{
  const f = flatOfResult("r1", rj("2026-12-30T12:05:25.975Z", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7, byKey: { "unknown:knowledge-gap": 2 }, byKeyFill: `${NIGHT_FILL_MARK} 2027-01-01T13:00:00.000Z` }));
  const r = nightCountRowOf(f)!;
  eq([r.id, r.fromMs, r.toMs, r.byKey, r.filled], ["r1", Date.parse("2026-12-30T12:05:25.975Z"), Date.parse("2026-12-31T12:05:26.110Z"), { "unknown:knowledge-gap": 2 }, true], "窓・数・埋めの印を読む");
  ok(nightCountRowOf(flatOfResult("r2", rj("2026-12-30T12:05:25.975Z", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7, byKey: {} })))!.filled === false, "印の無い数は生の回");
  ok(nightCountRowOf(flatOfResult("r3", rj("2026-12-30T12:05:25.975Z", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7, byKey: { "A B": 1 }, byKeyFill: NIGHT_FILL_MARK })))!.byKey === null, "崩れた数は欠け（印があっても）");
  ok(nightCountRowOf(flatOfResult("r4", rj("2026-12-30T12:05:25.975Z", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7, byKey: {}, byKeyFill: "fill@0 x" })))!.filled === false, "違う印は埋めと数えない");
  ok(nightCountRowOf(flatOfResult("r5", { link: 1 })) === null, "分からない事を集めていない回は null");
  ok(nightCountRowOf(flatOfResult("r6", rj("2026-12-31T12:05:26.110Z", "2026-12-31T12:05:26.110Z", null))) === null, "長さ0の窓は null");
  ok(nightCountRowOf(flatOfResult("r7", null)) === null && nightCountRowOf({}) === null, "空の行は null");
  ok(NIGHT_LOG_SELECT.includes("u_from:result_json->unknowns->>from") && NIGHT_LOG_SELECT.includes("u_to:result_json->>unknowns_to")
    && NIGHT_LOG_SELECT.includes("by_key:result_json->unknowns->weaknesses->byKey") && NIGHT_LOG_SELECT.includes("by_key_fill:result_json->unknowns->weaknesses->>byKeyFill"), "朝の読みの列は flatOfResult と同じ道");
  ok(!NIGHT_LOG_SELECT.split(",").includes("result_json"), "朝は result_json の全体を読まない");
}

// ③ 直近14日
{
  const now = Date.parse("2027-01-15T22:00:00.000Z"); // JST 01/16 07:00（朝の結び）
  const night = (toIso: string, byKey: Record<string, number> | null, filled = false, hours = 24): NightCountRow => ({ id: toIso, fromMs: Date.parse(toIso) - hours * H, toMs: Date.parse(toIso), byKey, filled });
  const rows: Array<NightCountRow | null> = [
    night("2027-01-01T22:00:00.000Z", { "unknown:knowledge-gap": 100 }),   // 窓の終わりがちょうど14日前＝入れない
    night("2027-01-01T22:00:01.000Z", { "unknown:knowledge-gap": 1 }, true), // 14日前の1秒後＝入れる（窓の始まりが前でも）
    night("2027-01-05T12:05:00.000Z", null),                                 // 数の無い晩＝欠け
    night("2027-01-07T12:05:00.000Z", { "unknown:knowledge-gap": 2, "watch-break:staff_todo": 1 }, false, 48), // 前の晩が落ちて48時間の窓
    night("2027-01-07T12:05:00.000Z", null, false, 48),                      // 同じ窓の2行目（やり直し）＝数のある方だけ
    night("2027-01-15T22:00:00.000Z", { "watch-break:staff_todo": 4 }),     // 今ちょうど＝入れる
    night("2027-01-15T22:00:01.000Z", { "watch-break:staff_todo": 50 }),    // 先の時刻＝入れない
    null,
  ];
  const r = recentCountsOf(rows, now);
  eq(r.byKey, { "unknown:knowledge-gap": 3, "watch-break:staff_todo": 5 }, "窓の終わりが (now−14日, now] の晩だけ足す");
  eq([r.days, r.nights, r.filled, r.missing, r.hours], [14, 4, 1, 1, 24 + 24 + 48 + 24], "晩・埋め・欠け・窓の時間");
  const r9 = recentCountsOf(rows, now, 9);
  eq([r9.nights, r9.byKey], [2, { "unknown:knowledge-gap": 2, "watch-break:staff_todo": 5 }], "日数を変えると窓も変わる（9日＝01/07 の48時間の窓と今の晩）");
  eq(recentCountsOf([], now), { days: 14, byKey: {}, nights: 0, filled: 0, missing: 0, hours: 0 }, "行が無ければ0の晩");
  const rev = recentCountsOf([...rows].reverse(), now);
  eq(rev, r, "並びに依らない（同じ窓は数のある方）");
}

// ④ 埋める晩の選び
{
  const now = Date.parse("2027-01-01T14:00:00.000Z"); // JST 01/01 23:00
  const mk = (id: string, toIso: string, w: Record<string, unknown> | null, extra: Record<string, unknown> = {}, ok2: boolean | null = true) =>
    ({ id, ok: ok2, result_json: rj(new Date(Date.parse(toIso) - D).toISOString(), toIso, w, extra) });
  const rows = [
    mk("old", "2026-12-17T12:05:00.000Z", { rows: 1, hits: 7 }),                        // 15日より前
    mk("a", "2026-12-17T14:00:01.000Z", { rows: 4, hits: 7 }),                          // 15日前の1秒後
    mk("has", "2026-12-20T12:05:00.000Z", { rows: 4, hits: 7, byKey: {} }),             // 数のある晩
    mk("bad", "2026-12-21T12:05:00.000Z", { rows: 4, hits: 7, byKey: { "A B": 1 } }),    // 崩れた数のある晩も触らない
    mk("fill", "2026-12-22T12:05:00.000Z", { rows: 4, hits: 7, byKeyFill: "fill@1 x" }), // 印だけの晩も触らない
    mk("err", "2026-12-23T12:05:00.000Z", { error: "brain_weaknesses 書き: x" }, { unknowns_self_report_error: "x", unknowns_self_report: undefined }),
    mk("skip", "2026-12-24T12:05:00.000Z", { rows: 0, hits: 0, skipped: "BRAIN_WEAKNESS_LEDGER is off" }, { unknowns_prod_miss: undefined }),
    mk("failed", "2026-12-25T12:05:00.000Z", { rows: 4, hits: 7 }, {}, false),          // 落ちた回
    mk("noW", "2026-12-26T12:05:00.000Z", null),                                        // weaknesses の無い回
    { id: "noU", ok: true, result_json: { links: {}, unknowns_error: "x" } },           // 分からない事を集められなかった回
    mk("b", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7 }),
    mk("future", "2027-01-01T14:00:01.000Z", { rows: 4, hits: 7 }),
  ];
  const ts = nightsToFill(rows, now);
  eq(ts.map((t) => t.id), ["a", "err", "skip", "b"], "数・印・崩れた数のある晩、落ちた回、窓の外、weaknesses の無い回は選ばない");
  const b = ts.find((t) => t.id === "b")!;
  eq([b.fromIso, b.toIso, b.byKind, b.selfReport, b.prodMiss, b.weakHits], ["2026-12-30T12:05:26.110Z", "2026-12-31T12:05:26.110Z", { material_missing: 6, watch_break: 1 }, 6, 0, 7], "記録の窓と数を持つ");
  eq(b.links, { staff_todo: { checked: 3, broken: 1, byType: { stale_pending: 1 } } }, "つなぎの数（links）を持つ");
  const e = ts.find((t) => t.id === "err")!, s = ts.find((t) => t.id === "skip")!;
  eq([e.selfReport, e.weakHits, s.prodMiss, s.weakHits], [null, null, null, null], "回していない・落ちた入口は null（数え直しでも足さない）・表に書けなかった晩は弱い所の数を比べない");
  eq(nightsToFill(rows, now, 7).map((t) => t.id), ["b"], "日数を変えると選ぶ晩も変わる");
}

// ⑤ 点検
{
  const t = { byKind: { material_missing: 6, watch_break: 1 }, selfReport: 6, prodMiss: 0, weakHits: 7 };
  eq(fillCheckOf(t, { byKind: { watch_break: 1, material_missing: 6 }, selfReport: 6, prodMiss: 0, weakHits: 7 }), { ok: true, why: [] }, "全部合えば合う");
  const bad = fillCheckOf(t, { byKind: { material_missing: 5, watch_break: 1, staff_only_fact: 1 }, selfReport: 5, prodMiss: 1, weakHits: 6 });
  eq(bad, { ok: false, why: ["material_missing 記録 6・今 5", "staff_only_fact 記録 0・今 1", "自己申告 記録 6・今 5", "本番の外れ 記録 0・今 1", "弱い所の数 記録 7・今 6"] }, "合わない所を全部出す（種類は両方の和で見る）");
  eq(fillCheckOf({ byKind: {}, selfReport: null, prodMiss: null, weakHits: null }, { byKind: {}, selfReport: 9, prodMiss: 9, weakHits: 9 }), { ok: true, why: [] }, "記録に無い数は比べない");
  ok(!fillCheckOf({ byKind: {}, selfReport: null, prodMiss: null, weakHits: null }, { byKind: { knowledge_gap: 1 }, selfReport: 0, prodMiss: 0, weakHits: 1 }).ok, "記録に無い種類が今出たら合わない");
}

// ⑥ 数え直し（夜の入口と同じ順・20時間の決まり・記録で回していない入口は足さない・テストの会話は byKey から外す）
eq(byKindOf([{ kind: "a" }, { kind: "b" }, { kind: "a" }]), { a: 2, b: 1 }, "種類ごとの数");
eq(byKindOf([]), {}, "無ければ空");
const recountCases = async () => {
  const C1 = "00000000-0000-4000-8000-000000000001";
  const calls: string[] = [];
  const deps = (o: Partial<RecountDeps> = {}): RecountDeps => ({
    loadTurn: async (a, b) => { calls.push(`turn ${a} ${b}`); return [
      { kind: "low_confidence_reason", key: "fc_warn", ref: { conversation_id: C1 } },
      { kind: "staff_only_fact", key: "vacancy", ref: { conversation_id: YUMA_CONVERSATION_ID } },
    ]; },
    loadSelf: async (a, b) => { calls.push(`self ${a} ${b}`); return [{ kind: "knowledge_gap", key: "kg:a", ref: { conversation_id: C1 } }, { kind: "knowledge_gap", key: "kg:b", ref: { conversation_id: C1 } }]; },
    loadProd: async () => { calls.push("prod"); return []; },
    linkHits: (links) => { calls.push(`link ${Object.keys(links).join(",")}`); return [{ kind: "watch_break", key: "staff_todo:stale_pending", ref: {} }]; },
    isTest: isTestConversation,
    ...o,
  });
  const t: FillTarget = { id: "x", fromIso: "2026-12-30T12:05:25.975Z", toIso: "2026-12-31T12:05:26.110Z", links: { staff_todo: { byType: { stale_pending: 1 } } },
    byKind: { low_confidence_reason: 1, staff_only_fact: 1, knowledge_gap: 2, watch_break: 1 }, selfReport: 2, prodMiss: 0, weakHits: 5 };
  const r = await recountNight(t, deps());
  eq(calls, [`turn ${t.fromIso} ${t.toIso}`, "link staff_todo", `self ${t.fromIso} ${t.toIso}`, "prod"], "夜の入口と同じ順・同じ窓で読む");
  eq(r.counts, { byKey: { "unknown:low-confidence:fc_warn": 1, "unknown:knowledge-gap": 2, "watch-break:staff_todo": 1 }, testDropped: 1 }, "テストの会話の印は byKey から外す");
  eq([r.check, r.sources], [{ ok: true, why: [] }, { turn: 2, link: 1, self: 2, prod: 0 }], "点検は外す前の数で記録と比べる");
  calls.length = 0;
  const short = await recountNight({ ...t, fromIso: new Date(Date.parse(t.toIso) - LINK_HITS_MIN_MS + 1).toISOString() }, deps());
  ok(!calls.some((c) => c.startsWith("link")) && short.sources.link === 0 && !short.check.ok, "20時間未満の窓はつなぎの切れを足さない（記録に watch_break があれば合わない）");
  calls.length = 0;
  const just = await recountNight({ ...t, fromIso: new Date(Date.parse(t.toIso) - LINK_HITS_MIN_MS).toISOString() }, deps());
  ok(calls.some((c) => c.startsWith("link")) && just.sources.link === 1, "ちょうど20時間の窓は足す");
  calls.length = 0;
  const noIntake = await recountNight({ ...t, selfReport: null, prodMiss: null, byKind: { low_confidence_reason: 1, staff_only_fact: 1, watch_break: 1 }, weakHits: 3 }, deps());
  ok(!calls.some((c) => c.startsWith("self") || c === "prod") && noIntake.check.ok, "記録で回していない自己申告・本番の外れは読まない・足さない");
  const mism = await recountNight(t, deps({ loadSelf: async () => [{ kind: "knowledge_gap", key: "kg:a", ref: { conversation_id: C1 } }] }));
  eq(mism.check.why, ["knowledge_gap 記録 2・今 1", "自己申告 記録 2・今 1", "弱い所の数 記録 5・今 4"], "今の読みが記録と違えば合わない");
  ok(LINK_HITS_MIN_MS === 20 * H, "20時間");
};

// ⑦ 書く物
{
  const base = rj("2026-12-30T12:05:25.975Z", "2026-12-31T12:05:26.110Z", { rows: 4, hits: 7 });
  const snap = JSON.stringify(base);
  const out = withNightCounts(base, { byKey: { "unknown:knowledge-gap": 2 }, testDropped: 1 }, "2027-01-01T13:00:00.000Z")!;
  ok(JSON.stringify(base) === snap, "元の result_json は書き換えない");
  const w = (out.unknowns as { weaknesses: Record<string, unknown> }).weaknesses;
  eq(w, { rows: 4, hits: 7, byKey: { "unknown:knowledge-gap": 2 }, testDropped: 1, byKeyFill: "fill@1 2027-01-01T13:00:00.000Z" }, "weaknesses に数・外した数・印を足す");
  const strip = JSON.parse(JSON.stringify(out));
  delete strip.unknowns.weaknesses.byKey; delete strip.unknowns.weaknesses.testDropped; delete strip.unknowns.weaknesses.byKeyFill;
  eq(strip, base, "ほかの欄は1つも変えない");
  const r = nightCountRowOf(flatOfResult("x", out))!;
  eq([r.byKey, r.filled], [{ "unknown:knowledge-gap": 2 }, true], "書いた物を朝の読みが埋めの晩として読める");
  ok(withNightCounts(out, { byKey: {}, testDropped: 0 }, "t") === null, "埋めた晩には書かない（1回だけ）");
  ok(withNightCounts(rj("a", "b", { rows: 1, hits: 1, byKey: {} }), { byKey: {}, testDropped: 0 }, "t") === null, "生の数のある晩には書かない");
  ok(withNightCounts(rj("a", "b", null), { byKey: {}, testDropped: 0 }, "t") === null, "weaknesses の無い晩には書かない");
  ok(withNightCounts(base, { byKey: { "A B": 1 }, testDropped: 0 }, "t") === null, "崩れた数は書かない");
  ok(withNightCounts(base, { byKey: {}, testDropped: -1 }, "t") === null && withNightCounts(base, { byKey: {}, testDropped: 0.5 }, "t") === null, "外した数が崩れていれば書かない");
  ok(withNightCounts(null, { byKey: {}, testDropped: 0 }, "t") === null && withNightCounts([], { byKey: {}, testDropped: 0 }, "t") === null, "形の無い物には書かない");
}

// ⑧ 手で埋める時間（JST 22〜6時・7:30〜9時）
{
  const at = (hhmm: string) => Date.parse(`2027-01-01T${hhmm}:00+09:00`);
  for (const [hm, want] of [["21:59", false], ["22:00", true], ["23:59", true], ["00:00", true], ["05:59", true], ["06:00", false], ["07:29", false], ["07:30", true], ["08:59", true], ["09:00", false], ["15:00", false]] as Array<[string, boolean]>) {
    ok(fillWindowOk(at(hm)) === want, `JST ${hm} は ${want ? "埋めてよい" : "埋めない"}`);
  }
}

// ⑨ 台本の配線（夜の入口と同じ関数・合う晩だけ書く・夜だけ・会話 id を出さない）
{
  const root = join(__dirname, "..", "..", "..");
  const src = readFileSync(join(root, "scripts", "weakness-night-counts-fill.ts"), "utf8");
  for (const f of ["loadTurnUnknowns(sb, a, b)", "loadSelfReportHits(sb, a, b)", "loadProdMissHits(sb, a, b)", "unknownsFromLinkSummary(", "isTest: isTestConversation", "recountNight("]) ok(src.includes(f), `台本が夜の入口と同じ関数を使う: ${f}`);
  ok(/if \(!fillWindowOk\(nowMs\)\) \{[^\n]*return 2; \}/.test(src), "夜でなければ止まる（exit 2）");
  ok(src.indexOf("fillWindowOk(nowMs)") > 0 && src.indexOf("fillWindowOk(nowMs)") < src.indexOf("createClient(url, key") && src.indexOf("createClient(url, key") < src.indexOf(`.from("cron_run_logs")`), "時間の関所は DB を開く前");
  ok(/if \(r\.check\.ok\) \{[\s\S]*if \(write\) \{[\s\S]*withNightCounts\(/.test(src), "書くのは点検が合う晩と --write の時だけ・書く物は withNightCounts");
  ok(src.indexOf("select(\"result_json\").eq(\"id\", t.id)") > 0 && src.indexOf("select(\"result_json\").eq(\"id\", t.id)") < src.indexOf(".update({ result_json: next }"), "書く直前に読み直す");
  ok(!/console\.(log|error)\([^\n]*(conversation_id|conversationId|\.ref\b)/.test(src), "会話 id を出さない");
  ok(src.includes(`eq("cron_name", NIGHT_COUNTS_CRON)`) && NIGHT_COUNTS_CRON === "link-brain-watch", "夜の入口の記録だけ読む");
  const route = readFileSync(join(root, "app", "api", "cron", "link-brain-watch", "route.ts"), "utf8");
  ok(route.includes("nowMs - Date.parse(fromIso) >= 20 * 3_600_000 ? unknownsFromLinkSummary("), "夜の入口の20時間の決まりが LINK_HITS_MIN_MS と同じ（変えたら両方）");
  ok(route.includes(`startCronLog("link-brain-watch")`), "夜の入口の記録の名前が NIGHT_COUNTS_CRON と同じ");
  const order = ["await lastUnknownsTo(nowMs)", "unknownsFromLinkSummary(s, BREAK_JA, LINK_JA)", "loadSelfReportHits(supabase, fromIso, toIso)", "loadProdMissHits(supabase, fromIso, toIso)", "collectBrainUnknowns(supabase, fromIso, toIso, extra"];
  const pos = order.map((s) => route.indexOf(s));
  ok(pos.every((p, i) => p > 0 && (i === 0 || p > pos[i - 1])), "夜の入口の順（窓 → つなぎ → 自己申告 → 本番の外れ → 集め）が数え直しと同じ");
  ok(route.includes("out.unknowns = { from: fromIso, ...u };") && route.includes("out.unknowns_to = toIso;") && route.includes("out.unknowns_self_report = h.length;") && route.includes("out.unknowns_prod_miss = h.length;"),
    "夜の入口が窓（unknowns.from・unknowns_to）と入口の数を記録に残す（埋めの点検がそれを読む）");
}

recountCases()
  .then(() => console.log(`weakness-night-counts: ALL PASS（${n}）`))
  .catch((e) => { console.error(e); process.exit(1); });
