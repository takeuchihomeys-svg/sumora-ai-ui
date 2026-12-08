// 2026-12-09 作業員C: AIX【物件ピックアップした】の材料にこだわりの地図の1行（PREF_MAP_AIX_PICKUP 既定 off）
//   実行: npx tsx app/lib/__tests__/pref-map-aix-pickup.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://localhost:1";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "dummy";
delete process.env.PREF_MAP_AIX_PICKUP;
async function main() {
  const ptr = await import("../pickup-tiers-reason");
  const pm = await import("../pref-map");
  let ok = 0, ng = 0;
  const t = (name: string, c: boolean) => { if (c) ok++; else { ng++; console.log("NG", name); } };
  t("既定 off", !ptr.prefMapAixPickupOn({}));
  t("on", ptr.prefMapAixPickupOn({ PREF_MAP_AIX_PICKUP: "on" }));
  t("地図なし→空", ptr.prefPickupNote(null, pm.prefMapLine) === "");
  const map = pm.mergePrefMap(null, [{ item: "equipment", strength: "must", emphasis: true, relax_rank: null, quote: "カウンターキッチンは絶対", src: "message", at: "2026-12-09T00:00:00Z" }], { at: "2026-12-09T00:00:00Z", conv: "dd34f5b0", full: true });
  const note = ptr.prefPickupNote(map, pm.prefMapLine);
  t("地図あり→1行と使い方", note.includes("設備=必須・強く言った「カウンターキッチンは絶対」") && note.includes("軸に先に書く"));
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  t("route: 2か所の材料に入る", (route.match(/tiersReason\.pref \?\? ""/g) ?? []).length === 2);
  // off の時は pref を作らない（読みもしない）
  const src = readFileSync(join(__dirname, "..", "pickup-tiers-reason.ts"), "utf8");
  t("off の時は読まない", /if \(prefMapAixPickupOn\(\)\) \{\s*const pm = await import\("\.\/pref-map"\);/.test(src));
  console.log(`pref-map-aix-pickup: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
