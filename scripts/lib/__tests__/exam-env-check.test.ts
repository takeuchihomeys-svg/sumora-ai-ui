import { readFileSync } from "node:fs";
import { join } from "node:path";
// 試験の依頼の env の名前の突き合わせ（scripts/lib/exam-env-check.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-env-check.test.ts（全 PASS で exit 0）
import { checkEnvNames, missingPrereqs, nearNames, sameAsDefault, SWITCH_PREREQ, SWITCH_REQUIRES, prereqFixEnv, prereqBlockLine, PREREQ_PASS_FLAG } from "../exam-env-check";
import { onSwitchesInCode, onSwitchesInDir, stagedAllNames } from "../switch-mark-coverage";
import { STAGED_SWITCHES } from "../../../app/lib/switch-stage";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, d: unknown = "") => { if (c) pass++; else { fail++; console.error(`✗ ${name}`, d); } };
const read = new Set(["COMPOSE_LEAD_JUDGE_FIRST", "COMPOSE_CLOSING_TABLE", "BRAIN_ESTIMATE_RECORDS", "INFO_FILL_MAP"]);

const c = checkEnvNames({ LEAD_JUDGE_FIRST: "on", BRAIN_ESTIMATE_RECORDS: "on", EXAM_LEDGER_SIP: "on", LLM_TEST_MODE: "deepseek-all", INFO_FIL_MAP: "on" }, read);
ok("昨夜の COMPOSE_ 抜きを止め、近い名前に正しい名前", c.unread.some((u) => u.name === "LEAD_JUDGE_FIRST" && u.near[0] === "COMPOSE_LEAD_JUDGE_FIRST"), c);
ok("読む名前は通す", c.ok.includes("BRAIN_ESTIMATE_RECORDS"));
ok("試験の道具の名前（EXAM_・LLM_）は見ない", !c.unread.some((u) => /^(EXAM_|LLM_)/.test(u.name)) && !c.ok.some((n) => /^(EXAM_|LLM_)/.test(n)));
ok("1字違いも近い名前に出す", c.unread.find((u) => u.name === "INFO_FIL_MAP")?.near.includes("INFO_FILL_MAP") === true, c);
ok("Map でも読める", checkEnvNames({ INFO_FILL_MAP: "on" }, new Map([["INFO_FILL_MAP", 1]])).unread.length === 0);
ok("近い名前なし", nearNames("ZZZZ_QQQQ", read).length === 0);
ok("前提が無い COMPOSE_LEAD_JUDGE_FIRST を出す", missingPrereqs({ COMPOSE_LEAD_JUDGE_FIRST: "on" }).some((m) => m.need === "BRAIN_SEVEN_FIELDS=on"));
ok("前提が env か既定にあれば出さない", missingPrereqs({ COMPOSE_LEAD_JUDGE_FIRST: "on", BRAIN_SEVEN_FIELDS: "on" }).length === 0 && missingPrereqs({ COMPOSE_DROP_DUPLICATES: "on" }, { BRAIN_COMPOSE_BLUEPRINT: "on" }).length === 0);
ok("off で積む時は前提を見ない", missingPrereqs({ COMPOSE_LEAD_JUDGE_FIRST: "off" }).length === 0);
const rd = new Map([["COMPOSE_VALUE_SLOTS", { kind: "bool", lit: "off", dflt: "", lower: true }], ["INFO_FILL_MAP", { kind: "bool", lit: "on", dflt: "", lower: true }]]);
ok("既定 on の物を on で積むと差が出ない", JSON.stringify(sameAsDefault({ COMPOSE_VALUE_SLOTS: "on", INFO_FILL_MAP: "on" }, rd)) === JSON.stringify(["COMPOSE_VALUE_SLOTS"]));
ok("本番の .env.local で on の物も差が出ない", sameAsDefault({ INFO_FILL_MAP: "on" }, rd, { INFO_FILL_MAP: "on" }).includes("INFO_FILL_MAP"));
// 2026-12-09 作業員C（統括役の頼み）: 親子の関所（表は SWITCH_PREREQ の1つ・--parent-off-ok だけで通す）
ok("表は1つ（SWITCH_REQUIRES は SWITCH_PREREQ と同じ物）", SWITCH_REQUIRES === SWITCH_PREREQ);
{ const e = { APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "on", EXAM_STOP_EARLY: "off" }; const m = missingPrereqs(e);
  ok("11/29 の実物: 子だけ on は親 APPLY_ROUTE_NEXT_BY_TURN=on が要る", m.length === 1 && m[0].need === "APPLY_ROUTE_NEXT_BY_TURN=on", m);
  ok("足すべき --env は親が先・依頼の env はそのまま", prereqFixEnv(e, m) === "--env=APPLY_ROUTE_NEXT_BY_TURN=on,APPLY_ROUTE_ACK_SETUP_NOT_TODAY=on,EXAM_STOP_EARLY=off", prereqFixEnv(e, m));
  ok("断る文に足すべき --env と --parent-off-ok", prereqBlockLine(e, m).includes("足す: --env=APPLY_ROUTE_NEXT_BY_TURN=on,") && prereqBlockLine(e, m).includes("--parent-off-ok")); }
ok("GREETING_SENT_SKIP も同じ親", missingPrereqs({ APPLY_ROUTE_GREETING_SENT_SKIP: "on" })[0]?.need === "APPLY_ROUTE_NEXT_BY_TURN=on");
ok("子が2つ・親1つ: 親が要る行は子ごと（--env には親を1回だけ）", (() => { const e = { APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "on", APPLY_ROUTE_GREETING_SENT_SKIP: "on" }; const m = missingPrereqs(e); return m.length === 2 && prereqFixEnv(e, m) === "--env=APPLY_ROUTE_NEXT_BY_TURN=on,APPLY_ROUTE_ACK_SETUP_NOT_TODAY=on,APPLY_ROUTE_GREETING_SENT_SKIP=on"; })());
ok("親も入れれば通る", missingPrereqs({ APPLY_ROUTE_NEXT_BY_TURN: "on", APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "on", APPLY_ROUTE_GREETING_SENT_SKIP: "on" }).length === 0);
ok("親だけ on は断らない", missingPrereqs({ APPLY_ROUTE_NEXT_BY_TURN: "on" }).length === 0);
ok("CUSTOMER_KARTE_TIERS は CUSTOMER_KARTE が要る", missingPrereqs({ CUSTOMER_KARTE_TIERS: "on" })[0]?.need === "CUSTOMER_KARTE=on");
ok("TURN_READ_FOCUS・TURN_READ_TOPICS は TURN_READ=on が要る（既定の log では効かない）", missingPrereqs({ TURN_READ_FOCUS: "on", TURN_READ_TOPICS: "on" }).every((m) => m.need === "TURN_READ=on") && missingPrereqs({ TURN_READ_FOCUS: "on", TURN_READ: "log" }).length === 1);
ok("本番の組（下敷き）で親が on / all なら通す", missingPrereqs({ CUSTOMER_KARTE_TIERS: "on" }, {}, { CUSTOMER_KARTE: "all" }).length === 0 && missingPrereqs({ CUSTOMER_KARTE_TIERS: "on" }, {}, { CUSTOMER_KARTE: "on" }).length === 0);
ok("子が off なら見ない", missingPrereqs({ APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "off" }).length === 0);
ok("旗の名は parent-off-ok", PREREQ_PASS_FLAG === "parent-off-ok");
{ const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const i = src.indexOf("const miss = missingPrereqs(all, dot"), seg = src.slice(i, src.indexOf("const same = sameAsDefault", i));
  ok("conductor: 前提の関所は --parent-off-ok だけで通す（--allow-unread-env・--env-off-ok では通さない）", i > 0 && seg.includes("if (miss.length && !flag(PREREQ_PASS_FLAG)) throw new Error(prereqBlockLine(all, miss))") && !seg.includes("allow-unread-env") && !seg.includes("env-off-ok"));
  ok("conductor: --allow-unread-env は読まれていない名前を通す働きを残す", src.includes(`if (!flag("allow-unread-env")) throw new Error(formatUnread(c, cwd))`));
  ok("conductor: 本番の組の親も数える", src.includes("missingPrereqs(all, dot, readProdEnvCache(PROD_ENV_FILE)")); }
// 表の行が指すコードの線が今もある（行が古くならないように）
{ const lib = (p: string) => readFileSync(join(__dirname, "..", "..", "..", "app", "lib", p), "utf8");
  const arn = lib("apply-route-next.ts"), wr = arn.slice(arn.indexOf("export function withRefinedNext"));
  // 2026-12-25 統括役（合流の対の試験で main でも落ちていた）: ea8e6adb5（12/15 #617）で親が off の時に影の印（APPLY_ROUTE_NEXT_SHADOW_MARK・記録だけ）を
  //   足す塊になった＝道は変えない（印が off なら loc をそのまま・on でも evidence に印を足すだけ）。古い1行の形も通す
  const wrl = wr.split("\n").slice(1, 6).map((l) => l.trim());
  ok("線: withRefinedNext は親が off なら道を変えない（影の印が on の時だけ evidence に印を足す）",
    wrl[0] === "if (!applyRouteNextByTurnOn(env)) return loc;" ||
      (wrl[0] === "if (!applyRouteNextByTurnOn(env)) {" && wrl[1] === "if (!applyRouteNextShadowMarkOn(env)) return loc;" &&
        /^return w \? \{ \.\.\.loc, evidence: \[\.\.\.loc\.evidence, `\$\{ROUTE_NEXT_SHADOW_PREFIX\}\$\{w\.rule\}`\] \} : loc;$/.test(wrl[3] ?? "") && wrl[4] === "}"));
  const tr = lib("turn-read.ts").split("\n");
  ok("線: turnReadFocusOn／turnReadTopicsOn は TURN_READ=on の時だけ", ["turnReadFocusOn", "turnReadTopicsOn"].every((fn) => tr.some((l) => l.includes(`export function ${fn}`) && l.includes(`turnReadMode(env) === "on" &&`))));
  ok("線: karteTiersOn を読むのは customer-karte だけ・本番の道は customerKarteOn の中", lib("customer-karte.ts").includes("karteTiersOn(i.env)") && lib("brain-core.ts").includes("ck.customerKarteOn() && ")); }
ok("PREF_MAP_MOVE_IN・PREF_MAP_AREA_UNREAD は PREF_MAP_BRAIN=on が要る", missingPrereqs({ PREF_MAP_MOVE_IN: "on", PREF_MAP_AREA_UNREAD: "on" }).length === 2 && missingPrereqs({ PREF_MAP_MOVE_IN: "on", PREF_MAP_AREA_UNREAD: "on" }).every((m) => m.need === "PREF_MAP_BRAIN=on") && missingPrereqs({ PREF_MAP_BRAIN: "on", PREF_MAP_MOVE_IN: "on" }).length === 0);
{ const mb = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "pref-map-move-in-brain.ts"), "utf8");
  ok("線: 地図の頼みの1行は PREF_MAP_BRAIN も on の時だけ", mb.includes("if (!prefMapMoveInOn(env) || !prefMapBrainOn(env)) return \"\";") && mb.includes("if (!prefMapAreaUnreadBrainOn(env) || !prefMapBrainOn(env) || !pc) return \"\";")); }
// 2027-01-02 作業員W1（統括役の決め #2267 (a)）: 前提の表の親が既定 on なら古い行（親は本番で既に on＝子だけ on の積みを誤って断る）。
//   既定 on の読みは switch-mark-coverage（onSwitchesInCode の形＝!== "off"・段の既定 all）の1つだけを使う（読み方の正本を2つにしない）
{
  const defaultOn = new Set([...onSwitchesInDir(join(__dirname, "..", "..", "..", "app", "lib")), ...stagedAllNames(STAGED_SWITCHES)]);
  const stale = Object.entries(SWITCH_PREREQ).flatMap(([child, p]) => Object.keys(p.needs).filter((k) => defaultOn.has(k)).map((k) => `${child}←${k}`));
  ok("前提の表の親に既定 on の名前が無い（あれば行を外す）", stale.length === 0, stale);
  ok("自己点検: 外した T_DRAFT の行は戻っていない", !("TWO_MESSAGE_SEND_TEMPLATE" in SWITCH_PREREQ));
  ok("自己点検: 既定 on の形（入れ子の ??）を拾える＝T_DRAFT の実物", defaultOn.has("TWO_MESSAGE_AFTER_AIX_T_DRAFT"));
  ok("自己点検: 既定 on の形を拾う（作った文）", JSON.stringify(onSwitchesInCode('const a = (env.PAR_X ?? (env.NEXT_PUBLIC_PAR_X ?? "")).trim().toLowerCase() !== "off"; const b = (env.PAR_Y ?? "").trim().toLowerCase() === "on"; const c = (env.PAR_Z ?? "").trim() !== "off";')) === JSON.stringify(["PAR_X", "PAR_Z"]));
  ok("自己点検: 段の既定 all だけを既定 on に数える", JSON.stringify(stagedAllNames([{ name: "S_A", defaultStage: { kind: "all" } }, { name: "S_B", defaultStage: { kind: "off" } }])) === JSON.stringify(["S_A"]));
  ok("自己点検: 親が既定 on の行を足すと止まる", Object.entries({ ...SWITCH_PREREQ, FAKE_KID: { needs: { TWO_MESSAGE_AFTER_AIX_T_DRAFT: "on" }, why: "作った行" } }).some(([, p]) => Object.keys(p.needs).some((k) => defaultOn.has(k))));
}
console.log(`exam-env-check: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
