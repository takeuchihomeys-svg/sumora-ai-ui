// app/lib/__tests__/sent-property-area-cue.test.ts — 案 C: お客様が送ってきた物件の駅 → 希望エリアに足すかの候補（2026-12-08 作業員A）
//   実例は 12/08 の当て直し（scripts/audit-sent-property-area-cue.ts・30日25会話）の形を伏せた物
// 実行: npx tsx app/lib/__tests__/sent-property-area-cue.test.ts
import { sentAreaCandidates, sentAreaStaffLine } from "../sent-property-area-cue";
import { buildStationTokenIndex } from "../station-token-index";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const idx = buildStationTokenIndex(["河内山本", "本町", "難波", "桜川", "四ツ橋", "谷町四丁目", "肥後橋", "日本橋", "荒本", "喜連瓜破", "矢田", "十三"]
  .map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ["x線"] })));
const it = (station: string | null, words: string | null = null, at = "2026-12-01T00:00:00Z") => ({ station, at, words });

const a = sentAreaCandidates([it(null), it("河内山本", "よろしくお願いします")], "生野区・東住吉区・平野区・住吉区", idx);
t("区の外の駅（河内山本）は候補", a.length === 1 && a[0].station === "河内山本", a);
t("1行", sentAreaStaffLine(a).includes("河内山本（1件） は希望エリアに無い"), sentAreaStaffLine(a));
const b = sentAreaCandidates([it("谷町四丁目"), it("肥後橋"), it("日本橋")], "西淀川・淀川区・西区・北区・福島区・大阪市中央区", idx);
t("希望の区の中の駅は出さない", b.length === 0, b);
const c = sentAreaCandidates([it("荒本"), it("喜連瓜破")], "堺筋本町駅から12km圏内", idx);
t("範囲の言い方（12km圏内）は決めない", c.length === 0, c);
const d = sentAreaCandidates([it("本町"), it("難波")], "大阪市の堀江・難波・桜川・四ツ橋あたり", idx);
t("希望エリアにある駅（難波）は出さず、無い駅（本町）だけ", d.length === 1 && d[0].station === "本町", d);
t("表に無い駅名は出さない", sentAreaCandidates([it("日本銀行より")], "", idx).length === 0);
t("表が読めない時は空", sentAreaCandidates([it("十三")], "", null).length === 0);
const e = sentAreaCandidates([it("十三", null, "2026-12-01T00:00:00Z"), it("十三", null, "2026-12-02T00:00:00Z"), it("矢田")], "", idx);
t("多い順", e[0].station === "十三" && e[0].count === 2 && e[0].latestAt === "2026-12-02T00:00:00Z", e);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
