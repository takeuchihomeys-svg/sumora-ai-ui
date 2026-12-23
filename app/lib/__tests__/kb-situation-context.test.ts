// 2026-12-23 作業員W1（台帳 #818・R2・BRAIN_KB_SIT_CONTEXT 既定 off）: 状況の表の当て方の直しの試験（純関数・DB/LLM なし）
//   実物: 本物の外れ 21626（12/09）＝前のこちらの通「…確認させていただきましたが、現在1Kのお部屋のみ募集中となります！！」→ お客様「ありがとうございます😭」
//         スタッフは「都度確認＋引き続きピックアップ」の返信（竹内さんの決め 216ef0bb・357b2fb6）。off では d9dbb756（約束を果たす AIX）が引かれていた
//   実行: npx tsx app/lib/__tests__/kb-situation-context.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decidesMove, contextQualifiersOf, refineForContext, preferContextMatches, kbSitContextOn, lastStaffOf } from "../kb-situation-context";
import { turnSituationOf, matchKbSituations, type KbSituation } from "../brain-kb-situation";
import { pickPulledRows } from "../brain-priority-server";
import { STAGED_SWITCHES } from "../switch-stage";
import type { RagRow } from "../design-knowledge-rag";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info === undefined ? "" : JSON.stringify(info)); } };

const sit = (o: Partial<KbSituation> & { id: string }): KbSituation => ({ general: false, about: "handling", match: "any", triggers: [], qualifiers: [], stages: [], requires: [], excludes: [], knower: "any", action: "reply", aix: null, summary: "", ...o });
const T216 = "【決定】送った部屋が「募集なし（別の間取りだけ募集中）」と返した後のお礼だけの番は「都度確認＋引き続きピックアップ」で締める";
const T357 = "【決定】送った部屋が「全部募集なし」と返した後のお礼だけの番も「都度確認＋引き続きピックアップ」で締める";
const Td9d = "【決定】お礼・了承だけで約束が開いている番は、返信せず約束を果たす AIX を送る";
const S216 = sit({ id: "216ef0bb-0000-4000-8000-000000000001", about: "content", triggers: ["ack_thanks"], requires: ["properties_sent"], knower: "materials" });
const S357 = sit({ id: "357b2fb6-0000-4000-8000-000000000002", about: "content", triggers: ["ack_thanks"], requires: ["properties_sent"], knower: "materials" });
const Sd9d = sit({ id: "d9dbb756-0000-4000-8000-000000000003", triggers: ["ack_thanks"], requires: ["promise_open"], knower: "materials", action: "aix", aix: "【物件ピックアップした】|【物件確認した】|見積書送る" });
const LAST_STAFF_21626 = "〇〇さん\nお送り頂きました物件確認させていただきましたが、現在1Kのお部屋のみ募集中となります！！";

console.log("① スイッチ（既定 off・名簿にある）");
t("既定 off", kbSitContextOn({}) === false);
t("=on で on", kbSitContextOn({ BRAIN_KB_SIT_CONTEXT: "on" }) === true);
t("段階の名簿にある（既定 off）", STAGED_SWITCHES.some((s) => s.name === "BRAIN_KB_SIT_CONTEXT" && s.defaultStage.kind === "off"));

console.log("② 一手を決める中身の決め（a）");
t("216ef0bb（都度確認＋引き続きピックアップ）は一手", decidesMove(S216, T216));
t("470df100（引き続き新着でお送り）は一手", decidesMove(sit({ id: "x", about: "content", triggers: ["considering"] }), "【決定】保留の番の「引き続き新着でお送り」の一言は、送った部屋が刺さっていない時だけ付ける（12/23 竹内さん）"));
t("9b8dbfca（知識を入れて答える）は一手", decidesMove(sit({ id: "x", about: "content", triggers: ["move_in_date"] }), "【決定】お客様の時期の質問には、今の状況を整理し、不動産の知識（申込から入居まで約1ヶ月・逆算の申込時期・部屋探しを再開する時期）を入れて答える"));
t("2通目の文の決めは一手でない", !decidesMove(sit({ id: "x", about: "content", triggers: ["interest"], action: "aix" }), "【決定】物件オススメの2通目: 推す物件が希望から外れている時はそのずれを先に書く（竹内さんの実送信の形）"));
t("【業界の知識】は一手でない（34問で見積の確かめの番に引かれた c2a70b6e）", !decidesMove(sit({ id: "x", about: "content", triggers: ["cost_request"] }), "【業界の知識】繁忙期（1月〜4月）は…時期による家賃の質問には一般的な傾向として答える"));
t("書き方だけ（style）は一手でない", !decidesMove(sit({ id: "x", about: "content", triggers: ["ack_thanks"], action: "style" }), T216));
t("handling はそのまま（中身でない）", !decidesMove(sit({ id: "x", triggers: ["ack_thanks"] }), T216));

console.log("③ 前のこちらの通の条件（b）");
t("「のみ募集中」→ no_vacancy_result", contextQualifiersOf(LAST_STAFF_21626).includes("no_vacancy_result"));
t("「募集終了しているお部屋」→ no_vacancy_result", contextQualifiersOf("他2件は募集終了しているお部屋となります。").includes("no_vacancy_result"));
t("内覧の確定の通は条件なし", contextQualifiersOf("12/11 13:00に現地エントランスお待ち合わせで何卒よろしくお願い致します！！").length === 0);
t("前のこちらの通が無い時は条件なし", contextQualifiersOf(null).length === 0 && contextQualifiersOf("").length === 0);
const r216 = refineForContext(S216, T216);
t("216ef0bb は no_vacancy_result 付き・handling に", (r216.qualifiers ?? []).includes("no_vacancy_result") && r216.about === "handling", r216);
t("d9dbb756 は条件を足さない", !(refineForContext(Sd9d, Td9d).qualifiers ?? []).includes("no_vacancy_result"));

console.log("④ 番に当てる（21626 の形）");
const facts = { text: "ありがとうございます😭", estimateSent: true, propertiesSent: 3, promiseOpen: true, status: "proposing" };
const ts = turnSituationOf(facts);
t("きっかけはお礼だけ", ts.triggers.join() === "ack_thanks", ts.triggers);
const refined = [refineForContext(S216, T216), refineForContext(S357, T357), refineForContext(Sd9d, Td9d)];
const noCtx = matchKbSituations(refined, ts, 10);
t("前のこちらの通が無い時は 216ef0bb・357b2fb6 を引かない（確かめられない＝引かない）", noCtx.map((m) => m.id.slice(0, 8)).join() === "d9dbb756", noCtx.map((m) => m.id.slice(0, 8)));
const withCtx = { ...ts, qualifiers: [...ts.qualifiers, ...contextQualifiersOf(LAST_STAFF_21626)] };
const all = matchKbSituations(refined, withCtx, 10);
t("前のこちらの通があれば3つとも当たる", all.length === 3, all.map((m) => m.id.slice(0, 8)));
const kept = preferContextMatches(all, (id) => refined.find((s) => s.id === id));
t("（c）前のこちらの通で確かめた決めが勝ち、一手の違う d9dbb756 を外す", kept.map((m) => m.id.slice(0, 8)).sort().join() === "216ef0bb,357b2fb6", kept.map((m) => m.id.slice(0, 8)));
t("（c）確かめた決めが無い時は何も外さない", preferContextMatches(noCtx, (id) => refined.find((s) => s.id === id)).length === noCtx.length);

console.log("⑤ pickPulledRows（off は今と同じ・on だけ変わる）");
const rows: RagRow[] = [
  { id: S216.id, title: T216, insight: "都度確認＋引き続きピックアップ", tags: ["竹内さんの決定"], is_current: true, created_at: "2026-12-01T00:00:00Z", priority: 1 } as unknown as RagRow,
  { id: S357.id, title: T357, insight: "都度確認＋引き続きピックアップ", tags: ["竹内さんの決定"], is_current: true, created_at: "2026-12-02T00:00:00Z", priority: 1 } as unknown as RagRow,
  { id: Sd9d.id, title: Td9d, insight: "約束を果たす AIX", tags: ["竹内さんの決定"], is_current: true, created_at: "2026-12-03T00:00:00Z", priority: 1 } as unknown as RagRow,
];
const sits = new Map([S216, S357, Sd9d].map((s) => [s.id, s]));
const ids = (xs: Array<{ id: string; sit?: string }>) => xs.filter((x) => x.sit).map((x) => x.id.slice(0, 8)).sort().join();
t("context なし＝今と同じ（d9dbb756 だけ）", ids(pickPulledRows(rows, null, facts.text, "2026-12-09T04:23:00Z", { situation: ts, sits })) === "d9dbb756");
t("context off（on:false）も今と同じ", ids(pickPulledRows(rows, null, facts.text, "2026-12-09T04:23:00Z", { situation: ts, sits, context: { on: false, lastStaff: LAST_STAFF_21626 } })) === "d9dbb756");
t("context on＋前のこちらの通 → 216ef0bb・357b2fb6", ids(pickPulledRows(rows, null, facts.text, "2026-12-09T04:23:00Z", { situation: ts, sits, context: { on: true, lastStaff: LAST_STAFF_21626 } })) === "216ef0bb,357b2fb6");
t("context on でも前のこちらの通が無ければ今と同じ", ids(pickPulledRows(rows, null, facts.text, "2026-12-09T04:23:00Z", { situation: ts, sits, context: { on: true, lastStaff: null } })) === "d9dbb756");

console.log("⑥ 前のこちらの通（lastStaffOf）: 考え方の本の lastStaffForBook と同じ答え・brain-core は facts に1つだけ（ac338e01）");
// brain-core:5252 の式をそのまま写した物（下の源の点検で、brain-core の式が変わったら落ちる＝同じ答えかを確かめ直す）
type Msg = { sender: string; text: string | null };
const forBook = (typedMessages: Msg[]) => typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;
const cases: Array<[string, Msg[]]> = [
  ["空", []],
  ["お客様だけ", [{ sender: "customer", text: "ありがとうございます" }]],
  ["今の通の前のスタッフの文", [{ sender: "customer", text: "ありがとうございます" }, { sender: "staff", text: LAST_STAFF_21626 }]],
  ["空の文・空白・画像（null）は飛ばす", [{ sender: "customer", text: "了解です" }, { sender: "staff", text: "" }, { sender: "staff", text: "  \n" }, { sender: "staff", text: null }, { sender: "staff", text: "前の通" }]],
  ["お客様の前の通を越えて探す（新しい順）", [{ sender: "customer", text: "a" }, { sender: "customer", text: "b" }, { sender: "staff", text: "c" }, { sender: "staff", text: "d" }]],
  ["system の通も お客様でない側に数える（本と同じ）", [{ sender: "customer", text: "a" }, { sender: "system", text: "s" }, { sender: "staff", text: "c" }]],
  ["文は整えずにそのまま返す", [{ sender: "staff", text: " 前の通\n" }]],
];
for (const [name, ms] of cases) t(`同じ答え: ${name}`, lastStaffOf(ms) === forBook(ms), { got: lastStaffOf(ms), want: forBook(ms) });
const bcSrc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("brain-core の考え方の本の式は写しと同じ（変わったら lastStaffOf を見直す）", bcSrc.includes('const lastStaffForBook = typedMessages.find((m) => m.sender !== "customer" && !!(m.text ?? "").trim())?.text ?? null;'));
const wire = "lastStaff: lastStaffOf(typedMessages)";
t("brain-core の配線は1つだけ", bcSrc.split(wire).length === 2);
const callAt = bcSrc.indexOf("await pullPriorityKb(supabase"), wireAt = bcSrc.indexOf(wire);
t("配線は pullPriorityKb の facts の中（呼び出しの閉じの手前）", callAt > 0 && wireAt > callAt && wireAt < bcSrc.indexOf("});", callAt));
t("lastStaffOf は pullPriorityKb と同じ取り寄せの行で受け取る（brain-core に import の行を足さない）", bcSrc.includes('const { pullPriorityKb, lastStaffOf } = await import("@/app/lib/brain-priority-server");'));
// off の時の答えは変わらない: facts.lastStaff を使うのは BRAIN_KB_SIT_CONTEXT が on の時の context だけ（off は context なし＝⑤の「今と同じ」）
const bpsSrc = readFileSync(join(__dirname, "..", "brain-priority-server.ts"), "utf8").replace(/\r\n/g, "\n");
t("facts.lastStaff を読むのはスイッチ on の context の1か所だけ", bpsSrc.split("facts?.lastStaff").length === 2 && bpsSrc.includes("const context = situation && kbSitContextOn() ? { on: true, lastStaff: facts?.lastStaff ?? null } : null;"));

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
