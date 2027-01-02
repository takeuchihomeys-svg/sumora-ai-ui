// scripts/lib/__tests__/redetect-guard.test.ts — 台帳の入口で済んだ行と同じ題の出し直しを止める（#2235 問3）
// 実行: npx tsx scripts/lib/__tests__/redetect-guard.test.ts
// 行は本番の id と段・つながりの形だけ（題は作った文）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  titleKeyOf, switchOnOf, redetectGuardOf, stopNoteOf, reopenNoteOf, isReopenedDone, redetectDropReasonOf, REDETECT_STOP_MARK, REDETECT_REOPEN_MARK, type GuardRow,
  recurTimesOf, closeReasonsOf, recurHeadOf, redoNoteOf, pillarViaOf, recurRootCandidatesOf, recurLine, gateSameOf, REDETECT_REDO_RE, RECUR_HOLE_MARK, RECUR_HOLE_MIN,
  type ParentInfo, type RecurRow,
} from "../redetect-guard";
import { DROP_REASON_RE } from "../stall-detectors";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const done = (x: Partial<GuardRow> & { id: number; title: string }): GuardRow => ({ stage: "done", done_at: "2026-11-22T08:04:00+09:00", ...x });

t("題の鍵: 空白・全角半角・句読点・括弧・中黒・コロン・矢印の揺れは同じ鍵（悪い入力を止める）", () => {
  const base = "連携の地図の段 next: 値の来る所が決まっていない行 2";
  for (const v of [
    "連携の地図の段 next：値の来る所が決まっていない行 2",
    "連携の地図の段　next: 値の来る所が決まっていない行２",
    " 連携の地図の段 NEXT:値の来る所が決まっていない行 2 ",
    "連携の地図の段・next: 値の来る所が、決まっていない行（2）",
  ]) assert.equal(titleKeyOf(v), titleKeyOf(base), v);
  assert.notEqual(titleKeyOf("連携の地図の段 next: 値の来る所が決まっていない行 3"), titleKeyOf(base), "数が違えば別の題");
  assert.notEqual(titleKeyOf("数え方を実物で照らしていない: scripts/check-conductor.ts"), titleKeyOf("数え方を実物で照らしていない: scripts/check-conductors.ts"));
  assert.equal(titleKeyOf("ルール"), "ルール", "長音は残す");
});

t("スイッチが本番で on か: 段の表 all／on だけ on・off／pct／shadow は on でない・表に無ければ既定が on の時だけ", () => {
  const ov = [{ switch_name: "A_ON", stage: "all" }, { switch_name: "B_OFF", stage: "off" }, { switch_name: "C_PCT", stage: "pct:30" }];
  assert.equal(switchOnOf("A_ON", ov, "off"), true);
  assert.equal(switchOnOf("B_OFF", ov, "on"), false, "表が既定より強い");
  assert.equal(switchOnOf("C_PCT", ov, null), false);
  assert.equal(switchOnOf("D_NONE", ov, "on"), true);
  assert.equal(switchOnOf("D_NONE", ov, "shadow"), false);
  assert.equal(switchOnOf("D_NONE", ov, null), false);
});

t("止める: 済んだ #487・#603 と同じ題の #651 は作らない（一番新しく済んだ #603 に1行）・開いた同じ題や dropped は見ない", () => {
  const title = "連携の地図の段 next: 値の来る所が決まっていない行 2";
  const rows: GuardRow[] = [
    done({ id: 487, title, done_at: null, updated_at: "2026-11-22T08:04:00+09:00" }),
    done({ id: 603, title, done_at: null, updated_at: "2026-11-23T01:00:00+09:00" }),
    { id: 700, title, stage: "dropped" },
    { id: 701, title, stage: "todo" },
  ];
  const g = redetectGuardOf({ title: "連携の地図の段 next：値の来る所が決まっていない行 2", origin: "found_gap" }, rows);
  assert.equal(g.kind, "stop");
  assert.equal(g.done.id, 603); // assert.equal で g は「止める」に絞られる
  assert.equal(redetectGuardOf({ title: "連携の地図の段 tool_api: 作った文", origin: "found_gap" }, rows).kind, "create");
  assert.equal(redetectGuardOf({ title, origin: "found_gap" }, rows.filter((r) => r.stage !== "done")).kind, "create", "済んだ行が無ければ作る");
});

t("開いた扱い: 済んだ行のスイッチが本番で on でない → reopen（作らない・反映の抜けを隠さない）・on なら stop", () => {
  const title = "作った文: スイッチの直し";
  const rows: GuardRow[] = [done({ id: 407, title, switch_name: "SEND_COMBO_TABLE", switch_default: "off" })];
  const g = redetectGuardOf({ title, origin: "found_gap" }, rows, [{ switch_name: "SEND_COMBO_TABLE", stage: "off" }]);
  assert.equal(g.kind, "reopen");
  assert.equal(g.kind === "reopen" && g.switchName, "SEND_COMBO_TABLE");
  assert.equal(redetectGuardOf({ title, origin: "found_gap" }, rows, [{ switch_name: "SEND_COMBO_TABLE", stage: "all" }]).kind, "stop");
});

t("竹内さんの頼み（owner_request・meeting・題の【…竹内さん…】）は止めない＝頼み直しは新しい頼み・自分自身とは照らさない・短すぎる題は照らさない", () => {
  const title = "【11/27 竹内さん・地図の次の土台】時間の地図";
  const rows: GuardRow[] = [done({ id: 808, title })];
  assert.equal(redetectGuardOf({ title, origin: null }, rows).kind, "create");
  assert.equal(redetectGuardOf({ title: "作った文の題", origin: "meeting" }, [done({ id: 1, title: "作った文の題" })]).kind, "create");
  assert.equal(redetectGuardOf({ title: "作った文の題", origin: "found_gap", id: 1 }, [done({ id: 1, title: "作った文の題" })]).kind, "create");
  assert.equal(redetectGuardOf({ title: "a b", origin: "found_gap" }, [done({ id: 2, title: "ab" })]).kind, "create");
});

t("済んだ行に足す1行と dropped の訳: 印・元の道具・#2235。訳は stall-detectors の「訳のある dropped」に当たる", () => {
  const s = stopNoteOf("01/01 20:40", "pillar-intake-run", "#2300");
  assert.ok(s.startsWith("[01/01 20:40 入口] ") && s.includes(REDETECT_STOP_MARK) && s.includes("pillar-intake-run") && s.includes("#2300"));
  const r = reopenNoteOf("01/01 20:40", "work-items --add", "SEND_COMBO_TABLE");
  assert.ok(r.includes(REDETECT_REOPEN_MARK) && r.includes("SEND_COMBO_TABLE"));
  assert.equal(isReopenedDone({ stage: "done", next_step: `前の行\n${r}` }), true);
  assert.equal(isReopenedDone({ stage: "todo", next_step: r }), false);
  const g = redetectGuardOf({ title: "作った文の題です", origin: "found_gap" }, [done({ id: 633, title: "作った文の題です" })]);
  assert.ok(g.kind !== "create");
  assert.match(redetectDropReasonOf(g, "pillar-intake-run"), DROP_REASON_RE);
});

t("つなぎの点検: 入口2つがこの関数を通す（work-items --add と pillar-intake-run）", () => {
  const wi = readFileSync(join(ROOT, "scripts", "work-items.ts"), "utf8");
  const pr = readFileSync(join(ROOT, "scripts", "lib", "pillar-intake-run.ts"), "utf8");
  for (const [name, src] of [["work-items.ts", wi], ["pillar-intake-run.ts", pr]] as const) {
    assert.ok(src.includes("redetectGuardOf("), `${name} が redetectGuardOf を呼ぶ`);
    assert.ok(src.includes("stopNoteOf(") && src.includes("reopenNoteOf("), `${name} が済んだ行に1行足す`);
  }
  const iAdd = wi.indexOf("async function cmdAdd()"), iGuard = wi.indexOf("redetectStoppedForAdd(", iAdd), iInsert = wi.indexOf('from("work_items").insert(row)', iAdd);
  assert.ok(iAdd > 0 && iGuard > iAdd && iInsert > iGuard, "--add は作る前に照らす");
  const iHelper = wi.indexOf("async function redetectStoppedForAdd(");
  assert.ok(iHelper > 0 && wi.indexOf("redetectGuardOf(", iHelper) > iHelper, "照らす関数は redetectGuardOf を通す");
  const iFloat = pr.indexOf("rootsToPlace(outside, rows)"), iPrGuard = pr.indexOf("redetectGuardOf(", iFloat), iPlace = pr.indexOf("placeFloating(", iFloat);
  assert.ok(iFloat > 0 && iPrGuard > iFloat && iPlace > iPrGuard, "柱の入口は置く前に照らす");
});

// ───────── また出た回数と前に閉じた訳（#2235 ア・統括役 01/02 16時台「N回目の数え方: あなたの案でよい」「3回目からは前に閉じた訳を並べて…根の行にまとめる候補」） ─────────
t("また出た回数: 同じ題の行の数 − 1 ＋ 再発の1行の数・やめた行は数えない・止めた1行は再発でない・空は 0", () => {
  assert.equal(recurTimesOf([]), 0);
  assert.equal(recurTimesOf([{ stage: "todo", next_step: "" }]), 0, "1本目は数えない");
  assert.equal(recurTimesOf([{ stage: "done", next_step: "" }, { stage: "done", next_step: "" }, { stage: "todo", next_step: null }]), 2, "関所の前の作り直し 2本");
  assert.equal(recurTimesOf([{ stage: "done", next_step: "[01/02 10:41 再発] x\n[12/30 09:00 再発] y" }]), 2, "開き直しの1行は1つずつ");
  assert.equal(recurTimesOf([{ stage: "done", next_step: "" }, { stage: "dropped", next_step: "[01/02 10:41 再発] x" }]), 0, "やめた行は数えない");
  assert.equal(recurTimesOf([{ stage: "done", next_step: "[01/02 10:41 入口] 同じ題の出し直しを止めた（pillar-intake・#2235）" }]), 0, "止めた1行は再発でない");
  assert.equal(RECUR_HOLE_MIN, 3, "3回目から（統括役の言葉）");
});

t("前に閉じた訳: 「点検で緑に戻った（…Z）: 訳」を新しい順・JST の日付・同じ日の同じ訳は1つ・長い訳は切る・時刻の無い古い形は読まない・max", () => {
  const rows = [
    { id: 1, next_step: "点検で緑に戻った（2026-12-30T16:00Z）: 試しの訳 A\n前の字" },
    { id: 2, next_step: "【線】 x\n点検で緑に戻った（2026-12-28T01:00Z）: 試しの訳 B\n点検で緑に戻った（2026-12-30T16:00Z）: 試しの訳 A" },
    { id: 3, next_step: "点検で緑に戻った: 試しの古い形（時刻なし）\n点検で緑に戻った（2026-12-26T01:00Z）: " + "長".repeat(50) },
  ];
  assert.deepEqual(closeReasonsOf(rows).map((c) => [c.at, c.why]), [["12/31", "試しの訳 A"], ["12/28", "試しの訳 B"], ["12/26", `${"長".repeat(36)}…`]], "16:00Z は JST の次の日");
  assert.equal(closeReasonsOf(rows, 1).length, 1);
  assert.deepEqual(closeReasonsOf([{ id: 9, next_step: "済んだ" }, { id: 10, next_step: null }]), []);
});

t("開け直しの1行: 回数を渡さない時は前と同じ字・2回目まで＝回数と前の訳・3回目から＝土台の穴・柱・訳の並び（頭の印は1つのまま）", () => {
  assert.equal(redoNoteOf("01/02 10:41", "check-improve-flow", "12/30", "試しの赤"), "[01/02 10:41 再発] 済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/30・試しの赤）");
  const rs = [{ id: 1, at: "12/31", ms: 2, why: "試しの訳 A" }, { id: 2, at: "12/28", ms: 1, why: "試しの訳 B" }];
  assert.equal(redoNoteOf("01/02 10:41", "check-improve-flow", "12/30", "試しの赤", { n: 2, reasons: rs }), "[01/02 10:41 再発] また出た 2回目（01/02）・前に閉じた訳（12/31）: 試しの訳 A｜済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/30・試しの赤）");
  assert.equal(redoNoteOf("01/02 10:41", "reach-gap-run", "", "", { n: 1, reasons: [] }), "[01/02 10:41 再発] また出た 1回目（01/02）・前に閉じた訳: 記録なし｜済んだ行を、同じ題の赤でまた開いた（reach-gap-run・前の済み ?）");
  const hole = redoNoteOf("01/02 10:41", "check-improve-flow", "12/30", "", { n: 3, reasons: rs, pillar: 1783 });
  assert.equal(hole, `[01/02 10:41 再発] また出た 3回目（01/02）＝${RECUR_HOLE_MARK}（柱 #1783 の子の根の行にまとめる候補・段は自動で変えない）・前に閉じた訳: 12/31 試しの訳 A／12/28 試しの訳 B｜済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/30）`);
  assert.equal([...hole.matchAll(REDETECT_REDO_RE)].length, 1, "頭の印は1つ（ledger-flow-balance と1晩に1回の判定が読む）");
  assert.equal(recurTimesOf([{ stage: "done", next_step: hole }]), 1, "書いた1行は次の数えで1回");
  assert.match(recurHeadOf({ n: 9, reasons: [] }, "01/02"), /^また出た 9回目（01\/02）＝.*（柱 の子の根の行にまとめる候補・段は自動で変えない）・前に閉じた訳: 記録なし$/);
});

t("柱までたどる: 柱の子（via＝その行）・孫（via＝柱の子）・柱に着かない・輪・知らない行", () => {
  const p = new Map<number, ParentInfo>([[1, { parent_id: null, title: "【絶対・柱8】試し" }], [5, { parent_id: 1, title: "束: 試し" }], [7, { parent_id: 5, title: "x" }], [8, { parent_id: 1, title: "y" }], [9, { parent_id: 10, title: "z" }], [10, { parent_id: 9, title: "w" }], [11, { parent_id: null, title: "v" }]]);
  assert.deepEqual(pillarViaOf(8, p), { pillar: 1, via: 8 });
  assert.deepEqual(pillarViaOf(7, p), { pillar: 1, via: 5 });
  assert.equal(pillarViaOf(11, p), null);
  assert.equal(pillarViaOf(9, p), null, "輪は止める");
  assert.equal(pillarViaOf(99, p), null, "知らない行");
});

t("根の行にまとめる候補（純関数）: 題の鍵でまとめる・開いた行だけ・回数 3 以上・回数の多い順→番号・済みだけの題は出ない・min を変えられる・1行の形", () => {
  const rows: RecurRow[] = [
    { id: 21, title: "試しの題 甲", stage: "done", parent_id: 1, next_step: "点検で緑に戻った（2026-12-28T01:00Z）: 訳1" },
    { id: 22, title: "試しの題　甲", stage: "done", parent_id: 1, next_step: "" },
    { id: 23, title: "試しの題・甲", stage: "todo", parent_id: 1, next_step: "[01/02 10:41 再発] x" },
    { id: 31, title: "試しの題 乙", stage: "done", parent_id: 1, next_step: "[01/01 10:41 再発] a\n[12/30 10:41 再発] b\n[12/28 10:41 再発] c\n[12/26 10:41 再発] d" },
    { id: 41, title: "試しの題 丙", stage: "todo", parent_id: null, next_step: "[01/01 10:41 再発] a\n[12/30 10:41 再発] b\n[12/28 10:41 再発] c\n[12/26 10:41 再発] d" },
    { id: 51, title: "試しの題 丁", stage: "todo", parent_id: 1, next_step: "[01/01 10:41 再発] a" },
    { id: 52, title: "試しの題 丁", stage: "dropped", parent_id: 1, next_step: "[12/30 10:41 再発] b\n[12/28 10:41 再発] c" },
  ];
  const p = new Map<number, ParentInfo>([[1, { parent_id: null, title: "【絶対・柱8】試し" }]]);
  for (const r of rows) p.set(r.id, { parent_id: r.parent_id ?? null, title: r.title ?? null });
  const c = recurRootCandidatesOf(rows, p);
  assert.deepEqual(c.map((x) => [x.id, x.n, x.pillar, x.via]), [[41, 4, null, null], [23, 3, 1, null]], "済みだけの 乙・やめた行を数えない 丁 は出ない");
  assert.deepEqual(c[1].reasons.map((x) => `${x.at} ${x.why}`), ["12/28 訳1"]);
  assert.deepEqual(recurRootCandidatesOf(rows, p, 4).map((x) => x.id), [41]);
  assert.match(recurLine(c), /: 2本（#41 4回目（柱の外）・#23 3回目（柱 #1・前に閉じた訳 12\/28 訳1））$/);
  assert.match(recurLine([]), /: 0本$/);
  assert.match(recurLine(null, "試しの訳"), /: 読めなかった（試しの訳）$/);
});

t("関所の照らし方（gateSameOf）: 頭があれば頭と同じ親・無ければ題の鍵・短い鍵は null（insertGateOf と開け直しの数えが同じ物を使う）", () => {
  const byKey = gateSameOf({ title: "試しの照らし方の題 1" })!;
  assert.equal(byKey.byHead, false);
  assert.equal(byKey.same({ id: 1, title: "試しの照らし方の題　1", stage: "done" }), true);
  assert.equal(byKey.same({ id: 2, title: "試しの照らし方の題 2", stage: "done" }), false);
  const byHead = gateSameOf({ title: "束: 「試しの型」3 本" }, { head: "束: 「試しの型」", parentId: 7 })!;
  assert.equal(byHead.byHead, true);
  assert.equal(byHead.same({ id: 3, title: "束: 「試しの型」5 本（12/30）", stage: "done", parent_id: 7 }), true);
  assert.equal(byHead.same({ id: 4, title: "束: 「試しの型」5 本（12/30）", stage: "done", parent_id: 8 }), false, "別の親");
  assert.equal(byHead.same({ id: 5, title: "束: 「試しの型の別」1 本", stage: "done", parent_id: 7 }), false, "「」の切れ目");
  assert.equal(gateSameOf({ title: "ab" }), null);
});

console.log(`ok ${ok}`);
