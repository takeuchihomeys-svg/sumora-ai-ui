// scripts/lib/__tests__/turn-pickers.test.ts — #1736 竹内さんの AIX の番にボタン＋ピッカーをつなぐ（LLM 0・DB 0・本文なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AIX_CATALOG } from "../../../app/lib/aix-catalog";
import { PICKER_BOUNDARY_MS, PICK_KNOWN, joinTurnPickers, pickJoinSummary, pressKeyOf, pressRowOf, type JoinTurn, type PressRow } from "../turn-pickers";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const M = 60_000, H = 3_600_000;

t("鍵: 記録（picker_choices・従来の列）からボタン＋ピッカー。文は渡さない＝推定しない", () => {
  assert.deepEqual(pressKeyOf({ aix_type: "property_recommendation", picker_choices: { pickup_type: "継続ピックアップ" } }), { key: "property_recommendation/継続ピックアップ", ks: "recorded" });
  assert.deepEqual(pressKeyOf({ aix_type: "property_recommendation", send_mode: "widen" }), { key: "property_recommendation/条件広げピックアップ", ks: "recorded" });
  assert.deepEqual(pressKeyOf({ aix_type: "property_check_result", check_pattern: "available" }), { key: "property_check_result/available", ks: "recorded" });
  assert.deepEqual(pressKeyOf({ aix_type: "application_push", app_sub_mode: "format" }), { key: "application_push/format", ks: "recorded" });
  // 文から推定しない（catalogKeyOfPress は文があれば normal と推す）
  assert.deepEqual(pressKeyOf({ aix_type: "property_send", send_mode: null }), { key: "property_send", ks: "empty" });
  assert.deepEqual(pressKeyOf({ aix_type: "estimate_sheet", picker_choices: null }), { key: "estimate_sheet", ks: "empty" });
});
t("鍵: catalogKeyOfPress に場合の無いボタン（cost_explain）も主のピッカーの値で鍵にする", () => {
  assert.deepEqual(pressKeyOf({ aix_type: "cost_explain", picker_choices: { cost_explain_mode: "fee", fee_label: "1ヶ月" } }), { key: "cost_explain/fee", ks: "recorded" });
  assert.deepEqual(pressKeyOf({ aix_type: "cost_explain", picker_choices: { fee_label: "1ヶ月" } }), { key: "cost_explain", ks: "empty" });
});
t("鍵: ピッカーの無いボタン・一覧に無いボタン・一覧に無い値（値は書かない）", () => {
  assert.deepEqual(pressKeyOf({ aix_type: "meeting_place", picker_choices: { anything: "x" } }), { key: "meeting_place", ks: "no_picker" });
  assert.deepEqual(pressKeyOf({ aix_type: "mgmt_old_kind" }), { key: "mgmt_old_kind", ks: "unknown_button" });
  assert.deepEqual(pressKeyOf({ aix_type: null }), { key: "(種類なし)", ks: "unknown_button" });
  assert.deepEqual(pressKeyOf({ aix_type: "estimate_sheet", picker_choices: { estimate_count: 2 } }), { key: "estimate_sheet/(一覧に無い値)", ks: "unknown_value" });
  const odd = pressKeyOf({ aix_type: "viewing_invite", picker_choices: { viewing_mode: "山田様のお部屋" } });
  assert.equal(odd.ks, "unknown_value");
  assert.ok(!odd.key.includes("山田"), "一覧に無い値の中身を鍵に書かない");
});
t("手元の行: 会話は頭8字・送っていない時は sMs null・picker_choices は有り無しだけ（中身と文は持たない）", () => {
  const r = pressRowOf({ conversation_id: "abcdef12-3456-7890-abcd-ef1234567890", aix_type: "estimate_sheet", picker_choices: { estimate_count: "single" }, created_at: "2026-10-01T01:00:00Z", sent_at: null })!;
  assert.deepEqual(r, { c: "abcdef12", t: "estimate_sheet", cMs: Date.parse("2026-10-01T01:00:00Z"), sMs: null, key: "estimate_sheet/single", ks: "recorded", pc: true });
  assert.deepEqual(Object.keys(r).sort(), ["c", "cMs", "key", "ks", "pc", "sMs", "t"]);
  assert.equal(pressRowOf({ conversation_id: null, aix_type: "x", created_at: "2026-10-01T01:00:00Z", sent_at: null }), null);
  assert.equal(pressRowOf({ conversation_id: "abcdef12", aix_type: "x", created_at: "壊れた", sent_at: null }), null);
});

// ── 結び ──
const T0 = "2026-10-02T10:00:00.000Z";
const at = (h: number, m = 0, s = 0) => new Date(Date.parse(T0) + h * H + m * M + s * 1000).toISOString();
const turns: JoinTurn[] = [
  { conv: "c1aaaaaa", n: 1, at: at(0), act: "aix:property_recommendation", scope: "in", nextCustH: 1 },
  { conv: "c1aaaaaa", n: 2, at: at(2), act: "reply:answer", scope: "in", nextCustH: 0.5 },
  { conv: "c1aaaaaa", n: 3, at: at(4), act: "aix:estimate_sheet", scope: "post_apply", nextCustH: null },
  { conv: "c1aaaaaa", n: 4, at: at(6), act: "aix:unknown", scope: "in", nextCustH: 2 },
  { conv: "c3cccccc", n: 1, at: at(0), act: "aix:property_send", scope: "in", nextCustH: 1 },
  { conv: "c4dddddd", n: 1, at: at(0), act: "aix:viewing_invite", scope: "in", nextCustH: 1 },
  { conv: "c5eeeeee", n: 1, at: at(0), act: "aix:estimate_sheet", scope: "in", nextCustH: 1 },
  { conv: "c6ffffff", n: 1, at: at(0), act: "aix:viewing_invite", scope: "in", nextCustH: 1 },
];
const row = (c: string, tp: string, sentAt: string | null, key: string, ks: PressRow["ks"], pc = true, createdAt?: string): PressRow =>
  ({ c, t: tp, cMs: Date.parse(createdAt ?? sentAt ?? at(0)), sMs: sentAt ? Date.parse(sentAt) : null, key, ks, pc });
const rows: PressRow[] = [
  /* 0 */ row("c1aaaaaa", "property_recommendation", at(0, 0, 0.5), "property_recommendation/継続ピックアップ", "recorded"),
  /* 1 */ row("c1aaaaaa", "property_send", at(0, 5), "property_send/normal", "recorded"),
  /* 2 */ row("c1aaaaaa", "viewing_invite", at(1, 30), "viewing_invite/通常", "recorded"),
  /* 3 */ row("c1aaaaaa", "estimate_sheet", at(4, 0, 10), "estimate_sheet", "empty", false),
  /* 4 */ row("c1aaaaaa", "estimate_sheet", null, "estimate_sheet/single", "recorded", true, at(4, 1)),
  /* 5 */ row("c1aaaaaa", "phone_call", at(5, 59), "phone_call", "no_picker", false),
  /* 6 */ row("c1aaaaaa", "viewing_invite", at(1, 2), "viewing_invite/通常", "recorded"),
  /* 7 */ row("c2bbbbbb", "estimate_sheet", at(0), "estimate_sheet/single", "recorded"),
  /* 8 */ row("dd34f5b0", "estimate_sheet", at(0), "estimate_sheet/single", "recorded"),
  /* 9 */ row("c1aaaaaa", "estimate_sheet", at(50), "estimate_sheet/single", "recorded"),
  /* 10 */ row("c1aaaaaa", "property_send", at(-1), "property_send/normal", "recorded"),
  /* 11 */ row("c1aaaaaa", "property_check_result", at(2, 10), "property_check_result/available", "recorded"),
  /* 12 */ row("c3cccccc", "property_check_result", at(0, 1), "property_check_result/available", "recorded"),
  /* 13 */ row("c5eeeeee", "property_send", at(0, 3), "property_send/normal", "recorded"),
  /* 14 */ row("c5eeeeee", "estimate_sheet", at(0, 3), "estimate_sheet/multi", "recorded"),
  /* 15 */ row("c3cccccc", "property_send", at(0, 2), "property_send/normal", "recorded"),
  /* 16 */ row("c6ffffff", "viewing_invite", at(0, 0, -0.5), "viewing_invite/通常", "recorded"),
];
const pcFirstMs = Date.parse(at(3)); // 番3（at 4h）は後・番1（0h）は前
const snapshotMs = Date.parse(at(40));
const j = joinTurnPickers(turns, rows, { snapshotMs, pcFirstMs, testConvs: new Set(["dd34f5b0"]) });
const pick = (conv: string, n: number) => j.picks.find((p) => p.conv === conv && p.n === n)!;

t("結び: AIX の番ごとに一番早い送った記録（番の始め−1秒から）を当てる・返信の番は出さない", () => {
  assert.equal(j.picks.length, 7);
  assert.ok(!j.picks.some((p) => p.act.startsWith("reply:")));
  assert.deepEqual({ s: pick("c1aaaaaa", 1).status, k: pick("c1aaaaaa", 1).key }, { s: "recorded", k: "property_recommendation/継続ピックアップ" });
  assert.equal(j.usedBy[0], j.picks.indexOf(pick("c1aaaaaa", 1)));
  // 送った時刻が番の始めの 0.5秒前でも同じ番（表の inTurn の −1秒と同じ）
  assert.deepEqual({ s: pick("c6ffffff", 1).status, k: pick("c6ffffff", 1).key }, { s: "recorded", k: "viewing_invite/通常" });
});
t("結び: ピッカーのあるボタンで値が無い番は 9/27 より前＝記録なし・後＝記録が空（外れにしない＝鍵 null）", () => {
  // 番3 は pcFirst より後（4h > 3h）→ 記録が空
  assert.deepEqual({ s: pick("c1aaaaaa", 3).status, k: pick("c1aaaaaa", 3).key }, { s: "empty", k: null });
  const early = joinTurnPickers(turns, rows, { snapshotMs, pcFirstMs: Date.parse(at(5)) });
  assert.equal(early.picks.find((p) => p.conv === "c1aaaaaa" && p.n === 3)!.status, "none_before");
});
t("結び: aix:unknown の番＝記録が無い番・枠に記録が無い＝row_missing・種類が違う＝type_mismatch（自分の確かめ）", () => {
  assert.equal(pick("c1aaaaaa", 4).status, "no_row");
  assert.equal(pick("c4dddddd", 1).status, "row_missing");
  // 一番早い記録（1分）の種類が違えば、後の同じ種類（2分）を拾わない＝表の一手と同じ記録だけ
  assert.equal(pick("c3cccccc", 1).status, "type_mismatch");
  assert.equal(j.usedBy[12], null);
  assert.equal(j.usedBy[15], null);
});
t("結び: 同じ時刻の記録が並ぶ時は種類が act と同じ物（表の並びと揃える）・もう1つは同じ番の2つ目以降", () => {
  assert.deepEqual({ s: pick("c5eeeeee", 1).status, k: pick("c5eeeeee", 1).key }, { s: "recorded", k: "estimate_sheet/multi" });
  assert.equal(j.usedBy[14], j.picks.indexOf(pick("c5eeeeee", 1)));
  assert.equal(j.miss[13], "second_in_turn");
});
t("つながらない記録の訳: 送っていない・試し・表に無い会話・表の後・最初の番より前・2つ目以降・境目・番の外・返信の番の中・分からない番の直前", () => {
  assert.equal(j.miss[0], null);
  assert.equal(j.miss[1], "second_in_turn");
  assert.equal(j.miss[2], "outside_turn");
  assert.equal(j.miss[4], "not_sent");
  assert.equal(j.miss[5], "near_unknown_turn");
  assert.equal(j.miss[6], "boundary");
  assert.equal(j.miss[7], "no_conv");
  assert.equal(j.miss[8], "test_conv");
  assert.equal(j.miss[9], "after_table");
  assert.equal(j.miss[10], "before_first_turn");
  assert.equal(j.miss[11], "in_reply_turn");
  assert.equal(PICKER_BOUNDARY_MS, 3 * M);
});
t("数え: 番の状態（範囲の内・9/27 の前後・ボタンごと）と押した記録（全部・picker_choices のある行）", () => {
  const s = pickJoinSummary(j.picks, rows, j, pcFirstMs);
  assert.equal(s.turns.aix, 7);
  assert.deepEqual(s.turns.byStatus, { recorded: 3, empty: 1, no_row: 1, type_mismatch: 1, row_missing: 1 });
  assert.equal(s.turns.inScope, 6);
  assert.deepEqual(s.turns.before, { recorded: 3, type_mismatch: 1, row_missing: 1 });
  assert.deepEqual(s.turns.after, { empty: 1, no_row: 1 });
  assert.deepEqual(s.turns.byButton.estimate_sheet, { empty: 1, recorded: 1 });
  assert.equal(s.presses.all, rows.length);
  assert.equal(s.presses.used, 4);
  assert.equal(s.presses.byMiss.second_in_turn, 4); // 1・12（種類が違って使わなかった行）・13・15
  assert.equal(s.presses.pc.all, rows.filter((r) => r.pc).length);
  assert.equal(s.presses.pc.used, 3);
});
t("名前だけ: 鍵は一覧の鍵・ボタンだけ・一覧に無い値の印のどれか", () => {
  const keys = new Set(AIX_CATALOG.map((e) => e.key));
  for (const p of j.picks) if (p.key) assert.ok(keys.has(p.key) || p.key.endsWith("/(一覧に無い値)"), p.key);
  assert.ok(PICK_KNOWN.has("recorded") && !PICK_KNOWN.has("empty") && !PICK_KNOWN.has("none_before"));
});
t("読み口の形: DB から文の列（generated_text・property_names・prefill）を読まない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "turn-pickers.ts"), "utf8").split(/\r?\n/);
  const sel = src.filter((l) => /\.select\(/.test(l));
  assert.ok(sel.length >= 1, "select が無い");
  for (const l of sel) assert.ok(!/generated_text|property_names|prefill|prop_cost_notes|send_keyword/.test(l), l.trim());
  assert.ok(src.some((l) => /22時/.test(l)), "夜だけの関所が無い");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
