// 2026-12-24 作業員W2（台帳 #1588・#1606）: 空振りで確かめて既定 on にした関所と判定（exam-queue-usable.ts・exam-compare-line.unmeasurableRule）の試験。
//   問題の番号・文はすべて作った物（実物の会話は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { queueUsableStopped, underUsable } from "../exam-queue-usable";
import { skipEmployeeOn, skipBrainNullOn } from "../exam-preflight";
import { examSplitZeroStopOn } from "../exam-conductor-core";
import { guardSkipNeverPassedOn } from "../exam-dictionary";
import { verdictUnmeasurableOn, unmeasurableRule, rowStateOf, type SideState } from "../exam-compare-line";
import { autoOnCandidates, readGroup } from "../night-results";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };

// ── 既定 on・名指しの =off・傘の =off ──
t("傘は =off の時だけ止める", () => !queueUsableStopped({}) && queueUsableStopped({ EXAM_QUEUE_USABLE: "off" }) && !queueUsableStopped({ EXAM_QUEUE_USABLE: "on" }));
t("確かめた3つは既定 on・名指しの =off で止まる・傘の =off で全部止まる・名指しの =on は傘の off より先", () =>
  skipEmployeeOn({}) && examSplitZeroStopOn({}) && verdictUnmeasurableOn({})
  && !skipEmployeeOn({ EXAM_ADD_SKIP_EMPLOYEE: "off" }) && !examSplitZeroStopOn({ EXAM_SPLIT_ZERO_STOP: "off" }) && !verdictUnmeasurableOn({ EXAM_VERDICT_UNMEASURABLE: "off" })
  && !skipEmployeeOn({ EXAM_QUEUE_USABLE: "off" }) && !examSplitZeroStopOn({ EXAM_QUEUE_USABLE: "off" }) && !verdictUnmeasurableOn({ EXAM_QUEUE_USABLE: "off" })
  && underUsable("EXAM_SPLIT_ZERO_STOP", { EXAM_QUEUE_USABLE: "off", EXAM_SPLIT_ZERO_STOP: "on" }));
t("空振りで害が出た2つは既定 off のまま（傘でも入らない）", () =>
  !skipBrainNullOn({}) && !skipBrainNullOn({ EXAM_QUEUE_USABLE: "on" }) && skipBrainNullOn({ EXAM_ADD_SKIP_BRAIN_NULL: "on" })
  && !guardSkipNeverPassedOn({}) && guardSkipNeverPassedOn({ EXAM_GUARD_SKIP_NEVER_PASSED: "on" }));

// ── 行の状態 ──
const screen = new Set(["q901"]);
t("行の状態: 無い＝なし・解けた行＝ok・網の null・網でない null・その他の失敗", () =>
  rowStateOf([], "q900", screen) === "なし"
  && rowStateOf([{ id: "q900", error: "失敗: ブレインが null" }, { id: "q900" }], "q900", screen) === "ok"
  && rowStateOf([{ id: "q901", error: "失敗: ブレインが null" }], "q901", screen) === "網"
  && rowStateOf([{ id: "q902", error: "失敗: ブレインが null" }], "q902", screen) === "null"
  && rowStateOf([{ id: "q903", error: "生成に失敗" }], "q903", screen) === "err");

// ── 判定の側の「試行で測れない問題」（12/19 の実物の形を作った番号で: 6問のうち1問が前も今も網の null・5問比べた） ──
const st = (m: Record<string, [SideState, SideState]>) => (id: string) => ({ cur: (m[id] ?? ["ok", "ok"])[0], base: (m[id] ?? ["ok", "ok"])[1] });
const ids6 = ["q801", "q802", "q803", "q804", "q805", "q806"];
t("6問中1問が前も今も網の null・残り全部比べた → 使える・名前と訳を出す", () => {
  const r = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q805"), eff: ["q801", "q802"], state: st({ q805: ["網", "網"] }) });
  return r.usable && r.unmeasurable.join() === "q805" && r.compared === 5 && r.measurable === 5 && /q805（前も今も網の null）/.test(r.line) && /Claude の最後の回で確かめる/.test(r.line) && /5\/5問比べた/.test(r.line);
});
t("片側だけ網の null（前は解けた）は測れないにしない＝今まで通り使えない", () => {
  const r = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q805"), state: st({ q805: ["網", "ok"] }) });
  return !r.usable && !r.unmeasurable.length && r.line === "";
});
t("網でない null・今の回なし（時間の上限）の欠けは外さない", () => {
  const a = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q805"), state: st({ q805: ["null", "null"] }) });
  const b = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q805" && x !== "q806"), state: st({ q805: ["網", "網"], q806: ["なし", "ok"] }) });
  return !a.usable && !b.usable && b.unmeasurable.join() === "q805" && /測れる問題にも欠け/.test(b.line);
});
t("測れない問題が2割を超える（5問中2問）は使えない", () => {
  const ids = ids6.slice(0, 5);
  const r = unmeasurableRule({ ids, compared: ["q801", "q802", "q803"], state: st({ q804: ["網", "網"], q805: ["網", "網"] }) });
  return !r.usable && /40%（2割まで）/.test(r.line);
});
t("狙いが全部測れない（守りだけ比べた）は使えない", () => {
  const r = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q801"), eff: ["q801"], state: st({ q801: ["網", "網"] }) });
  return !r.usable && /測れる狙いが無い/.test(r.line);
});
t("従業員の番で前も今も行なしは測れない（spec の writer:employee だけ）", () => {
  const r = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q806"), employee: new Set(["q806"]), state: st({ q806: ["なし", "なし"] }) });
  const s = unmeasurableRule({ ids: ids6, compared: ids6.filter((x) => x !== "q806"), state: st({ q806: ["なし", "なし"] }) });
  return r.usable && r.why.q806 === "従業員の番" && !s.usable;
});

// ── 自動の段上げ: 測れない問題を分母から外した悪化0は、Claude の確かめで回るまで上げない ──
const mk = (id: string, pass: boolean, mark = false) => ({ id, pass, marks: mark ? { far_move_in_search_now: 1 } : { core_ledger: 1 } });
const base = { switch: "ROUTE_MOVE_IN_LATER_SPLIT", env: { ROUTE_MOVE_IN_LATER_SPLIT: "on" }, at: "2026-12-24T00:00:00Z", nowRows: [mk("q811", true), mk("q812", true, true)], baseRows: [mk("q811", true), mk("q812", false), mk("q812", false)] };
const ds = readGroup({ ...base, label: "x-on1", verdict: "確かな悪化0（試行で測れない 1問: q813（前も今も網の null）…）", only: ["q811", "q812", "q813"], unmeasurable: ["q813"] });
const clNo = { ...readGroup({ ...base, label: "x-claude1", env: { ...base.env, LLM_TEST_FINAL_CLAUDE: "1" }, verdict: "確かな悪化0（比べた 2/2問）", only: ["q811", "q812"] }) };
const clYes = { ...readGroup({ ...base, label: "x-claude2", env: { ...base.env, LLM_TEST_FINAL_CLAUDE: "1" }, verdict: "確かな悪化0（比べた 3/3問）", only: ["q811", "q812", "q813"] }) };
const staged = new Set(["ROUTE_MOVE_IN_LATER_SPLIT"]);
t("組に測れない問題と --only が載る", () => ds.unmeasurable?.join() === "q813" && ds.only?.join() === "q811,q812,q813" && ds.kind === "悪化0" && clNo.claude);
t("Claude の確かめに測れない問題が入っていなければ上げない・入っていれば上げる", () => {
  const no = autoOnCandidates([ds, clNo], { staged, pending: new Set() })[0];
  const yes = autoOnCandidates([ds, clYes], { staged, pending: new Set() })[0];
  return !no.ok && /q813 が Claude の確かめに入っていない/.test(no.why) && yes.ok;
});

// ── 配線 ──
const c = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("配線: 積む前に会話の文で網を当てて外す形は抜いた（外し過ぎ）", () => !c.includes("qu.netDrops(") && !c.includes("netSkip") && !c.includes('"queue-usable.jsonl"'));
t("配線: 判定は比べた問題の線の後・悪化0の時だけ・result に unmeasurable を残す", () =>
  c.includes("L.verdictUnmeasurableOn(process.env)") && c.includes("sureN === 0 ? (um?.usable ? `確かな悪化0（${um.line}）`") && c.includes("...(um?.usable ? { unmeasurable: um.unmeasurable } : {})")
  && c.indexOf("const um = await (async () => {") > c.indexOf("return L.compareLine({ ids, compared, eff: j.eff, guards: j.guards, reasons });"));
t("配線: 係の設定（config.json）の queueUsable で傘を止められる（env の名指しが先）", () => c.includes("readJson<{ queueUsable?: string }>(CONFIG, {}).queueUsable") && c.indexOf("readJson<{ queueUsable?: string }>(CONFIG") > c.indexOf("const readJson = "));
const pf = readFileSync(join(__dirname, "..", "exam-preflight.ts"), "utf8"), core = readFileSync(join(__dirname, "..", "exam-conductor-core.ts"), "utf8"), an = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
t("配線: 従業員の番と空回りは傘を読む・null の関所は読まない・夜の結果の読みが unmeasurable を組に渡す", () =>
  pf.includes('underUsable("EXAM_ADD_SKIP_EMPLOYEE", env)') && !pf.includes('underUsable("EXAM_ADD_SKIP_BRAIN_NULL"') && core.includes('underUsable("EXAM_SPLIT_ZERO_STOP", env)')
  && an.includes("unmeasurable: (r as { unmeasurable?: string[] }).unmeasurable"));

console.log(`exam-queue-usable: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
