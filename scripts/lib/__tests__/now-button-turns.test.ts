// 2026-12-26 作業員W2（台帳 #1826）: 今のボタンの印の夜の台本の部品（scripts/lib/now-button-turns.ts）。会話・文は作った物だけ
// 実行: npx tsx scripts/lib/__tests__/now-button-turns.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordByMessageId, nowButtonTurnsOf, turnKeyOf, pickPromptOf, pickOf, isMediaOnlyQuote, pressedTextsOf, stableJsonOf, parseLlmPicksFile, PICK_SYSTEM, type NbMsg, type NbAix, type NbRec } from "../now-button-turns";
import { fullTurnsOf, type FMsg, type FAix } from "../full-record-turns";
import { readTurn, PICK_REPLY } from "../../../app/lib/now-button";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; console.log(`  ✓ ${name}`); };
const T = (min: number) => new Date(Date.parse("2026-09-10T00:00:00.000Z") + min * 60_000).toISOString();
const CONV = "c0ffee01-0000-4000-8000-000000000001";
const ZEN = "条件に合うお部屋をお探ししましたが、現在ご希望のお部屋が出ていない状況です。新着が出次第すぐにお送りさせて頂きます。";
const MEET = "14:15分に〇〇駅の改札前にて待ち合わせでお願い致します。当日はよろしくお願い致します。";
const ACK = "かしこまりました。よろしくお願い致します。";

const msgs: NbMsg[] = [
  { id: "m0", sender: "customer", created_at: T(0), staff_writer: null, is_aix_generated: false },
  { id: "m1", sender: "staff", created_at: T(5), staff_writer: "takeuchi", is_aix_generated: false },
  { id: "c1", sender: "customer", created_at: T(60), staff_writer: null, is_aix_generated: false },
  { id: "m2", sender: "staff", created_at: T(63), staff_writer: "takeuchi", is_aix_generated: true },
  { id: "m3", sender: "staff", created_at: T(64), staff_writer: "takeuchi", is_aix_generated: false },
  { id: "c2", sender: "customer", created_at: T(120), staff_writer: null, is_aix_generated: false },
  { id: "m4", sender: "staff", created_at: T(122), staff_writer: "employee", is_aix_generated: false },
  { id: "m5", sender: "staff", created_at: T(125), staff_writer: "takeuchi", is_aix_generated: false },
  { id: "c3", sender: "customer", created_at: T(200), staff_writer: null, is_aix_generated: false },
  { id: "m6", sender: "staff", created_at: T(203), staff_writer: "takeuchi", is_aix_generated: true },
];
const aix: NbAix[] = [{ aix_type: "meeting_place", check_pattern: null, created_at: T(62), sent_at: T(63) }];
const rec = (id: number, ref: string, kind: string, quote: string, also: string[] = [], context: string | null = null): NbRec => ({ id, origin_ref: ref, kind, said_at: T(0), conversation_id: CONV, scene_raw: null, quote, context, also_in: also, axis_values: {} });
const recs: NbRec[] = [
  rec(1, "msg:m1", "sent_line", ZEN, [], "（お客様の文・伏せ済み）"),
  rec(2, "aix:a1", "pressed_aix", MEET, ["msg:m2"]),
  rec(3, "msg:m3", "sent_line", ACK),
  rec(4, "msg:m6", "pressed_aix", MEET),
  rec(5, "msg:m1", "sent_line", "二重の行（先の行を採る）"),
];
const byMsg = recordByMessageId(recs);
t("通 id → 記録: origin_ref の msg: と AIX の行の also_in の msg: の両方・二重は先の行", byMsg.get("m1")?.id === 1 && byMsg.get("m2")?.id === 2 && byMsg.get("m6")?.id === 4 && !byMsg.has("m4"));

const turns = nowButtonTurnsOf(CONV, msgs, aix, byMsg);
t("番の数は4（了承・押した・従業員の後の竹内さん・AIX の通だけ）", turns.length === 4);
t("番は全部の記録（fullTurnsOf）と同じ時刻で切れる＝#1682 の番と1つずつ合う",
  JSON.stringify(turns.map((x) => x.at)) === JSON.stringify(fullTurnsOf(msgs.map((m): FMsg => ({ ...m, text: null })), aix.map((a): FAix => ({ aix_type: a.aix_type, sent_at: a.sent_at, created_at: a.created_at }))).map((x) => x.at)));
const [t1, t2, t3, t4] = turns;
t("1番目: 手打ちの記録の文と前のお客様の文（伏せ済み）", t1.input.typed.length === 1 && t1.input.typed[0].text === ZEN && t1.customerContext === "（お客様の文・伏せ済み）" && t1.input.pressed === null && t1.conv8 === "c0ffee01");
t("2番目: 押した AIX（番の始めの1秒前から）＋手打ち・AIX の通の記録", t2.input.pressed?.aixType === "meeting_place" && t2.input.typed.length === 1 && t2.aixRefs.includes("aix:a1") && t2.typedRefs.includes("msg:m3"));
t("3番目: 従業員が先に返した並びの竹内さんの番・記録の無い手打ちは数えるだけ", t3.joined === "after_other" && t3.input.typed.length === 0 && t3.typedNoRec === 1);
t("4番目: 押下の記録が無い AIX の通は unknown＋記録の文", t4.input.pressed?.aixType === "unknown" && t4.input.pressed?.text === MEET);
t("番の印: 1番目は手打ち（エ でない）・2番目は ア・4番目は文から 待ち合わせ", readTurn(t1.input).label !== "ア" && readTurn(t2.input).label === "ア" && readTurn(t4.input).button === "meeting_place");
t("従業員の文は読まない（m4 の記録が無くても番に入らない）", !t3.typedRefs.length);

t("画像・動画・URL だけの通は読む文が無い", isMediaOnlyQuote("[画像]") && isMediaOnlyQuote("[画像] 間取り図") && isMediaOnlyQuote("https://example.com/a https://example.com/b") && isMediaOnlyQuote("") && !isMediaOnlyQuote(MEET) && !isMediaOnlyQuote("こちらです https://example.com/a"));
const recByRef = new Map(recs.map((r) => [r.origin_ref, r]));
const recImg = rec(6, "aix:a2", "pressed_aix", "[画像]");
recByRef.set(recImg.origin_ref, recImg);
t("押した番の AIX の文: 画像の通を外し、古い順に文だけ", JSON.stringify(pressedTextsOf({ aixRefs: ["aix:a2", "aix:a1", "msg:m6"] }, recByRef)) === JSON.stringify([MEET, MEET]) && pressedTextsOf({ aixRefs: ["aix:a2"] }, recByRef).length === 0);

t("突き合わせの鍵は時刻の書き方に依らない", turnKeyOf("c0ffee01", "2026-09-10T00:05:00.000Z") === turnKeyOf("c0ffee01", "2026-09-10T00:05:00+00:00"));

const prompt = pickPromptOf({ typed: [ZEN, "x".repeat(900)], customerContext: "伏せた文", candidates: [
  { key: "zenryoku_support", button: "全力サポート", picker: null, staffOnly: "探した結果", when: "条件に合う物件が無い時" },
  { key: "property_check_result/unavailable", button: "物件確認した（募集状況）", picker: "物件なかった", staffOnly: "募集終了", when: "確認の結果" },
] });
t("問い: 候補の鍵と reply が並ぶ", prompt.includes("- zenryoku_support:") && prompt.includes("- property_check_result/unavailable:") && prompt.includes(`- ${PICK_REPLY}:`));
t("問い: 長い文は 600字で切る・前のお客様の文は付いた時だけ", !prompt.includes("x".repeat(700)) && prompt.includes("伏せた文") && !pickPromptOf({ typed: [ACK], customerContext: null, candidates: [] }).includes("直前のお客様"));
t("決まりの文: JSON で答える・約束だけは reply", PICK_SYSTEM.includes("JSON") && PICK_SYSTEM.includes("約束だけ"));
const keys = ["zenryoku_support", "property_check_result/unavailable"];
t("答え: 候補の鍵と reply だけを採る", pickOf({ pick: "zenryoku_support" }, keys) === "zenryoku_support" && pickOf({ pick: " reply " }, keys) === PICK_REPLY);
t("答え: 候補に無い・形が違う・空は null", pickOf({ pick: "estimate_sheet" }, keys) === null && pickOf({ pick: 3 }, keys) === null && pickOf(null, keys) === null && pickOf({}, keys) === null);

// 同じ印をもう一度書かない比べ（jsonb は鍵の順を並べ替えて返す）
t("鍵の順に依らない JSON: 鍵の順だけ違う物は同じ・入れ子と配列の中も", stableJsonOf({ v: "now-button@1", label: "イ", turn: { key: "a", at: "x" }, alts: [1, { y: 1, x: 2 }] }) === stableJsonOf({ alts: [1, { x: 2, y: 1 }], turn: { at: "x", key: "a" }, label: "イ", v: "now-button@1" }));
t("鍵の順に依らない JSON: 値が違えば違う・配列の順は区別する・undefined の鍵は落とす・null と undefined は同じ",
  stableJsonOf({ label: "イ" }) !== stableJsonOf({ label: "ウ" }) && stableJsonOf([1, 2]) !== stableJsonOf([2, 1]) && stableJsonOf({ a: 1, b: undefined }) === stableJsonOf({ a: 1 }) && stableJsonOf(null) === stableJsonOf(undefined));

// 夜の答えのファイル（--llm の回が書き、--apply の回が読む）
const NOWMS = Date.parse("2026-12-26T14:30:00.000Z");
const PF = (o: Record<string, unknown>) => JSON.stringify({ at: "2026-12-26T13:30:00.000Z", version: "now-button@1", checkN: 40, checkAgree: 37, applied: true, picks: { "c0ffee01@1": "zenryoku_support", "c0ffee01@2": "reply" }, ...o });
t("答えのファイル: 同じ版・24時間以内・形が合えば読む", (() => { const f = parseLlmPicksFile(PF({}), "now-button@1", NOWMS); return !!f && f.applied && f.checkN === 40 && f.picks["c0ffee01@2"] === "reply"; })());
t("答えのファイル: 版が違う・古い・未来・形が崩れた・答えが文字でない時は使わない",
  parseLlmPicksFile(PF({ version: "now-button@0" }), "now-button@1", NOWMS) === null
  && parseLlmPicksFile(PF({ at: "2026-12-25T13:00:00.000Z" }), "now-button@1", NOWMS) === null
  && parseLlmPicksFile(PF({ at: "2026-12-26T16:00:00.000Z" }), "now-button@1", NOWMS) === null
  && parseLlmPicksFile("{崩れた", "now-button@1", NOWMS) === null && parseLlmPicksFile(null, "now-button@1", NOWMS) === null
  && parseLlmPicksFile(PF({ picks: { a: 3 } }), "now-button@1", NOWMS) === null && parseLlmPicksFile(PF({ picks: ["x"] }), "now-button@1", NOWMS) === null
  && parseLlmPicksFile(PF({ applied: "yes" }), "now-button@1", NOWMS) === null);
t("答えのファイルの読みは台本の側でも --llm の無い回だけ（--llm の回は書く・--no-llm-file で使わない）", (() => {
  const src = readFileSync(join(__dirname, "..", "..", "now-button-label.ts"), "utf8");
  return /if \(LLM && !sample\) \{\s*mkdirSync\(outDir/.test(src) && /else if \(!sample && !flag\("no-llm-file"\) && existsSync\(llmFile\)\)/.test(src) && /parseLlmPicksFile\(readFileSync\(llmFile, "utf8"\), NOW_BUTTON_VERSION, Date\.now\(\)\)/.test(src);
})());

console.log(`\n${n} passed, 0 failed`);
