// scripts/lib/__tests__/env-default-reads.test.ts — 同じ env を逆の既定で読む所の数え（#598・作り物の文だけ）
//   実行: npx tsx scripts/lib/__tests__/env-default-reads.test.ts
import { envReadsOf, mismatchesOf, polarityOfCompare, polarityOfFallback, liveClash, valueHelpersOf, importsOf, stagedRawSplitsOf, stageRawClash, sameLineStagedClashesOf, valueImportSpecsOf, reachesAny, envDefaultRow, ENV_DEFAULT_MISMATCH_METRIC, nightOk, jstDay } from "../env-default-reads";
let ok = 0, ng = 0;
const t = (name: string, c: boolean) => { if (c) { ok++; console.log(`  ok  ${name}`); } else { ng++; console.log(`  NG  ${name}`); } };

t("比べる値: on は既定 off・off は既定 on", polarityOfCompare("on") === "off_default" && polarityOfCompare("OFF") === "on_default" && polarityOfCompare("shadow") === null);
t("無い時の値: ?? \"on\" は既定 on", polarityOfFallback("on") === "on_default" && polarityOfFallback("off") === "off_default");

// 12/27 の実物の形（override-demote の口 !off と ack-exhausted-reply の === on）
const a = `function ackC(pickup: boolean | undefined, env: Env = process.env): boolean {
  if (!pickup) return false;
  const off = (k: string) => (env[k] ?? "").trim().toLowerCase() === "off";
  return !off("SAMPLE_REPLY") && !off("SAMPLE_BRAIN");
}`;
const b = `export function replyOn(env: Env = envOf()): boolean {
  return (env.SAMPLE_REPLY ?? "").trim().toLowerCase() === "on";
}
export function brainOn(env: Env = envOf()): boolean {
  return (env.SAMPLE_BRAIN ?? "").trim().toLowerCase() !== "off";
}`;
const ra = envReadsOf(a, "a.ts"), rb = envReadsOf(b, "b.ts");
t("口 off(k) の呼び出しは既定 on（!off も off も）", ra.filter((r) => r.form === "helper").length === 2 && ra.every((r) => r.polarity === "on_default"));
t("=== on は既定 off・!== off は既定 on", rb.find((r) => r.name === "SAMPLE_REPLY")?.polarity === "off_default" && rb.find((r) => r.name === "SAMPLE_BRAIN")?.polarity === "on_default");
const mm = mismatchesOf([...ra, ...rb]);
t("逆の既定は SAMPLE_REPLY だけ（SAMPLE_BRAIN は両方とも既定 on）", mm.length === 1 && mm[0].name === "SAMPLE_REPLY" && mm[0].onFiles[0] === "a.ts" && mm[0].offFiles[0] === "b.ts");

// ほかの型
const c = `const x = (process.env.SAMPLE_X ?? "on").trim() === "on";
const y = ["on", "all"].includes((env.SAMPLE_Y ?? "").trim());
const z = !["off", "0"].includes(env.SAMPLE_Z ?? "");
const s1 = stagedOn("SAMPLE_S", env, STAGE_ALL);
const s2 = stagedOnGlobal("SAMPLE_T", env);
const s3 = stagedOn("SAMPLE_U", env, DEFAULT_ON[f] ? STAGE_ALL : STAGE_OFF);
// const w = (env.SAMPLE_W ?? "") === "on";
const both = (env.SAMPLE_P ?? "") === "on" && (env.SAMPLE_Q ?? "") !== "off";`;
const rc = envReadsOf(c, "c.ts");
const pol = (n: string) => rc.filter((r) => r.name === n).map((r) => `${r.form}:${r.polarity}`).join(",");
t("?? \"on\" は無い時の値で既定 on", pol("SAMPLE_X") === "fallback:on_default");
t("[\"on\",\"all\"].includes は既定 off・[\"off\"…] は既定 on", pol("SAMPLE_Y") === "list:off_default" && pol("SAMPLE_Z") === "list:on_default");
t("stagedOn の第3引数 STAGE_ALL は既定 on・無ければ既定 off・三項は数えない", pol("SAMPLE_S") === "staged:on_default" && pol("SAMPLE_T") === "staged:off_default" && pol("SAMPLE_U") === "");
t("コメントの行は見ない", pol("SAMPLE_W") === "");
t("1行に2つの読みはそれぞれの比べで（&& で窓を切る）", pol("SAMPLE_P") === "compare:off_default" && pol("SAMPLE_Q") === "compare:on_default");
t("同じファイルの中だけの逆は数えない", mismatchesOf(envReadsOf(`const a = (env.SAMPLE_K ?? "") === "on";\nconst b = (env.SAMPLE_K ?? "") !== "off";`, "one.ts")).length === 0);
t("本番の値: 無い・shadow は食い違う・on/off は揃う", liveClash(undefined) && liveClash("shadow") && !liveClash("on") && !liveClash("OFF"));
// 2行の形: const v = (env.X ?? "")… の後で比べる
const d = `export function a1(env: Env): boolean {
  const v = (env.SAMPLE_V1 ?? "").trim().toLowerCase();
  return v === "on" || v === "1";
}
export function a2(env: Env): boolean {
  const v = (env.SAMPLE_V2 ?? "").trim().toLowerCase();
  if (v === "off") return false;
  return true;
}
export function a3(env: Env): boolean {
  const v = (env.SAMPLE_V3 ?? "").trim().toLowerCase();
  if (v === "off") return false;
  if (v === "on") return true;
  return false;
}
export function a4(env: Env): boolean {
  const raw = (env.SAMPLE_V4 || "").trim(); return raw !== "off";
}
export function a5(env: Env): string { const m = (env.SAMPLE_V5 ?? "").trim(); return m || "gpt"; }`;
const rd = envReadsOf(d, "d.ts");
const pd = (n: string) => rd.filter((r) => r.name === n).map((r) => `${r.form}:${r.polarity}`).join(",");
t("2行の形: v === on は既定 off・v === off → false の後 return true は既定 on", pd("SAMPLE_V1") === "var:off_default" && pd("SAMPLE_V2") === "var:on_default");
t("3通り（on も off も比べる）は後ろの return で決める・|| \"\" と同じ行の残りも見る", pd("SAMPLE_V3") === "var:off_default" && pd("SAMPLE_V4") === "var:on_default");
t("比べの無い読み（モデル名など）は数えない", pd("SAMPLE_V5") === "");
// 値を受ける口（同じファイル・import した物）
const g = `const offOf = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "off";
export function sampleA(env: Env): boolean { return !offOf(env.SAMPLE_H1); }`;
const h = `export function isOffSwitch(v: string | null | undefined): boolean {
  return (v ?? "").trim().toLowerCase() === "off";
}`;
const k = `import { isOffSwitch as offSw } from "./h-mod";
export const x = (env: Env) => !offSw(env.SAMPLE_H2) && (env.SAMPLE_H3 ?? "") === "on";`;
t("値の口（同じファイル）: !offOf(env.X) は既定 on・比べで二重に数えない", JSON.stringify(envReadsOf(g, "g.ts").map((r) => `${r.name}:${r.form}:${r.polarity}`)) === JSON.stringify(["SAMPLE_H1:value_helper:on_default"]));
const vh = valueHelpersOf(h, true);
t("export した値の口を集める（isOffSwitch＝既定 on）", vh.get("isOffSwitch") === "on_default");
const im = importsOf(k);
t("import の名前（as の手元の名前と元の名前・部品の名前）", im.length === 1 && im[0].local === "offSw" && im[0].orig === "isOffSwitch" && im[0].mod === "h-mod");
const rk = envReadsOf(k, "k.ts", new Map([["offSw", vh.get("isOffSwitch")!]]));
t("import した口の呼び出しと同じ行の別の読み", rk.some((r) => r.name === "SAMPLE_H2" && r.form === "value_helper" && r.polarity === "on_default") && rk.some((r) => r.name === "SAMPLE_H3" && r.polarity === "off_default"));
t("次の行に続く比べ（return (env.X ?? \"\")… の改行の後 === \"on\"）", envReadsOf(`function q(env: Env) {\n  return (env.SAMPLE_M ?? "").trim().toLowerCase()\n    === "on";\n}`, "m.ts").some((r) => r.name === "SAMPLE_M" && r.polarity === "off_default"));
// 段の表で読む所と env だけで読む所（12/27 の実物の形: 表は all・env だけの所は === "on"）
const sp = stagedRawSplitsOf([...envReadsOf(`const a = stagedOn("SAMPLE_T1", env);`, "s.ts"), ...envReadsOf(`const b = (env.SAMPLE_T1 ?? "") === "on";`, "r.ts"), ...envReadsOf(`const c = stagedOn("SAMPLE_T2", env); const d = (env.SAMPLE_T2 ?? "") === "on";`, "same.ts")]);
t("段の表と env だけが別々のファイルの物だけ（同じファイルの中は数えない）", sp.length === 1 && sp[0].name === "SAMPLE_T1" && sp[0].rawFiles[0] === "r.ts" && sp[0].rawPolarity[0] === "off_default");
t("表 all・env だけ既定 off・env 無し＝食い違う／表 off は揃う／表なしは数えない／env=on で揃う", stageRawClash("all", ["off_default"], undefined) && !stageRawClash("off", ["off_default"], undefined) && !stageRawClash(null, ["off_default"], undefined) && !stageRawClash("all", ["off_default"], "on"));
// 画面と兼ねる部品の段の表の口（12/27 の誤検出の形: area-want・listing-equipment）
const hk = `export function tiersOn(env: Env = process.env): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  if (g) return g("SAMPLE_G", env, { kind: "off" });
  return (env.SAMPLE_G ?? "").trim().toLowerCase() === "on";
}`;
const rh = envReadsOf(hk, "hook.ts");
t("g(\"X\", env, { kind }) は段の表の読み・同じファイルの env の控えは段の表と env だけの分かれに数えない", rh.some((r) => r.name === "SAMPLE_G" && r.form === "staged" && r.polarity === "off_default") && stagedRawSplitsOf([...rh, ...envReadsOf(`const s = stagedOn("SAMPLE_G", env);`, "srv.ts")]).length === 0);
t("同じ行で段の表の口（既定 off）と控え（!== off＝既定 on）が逆の物（12/27 の実物の形 TARGET_SUMOWARI）", (() => { const src = `import { flagOn } from "./fl";\nfunction x(): boolean { return g ? g("SAMPLE_L", process.env, { kind: "off" }) : flagOn(process.env.SAMPLE_L); }`; const rs = envReadsOf(src, "l.ts", new Map([["flagOn", "on_default" as const]])); const c = sameLineStagedClashesOf(rs); return c.length === 1 && c[0].name === "SAMPLE_L"; })());
// 控えの枝が今も通り得るか: 実行の時の import をたどって口（switch-stage）に届くか（作り物のファイルの表）
{
  const fsrc: Record<string, string> = {
    "a.ts": `import { run } from "./b";\nimport type { T } from "./t";\nimport { type U } from "./u";\nexport { x } from "./x";`,
    "b.ts": `import { stagedOn } from "./switch-stage";`,
    "c.ts": `import type { T } from "./switch-stage";\nimport { type U } from "./switch-stage";`,
    "d.ts": `import "./switch-stage";`,
    "switch-stage.ts": "", "t.ts": "", "u.ts": "", "x.ts": "",
  };
  const specsOf = (f: string) => (f in fsrc ? valueImportSpecsOf(fsrc[f]) : null);
  const res = (_from: string, sp: string) => { const n = sp.replace(/^\.\//, "") + ".ts"; return n in fsrc ? n : null; };
  const hook = new Set(["switch-stage.ts"]);
  t("import type・{ type A } だけの物は実行の時に読まれない（拾わない）・export … from と副作用の import は拾う", JSON.stringify(valueImportSpecsOf(fsrc["a.ts"])) === JSON.stringify(["./b", "./x"]) && JSON.stringify(valueImportSpecsOf(fsrc["d.ts"])) === JSON.stringify(["./switch-stage"]));
  t("値の import をたどって口に届く物は控えが今は通らない（a→b→switch-stage）", reachesAny("a.ts", hook, specsOf, res) === true);
  t("型だけの import では口に届かない（c は控えが通り得る）", reachesAny("c.ts", hook, specsOf, res) === false);
  t("副作用の import でも口に届く（d）", reachesAny("d.ts", hook, specsOf, res) === true);
}
// quality_daily の1行（#598・統括役 12/27 7時台）: 値＝別々のファイルで逆・detail.live＝うち本番で食い違う・名前と数だけ
{
  const base = { files: 3, reads: 10, names: 7, sameFile: 1, prodEnv: true, stages: true, mismatches: [{ name: "SAMPLE_A", reads: 4, live: true }, { name: "SAMPLE_B", reads: 2, live: false }], sameLine: [{ name: "SAMPLE_C", fallbackLive: false }], splits: [{ name: "SAMPLE_D", live: null }] };
  const r = envDefaultRow("2026-12-27", base);
  t("1行: 名前・scope all・値＝別々のファイルで逆の数・n＝読みの数・live＝本番で食い違う数", r.metric === ENV_DEFAULT_MISMATCH_METRIC && ENV_DEFAULT_MISMATCH_METRIC === "env_default:mismatch" && r.scope === "all" && r.value === 2 && r.n === 10 && r.detail.live === 1 && r.detail.sameLineLive === 0 && r.day === "2026-12-27");
  t("本番の値が読めない晩は live を 0 と書かない（null＝読めなかった）", envDefaultRow("2026-12-27", { ...base, prodEnv: false }).detail.live === null && envDefaultRow("2026-12-27", { ...base, prodEnv: false }).detail.prodEnv === "読めない");
  t("detail に入るのは名前と数だけ（値の欄が無い）", !JSON.stringify(r.detail).includes("value") && JSON.stringify(r.detail).includes("SAMPLE_A"));
}
// --write の窓（統括役 12/27: 本番に試し書きせず時刻を渡す試験で見る）: JST 22〜8時だけ・8時ちょうどからは書かない
{
  const at = (s: string) => Date.parse(`${s}+09:00`);
  t("窓: 21:59 は書かない・22:00 は書く", !nightOk(at("2026-12-27T21:59:00")) && nightOk(at("2026-12-27T22:00:00")));
  t("窓: 07:59 は書く（12/27 07:46 の試しの書きが通った所）・08:00 と昼の 12:00 は書かない", nightOk(at("2026-12-28T07:59:00")) && nightOk(at("2026-12-27T07:46:00")) && !nightOk(at("2026-12-28T08:00:00")) && !nightOk(at("2026-12-27T12:00:00")));
  t("日付: JST の日付（0時を過ぎたら次の日・晩の鍵は quality-chain-health が晩と次の日の2つで読む）", jstDay(at("2026-12-27T23:30:00")) === "2026-12-27" && jstDay(at("2026-12-28T00:30:00")) === "2026-12-28");
}
// 悪い入力を止める: 名前が小文字・数字だけの物は拾わない
t("小文字の名前（e.message 等）は拾わない", envReadsOf(`if (e.message === "off") x();`, "e.ts").length === 0);

console.log(`\n${ok} ok / ${ng} NG`);
if (ng) process.exit(1);
