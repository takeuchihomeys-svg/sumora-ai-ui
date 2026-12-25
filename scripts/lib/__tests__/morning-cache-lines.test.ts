// npx tsx scripts/lib/__tests__/morning-cache-lines.test.ts — 朝の1枚の晩の置き場の行の空打ち（2026-11-30 作業員L・一時の置き場だけ・DB なし）
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { morningCacheLines } from "../morning-cache-lines";
import { UNCOMPARABLE_FILE } from "../realmiss-compare";
import { ALL_TESTS_SUMMARY_FILE } from "../all-tests-night";

const dir = mkdtempSync(join(tmpdir(), "mcl-"));
try {
  const now = Date.parse("2026-12-01T07:00:00+09:00");
  const at = new Date(now - 6 * 3_600_000).toISOString(), old = new Date(now - 40 * 3_600_000).toISOString();
  const w = (f: string, j: unknown) => writeFileSync(join(dir, f), JSON.stringify(j));
  w("completeness.json", { at, morning: "- ★完成度 X" });
  w("gap-intake.json", { at, morningWeak: "- 今日いちばん弱い所 上位3 Y", morning: "- 穴の集め口 Z\n- 新しい土台・地図の候補 U" });
  w("owner-questions-pending.json", { at, rows: [{ topic: "場面の決まり" }, { topic: "場面の決まり" }, { topic: "新しい土台・地図" }] });
  w("ledger-on-prod.json", { at, lifeAt: old, morning: "- 台帳の on と本番 L" });
  w("loop-table.json", { at, morning: "- 輪の表 R" });
  w("domain-close.json", { at: old, morning: "- 分野ごとの閉じる D" });
  mkdirSync(join(dir, "night-a-1130")); const ma = join(dir, "night-a-1130", "morning-a.md"); writeFileSync(ma, "# A\n\n- 1\n- 2\n");
  const t = new Date(now - 3_600_000); utimesSync(ma, t, t);
  const r = morningCacheLines(dir, now);
  assert.deepEqual(r.top, ["- ★完成度 X", "- 今日いちばん弱い所 上位3 Y"], "一番上: 完成度 → 弱い所");
  const heads = ["- 穴の集め口", "- 新しい土台・地図の候補", "- 竹内さんへの質問の貯め口", "- 台帳の on と本番", "- 輪の表", "- A の朝の1枚"];
  assert.equal(r.body.length, heads.length, "古い分野の閉じるは出さない");
  heads.forEach((h, k) => assert.ok(r.body[k].startsWith(h), `本文の並び ${k}: ${r.body[k]}`));
  assert.match(r.body[2], /記録だけ＝書くはずの行）: 3（場面の決まり 2・新しい土台・地図 1）/);
  assert.match(r.body[3], /⚠ スイッチの一生の表が古い/);
  assert.match(r.body[5], /morning-a\.md・3行）/);
  assert.deepEqual(morningCacheLines(join(dir, "無い"), now), { top: [], body: [] }, "置き場が無くても落ちない");
  // 2026-12-03 作業員L 2代目: 返信の一致（reply-match.json）は一番上の先頭・古い（36時間より前）物は出さない
  w("reply-match.json", { at, morning: "- 返信の一致 M" });
  assert.deepEqual(morningCacheLines(dir, now).top, ["- 返信の一致 M", "- ★完成度 X", "- 今日いちばん弱い所 上位3 Y"], "一番上: 返信の一致 → 完成度 → 弱い所");
  w("reply-match.json", { at: old, morning: "- 返信の一致 古い" });
  assert.ok(!morningCacheLines(dir, now).top.some((x) => x.includes("古い")), "古い返信の一致は出さない");
  // 2026-12-25 作業員W2（#1698 ⑤）: 夜の比べの比べられない数は一番上の段の2行目（先頭は竹内さんの決めの返信の一致のまま）・書く側（realmiss-compare.UNCOMPARABLE_FILE）と同じ名前
  w(UNCOMPARABLE_FILE, { at, morning: "- ⚠ 夜の比べ U" }); w("reply-match.json", { at, morning: "- 返信の一致 M" });
  assert.deepEqual(morningCacheLines(dir, now).top.slice(0, 3), ["- 返信の一致 M", "- ⚠ 夜の比べ U", "- ★完成度 X"], "一番上: 返信の一致 → 夜の比べ → 完成度");
  w(UNCOMPARABLE_FILE, { at: old, morning: "- 夜の比べ 古い" });
  assert.ok(!morningCacheLines(dir, now).top.some((x) => x.includes("夜の比べ 古い")), "古い夜の比べは出さない");
  // 2026-12-25 作業員W1（#1709 ②）: 全部の試験の晩の回し＝落ちている時（warn）は一番上・緑は本文・古い物は出さない・書く側と同じ名前
  w(ALL_TESTS_SUMMARY_FILE, { at, warn: true, morning: "- ⚠ 全部の試験 落ちている 2" });
  assert.ok(morningCacheLines(dir, now).top.includes("- ⚠ 全部の試験 落ちている 2"), "落ちている時は一番上");
  w(ALL_TESTS_SUMMARY_FILE, { at, warn: false, morning: "- 全部の試験 落ちている 0" });
  { const r2 = morningCacheLines(dir, now); assert.ok(r2.body.includes("- 全部の試験 落ちている 0") && !r2.top.some((x) => x.includes("全部の試験")), "緑は本文"); }
  w(ALL_TESTS_SUMMARY_FILE, { at: old, warn: true, morning: "- ⚠ 全部の試験 古い" });
  { const r3 = morningCacheLines(dir, now); assert.ok(![...r3.top, ...r3.body].some((x) => x.includes("全部の試験 古い")), "古い要約は出さない"); }
  assert.equal(ALL_TESTS_SUMMARY_FILE, "all-tests-night.json");
  console.log("morning-cache-lines ok 14");
} finally { rmSync(dir, { recursive: true, force: true }); }
