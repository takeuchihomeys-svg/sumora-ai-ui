// 2026-12-03 作業員A: 台帳の書き起こしに間取り図の部屋の帖を写す（IMAGE_LEDGER_ROOM_JO・既定 off）と、帖が増えても物件出し・2通目の材料に出ない事
import { readFileSync } from "node:fs";
import { join } from "node:path";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }

(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "x";
  const m = await import("../image-read-ledger");
  const { ledgerFactsNote } = await import("../property-facts-line");
  const { layoutsInText, layoutsFromImages } = await import("../pickup-tiers-reason");
  const { ledgerJoValues, recJoFromLedgerOnly } = await import("../rec-jo-ledger");

  await t("既定 off は今の指示のまま", () => m.ledgerTranscribePrompt({}) === m.LEDGER_TRANSCRIBE_PROMPT && !m.imageLedgerRoomJoOn({}));
  await t("on は部屋の帖の1行を1回だけ足す（読めない・計算・推測はしない線つき）", () => {
    const p = m.ledgerTranscribePrompt({ IMAGE_LEDGER_ROOM_JO: "on" });
    return p !== m.LEDGER_TRANSCRIBE_PROMPT && p.split("間取り図の部屋:").length === 2 && p.includes("かすれて読めない部屋は写さない") && p.includes("専有面積から計算しない") && p.indexOf("間取り図の部屋:") < p.indexOf("- 同じ言葉・同じ行を2回以上書かない");
  });
  // 写した行の実物の形（12/03 の on の読み・物件の資料）
  const LED = { transcript: "【間取り図の洗面】独立した洗面所\n間取タイプ: 1DK\n専有面積: 27.32㎡\n間取り図の部屋: DK 6.3帖・洋室 2.7帖", lines: ["間取り: 1DK", "設備: オートロック・独立洗面台・浴室乾燥機"] };
  await t("1通目の出口: 写した帖は資料に有る＝外さない", () => { const v = ledgerJoValues(LED); const r = recJoFromLedgerOnly("DK約6.3帖に洋室約2.7帖の専有面積27.32㎡の1DKとなります！！", LED, "on"); return v.includes(6.3) && v.includes(2.7) && r.removed.length === 0; });
  await t("設備の事実の行（ledgerFactsNote）に帖は入らない", () => { const n = ledgerFactsNote(LED, false, { AIX_PROPERTY_FACTS_LEDGER: "on" }); return n.includes("オートロック") && !/帖|畳/.test(n); });
  await t("物件出しの段の材料（間取りの字）に帖は入らない", async () => {
    const got = await layoutsFromImages(["u"], async () => ({ items: [{ floorPlan: "1DK（DK6.3帖・洋室2.7帖）" }] }), 500);
    return got.join() === "1DK" && layoutsInText("間取り図の部屋: DK 6.3帖・洋室 2.7帖").every((x) => !/帖/.test(x));
  });
  const src = readFileSync(join(__dirname, "..", "image-read-ledger.ts"), "utf8");
  await t("配線: 書き起こしは ledgerTranscribePrompt() で・記録も同じ指示", () => src.includes("const trPrompt = ledgerTranscribePrompt();") && src.includes("{ type: \"text\", text: trPrompt }") && src.includes("LEDGER_TRANSCRIBE_MAX_TOKENS, trPrompt);"));
  console.log(`image-ledger-room-jo: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
