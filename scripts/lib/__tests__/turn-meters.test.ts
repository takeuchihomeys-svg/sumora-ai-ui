// scripts/lib/__tests__/turn-meters.test.ts — 番の時点の5つのメーター（台帳 #878・作り物の会話だけ・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/turn-meters.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TURN_METERS_VERSION, aixAsOf, liftSplitOf, meterFactsOf, meterLiftOf, meterScoresOf, tasksAsOf, turnMetersOf, turnSilentWhyOf, viewedAsOf, type MeterMsgIn, type TurnMeters, type TurnMetersInput } from "../turn-meters";
import { backdataOf, backdataSrcOf } from "../turn-backdata";
import { GRASP_DICT_VERSION } from "../../../app/lib/grasp-dictionary";
import type { LedgerAixRow, LedgerTask } from "../../../app/lib/action-ledger";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

const H = 3_600_000, D = 24 * H;
const T0 = Date.parse("2026-11-02T01:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
// 作り物の会話（名前・物件名は作り物・本文の一節がメーターに漏れないかを見るための目印を入れる）
const msgs: MeterMsgIn[] = [
  { sender: "customer", text: "はじめまして、ミドリ町のお部屋を探しています", atMs: T0 },
  { sender: "staff", text: "お問い合わせありがとうございます。条件を伺えますか", atMs: T0 + 10 * 60_000 },
  { sender: "customer", text: "家賃は8万円までで、初期費用はいくらですか？", atMs: T0 + 2 * H },
  { sender: "staff", text: "ご希望に合うお部屋をお探しして、明日までにお送り致します", atMs: T0 + 3 * H },
  { sender: "staff", text: "物件をお送りします", atMs: T0 + D, isAix: true },
  { sender: "customer", text: "ありがとうございます！ユニーク文言ゼブラ、内覧できますか？", atMs: T0 + D + 2 * H },
];
const SEND = T0 + D + 3 * H; // 竹内さんの送信（この時刻より前だけ使う）
const aix: LedgerAixRow[] = [
  { aix_type: "property_send", created_at: iso(T0 + D - 60_000), sent_at: iso(T0 + D), generated_text: "テスト荘ゼブラ 101号室", property_names: ["テスト荘ゼブラ"] },
];
const tasks: LedgerTask[] = [{ task_type: "property_send", status: "pending", created_at: iso(T0 + 3 * H), completed_at: null, result: null }];
const base: TurnMetersInput = { sendMs: SEND, msgs, aix, tasks, node: "proposing", branch: null, postApply: false, viewedAt: null };
// 送信の後の出来事（未来）: 後の通・後で作った AIX・後で済んだやること
const future: TurnMetersInput = {
  ...base,
  msgs: [...msgs, { sender: "customer", text: "申し込みます！審査はいつですか", atMs: SEND + H }, { sender: "staff", text: "承知致しました", atMs: SEND + 2 * H }],
  aix: [...aix, { aix_type: "viewing_invite", created_at: iso(SEND + H), sent_at: iso(SEND + H) }],
  tasks: [{ ...tasks[0], status: "completed", completed_at: iso(SEND + 30 * 60_000) }],
};

t("未来を使わない: 送信の後の通・AIX・やることを足しても、その番の時点のメーターは同じ", () => {
  const a = turnMetersOf(base), b = turnMetersOf(future);
  assert.ok(a, "作れる");
  assert.deepEqual(b, a);
});
t("その時点の AIX とやること: 送信の後に送った AIX は「まだ送っていない」・後で作った物は無い・後で済んだやることは pending に戻す", () => {
  const rows: LedgerAixRow[] = [
    { aix_type: "property_send", created_at: iso(SEND - H), sent_at: iso(SEND + H) },
    { aix_type: "estimate_send", created_at: iso(SEND + 60_000), sent_at: iso(SEND + 2 * 60_000) },
    { aix_type: "check_result", created_at: iso(SEND - 2 * H), sent_at: iso(SEND - H) },
  ];
  const a = aixAsOf(rows, SEND);
  assert.equal(a.length, 2);
  assert.equal(a[0].sent_at, null);
  assert.equal(a[1].sent_at, iso(SEND - H));
  const ts = tasksAsOf([{ task_type: "estimate_sheet", status: "completed", created_at: iso(SEND - H), completed_at: iso(SEND + H), result: "done" }, { task_type: "property_check", status: "pending", created_at: iso(SEND + H) }], SEND);
  assert.deepEqual(ts, [{ task_type: "estimate_sheet", status: "pending", created_at: iso(SEND - H), completed_at: null, result: null }]);
});
t("5つの形: ①進みは本線の駅から・②信頼の数・③温度・④打った手・⑤見込みが札と数だけで出る", () => {
  const m = turnMetersOf(base)!;
  assert.equal(m.v, TURN_METERS_VERSION);
  assert.ok(m.progress && typeof m.progress.step === "number" && typeof m.progress.remaining === "number" && m.progress.total > 0, "①");
  assert.ok(m.trust.deep.includes("費用") && m.trust.deep.includes("内覧"), `②深い質問 ${m.trust.deep.join(",")}`);
  assert.ok(m.trust.reply_n >= 1 && typeof m.trust.reply_med_min === "number", "②返事の速さ");
  assert.ok(m.temp && ["高", "中", "低"].includes(String(m.temp.t)), "③温度");
  assert.ok(Array.isArray(m.acts), "④");
  assert.equal(m.prospect, null, "⑤ 内覧前・追客なし＝無し");
  const s = JSON.stringify(m);
  for (const w of ["ユニーク文言", "ゼブラ", "テスト荘", "ミドリ町", "8万円"]) assert.ok(!s.includes(w), `本文・物件名が漏れた: ${w}`);
});
t("⑤見込み: 送信より前に内覧が済んだ番は「内覧済み」・送信の後の内覧は数えない（viewedAsOf）", () => {
  const vAt = viewedAsOf([{ viewing_held_at: iso(SEND - 2 * D) }, { viewing_held_at: iso(SEND + D) }, { viewing_held_at: null }], SEND);
  assert.equal(vAt, iso(SEND - 2 * D));
  assert.equal(viewedAsOf([{ viewing_held_at: iso(SEND + D) }], SEND), null);
  assert.equal(viewedAsOf(null, SEND), null);
  const m = turnMetersOf({ ...base, viewedAt: vAt })!;
  assert.equal(m.prospect?.tier, "viewed");
});
t("分かれ道と悪い入力: 申込以降・送信より前の通が無い・送信の時刻が無い＝null／地図に無い駅は①が null", () => {
  assert.equal(turnMetersOf({ ...base, postApply: true }), null);
  assert.equal(turnMetersOf({ ...base, sendMs: T0 - 1 }), null);
  assert.equal(turnMetersOf({ ...base, sendMs: Number.NaN }), null);
  assert.equal(turnMetersOf({ ...base, node: "no_such_station" })!.progress, null);
  assert.equal(turnMetersOf({ ...base, node: null })!.progress, null);
});
t("表の行: meters を渡すと direction_detail.meters に入り、渡さない呼び方は欄を足さない・版は meters と grasp の両方を持つ", () => {
  const src = backdataSrcOf("mtest-20261226");
  assert.ok(src.includes(`|meters:${TURN_METERS_VERSION}|`) && src.endsWith(`|grasp:${GRASP_DICT_VERSION}`), src);
  const bm = msgs.map((m, k) => ({ id: `m${k}`, sender: m.sender, text: m.text, atMs: m.atMs }));
  const one = { nowMs: SEND + 3 * D, src, mapVersion: null, msgs: [...bm, { id: "send", sender: "staff", text: "ご案内致します", atMs: SEND }], sendIdx: bm.length, turn: { conv: "abcd1234", at: iso(T0 + D + 2 * H), station: "proposing" }, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null };
  const m = turnMetersOf(base);
  assert.deepEqual(backdataOf({ ...one, meters: m }).direction_detail?.meters, m);
  assert.equal("meters" in (backdataOf(one).direction_detail ?? {}), false);
});
t("埋める台本は meters を作って渡す（送信の時刻・地図の駅・申込以降・内覧の時刻）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8").split(/\r?\n/);
  assert.ok(src.some((l) => /turnMetersOf\(\{/.test(l)), "turnMetersOf を呼んでいない");
  assert.ok(src.some((l) => /viewedAt: viewedAsOf\(dealsBy\.get\(r\.conversation_id\), sendMs\)/.test(l)), "内覧の時刻をその時点で切っていない");
  assert.ok(src.some((l) => /grasp: g\.cell, meters,/.test(l)), "backdataOf に meters を渡していない");
});
t("照らす札: 作業員D の区切りと同じ線で札にする（数の中身・本文は入らない）", () => {
  const m: TurnMeters = {
    v: TURN_METERS_VERSION, progress: { step: 3, total: 7, remaining: 4, branch: null },
    trust: { kept: 2, late: 1, overdue: 0, open: 1, watch_kept: 0, watch_open: 0, chases: 0, reply_med_min: 45, reply_n: 3, deep: ["費用", "内覧"] },
    temp: { t: "高", why: ["急ぎ"], apply: "warm", flow: [] }, acts: [{ k: "properties_sent", n: 3, moved: 2, stopped: 0, silent: 1, other: 0, reply_med_min: 30 }], prospect: null,
  };
  const f = meterFactsOf(m);
  assert.equal(f["①申込まで残り"], "4駅以上"); assert.equal(f["②約束の遅れ・期日過ぎ"], "有り"); assert.equal(f["②返事の速さ（中央）"], "1時間未満");
  assert.equal(f["②深い質問の数"], "2"); assert.equal(f["②深い質問: 費用"], "聞いた"); assert.equal(f["②深い質問: 審査"], "聞いていない");
  assert.equal(f["④手の後に進んだ割合"], "34〜66%"); assert.equal(f["④手の後に返事なしの割合"], "1〜33%"); assert.equal(f["⑤内覧済み"], "まだ");
  const g = meterFactsOf({ ...m, progress: null, acts: [], trust: { ...m.trust, kept: 0, late: 0, open: 0, reply_med_min: null, deep: [] } });
  assert.equal("①申込まで残り" in g, false); assert.equal(g["②約束の遅れ・期日過ぎ"], "約束なし"); assert.equal(g["②返事の速さ（中央）"], "不明"); assert.equal("④手の後に進んだ割合" in g, false);
});
t("④の返事なしの訳: 間にスタッフの別の通が入った手・お客様の通がまだ無い手を分ける（メーターは直した数え方＝turn-meters@2）", () => {
  const w0 = turnSilentWhyOf(base)!;
  assert.deepEqual(w0, { n: w0.n, moved: w0.moved, silent: 0, noCustomerYet: 0, staffBetween: 0, other: 0 }, "返事が来た手は返事なしにしない");
  assert.ok(w0.n >= 1 && w0.moved >= 1, `手 ${w0.n}・進んだ ${w0.moved}`);
  // 物件を送った 30分後に別の通（お礼の一言）→ その後にお客様の前向きな返事＝台帳の決まりでは物件の送りは返事なし
  const burst: TurnMetersInput = { ...base, msgs: [...msgs.slice(0, 5), { sender: "staff", text: "ご不明点があればお気軽にどうぞ", atMs: T0 + D + 30 * 60_000 }, msgs[5]] };
  const wb = turnSilentWhyOf(burst)!, mb = turnMetersOf(burst)!;
  assert.ok(wb.silent >= 1 && wb.staffBetween === wb.silent && wb.noCustomerYet === 0, JSON.stringify(wb));
  // 2026-12-26（統括役の決め②）: メーターの ④ は台帳の none でもお客様の通がある手をその通で分け直す＝前向きな返事は進んだ・返事なしにしない
  assert.equal(mb.acts.reduce((s, a) => s + a.silent, 0), 0, "メーターは台帳の決まりの返事なしを数えない");
  assert.equal(mb.acts.reduce((s, a) => s + a.moved, 0), turnMetersOf(base)!.acts.reduce((s, a) => s + a.moved, 0), "間の通が無い時と同じく進んだ");
  // 送信の時点でまだお客様の通が無い（物件を送った 1時間後の番）＝台帳もメーターも返事なし
  const wp = turnSilentWhyOf({ ...base, sendMs: T0 + D + H })!;
  assert.ok(wp.silent >= 1 && wp.noCustomerYet === wp.silent && wp.staffBetween === 0, JSON.stringify(wp));
  assert.equal(turnMetersOf({ ...base, sendMs: T0 + D + H })!.acts.reduce((s, a) => s + a.silent, 0), wp.silent, "まだ返事が無い手だけ返事なし");
  assert.equal(turnSilentWhyOf({ ...base, postApply: true }), null);
});
t("④の数え方は1つの正本（relation-meters.actionSendsOf）を呼ぶ・試しの関数は残っていない", () => {
  const code = readFileSync(join(__dirname, "..", "turn-meters.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
  assert.ok(code.some((l) => /actionSendsOf\(\{ entries: a0\.ledger\.entries, msgs: a0\.mm, kind: k\.kind \}\)/.test(l)), "turnSilentWhyOf が正本の手の選び方を使っていない");
  assert.ok(!code.some((l) => /classifyCustomerResponse|turnBurstEffectOf/.test(l)), "分け直しを台本の側でもう1つ持っている");
  assert.equal(TURN_METERS_VERSION, "turn-meters@2");
});
t("学ばない並びの点: 設計の向き（近い・守った・速い・温かい・進んだ・内覧済みほど大きい）・数の無い所は null", () => {
  const m: TurnMeters = {
    v: TURN_METERS_VERSION, progress: { step: 8, total: 11, remaining: 3, branch: null },
    trust: { kept: 3, late: 1, overdue: 0, open: 0, watch_kept: 0, watch_open: 0, chases: 0, reply_med_min: 30, reply_n: 4, deep: ["費用", "内覧"] },
    temp: { t: "高", why: [], apply: "warm", flow: [] }, acts: [{ k: "properties_sent", n: 4, moved: 3, stopped: 0, silent: 1, other: 0, reply_med_min: 20 }], prospect: { tier: "viewed", drop: null },
  };
  const s = meterScoresOf(m);
  assert.equal(s["①申込までの近さ"], -3); assert.equal(s["②約束を守った割合"], 0.75); assert.equal(s["②返事の速さ"], -30); assert.equal(s["②深い質問の数"], 2);
  assert.equal(s["③温度"], 2); assert.equal(s["③申込の近さ"], 1); assert.equal(s["④手の後に進んだ割合"], 0.75); assert.equal(s["④手の後に返事が来た割合"], 0.75); assert.equal(s["⑤内覧済み"], 1);
  const e = meterScoresOf({ ...m, progress: null, temp: null, acts: [], prospect: null, trust: { ...m.trust, kept: 0, late: 0, reply_med_min: null } });
  for (const k of ["①申込までの近さ", "②約束を守った割合", "②返事の速さ", "③温度", "③申込の近さ", "④手の後に進んだ割合", "④手の後に返事が来た割合"]) assert.equal(e[k], null, k);
  assert.equal(e["⑤内覧済み"], 0);
  assert.ok(meterScoresOf({ ...m, temp: { ...m.temp!, t: "低" } })["③温度"]! < s["③温度"]!, "低いほど小さい");
});
t("前と後の期間で照らす: 両方で向きが同じ札だけ holds・逆は false・少ない札は null", () => {
  const mk = (late: boolean, y: boolean, a: string, c: string) => ({ facts: { A: a, C: c }, y, late });
  const xs = [
    ...Array.from({ length: 40 }, (_, k) => mk(false, k < 30, "x", k < 30 ? "u" : "v")), ...Array.from({ length: 40 }, (_, k) => mk(false, k < 8, "z", "v")),
    ...Array.from({ length: 40 }, (_, k) => mk(true, k < 28, "x", "v")), ...Array.from({ length: 40 }, (_, k) => mk(true, k < 10, "z", k >= 10 ? "u" : "v")),
    ...Array.from({ length: 5 }, () => mk(true, true, "few", "v")),
  ];
  const L = meterLiftOf(xs, 20, 3);
  const c = (fact: string, value: string) => L.cells.find((x) => x.fact === fact && x.value === value)!;
  assert.equal(c("A", "x").holds, true, "x は両方で高い"); assert.equal(c("A", "z").holds, true, "z は両方で低い");
  assert.equal(c("A", "few").holds, null, "5番は少ない");
  assert.equal(c("C", "u").holds, false, "u は前は高く後は低い＝逆"); assert.equal(c("C", "u").inDiff, 52.5); assert.equal(c("C", "u").outDiff, -50.6);
  assert.equal(L.inN, 80); assert.equal(L.outN, 85);
  assert.ok(L.cells.every((x) => x.holds !== true || (x.inN >= 20 && x.outN >= 20 && Math.abs(x.inDiff!) >= 3 && Math.abs(x.outDiff!) >= 3)));
});
t("前と後の境目: 指定が無ければ真ん中の時刻（前と後がほぼ同じ数）・指定があればそれ・数の無い時は NaN", () => {
  const ats = [50, 10, 40, 20, 30, Number.NaN];
  assert.equal(liftSplitOf(ats, null), 30, "真ん中");
  const late = ats.filter((x) => Number.isFinite(x) && x >= liftSplitOf(ats, null)).length;
  assert.ok(late === 3 && ats.filter(Number.isFinite).length - late === 2, "前 2・後 3");
  assert.equal(liftSplitOf(ats, 15), 15, "指定");
  assert.equal(liftSplitOf(ats, Number.NaN), 30, "指定が読めない時は真ん中");
  assert.ok(Number.isNaN(liftSplitOf([], null)), "数が無い");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
