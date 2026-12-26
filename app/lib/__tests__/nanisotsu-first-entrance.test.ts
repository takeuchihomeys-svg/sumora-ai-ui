// app/lib/__tests__/nanisotsu-first-entrance.test.ts — 初回の番の何卒（KB b579ad45「初回は付ける」・NANISOTSU_FIRST_ENTRANCE 既定 off・台帳 #1833）
// 実行: npx tsx app/lib/__tests__/nanisotsu-first-entrance.test.ts
// 見る物: 形（初回だけの分かれ・2回目以降と質問の答えと別のセルは今のまま）・段の表と試験の名簿・印は決めを変えた番だけ・悪い入力は今のまま
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nanisotsuFirstEntranceOn, firstEntranceNanisotsu, FIRST_ENTRANCE_REASON_TAG, NANISOTSU_FIRST_ENTRANCE } from "../nanisotsu-first-entrance";
import {
  analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse, resolveTurnPair, resolveCloser, predictCloserSignals, NANISOTSU_TEXT,
} from "../reply-context";
import { setWriterMarkHook } from "../writer-mark";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { closerReasonKey } from "../../../scripts/lib/phrase-source";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra: unknown = "") => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra); } };
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");

// 段の表を読む口が置かれている（switch-stage を import したので globalThis.__switchStagedOn がある）＝段の表の既定 off で読む
const SW = NANISOTSU_FIRST_ENTRANCE;
t("スイッチ: 既定 off", nanisotsuFirstEntranceOn({}) === false);
t("スイッチ: =on で on", nanisotsuFirstEntranceOn({ [SW]: "on" }) === true);
for (const bad of ["1", "true", "yes", "", "of", "onn"]) t(`スイッチ: 悪い値 ${JSON.stringify(bad)} は off`, nanisotsuFirstEntranceOn({ [SW]: bad }) === false);

// 純関数の分かれ
const f = firstEntranceNanisotsu;
t("初回・今の決めが付けない・on → 付ける（変えた）", JSON.stringify(f(false, { isFirstContact: true, on: true })) === JSON.stringify({ nanisotsu: true, changed: true }));
t("初回・off → 今のまま", JSON.stringify(f(false, { isFirstContact: true, on: false })) === JSON.stringify({ nanisotsu: false, changed: false }));
t("2回目以降・on → 今のまま（付けない）", JSON.stringify(f(false, { isFirstContact: false, on: true })) === JSON.stringify({ nanisotsu: false, changed: false }));
t("初回・今の決めが付ける・on → 付ける（変えていない）", JSON.stringify(f(true, { isFirstContact: true, on: true })) === JSON.stringify({ nanisotsu: true, changed: false }));
t("2回目以降・今の決めが付ける・on → 付ける（外さない）", f(true, { isFirstContact: false, on: true }).nanisotsu === true);
for (const bad of ["true", 1, null, undefined, {}]) t(`悪い入力: 初回か=${JSON.stringify(bad)} は今のまま`, f(false, { isFirstContact: bad, on: true }).changed === false);
for (const bad of ["on", 1, null, undefined]) t(`悪い入力: on=${JSON.stringify(bad)} は今のまま`, f(false, { isFirstContact: true, on: bad }).changed === false);

// 本物の締めの決め（条件の言い直しのセル ANY_CONDITION_CHANGE は nanisotsu: false）
const STAFF = "🌟メゾン難波 302号室\n家賃6.5万円\nお手隙の際にご査収ください😌！！";
const CUST = "ありがとうございます！やっぱり2LDKで枚方か高槻あたりで探してほしいです";
const FIRST_CUST = "初めまして！2LDKで枚方か高槻あたりで家賃10万以内で探してほしいです";
const Q_CUST = "この部屋ってペット飼えますか？";
const marks: Record<string, number> = {};
setWriterMarkHook((k, n) => { marks[k] = (marks[k] ?? 0) + n; });
/** first=true は本物の初回と同じく前のこちらの文が無い（staffText ""）。2回目以降は物件を送った後（PS_CONDITION_CHANGE）か前の文なし（ANY_CONDITION_CHANGE） */
const run = (cust: string, first: boolean, staffText = first ? "" : STAFF) => {
  for (const k of Object.keys(marks)) delete marks[k];
  const staff = classifyLastStaffTurn(staffText, { recentAixRows: [], lastStaffAt: staffText ? "2026-11-05T06:25:00Z" : null });
  const sub = analyzeSubstance(cust, undefined, { staffAskedQuestion: false });
  const customer = classifyCustomerResponse(sub, staff, {});
  const pair = resolveTurnPair(staff, customer, sub, staffText, { customerName: "テスト" });
  const closer = resolveCloser(pair, { ...predictCloserSignals({}), hasConcreteDeclaration: true }, { customerName: "テスト", isFirstContact: first });
  return { pair, closer, mark: marks.nanisotsu_first_entrance ?? 0 };
};
delete process.env.CLOSER_COMMIT_RULE_FIRST_ONLY;
delete process.env.ZENRYOKU_FIRST_ONLY;
delete process.env[SW];
const offFirst = run(FIRST_CUST, true);
t("前提: 初回×条件の言い直しのセル（何卒 false の指定）・節目の伴走宣言", offFirst.pair.ruleId === "ANY_CONDITION_CHANGE" && offFirst.pair.rule?.nanisotsu === false && offFirst.closer.closer === "commit_until_found", { rule: offFirst.pair.ruleId, closer: offFirst.closer.closer });
t("off: 初回でもセルの指定で付けない（今まで通り）・印なし", offFirst.closer.nanisotsu === false && !offFirst.closer.text.includes(NANISOTSU_TEXT) && offFirst.mark === 0, offFirst.closer);
const offLater = run(CUST, false);
const offLaterAny = run(FIRST_CUST, false, "");
const offPsFirst = run(CUST, true, STAFF);
const offQ = run(Q_CUST, true);
process.env[SW] = "on";
const onFirst = run(FIRST_CUST, true);
t("on: 初回は付ける・🔚の文の最後に何卒の1行", onFirst.closer.nanisotsu === true && onFirst.closer.text.endsWith(NANISOTSU_TEXT) && onFirst.closer.closer === "commit_until_found", onFirst.closer);
t("on: 理由に入口の一言（控えの鍵は milestone_commit のまま）", onFirst.closer.reason.endsWith(FIRST_ENTRANCE_REASON_TAG) && closerReasonKey(onFirst.closer.reason, onFirst.closer.closer) === "milestone_commit", onFirst.closer.reason);
t("on: 印は決めを変えた番だけ1つ", onFirst.mark === 1, marks);
t("on: 理由の一言にスイッチの名前と KB の id を出さない（書き手の🔚の括弧に出るため）", !/[A-Z_]{6,}|b579ad45/.test(FIRST_ENTRANCE_REASON_TAG));
const onLater = run(CUST, false);
t("on: 2回目以降（物件を送った後のセル）は off と同じ（締め・何卒・文）・印なし", offLater.pair.ruleId === "PS_CONDITION_CHANGE" && JSON.stringify(onLater.closer) === JSON.stringify(offLater.closer) && onLater.mark === 0, { rule: offLater.pair.ruleId, on: onLater.closer, off: offLater.closer });
const onLaterAny = run(FIRST_CUST, false, "");
t("on: 2回目以降（同じ ANY_CONDITION_CHANGE のセル）も off と同じ・印なし", offLaterAny.pair.ruleId === "ANY_CONDITION_CHANGE" && JSON.stringify(onLaterAny.closer) === JSON.stringify(offLaterAny.closer) && onLaterAny.mark === 0, { on: onLaterAny.closer, off: offLaterAny.closer });
const onPsFirst = run(CUST, true, STAFF);
t("on: 初回なら別の何卒 false のセル（PS_CONDITION_CHANGE）でも付ける＝セルでなく初回で決める", offPsFirst.closer.nanisotsu === false && onPsFirst.closer.nanisotsu === true && onPsFirst.mark === 1, { off: offPsFirst.closer.nanisotsu, on: onPsFirst.closer.nanisotsu });
const onQ = run(Q_CUST, true);
t("前提: 質問の番は別の道", onQ.pair.customer.kind !== "condition_change", onQ.pair.customer.kind);
t("on: 質問の答えの番（初回でも）は off と同じ・印なし", JSON.stringify(onQ.closer) === JSON.stringify(offQ.closer) && onQ.mark === 0, { on: onQ.closer, off: offQ.closer });
delete process.env[SW];
setWriterMarkHook(undefined);

// 段の表・試験の名簿・コードの形
const staged = STAGED_SWITCHES.filter((s) => s.name === SW);
t("段の表に1つだけ・既定 off", staged.length === 1 && staged[0].defaultStage.kind === "off", staged);
const roster = SWITCH_WRITER_MARK[SW];
t("試験の名簿: 印 nanisotsu_first_entrance・書き手の道・台帳 #1833", roster?.mark === "nanisotsu_first_entrance" && roster.path === "draft" && roster.ledger === 1833, roster);
const rc = read("app/lib/reply-context.ts");
const body = rc.slice(rc.indexOf("export function resolveCloser("), rc.indexOf("\n}\n", rc.indexOf("export function resolveCloser(")));
const iRule = body.indexOf("const nanisotsu = pair.rule?.nanisotsu ??"), iFe = body.indexOf("firstEntranceNanisotsu(nanisotsu"), iMark = body.indexOf('noteWriterMark("nanisotsu_first_entrance")');
t("形: resolveCloser の中で、セルの指定の式の後に初回の入口を当て、その後で印", iRule > 0 && iFe > iRule && iMark > iFe, { iRule, iFe, iMark });
t("形: 印を付ける所はコードに1つだけ", rc.split('noteWriterMark("nanisotsu_first_entrance")').length === 2);
const mod = read("app/lib/nanisotsu-first-entrance.ts");
t("画面からも読める（switch-stage と node: を import しない）", !/from\s+["'](?:\.\/switch-stage|node:)/.test(mod), mod.match(/^import .*$/gm));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
