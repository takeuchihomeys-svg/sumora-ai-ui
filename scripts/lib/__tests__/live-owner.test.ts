// npx tsx scripts/lib/__tests__/live-owner.test.ts
// 2026-11-22 作業員N2（統括役の頼み）: 持ち主を今いる作業員に読み替える表
// 2026-11-23: 4人体制（P・A・L・N2）。昔の名前は付け替え先へ（K2→P・M→A・H→N2・G→L・N→N2・R→A・K→P）
// 2026-11-24 作業員A: 2人体制（A・L・竹内さんの決め）。P→A・N2→L（K2→P→A・H→N2→L・N→N2→L・K→P→A）
// 2026-12-25 作業員W2（#1695 ③・統括役の付け替え #1723 の後）: 今いるのは作業員W1・作業員W2。もういない名前（A・L も）は全部統括役・段の持ち場は統括役の決め待ち。
//   表の自己点検: 付け替えの先と段の持ち場は「今いる作業員か統括役」だけ（表の作業員を変えて付け替えの先を直し忘れると、ここで止まる＝11/24 から 12/25 まで A・L のまま残った型）
import assert from "node:assert/strict";
import { currentOwnerOf, ownerNamesOf, LIVE_WORKERS, OLD_WORKER_TO_LIVE, STAGE_TO_LIVE } from "../live-owner";

let n = 0;
const ok = (what: string, cond: boolean) => { assert.ok(cond, what); n++; };

ok("今いるのは作業員W1・作業員W2", JSON.stringify([...LIVE_WORKERS].sort()) === JSON.stringify(["作業員W1", "作業員W2"]));
ok("表の作業員に統括役・重なりを入れない", !LIVE_WORKERS.includes("統括役") && new Set(LIVE_WORKERS).size === LIVE_WORKERS.length);
ok("付け替えの先は今いる作業員だけ（もういない名前を先にしない）", Object.values(OLD_WORKER_TO_LIVE).every((w) => LIVE_WORKERS.includes(w)));
ok("付け替えの元に今いる作業員を入れない", Object.keys(OLD_WORKER_TO_LIVE).every((w) => !LIVE_WORKERS.includes(w)));
ok("段の持ち場は今いる作業員か統括役だけ", Object.values(STAGE_TO_LIVE).every((w) => w === "統括役" || LIVE_WORKERS.includes(w)));
ok("段の鍵は13（11/21 の割り振りと同じ鍵・owner-feedback-check の試験で STAGE_OWNER と揃っているかを見る）",Object.keys(STAGE_TO_LIVE).sort().join(",") === ["in", "read", "sent", "next", "bridge", "writer", "conductor", "staff", "check", "tool_cond", "tool_rank", "tool_api", "tool_react"].sort().join(","));

for (const w of ["作業員W1", "作業員W2"]) ok(`今いる作業員はそのまま（${w}）`, currentOwnerOf(w) === w);
for (const dead of ["作業員A", "作業員L", "作業員K2", "作業員M", "作業員H", "作業員G", "作業員N", "作業員R", "作業員K", "作業員P", "作業員N2", "作業員1", "作業員25", "作業員D", "作業員C", "作業員F", "作業員L2", "作業員W3"]) {
  ok(`もういない作業員は統括役（${dead}）`, currentOwnerOf(dead) === "統括役");
}
ok("複数なら先の今いる作業員（もういない名前が先でも）", currentOwnerOf("作業員L・作業員W2") === "作業員W2" && currentOwnerOf("作業員W1・作業員W2") === "作業員W1");
ok("括弧の注記は見ない", currentOwnerOf("作業員W2（要件は作業員M・next_send は作業員I）") === "作業員W2" && currentOwnerOf("統括役（入口の直しは W1）") === "統括役");
ok("もういない作業員は行の段の持ち場（今は統括役）", currentOwnerOf("作業員22", "tool_rank.star") === "統括役" && currentOwnerOf("作業員22", "writer.reply") === "統括役");
ok("段でも決まらなければ統括役", currentOwnerOf("作業員9", "rag.knowledge") === "統括役" && currentOwnerOf("作業員16") === "統括役");
ok("段の鍵（read・check）は段の持ち場", currentOwnerOf("read") === STAGE_TO_LIVE.read && currentOwnerOf("check") === STAGE_TO_LIVE.check);
ok("統括役・空", currentOwnerOf("統括役") === "統括役" && currentOwnerOf(null) === "統括役" && currentOwnerOf("  ") === "統括役");
ok("返す名前はいつも今いる作業員か統括役", ["作業員A", "read", "x", "作業員W1・作業員L", null].every((o) => { const w = currentOwnerOf(o); return w === "統括役" || LIVE_WORKERS.includes(w); }));
ok("名前に分ける（括弧の注記を外す・・,、空白）", JSON.stringify(ownerNamesOf("作業員W1（入口は W2）・作業員L, 統括役、作業員D 作業員F")) === JSON.stringify(["作業員W1", "作業員L", "統括役", "作業員D", "作業員F"]) && ownerNamesOf(null).length === 0);
console.log(`live-owner: ok ${n}`);
