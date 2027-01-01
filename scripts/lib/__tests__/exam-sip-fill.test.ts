// scripts/lib/__tests__/exam-sip-fill.test.ts — 資料の読みだけを足す口（台帳 #2256・2027-01-02 作業員W1）。例は作った物
import assert from "node:assert/strict";
import {
  sipFillRowsOf, withSipLedger, sipFreeHash, sipFillCheck, sipFillCheckOk, pickSipCompare, sipCompareCost, SIP_FILL_LIMIT,
} from "../exam-sip-fill";
import { problemHash } from "../brain-exam-baseline";
import { pickSipRowsAsOfDesc } from "../exam-ledger-sip";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.error(`NG ${name}\n`, e); } };

const AT = "2026-11-10T03:00:00.000Z";
const GOLD = Date.parse("2026-11-10T03:30:00.000Z");
const mask = (s: string) => s.replace(/山田/g, "（名前）");
const r = (o: Record<string, unknown>) => ({ image_url: "https://x.invalid/a.jpg", conversation_id: "c0000000", property_name: "見本ハイツ", room_no: "101", source: "aix", created_at: "2026-11-09T01:00:00.000Z", channel: "line", facts: { src: "sheet", note: "山田様へ" }, facts_read_at: "2026-11-09T01:05:00.000Z", ...o });

t("番の時刻より後の行・後から足した行（aix_log）は入れない", () => {
  const { rows, stats } = sipFillRowsOf([r({}), r({ image_url: "b", created_at: "2026-11-10T03:10:00.000Z" }), r({ image_url: "c", source: "aix_log:property_check_result" })], { at: AT, goldAt: GOLD, mask });
  assert.equal(rows.length, 1);
  assert.deepEqual([stats.afterAt, stats.excluded, stats.rows, stats.withFacts], [1, 1, 1, 1]);
  assert.equal(rows[0].ago, Math.round((Date.parse(AT) - Date.parse("2026-11-09T01:00:00.000Z")) / 60_000));
  assert.equal((rows[0].row.facts as { note: string }).note, "（名前）様へ", "伏せは maskLedgerDeep");
  assert.equal(rows[0].row.created_at, "2026-11-09T01:00:00.000Z", "時刻は伏せない");
});

t("後で埋めた行は読みの時刻が正解の時刻以前の時だけ・正解より後に読んだ行は読みを空に", () => {
  const rows = [
    r({ image_url: "bf1", source: "backfill", facts_read_at: "2026-11-20T00:00:00.000Z" }),        // まだ行が無い
    r({ image_url: "bf2", source: "backfill_vision", facts_read_at: "2026-11-09T02:00:00.000Z" }), // 行があって読めていた
    r({ image_url: "sp", source: "sent_properties", facts: null, facts_read_at: null }),            // いつできたか分からない
    r({ image_url: "v1", source: "vision", facts_read_at: "2026-11-10T04:00:00.000Z" }),            // 正解より後に読んだ
    r({ image_url: "v2", source: "vision", facts_read_at: "2026-11-10T03:20:00.000Z" }),            // 番の後・正解の前に読んだ
  ];
  const { rows: out, stats } = sipFillRowsOf(rows, { at: AT, goldAt: GOLD, mask });
  assert.deepEqual(out.map((x) => x.row.image_url).sort(), ["bf2", "v1", "v2"]);
  assert.equal(stats.lateNotYet, 2);
  const v1 = out.find((x) => x.row.image_url === "v1")!.row, v2 = out.find((x) => x.row.image_url === "v2")!.row;
  assert.equal(v1.facts, null, "正解より後の読みは写さない");
  assert.equal(v1.facts_read_at, null);
  assert.ok(v2.facts, "正解の前に読めた物は写す");
  assert.equal(v2.facts_read_at, null, "番の時刻より後の時刻は null（ledgerSnapshot と同じ）");
  assert.deepEqual([stats.factsHidden, stats.withFacts], [1, 2]);
});

t("上限 40行（新しい方から）・申込の書類の行は入れない・並びは時刻の昇順", () => {
  const many = Array.from({ length: SIP_FILL_LIMIT + 5 }, (_, i) => r({ image_url: `i${String(i).padStart(2, "0")}`, created_at: new Date(Date.parse("2026-11-01T00:00:00.000Z") + i * 60_000).toISOString() }));
  const { rows, stats } = sipFillRowsOf(many, { at: AT, goldAt: GOLD, mask, dropRow: (j) => j.includes("i44") });
  assert.equal(stats.overLimit, 5);
  assert.equal(stats.appDropped, 1);
  assert.equal(rows.length, SIP_FILL_LIMIT - 1);
  assert.equal(rows[0].row.image_url, "i05", "古い 5行が押し出される");
  assert.ok(rows.every((x, i) => i === 0 || x.ago <= rows[i - 1].ago), "時刻の昇順");
});

t("選び方は ledgerSnapshot の SIP の道と同じ1つ（pickSipRowsAsOfDesc）・正解の時刻が無い時は番の時刻・時刻の無い読みは空", () => {
  const rows = [r({ image_url: "a" }), r({ image_url: "b", source: "vision", facts_read_at: "2026-11-10T03:20:00.000Z" }), r({ image_url: "c", source: "aix_log:x" }), r({ image_url: "d", facts_read_at: null })];
  const mine = sipFillRowsOf(rows, { at: AT, goldAt: GOLD, mask }).rows.map((x) => x.row.image_url);
  const one = pickSipRowsAsOfDesc(rows, { at: AT, goldAt: GOLD, limit: SIP_FILL_LIMIT }).rows.map((x) => x.image_url).reverse();
  assert.deepEqual(mine, one);
  const noGold = sipFillRowsOf(rows, { at: AT, goldAt: NaN, mask }).rows;
  assert.equal(noGold.find((x) => x.row.image_url === "b")!.row.facts, null, "正解の時刻が分からない時は番の後の読みも空");
  assert.equal(sipFillRowsOf(rows, { at: AT, goldAt: GOLD, mask }).rows.find((x) => x.row.image_url === "d")!.row.facts, null, "読みの時刻の無い中身は写さない");
});

t("足すのは資料の読みの欄だけ・資料の読みを除いた hash は前後で同じ・全体の hash は変わる", () => {
  const p = { id: "q1", conv: "c0000000", at: AT, builtAt: "2026-11-11T00:00:00Z", context: [{ ago: 1, text: "（作った文）" }], ledger: { sent_facts: [{ ago: 3, row: { x: 1 } }] } };
  const a = withSipLedger(p, [{ ago: 5, row: { image_url: "u" } }]);
  assert.deepEqual(Object.keys(a), Object.keys(p), "欄の並びは同じ");
  assert.deepEqual(Object.keys(a.ledger as object), ["sent_facts", "sent_image_properties"]);
  assert.equal(sipFreeHash(a), sipFreeHash(p));
  assert.notEqual(problemHash(a), problemHash(p));
  const noLedger = { id: "q2", at: AT, builtAt: "x", context: [] as unknown[] };
  assert.equal(sipFreeHash(withSipLedger(noLedger, [])), sipFreeHash(noLedger), "台帳の欄が無い問題も同じ");
  assert.equal(sipFreeHash({ ...p, context: [{ ago: 1, text: "（別の文）" }] }) === sipFreeHash(p), false, "ほかの欄が変われば違う");
});

t("自己点検: 足した問題の他の欄が変わる・足さない問題が変わる・抜ける・並びが変わる を全部見つける", () => {
  const b = [{ id: "q1", builtAt: "x", a: 1 }, { id: "q2", builtAt: "x", a: 2 }, { id: "q3", builtAt: "x", a: 3 }];
  const good = [withSipLedger(b[0], []), b[1], b[2]];
  const c1 = sipFillCheck(b, good, new Set(["q1"]));
  assert.ok(sipFillCheckOk(c1), JSON.stringify(c1));
  assert.deepEqual([c1.filled, c1.sipFreeSame], [1, 3]);
  const bad = [{ ...withSipLedger(b[0], []), a: 9 }, { ...b[1], a: 8 }];
  const c2 = sipFillCheck(b, bad, new Set(["q1"]));
  assert.equal(sipFillCheckOk(c2), false);
  assert.deepEqual(c2.sipFreeChanged, ["q1", "q2"]);
  assert.deepEqual(c2.untouchedChanged, ["q2"]);
  assert.deepEqual(c2.missingAfter, ["q3"]);
  assert.equal(c2.orderChanged, true);
});

t("比べの問題: 読みのある問題だけ・場面の上限で散らす・余りは場面の順で埋める・費用の見込み", () => {
  const cands = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `q${100 + i}`, scene: "property", withFacts: 1 })),
    { id: "q1", scene: "movein", withFacts: 2 }, { id: "q2", scene: "movein", withFacts: 0 }, { id: "q3", scene: "ack", withFacts: 3 },
    { id: "q4", scene: "equipment", withFacts: 1 },
  ];
  assert.deepEqual(pickSipCompare(cands, 5, { movein: 2, equipment: 2, property: 2 }), ["q1", "q4", "q100", "q101", "q102"]);
  assert.equal(pickSipCompare(cands, 30).length, 12, "読みの無い問題と場面の外は選ばない");
  assert.deepEqual(sipCompareCost(30), { perRun: 3.54, total: 7.08, capEach: 4.8 });
});

console.log(`exam-sip-fill: ${pass} 件 OK${fail ? `・${fail} 件 NG` : ""}`);
if (fail) process.exitCode = 1;
