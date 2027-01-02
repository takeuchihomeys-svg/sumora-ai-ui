// 実行: npx tsx scripts/lib/__tests__/switch-own-code.test.ts
// 2027-01-02 統括役（#2253・出口の鎖）: 直した後の版に前の版の悪化を引きずらない・大きな入れ物が毎日変わっても「変わった」にしない
import assert from "node:assert/strict";
import { HUB_SWITCHES, ownCodeChangedSince, splitOwnFiles } from "../switch-own-code";
import { usableOneResults } from "../one-only-files";
import type { OneResult } from "../one-only";

const known = new Set(Array.from({ length: 30 }, (_, i) => `SW_NO_${i}`)), hubText = [...known].map((n) => `stagedOn("${n}")`).join("\n");
const files: Record<string, string> = { "app/lib/own.ts": `stagedOn("SW_NO_1")`, "app/lib/brain-core.ts": hubText };
assert.deepEqual(splitOwnFiles(Object.entries(files).map(([path, text]) => ({ path, text })), known), { own: ["app/lib/own.ts"], hubs: ["app/lib/brain-core.ts"] });
assert.ok(HUB_SWITCHES > 3);
const git = (o: { listed?: string[]; diffOwn?: string; diffHub?: string; none?: boolean; broken?: boolean }) => (a: string[]): string => {
  if (o.broken) throw new Error("bad revision");
  if (a[0] === "grep") { if (o.none) throw Object.assign(new Error("1"), { status: 1 }); return (o.listed ?? Object.keys(files)).map((f) => `HEAD:${f}`).join("\n"); }
  if (a[0] === "show") return files[a[1].replace("HEAD:", "")] ?? "";
  if (a[0] === "diff") return a.some((x) => x.startsWith("-G")) ? o.diffHub ?? "" : o.diffOwn ?? "";
  throw new Error(a.join(" "));
};
const ask = (g: (a: string[]) => string, from: string | null = "abcdef123") => ownCodeChangedSince({ cwd: ".", sw: "SW_NO_1", from, known, git: g });
assert.equal(ask(git({}))!.changed, false);
assert.equal(ask(git({ diffOwn: "app/lib/own.ts\n" }))!.changed, true, "自分のファイルが変わった");
assert.equal(ask(git({ diffHub: "app/lib/brain-core.ts\n" }))!.changed, true, "入れ物の中のその名の行が変わった");
assert.equal(ask(git({ none: true }))!.changed, false);
assert.equal(ask(git({ broken: true })), null, "読めない時は分からない（変わっていないと言わない）"); assert.equal(ask(git({}), null), null); assert.equal(ask(git({}), "HEAD; rm"), null);
// 控えを使ってよいか: 変わった・数えられない・判定に使わない印は使わない（訳を残す）
const r = (label: string, sw: string, o: Partial<OneResult> = {}): OneResult => ({ v: 1, label, switch: sw, night: "01-02", at: "2027-01-02T00:00:00Z", main: "m", head: "abcdef123", ok: true, why: null, problems: [], usd: 0, capUsd: 0.5, recheckSkipped: [], ...o });
let asked = 0;
const u = usableOneResults([r("a", "S1"), r("a2", "S1"), r("b", "S2"), r("c", "S3"), r("d", "S4", { ok: false, why: "版が違う" })], (sw) => { asked++; return sw === "S1" ? { changed: false, why: "" } : sw === "S2" ? { changed: true, why: "自分のコードが変わった" } : null; });
assert.deepEqual(u.use.map((x) => x.label), ["a", "a2"]); assert.deepEqual(u.dropped.map((x) => x.label).sort(), ["b", "c", "d"]); assert.equal(asked, 3, "同じ版は1回だけ聞く");
for (const d of u.dropped) assert.ok(d.why.length > 3);
console.log("switch-own-code OK");
