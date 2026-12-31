// npx tsx app/lib/__tests__/linkage-map.test.ts
// 2026-11-15 作業員L: 連携の地図（行の形・状態の決め方・要約・md）とスイッチの既定の読み方
import assert from "node:assert/strict";
import { LINKAGE_MAP, STAGES, rowStatus, switchStateOf, metaFills, summaryLine, formatLinkageMd, mapSwitchNames, nonEmptyAt, INTAKE_SHARED_CLOCK, sharedClockProblems, sharedClockTag, sharedClockStageRefusal, type LinkageRow, type SharedClock } from "../linkage-map";
import { stageUpCandidates, type OverrideRow } from "../stage-up-candidates";
import { stageUpHold } from "../../../scripts/lib/stage-up-candidates-load";
import { FOCUS_TO_BRAIN_DEFAULT_SCENES, focusOnForScene, focusWideOnForScene, ackKeepFocusOn } from "../conductor-focus";
import { materialPriorityMode } from "../material-priority";
import { STAGED_SWITCHES } from "../switch-stage";
import { REPLY_SCENE_JA } from "../reply-scene";
import { LINKAGE_SWITCH_DEFAULTS } from "../linkage-switch-defaults";
import { compactResult } from "../linkage-watch-server";
import { defaultOfSnippet, scanSwitchDefaults } from "../../../scripts/lib/switch-default-scan";
import { buildDefaultsFile } from "../../../scripts/linkage-switch-defaults";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

t("行の id は重ならない・段は STAGES のどれか・持ち主と次の一手がある", () => {
  const ids = LINKAGE_MAP.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const r of LINKAGE_MAP) { assert.ok(STAGES.some((s) => s.id === r.stage), r.id); assert.ok(r.owner && r.name && r.next, r.id); }
});
t("読む側に地図の id の形（xxx.yyy）を書いたら、その行がある", () => {
  const ids = new Set(LINKAGE_MAP.map((r) => r.id));
  for (const r of LINKAGE_MAP) for (const x of r.readers) if (/^[a-z_]+\.[a-z_]+$/.test(x)) assert.ok(ids.has(x), `${r.id} → ${x}`);
});
t("地図のスイッチは全部コードにある（なし＝名前の誤り）・既定のファイルは今のソースと同じ", () => {
  for (const s of mapSwitchNames()) assert.notEqual(LINKAGE_SWITCH_DEFAULTS[s] ?? "なし", "なし", s);
  const cur = readFileSync(join(__dirname, "../linkage-switch-defaults.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(cur, buildDefaultsFile(), "npx tsx scripts/linkage-switch-defaults.ts --write");
});
t("既定の読み方（?? の値・=== on・!== off・=== off ? off : shadow・v の形）", () => {
  assert.equal(defaultOfSnippet(`.X ?? "").trim().toLowerCase() === "on";`, "X"), "off");
  assert.equal(defaultOfSnippet(`.X ?? "").trim().toLowerCase() !== "off";`, "X"), "on");
  assert.equal(defaultOfSnippet(`.X ?? "on").trim().toLowerCase() !== "off";`, "X"), "on");
  assert.equal(defaultOfSnippet(`.X ?? "").trim().toLowerCase() === "off" ? "off" : "shadow";`, "X"), "shadow");
  assert.equal(defaultOfSnippet(`.X ?? "").trim().toLowerCase(); return v === "shadow" || v === "on" ? "shadow" : "off";`, "X"), "off");
  const r = scanSwitchDefaults(["X", "Y"], [{ path: "a.ts", text: `const a = (env.X ?? "").trim() === "on";\nprocess.env.X = "on";` }, { path: "b.ts", text: `!off(envOf(env).Y)` }]);
  assert.equal(r[0].def, "off"); assert.equal(r[1].def, "on");
});
t("本番の値 → 既定 → 記録の外", () => {
  assert.deepEqual(switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"]), { name: "BRAIN_A", value: "on", from: "prod", on: true });
  assert.equal(switchStateOf("BRAIN_B", { BRAIN_A: "on" }, { BRAIN_B: "off" }, ["BRAIN_"]).from, "default");
  assert.equal(switchStateOf("OTHER_X", { BRAIN_A: "on" }, { OTHER_X: "shadow" }, ["BRAIN_"]).from, "unknown");
  assert.equal(switchStateOf("OTHER_X", null, { OTHER_X: "shadow" }, ["BRAIN_"]).on, true);
});
const row = (o: Partial<LinkageRow>): LinkageRow => ({ id: "x.y", stage: "read", name: "n", producer: "p", key: "meta.k", readers: ["r"], switches: [], readerSwitches: [], fill: { src: "meta", path: "k" }, owner: "o", layer: "連携", next: "-", ...o });
const sw = (vals: Record<string, string>) => (name: string) => switchStateOf(name, vals, {}, [""]);
// 2026-12-30 作業員W2（#2108・入れ物の穴）: 段の表（rollout_overrides）で上げたスイッチを見張りがコードの既定（off）と読んでいた
t("段の表: 段階で読む名前は表の段が一番強い・all と pct は on・off と yuma は off・段階で読まない名前と読めない段は今まで通り", () => {
  const view = (table: Record<string, string>, staged: string[]) => ({ table, staged: new Set(staged) });
  // 本番の env に無く既定 off・表で all（CHAIN_INSIGHT_LINE・PROMISE_READ_UNIFIED の形）
  assert.deepEqual(switchStateOf("CHAIN_X", { BRAIN_A: "on" }, { CHAIN_X: "off" }, ["BRAIN_"], view({ CHAIN_X: "all" }, ["CHAIN_X"])), { name: "CHAIN_X", value: "all", from: "table", on: true });
  assert.equal(switchStateOf("CHAIN_X", null, { CHAIN_X: "off" }, ["BRAIN_"], view({ CHAIN_X: "pct:10" }, ["CHAIN_X"])).on, true);
  assert.equal(switchStateOf("CHAIN_X", null, { CHAIN_X: "off" }, ["BRAIN_"], view({ CHAIN_X: "pct:10" }, ["CHAIN_X"])).value, "pct:10");
  // 表が env より強い（env on でも表 off なら off・IMAGE_READ_ROOMS の形）・yuma は試しの会話だけ＝本番の番では off
  assert.deepEqual(switchStateOf("BRAIN_A", { BRAIN_A: "on" }, { BRAIN_A: "on" }, ["BRAIN_"], view({ BRAIN_A: "off" }, ["BRAIN_A"])), { name: "BRAIN_A", value: "off", from: "table", on: false });
  assert.equal(switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"], view({ BRAIN_A: "yuma" }, ["BRAIN_A"])).on, false);
  // 悪い入力: 段階で読まない名前（名簿に無い）は表の行があっても読まない（コードは env を読む）・読めない段の字は今まで通り・表に無い名前は今まで通り
  assert.deepEqual(switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"], view({ BRAIN_A: "off" }, [])), switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"]));
  assert.deepEqual(switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"], view({ BRAIN_A: "half" }, ["BRAIN_A"])), switchStateOf("BRAIN_A", { BRAIN_A: "on" }, {}, ["BRAIN_"]));
  assert.deepEqual(switchStateOf("BRAIN_B", { BRAIN_A: "on" }, { BRAIN_B: "off" }, ["BRAIN_"], view({ BRAIN_A: "all" }, ["BRAIN_A", "BRAIN_B"])), switchStateOf("BRAIN_B", { BRAIN_A: "on" }, { BRAIN_B: "off" }, ["BRAIN_"]));
  // 行の状態: 表で all の作る側は親が off にならない・onWhen の値の字で表の段を読まない（staff.promise_drop の onWhen の形）
  const swT = (name: string) => switchStateOf(name, {}, { A: "off", P: "off" }, [""], view({ A: "all", P: "all" }, ["A", "P"]));
  assert.notEqual(rowStatus(row({ switches: ["A"] }), swT, { "x.y": { rate: 1, n: 10 } }).status, "parent_off");
  assert.equal(rowStatus(row({ switches: ["P"], onWhen: { P: ["on", "shadow", ""] } }), swT, { "x.y": { rate: 1, n: 10 } }).status, "connected");
  const swOff = (name: string) => switchStateOf(name, { A: "on" }, {}, [""], view({ A: "off" }, ["A"]));
  assert.equal(rowStatus(row({ switches: ["A"] }), swOff, { "x.y": { rate: 1, n: 10 } }).status, "parent_off");
  // md に段の表から来たことを出す
  const md = formatLinkageMd({ at: "t", results: [{ id: "x.y", status: "connected", why: "w", fill: 1, fillN: 10, offSwitches: [], offReaders: [] }], prevBroken: null, switches: { A: swT("A") } }, [row({ switches: ["A"] })]);
  assert.match(md, /A=all（段の表）/);
  // 見張りが表を読む所（名簿の名前だけ・ROLLOUT_OVERRIDES=off は読まない・switchStateOf に表を渡す）
  const ws = readFileSync(join(__dirname, "../linkage-watch-server.ts"), "utf8");
  assert.match(ws, /from\("rollout_overrides"\)\.select\("switch_name, stage"\)\.in\("switch_name", names\)/);
  assert.match(ws, /mapSwitchNames\(\)\.filter\(\(n\) => staged\.has\(n\)\)/);
  assert.match(ws, /ROLLOUT_OVERRIDES \?\? ""\)\.trim\(\)\.toLowerCase\(\) !== "off"/);
  assert.equal((ws.match(/SWITCH_PREFIXES, stageView\)/g) ?? []).length, 2, "地図のスイッチと後から聞く名前の両方に表を渡す");
});
t("状態: 親が off・読む側が off・欄が全部空・空が多い・つながっている・onWhen", () => {
  assert.equal(rowStatus(row({ switches: ["A"] }), sw({ A: "off" }), {}).status, "parent_off");
  assert.equal(rowStatus(row({ readerSwitches: ["B"] }), sw({ B: "off" }), { "x.y": { rate: 1, n: 3 } }).status, "broken");
  // 2026-12-26 統括役: 12/25 の #992（統括役の決め (d)・c3f9a04e4）で meta の行は分母が LINKAGE_MIN_DENOM（6）番未満なら「数が少ない」になった。
  //   前の行（n 5 で broken）は、その上の既定のファイルの落ち（12/10 から）に隠れて直されていなかった＝5 番は few・切れは 6 番以上で全部空
  assert.equal(rowStatus(row({}), sw({}), { "x.y": { rate: 0, n: 5 } }).status, "few");
  assert.equal(rowStatus(row({}), sw({}), { "x.y": { rate: 0, n: 10 } }).status, "broken");
  assert.equal(rowStatus(row({}), sw({}), { "x.y": { rate: 0.1, n: 10 } }).status, "sparse");
  assert.equal(rowStatus(row({}), sw({}), { "x.y": { rate: 0.8, n: 10 } }).status, "connected");
  assert.equal(rowStatus(row({ switches: ["T"], onWhen: { T: ["on"] } }), sw({ T: "log" }), {}).status, "parent_off");
  assert.equal(rowStatus(row({ fill: { src: "rag", name: "r" } }), sw({}), {}).status, "unknown");
  assert.equal(rowStatus(row({ producer: "（無い）" }), sw({}), {}).status, "broken");
  // 2026-11-29 作業員L: 数を待つ部品（supplyMin）は材料が min 未満の間は on 待ち・数がそろえば今までどおり測る・数を読めなければ今までどおり
  { const sr = row({ supplyMin: { table: "t", min: 10, why: "w" } }); assert.equal(rowStatus(sr, sw({}), { "x.y": { rate: 0, n: 10 } }, { "x.y": 2 }).status, "parent_off"); assert.match(rowStatus(sr, sw({}), { "x.y": { rate: 0, n: 10 } }, { "x.y": 2 }).why, /2\/10/); assert.equal(rowStatus(sr, sw({}), { "x.y": { rate: 0, n: 10 } }, { "x.y": 12 }).status, "broken"); assert.equal(rowStatus(sr, sw({}), { "x.y": { rate: 0, n: 10 } }).status, "broken"); }
});
t("meta の欄の空の割合・道の読み", () => {
  assert.equal(nonEmptyAt({ a: { b: [1] } }, "a.b"), true);
  assert.equal(nonEmptyAt({ a: { b: [] } }, "a.b"), false);
  const f = metaFills([{ conductor_focus: { focus: "answer" } }, {}]);
  assert.deepEqual(f["conductor.focus"], { rate: 0.5, n: 2 });
});
t("2026-11-30 その係が動く番だけを分母にする（conductor.aix_desk は reply_mode=aix の番だけ）", () => {
  const ms = [{ reply_mode: "aix", action: "a", aix_desk: { pick: "x" } }, { reply_mode: "aix", action: "b" }, { reply_mode: "aix", action: "" }, { reply_mode: "auto_reply" }, {}];
  const f = metaFills(ms);
  assert.deepEqual(f["conductor.aix_desk"], { rate: 0.5, n: 2 }, "AIX の番2つのうち1つ（全部の5番で割ると 20%）");
  assert.deepEqual(f["conductor.focus"].n, 5, "denomWhere の無い行は今まで通り全部の番");
  assert.deepEqual(metaFills([{ reply_mode: "auto_reply" }])["conductor.aix_desk"], { rate: 0, n: 0 }, "AIX の番が無い時は n 0（測れない側）");
  // 道の後の狙い（read.aims_after・conductor.aims）: AIX の道の番（reply_mode=aix かつ action あり）は外す・AIMS_AFTER_AIX_TOO の印がある AIX の番は入れる
  const am = [{ reply_mode: "auto_reply", turn_aims_after: { aim: "a" } }, { reply_mode: "auto_reply" }, { reply_mode: "aix", action: "property_send" }, { reply_mode: "aix", action: "" , turn_aims_after: { aim: "b" } }, { reply_mode: "aix", action: "x", material_marks: { aims_after_aix: 1 }, turn_aims_after: { aim: "c" } }];
  const fa = metaFills(am);
  assert.deepEqual(fa["read.aims_after"], { rate: 0.75, n: 4 }, "AIX の道の番1つを外して 3/4");
  assert.deepEqual(fa["conductor.aims"], fa["read.aims_after"]);
});
t("要約の1行（先週からの増減）と md（切れている行が一番上・段ごと）", () => {
  const results = [{ id: "read.brain", status: "broken" as const, why: "w", fill: 0, fillN: 3, offSwitches: [], offReaders: [] }, { id: "in.messages", status: "connected" as const, why: "", fill: 1, fillN: 3, offSwitches: [], offReaders: [] }];
  assert.match(summaryLine({ results, prevBroken: 3 }), /切れている 1行.*先週 3 → 1（-2）/);
  const md = formatLinkageMd({ at: "t", results, prevBroken: null, switches: {} });
  assert.ok(md.indexOf("## 切れている行") < md.indexOf("## ① お客様の通・画像"));
  assert.match(md, /\| 切れている \| ② ブレインの読み \|/);
});
// 2026-11-23 作業員L: 見張りの記録に測れなかった行（unknown）の名前と理由が残る（読む側が「つながっている」と見ないように）
{
  const rep = { at: "t", prevBroken: null, switches: {}, summary: "s", notes: [], results: [
    { id: "a", status: "connected", why: "ok", fill: 1, fillN: 3, offSwitches: [], offReaders: [] },
    { id: "b", status: "unknown", why: "本番の記録を読めなかった", fill: null, fillN: null, offSwitches: [], offReaders: [] },
    { id: "c", status: "broken", why: "読む側が無い", fill: null, fillN: null, offSwitches: [], offReaders: [] },
  ] } as never;
  const c = compactResult(rep);
  assert.equal(c.unknown, 1);
  assert.deepEqual(c.unmeasured, [{ id: "b", why: "本番の記録を読めなかった" }]);
  assert.deepEqual(c.cut.map((x) => x.id), ["c"]);
  console.log("linkage-watch unmeasured ok");
}
// 2026-12-07 作業員L 2代目（朝の自己改善 12/07・数え方の直し）: 了承の1行は場面 ack の番だけ・near は統括の重点が動いた番だけを分母に
{
  const metas = [
    { check_order_scene: "ack", material_marks: { ack_confirm: 120 } },
    { check_order_scene: "ack", material_marks: {} },
    { check_order_scene: "other", material_marks: {}, conductor_focus: { focus: "relation", near: { focus: "relation" } } },
    { check_order_scene: "conditions", material_marks: {}, conductor_focus: { focus: "promise_make", near: null } },
    { check_order_scene: "apply", material_marks: {} },
  ];
  const f = metaFills(metas, LINKAGE_MAP.filter((r) => r.id === "read.ack_confirm" || r.id === "rag.near_focus"));
  assert.deepEqual(f["read.ack_confirm"], { rate: 0.5, n: 2 }); n++;
  assert.deepEqual(f["rag.near_focus"], { rate: 0.5, n: 2 }); n++;
  console.log("denom ack・focus ok");
}
// 2026-12-26 作業員W1（#1830 ②・統括役「4505・5018 が共有の時計 intakeDoneGet（4430）を最初に呼ぶ形のまま on にされたら止まる、構造の試験」）:
//   共有の時計は最初に呼んだ所で始まる＝ブレインの前に呼ぶ所（重点をブレインに1行・材料の並びの on）のスイッチが off の間だけ安全。
//   既定を on にする・ブレインの前に新しく待つ・時計の形を変える時はここで止まる（地図の INTAKE_SHARED_CLOCK を先に直す）
t("共有の時計 intakeDoneGet: 地図とソースが合い、ブレインの前に呼ぶ所のスイッチの既定は全部 off・地図の md に「最初に呼んだ所で時計が始まる」", () => {
  const src = readFileSync(join(__dirname, "../../..", INTAKE_SHARED_CLOCK.file), "utf8");
  const scenes = Object.keys(REPLY_SCENE_JA);
  const defaultOff = (name: string): boolean | null => {
    if (name === "CONDUCTOR_FOCUS_TO_BRAIN") return FOCUS_TO_BRAIN_DEFAULT_SCENES.length === 0 && scenes.every((s) => !focusOnForScene(s, {}));
    const st = STAGED_SWITCHES.find((x) => x.name === name);
    if (st) return st.defaultStage.kind === "off";
    const d = LINKAGE_SWITCH_DEFAULTS[name];
    return d ? d === "off" : null;
  };
  assert.deepEqual(sharedClockProblems(INTAKE_SHARED_CLOCK, src, defaultOff), []);
  // 読む関数そのものも既定で動かない（名簿の既定と読み手が食い違わない）
  assert.notEqual(materialPriorityMode({}), "on");
  for (const s of scenes) assert.equal(focusWideOnForScene(s, {}), false, s);
  assert.equal(ackKeepFocusOn({}), false);
  const row = LINKAGE_MAP.find((r) => r.id === "conductor.intake");
  assert.equal(row?.clock, INTAKE_SHARED_CLOCK);
  assert.equal(LINKAGE_MAP.filter((r) => r.clock).length, 1, "共有の時計を持つ行は入口の統括だけ");
  const md = formatLinkageMd({ at: "t", results: [], prevBroken: null, switches: {} });
  assert.match(md, /入口の統括（表→背景→重点・近い番）〔共有の時計 intakeDoneGet 4秒: 最初に呼んだ所で時計が始まる・ブレインの前に呼ぶ所 2/);
  // 悪い入力（本物のソースに手を入れて止まること）
  const has = (ps: string[], re: RegExp) => assert.ok(ps.some((p) => re.test(p)), `${re} が出ない: ${ps.join(" / ") || "（空）"}`);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, src, (x) => (x === "MATERIAL_PRIORITY" ? false : defaultOff(x))), /MATERIAL_PRIORITY の既定が off でない/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, src, (x) => (x === "CONDUCTOR_FOCUS_TO_BRAIN" ? false : defaultOff(x))), /CONDUCTOR_FOCUS_TO_BRAIN の既定が off でない/);
  const b = src.indexOf(INTAKE_SHARED_CLOCK.brainCallMarker);
  assert.ok(b > 0);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, `${src.slice(0, b)}const early2 = await intakeDoneGet();\n${src.slice(b)}`, defaultOff), /地図に無い intakeDoneGet の呼び出し/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, src.replace("intakeDoneMemo ??= Promise.race", "Promise.race"), defaultOff), /memo の Promise\.race でない/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, src.replace("r(null), 4_000))", "r(null), 6_000))"), defaultOff), /4000ms でない/);
  // 悪い入力（並びだけの小さなソース）: 早い所をブレインの後へ・記録をブレインの前へ・印が消えた・既定が読めない・コメントは数えない
  const DEF = "  const intakeDoneGet = () => (intakeP ? (intakeDoneMemo ??= Promise.race([intakeP, new Promise<null>((r) => setTimeout(() => r(null), 4_000))])) : null);";
  const E1 = "        let fr = (await intakeDoneGet())?.answer?.focus_read ?? null;", E2 = "      const run = mpMode === \"on\" ? await intakeDoneGet() : null;";
  const B = "    let response = await callBrain();", L1 = "  rv = ac.reviewReplyTriggers((await intakeDoneGet())?.answer ?? null);";
  const L2 = "      conductor_intake: intakeDoneGet() ? ((await intakeDoneGet()) ?? undefined) : undefined,", L3 = "      conductor_focus: intakeDoneGet() ? await f() : undefined,";
  const on = () => true, syn = (xs: string[]) => xs.join("\r\n");
  assert.deepEqual(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, E2, B, L1, L2, L3]), on), []);
  assert.deepEqual(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, "  // ここで intakeDoneGet() は呼ばない", E1, E2, B, L1, L2, L3]), on), []);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, B, E2, L1, L2, L3]), on), /材料の並び.*ブレインの呼び出しより後/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, E2, L2, B, L1, L3]), on), /conductor_intake.*ブレインの呼び出しより前にある＝時計を早く始める/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, E2, B, L1, L2]), on), /conductor_focus.*印がソースに無い/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([E1, E2, B, L1, L2, L3]), on), /intakeDoneGet の定義が/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, E2, L1, L2, L3]), on), /ブレインの呼び出しの印/);
  has(sharedClockProblems(INTAKE_SHARED_CLOCK, syn([DEF, E1, E2, B, L1, L2, L3]), () => null), /既定が読めない/);
  assert.match(sharedClockTag(undefined), /^$/);
});
// 2026-12-26 作業員W1（#1830 ㋐・統括役の決め「段上げの道具の断りに4つを足す」）: 段上げの候補・試験からの自動 on（どちらも stageUpHold を通る）は
//   共有の時計をブレインの前で呼ぶ所のスイッチを上げない。名前は時計の表の early からだけ作る（early に足せば断りも増える・手で写した名簿にしない）
t("共有の時計: 段上げの道具（stageUpHold）はブレインの前で呼ぶ所のスイッチ4つを上げない・名前は時計の表から・ほかの名は止めない", () => {
  const NO_DIR = join(__dirname, "__no_such_dir__");
  const early = INTAKE_SHARED_CLOCK.early.flatMap((e) => [...e.switches]);
  assert.deepEqual([...early].sort(), ["CONDUCTOR_ACK_KEEP_FOCUS", "CONDUCTOR_FOCUS_TO_BRAIN", "CONDUCTOR_FOCUS_TO_BRAIN_WIDE", "MATERIAL_PRIORITY"]);
  for (const s of early) assert.match(sharedClockStageRefusal(s) ?? "", /共有の時計 intakeDoneGet（4秒・最初に呼んだ所で時計が始まる）.*段上げの道具では上げない/, s);
  for (const s of ["BRAIN_MATERIAL_PARALLEL", "NEAR_OPINION_WAIT", "CONDUCTOR_FOCUS", ""]) assert.equal(sharedClockStageRefusal(s), null, `「${s}」は断らない`);
  // 段上げの口（stageUpHold）: 4つは止め、ほかの名は止めない
  const want: OverrideRow[] = [...early.map((s) => ({ switch_name: s, stage: "pct:10" })), { switch_name: "BRAIN_MATERIAL_PARALLEL", stage: "pct:10" }];
  const hold = stageUpHold(want, NO_DIR);
  for (const s of early) assert.ok(hold.get(s)?.includes("共有の時計"), `${s}: stageUpHold が止める`);
  assert.equal(hold.has("BRAIN_MATERIAL_PARALLEL"), false, "時計に関わらない名は止めない");
  // 段上げの候補の表: 1日以上 pct:10 のままでも候補（SQL）に出さず held に理由つきで入る
  const old = new Date(Date.now() - 72 * 3600_000).toISOString();
  const rows: OverrideRow[] = early.map((s) => ({ switch_name: s, stage: "pct:10", reason: "試験", set_by: "統括役", updated_at: old }));
  const r = stageUpCandidates(rows, Date.now(), [], stageUpHold(rows, NO_DIR));
  assert.equal(r.candidates.length, 0, "候補に出さない");
  assert.deepEqual(r.held.map((h) => h.name).sort(), [...early].sort());
  assert.ok(r.held.every((h) => h.why.includes("#1830")));
  // 試験からの自動 on（audit-night-results --apply）は書く前に stageUpHold を通る（口が1つ＝ここを通れば4つは書かれない）
  const an = readFileSync(join(__dirname, "../../../scripts/audit-night-results.ts"), "utf8");
  assert.ok(an.indexOf("stageUpHold([{ switch_name: d.switch, stage: first }])") > 0 && an.indexOf("stageUpHold([{ switch_name: d.switch, stage: first }])") < an.indexOf('set_by: "auto-stage-on"'), "自動 on は書く前に stageUpHold");
  const load = readFileSync(join(__dirname, "../../../scripts/lib/stage-up-candidates-load.ts"), "utf8");
  assert.ok(/for \(const r of rows\) \{[^\n]*sharedClockStageRefusal\(r\.switch_name\)/.test(load), "stageUpHold が sharedClockStageRefusal を通す");
  // 悪い入力: 時計の表の early が空なら断らない（名前は表からだけ）・別の時計に名前を足せばその時計の名で断る
  const empty: SharedClock = { ...INTAKE_SHARED_CLOCK, early: [] };
  for (const s of early) assert.equal(sharedClockStageRefusal(s, [empty]), null, `${s}: early が空なら断らない`);
  const other: SharedClock = { ...INTAKE_SHARED_CLOCK, fn: "otherDoneGet", ms: 2_000, early: [{ where: "新しい呼ぶ所", marker: "x", switches: ["SOME_NEW_SWITCH"] }] };
  assert.match(sharedClockStageRefusal("SOME_NEW_SWITCH", [INTAKE_SHARED_CLOCK, other]) ?? "", /otherDoneGet（2秒/);
  assert.equal(sharedClockStageRefusal("SOME_NEW_SWITCH"), null, "既定の時計の表に無い名は断らない");
});
console.log(`${n} tests ok`);
