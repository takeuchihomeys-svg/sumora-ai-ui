// 2026-10-22 質問の台帳（owner_questions）とブレインの分からない事（brain_unknowns）の純関数のテスト
// 実行: npx tsx app/lib/__tests__/owner-questions.test.ts（全 PASS で exit 0）
import { aggregateUnknowns, mergeUnknownRow, unknownsFromExamReasons, unknownsFromLinkSummary, unknownsFromTurn, brainUnknownsEnabled } from "../brain-unknowns";
import { groupOpenQuestions, renderOpenQuestions, kbRowForAnswer, ledgerIdsOfSourceRef, withKbId, type OwnerQuestion } from "../owner-questions";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let fail = 0;
const ok = (c: boolean, m: string) => { if (c) console.log(`PASS ${m}`); else { fail++; console.log(`FAIL ${m}`); } };

// 1. 自信が低の番の理由・スタッフしか知らない事・会社の決まりの指摘を拾う（文は残さない）
const hits = unknownsFromTurn({
  id: 1, conversation_id: "conv-1", customer_turn_at: "2026-10-21T01:00:00Z",
  final_check: { final_codes: ["FABRICATED_POLICY:warning", "FABRICATED_POLICY:block", "RULE_VIOLATION:warning"], confidence: { v: "x", score: 30, band: "low", reasons: [{ code: "company_fact", ja: "会社の事実に反する言い切り", delta: -30 }, { code: "scene_prior_high", ja: "", delta: 5 }] } },
  draft_last: "初期費用は合計で250,000円となります！！",
});
ok(hits.some((h) => h.kind === "low_confidence_reason" && h.key === "company_fact"), "低の理由を拾う");
ok(!hits.some((h) => h.key === "scene_prior_high"), "足す点の理由は拾わない");
ok(hits.filter((h) => h.kind === "company_rule_missing").length === 1, "同じコードは1番1回");
ok(hits.every((h) => !JSON.stringify(h.ref).includes("250,000")), "例の印に下書きの文を入れない");

// 2. 自信が中・高なら理由を拾わない
ok(!unknownsFromTurn({ id: 2, conversation_id: "c", customer_turn_at: null, final_check: { confidence: { v: "x", score: 80, band: "high", reasons: [{ code: "fc_warn", ja: "", delta: -5 }] } }, draft_last: null }).length, "高の番は拾わない");

// 3. つなぎの切れは数だけ足す（例は会話 id と時刻だけ）
const link = unknownsFromLinkSummary({ links: { promise_picker: { byType: { no_picker: 3 }, examples: [{ conv: "abcd1234", at: "2026-10-21T02:00:00Z", breakType: "no_picker" }] } } }, { no_picker: "ピッカーなし" }, { promise_picker: "約束→ピッカー" });
const la = aggregateUnknowns(link);
ok(la.length === 1 && la[0].n === 3 && la[0].label === "約束→ピッカー：ピッカーなし" && la[0].refs.length === 1, "つなぎの切れを型ごとに数える");

// 4. 足し合わせ: 数は足す・例は重ねない・5つまで
const merged = mergeUnknownRow({ count: 4, sample_ref: [{ conversation_id: "abcd1234", at: "2026-10-21T02:00:00Z" }], first_at: "2026-10-01T00:00:00Z", last_at: "2026-10-20T00:00:00Z" }, la[0], "2026-10-22T00:00:00Z");
ok(merged.count === 7 && merged.sample_ref.length === 1 && merged.first_at === "2026-10-01T00:00:00Z" && merged.last_at === "2026-10-21T02:00:00Z", "既存の行と足す");

// 5. 試験の外れの理由
const ex = aggregateUnknowns(unknownsFromExamReasons({ label: "L1", reasons: [{ id: "q1", kind: "道の取り違え" }, { id: "q2", kind: "道の取り違え" }, { id: "q3", kind: "依頼の抜け" }] }));
ok(ex[0].key === "道の取り違え" && ex[0].n === 2 && ex[0].refs[0].exam_label === "L1", "試験の外れの型を数える");

// 6. 切替
ok(brainUnknownsEnabled({}) && !brainUnknownsEnabled({ BRAIN_UNKNOWNS: "off" }), "既定 on・off で止まる");

// 7. 台帳の並べ方と表示
const base = { options: [], why: null, source_kind: null, source_ref: null, answer: null, answered_at: null, kb_id: null } as const;
const rows: OwnerQuestion[] = [
  { ...base, id: "aaaaaaaa-1", kind: "question", topic: "費用", question: "Q費用", recommended: "R", status: "open", priority: 2, created_at: "2026-10-22T00:00:01Z" },
  { ...base, id: "bbbbbbbb-1", kind: "question", topic: "用意してもらう物", question: "Q用意", recommended: null, status: "open", priority: 1, created_at: "2026-10-22T00:00:02Z" },
  { ...base, id: "cccccccc-1", kind: "question", topic: "費用", question: "Q済み", recommended: null, status: "answered", priority: 1, created_at: "2026-10-22T00:00:00Z" },
  { ...base, id: "dddddddd-1", kind: "gold", topic: "正解", question: "Qgold", recommended: null, status: "open", priority: 2, created_at: "2026-10-22T00:00:00Z" },
];
const g = groupOpenQuestions(rows);
ok(g.length === 2 && g[0].topic === "用意してもらう物" && g[1].items.length === 1, "未回答の普通の質問だけを話題順に");
const text = renderOpenQuestions(rows);
ok(text.includes("1. Q用意") && text.includes("2. Q費用") && !text.includes("Q済み") && !text.includes("Qgold") && text.includes("gold）1件"), "表示は番号つき・gold は数だけ");
const kb = kbRowForAnswer(rows[0], "そうする", "2026-10-22T10:00:00Z");
ok(kb.category === "architecture" && kb.priority === 1 && (kb.tags as string[]).includes("竹内さんの決定"), "答えの設計知見は P1・札 竹内さんの決定");

ok(String(kbRowForAnswer(rows[0], "x", "2026-10-21T23:58:00Z").insight).includes("2026-10-22"), "答えの日付は日本の日付");

// 2026-12-31 統括役（KB 5b0ed51c）: 答えの決めを台帳の行に結ぶ先（出どころの字の #N の候補・本物の形）と kb_ids の足し方・配線
const ids = (s: string | null) => JSON.stringify(ledgerIdsOfSourceRef(s));
ok(ids("#2003") === "[2003]", "出どころ #N");
ok(ids("台帳 #1526") === "[1526]", "台帳 #N");
ok(ids("work_items#973 試験の会話の Realtime（前の問い 524d96f7 の続き）") === "[973]", "work_items#N（間なし）");
ok(ids("問い 50152950・台帳 #997") === "[997]", "印つきと印なしの同じ番号は1つ");
ok(ids("会話 12/26 0時・#1764") === "[1764]", "印の無い #N も候補");
ok(ids("work_items #1723（7,313,479,675）") === "[1723]", "括弧の中の数（# なし）は候補にしない");
ok(ids("W2 型E の読み・台帳 #1491・#1480") === "[1491,1480]", "印つきが先・次に印なし");
ok(ids("#2092n の受け取り") === "[2092]", "番号の後の字は番号に入れない");
ok(ids("app/lib/line-webhook-text.ts 464・696") === "[]", "行番号（# なし）は候補にしない");
ok(ids("realmiss q777 #21697") === "[21697]", "番の番号も候補に出る（台帳にあるかは DB で確かめる）");
ok(ids("abc#12") === "[]", "語に続く # は候補にしない");
ok(ids(null) === "[]" && ids("") === "[]", "空");
ok(JSON.stringify(withKbId(["c6a9eb08"], "7b34b66b-1234-5678-9abc-def012345678")) === '["c6a9eb08","7b34b66b"]', "kb_ids に頭8字で足す");
ok(JSON.stringify(withKbId(["7B34B66B"], "7b34b66b")) === '["7B34B66B"]', "もう有れば足さない（大文字小文字を照らす）");
ok(JSON.stringify(withKbId(null, "f1e69ac7")) === '["f1e69ac7"]', "空の kb_ids");
ok(JSON.stringify(withKbId(["a"], "xyz")) === '["a"]' && JSON.stringify(withKbId([], "zzzzzzzz")) === "[]", "8字の16進でない id は足さない");
{
  const src = readFileSync(join(__dirname, "..", "..", "..", "scripts", "owner-questions.ts"), "utf8").replace(/\r\n/g, "\n");
  const ans = src.slice(src.indexOf('if (has("answer"))'), src.indexOf('if (has("link-answered"))'));
  const upd = ans.indexOf('from("owner_questions").update(patch)');
  const link = ans.indexOf("linkKbToLedger(rows, String(patch.kb_id))");
  ok(upd > 0 && link > upd, "--answer は答えを入れた後に台帳の kb_ids に結ぶ（結べなくても答えは止めない）");
  ok(/ledgerRowsForQuestion\(q\)[\s\S]{0,200}台帳に結ぶ先（dry）/.test(ans), "--dry は結ぶ先を見せるだけ");
  ok(/owner_question_uuid[\s\S]{0,400}ledgerIdsOfSourceRef\(q\.source_ref\)/.test(src), "結ぶ先は 問いの台帳の行 → 出どころの #N の順");
  ok(/neq\("stage", "dropped"\)\.maybeSingle\(\)/.test(src), "出どころの #N は台帳にあって dropped でない行だけ");
}

if (fail) { console.log(`\n${fail} 件 FAIL`); process.exit(1); }
console.log("\nALL PASS");
