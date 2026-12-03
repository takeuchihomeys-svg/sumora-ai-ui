// 2026-12-03 作業員A: 画像の読みの前倒し（AIX_IMAGE_LEDGER_PREFETCH）の純関数と配線の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isOwnImageUrl, secondsSincePick, imageLedgerPrefetchOn, PREFETCH_ACTIONS } from "../image-ledger-store";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const BASE = "https://x.supabase.co";
t("自分の storage（property-images）の画像だけ", () => isOwnImageUrl(`${BASE}/storage/v1/object/public/property-images/aix/c/1.jpg`, BASE) && !isOwnImageUrl("https://evil.example/a.jpg", BASE) && !isOwnImageUrl(`${BASE}/storage/v1/object/public/other/a.jpg`, BASE) && !isOwnImageUrl("x", ""));
t("選んでからの秒", () => secondsSincePick({ ledger: null, picked_at: "2026-12-03T00:00:00Z", created_at: null }, Date.parse("2026-12-03T00:01:30Z")) === 90 && secondsSincePick(null) === null && secondsSincePick({ ledger: null, picked_at: null, created_at: null }) === null);
t("既定 off・物件の AIX だけ", () => !imageLedgerPrefetchOn({}) && PREFETCH_ACTIONS.has("property_send") && PREFETCH_ACTIONS.has("property_recommendation") && !PREFETCH_ACTIONS.has("estimate_sheet"));
const led = readFileSync(join(__dirname, "..", "image-read-ledger.ts"), "utf8");
t("台帳: on の時だけ表を URL で先に引き（指紋の待ちの前）、読めた台帳を表に残す", () => led.indexOf("store.storedRowByUrl(url)") > 0 && led.indexOf("store.storedRowByUrl(url)") < led.indexOf("const hash = await imageContentHash(url)") && led.includes("if (l && prefetchOn) await store.saveLedgerRow("));
const api = readFileSync(join(__dirname, "..", "..", "api", "image-ledger", "prefetch", "route.ts"), "utf8");
t("API: 会話の入れ物に入ってから off を見る（yuma の段が効く）・off ならすぐ返す・物件の AIX と自分の画像だけ・after で読む", () => api.indexOf("await enterStage(conversationId);") > 0 && api.indexOf("await enterStage(conversationId);", api.indexOf("export async function POST")) < api.indexOf("if (!imageLedgerPrefetchOn())", api.indexOf("export async function POST")) && api.indexOf("if (!imageLedgerPrefetchOn())") < api.indexOf("after(") && api.includes("PREFETCH_ACTIONS.has(action)") && api.includes("isOwnImageUrl(url)"));
t("API: GET はこの会話で on かだけを返す（入れ物に入ってから）", () => api.includes("export async function GET") && api.includes("return NextResponse.json({ on: !!conversationId && imageLedgerPrefetchOn() });"));
const modal = readFileSync(join(__dirname, "..", "..", "components", "AixModal.tsx"), "utf8");
t("画面: 印が on でない時は何もしない（先にアップロードしない）・画像を選んだ所の1か所（会話で on かを聞いてから先にアップロード）", () => modal.includes('if (process.env.NEXT_PUBLIC_AIX_IMAGE_LEDGER_PREFETCH !== "on" || !conversationId) return;') && (modal.match(/\/api\/image-ledger\/prefetch/g) ?? []).length === 2 && modal.includes("if (!on) return;"));
const mig = readFileSync(join(__dirname, "..", "..", "api", "migrate-schema", "route.ts"), "utf8");
t("migrate-schema: 表と RLS", () => mig.includes("CREATE TABLE IF NOT EXISTS image_read_ledgers") && mig.includes("ALTER TABLE image_read_ledgers ENABLE ROW LEVEL SECURITY;"));
console.log(`image-ledger-store: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
