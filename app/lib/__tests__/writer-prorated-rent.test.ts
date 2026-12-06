// app/lib/__tests__/writer-prorated-rent.test.ts — #882 の棚卸し（2026-12-06 作業員A）: WRITER_PRORATED_RENT は既定 off・off の時は DB を読まずに null
//   実行: npx tsx app/lib/__tests__/writer-prorated-rent.test.ts
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:1";
process.env.SUPABASE_SERVICE_ROLE_KEY ??= "x";
import assert from "node:assert/strict";

(async () => {
  const m = await import("../prorated-rent-server");
  let pass = 0;
  assert.equal(m.writerProratedRentOn({}), false); pass++;
  assert.equal(m.writerProratedRentOn({ WRITER_PRORATED_RENT: "on" }), true); pass++;
  delete process.env.WRITER_PRORATED_RENT;
  // off: 日割の問いでも読まない（DB に行かない＝null がすぐ返る）
  assert.equal(await m.loadProratedRentForWriter({ conversationId: "00000000-0000-0000-0000-000000000000", customerText: "12月の日割りはいくらですか？" }), null); pass++;
  // on でも PRORATED_RENT_LINE が off なら作らない（同じ計算の元が off）
  process.env.WRITER_PRORATED_RENT = "on"; delete process.env.PRORATED_RENT_LINE;
  assert.equal(await m.loadProratedRentForWriter({ conversationId: "00000000-0000-0000-0000-000000000000", customerText: "12月の日割りはいくらですか？" }), null); pass++;
  delete process.env.WRITER_PRORATED_RENT;
  console.log(`writer-prorated-rent: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
