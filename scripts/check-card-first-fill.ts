// scripts/check-card-first-fill.ts — #827 c: AIX_READ_CARD_FIRST(_AIMS_LIVE) を試験の写しの問題に当てて、物件確認した の1通目の札が埋まるかを数える（読むだけ・LLM なし・DB なし）
// 使い方: npx tsx scripts/check-card-first-fill.ts [--qfile=card-first-1215.json]
//   問題の写し（<倉庫の根>/.claude/exam-cache/aix-text-exam/<qfile>・伏せ済み）の body.recent_messages と snap.testBrainMeta から、
//   off（今）／FIRST だけ on／FIRST＋AIMS_LIVE on の3つで札を作り、目的・中期の行の有無を出す。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { aixReadCardFirstNote, aixReadCardFirstLiveUsed, trailingCustomerText } from "../app/lib/aix-brain-read-card";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const QFILE = join(examCacheRoot(), "aix-text-exam", arg("qfile", "card-first-1215.json"));
type Q = { id: string; aixType: string; picker?: string | null; body: Record<string, unknown>; snap?: { testBrainMeta?: Record<string, unknown> } };
const qs = ((JSON.parse(readFileSync(QFILE, "utf8")) as { questions: Q[] }).questions ?? []).filter((q) => q.aixType === "property_check_result");
// --net-v2: 細かい状態の網の2版（ROUTE_SUBSTATE_NET_V2）でも数える。写しの URL は〈URL〉に伏せてあり、本番の網（https://）に当たらない＝
//   --url-shape で〈URL〉を本番と同じ形（https://…）に戻して数える（中身は伏せたまま・形だけ）
const NETV2 = process.argv.includes("--net-v2") ? { ROUTE_SUBSTATE_NET_V2: "on" } : {};
Object.assign(process.env, NETV2); // その場で作る計算（turnAimsForAixCard）は process.env を読む
const URL_SHAPE = process.argv.includes("--url-shape");
// --result-aims: 確認の結果の表（AIX_READ_CARD_FIRST_RESULT_AIMS）も on
const RA = process.argv.includes("--result-aims") ? { AIX_READ_CARD_FIRST_RESULT_AIMS: "on" } : {};
const ENV_FIRST = { AIX_READ_CARD_FIRST: "on", ...NETV2, ...RA }, ENV_LIVE = { AIX_READ_CARD_FIRST: "on", AIX_READ_CARD_FIRST_AIMS_LIVE: "on", ...NETV2, ...RA };
let filledFirst = 0, filledLive = 0, aims = 0;
for (const q of qs) {
  const msgs = ((q.body.recent_messages ?? q.body.recentMessages) as Array<{ sender?: string; text?: string; rawCreatedAt?: string }> | undefined) ?? [];
  const lastCustomerAt = [...msgs].reverse().find((m) => m.sender === "customer")?.rawCreatedAt ?? null;
  const meta = q.snap?.testBrainMeta ?? null;
  const live0 = trailingCustomerText(msgs); const live = URL_SHAPE ? live0.replace(/〈URL〉|<URL>/g, "https://example.invalid/x") : live0;
  const off = aixReadCardFirstNote(meta, "property_check_result", {}, { lastCustomerAt, liveCustomerText: live, checkPattern: String(q.body.check_pattern ?? q.picker ?? "") });
  const first = aixReadCardFirstNote(meta, "property_check_result", ENV_FIRST, { lastCustomerAt, liveCustomerText: live, checkPattern: String(q.body.check_pattern ?? q.picker ?? "") });
  const both = aixReadCardFirstNote(meta, "property_check_result", ENV_LIVE, { lastCustomerAt, liveCustomerText: live, checkPattern: String(q.body.check_pattern ?? q.picker ?? "") });
  const used = aixReadCardFirstLiveUsed(meta, ENV_LIVE, { lastCustomerAt, liveCustomerText: live, checkPattern: String(q.body.check_pattern ?? q.picker ?? "") }, both);
  if (first) filledFirst++; if (both) filledLive++; if (/この番の目的|次の2〜3番の狙い/.test(both)) aims++;
  console.log(`${q.id} off=${off ? "札" : "空"} FIRST=${first ? "札" : "空"} +AIMS_LIVE=${both ? "札" : "空"}${used ? "（その場で作った目的・中期）" : ""}`);
  console.log(`   最後のお客様の連投の長さ ${live.length}字`);
  if (both) console.log(both.split("\n").filter((l) => l.startsWith("・")).map((l) => `   ${l}`).join("\n"));
}
console.log(`\n${qs.length}問: FIRST だけで札 ${filledFirst} ／ FIRST＋AIMS_LIVE で札 ${filledLive}（目的か中期の行 ${aims}）`);
