// 2026-12-03 作業員A（L2 の指摘）: 画像の先読みの「この会話で on か」の答えを会話 id ごとに覚える
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefetchAnswerFor } from "../prefetch-answer-cache";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
(async () => {
  const YUMA = "dd34f5b0", OTHER = "11111111";
  await t("会話を切り替えたら、その会話の答えを聞き直す（前の会話の on を使わない）", async () => {
    const cache = new Map<string, Promise<boolean>>();
    const asked: string[] = [];
    const ask = async (c: string) => { asked.push(c); return c === YUMA; };
    const a = await prefetchAnswerFor(cache, YUMA, ask);
    const b = await prefetchAnswerFor(cache, OTHER, ask);
    return a === true && b === false && asked.join() === `${YUMA},${OTHER}`;
  });
  await t("同じ会話は1回だけ聞く", async () => {
    const cache = new Map<string, Promise<boolean>>();
    let n = 0;
    const ask = async () => { n++; return true; };
    await prefetchAnswerFor(cache, YUMA, ask); await prefetchAnswerFor(cache, YUMA, ask);
    return n === 1;
  });
  await t("聞けなかった・会話 id が無い時は off", async () => {
    const cache = new Map<string, Promise<boolean>>();
    return (await prefetchAnswerFor(cache, YUMA, async () => { throw new Error("x"); })) === false && (await prefetchAnswerFor(cache, "", async () => true)) === false;
  });
  const modal = readFileSync(join(__dirname, "..", "..", "components", "AixModal.tsx"), "utf8");
  await t("配線: 画面は会話 id ごとの覚え（Map）で聞く", () => modal.includes("useRef<Map<string, Promise<boolean>>>(new Map())") && modal.includes("prefetchAnswerFor(prefetchOnRef.current, conversationId,") && !modal.includes("prefetchOnRef.current ??="));
  console.log(`prefetch-answer-cache: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
