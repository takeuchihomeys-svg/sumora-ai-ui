// scripts/lib/__tests__/turn-backplan.test.ts — 番の時点の申込から逆算した計画と、実際に変わった駅・2手先の当たり（台帳 #745・作り物の会話だけ・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/turn-backplan.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TURN_BACKPLAN_VERSION, goalNorm, laterStationsOf, moveInAsOfTurn, planHitsOf, registeredMoveInAsOf, turnBackplanOf,
  type CondHistoryRow, type LaterStation, type LaterTurn, type MoveInAsOf, type TurnBackplanInput,
} from "../turn-backplan";
import { ledgerAsOfSend, TURN_METERS_VERSION, type MeterMsgIn } from "../turn-meters";
import { thickHitsOf } from "../backplan-hit";
import { backdataOf, backdataSrcOf, type BdMsg } from "../turn-backdata";
import { backplanPaceOf } from "../../../app/lib/route-backplan";
import { GRASP_DICT_VERSION } from "../../../app/lib/grasp-dictionary";
import type { LedgerAixRow, LedgerTask } from "../../../app/lib/action-ledger";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

const MIN = 60_000, H = 3_600_000, D = 24 * H;
const T0 = Date.parse("2026-11-02T01:00:00.000Z"); // JST 11/2 10:00
const iso = (ms: number) => new Date(ms).toISOString();
// 作り物の会話（名前・物件名は作り物・本文の一節が計画に漏れないかを見るための目印を入れる）
const msgs: MeterMsgIn[] = [
  { sender: "customer", text: "はじめまして、ミドリ町のお部屋を探しています", atMs: T0 },
  { sender: "staff", text: "お問い合わせありがとうございます。条件を伺えますか", atMs: T0 + 10 * MIN },
  { sender: "customer", text: "家賃は8万円までです", atMs: T0 + 2 * H },
  { sender: "staff", text: "ご希望に合うお部屋をお探しして、明日までにお送り致します", atMs: T0 + 3 * H },
  { sender: "staff", text: "物件をお送りします", atMs: T0 + D, isAix: true },
  { sender: "customer", text: "ありがとうございます！ユニーク文言ゼブラ、内覧できますか？", atMs: T0 + D + 2 * H },
];
const SEND = T0 + D + 3 * H; // 竹内さんの送信（JST 11/3 13:00・この時刻より前だけ使う）
const aix: LedgerAixRow[] = [
  { aix_type: "property_send", created_at: iso(T0 + D - MIN), sent_at: iso(T0 + D), generated_text: "テスト荘ゼブラ 101号室", property_names: ["テスト荘ゼブラ"] },
];
const tasks: LedgerTask[] = [{ task_type: "property_send", status: "pending", created_at: iso(T0 + 3 * H), completed_at: null, result: null }];
const noMove: MoveInAsOf = { ymd: null, days: null, src: null };
const base: TurnBackplanInput = { sendMs: SEND, msgs, aix, tasks, node: "proposing", branch: null, postApply: false, viewedAt: null, moveIn: noMove };

t("その番の計画: 内覧の希望の語がある提案中＝内覧ありの太い道・ゴール側は見積・送った物件の数はその時点の台帳と同じ・入居の日が無い＝期限なし", () => {
  const p = turnBackplanOf(base);
  assert.ok(p, "作れていない");
  assert.equal(p.v, TURN_BACKPLAN_VERSION);
  assert.equal(p.path, "内覧あり");
  assert.deepEqual(p.ahead, ["estimate", "viewing_arrange", "viewing_scheduled"]);
  assert.equal(p.goal, "estimate");
  assert.deepEqual(p.needs, { estimate: "まだ", viewing: "まだ", screening: "分からない" });
  const led = ledgerAsOfSend({ sendMs: SEND, msgs, aix, tasks, node: "proposing", branch: null, postApply: false, viewedAt: null });
  assert.ok(led);
  assert.equal(p.sent, led.ledger.facts.propertiesSentCount, "送った物件の数がその時点の行動台帳と違う");
  assert.ok(p.sent > 0, "AIX で送った物件が数えられていない");
  const pace = backplanPaceOf({ node: "proposing", path: "内覧あり", daysToMoveIn: null });
  assert.deepEqual(
    { d: p.days_to_move_in, s: p.mi_src, a: p.apply_in, pd: p.path_days, u: p.unknown_legs, o: p.outlook },
    { d: null, s: null, a: null, pd: pace.pathDays, u: pace.unknownLegs, o: "期限なし" },
  );
});
t("札と数だけ: 欄は決まった12個・お客様の文と物件名は入らない", () => {
  const p = turnBackplanOf(base)!;
  assert.deepEqual(Object.keys(p), ["v", "path", "ahead", "goal", "needs", "sent", "days_to_move_in", "mi_src", "apply_in", "path_days", "unknown_legs", "outlook"]);
  const s = JSON.stringify(p);
  for (const w of ["ゼブラ", "ミドリ町", "内覧できますか", "8万円", "テスト荘"]) assert.ok(!s.includes(w), `「${w}」が漏れた`);
});
t("作らない番は null: 分かれ道・申込以降・駅が無い・地図に無い駅・申込準備と申込・送信の時刻が読めない・送信より前に通が無い", () => {
  assert.equal(turnBackplanOf({ ...base, branch: "brought_property" }), null);
  assert.equal(turnBackplanOf({ ...base, postApply: true }), null);
  assert.equal(turnBackplanOf({ ...base, node: null }), null);
  assert.equal(turnBackplanOf({ ...base, node: "no_such_station" }), null);
  assert.equal(turnBackplanOf({ ...base, node: "apply_prep" }), null);
  assert.equal(turnBackplanOf({ ...base, node: "applying" }), null);
  assert.equal(turnBackplanOf({ ...base, sendMs: Number.NaN }), null);
  assert.equal(turnBackplanOf({ ...base, sendMs: T0 - 1 }), null);
});
t("未来を使わない: 送信の後の通（申込の意思）・後で作った見積の AIX・後で済んだやることを足しても、その番の計画は同じ", () => {
  const future: TurnBackplanInput = {
    ...base,
    msgs: [...msgs, { sender: "customer", text: "この部屋で申し込みたいです", atMs: SEND + H }, { sender: "staff", text: "承知致しました", atMs: SEND + 2 * H }],
    aix: [...aix, { aix_type: "estimate_sheet", created_at: iso(SEND + H), sent_at: iso(SEND + H) }],
    tasks: [{ ...tasks[0], status: "completed", completed_at: iso(SEND + 30 * MIN) }],
  };
  assert.deepEqual(turnBackplanOf(future), turnBackplanOf(base));
});
t("見積を送った後の番: 見積の了承は「分からない」（材料と同じ要る物の読み）", () => {
  const p = turnBackplanOf({ ...base, aix: [...aix, { aix_type: "estimate_sheet", created_at: iso(SEND - 2 * H), sent_at: iso(SEND - 2 * H + MIN) }] })!;
  assert.equal(p.needs.estimate, "分からない");
});
t("申込の意思（今のお客様の束）で内覧の希望が無い＝内覧なしの道（見積→申込準備・ゴール側は申込準備・内覧の要る物なし）", () => {
  const m2: MeterMsgIn[] = [...msgs.slice(0, 5), { sender: "customer", text: "この部屋で申し込みたいです", atMs: T0 + D + 2 * H }];
  const p = turnBackplanOf({ ...base, msgs: m2 })!;
  assert.equal(p.path, "内覧なし");
  assert.deepEqual(p.ahead, ["estimate", "apply_prep"]);
  assert.equal(p.goal, "apply_prep");
  assert.equal(p.needs.viewing, null);
});
t("内覧の希望はお客様の新しい12通だけで読む（brain-core と同じ・13通前の「内覧」は数えない）", () => {
  const mk = (fillers: number): MeterMsgIn[] => [
    { sender: "customer", text: "内覧したいです", atMs: T0 },
    { sender: "staff", text: "かしこまりました", atMs: T0 + MIN },
    ...Array.from({ length: fillers }, (_, k): MeterMsgIn => ({ sender: "customer", text: "はい", atMs: T0 + (2 + k) * MIN })),
    { sender: "staff", text: "物件をお送りします", atMs: T0 + D, isAix: true },
    { sender: "customer", text: "この部屋で申し込みたいです", atMs: T0 + D + 2 * H },
  ];
  assert.equal(turnBackplanOf({ ...base, msgs: mk(11) })!.path, "内覧なし", "お客様の13通前の内覧の語を数えた");
  assert.equal(turnBackplanOf({ ...base, msgs: mk(10) })!.path, "内覧あり", "お客様の12通の内の内覧の語を数えていない");
});
t("内覧済み: 相談の台帳の内覧の時刻（送信より前）があれば内覧の要る物は「済み」", () => {
  const p = turnBackplanOf({ ...base, viewedAt: iso(T0 + 5 * H) })!;
  assert.equal(p.needs.viewing, "済み");
});
t("入居まで45日の番: 申込の幅は15〜31日後・間に合い方は駅の日数（route-backplan.backplanPaceOf）と同じ", () => {
  const p = turnBackplanOf({ ...base, moveIn: { ymd: "2026-12-18", days: 45, src: "registered" } })!;
  const pace = backplanPaceOf({ node: "proposing", path: "内覧あり", daysToMoveIn: 45 });
  assert.equal(p.days_to_move_in, 45);
  assert.equal(p.mi_src, "registered");
  assert.deepEqual(p.apply_in, { from: 15, to: 31 });
  assert.equal(p.outlook, pace.outlook);
  assert.equal(p.outlook, "ちょうど");
});

// ─── 登録の条件の入居の時期（その時点の値） ───
const CREATED = "2026-10-01T00:00:00+00:00";
const hist: CondHistoryRow[] = [
  { changed_field: "move_in_time", old_value: "2027年2月", new_value: "2027年3月", created_at: "2026-10-20T00:00:00+00:00" },
  { changed_field: "rent", old_value: "8万", new_value: "9万", created_at: "2026-10-12T00:00:00+00:00" },
  { changed_field: "move_in_time", old_value: "2027年1月", new_value: "2027年2月", created_at: "2026-10-10T00:00:00+00:00" },
];
t("登録の条件の入居の時期: 作る前は無い・最初の変更の前は作った時の値・その時刻までの最後の変更・入居の時期でない変更は見ない（並びが逆でも同じ）", () => {
  const at = (s: string) => registeredMoveInAsOf({ current: "2027年3月", createdAt: CREATED, history: hist }, Date.parse(s));
  assert.deepEqual(at("2026-09-30T00:00:00Z"), { value: null, setAt: null });
  assert.deepEqual(at("2026-10-05T00:00:00Z"), { value: "2027年1月", setAt: "2026-10-01T00:00:00.000Z" });
  assert.deepEqual(at("2026-10-13T00:00:00Z"), { value: "2027年2月", setAt: "2026-10-10T00:00:00.000Z" });
  assert.deepEqual(at("2026-10-25T00:00:00Z"), { value: "2027年3月", setAt: "2026-10-20T00:00:00.000Z" });
});
t("登録の条件の入居の時期: 変更の行が無い＝今の値・作った時刻が無い／読めない時刻は無い・時刻は ISO（…Z）にそろえる", () => {
  assert.deepEqual(registeredMoveInAsOf({ current: "2027年1月", createdAt: CREATED, history: [] }, Date.parse("2026-11-01T00:00:00Z")), { value: "2027年1月", setAt: "2026-10-01T00:00:00.000Z" });
  assert.deepEqual(registeredMoveInAsOf({ current: "2027年1月", createdAt: null, history: [] }, Date.parse("2026-11-01T00:00:00Z")), { value: null, setAt: null });
  assert.deepEqual(registeredMoveInAsOf({ current: "2027年1月", createdAt: CREATED, history: [] }, Number.NaN), { value: null, setAt: null });
  assert.deepEqual(registeredMoveInAsOf({ current: null, createdAt: CREATED, history: [{ changed_field: "move_in_time", old_value: null, new_value: null, created_at: "x" }] }, Date.parse("2026-11-01T00:00:00Z")), { value: null, setAt: "2026-10-01T00:00:00.000Z" }, "読めない時刻の変更は捨てる");
});

// ─── その番の時点の入居の時期（作業員L の moveInFor） ───
const REG = { value: "2027年1月15日", setAt: "2026-10-01T00:00:00.000Z" };
t("入居の時期: 登録の条件の日＝送信の日（JST）から何日・出所は登録の条件", () => {
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs, registered: REG }), { ymd: "2027-01-15", days: 73, src: "registered" });
});
t("入居の時期: 登録より後のお客様の言い直しが勝つ・送信より後の言い直しと登録より前の言い直しは使わない", () => {
  const say: MeterMsgIn = { sender: "customer", text: "入居は12月20日頃にしたいです", atMs: T0 + 2 * H };
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs: [...msgs, say], registered: REG }), { ymd: "2026-12-20", days: 47, src: "conversation" });
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs: [...msgs, { ...say, atMs: SEND + H }], registered: REG }), { ymd: "2027-01-15", days: 73, src: "registered" }, "送信の後の言い直しを使った");
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs: [...msgs, say], registered: { ...REG, setAt: iso(T0 + 5 * H) } }), { ymd: "2027-01-15", days: 73, src: "registered" }, "登録より前の言い直しを使った");
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs: [...msgs, { ...say, sender: "staff" }], registered: REG }), { ymd: "2027-01-15", days: 73, src: "registered" }, "スタッフの文を言い直しにした");
});
t("入居の時期: 過ぎた日・登録が無い・送信の時刻が読めない＝分からない（null）", () => {
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs, registered: { value: "2026年10月1日", setAt: REG.setAt } }), { ymd: null, days: null, src: null });
  assert.deepEqual(moveInAsOfTurn({ sendMs: SEND, msgs, registered: null }), { ymd: null, days: null, src: null });
  assert.deepEqual(moveInAsOfTurn({ sendMs: Number.NaN, msgs, registered: REG }), { ymd: null, days: null, src: null });
});
t("入居の時期: JST で日が変わった後の前日の言い直し（UTC ではまだ当日）は日数を負にしない＝null", () => {
  const send2 = Date.parse("2026-12-19T16:00:00.000Z"); // JST 12/20 01:00
  const r = moveInAsOfTurn({ sendMs: send2, msgs: [{ sender: "customer", text: "入居は12月19日でお願いします", atMs: Date.parse("2026-12-10T03:00:00.000Z") }], registered: null });
  assert.deepEqual(r, { ymd: null, days: null, src: null }, JSON.stringify(r));
});

// ─── その番より後に実際に変わった駅 ───
const tu = (h: number, station: string | null, extra: Partial<LaterTurn> = {}): LaterTurn => ({ at: iso(T0 + h * H), station, ...extra });
const t0 = tu(0, "proposing");
const seq: LaterTurn[] = [tu(-5, "hearing"), t0, tu(1, "proposing"), tu(24, "estimate"), tu(48, null, { branch: "postpone_cancel" }), tu(72, "viewing_arrange"), tu(96, "viewing_scheduled"), tu(120, "viewed")];
t("実際に変わった駅: 前の番は見ない・同じ駅は飛ばす・分かれ道の番は駅に数えず次の変わり目に br=1・3つまで・日数は番から", () => {
  assert.deepEqual(laterStationsOf(t0, seq), [{ n: "estimate", d: 1, br: 0 }, { n: "viewing_arrange", d: 3, br: 1 }, { n: "viewing_scheduled", d: 4, br: 0 }]);
  assert.deepEqual(laterStationsOf(t0, [...seq].reverse()), laterStationsOf(t0, seq), "並びが逆でも同じ");
  assert.equal(laterStationsOf(t0, seq, { max: 5 }).length, 4);
});
t("申込に入った時: 相談の台帳の申込の時刻が先に来たらそこで applying・番より後のどの番より後なら最後に足す・番より前の申込は見ない", () => {
  assert.deepEqual(laterStationsOf(t0, seq, { appliedAtMs: T0 + 50 * H }), [{ n: "estimate", d: 1, br: 0 }, { n: "applying", d: 2.1, br: 1 }]);
  assert.deepEqual(laterStationsOf(t0, seq, { appliedAtMs: T0 + 200 * H, max: 5 }).map((x) => x.n), ["estimate", "viewing_arrange", "viewing_scheduled", "viewed", "applying"]);
  assert.deepEqual(laterStationsOf(t0, seq, { appliedAtMs: T0 - H }), laterStationsOf(t0, seq));
  assert.deepEqual(laterStationsOf(t0, seq, { appliedAtMs: T0 }), laterStationsOf(t0, seq), "番と同じ時刻の申込は番より後ではない");
});
t("申込以降の番・申込の駅で終わる・本線の外の駅（成約・空）は飛ばす・後ろに戻った駅も変わり目・最後の番は空・時刻が読めない番は空", () => {
  assert.deepEqual(laterStationsOf(t0, [t0, tu(24, "estimate"), tu(30, null, { scope: "post_apply" }), tu(40, "viewed")]), [{ n: "estimate", d: 1, br: 0 }, { n: "applying", d: 1.3, br: 0 }]);
  assert.deepEqual(laterStationsOf(t0, [t0, tu(10, "applying"), tu(20, "viewed")]), [{ n: "applying", d: 0.4, br: 0 }]);
  assert.deepEqual(laterStationsOf(t0, [t0, tu(5, "won"), tu(6, null), tu(7, "estimate")]), [{ n: "estimate", d: 0.3, br: 0 }]);
  assert.deepEqual(laterStationsOf(t0, [t0, tu(10, "hearing")]), [{ n: "hearing", d: 0.4, br: 0 }]);
  assert.deepEqual(laterStationsOf(seq[seq.length - 1], seq), []);
  assert.deepEqual(laterStationsOf({ at: "x", station: "proposing" }, seq), []);
});

// ─── 2手先の当たり（全部の行） ───
const dd = (node: string, ahead: string[], later: string[], path = "内覧あり") => ({ direction_detail: { node, plan: { path, ahead }, later: later.map((n, k): LaterStation => ({ n, d: k + 1, br: 0 })) } });
const hitRows = [
  dd("proposing", ["estimate", "viewing_arrange", "viewing_scheduled"], ["estimate", "viewing_arrange"]), // 1手先○ 2手先○
  dd("estimate", ["apply_prep"], ["applying"], "内覧なし"), // 1手先○（申込＝申込準備）・この先が1駅＝2手先の分母の外
  dd("proposing", ["estimate", "apply_prep"], ["estimate", "apply_prep", "applying"], "内覧なし"), // 1手先○ 2手先○（申込準備→申込は1つ）
  dd("interested", ["estimate", "apply_prep"], ["apply_prep", "applying"], "内覧なし"), // 1手先×・並んだ「申込へ」は1つ＝2つ目の変わり目なし（当たりにしない）
  dd("proposing", ["estimate", "viewing_arrange", "viewing_scheduled"], ["viewing_arrange", "viewing_scheduled"]), // 1手先× 2手先×・3駅のどれか○
  { direction_detail: { node: "proposing", plan: null, later: [] } }, // 計画なし
  { direction_detail: { node: "proposing", plan: { path: "内覧あり", ahead: ["estimate"] } } }, // later なし（古い版の行）
  { direction_detail: null },
  {},
];
t("2手先の当たり: 計画と later のある行だけ・申込準備と申込は同じ・並んだ同じ駅は1つ・道ごと駅ごと", () => {
  const h = planHitsOf(hitRows);
  assert.equal(h.rows, 5);
  assert.deepEqual(h.all, { n1: 5, h1: 3, n2: 3, h2: 2, in3: 3 });
  assert.deepEqual(h.byPath["内覧あり"], { n1: 2, h1: 1, n2: 2, h2: 1, in3: 2 });
  assert.deepEqual(h.byPath["内覧なし"], { n1: 3, h1: 2, n2: 1, h2: 1, in3: 1 });
  assert.deepEqual(h.byNode.proposing, { n1: 3, h1: 2, n2: 3, h2: 2, in3: 3 });
  assert.deepEqual(h.byNode.interested, { n1: 1, h1: 0, n2: 0, h2: 0, in3: 0 }, "申込準備→申込を2つ目の変わり目にした");
});
t("2手先の当たりの正本は backplan-hit.thickHitsOf（毎晩の route:backplan_thick_hit2 と同じ数え方）", () => {
  const outs = [
    { node: "proposing", thick: ["estimate", "viewing_arrange", "viewing_scheduled"], changes: ["estimate", "viewing_arrange"] },
    { node: "estimate", thick: ["apply_prep"], changes: ["apply_prep"] },
    { node: "proposing", thick: ["estimate", "apply_prep"], changes: ["estimate", "apply_prep"] },
    { node: "interested", thick: ["estimate", "apply_prep"], changes: ["apply_prep"] },
    { node: "proposing", thick: ["estimate", "viewing_arrange", "viewing_scheduled"], changes: ["viewing_arrange", "viewing_scheduled"] },
  ];
  assert.deepEqual(planHitsOf(hitRows).all, thickHitsOf(outs));
  assert.deepEqual(planHitsOf([]), { rows: 0, all: { n1: 0, h1: 0, n2: 0, h2: 0, in3: 0 }, byPath: {}, byNode: {} });
  assert.equal(goalNorm("applying"), "apply_prep");
  assert.equal(goalNorm("estimate"), "estimate");
});

// ─── 表の行（turn-backdata）につなぐ ───
t("表の行: plan・later・入居まで何日を渡すと direction_detail に入る（outlook は計画から）・渡さない呼び方は今までの形・版は src に入る", () => {
  const src = backdataSrcOf("mtest-20261226");
  assert.ok(src.includes(`|meters:${TURN_METERS_VERSION}|plan:${TURN_BACKPLAN_VERSION}|`) && src.endsWith(`|grasp:${GRASP_DICT_VERSION}`), src);
  const bm: BdMsg[] = msgs.map((m, k) => ({ id: `m${k}`, sender: m.sender, text: m.text, atMs: m.atMs }));
  const one = {
    nowMs: SEND + 3 * D, src, mapVersion: null, msgs: [...bm, { id: "send", sender: "staff", text: "ご案内致します", atMs: SEND }], sendIdx: bm.length,
    turn: { conv: "abcd1234", at: iso(T0 + D + 2 * H), station: "proposing" }, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null,
  };
  const p = turnBackplanOf({ ...base, moveIn: { ymd: "2026-12-18", days: 45, src: "registered" } })!;
  const later: LaterStation[] = [{ n: "estimate", d: 1, br: 0 }];
  const d1 = backdataOf({ ...one, plan: p, later, moveInDays: 45 }).direction_detail!;
  assert.deepEqual(d1.plan, p);
  assert.deepEqual(d1.later, later);
  assert.equal(d1.days_to_move_in, 45);
  assert.equal(d1.outlook, "ちょうど");
  const dn = backdataOf({ ...one, plan: null, later: [], moveInDays: 30 }).direction_detail!;
  assert.equal(dn.plan, null);
  assert.equal(dn.outlook, null, "計画の無い番は札なし");
  assert.equal(dn.days_to_move_in, 30, "入居まで何日は計画の無い番も埋める");
  const d0 = backdataOf(one).direction_detail!;
  assert.equal("plan" in d0, false);
  assert.equal("later" in d0, false);
  assert.equal(d0.days_to_move_in, null);
  assert.equal(d0.outlook, null);
  assert.ok(!JSON.stringify(d1).includes("ゼブラ") && !JSON.stringify(d1).includes("内覧できますか"), "お客様の文・物件名を書かない");
});
t("埋める台本: 登録の条件をその時点で切り、計画・実際の駅・入居まで何日を作って渡す（読む列は入居の時期と時刻だけ）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8");
  assert.ok(/registeredMoveInAsOf\(pcInfo, sendMs\)/.test(src), "登録の条件をその時点で切っていない");
  assert.ok(/moveInAsOfTurn\(\{ sendMs, msgs,/.test(src), "入居の時期をその時点で読んでいない");
  assert.ok(/turnBackplanOf\(\{/.test(src) && /viewedAt: viewedAsOf\(dealsBy\.get\(r\.conversation_id\), sendMs\), moveIn,/.test(src), "計画に内覧の時刻をその時点で渡していない");
  // #2002 ③（12/28）: 同じ会話の番は出どころ（写し／今の記録）の記録から＝sameConv（写しに番が無い行は今の記録の後の駅）
  assert.ok(/laterStationsOf\(turn, sameConv, \{ appliedAtMs:/.test(src), "実際に変わった駅を作っていない");
  assert.ok(/const sameConv: PinTurn\[\] = turn \? \(\(fromRec && rec \? rec\.byConv : turnsByConv\)\.get\(turn\.conv\) \?\? \[\]\) : \[\];/.test(src), "後の駅を出どころの記録で作っていない");
  assert.ok(/plan: turn \? plan : undefined, later, moveInDays:/.test(src), "backdataOf に渡していない");
  assert.ok(/\.eq\("changed_field", "move_in_time"\)/.test(src), "条件の履歴を入居の時期の行だけにしていない");
  assert.ok(/select\("id, move_in_time, created_at"\)/.test(src), "登録の条件で入居の時期と時刻の外の列を読んでいる");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
