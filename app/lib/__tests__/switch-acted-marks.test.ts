// 2027-01-02 作業員W2（#2253 Q4・統括役の決め イ「off の時に印が立たない事を確かめる自己点検」）: 作ったまま off の部品が効いた番の印
//   行ごとに ① off では何を渡しても立たない ② on でも空の値は立たない ③ on で効いた値は立つ。配線（brain-core の式・two-stage の口）と試験の表も確かめる
//   実行: npx tsx app/lib/__tests__/switch-acted-marks.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SWITCH_ACTED, ACTED_MARK_OF_SWITCH, switchActedMarks } from "../switch-acted-marks";
import { resolveTwoStage } from "../two-stage";
import { SWITCH_TARGET_MARK, ON_ONLY_MARKS } from "../../../scripts/lib/exam-snapshot-need";
import { readGroup } from "../../../scripts/lib/night-results";
import allow from "../../../scripts/lib/switch-mark-allowlist.json";
import allowStaged from "../../../scripts/lib/switch-mark-allowlist-staged.json";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };

// 作った会話（実物の文ではない）
const now = Date.now();
const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
const typed = [
  { sender: "customer", text: "よろしくお願いします", created_at: at(1) },
  { sender: "staff", text: "承知致しました", created_at: at(2) },
  { sender: "customer", text: "ありがとうございます", created_at: at(3) },
  { sender: "staff", text: "こんにちは", created_at: at(4) },
];
const wideHot = [
  ...typed.map((m) => ({ sender: m.sender, text: m.text, createdAt: String(m.created_at) })),
  { sender: "staff", text: "初期費用の御見積書をお送りします。最大限割引させて頂きました", createdAt: at(50) },
  { sender: "customer", text: "内覧してみたいです。審査は通りますか", createdAt: at(60) },
];
const { detectApplyReadiness, applyReadinessMessages } = require("../apply-readiness") as typeof import("../apply-readiness");
const win = typed.map((m) => ({ sender: m.sender, text: m.text, createdAt: String(m.created_at) }));
const nowWide = detectApplyReadiness(applyReadinessMessages(win, wideHot), now);
const nowWin = detectApplyReadiness(win, now);

/** 行ごとの「効いた値」と「空の値」 */
const CASES: Record<string, { acted: unknown; empty: unknown[]; onEnv: Record<string, string> }> = {
  turn_elapsed_line: { acted: { minutes: 75, overLine: true, prepared: false }, empty: [null, undefined], onEnv: { TURN_ELAPSED_TWO_CHOICE: "on" } },
  apply_readiness_wide: { acted: { wide: wideHot, typed, now: nowWide }, empty: [null, { wide: null, typed, now: nowWin }, { wide: win, typed, now: nowWin }], onEnv: { APPLY_READINESS_WIDE: "on" } },
  material_priority_moved: { acted: { mode: "on", ready: true, keys: ["a"], moved: ["a"], why: "x" }, empty: [null, { mode: "on", ready: false, keys: [], moved: [], why: "" }], onEnv: { MATERIAL_PRIORITY: "on" } },
  read_candidates_on: { acted: { turn: "ack_only" }, empty: [null, {}], onEnv: { BRAIN_READ_CANDIDATES: "on" } },
  contract_terms_parking: { acted: { topics: ["parking"], byParking: true }, empty: [null, { topics: ["parking"] }, { byParking: false }], onEnv: { CONTRACT_TERMS_PARKING_REQUEST: "on" } },
  owner_book_only_base: { acted: ["ab12cd34"], empty: [null, undefined, []], onEnv: { BRAIN_OWNER_BOOK_ONLY_BASE: "on" } },
  viewing_no_view_apply: { acted: { text: "内覧なしで進めたいです", currentProperty: "作ったマンション 101号室" }, empty: [null, { text: "内覧なしで進めたいです", currentProperty: "Aマンション、Bマンション" }, { text: "内覧なしで進めたいです", currentProperty: null }, { text: "よろしくお願いします", currentProperty: "作ったマンション 101号室" }], onEnv: { VIEWING_NO_VIEW_ONE_PROPERTY_APPLY: "on" } },
  timeline_viewing_hold: { acted: { words: [], viewings: [], promises: [], holds: [{ kind: "hold", atMs: now, hasTime: true, done: false, type: "viewing", title: "" }] }, empty: [null, { words: [], viewings: [], promises: [] }], onEnv: { TIMELINE_VIEWING_HOLD: "on" } },
};

console.log("① 表と試験の行がそろっている");
t("表の行は8本・全部に試験の行", Object.keys(SWITCH_ACTED).length === 8 && Object.keys(SWITCH_ACTED).every((m) => !!CASES[m]), Object.keys(SWITCH_ACTED));
for (const [mark, spec] of Object.entries(SWITCH_ACTED)) {
  t(`${spec.switch}: SWITCH_TARGET_MARK＝${mark}`, SWITCH_TARGET_MARK[spec.switch] === mark && ACTED_MARK_OF_SWITCH[spec.switch] === mark);
  t(`${spec.switch}: on の時だけ立つ印の一覧（朝の読みの見張り）にある`, ON_ONLY_MARKS.has(mark));
  t(`${spec.switch}: 印なしの許しから外した`, !JSON.stringify(allow).includes(`"${spec.switch}"`) && !JSON.stringify(allowStaged).includes(`"${spec.switch}"`));
}

console.log("② off では何を渡しても立たない（自己点検）");
for (const [mark, c] of Object.entries(CASES)) {
  const sw = SWITCH_ACTED[mark].switch;
  for (const env of [{}, { [sw]: "off" }]) {
    const m = switchActedMarks({}, { [mark]: c.acted }, env);
    t(`${sw} ${JSON.stringify(env)}: 効いた値でも印なし`, m === undefined, m);
  }
}
t("MATERIAL_PRIORITY の shadow（既定の記録だけの段）は立たない", switchActedMarks({}, { material_priority_moved: CASES.material_priority_moved.acted }, { MATERIAL_PRIORITY: "shadow" }) === undefined);
t("VIEWING_NO_VIEW_ONE_PROPERTY_APPLY: 番の目的の部品（TURN_AIMS_AFTER）が off なら立たない", switchActedMarks({}, { viewing_no_view_apply: CASES.viewing_no_view_apply.acted }, { VIEWING_NO_VIEW_ONE_PROPERTY_APPLY: "on", TURN_AIMS_AFTER: "off" }) === undefined);
t("BRAIN_READ_CANDIDATES の shadow は立たない", switchActedMarks({}, { read_candidates_on: { turn: "ack_only" } }, { BRAIN_READ_CANDIDATES: "shadow" }) === undefined);

console.log("③ on でも空の値は立たない・効いた値は立つ");
for (const [mark, c] of Object.entries(CASES)) {
  const sw = SWITCH_ACTED[mark].switch;
  for (const e of c.empty) { const m = switchActedMarks({}, { [mark]: e }, c.onEnv); t(`${sw} on: 空の値 ${JSON.stringify(e)?.slice(0, 40)} は印なし`, m === undefined, m); }
  const m = switchActedMarks({}, { [mark]: c.acted }, c.onEnv);
  t(`${sw} on: 効いた値で ${mark}=1`, m?.[mark] === 1, m);
}
t("広げた通: 窓だけでは low・広げると hot（作った会話の前提）", nowWin.level === "low" && nowWide.level === "hot", { a: nowWin.level, b: nowWide.level });

console.log("④ 元の印は1字も変えない・空なら欄なし");
t("元の印のまま（off）", JSON.stringify(switchActedMarks({ a: 3 }, { turn_elapsed_line: { minutes: 1 } }, {})) === JSON.stringify({ a: 3 }));
t("元の印＋足した印（on）", JSON.stringify(switchActedMarks({ a: 3 }, { turn_elapsed_line: { minutes: 1 } }, { TURN_ELAPSED_TWO_CHOICE: "on" })) === JSON.stringify({ a: 3, turn_elapsed_line: 1 }));
t("何も無ければ undefined（今まで通り欄なし）", switchActedMarks({}, {}, {}) === undefined);
t("表に無い名は無視", switchActedMarks({}, { nope: 1 } as never, { NOPE: "on" }) === undefined);

console.log("⑤ 持ち込み×審査の守り（BROUGHT_SCREENING_NO_PROMISE・two-stage の口）");
{
  const base = { decisionSource: null, pickupReady: false, postApply: false, finalAix: "property_check_result", customerText: "審査に落ちたことがあるのですが、ここは厳しいですか？", brought: { count: 1 }, screeningBrainReply: true } as unknown as Parameters<typeof resolveTwoStage>[0];
  const prev = process.env.BROUGHT_SCREENING_NO_PROMISE;
  delete process.env.BROUGHT_SCREENING_NO_PROMISE;
  const offMarks: Record<string, number> = {};
  const off = resolveTwoStage({ ...base, marks: offMarks });
  t("off: 今まで通り持ち込みの約束・印なし", /brought/.test(off?.source ?? "") && !("brought_screening_no_promise" in offMarks), { src: off?.source, offMarks });
  process.env.BROUGHT_SCREENING_NO_PROMISE = "on";
  const onMarks: Record<string, number> = {};
  const on = resolveTwoStage({ ...base, marks: onMarks });
  t("on: 約束にしない・印1", on === null && onMarks.brought_screening_no_promise === 1, onMarks);
  const onOther: Record<string, number> = {};
  resolveTwoStage({ ...base, screeningBrainReply: false, customerText: "ここ空いてますか？", marks: onOther });
  t("on でも審査の事情でない番は印なし", !("brought_screening_no_promise" in onOther), onOther);
  if (prev === undefined) delete process.env.BROUGHT_SCREENING_NO_PROMISE; else process.env.BROUGHT_SCREENING_NO_PROMISE = prev;
  t("SWITCH_TARGET_MARK・見張りの一覧", SWITCH_TARGET_MARK.BROUGHT_SCREENING_NO_PROMISE === "brought_screening_no_promise" && ON_ONLY_MARKS.has("brought_screening_no_promise"));
}

console.log("⑥ 配線（brain-core は値を渡すだけ）");
{
  const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const line = bc.split(/\r?\n/).find((l) => l.includes("material_marks: switchActedMarks(materialMarks, {")) ?? "";
  t("meta の material_marks が switchActedMarks を通る", !!line);
  for (const m of Object.keys(SWITCH_ACTED)) t(`式が ${m} を渡す`, line.includes(`${m}: `));
  t("import の行", bc.includes(`import { switchActedMarks } from "@/app/lib/switch-acted-marks";`));
  t("古い三項の式は残っていない", !bc.includes("material_marks: Object.keys(materialMarks).length ? { ...materialMarks } : undefined,"));
}

console.log("⑦ 朝の読みの見張り（off の側に on だけの印が立ったら offMarked）");
{
  const row = (id: string, pass: boolean, marks: Record<string, number> | null) => ({ id, pass, marks });
  const g = readGroup({ label: "x-on", switch: "TURN_ELAPSED_TWO_CHOICE", env: { TURN_ELAPSED_TWO_CHOICE: "on" }, at: "2027-01-02T00:00:00Z", verdict: "確かな悪化0", only: ["q1", "q2"],
    nowRows: [row("q1", true, { turn_elapsed_line: 1 }), row("q2", true, null)], baseRows: [row("q1", false, null), row("q2", true, { turn_elapsed_line: 1 })] });
  t("off の側に立った問題を offMarked に出す", JSON.stringify(g.offMarked) === JSON.stringify(["q2"]), g.offMarked);
  t("効いた問題の数えは今まで通り", JSON.stringify(g.effect) === JSON.stringify(["q1"]), g.effect);
  const ok = readGroup({ label: "x-on", switch: "TURN_ELAPSED_TWO_CHOICE", env: { TURN_ELAPSED_TWO_CHOICE: "on" }, at: "2027-01-02T00:00:00Z", verdict: "確かな悪化0", only: ["q1"],
    nowRows: [row("q1", true, { turn_elapsed_line: 1 })], baseRows: [row("q1", false, null)] });
  t("off の側に立たなければ欄なし", ok.offMarked === undefined);
  const both = readGroup({ label: "y-on", switch: "BRAIN_DEMOTE_SIGNAL_GUARANTOR", env: { BRAIN_DEMOTE_SIGNAL_GUARANTOR: "on" }, at: "2027-01-02T00:00:00Z", verdict: "確かな悪化0", only: ["q1"],
    nowRows: [row("q1", true, { guarantor_signal_fired: 1 })], baseRows: [row("q1", false, { guarantor_signal_fired: 1 })] });
  t("off でも立つ作りの印（届いた印 *_fired）は見張らない", both.offMarked === undefined);
}

console.log(`\nswitch-acted-marks: ok ${pass} / ng ${fail}`);
if (fail) process.exit(1);
