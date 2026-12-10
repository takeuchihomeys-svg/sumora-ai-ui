// 読み違いの番から竹内さんの読みを取り出し判断の手本の形へ（root-cause-reconnect.ts・2026-12-10 作業員F）
// 実行: npx tsx app/lib/__tests__/root-cause-reconnect.test.ts
import { staffReadOf, moveLabel, reconnectRowOf, toJudgeExample, staffReadLabel } from "../root-cause-reconnect";
import { judgeExamplesBrainText } from "../brain-judge-examples";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

const PROMISE = "かしこまりました！！\n管理会社にエアコンの年式を確認させて頂きますので少々お待ちくださいませ！！";
const r1 = staffReadOf(PROMISE);
t("確認の約束を読む（受け止め→確認を約束した）", r1.accept && r1.mode === "promise" && !r1.viewing, r1);
t("次の一手の文を持つ", !!r1.nextText && r1.nextText.includes("確認"), r1.nextText);
const VIEW = "ありがとうございます！！\n家賃は管理費込みで7.2万円となります！！\nよろしければ今週末に内覧いかがでしょうか？";
const r2 = staffReadOf(VIEW);
t("答えて内覧へ進めた", r2.mode === "answer" && r2.viewing, r2);
t("書き方: 内覧へ進めた の語", staffReadLabel(r2).includes("内覧へ進めた"), staffReadLabel(r2));
t("方向なしの書き方", moveLabel(null) === "方向なし");

const base = { conv: "54f412ce-aaaa-bbbb", at: "2026-12-10T08:27:00Z", customer: "エアコンは何年製ですか？", brainDir: "エアコンの年式を資料から答える", sent: PROMISE, writer: "takeuchi" as const };
const row = reconnectRowOf({ ...base, scene: "question", verdicts: [{ layer: "read", key: "read:promise_vs_answer", part: "next" }] });
t("読み違いの番 → 行（頭8字・layer read）", !!row && row.conv === "54f412ce" && row.layer === "read" && row.part === "next" && row.key === "read:promise_vs_answer", row);
t("行の brain はブレインの方向の手・actual は竹内さんの読み", !!row && row.brain.includes("その場で答えた") && row.actual.includes("確認を約束した"), row);
t("守り: 読み違いが無い番は作らない", reconnectRowOf({ ...base, scene: "question", verdicts: [{ layer: "gen", key: "gen:dropped_next", part: "next" }] }) === null);
for (const sc of ["ack", "considering", "other"] as const) t(`守り: 手本の外の場面 ${sc} は作らない（線は試験で決める）`, reconnectRowOf({ ...base, scene: sc, verdicts: [{ layer: "read", key: "k", part: "next" }] }) === null);
t("守り: お客様の文・送った文が空なら作らない", reconnectRowOf({ ...base, customer: " ", scene: "question", verdicts: [{ layer: "read", key: "k", part: "next" }] }) === null && reconnectRowOf({ ...base, sent: "", scene: "question", verdicts: [{ layer: "read", key: "k", part: "next" }] }) === null);

const ex = toJudgeExample(row!, ["abc"]);
t("手本の形: 場面・理由・書いた人・指紋", ex.scene === "question" && ex.reason === "read:promise_vs_answer" && ex.writer === "takeuchi" && ex.fp?.[0] === "abc" && ex.state.includes("読み違い"), ex);
const txt = judgeExamplesBrainText([ex]);
t("手本の材料の文に乗る（AI の判断 → 竹内さんの実際の一手）", txt.includes("返信（その場で答えた）") && txt.includes("確認を約束した"), txt);
console.log(`root-cause-reconnect: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
