// scripts/lib/__tests__/turn-backdata.test.ts — 近い過去の番の表のバックデータの列（#1764・LLM 0・DB 0・文は作り物）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BACKDATA_COLS, BACKDATA_VERSION, actKindOf, aixTypeOf, backdataOf, backdataSrcOf, burstBefore, directionOf, episodeOf, fillCountsOf,
  nextActOf, nextCustomerOf, outcomeOf, staffAtHandOf, substateIdOf, customerKindOf, TURN_SEND_MAX_MS, turnNearSendOf, rowSendMsOf, ROW_TURN_MAX_DAYS, tableTurnLinksOf,
  pinOrRecTurnOf, recWinOf,
  type BdDeal, type BdEvent, type BdMsg, type BdTurn,
} from "../turn-backdata";
import { GRASP_DICT_VERSION } from "../../../app/lib/grasp-dictionary";
import { turnOutcomeOf } from "../turn-outcomes";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const MIN = 60_000, H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-11-01T03:00:00.000Z"); // JST 11/01 12:00
const iso = (ms: number) => new Date(ms).toISOString();
const m = (id: string, sender: string, text: string, atMs: number): BdMsg => ({ id, sender, text, atMs });

// お客様の束 → 竹内さんの送信 → お客様の次の束
const msgs: BdMsg[] = [
  m("a", "staff", "前のこちら", T0 - 3 * H),
  m("b", "customer", "初期費用はいくらですか？", T0 - 20 * MIN),
  m("c", "customer", "あと内覧したいです", T0 - 10 * MIN),
  m("s", "staff", "（送信）", T0),
  m("d", "customer", "ありがとうございます！", T0 + 2 * H),
];

t("送信の直前のお客様の束（時刻順・こちらの通で止まる）", () => {
  assert.deepEqual(burstBefore(msgs, 3), ["初期費用はいくらですか？", "あと内覧したいです"]);
  assert.deepEqual(burstBefore(msgs, 1), []);
  assert.deepEqual(burstBefore(msgs, 0), []);
});
t("束の種類と細かい状態は札だけ（文を返さない）", () => {
  assert.equal(customerKindOf(burstBefore(msgs, 3)), "proceed");
  assert.equal(customerKindOf([]), null);
  const sub = substateIdOf(["内覧したいです 土曜の午後は空いてますか？"]);
  assert.ok(sub === null || /^[a-z_]+$/.test(sub), String(sub));
  assert.equal(substateIdOf([]), null);
});
t("次の通: 48時間の内は種類・来ない＋窓が閉じた＝silent・窓が開いている＝null・48時間の後に来た＝silent で時刻は残す", () => {
  assert.deepEqual(nextCustomerOf(msgs, 3, T0 + 10 * D), { kind: "thanks", atMs: T0 + 2 * H });
  const none = msgs.slice(0, 4);
  assert.deepEqual(nextCustomerOf(none, 3, T0 + 49 * H), { kind: "silent", atMs: null });
  assert.deepEqual(nextCustomerOf(none, 3, T0 + 47 * H), { kind: null, atMs: null });
  const late = [...none, m("e", "customer", "遅れてすみません", T0 + 50 * H)];
  assert.deepEqual(nextCustomerOf(late, 3, T0 + 60 * H), { kind: "silent", atMs: T0 + 50 * H });
  assert.deepEqual(nextCustomerOf(msgs, 99, T0), { kind: null, atMs: null });
});

const turn = (o: Partial<BdTurn> & { at: string }): BdTurn => ({ conv: "abcd1234", n: 1, scope: "in", station: "proposing", branch: null, aim: ["物件を送る"], act: "reply:answer", moves: { sent_line: 1, pressed_aix: 0, edited_draft: 0 }, ...o });

t("一手の道: 手の文＋AIX＝both・AIX だけ＝aix・返信＝reply・空＝null", () => {
  assert.equal(actKindOf(turn({ at: iso(T0), act: "aix:property_send", moves: { sent_line: 1, pressed_aix: 1 } })), "both");
  assert.equal(actKindOf(turn({ at: iso(T0), act: "aix:property_send", moves: { sent_line: 0, edited_draft: 1, pressed_aix: 1 } })), "both");
  assert.equal(actKindOf(turn({ at: iso(T0), act: "aix:property_send", moves: { sent_line: 0, pressed_aix: 1 } })), "aix");
  assert.equal(actKindOf(turn({ at: iso(T0), act: "aix:estimate_sheet", moves: { sent_line: 0, pressed_aix: 0 } })), "aix");
  assert.equal(actKindOf(turn({ at: iso(T0) })), "reply");
  assert.equal(actKindOf(turn({ at: iso(T0), act: null, moves: null })), null);
  assert.equal(actKindOf(null), null);
});
t("AIX の型: act の型 → unknown はピッカーの鍵のボタン → 無ければ null", () => {
  assert.equal(aixTypeOf({ act: "aix:estimate_sheet" }, null), "estimate_sheet");
  assert.equal(aixTypeOf({ act: "aix:unknown" }, { key: "property_send/normal", status: "recorded" }), "property_send");
  assert.equal(aixTypeOf({ act: "reply:answer" }, null), null);
  assert.equal(aixTypeOf({ act: "reply:answer" }, { key: null, status: "none_before" }), null);
});
t("次の一手: 同じ会話の次の竹内さんの番（時刻が後の一番近い番）・最後の番は null", () => {
  const a = turn({ at: iso(T0) }), b = turn({ at: iso(T0 + 5 * H), n: 3, act: "aix:viewing_invite", moves: { sent_line: 0, pressed_aix: 1 } }), c = turn({ at: iso(T0 + 2 * H), n: 2 });
  const pk = (u: BdTurn) => (u === b ? { key: "viewing_invite/内覧日指定あり", status: "recorded" } : null);
  assert.deepEqual(nextActOf(a, [a, b, c], pk), { kind: "reply", aix_type: null, pickers: null, at: c.at, h: 2 });
  assert.deepEqual(nextActOf(c, [a, b, c], pk), { kind: "aix", aix_type: "viewing_invite", pickers: "viewing_invite/内覧日指定あり", at: b.at, h: 3 });
  assert.equal(nextActOf(b, [a, b, c], pk), null);
});

const ev = (o: Partial<BdEvent> & Pick<BdEvent, "s">): BdEvent => ({ ty: null, st: null, t0: null, t1: null, due: null, n: null, ...o });
t("手元の印: ピックアップの完了で物件をまだ送っていない＝P・送った後は出ない・24時間より前は出ない", () => {
  assert.deepEqual(staffAtHandOf(T0, [ev({ s: "pick", t0: T0 - 3 * H, t1: T0 - 2 * H })]), ["P:pickup_unsent"]);
  assert.deepEqual(staffAtHandOf(T0, [ev({ s: "pick", t0: T0 - 3 * H, t1: T0 - 2 * H }), ev({ s: "aix", ty: "property_send", t0: T0 - H, t1: T0 - H })]), []);
  assert.deepEqual(staffAtHandOf(T0, [ev({ s: "pick", t1: T0 - 25 * H })]), []);
  assert.deepEqual(staffAtHandOf(T0, [ev({ s: "pick", t1: T0 - MIN })]), [], "2分の内（送った直後の書き込み）は覗かない");
});
t("手元の印: やること・予定・要対応は開いている物だけ（作って5分の内・番の2分前より前に閉じた物は出ない）", () => {
  const evs = [
    ev({ s: "task", ty: "property_check", st: "pending", t0: T0 - 3 * H }),
    ev({ s: "task", ty: "estimate_sheet", st: "completed", t0: T0 - 3 * H, t1: T0 - 10 * MIN }),
    ev({ s: "task", ty: "property_send", st: "pending", t0: T0 - 2 * MIN }),
    ev({ s: "cal", ty: "estimate_sheet", st: "open", t0: T0 - 2 * D, due: T0 + 3 * H }),
    ev({ s: "cal", ty: "viewing", st: "open", t0: T0 - 2 * D, due: T0 + 100 * H }),
    ev({ s: "flag", ty: "property_check_result", st: "pending", t0: T0 - 2 * H, n: T0 - 2 * H }),
    ev({ s: "flag", ty: "estimate_sheet", st: "done", t0: T0 - 2 * H, t1: T0 - 30 * MIN }),
  ];
  assert.deepEqual(staffAtHandOf(T0, evs), ["T:property_check", "C:estimate_sheet", "F:property_check_result"]);
  assert.deepEqual(staffAtHandOf(T0, null), []);
  assert.deepEqual(staffAtHandOf(NaN, evs), []);
});

const deal = (o: Partial<BdDeal> & { episode_no: number }): BdDeal => ({ started_at: null, ...o });
t("相談の回: 始まりが番より前の一番新しい回・どれも後なら最初の回・無ければ null", () => {
  const ds = [deal({ episode_no: 2, started_at: iso(T0 + 10 * D) }), deal({ episode_no: 1, started_at: iso(T0 - 30 * D) })];
  assert.equal(episodeOf(ds, T0)?.episode_no, 1);
  assert.equal(episodeOf(ds, T0 + 11 * D)?.episode_no, 2);
  assert.equal(episodeOf([deal({ episode_no: 1, started_at: iso(T0 + D) })], T0)?.episode_no, 1);
  assert.equal(episodeOf([], T0), null);
  assert.equal(episodeOf(null, T0), null);
});
t("結末: 番の後で一番先まで行った所（won > applied > viewed > viewing_set > lost > stalled > open）・番の前の節目は数えない", () => {
  const d = deal({ episode_no: 1, viewing_at: iso(T0 - 5 * D), viewing_held_at: iso(T0 + 2 * D), applied_at: iso(T0 + 4 * D), lost_at: iso(T0 + 20 * D), result: "lost" });
  const o = outcomeOf(d, T0, T0 + H, T0 + 60 * D, null);
  assert.equal(o.stage, "applied");
  assert.equal(o.json.viewing_held, true);
  assert.equal(o.json.days.applied, 4);
  assert.equal(o.json.lost, "2026-11-21");
  assert.equal(outcomeOf(deal({ episode_no: 1, viewing_at: iso(T0 + D) }), T0, T0 + H, T0 + 60 * D, null).stage, "viewing_set");
  assert.equal(outcomeOf(deal({ episode_no: 1, viewing_at: iso(T0 - D) }), T0, T0 + H, T0 + 60 * D, null).stage, "open", "番の前の内覧の予定は結末に入れない");
  assert.equal(outcomeOf(deal({ episode_no: 1, lost_at: iso(T0 + 9 * D) }), T0, null, T0 + 60 * D, null).stage, "lost");
  assert.equal(outcomeOf(null, T0, null, T0 + 8 * D, null).stage, "stalled");
  assert.equal(outcomeOf(null, T0, T0 + 8 * D, T0 + 9 * D, null).stage, "stalled", "7日より後の返事は止まり");
  assert.equal(outcomeOf(null, T0, null, T0 + 6 * D, null).stage, "open", "窓が閉じていない");
  assert.equal(outcomeOf(deal({ episode_no: 1, won_at: iso(T0 + 30 * D), applied_at: iso(T0 + 10 * D) }), T0, T0 + H, T0 + 60 * D, null).stage, "won");
  assert.equal(outcomeOf(null, T0, null, T0 + 8 * D, null).json.src, "none");
});
t("向き: 最初・前進・後退・足踏み・止まりそう・再開・申込以降", () => {
  const p1 = turn({ at: iso(T0 - 2 * D), station: "hearing" });
  assert.equal(directionOf(turn({ at: iso(T0), station: "proposing" }), []).direction, "最初");
  assert.equal(directionOf(turn({ at: iso(T0), station: "proposing" }), [p1]).direction, "前進");
  assert.equal(directionOf(turn({ at: iso(T0), station: "inquiry" }), [p1]).direction, "後退");
  assert.equal(directionOf(turn({ at: iso(T0), station: "hearing" }), [p1]).direction, "足踏み");
  assert.equal(directionOf(turn({ at: iso(T0), station: "hearing" }), [p1], { customerKind: "stall" }).direction, "止まりそう");
  assert.equal(directionOf(turn({ at: iso(T0), station: "hearing", signal: ["返事が止まった"] }), [p1]).direction, "止まりそう");
  assert.equal(directionOf(turn({ at: iso(T0 + 8 * D), station: "proposing" }), [p1]).direction, "再開");
  assert.equal(directionOf(turn({ at: iso(T0), station: null, scope: "post_apply" }), [p1]).direction, "申込以降");
  assert.equal(directionOf(turn({ at: iso(T0), station: null }), [p1]).direction, null, "駅が分からない番は決めない");
  const later = turn({ at: iso(T0 + D), station: "viewed" });
  const d = directionOf(turn({ at: iso(T0), station: "estimate" }), [p1, later]).detail;
  assert.equal(d.prev_node, "hearing", "後の番は前の番に入れない");
  assert.equal(d.step, 4);
  assert.equal(d.gap_days, 2);
  assert.deepEqual(d.recent_steps, [4]);
  assert.ok(d.remaining_to_apply !== null && d.remaining_to_apply > 0);
});
t("1行: 結べた番は地図の列まで・結べない行は DB から分かる列だけ・版と時刻は必ず入る・文は入らない", () => {
  const tu = turn({ at: iso(T0), station: "proposing", branch: "brought_property", aim: ["物件を送る"], act: "aix:property_send", moves: { sent_line: 1, pressed_aix: 1 } });
  const nx = turn({ at: iso(T0 + 3 * H), n: 2 });
  const pk = (u: BdTurn) => (u === tu ? { key: "property_send/normal", status: "recorded" } : null);
  const src = backdataSrcOf("m22fcdda4-20261225");
  const row = backdataOf({ nowMs: T0 + 60 * D, src, mapVersion: "m22fcdda4", msgs, sendIdx: 3, turn: tu, sameConvTurns: [tu, nx], pickOf: pk, win: null,
    deals: [deal({ episode_no: 1, started_at: iso(T0 - 10 * D), viewing_at: iso(T0 + D) })], events: [ev({ s: "pick", t1: T0 - H })] });
  assert.equal(row.map_version, "m22fcdda4");
  assert.equal(row.route_node, "proposing");
  assert.equal(row.route_branch, "brought_property");
  assert.equal(row.customer_kind, "proceed");
  assert.deepEqual(row.aims, ["物件を送る"]);
  assert.deepEqual(row.staff_at_hand, ["P:pickup_unsent"]);
  assert.equal(row.act_kind, "both");
  assert.equal(row.aix_type, "property_send");
  assert.deepEqual(row.aix_pickers, { key: "property_send/normal", status: "recorded" });
  assert.equal(row.next_customer_kind, "thanks");
  assert.equal(row.next_act?.h, 3);
  assert.equal(row.next_at, iso(T0 + 2 * H));
  assert.equal(row.episode_no, 1);
  assert.equal(row.outcome_stage, "viewing_set");
  assert.equal(row.direction, "最初");
  assert.equal(row.backdata_src, src);
  assert.ok(src.startsWith(BACKDATA_VERSION));
  assert.ok(!JSON.stringify(row).includes("初期費用") && !JSON.stringify(row).includes("ありがとう"), "お客様の文を書かない");
  const bare = backdataOf({ nowMs: T0 + 60 * D, src, mapVersion: "m22fcdda4", msgs, sendIdx: 3, turn: null, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null });
  assert.equal(bare.map_version, null);
  assert.equal(bare.route_node, null);
  assert.equal(bare.act_kind, null);
  assert.equal(bare.staff_at_hand, null, "印を読んでいない行は null（空の配列にしない）");
  assert.equal(bare.customer_kind, "proceed");
  assert.equal(bare.outcome_stage, "open");
  const lost = backdataOf({ nowMs: T0, src, mapVersion: null, msgs, sendIdx: -1, turn: null, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null });
  assert.equal(lost.customer_kind, null);
  assert.equal(lost.outcome, null, "送信の通が見つからない行は結末を書かない");
});
t("埋まりの数え: null だけを空とみなし、手元の印の空の配列は読んだ＝埋まった", () => {
  const c = fillCountsOf([{ route_node: "proposing", staff_at_hand: [], aims: null }, { route_node: null, staff_at_hand: null }]);
  assert.equal(c.route_node, 1);
  assert.equal(c.staff_at_hand, 1);
  assert.equal(c.aims, 0);
  assert.equal(Object.keys(c).length, BACKDATA_COLS.length);
});
t("その時の把握（grasp・#1769）: 渡した cell をそのまま書く・渡さない行は null・版は src に辞書の版・列は重ならない", () => {
  const cell = { v: GRASP_DICT_VERSION, id: "bdl-1", at: iso(T0 - 5 * MIN), msg_at: iso(T0 - 10 * MIN), lag_min: 5, n: 1, f: { customer_intent: "question", brain_move: "reply" } };
  const base = { nowMs: T0 + D, src: backdataSrcOf("mtest-20261226"), mapVersion: null, msgs, sendIdx: 3, turn: null, sameConvTurns: [], pickOf: () => null, win: null, deals: null, events: null };
  assert.deepEqual(backdataOf({ ...base, grasp: cell }).grasp, cell);
  assert.equal(backdataOf(base).grasp, null, "渡さない行は null");
  assert.equal(backdataOf({ ...base, grasp: null }).grasp, null);
  assert.ok(backdataSrcOf("mtest-20261226").endsWith(`|grasp:${GRASP_DICT_VERSION}`), "辞書の版が上がったら埋め直す");
  assert.ok(BACKDATA_COLS.includes("grasp"));
  assert.equal(new Set(BACKDATA_COLS).size, BACKDATA_COLS.length, "列が重なっていない");
  assert.equal(fillCountsOf([{ grasp: cell }, { grasp: null }]).grasp, 1);
});

// ─── #1961 A2 ⑤（2026-12-28）: 写しの番と表の行の送信の結び（2分の境目・後の別の番に結ばない）───
t("送信から2分ちょうどの番は結ぶ・2分を1ms超えたら結ばない（番が送信の前でも後でも）", () => {
  const u = { at: iso(T0) };
  assert.equal(TURN_SEND_MAX_MS, 2 * MIN);
  for (const s of [T0, T0 + 2 * MIN, T0 - 2 * MIN]) assert.equal(turnNearSendOf(u, s), u, `差 ${(s - T0) / MIN}分は結ぶ`);
  for (const s of [T0 + 2 * MIN + 1, T0 - 2 * MIN - 1]) assert.equal(turnNearSendOf(u, s), null, `差 ${(s - T0) / MIN}分は結ばない`);
});
t("12/28 の実物の型: 写しに行の番が無く、行の時刻の 10〜91時間後の番に結んだ行は結ばない", () => {
  for (const h of [10.1, 36.3, 90.8]) assert.equal(turnNearSendOf({ at: iso(T0 + h * H) }, T0), null, `${h}時間後`);
});
t("差が比べられない（送信が見つからない・番の時刻が読めない）時は今まで通り結ぶ／番が無ければ null", () => {
  const u = { at: iso(T0 + 5 * H) };
  assert.equal(turnNearSendOf(u, Number.NaN), u);
  const bad = { at: "時刻でない" };
  assert.equal(turnNearSendOf(bad, T0), bad);
  assert.equal(turnNearSendOf(null, T0), null);
});
t("fill の作りは結んだ番を必ず turnNearSendOf に通してから使い、結ばなかった数を出す", () => {
  const fill = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8");
  assert.equal(fill.split("turnOfRow.get(").length - 1, 1, "結んだ番を読むのは1か所だけ（守りを通らない道が無い）");
  // #1996（12/28）: 結んだ番は正本 tableTurnLinksOf の結び（表の全部の行で1回だけ決める）。linked に入れてから同じ守りを通す
  // #2002 ③（12/28）: 守りを通した写しの番は pinTurn（その後で、写しの番が無い行だけ今の記録の番を pinOrRecTurnOf で確かめる）
  assert.ok(fill.includes("const pinTurn = turnNearSendOf(linked, sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN);"), "送信の通の時刻で確かめる");
  assert.ok(fill.includes("if (linked && !pinTurn) sendFar++;"), "結ばなかった数を数える");
  // 変数 linked を読むのは 宣言・守り・数え の3か所だけ（守りを通らずに番を使う道が無い・欄の名の .linked は数えない）
  assert.equal((fill.match(/\blinked\b/g) ?? []).length - (fill.match(/\.linked\b/g) ?? []).length, 3, "linked の出どころと使い道は3か所だけ");
  const iLinks = fill.indexOf("const links = tableTurnLinksOf(rows, turns, sendMsOfRow);");
  const iDecl = fill.indexOf("const linked: PinTurn | null = turnOfRow.get(i) ?? null;");
  const iLate = fill.indexOf("if (LATE_SEND && !late) continue;");
  const iGuard = fill.indexOf("const pinTurn = turnNearSendOf(linked,");
  assert.ok(iLinks >= 0 && iDecl > iLinks && iLate > iDecl && iGuard > iLate, "正本で結ぶ→結んだ番→--late-send は遅い返事の行だけ→守りの順");
  assert.ok(fill.includes("for (const [k, ri] of links.byTurn) { const t = pinTurnByKey.get(k); if (t) turnOfRow.set(ri, t); }"), "結んだ番は正本の結びの組だけ");
  assert.ok(fill.includes("const lateOfRow = new Set(links.lateRows);") && fill.includes("const late = lateOfRow.has(i);"), "遅い返事は正本の lateRows");
  assert.ok(fill.includes("(LATE_SEND ? preLate.has(i) || (!preLinked.has(i) && pinConvs.has(r.conversation_id.slice(0, 8))) :"), "--late-send は遅い返事の行と、まだ結べない行のうち会話が写しにある行だけを読む");
  assert.ok(fill.includes("番の時刻と送信が2分より離れた ${sendFar}"), "数を台本の出力に出す");
});

// 2026-12-28 作業員W2（#1966）: 表の行の送信の時刻＝outcome.at（#1996 から正本の入口 tableTurnLinksOf の既定の読み）
t("送信の時刻の読み（#1966）: outcome.at の時刻・無い・空・読めない・形の違う値は NaN", () => {
  assert.equal(rowSendMsOf({ at: "2026-12-01T03:00:00.000Z" }), Date.parse("2026-12-01T03:00:00.000Z"));
  for (const x of [null, undefined, {}, { at: "" }, { at: null }, { at: 5 }, { at: "あ" }, "2026-12-01T03:00:00.000Z", []]) assert.ok(Number.isNaN(rowSendMsOf(x)), JSON.stringify(x));
  // 作る時の送信の時刻: この回に作る行は送信の通の時刻（見つからなければ NaN＝お客様の通の結び）・作らない行は表の outcome.at（点検と同じ読み）
  const fill = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8");
  assert.ok(fill.includes("if (!todoRows.has(ri)) return rowSendMsOf(r.outcome);"), "作らない行は表の outcome.at");
  assert.ok(fill.includes("return (msgsBy.get(r.conversation_id) ?? []).find((x) => x.id === sendId)?.atMs ?? Number.NaN;"), "作る行は送信の通の時刻・無ければ NaN");
  assert.ok(!fill.includes("turnBySendOf"), "行ごとに表の並びで結ぶ古い形は無い");
});

// 2026-12-28 作業員W2（#1996・統括役 12/28 9時台「fill・流れの物差し（flowCheckOf）・audit は同じ結びの関数を呼ぶ（正本は1つ）」）
t("結びの入口（#1996 tableTurnLinksOf）: 送信の時刻は既定で outcome.at・sendMsOf で差し替え・会話は頭8字・線は TURN_SEND_MAX_MS と ROW_TURN_MAX_DAYS・lite は結びに使った値", () => {
  assert.equal(ROW_TURN_MAX_DAYS, 7);
  const turns = [{ conv: "aaaaaaaa", at: iso(T0 + 10 * D) }, { conv: "bbbbbbbb", at: iso(T0 + H) }];
  const rows = [
    { conversation_id: "aaaaaaaa-1111", turn_at: iso(T0), outcome: { at: iso(T0 + 10 * D + 2 * MIN) } as unknown }, // 0: 2分ちょうど・遅い返事（10日後）
    { conversation_id: "bbbbbbbb-2222", turn_at: iso(T0), outcome: { at: iso(T0 + H + 2 * MIN + 1) } as unknown }, // 1: 2分 +1ms → 結ばない
    { conversation_id: "bbbbbbbb-3333", turn_at: iso(T0), outcome: null as unknown }, // 2: 送信の時刻が無い → お客様の通から7日の内（会話は頭8字で同じ）
  ];
  const a = tableTurnLinksOf(rows, turns);
  assert.equal(a.byTurn.get(`aaaaaaaa|${T0 + 10 * D}`), 0, "2分ちょうどは結ぶ（TURN_SEND_MAX_MS）");
  assert.deepEqual(a.lateRows, [0], "7日より後は遅い返事（ROW_TURN_MAX_DAYS）");
  assert.equal(a.byTurn.get(`bbbbbbbb|${T0 + H}`), 2, "送信の時刻が無い行だけお客様の通の結び");
  assert.deepEqual(a.linked, { send: 1, fallback: 1 });
  assert.deepEqual(a.unmatched, { noConv: 0, noSendAt: 0, noTurnNear: 1, collision: 0 });
  assert.deepEqual(a.lite.map((x) => x.conv), ["aaaaaaaa", "bbbbbbbb", "bbbbbbbb"]);
  assert.deepEqual([a.lite[0].atMs, a.lite[0].sendMs], [T0, T0 + 10 * D + 2 * MIN], "lite は結びに使った値");
  assert.ok(Number.isNaN(a.lite[2].sendMs));
  // sendMsOf で差し替える（埋める台本: この回に作る行は送信の通の時刻）
  const b = tableTurnLinksOf(rows, turns, (r, ri) => (ri === 1 ? T0 + H : rowSendMsOf(r.outcome)));
  assert.equal(b.byTurn.get(`bbbbbbbb|${T0 + H}`), 1, "通の時刻なら送信ちょうど（送信で結ぶ行が先・送信の時刻が無い行は取られた番を取らない）");
  assert.deepEqual(b.unmatched, { noConv: 0, noSendAt: 1, noTurnNear: 0, collision: 0 });
  assert.equal(b.lite[1].sendMs, T0 + H, "差し替えた値で結ぶ");
  // 空の会話・読めない時刻は結ばない
  const c = tableTurnLinksOf([{ conversation_id: null, turn_at: null, outcome: undefined }], turns);
  assert.deepEqual([c.byTurn.size, c.unmatched.noConv], [0, 1]);
});
t("結びの正本は1つ（#1996）: 埋める台本・毎朝の点検の埋まりと流れ・地図の物差しは tableTurnLinksOf だけを呼び、ほかの結び方を直に呼ばない", () => {
  const src = (p: string) => readFileSync(join(__dirname, "..", ...p.split("/")), "utf8");
  const fill = src("../fill-turn-backdata.ts"), bc = src("backdata-check.ts"), mc = src("map-check.ts"), tb = src("turn-backdata.ts"), rvc = src("rag-vector-compare.ts"), au = src("../audit-backdata-daily.ts");
  const calls = (s: string, f: string) => s.split(`${f}(`).length - 1;
  // #2002 ③（12/28）: 今の記録の番も同じ正本で結ぶ（先の結び＝写しに番が無く今の記録に番がある行の数え・作る行の結び直し＝同じ送信の時刻）
  assert.equal(calls(fill, "tableTurnLinksOf"), 4, "埋める台本: 写しの先の結び（数と --late-send の候補）・写しの作る行の結び直し・今の記録の先の結びと結び直し");
  assert.equal(calls(bc, "tableTurnLinksOf"), 3, "点検: 流れ（flowCheckOf）と埋まり（backdataCheckOf）と A3 の数え（a3CheckOf・#1963・A3 の行だけで結ぶ）");
  assert.equal(calls(mc, "tableTurnLinksOf"), 1, "地図の物差し");
  for (const [name, s] of [["fill", fill], ["backdata-check", bc], ["map-check", mc]] as const) {
    for (const f of ["matchRowsToTurns", "matchRowsToTurnsBySend", "sendLinksOf", "rowTurnLinksOf"]) assert.equal(calls(s, f), 0, `${name} は ${f} を直に呼ばない`);
  }
  assert.ok(tb.includes("return { ...rowTurnLinksOf(lite, turns, TURN_SEND_MAX_MS, ROW_TURN_MAX_DAYS), lite };"), "入口は線を1か所で渡す");
  assert.ok(tb.includes("sendMs: sendMsOf ? sendMsOf(r, ri) : rowSendMsOf(r.outcome)"), "送信の時刻の既定は outcome.at");
  assert.ok(!rvc.includes("export function matchRowsToTurnsBySend"), "前の2段は消した");
  assert.equal(calls(rvc, "sendLinksOf") - 1, 1, "送信の時刻の部品は正本の中だけで使う（宣言を除く）");
  // 朝の1行は新しい訳の欄を読み、消した欄を読まない
  for (const k of ["noSendAt", "noTurnNear", "late", "fallback"]) assert.ok(au.includes(`mp.unmatched.${k}`), `朝の1行が ${k} を読む`);
  for (const k of ["lateReply", "bySend", "outside"]) assert.ok(!au.includes(`mp.unmatched.${k}`), `朝の1行が消した ${k} を読まない`);
  // 流れの点検の次の手の文も正本の名前（前の結び方を見に行かせない）
  const bn = src("improve-flow-bottlenecks.ts");
  assert.ok(bn.includes("結びの正本 turn-backdata.tableTurnLinksOf") && !bn.includes("rag-vector-compare.matchRowsToTurns"), "流れの点検の次の手の文");
});

// ─── #2002 ③（2026-12-28 作業員W2・統括役 12/28 13時台の OK「写しを毎晩取り直さない」「写しに番の無い行だけ、今の記録の番で埋める（送信の時刻 ±2分・出どころの札を分ける）」）───
t("写しの番か今の記録の番か（pinOrRecTurnOf）: 写しの番があれば今の記録より先・無い時だけ今の記録を ±2分で確かめる・送信の時刻が読めない行と時刻の読めない番は結ばない", () => {
  const p = { at: iso(T0), from: "写し" }, r = { at: iso(T0), from: "記録" };
  assert.deepEqual(pinOrRecTurnOf(p, r, T0), { turn: p, from: "pin" }, "写しが先（今の記録の方が近くても）");
  assert.deepEqual(pinOrRecTurnOf(p, null, Number.NaN), { turn: p, from: "pin" }, "写しの番は今まで通り（送信の時刻が読めなくても）");
  assert.deepEqual(pinOrRecTurnOf(null, r, T0 + 2 * MIN), { turn: r, from: "rec" }, "2分ちょうどは結ぶ");
  assert.deepEqual(pinOrRecTurnOf(null, r, T0 - 2 * MIN), { turn: r, from: "rec" }, "番が送信の後でも2分ちょうどは結ぶ");
  for (const s of [T0 + 2 * MIN + 1, T0 - 2 * MIN - 1, T0 + 10 * H]) assert.deepEqual(pinOrRecTurnOf(null, r, s), { turn: null, from: null }, `差 ${(s - T0) / MIN}分は結ばない`);
  assert.deepEqual(pinOrRecTurnOf(null, r, Number.NaN), { turn: null, from: null }, "送信の時刻が読めない行は今の記録では結ばない（7日の窓で後の番に結ぶ恐れ）");
  assert.deepEqual(pinOrRecTurnOf(null, { at: "時刻でない" }, T0), { turn: null, from: null }, "時刻の読めない番は結ばない");
  assert.deepEqual(pinOrRecTurnOf(null, null, T0), { turn: null, from: null });
});
t("出どころの札（backdataSrcOf の from）: 既定は写し pin:（今までと1字も同じ）・今の記録は rec:・頭の版と後ろの印は同じ＝毎朝の点検の版の数えはそのまま", () => {
  const pin = backdataSrcOf("m22fcdda4-20261225", "on"), pin2 = backdataSrcOf("m22fcdda4-20261225", "on", "pin"), rec = backdataSrcOf("m22fcdda4-20261228", "on", "rec");
  assert.equal(pin, pin2, "既定は pin");
  assert.ok(pin.startsWith(`${BACKDATA_VERSION}|pin:m22fcdda4-20261225|`));
  assert.ok(rec.startsWith(`${BACKDATA_VERSION}|rec:m22fcdda4-20261228|`), rec);
  assert.equal(rec.split("|").slice(2).join("|"), pin.split("|").slice(2).join("|"), "網の印・メーター・計画・辞書の版は同じ");
  assert.notEqual(rec, pin, "今の記録の行は写しの版と違う＝毎晩作り直す");
  assert.equal(backdataSrcOf("x"), backdataSrcOf("x", "off", "pin"), "引数を渡さない呼び方は今まで通り");
});
t("今の記録の番の行き先の印（recWinOf）: 範囲の中の番だけ turnOutcomeOf と同じ・範囲の外と作った時刻が読めない時は null（写しの turn-outcomes と同じ）", () => {
  const u = { conv: "aaaaaaaa", n: 3, at: iso(T0), scope: "in", nextCustH: 2, next: { kind: "申込", h: 100 } };
  const ms = { applied: "2026-11-05" };
  const want = turnOutcomeOf(u, ms, T0 + 40 * D);
  assert.deepEqual(recWinOf(u, ms, T0 + 40 * D), { reply24: want.reply24, viewing14: want.viewing14, apply30: want.apply30, stop7: want.stop7 });
  assert.deepEqual(recWinOf(u, ms, T0 + 40 * D), { reply24: true, viewing14: false, apply30: true, stop7: false }, "2時間で返事・100時間で申込");
  assert.deepEqual(recWinOf({ ...u, nextCustH: null, next: null }, null, T0 + H), { reply24: null, viewing14: null, apply30: null, stop7: null }, "窓が閉じていない番はまだ分からない");
  for (const scope of ["post_apply", "timed_greeting", null, undefined]) assert.equal(recWinOf({ ...u, scope }, ms, T0 + 40 * D), null, `範囲の外 ${scope}`);
  assert.equal(recWinOf(u, ms, Number.NaN), null, "作った時刻が読めない");
});
t("fill の作り（#2002 ③）: 写しの番が無い行だけ今の記録・材料（同じ会話の番・後の駅・行き先の印・ピッカー・出どころ・地図の版）を出どころで切り替える・--late-send と --no-rec は写しだけ", () => {
  const fill = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(fill.includes("const rec = LATE_SEND || NO_REC ? null : loadRec(arg(\"rec\") || join(examCacheRoot(), \"full-record\"), mapVersion, SUB_MODE);"), "--late-send と --no-rec は今の記録を読まない・既定は全部の記録の置き場");
  assert.ok(fill.includes("if (!mv || mv !== pinMapVersion) {"), "地図の版が写しと違う記録は使わない");
  assert.ok(fill.includes("src: backdataSrcOf(name, subMode, \"rec\")"), "出どころの札は rec:");
  assert.ok(fill.includes("const recNeed = new Set(preRec ? [...preRec.byTurn.values()].filter((ri) => !preLinked.has(ri)) : []);"), "写しに番が無く今の記録に番がある行");
  assert.ok(fill.includes(": REFILL || r.backdata_src !== src || stale(r) || recNeed.has(i))).slice(0, LIMIT);"), "版が同じでもその行は作る");
  assert.ok(fill.includes("const recLinks = rec ? tableTurnLinksOf(rows, rec.turns, sendMsOfRow) : null;"), "作る行は写しと同じ送信の時刻で結ぶ");
  const iPin = fill.indexOf("const pinTurn = turnNearSendOf(linked,"), iPr = fill.indexOf("const pr = pinOrRecTurnOf(pinTurn, recTurnOfRow.get(i) ?? null, sendIdx >= 0 ? msgs[sendIdx].atMs : Number.NaN);");
  assert.ok(iPin >= 0 && iPr > iPin, "写しの守りの後で今の記録を確かめる");
  assert.ok(fill.includes("const turn = pr.turn, fromRec = pr.from === \"rec\" && !!rec;"));
  assert.equal(fill.split("recTurnOfRow.get(").length - 1, 1, "今の記録の番を読むのは pinOrRecTurnOf の1か所だけ（守りを通らない道が無い）");
  assert.ok(fill.includes("const sameConv: PinTurn[] = turn ? ((fromRec && rec ? rec.byConv : turnsByConv).get(turn.conv) ?? []) : [];"), "同じ会話の番は出どころの記録から");
  assert.ok(fill.includes("laterStationsOf(turn, sameConv, { appliedAtMs:"), "後の駅も同じ記録から");
  assert.ok(fill.includes("src: fromRec && rec ? rec.src : src, mapVersion: fromRec && rec ? rec.mapVersion : mapVersion, msgs, sendIdx, turn, sameConvTurns: sameConv, pickOf: fromRec ? () => null : pickOf,"), "出どころ・地図の版・ピッカー");
  assert.ok(fill.includes("win: turn ? (fromRec && rec ? recWinOf(turn, rec.milestones.get(turn.conv), rec.snapshotMs) : winOf.get(`${turn.conv}|${turn.n}`) ?? null) : null,"), "行き先の印はその場で作る（古い turn-outcomes.jsonl を読まない）");
  assert.ok(!/join\(dir, "turn-outcomes\.jsonl"\)|join\(dir, "turn-pickers\.jsonl"\)/.test(fill), "今の記録の置き場の turn-outcomes・turn-pickers を読まない");
  assert.equal((fill.match(/turnsByConv\.get\(/g) ?? []).length, 1, "写しの同じ会話の番の表を直に読むのは作る所の1か所だけ（読むのは出どころを通した sameConv だけ）");
  assert.ok(fill.includes("今の記録で作った行（写しに番が無い行だけ・#2002 ③・出どころ ${rec.src}）: ${recUsed}"), "数を出す");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
