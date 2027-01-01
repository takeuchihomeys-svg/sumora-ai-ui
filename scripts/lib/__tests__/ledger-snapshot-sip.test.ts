// scripts/lib/__tests__/ledger-snapshot-sip.test.ts — brain-exam-add.ledgerSnapshot の「送った資料の読み」の道（2027-01-02 作業員W1・台帳 #2256 の子）
//   DB は作り物（fetch を差し替える・網に出ない・LLM なし）。行はすべて作った物
//   ① 既定（EXAM_LEDGER_SIP なし）は資料の読みを読まず、ほかの表の写しは決まった形のまま（on の時とも1字も同じ）
//   ② on の時は pickSipRowsAsOfDesc の選び方（aix_log なし・後で埋めてまだ無い行なし・正解より後の読みは空）＝正解の時刻より後の読みの中身が写しに残らない
import assert from "node:assert/strict";

let pass = 0, fail = 0;
const t = async (name: string, fn: () => Promise<void> | void) => { try { await fn(); pass++; } catch (e) { fail++; console.error(`NG ${name}\n`, e); } };

const AT = "2026-11-10T10:00:00.000Z", GOLD = "2026-11-10T10:30:00.000Z";
const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 10, h, m)).toISOString();
const SIP = [
  { image_url: "https://x.invalid/u1.jpg", conversation_id: "c-fake", property_name: "見本ハイツ", room_no: "101", source: "aix", created_at: iso(9), channel: "line", facts: { note: "山田様" }, facts_read_at: iso(9, 5) },
  { image_url: "https://x.invalid/u2.jpg", conversation_id: "c-fake", property_name: "見本ハイツ", room_no: "102", source: "vision", created_at: iso(9, 10), channel: "line", facts: { note: "b" }, facts_read_at: iso(10, 20) },
  { image_url: "https://x.invalid/u3.jpg", conversation_id: "c-fake", property_name: "見本コート", room_no: "201", source: "vision", created_at: iso(9, 20), channel: "line", facts: { note: "c" }, facts_read_at: iso(12) },
  { image_url: "https://x.invalid/u4.jpg", conversation_id: "c-fake", property_name: "見本コート", room_no: "202", source: "backfill", created_at: iso(8), channel: "line", facts: { note: "d" }, facts_read_at: "2026-11-20T00:00:00.000Z" },
  { image_url: "https://x.invalid/u6.jpg", conversation_id: "c-fake", property_name: "見本荘", room_no: "1", source: "aix_log:property_check_result", created_at: iso(9, 30), channel: "line", facts: { note: "f" }, facts_read_at: iso(9, 31) },
];
const AIX = [{ id: "a1", conversation_id: "c-fake", aix_type: "property_check_result", created_at: iso(9, 50), sent_at: iso(10, 5), property_example_backfilled_at: iso(11), note: "山田様へ" }];
const calls: Array<{ table: string; limit: string | null }> = [];

async function main() {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fake-db.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
  delete process.env.EXAM_LEDGER_SIP; delete process.env.EXAM_LEDGER_CHECK_TASKS;
  const orig = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(String(input instanceof Request ? input.url : input));
    const table = u.pathname.split("/rest/v1/")[1] ?? "";
    calls.push({ table, limit: u.searchParams.get("limit") });
    const rows = table === "sent_image_properties" ? SIP : table === "aix_usage_logs" ? AIX : [];
    return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const { ledgerSnapshot } = await import("../../brain-exam-add");
    const mask = (s: string) => s.replace(/山田/g, "（名前）");
    const log = console.log; console.log = () => {};
    const off = await ledgerSnapshot("c-fake", null, AT, mask, GOLD);
    const offCalls = calls.splice(0);
    process.env.EXAM_LEDGER_SIP = "on";
    const on = await ledgerSnapshot("c-fake", null, AT, mask, GOLD);
    const onCalls = calls.splice(0);
    const onNoGold = await ledgerSnapshot("c-fake", null, AT, mask);
    calls.splice(0);
    delete process.env.EXAM_LEDGER_SIP;
    console.log = log;

    await t("既定: 資料の読みの表を読まない・欄を作らない", () => {
      assert.ok(!offCalls.some((c) => c.table === "sent_image_properties"));
      assert.ok(!("sent_image_properties" in off));
    });
    await t("既定: ほかの表の写しは決まった形（時刻の未来は null・落とす列は落とす・伏せる）", () => {
      assert.deepEqual(Object.keys(off), ["aix_usage_logs", "sent_properties", "property_pickups", "estimate_records", "viewings", "viewing_history", "sent_facts"]);
      assert.deepEqual(off.aix_usage_logs, [{ ago: 10, row: { id: "a1", conversation_id: "c-fake", aix_type: "property_check_result", created_at: iso(9, 50), sent_at: null, note: "（名前）様へ" } }]);
      assert.deepEqual(offCalls.map((c) => `${c.table}:${c.limit}`), ["aix_usage_logs:40", "sent_properties:40", "property_pickups:40", "estimate_records:30", "viewings:10", "viewing_history:10", "sent_facts:40"]);
    });
    await t("既定の道は on の時とも1字も同じ（on は資料の読みの欄を足すだけ）", () => {
      const rest = { ...on }; delete (rest as Record<string, unknown>).sent_image_properties;
      assert.equal(JSON.stringify(rest), JSON.stringify(off));
    });
    await t("on: 選び方は1つ（aix_log なし・後で埋めてまだ無い行なし・多めに読む）", () => {
      const urls = (on.sent_image_properties ?? []).map((r) => String(r.row.image_url).replace(/.*\//, ""));
      assert.deepEqual(urls, ["u1.jpg", "u2.jpg", "u3.jpg"]);
      assert.equal(onCalls.find((c) => c.table === "sent_image_properties")?.limit, "400");
    });
    await t("on: 正解の時刻より後の読みの中身は写しに残らない・前に読めた物は残る・番より後の時刻は null", () => {
      const by = new Map((on.sent_image_properties ?? []).map((r) => [String(r.row.image_url).replace(/.*\//, ""), r.row]));
      assert.equal(by.get("u3.jpg")!.facts, null);
      assert.deepEqual(by.get("u2.jpg")!.facts, { note: "b" });
      assert.equal(by.get("u2.jpg")!.facts_read_at, null);
      assert.deepEqual(by.get("u1.jpg")!.facts, { note: "（名前）様" });
      assert.equal(by.get("u1.jpg")!.facts_read_at, iso(9, 5));
    });
    await t("on: 正解の時刻を渡さない時は番の時刻で切る（番の後に読んだ物も空）", () => {
      const by = new Map((onNoGold.sent_image_properties ?? []).map((r) => [String(r.row.image_url).replace(/.*\//, ""), r.row]));
      assert.equal(by.get("u2.jpg")!.facts, null);
      assert.deepEqual(by.get("u1.jpg")!.facts, { note: "（名前）様" });
    });
  } finally { globalThis.fetch = orig; }
  console.log(`ledger-snapshot-sip: ${pass} 件 OK${fail ? `・${fail} 件 NG` : ""}`);
  if (fail) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
