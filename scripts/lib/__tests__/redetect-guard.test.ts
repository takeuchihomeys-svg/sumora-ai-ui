// scripts/lib/__tests__/redetect-guard.test.ts — 台帳の入口で済んだ行と同じ題の出し直しを止める（#2235 問3）
// 実行: npx tsx scripts/lib/__tests__/redetect-guard.test.ts
// 行は本番の id と段・つながりの形だけ（題は作った文）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  titleKeyOf, switchOnOf, redetectGuardOf, stopNoteOf, reopenNoteOf, isReopenedDone, redetectDropReasonOf, REDETECT_STOP_MARK, REDETECT_REOPEN_MARK, type GuardRow,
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

console.log(`ok ${ok}`);
