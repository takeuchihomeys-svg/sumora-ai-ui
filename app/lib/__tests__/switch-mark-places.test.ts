// app/lib/switch-mark-places.ts（台帳 #1677 ③・印の置き場の表）と scripts/audit-switch-mark-places.ts（夜の数え）の試験。値は作った物だけ
// 実行: npx tsx app/lib/__tests__/switch-mark-places.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SWITCH_MARK_PLACES, SWITCH_MARK_PREMISES, MARK_ZERO_DAYS, stageCountsOn, markPlaceVerdict, splitNoPlace, markPlacesLine } from "../switch-mark-places";
import { doneJstDays, jstDayStartIso, switchEnvOf } from "../../../scripts/audit-switch-mark-places";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const D = (...ns: number[]) => ns.map((n, i) => ({ day: `2026-12-${String(20 + i).padStart(2, "0")}`, n }));

// ── 表の形 ──
{
  const ps = SWITCH_MARK_PLACES.PROVIDER_SHADOW ?? [];
  ok("表: PROVIDER_SHADOW から（統括役の答え 7）・置き場 3つ（影の回・影の費用・影の名札）", eq(ps.map((p) => p.id), ["影の回", "影の費用", "影の名札"]));
  ok("表: どの置き場も表・日の列・数え方（行の数）・何の印かがある", Object.values(SWITCH_MARK_PLACES).flat().every((p) => p.table && p.dayColumn && p.count === "rows" && p.what && p.where.every((w) => ["eq", "like", "gt"].includes(w.op) && w.col)));
  ok("表: 置き場の名はスイッチの中で重ならない", Object.values(SWITCH_MARK_PLACES).every((ps2) => new Set(ps2.map((p) => p.id)).size === ps2.length));
  const tag = ps.find((p) => p.id === "影の名札");
  ok("表: 影の名札は llm_usage_logs の action「…:shadow」＝provider-shadow の shadowActionOf と同じ", tag?.table === "llm_usage_logs" && eq(tag.where, [{ col: "action", op: "like", v: "%:shadow" }])
    && src("app/lib/provider-shadow.ts").includes("export const shadowActionOf = (routeName: string) => `${routeName}:shadow`;"));
  ok("表: 影の費用は provider_shadow_logs の usd > 0", eq(ps.find((p) => p.id === "影の費用")?.where, [{ col: "usd", op: "gt", v: 0 }]));
  const lib = src("app/lib/switch-mark-places.ts");
  ok("表の束は import を持たない（画面の束に入っても switch-stage・node: を引かない）", !/^import /m.test(lib));
}

// ── 段 ──
{
  ok("段: all・pct:N（N>0）は on", stageCountsOn("all") && stageCountsOn("pct:10") && stageCountsOn(" ALL "));
  ok("段: off・yuma・pct:0・形の悪い物は on でない", !stageCountsOn("off") && !stageCountsOn("yuma") && !stageCountsOn("pct:0") && !stageCountsOn("pct:") && !stageCountsOn(""));
}

// ── 1つのスイッチの判定 ──
{
  const red = markPlaceVerdict("X", "all", [{ id: "回", days: D(5, 4, 3) }, { id: "費用", days: D(2, 0, 0) }]);
  ok("赤: 段 all で、置き場の1つ（費用）の新しい2日が0", red.red && eq(red.zero, ["費用"]) && red.on, red);
  ok("赤の行: 新しい2日の数・どれが0か", red.line === "🔴 X（段 all）: 回 4・3／費用 0・0＝費用 が2日続けて0", red.line);
  const g = markPlaceVerdict("X", "pct:50", [{ id: "回", days: D(0, 0, 1) }]);
  ok("緑: 新しい日が1つでも0でない（古い日の0は見ない）", !g.red && !g.zero.length && g.line === "🟢 X（段 pct:50）: 回 0・1");
  const off = markPlaceVerdict("X", "off", [{ id: "回", days: D(0, 0, 0) }]);
  ok("段が off なら0でも赤にしない（動いていないのは正しい）", !off.red && eq(off.zero, ["回"]) && off.line.startsWith("⚪ X（段 off）"));
  const sh = markPlaceVerdict("X", "all", [{ id: "回", days: D(0) }]);
  ok("日が足りない置き場は赤にしない・行に出す", !sh.red && eq(sh.short, ["回"]) && sh.line.endsWith("（日が足りない: 回）"), sh);
  ok("赤の日数は MARK_ZERO_DAYS（2）", MARK_ZERO_DAYS === 2);
}

// ── 表に無いスイッチ（赤にしない・印の置き場が無い） ──
{
  const np = splitNoPlace(["PROVIDER_SHADOW", "B_MAT", "A_EX", "C_NONE", "B_MAT"], { material: new Set(["B_MAT", "A_EX"]), exempt: new Set(["A_EX"]) });
  ok("無い: 表のスイッチは入れない・重ねない・材料でない（MARK_EXEMPT）を先に分ける", eq(np, { material: ["B_MAT"], exempt: ["A_EX"], none: ["C_NONE"] }), np);
  const vs = [markPlaceVerdict("PROVIDER_SHADOW", "all", [{ id: "影の名札", days: D(0, 0) }]), markPlaceVerdict("Y", "all", [{ id: "回", days: D(1, 1) }])];
  const L = markPlacesLine(vs, np);
  ok("朝の1行: 赤の数・赤のスイッチと置き場・無い数の3つの分け", L.red === 1 && L.key === "switch_mark_place"
    && L.line === "印の置き場（#1677 ③・段が pct/all で印が2日続けて0なら赤）: 表のスイッチ 2（赤 1: PROVIDER_SHADOW の 影の名札）・段が on なのに表に無い 3（材料の印あり 1・材料でない 1（A_EX）・どちらも無い 1（C_NONE））", L.line);
  const many = splitNoPlace(Array.from({ length: 12 }, (_, i) => `N${String(i).padStart(2, "0")}`), { material: new Set(), exempt: new Set() });
  ok("朝の1行: 名は8つまで（ほか n）", markPlacesLine([], many).line.endsWith("どちらも無い 12（N00・N01・N02・N03・N04・N05・N06・N07 ほか 4））"));
  ok("自己点検: 表のスイッチが無く、無い物も無ければ赤 0・無い 0", markPlacesLine([], { material: [], exempt: [], none: [] }).red === 0);
}

// ── 前提の置き場（2026-12-31 統括役・#1677 ③ の続き）: 前提が下限より少なければ印が0でも休み（赤にしない） ──
{
  const pr = SWITCH_MARK_PREMISES.PROVIDER_SHADOW;
  ok("前提の表: PROVIDER_SHADOW に前提がある・前提の表のスイッチは印の置き場の表にもある", !!pr && Object.keys(SWITCH_MARK_PREMISES).every((n) => n in SWITCH_MARK_PLACES));
  const routesSrc = /export const SHADOW_ROUTES: ReadonlySet<string> = new Set\(\[([^\]]*)\]\);/.exec(src("app/lib/provider-shadow.ts"))?.[1] ?? "";
  const routes = [...routesSrc.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
  const inW = pr?.place.where.find((w) => w.op === "in");
  ok("前提の表: 影の道の名は provider-shadow の SHADOW_ROUTES と同じ（片方だけ足すと止まる）", routes.length === 4 && Array.isArray(inW?.v) && eq([...(inW!.v as string[])].sort(), routes) && inW?.col === "action", { routes, v: inW?.v });
  ok("前提の表: 本番の呼び出しだけ（env＝production・試験の呼び出しは数えない）・Claude だけ（model claude…）", eq(pr?.place.where.filter((w) => w.op !== "in"), [{ col: "env", op: "eq", v: "production" }, { col: "model", op: "like", v: "claude%" }]));
  ok("前提の表: 下限は 2日で10回（影は会話5つに1つ）・訳がある・表と日の列と行の数", pr?.min === 10 && /会話5つに1つ/.test(pr.why) && pr.place.table === "llm_usage_logs" && pr.place.dayColumn === "created_at" && pr.place.count === "rows");
  ok("前提の表: どの前提も in は配列・ほかは配列でない・置き場の名と重ならない", Object.entries(SWITCH_MARK_PREMISES).every(([n, p]) => p.place.where.every((w) => (w.op === "in") === Array.isArray(w.v)) && !(SWITCH_MARK_PLACES[n] ?? []).some((x) => x.id === p.place.id)));
  const Z = [{ id: "影の回", days: D(3, 0, 0) }, { id: "影の名札", days: D(3, 0, 0) }];
  const restV = markPlaceVerdict("PROVIDER_SHADOW", "all", Z, { id: "前提", days: D(7, 0, 0), min: 10 });
  ok("休み: 段 all・印が2日0でも、前提の新しい2日が 0・0（12/28〜12/30 の本番の形）なら赤にしない", !restV.red && restV.rest && restV.premiseN === 0 && eq(restV.zero, ["影の回", "影の名札"]), restV);
  ok("休みの行: ⏸・前提の2日の数・下限", restV.line === "⏸ PROVIDER_SHADOW（段 all）: 影の回 0・0／影の名札 0・0／前提 0・0＝休み（前提 0回 < 10・印が0でも赤にしない）", restV.line);
  ok("休み: 前提が下限より少ない（4・5＝9回）も休み", markPlaceVerdict("X", "all", [{ id: "回", days: D(0, 0) }], { id: "前提", days: D(4, 5), min: 10 }).rest);
  const redV = markPlaceVerdict("X", "all", [{ id: "回", days: D(0, 0) }], { id: "前提", days: D(4, 6), min: 10 });
  ok("赤: 前提が下限ちょうど（4・6＝10回）なのに印が0＝今まで通り赤", redV.red && !redV.rest && redV.premiseN === 10 && redV.line === "🔴 X（段 all）: 回 0・0／前提 4・6＝回 が2日続けて0", redV.line);
  const shortP = markPlaceVerdict("X", "all", [{ id: "回", days: D(0, 0) }], { id: "前提", days: D(0), min: 10 });
  ok("前提の日が足りない＝今まで通り赤（休みにしない）・行に出す", shortP.red && !shortP.rest && shortP.premiseN === null && shortP.line.endsWith("（前提の日が足りない: 前提）"), shortP.line);
  const greenP = markPlaceVerdict("X", "all", [{ id: "回", days: D(0, 2) }], { id: "前提", days: D(0, 0), min: 10 });
  ok("緑: 印があれば前提が0でも休みにしない（休みは赤を止める時だけ）", !greenP.red && !greenP.rest && greenP.line.startsWith("🟢"), greenP.line);
  const offP = markPlaceVerdict("X", "off", [{ id: "回", days: D(0, 0) }], { id: "前提", days: D(0, 0), min: 10 });
  ok("段が off は休みにも赤にもしない（⚪）", !offP.red && !offP.rest && offP.line.startsWith("⚪"));
  const noP = markPlaceVerdict("X", "all", [{ id: "回", days: D(0, 0) }]);
  ok("前提の表の無いスイッチは今と1字も同じ（赤・前提の字なし）", noP.red && !noP.rest && noP.premiseN === null && noP.line === "🔴 X（段 all）: 回 0・0＝回 が2日続けて0", noP.line);
  const L = markPlacesLine([restV, markPlaceVerdict("Y", "all", [{ id: "回", days: D(1, 1) }])], { material: [], exempt: [], none: [] });
  ok("朝の1行: 休みは赤に数えず、名と前提の数を出す", L.red === 0 && L.line.includes("表のスイッチ 2（赤 0・休み 1: PROVIDER_SHADOW（前提 0回））"), L.line);
}

// ── 夜の台本の部品 ──
{
  ok("日: JST の終わった日を古い順（今日は入れない）", eq(doneJstDays(Date.parse("2026-12-25T13:30:00Z"), 3), ["2026-12-22", "2026-12-23", "2026-12-24"]));
  ok("日: JST の0時を越えたら（12/26 0:30 JST）12/25 も終わった日", eq(doneJstDays(Date.parse("2026-12-25T15:30:00Z"), 2), ["2026-12-24", "2026-12-25"]));
  ok("日の始まり: JST 0時＝前の日の UTC 15時", jstDayStartIso("2026-12-24") === "2026-12-23T15:00:00.000Z");
  const env = switchEnvOf({ A: "on", A_STAGE: "pct:10", SECRET_KEY: "x", B_STAGE: "all" }, ["A", "B", "C"]);
  ok("env: 見るスイッチの鍵（<NAME>_STAGE・<NAME>）だけを抜く（ほかの鍵は持たない）", eq(env, { A_STAGE: "pct:10", A: "on", B_STAGE: "all" }), env);
  const s = src("scripts/audit-switch-mark-places.ts");
  ok("台本: 夜だけ（昼は --force-day）", /if \(jstH >= 8 && jstH < 22 && !has\("force-day"\)\)/.test(s));
  ok("台本: 行は count（head）で数える＝行を持ってこない", s.includes(`select(p.dayColumn, { count: "exact", head: true })`));
  ok("台本: 段は rollout.stageOf（表→env→名簿の既定）・env は switchEnvOf で抜いた物だけを渡す", /stageOf\(n, env, overrides, STAGED_SWITCHES\.find/.test(s) && /const env = switchEnvOf\(prodEnvAll, names\);/.test(s) && !/console\.log\([^)]*prodEnvAll/.test(s) && !/console\.log\([^)]*env\[/.test(s));
  ok("台本: DB に書くのは --write の quality_daily の upsert 1か所だけ", (s.match(/\.(?:insert|update|upsert|delete)\(/g) ?? []).length === 1 && /if \(has\("write"\)\)/.test(s) && /from\("quality_daily"\)\.upsert\(/.test(s));
  // 2026-12-29 作業員W1（#1677 ③）: 流れの点検の switch_mark_place の行（scripts/lib/switch-mark-place-facts.ts の読み）が赤の訳に名前を出す・晩の鎖の台本の終わり方
  ok("台本: --write の detail に赤のスイッチの名（redNames）と、無い置き場の数（noPlace.noneN）", /redNames: verdicts\.filter\(\(v\) => v\.red\)\.map\(\(v\) => v\.name\)/.test(s) && /noneN: np\.none\.length/.test(s));
  ok("台本: in は配列だけ・in でない配列は止める（前提の置き場の影の道4つ）", s.includes(`if (w.op === "in") { if (!Array.isArray(w.v)) throw new Error(`) && s.includes("q = q.in(w.col, [...(w.v as ReadonlyArray<string>)]); continue; }") && s.includes("if (Array.isArray(w.v)) throw new Error("));
  ok("台本: 前提は同じ数え方（countDay・同じ日）で数えて判定に渡す・detail に前提・--write の detail に休みの名（restNames）",
    s.includes("const pr = SWITCH_MARK_PREMISES[name];") && s.includes("ds.push({ day: d, n: await countDay(pr.place, d) });") && s.includes("markPlaceVerdict(name, stageOfName(name), per, premise)") && s.includes("...(premise ? { premise } : {})") && /restNames: verdicts\.filter\(\(v\) => v\.rest\)\.map\(\(v\) => v\.name\)/.test(s));
  ok("台本: 終わりは process.exitCode（晩の鎖・書いた後に process.exit で終わらない）", /main\(\)\.catch\(\(e\) => \{[^}]*process\.exitCode = 1; \}\);\s*$/.test(s.replace(/\r\n/g, "\n")) && !/\.then\(\s*\(\)\s*=>\s*process\.exit/.test(s));
}

console.log(`switch-mark-places: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
