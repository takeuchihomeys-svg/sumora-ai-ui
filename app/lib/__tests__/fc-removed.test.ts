// 2026-12-10 作業員D: 最終の点検の直しで消えた文の記録（exit-edits.fcRemovedOf / withFcRemoved）と、
// 保存の前に内部の印を全部外す（draft-text.stripStreamTrailers）のテスト。実物の本文を使う（名前は伏せた）。
// 実行: npx tsx app/lib/__tests__/fc-removed.test.ts
import { createExitRecorder, fcRemovedOf, withFcRemoved } from "../exit-edits";
import { stripStreamTrailers, draftToSendableText } from "../draft-text";

let passed = 0, failed = 0;
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq<T>(a: T, b: T, m = "") { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${m} ${x} !== ${y}`); }

// 実物 82c4d3e8（turn 16952・11/21）: 点検の ESTIMATE_NO_TRIGGER が確認＋見積の約束の文を消した（スタッフはこの文を送った）
const BEFORE_82C = "ご条件お送り頂きありがとうございます😊！！\nお送り頂きました物件の募集状況確認させて頂きます！！確認出来次第、最大限割引させて頂いた初期費用の御見積書を作成しお送りさせて頂きます！！\n大阪市の堀江・難波周辺全域から家賃7万円〜11万円・1LDKで〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！";
const AFTER_82C = "ご条件お送り頂きありがとうございます😊！！\n大阪市の堀江・難波周辺全域から家賃7万円〜11万円・1LDKで〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！";

console.log("fcRemovedOf / withFcRemoved");
it("最終の点検の直しで消えた文と理由のコードが残る（82c4d3e8）", () => {
  const rec = createExitRecorder(true);
  rec.record(1, "final_check_revision", BEFORE_82C, AFTER_82C, ["ESTIMATE_NO_TRIGGER:block", "TIMING_VOCAB_MISMATCH:block"]);
  const fr = fcRemovedOf(rec.edits)!;
  eq(fr.v, 1); eq(fr.n, 2);
  eq(fr.e[0].x, "final_check_revision");
  eq(fr.e[0].r[0], "お送り頂きました物件の募集状況確認させて頂きます！！");
  eq(fr.e[0].w, ["ESTIMATE_NO_TRIGGER:block", "TIMING_VOCAB_MISMATCH:block"]);
});
it("1回目の生成の後処理（gen 1 の出口）は入れない・点検の後の掛け直し（gen 0）は入れる", () => {
  const rec = createExitRecorder(true);
  rec.record(1, "stripVagueDeferral", "あ。い。", "あ。");
  eq(fcRemovedOf(rec.edits), null);
  rec.record(0, "guardPropertyNames", "う。え。", "う。", ["X"]);
  eq(fcRemovedOf(rec.edits)!.e.map((e) => e.x), ["guardPropertyNames"]);
});
it("足しただけ（消えた文なし）は null", () => {
  const rec = createExitRecorder(true);
  rec.record(1, "final_check_revision", "あ。", "あ。い。", ["A:warning"]);
  eq(fcRemovedOf(rec.edits), null);
});
it("文は 50 字・3文・6件まで", () => {
  const rec = createExitRecorder(true);
  const long = "長".repeat(80) + "。";
  for (let k = 0; k < 8; k++) rec.record(0, `x${k}`, `${long}\n${k}a。\n${k}b。\n${k}c。\n残り。`, "残り。");
  const fr = fcRemovedOf(rec.edits)!;
  eq(fr.e.length, 6); eq(fr.e[0].r.length, 3); eq(fr.e[0].r[0].length, 50); eq(fr.n, 32);
});
it("withFcRemoved は confidence に足す・元は変えない・confidence が無ければそのまま", () => {
  const rec = createExitRecorder(true);
  rec.record(2, "final_check_regen", "あ。い。", "あ。", ["RULE_VIOLATION:warning"]);
  const conf = { v: "dc", band: "high", score: 90 };
  const out = withFcRemoved(conf, rec.edits) as Record<string, unknown>;
  eq(out.band, "high"); eq((out.fc_removed as { n: number }).n, 1);
  eq("fc_removed" in conf, false);
  eq(withFcRemoved(null, rec.edits), null);
  eq(withFcRemoved(conf, []), conf);
});
it("記録を止めた（EXIT_EDITS_LOG=off 相当）時は何も足さない", () => {
  const rec = createExitRecorder(false);
  rec.record(1, "final_check_revision", "あ。い。", "あ。", ["A:block"]);
  eq(withFcRemoved({ band: "low" }, rec.edits), { band: "low" });
});

console.log("stripStreamTrailers");
// 実物 d88bc551（見張りの控え 18159・11/26）: 本文が空の生成で、保存の口が FINAL_CHECK の印だけを下書きに置いた
const TRAILER_ONLY = '<<<FINAL_CHECK:{"ok":true,"issues":[],"passes_completed":["rule_check","anomaly_scan","context_check"],"elapsed_ms":1434,"checked_text_hash":"74490926fcbc03b51f878df1bb21922b940463b8"}>>>\n<<<STOP_REASON:end_turn>>>';
it("印だけの下書きは空になる（18159）", () => { eq(stripStreamTrailers(TRAILER_ONLY), ""); });
it("本文の後ろの印は全部外れ、本文は残る", () => {
  const body = "はい！！\nお気をつけてお越しください！！";
  eq(stripStreamTrailers(`${body}\n<<<FINAL_CHECK:{"ok":true}>>>\n<<<SUGGESTED_AIX:{"key":"x"}>>>\n<<<STOP_REASON:end_turn>>>`), body);
});
it("閉じ（>>>）の無い途中で切れた印も末尾まで外す", () => {
  eq(stripStreamTrailers('確認出来次第ご連絡させて頂きます😌！！\n<<<FINAL_CHECK:{"ok":true,"issu'), "確認出来次第ご連絡させて頂きます😌！！");
});
it("印の無い本文は変えない（< の文字・矢印・山かっこを含む）", () => {
  const s = "家賃 < 10万円の候補です！！\n【お部屋】 → 内覧可 >> 明日";
  eq(stripStreamTrailers(s), s);
});
it("画面・自動返信の関数（draftToSendableText）と同じ所を外す", () => {
  eq(draftToSendableText(TRAILER_ONLY), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
