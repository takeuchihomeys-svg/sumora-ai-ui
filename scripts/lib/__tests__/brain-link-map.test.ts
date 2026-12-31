// 2026-12-23 作業員W1（台帳 #1473）: 連携の地図（ブレイン）の純関数の試験（DB/LLM なし）
//   実行: npx tsx scripts/lib/__tests__/brain-link-map.test.ts
import {
  prodStageOf, isLive, kindOfValue, turnOfRow, reachOf, parseRw, overrideCounts, overrideHarm, readCostOf, usdPerMonth, lineRowOf,
  ledgerChecks, doneButNotLive, childRefsOf, switchNamesInText, pullEvalView, pullEvalLine, countStatus, mapMorningLine,
  metricRefsOf, metricFreshOf, ownerRequestGaps, morningLineOfMapFile, overrideLedgerRows, envReaderDefaults, problemLinks, codeMarkKeysFromSource, markOfSwitch, stagedReaderDefaultsFromSource,
  type StageSrc, type BrainTurn, type DecisionRow, type MapLine, type LedgerItem, type OverrideDeps, type MetricRow,
} from "../brain-link-map";
import { winnerRule, aixKey } from "../read-to-use";
import { focusConflict, FOCUS_KINDS } from "../../../app/lib/conductor-focus";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };

console.log("① 本番の段（段の表 → env の NAME_STAGE → env の NAME → コードの既定・rollout.stageOf と同じ順）");
const src = (o: Partial<StageSrc> = {}): StageSrc => ({
  table: new Map([["A_SW", "all"], ["B_SW", "pct:30"], ["NOT_STAGED", "all"]]),
  env: new Map([["BRAIN_X", "on"], ["BRAIN_Y", "shadow"], ["BRAIN_C_STAGE", "pct:50"], ["BRAIN_C", "on"]]),
  envNames: new Set(["OTHER_ENV_ONLY"]),
  recordedPrefixes: ["BRAIN_"],
  staged: new Map([["A_SW", { kind: "off" as const }], ["B_SW", { kind: "off" as const }], ["BRAIN_C", { kind: "off" as const }], ["D_SW", { kind: "all" as const }]]),
  defaults: new Map([["NOT_STAGED", "off"], ["BRAIN_Z", "on"]]),
  ...o,
});
const s = src();
t("段の表が勝つ（all）", prodStageOf("A_SW", s).kind === "all" && prodStageOf("A_SW", s).from === "table");
t("段の表の pct:30", prodStageOf("B_SW", s).kind === "pct" && prodStageOf("B_SW", s).pct === 30);
t("env の NAME_STAGE が NAME より先", prodStageOf("BRAIN_C", s).kind === "pct" && prodStageOf("BRAIN_C", s).from === "env");
t("表に無い段のスイッチはコードの既定の段", prodStageOf("D_SW", s).kind === "all" && prodStageOf("D_SW", s).from === "default");
t("段で読まないスイッチに表の行があっても効かない（既定 off・印つき）", prodStageOf("NOT_STAGED", s).kind === "off" && prodStageOf("NOT_STAGED", s).tableIgnored === true);
t("env の値 on は all", prodStageOf("BRAIN_X", s).kind === "all");
t("env の値 shadow は記録だけ", prodStageOf("BRAIN_Y", s).kind === "shadow" && !isLive(prodStageOf("BRAIN_Y", s)));
t("記録の頭の名前で env に無い時はコードの既定", prodStageOf("BRAIN_Z", s).kind === "all" && prodStageOf("BRAIN_Z", s).from === "default");
t("記録の外で env の名前だけある時は読めない", prodStageOf("OTHER_ENV_ONLY", s).kind === "unknown" && prodStageOf("OTHER_ENV_ONLY", s).from === "env");
t("どこにも無い名前は読めない", prodStageOf("NOWHERE", s).kind === "unknown");
t("値の読み: 場面の一覧は all・0 は off", kindOfValue("viewing,cost").kind === "all" && kindOfValue("0").kind === "off");
t("isLive: all と pct だけ", isLive(prodStageOf("A_SW", s)) && isLive(prodStageOf("B_SW", s)) && !isLive(prodStageOf("NOT_STAGED", s)));

console.log("② 本番の番（digest の読み）");
const row = (o: Partial<DecisionRow> & { digest?: Record<string, unknown> }): DecisionRow => ({ id: "d1", conversation_id: "f568a14b-0000", created_at: "2026-12-23T07:24:23Z", suggested_action: null, suggested_reply_mode: "reply", decision_source: "llm", actual_aix_type: null, actual_at: null, ...o, digest: o.digest ?? {} });
const t1 = turnOfRow(row({ digest: { mtk: "condition_tiers,move_in_line", pr: { pulled: { kb: ["ca55d42b", "9eb6aa9c"], chars: 330 } }, fc: "promise_make:check|束:propose(23件・44%)", la: "estimate_sheet", rw: null, dm: 2 } }), 80000);
t("材料の印", t1.marks.has("move_in_line") && t1.marks.size === 2);
t("取り寄せた決めと字数", t1.pulledKb.length === 2 && t1.pulledChars === 330);
t("統括の重点は頭の語", t1.fc === "promise_make");
t("返信の道の最終は null", t1.final === null);
t("スタッフの実際がまだなら undefined", t1.actual === undefined);
t("下げた上書きの数・入力トークン", t1.demoted === 2 && t1.tokens === 80000);
const t2 = turnOfRow(row({ suggested_reply_mode: "aix", suggested_action: "estimate_sheet", actual_at: "2026-12-23T08:00:00Z", actual_aix_type: null }));
t("AIX の道の最終・スタッフは返信（null）", t2.final === "estimate_sheet" && t2.actual === null);

console.log("③ 届き");
t("印の無い線は測れない（null）", reachOf([], [t1]) === null);
const r1 = reachOf([{ src: "mark", key: "move_in_line" }], [t1, t2]);
t("印のある番の割合", r1?.hit === 1 && r1?.n === 2 && r1?.rate === 0.5);
t("取り寄せた決めの id8 で届き", reachOf([{ src: "kb", key: "ca55d42b-aaaa" }], [t1])?.hit === 1);
t("digest の欄で届き", reachOf([{ src: "key", key: "fc" }], [t1, t2])?.hit === 1);

console.log("④ 後の段の決め直し（W2 の形: 決めた番・ブレインと違う番・統括と逆・スタッフがどちらと同じか）");
const deps: OverrideDeps = { winnerRule, aixKey, focusConflict: focusConflict as never, isFocus: (v) => (FOCUS_KINDS as readonly string[]).includes(v) };
t("rw の読み", JSON.stringify(parseRw("estimate_sheet→返信@no_aix:llm+estimate_to_reply")) === JSON.stringify({ from: "estimate_sheet", to: null, by: "no_aix:llm+estimate_to_reply" }));
const mk = (o: Partial<BrainTurn>): BrainTurn => ({ ...t1, keys: new Set(), marks: new Set(), pulledKb: [], ds: "llm", rw: null, fc: null, actual: undefined, ...o });
// 20732 型: 重点 promise_keep・ブレイン estimate_sheet → estimate_to_reply が返信に・スタッフは estimate_sheet
const ovs = overrideCounts([
  mk({ conv8: "aaaa0001", ds: "no_aix:llm+estimate_to_reply", rw: "estimate_sheet→返信@no_aix:llm+estimate_to_reply", fc: "promise_keep", actual: "estimate_sheet" }),
  mk({ conv8: "aaaa0002", ds: "no_aix:llm+estimate_to_reply", rw: "estimate_sheet→返信@no_aix:llm+estimate_to_reply", fc: "promise_keep", actual: null }),
  mk({ conv8: "aaaa0003", ds: "no_aix:llm+estimate_to_reply", rw: null, fc: "promise_keep" }),
  mk({ conv8: "aaaa0004", ds: "rule:two_stage_promise(check_question)", rw: "property_check_result→返信@rule:two_stage_promise(check_question)", fc: "promise_make", actual: undefined }),
  mk({ conv8: "aaaa0005", ds: "llm" }),
], deps);
const e2r = ovs.find((o) => o.rule === "estimate_to_reply")!;
t("① 道を決めた番（書き換えなしも数える）", e2r.decided === 3);
t("② ブレインを書き換えた番", e2r.changed === 2);
t("② 統括の重点（約束を果たす）と逆に変えた番", e2r.againstConductor === 2);
t("③ スタッフはブレイン側1・決め打ち側1", e2r.withBrain === 1 && e2r.withRule === 1);
t("③ 統括と逆の番でスタッフが統括と同じ向き", e2r.withConductor === 1);
const tsp = ovs.find((o) => o.rule === "two_stage_promise")!;
t("2段の約束: 決めた1・書き換え1・まだ1", tsp.decided === 1 && tsp.changed === 1 && tsp.open === 1);
t("llm（ブレインのまま）は数えない", !ovs.some((o) => o.rule === "llm"));
t("害の見込み = ブレイン側＋統括側 − 決め打ち側", overrideHarm(e2r) === 1);
t("例は頭8字", e2r.ex[0] === "aaaa0001:estimate_sheet→reply");

console.log("⑤ 読む量");
const rc = readCostOf((x) => x.marks.has("m"), [mk({ marks: new Set(["m"]), tokens: 90000 }), mk({ marks: new Set(["m"]), tokens: 92000 }), mk({ tokens: 80000 }), mk({ tokens: null })]);
t("印のある番とない番の平均の差", rc.nWith === 2 && rc.nWithout === 1 && rc.diff === 11000);
t("月の費用（300トークン×週366番×$2/100万）≒ $0.94", Math.abs(usdPerMonth(300, 366, 2) - 0.941) < 0.01);

console.log("⑥ 線の状態");
const turns = [mk({ marks: new Set(["focus_brain_wide"]) }), mk({})];
const L = (o: Partial<MapLine>): MapLine => ({ id: "x", kind: "material", name: "x", switches: [], marks: [], ...o });
t("off: スイッチが本番で効いていない", lineRowOf(L({ switches: ["NOT_STAGED"], marks: [{ src: "mark", key: "m" }] }), s, turns).status === "off");
t("印なし: on でも測れない", lineRowOf(L({ switches: ["A_SW"] }), s, turns).status === "no_mark");
t("届かず: on なのに印0（番が minTurns 以上）", lineRowOf(L({ switches: ["A_SW"], marks: [{ src: "mark", key: "zzz" }] }), s, turns, { minTurns: 2 }).status === "not_reached");
t("番が少ない時の印0は届かずと言わない（既定 100番）", (() => { const r = lineRowOf(L({ switches: ["A_SW"], marks: [{ src: "mark", key: "zzz" }] }), s, turns); return r.status === "no_mark" && /番が少ない（2番/.test(r.why); })());
t("コードで動く: 印は無いがスイッチが生きている（assume）", (() => { const r = lineRowOf(L({ kind: "decision", switches: ["A_SW"], assume: "コードで動く（estimateToReply）" }), s, turns); return r.status === "code" && /estimateToReply/.test(r.why); })());
t("コードで動く: スイッチの無い決め（常に on のコード）", lineRowOf(L({ kind: "decision", assume: "コードで動く" }), s, turns).status === "code");
t("コードで動く: スイッチが off なら off（コードがあっても届かない）", lineRowOf(L({ kind: "decision", switches: ["NOT_STAGED"], assume: "コードで動く" }), s, turns).status === "off");
t("一部: pct", lineRowOf(L({ switches: ["B_SW"], marks: [{ src: "mark", key: "focus_brain_wide" }] }), s, turns).status === "partial");
t("生きている", lineRowOf(L({ switches: ["A_SW"], marks: [{ src: "mark", key: "focus_brain_wide" }] }), s, turns).status === "live");
t("道なし", lineRowOf(L({ kind: "decision", noPath: true, note: "道なし" }), s, turns).status === "no_path");
t("数え", countStatus([lineRowOf(L({ switches: ["A_SW"] }), s, turns), lineRowOf(L({ switches: ["NOT_STAGED"] }), s, turns)]).off === 1);

console.log("⑦ 台帳の行の効き（done なのに off・届かず）");
const known = new Set(["A_SW", "B_SW", "NOT_STAGED", "SITUATION_TIMELINE_WIDE"]);
t("本文の #N", JSON.stringify(childRefsOf("on の判断は #578・#855（built_off）")) === "[578,855]");
t("本文のスイッチ名（名簿にある物だけ）", JSON.stringify(switchNamesInText("証拠 SITUATION_TIMELINE_WIDE と UNKNOWN_NAME_X", known)) === '["SITUATION_TIMELINE_WIDE"]');
const rows = [lineRowOf(L({ id: "sw:NOT_STAGED", switches: ["NOT_STAGED"], marks: [{ src: "mark", key: "m" }] }), s, turns), lineRowOf(L({ id: "sw:A_SW", switches: ["A_SW"], marks: [{ src: "mark", key: "focus_brain_wide" }] }), s, turns)];
const all: LedgerItem[] = [
  { id: 7, title: "親", stage: "done", switch_name: null, next_step: "証拠 NOT_STAGED・子 #578" },
  { id: 578, title: "子", stage: "built_off", switch_name: "A_SW", next_step: null },
  { id: 9, title: "生きている", stage: "done", switch_name: "A_SW", next_step: null },
  { id: 10, title: "名前なし", stage: "done", switch_name: null, next_step: "仕組みが main にある" },
];
const lc = ledgerChecks(all.filter((x) => x.id !== 578), all, rows, known);
const c7 = lc.find((x) => x.id === 7)!;
t("本文の名前と子の switch_name を両方拾う", c7.switches.map((x) => `${x.name}:${x.via}`).join() === "NOT_STAGED:本文,A_SW:子 #578");
t("1つでも off なら off", c7.verdict === "off");
t("生きている行", lc.find((x) => x.id === 9)!.verdict === "live");
t("スイッチの無い行は地図につなげない", lc.find((x) => x.id === 10)!.verdict === "no_switch");
t("done なのに off の行だけ", doneButNotLive(lc).map((x) => x.id).join() === "7");
// 物差し（quality_daily）の新しさ（#880 automap:* が 12/12 で止まった・#7 writer_link:timeline:* は 12/23 まで の形）
t("本文の物差しの名前（末尾の :* は外す・URL や大文字は拾わない）", JSON.stringify(metricRefsOf("毎晩の audit（quality_daily automap:* 12/02〜）・writer_link:timeline:* 12/23・core:off_path（12/23）・https://x.y・BRAIN_X:on・growth:pickup_select:理由あり")) === JSON.stringify(["automap", "writer_link:timeline", "core:off_path", "growth:pickup_select"]));
const qd: MetricRow[] = [
  { metric: "automap:station:shadow:n", day: "2026-12-12", value: 9, n: 9, scope: "all" },
  { metric: "automap:station:shadow:n", day: "2026-12-11", value: 9, n: 9, scope: "all" },
  { metric: "automap:goal:at_all", day: "2026-12-12", value: 0, n: 9, scope: "all" },
  { metric: "writer_link:timeline:words:to_brain", day: "2026-12-23", value: 100, n: 12, scope: "draft" },
  { metric: "writer_link:timeline:promises:to_writer", day: "2026-11-26", value: 0, n: 19, scope: "draft" },
  { metric: "core:off_pathX", day: "2026-12-23", value: 1, n: 1, scope: "all" },
];
const mfA = metricFreshOf("automap", "本文", qd, "2026-12-23");
t("止まった物差し（一番新しい日が3日より前）", mfA.metrics === 2 && mfA.lastDay === "2026-12-12" && mfA.stale);
const mfW = metricFreshOf("writer_link:timeline", "本文", qd, "2026-12-23");
t("1本でも新しければ止まっていない・新しい順", !mfW.stale && mfW.latest[0].metric === "writer_link:timeline:words:to_brain" && mfW.metrics === 2);
t("頭は : の区切りで当てる（core:off_path は core:off_pathX に当たらない）", metricFreshOf("core:off_path", "本文", qd, "2026-12-23").metrics === 0);
const all2: LedgerItem[] = [
  { id: 880, title: "自動返信の地図", stage: "done", origin: "owner_request", switch_name: null, next_step: "毎晩の audit-auto-reply-map（quality_daily automap:* 12/02〜12/12）・#881" },
  { id: 881, title: "子", stage: "on", switch_name: "A_SW", next_step: null },
  { id: 7, title: "時系列", stage: "done", origin: "owner_request", switch_name: null, next_step: "証拠 NOT_STAGED（quality_daily writer_link:timeline:* 12/23 まで）" },
  { id: 479, title: "物件の理解", stage: "on", origin: "owner_request", switch_name: null, forecast_metric: "core:off_path", next_step: "札" },
  { id: 11, title: "頼みでない行", stage: "done", origin: "found_gap", switch_name: "NOT_STAGED", next_step: null },
  { id: 12, title: "頼みの途中", stage: "waiting_owner", origin: "owner_request", switch_name: "NOT_STAGED", next_step: null },
];
const lc2 = ledgerChecks(all2.filter((x) => x.id !== 881), all2, rows, known, { rows: qd, todayJst: "2026-12-23" });
const c880 = lc2.find((x) => x.id === 880)!;
t("子の switch_name で線につなぐ・物差しは止まっている", c880.verdict === "live" && c880.metricVerdict === "stale" && /automap（2本・最新 2026-12-12・止まっている）/.test(c880.why));
const c7b = lc2.find((x) => x.id === 7)!;
t("線は off・物差しは新しい", c7b.verdict === "off" && c7b.metricVerdict === "fresh");
t("quality_daily に当たらない名前は物差しにしない（forecast_metric でも）", lc2.find((x) => x.id === 479)!.metricVerdict === "none" && lc2.find((x) => x.id === 479)!.verdict === "no_switch");
const og = ownerRequestGaps(lc2);
t("竹内さんの頼み（done・on）で線が off・届かず＝頼みの行だけ・途中の段は入れない", og.notLive.map((x) => x.id).join() === "7");
t("竹内さんの頼み（done・on）で物差しが止まった", og.metricStale.map((x) => x.id).join() === "880");
t("出どころ（origin）を持つ", c880.origin === "owner_request" && lc2.find((x) => x.id === 11)!.origin === "found_gap");

console.log("⑧ 状況の表の効き（1番に引いた行の数・トークン・当たり）");
const ev = { label: "716行", tableRows: 716, usedRows: 700, problems: 34, pulled: 74, hits: 8, relevant: 100, blockChars: 34 * 600, p1Chars: 34 * 250 };
const v = pullEvalView(ev, 0.9);
t("1問あたりの件数・精度・拾い率", v.perProblem === 2.18 && v.precision === 11 && v.recall === 8);
t("1問あたりのトークン", v.p1TokPerProblem === 225 && v.blockTokPerProblem === 540);
t("1行の形", /精度 11%/.test(pullEvalLine(ev, 0.9)) && /1問 2.18件/.test(pullEvalLine(ev, 0.9)));

console.log("⑨ 朝の1行");
const z = { live: 0, partial: 0, code: 0, off: 0, not_reached: 0, no_mark: 0, no_path: 0 };
const line = mapMorningLine({ at: "2026-12-23", days: 7, turns: 2000, counts: { ...z, live: 10, partial: 2, off: 20, not_reached: 3, no_mark: 5, no_path: 1 },
  byKind: { conductor: { ...z, live: 10, off: 3, no_mark: 3 }, material: { ...z, live: 200, partial: 5, off: 300, not_reached: 4, no_mark: 50 } },
  top: [{ id: "a", kind: "override", name: "estimate_to_reply", status: "live", why: "", score: 3 }], overrides: [e2r],
  decisions: { n: 1037, live: 8, code: 560, codeOff: 45, situation: 271, none: 150, situationStage: "off", p1Stage: "off" }, owner: { checked: 77, notLive: 4, metricStale: 6 } });
t("種類ごとに分ける（統括の役・材料のスイッチ）", /統括の役 16本（生きている 10・off 3・届かず 0・印なし 3）/.test(line) && /材料のスイッチ 559本（生きている 205・届かず 4・off 300・印なし 50）/.test(line));
t("決めの届く道（印で届いた・コードで動く・状況の表だけ）と2つの道の段", /1037行（印で届いた 8・コードで動く 560・コードの印はあるが off 45・状況の表だけ 271/.test(line) && /BRAIN_PRIORITY_KB_SITUATION=off・語で引く BRAIN_PRIORITY_KB_P1=off/.test(line));
t("決め打ちの数", /道を変えた番 2（統括と逆 2・スタッフはブレイン側 1／決め打ち側 1）/.test(line));
t("竹内さんの頼みの数", /竹内さんの頼み（done・on 77行）で線が off・届かず 4・物差しが止まった 6/.test(line));
t("全部を足した「つながっていない線」は出さない（種類が混ざる）", !/つながっていない線/.test(line));
const now = Date.parse("2026-12-24T00:45:00Z");
t("朝: 晩の結果を時刻つきで", morningLineOfMapFile({ at: "2026-12-23T14:10:00Z", line: "- 連携の地図（x）" }, now) === "- 連携の地図（x）（12-23 23:10）");
t("朝: 36時間より古ければ古い", /古い（12-22 09:00/.test(morningLineOfMapFile({ at: "2026-12-22T00:00:00Z", line: "- x" }, now)));
t("朝: 無ければ結果なし", /晩の結果なし/.test(morningLineOfMapFile(null, now)));
t("朝: 昼の小さい読みは印", /昼の小さい読み/.test(morningLineOfMapFile({ at: "2026-12-23T23:00:00Z", line: "- x", small: true }, now)));

console.log("⑩ 使われた・後の段の決め直し（線ごと）・段が読めない時");
const tu = [
  mk({ marks: new Set(["cpf_m"]), digest: { aix: "property_check_result", cpf: "a" }, rw: null }),
  mk({ marks: new Set(["cpf_m"]), digest: { aix: "", cpf: "a" }, ds: "no_aix:llm+estimate_to_reply", rw: "estimate_sheet→返信@no_aix:llm+estimate_to_reply" }),
  mk({ marks: new Set(["cpf_m"]), digest: {}, ds: "rule:two_stage_promise(check_question)", rw: "property_check_result→返信@rule:two_stage_promise(check_question)" }),
  mk({ marks: new Set(), digest: { aix: "property_check_result", cpf: "a" }, ds: "no_aix:llm+estimate_to_reply", rw: "x→返信@no_aix:llm+estimate_to_reply" }),
];
const usedFn = (t: BrainTurn) => { const d = t.digest ?? {}; return d.cpf ? d.aix === "property_check_result" : null; };
const ru = lineRowOf(L({ switches: ["A_SW"], marks: [{ src: "mark", key: "cpf_m" }], used: usedFn }), s, tu);
t("使われた: 届いた番（印のある番）だけで数え、決められない番は外す", ru.use?.of === 2 && ru.use?.ok === 1);
t("使ったの目印の無い線は null", lineRowOf(L({ switches: ["A_SW"], marks: [{ src: "mark", key: "cpf_m" }] }), s, tu).use === null);
t("後の段の書き換え: 届いた番のうち rw がある番と一番多い決め打ち（届いていない番は数えない）", ru.redo?.n === 3 && ru.redo?.rw === 2 && /^(estimate_to_reply|two_stage_promise)×1$/.test(ru.redo?.top ?? ""));
t("印の無い線は決め直しも測れない", lineRowOf(L({ switches: ["A_SW"] }), s, tu).redo === null);
t("JSON の行に used の関数を持ち込まない", !("used" in ru));
const sU = src({ env: new Map(), envNames: new Set(["ROUTE_X"]), recordedPrefixes: ["BRAIN_"] });
const rUnkHit = lineRowOf(L({ switches: ["ROUTE_X"], marks: [{ src: "mark", key: "cpf_m" }] }), sU, tu);
t("段が読めなくても印があれば off と言わない（届きで決める）", rUnkHit.status === "live" && /段が読めない/.test(rUnkHit.why));
const rUnkNo = lineRowOf(L({ switches: ["ROUTE_X"], marks: [{ src: "mark", key: "zzz" }] }), sU, tu);
t("段が読めず印も無ければ印なし（off ではない）", rUnkNo.status === "no_mark" && /段が読めない/.test(rUnkNo.why));
t("段が読めない＋off の組は off", lineRowOf(L({ switches: ["ROUTE_X", "NOT_STAGED"], marks: [{ src: "mark", key: "cpf_m" }] }), sU, tu).status === "off");

console.log("⑪ 後ろの決め打ちの台帳の行（本番の段・決めた番・書き換え・スタッフ）");
t("dsSample は最初の decision_source の素", e2r.dsSample === "no_aix:llm+estimate_to_reply" && tsp.dsSample === "rule:two_stage_promise(check_question)");
const ledgerIn = [
  { id: "G1", layer: "pre_gen", name: "estimate_to_reply", sw: "always", trace: "ds", measurable: true },
  { id: "B21", layer: "brain", name: "two_stage_promise", sw: "B_SW(pct)・BRAIN_DEMOTE_TWO_STAGE(下げる)", trace: "ds", measurable: true },
  { id: "E1", layer: "exit", name: "出口", sw: "NOT_STAGED", trace: "exit", measurable: false },
];
const known2 = new Set(["A_SW", "B_SW", "NOT_STAGED", "BRAIN_DEMOTE_TWO_STAGE"]);
const ledgerOf = (ds: string | null | undefined) => (/estimate_to_reply/.test(String(ds)) ? { id: "G1" } : /two_stage_promise/.test(String(ds)) ? { id: "B21" } : null);
const sL = src({ defaults: new Map([["BRAIN_DEMOTE_TWO_STAGE", "off"], ["NOT_STAGED", "off"]]) });
const ol = overrideLedgerRows(ledgerIn, [...ovs, { rule: "keep_hearing", decided: 4, changed: 2, againstConductor: 0, withRule: 0, withBrain: 2, other: 0, open: 0, withConductor: 0, ex: [], dsSample: "guard:first_contact+keep_hearing" }], ledgerOf, sL, known2);
const g1 = ol.rows.find((r) => r.id === "G1")!, b21 = ol.rows.find((r) => r.id === "B21")!, e1 = ol.rows.find((r) => r.id === "E1")!;
t("スイッチの無い決め打ち（always）は常に効く・決めた3・書き換え2", g1.active === true && g1.fired === 3 && g1.changed === 2 && g1.withBrain === 1 && g1.withRule === 1 && g1.harm === 1);
t("下げるスイッチ（BRAIN_DEMOTE_*）が off なら決め打ちは効く・pct の段も効く", b21.active === true && b21.fired === 1 && b21.stages.length === 2);
t("下げるスイッチが on なら決め打ちは効かない", overrideLedgerRows(ledgerIn, [], ledgerOf, src({ defaults: new Map([["BRAIN_DEMOTE_TWO_STAGE", "on"]]) }), known2).rows.find((r) => r.id === "B21")!.active === false);
t("off のスイッチの決め打ちは効かない・記録で数えられない跡", e1.active === false && !e1.measurable && e1.fired === 0);
t("台帳に無い決め打ちは unlisted（足す候補）", ol.unlisted.map((o) => o.rule).join() === "keep_hearing");

console.log("⑫ コードの既定（env の読み手の形）");
const rd = envReaderDefaults([
  'export const a = (env.ROUTE_TO_BRIEF ?? "on").trim().toLowerCase() !== "off";',
  'return String(env.SIP_JUDGE ?? "").trim().toLowerCase() === "on";',
  "export function p1(env = envOf()) { return on(env.BRAIN_PRIORITY_KB_P1); }",
  'const b = process.env.BRAIN_X_FLAG !== "off";',
  'const c = env.MIXED_A === "on" || env.MIXED_B !== "off";',
  'const d1 = env.BOTH_WAYS === "on"; const d2 = (env.BOTH_WAYS ?? "on");',
  "const e = env.UNKNOWN_FORM;",
].join("\n"));
t("?? \"on\"・!== \"off\" は on", rd.get("ROUTE_TO_BRIEF") === "on" && rd.get("BRAIN_X_FLAG") === "on");
t("=== \"on\"・on(env.X) は off", rd.get("SIP_JUDGE") === "off" && rd.get("BRAIN_PRIORITY_KB_P1") === "off");
t("同じ行の別の読みの形を取らない", rd.get("MIXED_A") === "off" && rd.get("MIXED_B") === "on");
t("on と off の両方の形で読まれる名前・形の無い名前は決めない", !rd.has("BOTH_WAYS") && !rd.has("UNKNOWN_FORM"));

console.log("⑫b スイッチ → 材料の印（表に無い時はコードの印の名前）");
const cmk = new Set(codeMarkKeysFromSource('if (marks) marks.check_partial_ack_close = PARTIAL_ACK_TEXT.length;\nmaterialMarks.estimate_keep_alt = 1;\nif (marks.second_rank_wait_close === 1) x();\nmaterialMarks.deep_recheck_due = 2;'));
t("コードの印のキー（= の書き込みだけ・=== の比べは拾わない）", [...cmk].sort().join() === "check_partial_ack_close,deep_recheck_due,estimate_keep_alt");
const tbl = (x: string) => (x === "BRAIN_DEEP_RECHECK" ? "deep_recheck_due" : null);
t("印の表が先", markOfSwitch("BRAIN_DEEP_RECHECK", tbl, cmk) === "deep_recheck_due");
t("表に無い時はスイッチ名の小文字がコードの印にあればそれ", markOfSwitch("CHECK_PARTIAL_ACK_CLOSE", tbl, cmk) === "check_partial_ack_close");
t("頭の BRAIN_ を外しても当てる・無ければ null", markOfSwitch("BRAIN_ESTIMATE_KEEP_ALT", tbl, cmk) === "estimate_keep_alt" && markOfSwitch("SECOND_RANK_WAIT_CLOSE", tbl, cmk) === null);

console.log("⑫c 段で読む呼び出しに書いた既定の段");
const sdf = stagedReaderDefaultsFromSource([
  'if ((conductorIntakeMode() === "shadow" || await stageOnNow("CONDUCTOR_INTAKE", conversationId, { kind: "all" } /* 統括役（前倒し）: yuma → all */)) && x) {',
  'const a = stagedOn("SW_OFF", env, STAGE_OFF) && stagedOn("SW_ALL", env, STAGE_ALL);',
  'const b = stagedOn("SW_TERN", env, DEFAULT_ON[f] ? STAGE_ALL : STAGE_OFF);',
  'const c = stagedOnGlobal("SW_PLAIN", env);',
  'const d = stagedOn("SW_NULLISH", env, opts ?? STAGE_ALL);',
].join("\n"));
const dOf = (n: string) => sdf.find((x) => x.name === n)?.def;
t("{ kind: \"all\" } と STAGE_ALL は all・書いていなければ off", dOf("CONDUCTOR_INTAKE") === "all" && dOf("SW_ALL") === "all" && dOf("SW_OFF") === "off" && dOf("SW_PLAIN") === "off");
t("同じ行の次の呼び出しの既定を取らない", dOf("SW_OFF") === "off");
t("三項で決める既定は決められない（?）・?? は三項ではない", dOf("SW_TERN") === "?" && dOf("SW_NULLISH") === "all");
const sQ = src({ staged: new Map([["SW_TERN", { kind: "off" as const }]]), stagedUnknown: new Set(["SW_TERN"]), table: new Map(), env: new Map() });
t("読む所で既定が違う名前は読めない（unknown）", prodStageOf("SW_TERN", sQ).kind === "unknown" && prodStageOf("SW_TERN", src({ staged: new Map([["SW_TERN", { kind: "off" as const }]]), stagedUnknown: new Set(["SW_TERN"]), table: new Map([["SW_TERN", "all"]]) })).kind === "all");
t("off なのに届きの印がある時は なぜ に出す（状態は off のまま）", (() => { const r = lineRowOf(L({ switches: ["NOT_STAGED"], marks: [{ src: "mark", key: "focus_brain_wide" }] }), s, turns); return r.status === "off" && /ただし届きの印 1\/2/.test(r.why); })());

console.log("⑬ 試験の問題の届き・長い why の切り");
const rowsP = [
  lineRowOf(L({ id: "kb:216ef0bb", kind: "decision", name: "216ef0bb 締め", switches: ["BRAIN_PRIORITY_KB_SITUATION_T"], marks: [{ src: "kb", key: "216ef0bb" }] }), src({ defaults: new Map([["BRAIN_PRIORITY_KB_SITUATION_T", "off"]]) }), turns),
  lineRowOf(L({ id: "sw:A_SW", switches: ["A_SW"], marks: [{ src: "mark", key: "focus_brain_wide" }] }), s, turns),
];
const pl = problemLinks({ id: "q637", type: "待って・閉じる", tags: ["A_SW", "216ef0bb", "fa3c2889", "UNKNOWN_TAG", "効く問題"] }, rowsP, s, new Set(["A_SW"]), [mk({ pulledKb: ["216ef0bb"] }), mk({})]);
t("札のスイッチ名と決めの id8 だけ拾う（ほかの札は捨てる）", pl.refs.map((r) => `${r.kind}:${r.ref}`).join() === "switch:A_SW,kb:216ef0bb,kb:fa3c2889");
t("決めは本番で取り寄せた番も数える", pl.refs.find((r) => r.ref === "216ef0bb")!.pulled?.hit === 1 && pl.refs.find((r) => r.ref === "216ef0bb")!.status === "off");
t("決めの線に無い id8 は no_line・問題の判定は悪い方（off）", pl.refs.find((r) => r.ref === "fa3c2889")!.status === "no_line" && pl.verdict === "off");
t("札に何も無い問題は no_ref", problemLinks({ id: "q1", tags: ["効く問題"] }, rowsP, s, new Set(), turns).verdict === "no_ref");
const many = Array.from({ length: 9 }, (_, i) => `SW_${String.fromCharCode(65 + i)}_X`);
const knownM = new Set(many);
const rowsM = many.map((n) => lineRowOf(L({ id: `sw:${n}`, switches: [n], marks: [{ src: "mark", key: "m" }] }), src({ defaults: new Map(many.map((x) => [x, "off"])) }), turns));
const lm = ledgerChecks([{ id: 870, title: "名簿", stage: "done", switch_name: null, next_step: many.join("・") }], [], rowsM, knownM)[0];
t("20本を超える名簿の行も why は6本で切る（全部は switches）", lm.switches.length === 9 && /ほか 3本/.test(lm.why) && !/SW_I_X/.test(lm.why));
const line2 = mapMorningLine({ at: "2026-12-23", days: 7, turns: 10, counts: { ...z }, byKind: {}, top: [], overrides: [], decisions: { n: 0, live: 0, code: 0, codeOff: 0, situation: 0, none: 0, situationStage: "off" },
  ledger: { n: 51, active: 30, measurable: 40, changedRows: 3, unlisted: 1 }, materialUse: { lines: 4, ok: 7, of: 9 } });
t("朝の1行: 決め打ちの台帳と材料の使われた", /後ろの決め打ち 台帳 51本（本番で効く 30・記録で数えられる 40・この期間に道を変えた 3本・台帳に無い 1本）/.test(line2) && /使ったの目印のある 4本で使った 7\/9番/.test(line2));

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
