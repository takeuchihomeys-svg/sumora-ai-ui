// search-mode-brain の試験（off は何も変えない・on の材料の1行・受け取りと保存＝偽の DB）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchModeCondSuffix, searchModeSchemaField, searchModeRawOf, searchModeExtraColumns, recordBrainSearchMode, searchModeCustomerMsgs } from "../search-mode-brain";

// 2026-12-23 作業員W1（統括役の決め C）: コードの既定が all になった＝off は env で明示（戻した時の形）。既定（env 無し）は on と同じ
const OFF = { SEARCH_MODE_BRAIN: "off" }, ON = { SEARCH_MODE_BRAIN: "on" };
const pc = { desired_area: "西区・港区", town_names: null, condition_tiers: null };
const msgs = [{ sender: "customer", text: "西区あたりで探しています", created_at: "2026-12-08T10:15:00Z" }];

// off: 全部空（プロンプト・列・出力は今と同じ）
assert.equal(searchModeCondSuffix(pc, msgs, OFF), "");
assert.equal(searchModeSchemaField(OFF), "");
assert.equal(searchModeExtraColumns(OFF), "");
assert.equal(searchModeRawOf({ search_mode: { mode: "location" } }, OFF), undefined);

// on
const line = searchModeCondSuffix(pc, msgs, ON);
assert.ok(line.startsWith(" / 検索の形の材料: 候補 所在地・確かさ 高"), line);
assert.ok(searchModeSchemaField(ON).startsWith(`, "search_mode": `));
assert.equal(searchModeExtraColumns(ON), ", town_names, condition_tiers");
assert.deepEqual(searchModeRawOf({ search_mode: { mode: "location" } }, ON), { mode: "location" });
assert.equal(searchModeRawOf({ search_mode: null }, ON), undefined);
assert.equal(searchModeCondSuffix({ desired_area: null }, [], ON), "", "条件も手掛かりも無ければ空");

// 受け取りと保存（偽の DB）
function fakeDb(row: Record<string, unknown>) {
  const writes: unknown[] = [];
  const db = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }),
      update: (v: unknown) => { writes.push(v); return { eq: async () => ({ error: null }) }; },
    }),
  };
  return { db: db as never, writes };
}
(async () => {
  const keepTiers = { v: 1, tiers: [{ rank: 1, floor_plans: ["1K"] }] };
  const f = fakeDb({ ...pc, condition_tiers: keepTiers });
  const meta: Record<string, unknown> = { search_mode_brain: { mode: "location", basis: [{ kind: "quote", text: "西区あたりで", ref: "12-08 10:15" }], certainty: "high" } };
  const r = await recordBrainSearchMode(f.db, meta, "pc-1", "abcdef1234567890", ON);
  assert.equal(r.saved, true);
  const w = f.writes[0] as { condition_tiers: Record<string, unknown> };
  assert.deepEqual(w.condition_tiers.tiers, keepTiers.tiers, "段は消さない");
  const sm = w.condition_tiers.search_mode as Record<string, unknown>;
  assert.equal(sm.mode, "location");
  assert.equal(sm.needs_check, false);
  assert.equal(sm.conv, "abcdef12");
  assert.equal((meta.material_marks as Record<string, number>).search_mode, 1);

  // 根拠なし → 要確認で保存
  const g = fakeDb(pc);
  await recordBrainSearchMode(g.db, { search_mode_brain: { mode: "station", certainty: "high" } }, "pc-1", "x", ON);
  assert.equal(((g.writes[0] as { condition_tiers: { search_mode: { needs_check: boolean } } }).condition_tiers.search_mode.needs_check), true);

  // off・出力なし・客なし
  assert.equal((await recordBrainSearchMode(g.db, meta, "pc-1", "x", OFF)).why, "off");
  assert.equal((await recordBrainSearchMode(g.db, {}, "pc-1", "x", ON)).why, "ブレインの出力なし");
  assert.equal((await recordBrainSearchMode(g.db, meta, null, "x", ON)).saved, false);

  // brain-core の配線（式の中で呼ぶだけ・分かれ道を足さない）
  const src = readFileSync(new URL("../brain-core.ts", import.meta.url), "utf8");
  assert.ok(src.includes('${condParts.join(" / ")}${searchModeCondSuffix(pc, typedMessages)}'));
  assert.ok(src.includes("${searchModeSchemaField()}}"));
  assert.ok(src.includes("search_mode_brain: searchModeRawOf(parsed),"));
  // 2026-12-25 W1（統括役の頼み・main で落ちていた）: 12/09〜11 に同じ select へ prefMapExtraColumns()・commuteModeExtraColumns() が続いた＝閉じ括弧の直前でなくてよい。
  //   見るのは「物件顧客の行の select の文字に searchModeExtraColumns() を足している」こと（続けて足した列の関数は何本でもよい）
  assert.ok(/\.select\("[^"]*created_at" \+ searchModeExtraColumns\(\)(?: \+ [A-Za-z]+\(\))*\)/.test(src), "物件顧客の行の select に searchModeExtraColumns() を足している");
  // 2026-12-09: 読みの行が on の時は頭20件＋直近20件（off は頭20件のまま）
  {
    const ms = Array.from({ length: 50 }, (_, i) => ({ sender: i % 2 ? "staff" : "customer", text: `m${i}` }));
    const cust = ms.filter((m) => m.sender === "customer");
    assert.deepEqual(searchModeCustomerMsgs(ms, false).map((m) => m.text), cust.slice(0, 20).map((m) => m.text));
    assert.equal(searchModeCustomerMsgs(ms, true).length, 25, "25件は全部（40件以下）");
    const many = Array.from({ length: 60 }, (_, i) => ({ sender: "customer", text: `c${i}` }));
    const ht = searchModeCustomerMsgs(many, true).map((m) => m.text);
    assert.equal(ht.length, 40); assert.equal(ht[0], "c0"); assert.equal(ht[39], "c59"); assert.ok(!ht.includes("c30"));
  }
  console.log("search-mode-brain: ok");
})().catch((e) => { console.error(e); process.exit(1); });
