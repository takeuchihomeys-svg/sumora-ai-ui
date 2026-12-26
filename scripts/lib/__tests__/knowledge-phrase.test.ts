// scripts/lib/__tests__/knowledge-phrase.test.ts — 句の出所の「書き手」をその番に入ったナレッジで分ける（#1833 ①「どのナレッジ id」）の構造の試験（作り物の文だけ）
//   見る物: 句の語が phrase-source と同じか・言い分の向き（付ける／付けない／両方）・束の選び（一番新しい時刻・窓・切れたかもしれない）・
//   番の束ね（書いたナレッジが入った番／入っていない番・書き手の AI だけ・向きの内訳・id ごと）・悪い入力・自己点検・出力が ASCII で本文を持ち出さない
import assert from "node:assert/strict";
import {
  BATCH_LOOKBACK_MS, K_PHRASE_IDS, MENTION_RE, aggregateKnowledge, batchWindowOf, knowledgeMetricRows, knowledgePhraseLine, knowledgeSummaryLine,
  latestBatchOf, mentionsOf, selfCheckKnowledge, topKnowledgeIds, topKnowledgeItems, type KnowledgeTurnIn,
} from "../knowledge-phrase";
import { PHRASES, PHRASE_IDS, phraseSourceOf, type TurnPhraseReport } from "../phrase-source";

let ok = 0;
function t(name: string, fn: () => void): void { fn(); ok++; console.log(`ok ${ok} - ${name}`); }
const asciiOnly = (x: unknown) => /^[\x20-\x7e]*$/.test(JSON.stringify(x));

const NAME = "テストさん";
const NANI = "何卒よろしくお願い致します！！";
const BODY = "梅田周辺でお部屋お探しさせて頂きます！！";
const K1 = "11111111-1111-4111-8111-111111111111";
const K2 = "22222222-2222-4222-8222-222222222222";
const K3 = "33333333-3333-4333-8333-333333333333";
const K4 = "44444444-4444-4444-8444-444444444444";
const POS_NANI = "締めは「何卒よろしくお願い致します！！」で終える";
const NEG_NANI = "締めに何卒は付けない";
const PLAIN = "物件の空きは管理会社に確かめてから伝える";

/** 書き手の素の文＝下書き（出口は何もしていない）の番の報告 */
const rep = (draft: string, sent: string): TurnPhraseReport => phraseSourceOf({ draft, sent, rawGen: [draft], exitEdits: [] });

t("句の辞書: 開口語の絵文字だけ除いて phrase-source と同じ並び", () => {
  assert.deepEqual([...K_PHRASE_IDS], PHRASE_IDS.filter((id) => id !== "op_emoji"));
  for (const id of K_PHRASE_IDS) assert.ok(MENTION_RE[id] instanceof RegExp, id);
});

t("句の語: 開口語以外は phrase-source の PHRASES と同じ答え（作り物の文 19本）", () => {
  const samples = [NANI, "全力でサポートさせて頂きます", "全力で頑張ります", "お気軽にご連絡ください", "ごゆっくりご検討ください", "ご査収ください",
    "お待ちしております", "一度失礼致します", "一度失礼いたします", "ございます", "ありがとうございます", "申し訳ございません", "おはようございます",
    "😊", "🌟物件名⭐", "普通の文", "宜しくお願い致します", "全力でお部屋探し", "ご連絡をお待ちしております😌"];
  for (const p of PHRASES) {
    if (p.id.startsWith("op_")) continue;
    const id = p.id as Exclude<typeof p.id, "op_emoji" | "op_kashikomari" | "op_hai" | "op_thanks" | "op_apology">;
    for (const s of samples) assert.equal(MENTION_RE[id].test(s.normalize("NFKC")), p.text(s), `${id}: ${s}`);
  }
});

t("開口語の語: 位置でなく語の有無（かしこまりました・承知・了解・承りました／はいは鉤括弧か行の頭だけ）", () => {
  for (const s of ["「かしこまりました」と受ける", "承知しましたで始める", "了解致しました", "承りました"]) assert.ok(mentionsOf(s).op_kashikomari, s);
  assert.equal(mentionsOf("かしこまって話す").op_kashikomari, undefined);
  assert.equal(mentionsOf("「はい」で受ける").op_hai, "pos");
  assert.equal(mentionsOf("最初の行\nはい！で始める").op_hai, "pos");
  assert.equal(mentionsOf("鍵がはいります").op_hai, undefined);
  assert.equal(mentionsOf("ありがとうございますで始める").op_thanks, "pos");
  assert.equal(mentionsOf("お待たせ致しましたで始める").op_apology, "pos");
});

t("言い分の向き: 付ける pos／付けない neg／両方 mix（後ろの打ち消し・前の NG）", () => {
  assert.equal(mentionsOf(POS_NANI).nanisotsu, "pos");
  assert.equal(mentionsOf(NEG_NANI).nanisotsu, "neg");
  assert.equal(mentionsOf("NG: 何卒よろしくお願い致します").nanisotsu, "neg");
  assert.equal(mentionsOf("「かしこまりました」ではなく「はい」で受ける").op_kashikomari, "neg");
  assert.equal(mentionsOf("「かしこまりました」ではなく「はい」で受ける").op_hai, "pos");
  assert.equal(mentionsOf("「かしこまりました」と返す。承知しましたは使わない").op_kashikomari, "mix");
  assert.equal(mentionsOf("ご査収くださいと添える。").gosashu, "pos");
  // 12/26 の目の点検で付けない側に数えていた形（受け止めの「止め」・問題ないの「ない」）は付ける側
  assert.equal(mentionsOf("即座に「かしこまりました」で受け止め、次の提案へ進む").op_kashikomari, "pos");
  assert.equal(mentionsOf("心情を受け止める言葉(「かしこまりました」など)を優先し、『問題ない』と伝える").op_kashikomari, "pos");
  assert.equal(mentionsOf("「かしこまりました」は避けること").op_kashikomari, "neg");
  assert.equal(mentionsOf("お気軽にの一文は書きません").okigaru, "neg");
  // 鉤括弧の後の「ではなく」（中の「!!」で文を切らない）・「で始めず」・前の NG 構成（後ろに OK があれば付ける側）
  assert.equal(mentionsOf("「お待ち合わせで何卒よろしくお願い致します!!」ではなく、承諾を仰ぐ形にする").nanisotsu, "neg");
  assert.equal(mentionsOf("締めは「当日は何卒よろしくお願いします」ではなく「明日は何卒よろしくお願いします!」と書く").nanisotsu, "mix");
  assert.equal(mentionsOf("事務的な確認文(「かしこまりました」「ご案内させて頂きます」)で始めず、宛名で呼びかける").op_kashikomari, "neg");
  assert.equal(mentionsOf("NG構成:[承認]かしこまりました→[確認]時刻を復唱").op_kashikomari, "neg");
  assert.equal(mentionsOf("NG構成:[承認]のみ→OK構成:[承認(かしこまりました)]+[次アクション]").op_kashikomari, "pos");
  assert.equal(mentionsOf("NG構成:[承認]のみ。〇〇さんには「かしこまりました」で受ける").op_kashikomari, "pos");
  // 読点の後の別の事の打ち消しは効かない／句を指し直す「その文を削除」は効く
  assert.equal(mentionsOf("「かしこまりました!!」で受け止めた後、他社への言及は避け、条件を復唱する").op_kashikomari, "pos");
  assert.equal(mentionsOf("AIは「いつでもお気軽にご相談ください」と書いたが、スタッフはその文を削除した").okigaru, "neg");
  // 打ち消しは同じ文の中だけ（次の文の「ない」は効かない）
  assert.equal(mentionsOf("何卒よろしくで締める。空きが無い時は伝えない").nanisotsu, "pos");
  // 本文が無い・文字列でない
  assert.deepEqual(mentionsOf(""), {});
  assert.deepEqual(mentionsOf(null), {});
  assert.deepEqual(mentionsOf(42), {});
  assert.deepEqual(mentionsOf(PLAIN), {});
});

t("束を探す窓: 1つ前の控えの行より後・その番まで・最大24時間（悪い時刻）", () => {
  const at = Date.parse("2026-12-20T10:00:00Z");
  assert.deepEqual(batchWindowOf(null, at), { lo: at - BATCH_LOOKBACK_MS, hi: at });
  assert.deepEqual(batchWindowOf(at - 3_600_000, at), { lo: at - 3_600_000, hi: at });
  assert.deepEqual(batchWindowOf(at - 10 * 86_400_000, at), { lo: at - BATCH_LOOKBACK_MS, hi: at });
  // 前の行がその番より後（並びの崩れ）は使わない
  assert.deepEqual(batchWindowOf(at + 1000, at), { lo: at - BATCH_LOOKBACK_MS, hi: at });
  assert.equal(batchWindowOf(null, Number.NaN), null);
});

t("束の選び: 一番新しい時刻（3秒以内は同じ束）・窓の外は見ない・同じ id は1つ・悪い行は数だけ", () => {
  const t1 = "2026-12-20T09:00:00.000+00:00", t2 = "2026-12-20T09:30:00.000+00:00", t2b = "2026-12-20T09:30:01.500+00:00", t3 = "2026-12-20T11:00:00.000+00:00";
  const rows = [
    { knowledge_id: K1, applied_at: t1 }, { knowledge_id: K3, applied_at: t2b }, { knowledge_id: K2, applied_at: t2 }, { knowledge_id: K2.toUpperCase(), applied_at: t2 },
    { knowledge_id: "not-a-uuid", applied_at: t2 }, { knowledge_id: K4, applied_at: "いつか" }, { knowledge_id: K4, applied_at: t3 },
  ];
  const b = latestBatchOf(rows, { lo: Date.parse(t1) - 1, hi: Date.parse("2026-12-20T10:00:00Z") });
  assert.deepEqual(b.ids, [K2, K3]);
  assert.equal(b.at, Date.parse(t2b));
  assert.equal(b.stamps, 2);
  assert.equal(b.bad, 2);
  assert.equal(b.maybeCut, false);
  // lo はその時刻を含まない（前の番の控えの時刻ちょうどの束は前の番の物）
  assert.deepEqual(latestBatchOf([{ knowledge_id: K1, applied_at: t1 }], { lo: Date.parse(t1) }).ids, []);
  // 読みを limit で切っていて、読めた行が全部1つの束なら切れたかもしれない
  assert.equal(latestBatchOf([{ knowledge_id: K1, applied_at: t1 }, { knowledge_id: K2, applied_at: t1 }], { limit: 2 }).maybeCut, true);
  assert.equal(latestBatchOf([{ knowledge_id: K1, applied_at: t1 }, { knowledge_id: K2, applied_at: t2 }], { limit: 2 }).maybeCut, false);
  assert.deepEqual(latestBatchOf(null), { ids: [], at: null, stamps: 0, bad: 0, maybeCut: false });
});

t("束ね: 付けるナレッジが入った番で書き手が何卒を書き竹内さんは書かない／入っていない番は別に数える", () => {
  const rA = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}`);
  const dA = rA.diffs.find((d) => d.phrase === "nanisotsu");
  assert.deepEqual([dA?.dir, dA?.mech], ["ai_only", "writer"]);
  const rB = rep(`${NAME}\n\n${BODY}`, `${NAME}\n\n${BODY}`);
  const rC = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}\n${NANI}`);
  const turns: KnowledgeTurnIn[] = [
    { report: rA, applied: [{ id: K1, category: "pattern", content: POS_NANI }, { id: K2, category: "principle", content: PLAIN }] },
    { report: rB, applied: [{ id: K2, category: "principle", content: PLAIN }] },
    { report: rC, applied: [{ id: K1, category: "pattern", content: POS_NANI }] },
    { report: rA, applied: null },
    { report: rep("", "送った"), applied: [{ id: K1, category: "pattern", content: POS_NANI }] },
  ];
  const a = aggregateKnowledge(turns);
  assert.deepEqual([a.turns, a.withBatch, a.noBatch, a.skipped], [4, 3, 1, { empty_draft: 1 }]);
  const s = a.phrases.nanisotsu;
  assert.deepEqual([s.mention.n, s.mention.aiOnly, s.mention.writerAiOnly, s.mention.both, s.mention.tkOnly], [2, 1, 1, 1, 0]);
  assert.deepEqual([s.noMention.n, s.noMention.aiOnly, s.noMention.ai, s.noMention.tk], [1, 0, 0, 0]);
  assert.deepEqual([s.posTurns, s.negTurns, s.writerAiOnlyPos], [2, 0, 1]);
  assert.deepEqual(s.items[K1], { cat: "pattern", stance: "pos", status: "none", month: "none", applied: 2, aiOnly: 1, tkOnly: 0, both: 1, writerAiOnly: 1 });
  assert.equal(s.items[K2], undefined);
  assert.deepEqual([a.appliedRows, a.distinctItems, a.mentionItems, a.missingContent], [4, 2, 1, 0]);
  assert.deepEqual(selfCheckKnowledge(a), []);
  assert.deepEqual(topKnowledgeItems(s, 5), [{ k: "11111111", cat: "pattern", st: "pos", hs: "none", m: "none", a: 2, ao: 1, wao: 1, to: 0, b: 1 }]);
});

t("束ね: 付けないナレッジが入ったのに AI が書いた（決まりが効いていない）／竹内さんだけが書いた", () => {
  const rAi = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}`);
  const rTk = rep(`${NAME}\n\n${BODY}`, `${NAME}\n\n${BODY}\n${NANI}`);
  const a = aggregateKnowledge([
    { report: rAi, applied: [{ id: K3, category: "style", content: NEG_NANI }] },
    { report: rTk, applied: [{ id: K3, category: "style", content: NEG_NANI }] },
  ]);
  const s = a.phrases.nanisotsu;
  assert.deepEqual([s.negTurns, s.posTurns, s.aiOnlyNeg, s.tkOnlyNeg, s.writerAiOnlyPos], [2, 0, 1, 1, 0]);
  assert.equal(s.items[K3].stance, "neg");
  assert.deepEqual(selfCheckKnowledge(a), []);
});

t("悪い入力: 本文の無い id・形の悪い id・同じ id の重なり・ASCII でない分類・報告が無い・has が欠けた報告", () => {
  const r = rep(`${NAME}\n\n${BODY}`, `${NAME}\n\n${BODY}`);
  const broken = { ...r, has: { ...r.has } } as TurnPhraseReport;
  delete (broken.has as Partial<TurnPhraseReport["has"]>).nanisotsu;
  const a = aggregateKnowledge([
    { report: r, applied: [{ id: K1, category: "pattern", content: null }, { id: "x", content: POS_NANI }, { id: K2, category: "分類", content: POS_NANI }, { id: K2, category: "分類", content: POS_NANI }] },
    { report: r, applied: [{ id: 5 }] },
    { report: null, applied: [] },
    { report: broken, applied: [{ id: K4, category: "phrase", content: PLAIN }] },
    { report: r, applied: "束" as unknown as KnowledgeTurnIn["applied"] },
  ]);
  assert.deepEqual([a.turns, a.withBatch, a.noBatch], [4, 2, 2]);
  assert.equal(a.missingContent, 1);
  assert.equal(a.problems.item_id_bad, 2);
  assert.equal(a.problems.category_not_ascii, 1);
  assert.equal(a.problems.report_missing, 1);
  assert.equal(a.problems.applied_not_array, 1);
  assert.equal(a.problems["has_missing:nanisotsu"], 1);
  assert.equal(a.phrases.nanisotsu.items[K2].cat, "other");
  assert.equal(a.phrases.nanisotsu.items[K1], undefined);
  assert.equal(a.appliedRows, 3);
  assert.deepEqual(selfCheckKnowledge(a), []);
});

t("自己点検: 数を崩すと止まる（番の和・句の和・id の和）", () => {
  const r = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}`);
  const good = () => aggregateKnowledge([{ report: r, applied: [{ id: K1, category: "pattern", content: POS_NANI }] }]);
  const a1 = good(); a1.phrases.nanisotsu.mention.n++;
  assert.ok(selfCheckKnowledge(a1).includes("n_sum:nanisotsu"));
  const a2 = good(); a2.phrases.nanisotsu.items[K1].aiOnly += 5;
  assert.ok(selfCheckKnowledge(a2).includes("item_sum:nanisotsu"));
  const a3 = good(); a3.noBatch++;
  assert.ok(selfCheckKnowledge(a3).includes("turns_sum"));
  const a4 = good(); a4.phrases.nanisotsu.mention.writerAiOnly += 3;
  assert.ok(selfCheckKnowledge(a4).includes("mech_over:mention:nanisotsu"));
  const a5 = good(); a5.phrases.okigaru.items[K2] = { cat: "pattern", stance: "pos", status: "hypothesis", month: "2026-12", applied: 1, aiOnly: 0, tkOnly: 0, both: 0, writerAiOnly: 0 };
  assert.ok(selfCheckKnowledge(a5).some((x) => x.startsWith("items_without_mention:okigaru") || x.startsWith("item_applied_over:okigaru")));
});

t("今の状態と作った月: 付けるナレッジが今も引かれる番（rejected を除く）・上位の id・出所の例を送った人（呼ぶ側が渡す）", () => {
  const r = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}`);
  const rejected = { id: K1, category: "pattern", content: POS_NANI, status: "rejected", createdAt: "2026-08-10T01:00:00Z" };
  const active = { id: K2, category: "phrase", content: POS_NANI, status: "hypothesis", createdAt: "2026-11-02T01:00:00+00:00" };
  const a = aggregateKnowledge([
    { report: r, applied: [rejected, active] },
    { report: r, applied: [rejected] },
    { report: r, applied: [{ id: K3, category: "style", content: POS_NANI, status: "却下", createdAt: "いつか" }] },
  ]);
  const s = a.phrases.nanisotsu;
  assert.deepEqual([s.posTurns, s.posActiveTurns, s.writerAiOnlyPos, s.writerAiOnlyPosActive], [3, 2, 3, 2]);
  assert.deepEqual([s.items[K1].status, s.items[K1].month, s.items[K2].status, s.items[K2].month], ["rejected", "2026-08", "hypothesis", "2026-11"]);
  assert.deepEqual([s.items[K3].status, s.items[K3].month], ["other", "none"]);
  assert.equal(a.problems.status_not_ascii, 1);
  assert.deepEqual(selfCheckKnowledge(a), []);
  assert.deepEqual(topKnowledgeIds(a, 10), [K1, K2, K3]);
  assert.deepEqual(topKnowledgeIds(a, 1), [K1]);
  const w = (id: string) => (id === K1 ? "staff" : id === K2 ? "竹内" : undefined);
  const top = topKnowledgeItems(s, 5, w);
  assert.deepEqual(top.map((x) => [x.k, x.hs, x.m, x.w ?? "-"]), [["11111111", "rejected", "2026-08", "staff"], ["22222222", "hypothesis", "2026-11", "unknown"], ["33333333", "other", "none", "-"]]);
  assert.ok(knowledgePhraseLine(a, "nanisotsu", 5, w).includes("11111111(pattern,pos,rejected,2026-08,staff)"));
  const rows = knowledgeMetricRows(a, {}, w);
  assert.ok(asciiOnly(rows), JSON.stringify(rows).slice(0, 200));
  const nrow = rows.find((x) => x.metric === "phrase_knowledge:nanisotsu");
  assert.deepEqual([nrow?.detail.posActiveTurns, nrow?.detail.writerAiOnlyPosActive], [2, 2]);
  // 数を崩すと止まる
  s.writerAiOnlyPosActive = s.writerAiOnlyPos + 1;
  assert.ok(selfCheckKnowledge(a).includes("active_over:nanisotsu"));
});

t("出力: 行は 1＋句の数・名前が重ならない・ASCII だけ・本文の欠片を持ち出さない・上位は5つまで・id は頭8字", () => {
  const ids = Array.from({ length: 7 }, (_, i) => `${String(i + 1).repeat(8)}-0000-4000-8000-000000000000`);
  const r = rep(`${NAME}\n\n${BODY}\n${NANI}`, `${NAME}\n\n${BODY}`);
  const a = aggregateKnowledge([{ report: r, applied: ids.map((id) => ({ id, category: "pattern", content: POS_NANI })) }]);
  const rows = knowledgeMetricRows(a, { lagMedianMin: 12 });
  assert.equal(rows.length, 1 + K_PHRASE_IDS.length);
  assert.equal(new Set(rows.map((x) => x.metric)).size, rows.length);
  assert.ok(rows.every((x) => /^phrase_knowledge:[a-z_]+$/.test(x.metric)));
  assert.ok(asciiOnly(rows), JSON.stringify(rows).slice(0, 200));
  const json = JSON.stringify(rows);
  for (const frag of ["何卒", "締め", "梅田", NAME]) assert.ok(!json.includes(frag), frag);
  const top = (rows.find((x) => x.metric === "phrase_knowledge:nanisotsu")?.detail.top ?? []) as Array<{ k: string }>;
  assert.equal(top.length, 5);
  assert.ok(top.every((x) => /^[0-9a-f]{8}$/.test(x.k)));
  assert.equal((rows[0].detail as { lagMedianMin?: number }).lagMedianMin, 12);
  assert.ok(knowledgeSummaryLine(a).includes(`${a.withBatch}/${a.turns}`));
  assert.ok(knowledgePhraseLine(a, "nanisotsu").startsWith("nanisotsu: "));
});

console.log(`\n${ok} ok`);
