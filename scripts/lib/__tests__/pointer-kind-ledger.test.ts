// scripts/lib/__tests__/pointer-kind-ledger.test.ts — 重点の型の台帳（#1695 ③・純関数＋書く口・LLM 0・DB 0）
// 実行: npx tsx scripts/lib/__tests__/pointer-kind-ledger.test.ts
// 2026-12-25 作業員W2（統括役 12/25 4時「上位3型を『細分化:』『連携:』の行に・持ち主は持ち場・完了は型の数が線の下・戻れば自動で閉じる」）:
//   形（分かれ道＋繰り返し）を構造で止める: 作る／閉じる／触れない／数えられない型は「数える点検を作る」・ほかの口の「連携:」「細分化:」の行に触れない・
//   上位の外でも数で閉じる・再発は新しい行・持ち主は表の持ち場のまま（live-owner の読み替えで統括役にしない）・朝の1枚と quality_daily の形・self-improve の配線。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  POINTER_KIND_LEDGER, KIND_LEDGER_V, KIND_LEDGER_PRIORITY, kindCountTitle, kindBuildTitle, kindOfLedgerTitle, planKindLedger, kindLedgerLines, kindCountRows, writeKindLedger, specOfKind,
  type KindLedgerRow, type KindSpec,
} from "../pointer-kind-ledger";
import { POINTER_KINDS } from "../../../app/lib/owner-pointers";

let pass = 0, fail = 0;
// 試験は順に1本ずつ（非同期の試験も待ってから次へ・見出しも同じ列に並べる）
let chain: Promise<void> = Promise.resolve();
function t(name: string, fn: () => void | Promise<void>) {
  chain = chain.then(async () => { try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } });
}
const h = (s: string) => { chain = chain.then(() => { console.log(s); }); };
const lines = (p: string) => readFileSync(p, "utf8").split(/\r?\n/);
// 12/24 の朝（12/25 06:30 に作った1枚）の重点の型と数
const FOCUS = [{ k: "link_broken", w: 394.5 }, { k: "not_subdivided", w: 383.8 }, { k: "no_measure", w: 339.8 }];
const COUNTS = { link_broken: 17, not_subdivided: 181, no_measure: 233 };
const row = (id: number, title: string, stage = "todo"): KindLedgerRow => ({ id, title, stage, owner: null });

h("■ 題（この口の行だけを読む）");
t("題は数を入れず型の鍵で終わる・往復で型が読める・頭は統括役の「連携:」「細分化:」と「物差し:」", () => {
  assert.equal(kindCountTitle("link_broken"), "連携: 重点の型「連携が切れている」の数を線の下へ（link_broken）");
  assert.equal(kindCountTitle("not_subdivided"), "細分化: 重点の型「細分化が足りない」の数を線の下へ（not_subdivided）");
  assert.equal(kindCountTitle("no_measure"), "物差し: 重点の型「物差しが無い」の数を線の下へ（no_measure）");
  for (const s of POINTER_KIND_LEDGER) assert.deepEqual(kindOfLedgerTitle(kindCountTitle(s.kind)), { kind: s.kind, build: false });
  assert.deepEqual(kindOfLedgerTitle(kindBuildTitle("no_rule")), { kind: "no_rule", build: true });
  assert.ok(!/\d/.test(kindCountTitle("link_broken")), "題に数を入れない（毎朝同じ題で重ねる）");
});
t("ほかの口の「連携:」「細分化:」「改善の流れの詰まり:」の行は読まない（brain-reach・subdivide-leaves・#992・flow-ledger）", () => {
  for (const x of ["連携: 届いていない3つ（read.topic_state・read.aims_after）", "連携: 印が無い W2（ブレイン 1件・AIX・出口 0件）", "細分化: property_share/ask_more/visit", "連携の地図: 届いていない read.aims_after",
    "改善の流れの詰まり: 試験の考え方 ② 問題は決めと第2の竹内から", "連携: 重点の型「連携が切れている」の数を線の下へ（link_broken）（古い注）", "メモ 連携: 重点の型「x」の数を線の下へ（link_broken）"])
    assert.equal(kindOfLedgerTitle(x), null, x);
});
t("表の自己点検: 型は指摘の型にある（other 以外）・重ならない・線は 0 以上の整数・持ち主は今いる人（W1・W2・統括役）・数え方と持ち場の訳がある", () => {
  const ks = POINTER_KIND_LEDGER.map((s) => s.kind);
  assert.equal(new Set(ks).size, ks.length);
  for (const s of POINTER_KIND_LEDGER) {
    assert.ok((POINTER_KINDS as readonly string[]).includes(s.kind) && s.kind !== "other", s.kind);
    assert.ok(Number.isInteger(s.line) && s.line >= 0, `${s.kind} 線`);
    assert.ok(["作業員W1", "作業員W2", "統括役"].includes(s.owner), `${s.kind} 持ち主 ${s.owner}`);
    assert.ok(s.what.length > 10 && s.station.length > 4, `${s.kind} 訳`);
    assert.match(s.head, /^(連携|細分化|物差し): $/);
  }
  // 12/25 の上位3は全部表にある（統括役の頼みの3型）
  for (const k of ["link_broken", "not_subdivided", "no_measure"]) assert.ok(specOfKind(k), k);
});

h("■ 分かれ道（作る・閉じる・触れない）");
t("最初の朝: 上位3が線の上で行が無い → 3行作る（持ち場の持ち主・優先・完了の条件に線・次の一手に重みと数と穴の上位）", () => {
  const p = planKindLedger({ focus: FOCUS, counts: COUNTS, details: { link_broken: "read.aims_after（0%）・read.topic_state（0%）" }, ledger: [] });
  assert.equal(p.v, KIND_LEDGER_V);
  assert.deepEqual(p.create.map((c) => [c.kind, c.owner, c.build]), [["link_broken", "作業員W1", false], ["not_subdivided", "作業員W2", false], ["no_measure", "統括役", false]]);
  for (const c of p.create) { assert.equal(c.priority, KIND_LEDGER_PRIORITY); assert.match(c.done, new RegExp(`線 ${specOfKind(c.kind)!.line} 以下`)); assert.match(c.next, /重み \d/); assert.match(c.next, /今の数 \d+・線 \d+/); }
  assert.match(p.create[0].next, /今の穴の上位: read\.aims_after/);
  assert.deepEqual(p.focus.map((f) => [f.rank, f.state, f.action]), [[1, "over", "create"], [2, "over", "create"], [3, "over", "create"]]);
  assert.equal(p.close.length, 0);
});
t("次の朝: 線の上のまま開いた行がある → 作らない・触れない（更新の時刻を動かさない）", () => {
  const led = POINTER_KIND_LEDGER.map((s, i) => row(100 + i, kindCountTitle(s.kind)));
  const p = planKindLedger({ focus: FOCUS, counts: COUNTS, ledger: led });
  assert.equal(p.create.length, 0); assert.equal(p.close.length, 0);
  assert.deepEqual(p.keep.map((k) => [k.id, k.state]), [[100, "over"], [101, "over"], [102, "over"]]);
  assert.deepEqual(p.focus.map((f) => [f.rowId, f.action]), [[100, "keep"], [101, "keep"], [102, "keep"]]);
});
t("数が線の下（線ちょうども）→ done で閉じる・作らない／線の1つ上は閉じない", () => {
  const led = [row(100, kindCountTitle("link_broken")), row(101, kindCountTitle("not_subdivided"))];
  const p = planKindLedger({ focus: FOCUS, counts: { link_broken: 8, not_subdivided: 91, no_measure: 233 }, ledger: led });
  assert.deepEqual(p.close.map((c) => [c.id, c.stage]), [[100, "done"]]);
  assert.match(p.close[0].why, /数 8 ≤ 線 8/);
  assert.deepEqual(p.focus.map((f) => [f.kind, f.state, f.action, f.rowId]), [["link_broken", "under", "close", 100], ["not_subdivided", "over", "keep", 101], ["no_measure", "over", "create", null]]);
  assert.deepEqual(p.create.map((c) => c.kind), ["no_measure"]);
});
t("数が読めない朝（その点検が落ちた）→ 開いた行に触れない・新しく作らない", () => {
  const p = planKindLedger({ focus: FOCUS, counts: { link_broken: null, not_subdivided: 181 }, ledger: [row(100, kindCountTitle("link_broken"))] });
  assert.equal(p.close.length, 0);
  assert.deepEqual(p.keep.find((k) => k.id === 100), { id: 100, kind: "link_broken", count: null, line: 8, state: "unread" });
  assert.deepEqual(p.create.map((c) => c.kind), ["not_subdivided"], "no_measure は数が無い＝作らない");
  assert.deepEqual(p.focus.map((f) => f.state), ["unread", "over", "unread"]);
});
t("上位3の外に出ても開いた行は数で閉じる・線の上なら残る（上位の外は作らない）", () => {
  const focus = [{ k: "no_rule", w: 500 }, { k: "exam", w: 400 }, { k: "process", w: 300 }];
  const led = [row(100, kindCountTitle("link_broken")), row(101, kindCountTitle("not_subdivided"))];
  const p = planKindLedger({ focus, counts: { link_broken: 3, not_subdivided: 181, no_measure: 233 }, ledger: led });
  assert.deepEqual(p.close.map((c) => [c.id, c.stage]), [[100, "done"]]);
  assert.deepEqual(p.keep.map((k) => k.id), [101]);
  assert.ok(!p.create.some((c) => !c.build), "上位の外の型の数の行は作らない");
});
t("閉じた後にまた線を超えて上位なら新しい行（再発が台帳に見える）・閉じた行は数えない", () => {
  const p = planKindLedger({ focus: FOCUS.slice(0, 1), counts: { link_broken: 12 }, ledger: [row(90, kindCountTitle("link_broken"), "done")] });
  assert.deepEqual(p.create.map((c) => c.kind), ["link_broken"]);
  assert.equal(p.close.length, 0);
});
t("表に無い型が上位に入る → 「数える点検を作る」行（統括役）・表に足して数が読めた朝に done で閉じ、線の上なら数の行を作る", () => {
  const p1 = planKindLedger({ focus: [{ k: "no_rule", w: 300 }], counts: {}, ledger: [] });
  assert.deepEqual(p1.create.map((c) => [c.kind, c.build, c.owner, c.title]), [["no_rule", true, "統括役", "重点の型: 重点の型「決まりが無い」を数える点検を作る（no_rule）"]]);
  assert.equal(p1.focus[0].state, "no_check");
  const p2 = planKindLedger({ focus: [{ k: "no_rule", w: 300 }], counts: {}, ledger: [row(200, kindBuildTitle("no_rule"))] });
  assert.equal(p2.create.length, 0, "開いた「作る」行があれば重ねない");
  const specs: KindSpec[] = [...POINTER_KIND_LEDGER, { kind: "no_rule", head: "決まり: " as never, what: "決まりの無い場面の数（試し）", line: 5, owner: "作業員W2", station: "試し" }];
  const p3 = planKindLedger({ focus: [{ k: "no_rule", w: 300 }], counts: { no_rule: 9 }, ledger: [row(200, kindBuildTitle("no_rule"))], specs });
  assert.deepEqual(p3.close.map((c) => [c.id, c.stage]), [[200, "done"]]);
  assert.match(p3.close[0].why, /数える点検ができた/);
  assert.deepEqual(p3.create.map((c) => [c.kind, c.build, c.owner]), [["no_rule", false, "作業員W2"]]);
});
t("言い回しを変えた古い題・型の名が無い題・同じ型の2行目・表から外した型 → dropped（理由つき）で閉じ、今の題で作り直す", () => {
  const led = [row(50, "連携: 重点の型「連携が切れてる」の数を線の下へ（link_broken）"), row(51, "連携: 重点の型「x」の数を線の下へ（no_such_kind）"),
    row(52, kindCountTitle("not_subdivided")), row(53, kindCountTitle("not_subdivided")), row(54, "重点の型: 重点の型「試験（効率・質・費用）」の数を線の下へ（exam）")];
  const p = planKindLedger({ focus: FOCUS, counts: COUNTS, ledger: led });
  assert.deepEqual(p.close.map((c) => [c.id, c.stage]), [[50, "dropped"], [51, "dropped"], [53, "dropped"], [54, "dropped"]]);
  assert.match(p.close.find((c) => c.id === 53)!.why, /#52/);
  assert.deepEqual(p.create.map((c) => c.kind), ["link_broken", "no_measure"], "古い題の連携は今の題で作り直す・細分化は #52 が残る");
});
t("other と型でない名は数えない・上位は3つまで（重みの並びのまま）", () => {
  const p = planKindLedger({ focus: [{ k: "other", w: 999 }, { k: "bogus", w: 900 }, ...FOCUS, { k: "unread", w: 1 }], counts: COUNTS, ledger: [] });
  assert.deepEqual(p.focus.map((f) => f.kind), ["link_broken", "not_subdivided", "no_measure"]);
});

h("■ 朝の1枚・quality_daily・書く口");
t("朝の1枚: 見出しは芯（統括の受け持ち・穴に並ぶ）・型ごとに 順位・重み・数／線・持ち主・行・書いていない回は「--write で書く」", () => {
  const p = planKindLedger({ focus: FOCUS, counts: { ...COUNTS, link_broken: null }, ledger: [row(100, kindCountTitle("not_subdivided"))] });
  const ls = kindLedgerLines(p, null);
  assert.match(ls[0], /^### 芯: 重点の型の台帳/);
  assert.match(ls[1], /^- 1\. 連携が切れている（重み 394\.5）: 数が読めない/);
  assert.match(ls[2], /^- 2\. 細分化が足りない（重み 383\.8）: 数 181／線 90｜作業員W2｜開いた行 #100$/);
  assert.match(ls[3], /^- 3\. 物差しが無い（重み 339\.8）: 数 233／線 116｜統括役｜行を作る（--write で書く）$/);
  const ls2 = kindLedgerLines(p, { created: [{ id: 777, kind: "no_measure" }], closed: [], failed: 1 });
  assert.ok(ls2.some((l) => /行を作った #777/.test(l)) && ls2.some((l) => /🔴 台帳に書けなかった 1件/.test(l)));
});
t("quality_daily: 数の読めた型ごと pointer_kind:<型>（value 数・n 線）と pointer_kind:focus_over（上位のうち線を超えた数／数の読めた上位）", () => {
  const p = planKindLedger({ focus: FOCUS, counts: { link_broken: 5, not_subdivided: 181, no_measure: null }, ledger: [] });
  const rs = kindCountRows(p, { link_broken: 5, not_subdivided: 181, no_measure: null }, "2026-12-26");
  assert.deepEqual(rs.map((r) => [r.metric, r.value, r.n]), [["pointer_kind:link_broken", 5, 8], ["pointer_kind:not_subdivided", 181, 90], ["pointer_kind:focus_over", 1, 2]]);
  assert.ok(rs.every((r) => r.day === "2026-12-26" && r.scope === "all"));
  assert.equal((rs[2].detail.focus as unknown[]).length, 3);
});
t("書く口: 作る行は found_gap・todo・持ち場の持ち主をそのまま（W1 を統括役にしない）・札・assign の記録／閉じる行は done_at と理由", async () => {
  const calls: Array<{ table: string; op: string; payload: unknown; eq?: unknown }> = [];
  let nextId = 900;
  const fake = { from: (table: string) => ({
    insert: (payload: unknown) => { calls.push({ table, op: "insert", payload }); return { select: () => ({ single: async () => ({ data: { id: nextId++ }, error: null }) }), then: (r: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(r) }; },
    update: (payload: unknown) => ({ eq: async (_c: string, v: unknown) => { calls.push({ table, op: "update", payload, eq: v }); return { error: null }; } }),
  }) };
  const p = planKindLedger({ focus: FOCUS, counts: { link_broken: 17, not_subdivided: 50, no_measure: 233 }, ledger: [row(101, kindCountTitle("not_subdivided"))] });
  const res = await writeKindLedger(fake as never, p, Date.parse("2026-12-25T21:30:00Z"));
  assert.deepEqual(res.created.map((x) => x.kind), ["link_broken", "no_measure"]);
  assert.deepEqual(res.closed, [{ id: 101, kind: "not_subdivided", stage: "done" }]);
  const ins = calls.filter((c) => c.table === "work_items" && c.op === "insert").map((c) => c.payload as Record<string, unknown>);
  assert.equal(ins[0].owner, "作業員W1"); assert.equal(ins[0].origin, "found_gap"); assert.equal(ins[0].stage, "todo"); assert.equal(ins[0].area, "指摘の点検");
  assert.deepEqual(ins[0].kb_ids, ["b0eb9d27"]); assert.equal(ins[0].title, kindCountTitle("link_broken"));
  const ev = calls.filter((c) => c.table === "work_item_events").map((c) => c.payload as Record<string, unknown>);
  assert.equal(ev.length, 2); assert.equal(ev[0].kind, "assign"); assert.match(String(ev[0].note), /持ち主 作業員W1・重点の型 link_broken/);
  const up = calls.find((c) => c.op === "update")!;
  assert.equal(up.eq, 101); assert.equal((up.payload as Record<string, unknown>).stage, "done");
  assert.equal((up.payload as Record<string, unknown>).done_at, "2026-12-25T21:30:00.000Z");
  assert.match(String((up.payload as Record<string, unknown>).next_step), /^点検で線の下に戻った（2026-12-25T21:30Z）: 数 50 ≤ 線 90/);
});

h("■ self-improve の配線（全部の回だけ・--write の時だけ書く・数の元）");
const si = lines("scripts/self-improve.ts");
const siText = si.join("\n");
t("重点の型の台帳は全部の回（doChecks && doCore）・止める POINTER_KIND_LEDGER=off・書くのは flag(\"write\") の時だけ", () => {
  const i = si.findIndex((l) => l.includes("doChecks && doCore") && l.includes("POINTER_KIND_LEDGER"));
  assert.ok(i > 0, "門の行が無い");
  const block = si.slice(i, i + 16).join("\n");
  assert.match(block, /planKindLedger\(\{ focus: focus\.kinds, counts: kindCounts/);
  assert.match(block, /flag\("write"\) \? await pk\.writeKindLedger/);
  assert.match(block, /\.like\("title", "%重点の型「%"\)/);
  assert.match(block, /止まった/, "落ちた時は 落ちた節 に拾われる見出し");
});
t("数の元: 連携が切れている＝芯③ の弱い所・細分化が足りない＝芯② の項目・点検のある型＝点検の行の数（数える点検の無い型は数に入れない）", () => {
  assert.match(siText, /kindCounts\.link_broken = cl\.weak\.length;/);
  assert.match(siText, /kindCounts\.not_subdivided = items;/);
  assert.match(siText, /for \(const o of outs\) if \(!isStubCheck\(o\)\) kindCounts\[o\.kind\] = gapRowsOf\(o\.gaps\);/);
  // 台帳の口は数が全部そろった後（芯③・芯② の後）
  const at = (re: RegExp) => si.findIndex((l) => re.test(l));
  assert.ok(at(/kindCounts\.link_broken = /) < at(/doChecks && doCore && .*POINTER_KIND_LEDGER/) && at(/kindCounts\.not_subdivided = /) < at(/doChecks && doCore && .*POINTER_KIND_LEDGER/));
});
t("数える点検の無い型は 穴 0 と書かない・quality_daily の check_gaps は空（null）・quality_daily に pointer_kind の行", () => {
  assert.match(siText, /この型を数える点検は無い（穴 0 は数えていない印）/);
  assert.match(siText, /metric: `check_gaps:\$\{o\.kind\}`, scope: "all", value: isStubCheck\(o\) \? null : o\.gaps\.length/);
  assert.match(siText, /\.\.\.kindQd,/);
  assert.match(siText, /の穴から直す（竹内さんの指摘の重みが一番大きい\$\{kindTopNote\}）/);
});
t("物差しが無い の数: 点検の行の数（rows）＝スイッチの数（前は rows が無く毎日 1）", () => {
  const ofc = lines("scripts/owner-feedback-check.ts").join("\n");
  assert.match(ofc, /detail: un\.slice\(0, 40\)\.join\(","\), rows: un\.length \}/);
  assert.match(ofc, /export const STUB_RAN = "今ある点検";/);
  assert.match(ofc, /else out\.push\(\{ kind: k, ran: STUB_RAN,/);
});
t("数え方の変わり目の印（12/26）に check_gaps と pointer_kind", async () => {
  const { COUNT_CHANGE_MARKS } = await import("../count-change-marks");
  const m = COUNT_CHANGE_MARKS.find((x) => x.switches.includes("pointer_kind:*"));
  assert.ok(m && m.day === "2026-12-26" && m.switches.includes("check_gaps:link_broken") && m.switches.includes("check_gaps_rows:no_measure"));
});

(async () => {
  // 非同期の試験（書く口・印）も含めて、並べた試験を全部待つ
  await chain;
  // 見張りの1行（#1601 ④）: 毎朝の数が止まったら「作ったのに回っていない」（scripts/check-stale.ts）が持ち主つきで台帳に出す
  try {
    const { expectedMetrics } = await import("../../check-stale");
    const e = expectedMetrics().find((x) => x.metric === "pointer_kind:focus_over");
    assert.ok(e && e.owner === "作業員W2", "check-stale が重点の型の台帳の数を見ていない");
    pass++; console.log("  ✓ 見張りの1行: check-stale の毎日の数に pointer_kind:focus_over（持ち主 作業員W2）");
  } catch (err) { fail++; console.log(`  ✗ 見張りの1行: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`); }
  console.log(`\npointer-kind-ledger: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
