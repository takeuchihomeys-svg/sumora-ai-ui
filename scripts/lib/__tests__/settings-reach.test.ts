// 2026-12-23 W2（台帳 #1481）: 書いた設定が本番で効いているかの点検の部品（settings-reach.ts）
//   (i) 関数の場所: preferredRegion・vercel.json の functions.regions と X-Vercel-Id の2つ目
//   (ii) 段の表の pct・yuma が入れ物の外でしか読まれない名前（偽のファイルと、この倉庫の本物のコード）
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  routePathOfFile, preferredRegionsInCode, regionDeclsFromVercelJson, functionRegionOfVercelId, regionMisses,
  noCtxOnlyNames, importsOf, readAppFiles, loadTimeOnlyNames, stripComments, type CodeFile,
} from "../settings-reach";

let n = 0;
// ── (i) ──
assert.equal(routePathOfFile("app/api/property-brain/judge/route.ts"), "/api/property-brain/judge"); n++;
assert.equal(routePathOfFile("app/api/a/[id]/route.ts"), "/api/a/_probe", "動く段は仮の字で"); n++;
assert.equal(routePathOfFile("app/lib/x.ts"), null); n++;
assert.deepEqual(preferredRegionsInCode('export const preferredRegion = "sin1";'), ["sin1"]); n++;
assert.deepEqual(preferredRegionsInCode("export const preferredRegion = ['sin1', 'hnd1'];"), ["sin1", "hnd1"]); n++;
assert.equal(preferredRegionsInCode('// export const preferredRegion = "sin1";'), null, "コメントの中は数えない"); n++;
const vj = JSON.stringify({ functions: { "app/api/property-customers/route.ts": { regions: ["sin1"] }, "app/api/x/route.ts": { maxDuration: 30 } } });
assert.deepEqual(regionDeclsFromVercelJson(vj), [{ route: "/api/property-customers", file: "app/api/property-customers/route.ts", want: ["sin1"], via: "vercel.json" }], "regions の無い口は数えない"); n++;
assert.deepEqual(regionDeclsFromVercelJson("{壊れた"), []); n++;
assert.equal(functionRegionOfVercelId("kix1::iad1::abcde-1766473200000-0123456789ab"), "iad1", "2つ目が関数の場所"); n++;
assert.equal(functionRegionOfVercelId("kix1::sin1::abcde-1"), "sin1"); n++;
assert.equal(functionRegionOfVercelId("kix1::abcde-1766473200000"), null, "関数を通らない返り"); n++;
assert.equal(functionRegionOfVercelId(null), null); n++;
const decls = [
  { route: "/api/property-pickups", file: "app/api/property-pickups/route.ts", want: ["sin1"], via: "preferredRegion" as const },
  { route: "/api/property-customers", file: "app/api/property-customers/route.ts", want: ["sin1"], via: "vercel.json" as const },
  { route: "/api/property-brain/judge", file: "app/api/property-brain/judge/route.ts", want: ["sin1"], via: "vercel.json" as const },
];
const rm = regionMisses(decls, new Map([["/api/property-pickups", "iad1"], ["/api/property-customers", "sin1"], ["/api/property-brain/judge", null]]));
assert.deepEqual(rm.miss.map((m) => `${m.route}:${m.got}`), ["/api/property-pickups:iad1"], "12/23 の本番の実測の形（preferredRegion が効かず iad1）"); n++;
assert.equal(rm.ok, 1); assert.deepEqual(rm.unknown, ["/api/property-brain/judge"]); n++;

// ── (ii) 偽のファイル ──
const files: CodeFile[] = [
  { path: "app/api/judge/route.ts", code: 'import { stagedOn } from "@/app/lib/switch-stage";\nexport async function POST() { if (stagedOn("JUDGE_X")) {} }' },
  { path: "app/api/cust/route.ts", code: 'import { switchStageCtxForCustomer } from "@/app/lib/cts";\nasync function listPage() { stagedOn("LIST_X"); }\nexport async function GET() { const ctx = await switchStageCtxForCustomer(sb, id); if (ctx) enterSwitchStage(ctx); stagedOn("NARROW_X"); }' },
  { path: "app/api/reply/route.ts", code: 'import { brainRun } from "@/app/lib/brain";\n// enterSwitchStage( はコメント\nexport async function POST() { enterSwitchStage(await loadSwitchStageCtx(id)); await brainRun(); }' },
  { path: "app/lib/brain.ts", code: 'import { part } from "./part";\nexport async function brainRun() { stagedOn("BRAIN_X"); part(); }' },
  { path: "app/lib/part.ts", code: 'export function part() { return stagedOn("PART_X"); }' },
  { path: "app/lib/conv.ts", code: 'export const on = (cid) => stageOnNow("CONV_X", cid);' },
  { path: "app/api/comment/route.ts", code: '// enterSwitchStage(x)\nexport async function GET() { stagedOn("COMMENT_X"); }' },
];
const has = (p: string) => files.some((f) => f.path === p);
const imp = (p: string) => { const f = files.find((x) => x.path === p); return f ? importsOf(f, has, "/repo") : []; };
assert.deepEqual(imp("app/lib/brain.ts"), ["app/lib/part.ts"], "相対の import"); n++;
assert.deepEqual(imp("app/api/reply/route.ts"), ["app/lib/brain.ts"], "@/ の import"); n++;
const table = ["JUDGE_X", "LIST_X", "NARROW_X", "BRAIN_X", "PART_X", "CONV_X", "COMMENT_X", "GONE_X"].map((s) => ({ switch_name: s, stage: "pct:10" }))
  .concat([{ switch_name: "ALL_X", stage: "all" }, { switch_name: "LOAD_X", stage: "yuma" }]);
const r = noCtxOnlyNames(table, files, imp, new Set(["LOAD_X"]));
assert.deepEqual(r.map((x) => `${x.name}:${x.how}`), ["COMMENT_X:outside_only", "JUDGE_X:outside_only", "LIST_X:outside_only", "LOAD_X:load_time", "NARROW_X:gated_entry"],
  "入れ物の無い口・入れ物に入る前の関数・コメントの中の呼び出しは外／API_SWITCH_STAGE_ENTRY の口は分ける／入れ物から届く部品・会話 id を渡す形・all・読む所の無い名前は数えない"); n++;
assert.deepEqual(noCtxOnlyNames([{ switch_name: "JUDGE_X", stage: "all" }], files, imp), [], "all は入れ物の外でも効く"); n++;
assert.equal(stripComments('a // b\nc /* d */ e "https://x"').replace(/\s+/g, " ").trim(), 'a c e "https://x"', "URL の // は消さない"); n++;
assert.deepEqual([...loadTimeOnlyNames('{ name: "A_X", defaultStage: { kind: "off" }, loadTimeOnly: true },\n{ name: "B_X", defaultStage: { kind: "off" } }')], ["A_X"]); n++;

// ── (ii) この倉庫の本物のコード: 12/23 の本番の実測（JUDGE_PARALLEL_LOAD は入れ物の外・CUSTOMER_ID_CONV_NARROW は API_SWITCH_STAGE_ENTRY の時だけ）と同じに分けるか ──
{
  const root = join(__dirname, "..", "..", "..");
  const real = readAppFiles(root);
  const set = new Set(real.map((f) => f.path));
  const byPath = new Map(real.map((f) => [f.path, f]));
  const rimp = (p: string) => { const f = byPath.get(p); return f ? importsOf(f, (x) => set.has(x), root) : []; };
  const got = noCtxOnlyNames([{ switch_name: "JUDGE_PARALLEL_LOAD", stage: "pct:10" }, { switch_name: "CUSTOMER_ID_CONV_NARROW", stage: "pct:10" }, { switch_name: "LIST_PAGE_PARALLEL", stage: "pct:10" }], real, rimp);
  assert.deepEqual(got.map((x) => `${x.name}:${x.how}`), ["CUSTOMER_ID_CONV_NARROW:gated_entry", "JUDGE_PARALLEL_LOAD:outside_only", "LIST_PAGE_PARALLEL:outside_only"], JSON.stringify(got)); n++;
}
console.log(`settings-reach: ${n} 通り OK`);
