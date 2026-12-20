// npx tsx app/lib/__tests__/time-words-ledger.test.ts
// 2026-12-10 作業員L2: 時の言葉の発言日（PROMPT_TIME_WORDS_LEDGER）。aya ae321772 の型（9/23「年明けに連絡します」→ 12/10 に「年明けにご連絡ありがとうございます」）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildTimeWordsLedger, nowFloorLine, timeWordsLedgerOn, TIME_WORD_RE } from "../time-words-ledger";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const NOW = Date.parse("2026-12-10T17:05:00+09:00"); // 木曜

// 1. aya の型: 78日前のお客様の「年明け」が、日付・何日前・今日つきで出る
const aya = buildTimeWordsLedger([
  { sender: "customer", text: "ありがとうございます。また年明けに連絡します", createdAt: "2026-09-23T20:10:00+09:00" },
  { sender: "staff", text: "承知致しました！！", createdAt: "2026-09-23T20:30:00+09:00" },
  { sender: "customer", text: "お世話になります", createdAt: "2026-12-10T16:50:00+09:00" },
], NOW);
ok(aya.includes("9/23（水）・78日前 お客様「ありがとうございます。また年明けに連絡します」"), `aya の行: ${aya}`);
ok(aya.includes("今日は 12/10（木）"), "今日の日付");
ok(aya.includes("まだ年明け前"), "決まりの1行");
ok(!aya.includes("お世話になります"), "時の言葉の無い今日の発言は出ない");

// 2. 今日の発言は並べない（時刻の段が受け持つ）・時の言葉が無ければ ""
ok(buildTimeWordsLedger([{ sender: "customer", text: "明日内覧できますか", createdAt: "2026-12-10T09:00:00+09:00" }], NOW) === "", "今日の発言は出ない");
ok(buildTimeWordsLedger([{ sender: "customer", text: "よろしくお願いします", createdAt: "2026-12-01T09:00:00+09:00" }], NOW) === "", "時の言葉が無い");
ok(buildTimeWordsLedger([], NOW) === "", "空");
ok(buildTimeWordsLedger([{ sender: "customer", text: "来月入居したい", createdAt: null }], NOW) === "", "日時が無い行は出さない");
ok(buildTimeWordsLedger([{ sender: "customer", text: "[画像]", createdAt: "2026-12-01T09:00:00+09:00" }], NOW) === "", "画像だけ");

// 3. こちらの発言・新しい順・max
const many = buildTimeWordsLedger([1, 2, 3, 4, 5, 6, 7, 8].map((d) => ({ sender: d % 2 ? "staff" : "customer", text: `${d}日の件、明日ご連絡致します`, createdAt: `2026-12-0${d}T10:00:00+09:00` })), NOW, { max: 3 });
ok((many.match(/^・/gm) ?? []).length === 3, "max 3");
ok(many.indexOf("12/8") < many.indexOf("12/7") && many.indexOf("12/7") < many.indexOf("12/6"), "新しい順");
ok(many.includes("こちら「7日の件"), "こちらの発言は「こちら」");

// 4. 長い文は語の前後だけ
const long = buildTimeWordsLedger([{ sender: "customer", text: "あ".repeat(80) + "来月中旬" + "い".repeat(80), createdAt: "2026-11-01T10:00:00+09:00" }], NOW);
ok(long.includes("…") && long.includes("来月中旬") && long.length < 400, "切り出し");

// 5. 語の網（季節・月・連絡の約束）
for (const w of ["年明けに", "3月から", "春頃", "落ち着いたら", "また連絡します", "改めてご連絡", "週明け", "GW"]) ok(TIME_WORD_RE.test(w), `網: ${w}`);
for (const w of ["よろしくお願いします", "家賃7万円以内"]) ok(!TIME_WORD_RE.test(w), `網に当たらない: ${w}`);

// 6. 【現在時刻】の1行
ok(nowFloorLine(NOW) === "【現在時刻】2026/12/10（木）17:05 JST", nowFloorLine(NOW));

// 7. スイッチ（既定 off・env =on）
ok(!timeWordsLedgerOn({}), "既定 off");
ok(timeWordsLedgerOn({ PROMPT_TIME_WORDS_LEDGER: "on" }), "on");

// 8. つなぎの見張り（同じ関数が4つの呼び出しに入っていること・スイッチの表に名前）
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
ok(read("app/api/generate-reply/route.ts").includes("conversationClockNote + timeWordsLedgerNote"), "生成");
ok(read("app/api/aix/action/route.ts").includes("aixClockNote + aixTimeWordsLedger"), "AIX の文");
ok(read("app/api/polish-draft/route.ts").includes("${timeFloorNote}`"), "整形");
ok(read("app/api/enhance-reply/route.ts").includes("${stateNote}${timeFloorNote}"), "強化");
ok(/const day = timeWordsLedgerOn\(\)/.test(read("app/lib/final-check.ts")), "最終チェックの履歴の行に日付");
ok(read("app/lib/switch-stage.ts").includes('{ name: "PROMPT_TIME_WORDS_LEDGER", defaultStage: { kind: "off" } }'), "段の表");

console.log(`time-words-ledger: ${n} OK`);
