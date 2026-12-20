// app/lib/__tests__/desired-area-stations-stage.test.ts — 書く口が会話の入れ物（ALS）の外でも段（yuma 等）を読めるか（作業員D・2026-12-08 夕）
import type { SupabaseClient } from "@supabase/supabase-js";
import "../switch-stage";
import { desiredAreaStationsOnFor, areaStageCtx } from "../desired-area-stations-server";
import { desiredAreaStationsOn } from "../desired-area-stations";
import { runWithSwitchStage } from "../switch-stage";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const YUMA = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7", OTHER = "00000000-0000-4000-8000-000000000001";
// conversations を property_customer_id で引く所だけの作り物
const fakeDb = (convId: string | null) => ({ from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: convId ? [{ id: convId }] : [], error: null }) }; return q; } }) as unknown as SupabaseClient;
(async () => {
  process.env.DESIRED_AREA_STATIONS_STORE_STAGE = "yuma";
  delete process.env.DESIRED_AREA_STATIONS_STORE;
  t("入れ物の外で直に読むと yuma の段は届かない（直す前の形）", desiredAreaStationsOn() === false);
  t("お客様の id から会話を引いて YUMA なら on", (await desiredAreaStationsOnFor(fakeDb(YUMA), { customerId: "pc1" })).on === true);
  t("会話 id を渡せばそれで読む", (await desiredAreaStationsOnFor(fakeDb(null), { conversationId: YUMA })).on === true);
  t("YUMA でない会話は off", (await desiredAreaStationsOnFor(fakeDb(OTHER), { customerId: "pc1" })).on === false);
  t("会話が分からない時は off（yuma は会話の要る段）", (await desiredAreaStationsOnFor(fakeDb(null), {})).on === false);
  const inner = await runWithSwitchStage({ conversationId: YUMA, overrides: [], loadedAt: 0, fellBack: false }, () => areaStageCtx(fakeDb(OTHER), { customerId: "pc1" }));
  t("もう会話の入れ物の中なら作り直さない（null）", inner === null);
  process.env.DESIRED_AREA_STATIONS_STORE_STAGE = "all";
  t("all は会話が分からなくても on", (await desiredAreaStationsOnFor(fakeDb(null), {})).on === true);
  delete process.env.DESIRED_AREA_STATIONS_STORE_STAGE;
  console.log(`desired-area-stations-stage: ${pass} 通過・${fail} 失敗`);
  if (fail) process.exitCode = 1;
})();
