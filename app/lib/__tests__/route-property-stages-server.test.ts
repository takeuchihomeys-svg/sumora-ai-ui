// 見積の記録のつながりを読む口（app/lib/route-property-stages-server.ts・台帳 #1971・統括役 12/28 8時台の見つけ①）の単体テスト（LLM も DB も使わない・作り物の読む口）
// 実行: npx tsx app/lib/__tests__/route-property-stages-server.test.ts（全 PASS で exit 0）
// 見る物: ①off・会話なしは読まない（読む口を1度も呼ばない）②on は見積の記録→つながる見積の AIX の2つだけを読む（会話・種類・id で絞る）
//   ③失敗・時間切れ・例外は空 ④組む純関数（つながる AIX の無い記録・名前の無い記録は使わない）⑤brain-core は今の呼び出しの引数に値を入れるだけ
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stageEstimateLinksOf, stageEstimateLinksFromRows, STAGE_ESTIMATE_LINKS_LIMIT, type StageEstimateClient } from "../route-property-stages-server";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };

type Fake = { data: unknown[] | null; error: { message: string } | null } | "hang" | "throw";
/** 作り物の読む口（呼ばれた表と、つないだ絞り込みを残す） */
function fakeClient(tables: Record<string, Fake>) {
  const calls: { table: string; ops: Array<[string, unknown[]]> }[] = [];
  const client = {
    from(table: string) {
      const c = { table, ops: [] as Array<[string, unknown[]]> };
      calls.push(c);
      const res: Fake = tables[table] ?? { data: [], error: null };
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") {
            if (res === "hang") return () => undefined;
            if (res === "throw") return (_ok: (v: unknown) => void, ng: (e: unknown) => void) => ng(new Error("boom"));
            return (okFn: (v: unknown) => void) => okFn(res);
          }
          return (...args: unknown[]) => { c.ops.push([String(prop), args]); return chain; };
        },
      });
      return chain;
    },
  };
  return { calls, client: client as unknown as StageEstimateClient };
}
const ON = { PROPERTY_STAGE_LINE: "on" };
const ER = { data: [
  { aix_usage_log_id: "a1", item_index: 1, property_name: "リバーサイド南 403号室" },
  { aix_usage_log_id: "a1", item_index: 0, property_name: "  " },
  { aix_usage_log_id: "a2", item_index: 0, property_name: "物件確認の見積" }, // つながる AIX が見積の AIX でない（2つ目の読みに出ない）
], error: null };
const AX = { data: [{ id: "a1", created_at: "2026-12-05T01:00:00.000+00:00" }], error: null };

(async () => {
  // ① off・会話なし
  {
    const f = fakeClient({ estimate_records: ER, aix_usage_logs: AX });
    ok("① off は空・読む口を呼ばない", (await stageEstimateLinksOf("c1", { client: f.client, env: {} })).length === 0 && f.calls.length === 0, f.calls);
    ok("① 会話なしは空・読む口を呼ばない", (await stageEstimateLinksOf(null, { client: f.client, env: ON })).length === 0 && f.calls.length === 0, f.calls);
  }
  // ② on
  {
    const f = fakeClient({ estimate_records: ER, aix_usage_logs: AX });
    const got = await stageEstimateLinksOf("c1", { client: f.client, env: ON });
    ok("② on は見積の記録のつながりを返す（名前の無い記録・見積の AIX につながらない記録は使わない）",
      JSON.stringify(got) === JSON.stringify([{ aix_at: "2026-12-05T01:00:00.000+00:00", item_index: 1, property_name: "リバーサイド南 403号室" }]), got);
    ok("② 読むのは見積の記録→見積の AIX の2つだけ", f.calls.map((c) => c.table).join(",") === "estimate_records,aix_usage_logs", f.calls.map((c) => c.table));
    const o0 = JSON.stringify(f.calls[0]?.ops), o1 = JSON.stringify(f.calls[1]?.ops);
    ok("② 見積の記録は会話で絞り・つながりのある行だけ・新しい順に上限まで", o0.includes('["eq",["conversation_id","c1"]]') && o0.includes('["not",["aix_usage_log_id","is",null]]') && o0.includes(`["limit",[${STAGE_ESTIMATE_LINKS_LIMIT}]]`) && o0.includes('"ascending":false'), o0);
    ok("② AIX は会話・見積の AIX（estimate_sheet）・つながる id で絞る", o1.includes('["eq",["conversation_id","c1"]]') && o1.includes('["eq",["aix_type","estimate_sheet"]]') && o1.includes('["in",["id",["a1","a2"]]]'), o1);
  }
  // ③ 失敗・時間切れ・例外
  {
    const e1 = fakeClient({ estimate_records: { data: null, error: { message: "x" } }, aix_usage_logs: AX });
    ok("③ 見積の記録が読めない時は空（AIX は読まない）", (await stageEstimateLinksOf("c1", { client: e1.client, env: ON })).length === 0 && e1.calls.length === 1);
    const e2 = fakeClient({ estimate_records: ER, aix_usage_logs: { data: null, error: { message: "x" } } });
    ok("③ AIX が読めない時は空", (await stageEstimateLinksOf("c1", { client: e2.client, env: ON })).length === 0);
    const e3 = fakeClient({ estimate_records: { data: [], error: null }, aix_usage_logs: AX });
    ok("③ 見積の記録が無い時は空（AIX は読まない）", (await stageEstimateLinksOf("c1", { client: e3.client, env: ON })).length === 0 && e3.calls.length === 1);
    const h = fakeClient({ estimate_records: "hang" });
    const t0 = Date.now();
    const hv = await stageEstimateLinksOf("c1", { client: h.client, env: ON, timeoutMs: 40 });
    ok("③ 時間切れは空（待つのは決めた時間まで）", hv.length === 0 && Date.now() - t0 < 2000, Date.now() - t0);
    const th = fakeClient({ estimate_records: "throw" });
    const warn = console.warn; let warned = ""; console.warn = (m: unknown) => { warned = String(m); };
    const tv = await stageEstimateLinksOf("c1", { client: th.client, env: ON });
    console.warn = warn;
    ok("③ 例外は空・印の付いた warn を1行", tv.length === 0 && warned.includes("route-property-stages:estimate-links-failed"), warned);
  }
  // ④ 組む純関数
  {
    const got = stageEstimateLinksFromRows(
      [{ aix_usage_log_id: "a1", item_index: 2, property_name: " ベイコート " }, { aix_usage_log_id: null, item_index: 0, property_name: "id なし" }, { aix_usage_log_id: "zz", item_index: 0, property_name: "AIX なし" }, { aix_usage_log_id: "a1", item_index: 0, property_name: null }],
      [{ id: "a1", created_at: "2026-12-05T01:00:00Z" }, { id: null, created_at: "2026-12-06T01:00:00Z" }],
    );
    ok("④ つながる AIX の無い記録・id の無い記録・名前の無い記録は使わない・名前の前後の空白は落とす", JSON.stringify(got) === JSON.stringify([{ aix_at: "2026-12-05T01:00:00Z", item_index: 2, property_name: "ベイコート" }]), got);
  }
  // ⑤ brain-core は今の呼び出しの引数に値を入れるだけ（文も分かれ道も足さない・off は読まない口を通す）
  {
    const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
    const call = src.indexOf("const ar0raw = applyRouteBrainTextIfEnabled({");
    const end = src.indexOf("\n      });", call);
    const at = src.indexOf('stageEstimateLinks: await (await import("@/app/lib/route-property-stages-server")).stageEstimateLinksOf(conversationId)', call);
    ok("⑤ brain-core は applyRouteBrainTextIfEnabled の引数の中で読む口を呼ぶ（1か所だけ）", call > 0 && at > call && at < end && src.split("route-property-stages-server").length === 2, { call, at, end });
  }
  console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
  process.exit(fail ? 1 : 0);
})();
