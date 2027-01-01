// scripts/lib/__tests__/owner-answer-flow.test.ts — 答えたのに動かない台帳の行（KB 79dca53b・4b0a6d3c ③・台帳 #1888）
// 実行: npx tsx scripts/lib/__tests__/owner-answer-flow.test.ts
import assert from "node:assert/strict";
import { answerMoveVerdict, blockerQuestionPairs, ledgerIdsOfRef, latestStampOf, movedAfterAnswer, staleBlockerVerdict, staleQuestionBlockers, stampNotesOf, type AnswerItemFact } from "../owner-answer-flow";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const jst = (s: string) => new Date(Date.parse(`2026-${s.replace(" ", "T")}:00+09:00`)).toISOString(); // "12-26 20:03"
const NOW = Date.parse("2026-12-26T20:20:00+09:00");
const F = (q8: string, ans: string, id: number, stage: string, owner: string, prog: string | null, o: { stamp?: string; pillar?: boolean } = {}): AnswerItemFact =>
  ({ q8, answeredAt: jst(ans), item: { id, stage, owner, progressAt: prog ? jst(prog) : null, lastStampAt: o.stamp ? jst(o.stamp) : null, pillar: !!o.pillar } });

// 12/26 20:33 の本番（確認事項 answered 7日 × 台帳の行・書き込みの印は仕分けの道具の印を数えない新しい読みで）
//   20:20 に作った最初の形は仕分けの印（柱の外から柱の子へ 12/26 16:38 等）まで動いたに数え、本番では「15本は動いた」と全部緑だった（規則6）
const REAL: AnswerItemFact[] = [
  F("d9c1b1f7", "12-26 20:03", 1771, "todo", "作業員W1", "12-26 20:03", { stamp: "12-26 20:03" }),
  F("0fc5b997", "12-26 15:58", 1834, "built_off", "作業員W2", "12-26 16:24", { stamp: "12-26 16:23" }),
  F("72a522ea", "12-26 14:28", 1445, "built_off", "作業員W2", "12-26 15:47", { stamp: "12-26 15:47" }),
  F("461b7e11", "12-26 13:36", 1445, "built_off", "作業員W2", "12-26 15:47", { stamp: "12-26 15:47" }),
  F("d596a38e", "12-26 13:09", 1445, "built_off", "作業員W2", "12-26 15:47", { stamp: "12-26 15:47" }),
  F("7d1452f0", "12-26 12:39", 1445, "built_off", "作業員W2", "12-26 15:47", { stamp: "12-26 15:47" }),
  F("733accb8", "12-26 11:06", 1679, "todo", "作業員W1", null, { stamp: "12-26 15:28" }),
  F("b318d2e7", "12-26 01:19", 1783, "building", "統括役", null, { stamp: "12-26 10:35", pillar: true }),
  F("60e6cd36", "12-26 00:09", 1764, "built_off", "作業員W2", "12-26 16:48", { stamp: "12-26 16:48" }),
  F("c5f970e4", "12-25 23:54", 1758, "waiting_owner", "統括役", null, { stamp: "12-25 23:44" }), // 答えの後は 1人1つ・仕分け・並べの印だけ
  F("474e633d", "12-25 19:04", 1727, "todo", "作業員W1", "12-25 10:35", { stamp: "12-25 22:38" }), // 【12/25 22:38 W1】今夜の鎖
  F("db2a1233", "12-25 10:04", 1723, "building", "統括役", null, { stamp: "12-25 09:42" }), // 答えの後は 16:38 の仕分けだけ
  F("bf1b37b0", "12-25 08:36", 1720, "todo", "作業員W2", null, { stamp: "12-25 10:46" }), // 12/26 01:01 の 1人1つで todo へ は数えない
  F("c50cc1d3", "12-24 17:24", 1630, "on", "作業員W1", "12-26 15:28", { stamp: "12-26 15:28" }),
  F("62345345", "12-24 15:55", 1630, "on", "作業員W1", "12-26 15:28", { stamp: "12-26 15:28" }),
  F("95dac0f2", "12-24 15:45", 1613, "todo", "統括役", "12-24 22:10", { stamp: "12-24 18:00" }), // 12/26 18:21 の「並びを1つ下げた」は数えない
  F("e4c210fa", "12-24 13:02", 1463, "waiting_owner", "統括役", null), // 印は 12/26 16:38 の仕分けだけ
  F("1d713971", "12-24 12:50", 1522, "dropped", "作業員W2", "12-24 09:42"),
  F("e26b511a", "12-24 12:40", 1491, "waiting_owner", "作業員W1", null),
  F("75e07b09", "12-23 19:31", 1464, "built_off", "統括役", "12-23 19:43", { stamp: "12-25 09:33" }),
];
const NOW_REAL = Date.parse("2026-12-26T20:33:00+09:00");

t("12/26 20:33 の本番: 答えたのに24時間を過ぎて動いていない行は3本（うち答え待ちのまま2）・柱の入れ物は見ない", () => {
  const v = answerMoveVerdict(REAL, NOW_REAL);
  assert.equal(v.state, "bad");
  assert.equal(v.stall, "owner_stalled");
  assert.equal(v.why, "竹内さんが答えたのに24時間を過ぎても動いていない行 3（うち答えが出たのに答え待ちのまま 2）: #1491 作業員W1 waiting_owner・12/24 12:40 の答え（e26b511a）から55時間／#1463 統括役 waiting_owner・12/24 13:02 の答え（e4c210fa）から55時間／#1723 統括役 building・12/25 10:04 の答え（db2a1233）から34時間・答えから24時間以内でまだ動いていない 1");
  for (const id of [1771, 1834, 1445, 1764, 1630, 1613, 1522, 1464, 1783, 1720, 1727, 1679]) assert.ok(!v.why.includes(`#${id} `), `${id} は動いた／柱: ${v.why}`);
});

// 実物の next_step（12/26 20:30 に読んだ・本文はそのまま・お客様の名は無い）
const N1463 = "竹内さんに聞く（推奨: vercel.json から外す＝動いたことが無い・動かすと試験なしの仮説の行が返信の RAG の材料 ai_reply_knowledge に入る・cron の枠 99/100 が1つ空く）。答えが来たら外す／GET を足して夜の試験の後に動かす\n[12/26 16:38 統括役] 柱の外から柱 #1778 の子へ（scripts/pillar-intake.ts・#1837・KB e237c114）";
const N1727 = "【12/25 12時 W1】214f0e43c（bf5c1f375 の上・push なし・tsc は統括役）: (d) の答えどおり\n[12/25 12:06 統括役] 214f0e43c を tmp-merge-1225m に合流し tsc に積んだ\n\n【12/25 15:11 作業員W1】8a46d63e1（695919781 の上・合流と tsc は統括役）\n【12/25 22:38 W1】今夜の鎖（手順 1・6・7・rc=0・LLM 0）: aix-miss-layers --write で quality_daily aix_flip:* 6行\n[12/26 01:11 W1] 【1人1つの片付け】ここまで済み: 214f0e43c（AIX の外れを層 H1〜H8 で数える）。続きはここから: 根本の窓を全部の記録に広げる\n[12/26 18:03 作業の前に読む決まり（RAG・#1881 ③）] ★P0 75e7121d 根本的に考えて強化する: 質が上がらない時は上辺を1つずつ直さず、届";
const N1720 = "[12/26 01:01 作業員W2・1人1つで todo へ（KB 8a553342）] ここまで済み: 39d9600f0（判断書 v1・記録だけ）｜続きはここから: (b) 過去の事例の表＋#1724\n[12/25 08:25 統括役] W2 に渡した（順番: 物件検索の割り込みの次）。 [12/25 10:46 統括役] 本番へ push 6ca1fb62f（Vercel READY・本番のエラー 0・係3本を起動し直した）。";
const N1758 = "[12/26 00:44 統括役・1人1つ] 中身を絶対リストの柱に分けた（① 作ったのに off の決め → 柱3 #1778）。続きは柱で行う。\n[12/26 16:38 統括役] 柱の外から柱 #1777 の子へ（scripts/pillar-intake.ts・#1837・KB e237c114）\n[12/26 17:47 統括役・#1881 ①] 並べ: 後でよい（中身は柱1〜6 の行に分けた）";

t("仕分けの道具の印は動きに数えない（実物の next_step）・作業員の【】の形は数える", () => {
  // #1463: 印は 16:38 の「柱の外から柱の子へ」だけ＝動いていない
  const a = stampNotesOf(N1463, NOW_REAL);
  assert.equal(a.length, 1); assert.equal(a[0].bookkeeping, true);
  assert.equal(latestStampOf(N1463, NOW_REAL), null);
  // #1727: 【12時】【15:11】【22:38】の W1 の書き込みは数える・01:11 の 1人1つの片付けと 18:03 の読む決まりの添付は数えない
  const b = stampNotesOf(N1727, NOW_REAL);
  assert.deepEqual(b.map((n) => n.bookkeeping), [false, false, false, false, true, true]);
  assert.equal(new Date(b[0].atMs).toISOString(), jst("12-25 12:00"));
  assert.equal(latestStampOf(N1727, NOW_REAL), jst("12-25 22:38"));
  assert.equal(latestStampOf("【12/25 11時半 W1】着手", NOW_REAL), jst("12-25 11:30"));
  // #1720: 01:01 の「1人1つで todo へ」は名札で数えない・行の中ほどの [12/25 10:46 …] は数える
  assert.equal(latestStampOf(N1720, NOW_REAL), jst("12-25 10:46"));
  // #1758: 1人1つ・仕分け・並べの3つとも数えない
  assert.deepEqual(stampNotesOf(N1758, NOW_REAL).map((n) => n.bookkeeping), [true, true, true]);
  assert.equal(latestStampOf(N1758, NOW_REAL), null);
  // 束への届き・並びを下げた も数えない／決めを結んだ書き込みは数える
  assert.equal(latestStampOf("[12/26 16:40 統括役] 同じ型が届いた: #1801・#1802（自動の入口・#1837）", NOW_REAL), null);
  assert.equal(latestStampOf("[12/26 18:21 統括役] #1882（試験と第2の竹内の輪）を柱7 の今にしたので並びを1つ下げた", NOW_REAL), null);
  assert.equal(latestStampOf("[12/26 15:28 統括役] 竹内さんの決め 143b8fae（12/26 11:07）を結んだ: 公平な比べの結果が出るまで off", NOW_REAL), jst("12-26 15:28"));
});

t("動いた＝閉じた段・答えの後の進みの時刻・答えの後の書き込みの印（前の印は動いていない）", () => {
  assert.equal(movedAfterAnswer(F("a", "12-25 10:00", 1, "done", "x", null)), true);
  assert.equal(movedAfterAnswer(F("a", "12-25 10:00", 1, "todo", "x", "12-25 10:00")), true);
  assert.equal(movedAfterAnswer(F("a", "12-25 10:00", 1, "todo", "x", null, { stamp: "12-25 11:00" })), true);
  assert.equal(movedAfterAnswer(F("a", "12-25 10:00", 1, "todo", "x", "12-25 09:59", { stamp: "12-25 09:00" })), false);
  assert.equal(movedAfterAnswer(F("a", "12-25 10:00", 1, "waiting_owner", "x", null)), false);
});

t("同じ行に答えが何本もある時は一番新しい答えで見る・全部動けば緑・無ければ緑・読めなければ ？", () => {
  const two = [F("old", "12-24 10:00", 9, "todo", "x", "12-25 09:00"), F("new", "12-25 10:00", 9, "todo", "x", "12-25 09:00")];
  const v = answerMoveVerdict(two, NOW);
  assert.equal(v.state, "bad"); assert.ok(v.why.includes("（new）"), v.why);
  const okv = answerMoveVerdict(REAL.filter((f) => ![1491, 1463, 1723].includes(f.item.id)), NOW_REAL);
  assert.equal(okv.state, "ok", okv.why); assert.ok(okv.why.includes("（答えから24時間以内でまだ動いていない 1）"), okv.why);
  assert.equal(answerMoveVerdict([], NOW).state, "ok");
  assert.equal(answerMoveVerdict([F("p", "12-20 10:00", 1783, "building", "統括役", null, { pillar: true })], NOW).state, "ok");
  assert.equal(answerMoveVerdict(null, NOW).state, "unknown");
});

t("source_ref から台帳の行（# の後・数字だけ）・書き込みの印の一番新しい時刻", () => {
  assert.deepEqual(ledgerIdsOfRef("台帳 #1771（作業員W1・柱6）・KB f79e159e"), [1771]);
  assert.deepEqual(ledgerIdsOfRef("work_items#1727 W1 214f0e43c・F/G の数"), [1727]);
  assert.deepEqual(ledgerIdsOfRef("work_items #1723（7,313,479,675）"), [1723]);
  assert.deepEqual(ledgerIdsOfRef("1630"), [1630]);
  assert.deepEqual(ledgerIdsOfRef("会話 12/26 0時・#1764"), [1764]);
  assert.deepEqual(ledgerIdsOfRef("KB e1c8efb2・app/lib/viewing-add-sent.ts"), []);
  assert.deepEqual(ledgerIdsOfRef(null), []);
  assert.equal(latestStampOf("[12/25 08:25 統括役] a\n[12/26 19:37 統括役] b\n[12/24 22:10 W2] c", NOW), jst("12-26 19:37"));
  assert.equal(latestStampOf("印なし", NOW), null);
  // 1月に読む 12月の印は前の年
  assert.equal(latestStampOf("[12/30 10:00 統括役] x", Date.parse("2027-01-03T12:00:00+09:00")), new Date(Date.parse("2026-12-30T10:00:00+09:00")).toISOString());
});

// 2027-01-02 統括役（#2026）: 答え待ちの行の blocker が答えの出た問いの頭8字を書いている組（問いの source_ref は親 #1899 だけ）
t("#2026 の実物: blocker の問いの頭8字で待っていた行を拾い、答えから24時間を過ぎて動いていなければ赤（答え待ちのまま）", () => {
  const rows = [
    { id: 2026, stage: "waiting_owner", blocker: "#1899 と同じ: 竹内さんの実機の確かめ（拡張 2.8.391）と問い 6c91bf92 の答え" },
    { id: 2003, stage: "testing", blocker: "待ち: 01/01 08:00 問い 6c91bf92 の後" }, // 答え待ちでない段は見ない
    { id: 744, stage: "waiting_owner", blocker: null }, // blocker が空
    { id: 31, stage: "waiting_owner", blocker: "問い a6c91bf92 の答え" }, // 16進の途中の一致は拾わない
  ];
  const pairs = blockerQuestionPairs(rows, ["6c91bf92", "cb706a20", "not-hex!"]);
  assert.deepEqual(pairs, [{ q8: "6c91bf92", item: 2026 }]);
  assert.deepEqual(blockerQuestionPairs(rows, []), []);
  const now = Date.parse("2027-01-02T04:30:00+09:00");
  const fact: AnswerItemFact = { q8: "6c91bf92", answeredAt: new Date(Date.parse("2026-12-30T19:30:00+09:00")).toISOString(),
    item: { id: 2026, stage: "waiting_owner", owner: "統括役", progressAt: new Date(Date.parse("2026-12-30T00:54:00+09:00")).toISOString(), lastStampAt: new Date(Date.parse("2026-12-30T00:54:00+09:00")).toISOString(), pillar: false } };
  const v = answerMoveVerdict([fact], now);
  assert.equal(v.state, "bad");
  assert.match(v.why, /うち答えが出たのに答え待ちのまま 1/);
  assert.match(v.why, /#2026 統括役 waiting_owner・12\/30 19:30 の答え（6c91bf92）から/);
});
t("blocker の問いの頭8字: 大文字も同じに見る・同じ行に2つの問いがあれば2組・next_step は渡さない作り（古い一節で拾わない）", () => {
  const rows = [{ id: 1899, stage: "waiting_owner", blocker: "問い 6C91BF92 と cb706a20 の答え" }];
  assert.deepEqual(blockerQuestionPairs(rows, ["6c91bf92", "cb706a20"]), [{ q8: "6c91bf92", item: 1899 }, { q8: "cb706a20", item: 1899 }]);
  // 型に next_step の欄が無い＝読めない（#2264 と同じ教え・古い一節の問いの id で拾わない）
  const withNext = [{ id: 5, stage: "waiting_owner", blocker: "実機の確かめ", next_step: "[12/20 10:00] 問い 6c91bf92 の答え待ち" }];
  assert.deepEqual(blockerQuestionPairs(withNext, ["6c91bf92"]), []);
});

// 2027-01-02 統括役（#2026 の続き）: 段を問わず、blocker が答えの出た（か閉じた）問いだけを待ったままの行（01/02 04時台の本番の実物の形・id だけ）
t("古い blocker: 答え済み・閉じた問いだけを待つ行は赤／開いた問いも書けば数えない／答えから24時間以内は待つ／閉じた段は見ない／確認事項に無い8字は数えない", () => {
  const now = Date.parse("2027-01-02T04:40:00+09:00");
  const iso = (s: string) => new Date(Date.parse(s)).toISOString();
  const qs = [
    { q8: "e78ef770", status: "answered", answeredAt: iso("2026-12-28T00:41:00+09:00") },
    { q8: "75e07b09", status: "answered", answeredAt: iso("2026-12-23T19:31:00+09:00") },
    { q8: "72a522ea", status: "answered", answeredAt: iso("2026-12-26T14:28:00+09:00") },
    { q8: "8b4c7260", status: "answered", answeredAt: iso("2026-12-28T14:16:00+09:00") },
    { q8: "41210539", status: "open", answeredAt: null },
    { q8: "524d96f7", status: "obsolete", answeredAt: null },
    { q8: "aaaa0001", status: "answered", answeredAt: iso("2027-01-02T01:00:00+09:00") }, // 答えから4時間＝まだ待つ
  ];
  const rows = [
    { id: 7, stage: "todo", owner: "作業員W1", blocker: "確認事項 e78ef770 で竹内さんに確認する（KB e5927f92）: 棚卸しの done は…" }, // 赤（KB の id8 e5927f92 は確認事項に無い＝数えない）
    { id: 1445, stage: "built_off", owner: "作業員W2", blocker: "竹内さんの答え待ち: owner_questions 8b4c7260（DDL）・72a522ea（どれも 12/23 open）" }, // 赤（2問とも答え済み）
    { id: 1464, stage: "built_off", owner: "統括役", blocker: "竹内さんの答え待ち: owner_questions 75e07b09（dedupe …・見張り 25581）" }, // 赤
    { id: 973, stage: "waiting_owner", owner: "統括役", blocker: "待っていた問い 524d96f7 は obsolete" }, // 赤（閉じた問い・時刻なし＝古い）
    { id: 2254, stage: "testing", owner: "統括役", blocker: "問い 41210539 と e78ef770 の答え" }, // 開いた問いも書く＝待ちは続く
    { id: 2300, stage: "todo", owner: "統括役", blocker: "問い aaaa0001 の答えを移す" }, // 答えから24時間以内
    { id: 1899, stage: "done", owner: "統括役", blocker: "問い e78ef770" }, // 閉じた段
    { id: 2168, stage: "testing", owner: "作業員W1", blocker: "待ち: 01/02 14:00 ③ の off/on の対（e37389a68 の上）" }, // 問いの id が無い（コミットの字は9字・確認事項に無い）
  ];
  const got = staleQuestionBlockers(rows, qs, now);
  assert.deepEqual(got.map((r) => r.id), [7, 973, 1445, 1464]);
  assert.deepEqual(got.find((r) => r.id === 1445)?.q8s, ["8b4c7260", "72a522ea"]);
  const v = staleBlockerVerdict({ rows: got });
  assert.equal(v.state, "bad");
  assert.match(v.why, /待ったままの行 4: #7 todo（e78ef770）・#973 waiting_owner（524d96f7）・#1445 built_off（8b4c7260・72a522ea）・#1464 built_off（75e07b09）/);
  assert.equal(staleBlockerVerdict({ rows: [] }).state, "ok");
  assert.equal(staleBlockerVerdict(null).state, "unknown");
});

console.log(`owner-answer-flow ok ${ok}`);
