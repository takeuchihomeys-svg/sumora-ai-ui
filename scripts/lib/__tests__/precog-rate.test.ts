// scripts/lib/__tests__/precog-rate.test.ts — 第2の竹内の先回りの率の純関数（台帳 #2094・DB 0・LLM 0・作り文だけ）
// 実行: npx tsx scripts/lib/__tests__/precog-rate.test.ts
import assert from "node:assert/strict";
import { PRECOG_TAU, precogBestOf, precogBigrams, precogContain, precogCounted, precogIdfOf, precogNorm, precogRateOf, precogUnitsOf, type PrecogPointer, type PrecogPrior } from "../precog-rate";
import { precogCosine, precogIsPointer, type PrecogSimOf } from "../precog-rate"; // 12/30 統括役（v1.2・#2094 の手①②）
import { PRECOG_JUDGE_SYSTEM, PRECOG_JUDGE_TEXT_CHARS, PRECOG_JUDGE_VERSION, parsePrecogJudge, precogCandidatesOf, precogJudgeUser, precogJudgedRateOf } from "../precog-rate"; // 12/30 統括役（v1.3）

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } };

const H = 3_600_000, D = 86_400_000;
const SAID = Date.parse("2026-12-29T14:30:00Z");
const at = (ms: number) => new Date(ms).toISOString();
const ptr = (id: number, quote: string, kinds: string[], areas: string[], wi: number[] = [], said = SAID): PrecogPointer => ({ id, said_at: at(said), quote, kinds, areas, work_item_ids: wi });
const prior = (src: PrecogPrior["src"], id: number, text: string, ms: number): PrecogPrior => ({ src, id, at: at(ms), text });

t("形: NFKC・小文字・空白と記号を外す", () => {
  assert.equal(precogNorm("ＡＩＸ－ＭＥＴＡ の 質"), "aixmetaの質");
  assert.equal(precogNorm(null), "");
});
t("字の組: 2字ずつ（重なりは1つ）", () => {
  assert.deepEqual([...precogBigrams("AIX-META")].sort(), ["ai", "et", "ix", "me", "ta", "xm"]);
  assert.equal(precogBigrams("あ").size, 0);
});
t("包含: 指摘の組のうち行に入る割合・組が無ければ 0", () => {
  assert.equal(precogContain(new Set(["ab", "bc"]), new Set(["ab", "zz"])), 0.5);
  assert.equal(precogContain(new Set(), new Set(["ab"])), 0);
});
t("束ね: 同じ言葉の頭は1つ（時刻は一番早い・種類と分野と台帳の行は和・id は並べる）", () => {
  const u = precogUnitsOf([
    ptr(9, "RAG との連携もなんでそんな弱いんかな", ["link_broken"], ["foundation"], [2092], SAID + H),
    ptr(4, "RAG との連携もなんでそんな弱いんかな", ["no_foundation"], ["conductor"], [2094], SAID),
    ptr(5, "別の言葉の指摘です、地図の駅", ["no_measure"], ["route_map"]),
  ]);
  assert.equal(u.length, 2);
  const a = u.find((x) => x.ids.includes(4))!;
  assert.deepEqual(a.ids, [4, 9]);
  assert.equal(a.said_at, at(SAID));
  assert.deepEqual(a.kinds.sort(), ["link_broken", "no_foundation"]);
  assert.deepEqual(a.workItemIds.sort(), [2092, 2094]);
});
t("分母: 弱い型の種類が要る・短すぎる言葉は入れない", () => {
  const [a, b, c] = precogUnitsOf([ptr(1, "試験の問題を作り直してください", ["exam"], ["exam"]), ptr(2, "物差しが無いまま閉じている所がある", ["no_measure"], ["foundation"]), ptr(3, "短い", ["no_measure"], [])]);
  assert.equal(precogCounted(a), false);
  assert.equal(precogCounted(b), true);
  assert.equal(precogCounted(c), false);
});
const U = precogUnitsOf([ptr(1, "RAG に AIX-META の具体的な状況を構造で渡せていない", ["not_delivered"], ["aix1"], [2092])])[0];
const TEXT = "RAG に AIX-META の具体的な状況を構造で渡せていない所がある";
t("先に入っていた: 指摘の1時間より前・30日の内だけ", () => {
  assert.equal(precogBestOf(U, [prior("found_gap", 10, TEXT, SAID - 30 * 60_000)]), null, "30分前は同じ打ち合わせの中");
  assert.equal(precogBestOf(U, [prior("found_gap", 11, TEXT, SAID - 31 * D)]), null, "31日前は外");
  assert.equal(precogBestOf(U, [prior("found_gap", 12, TEXT, SAID + H)]), null, "後の行は数えない");
  assert.equal(precogBestOf(U, [prior("found_gap", 13, TEXT, SAID - 2 * H)])?.id, 13);
});
t("指摘から作った台帳の行は数えない（弱い所の表の同じ番号は別の表＝数える）", () => {
  assert.equal(precogBestOf(U, [prior("found_gap", 2092, TEXT, SAID - 2 * D)]), null);
  assert.equal(precogBestOf(U, [prior("weakness", 2092, TEXT, SAID - 2 * D)])?.src, "weakness");
});
t("分野: 両方とも other でなければ重なりが要る", () => {
  assert.equal(precogBestOf(U, [prior("found_gap", 20, "返信の文の書き手の下書きで RAG に具体的な状況を構造で渡せていない", SAID - D)]), null, "返信の行（AIX の語なし）は AIX の指摘に当てない");
  assert.equal(precogBestOf(U, [prior("found_gap", 21, "RAG に具体的な状況を構造で渡せていない", SAID - D)])?.id, 21, "分野の語の無い行は分野を見ない");
});
t("率: 当たり2（台帳・弱い所の表）・外れ1・分母の外1", () => {
  const ps = [
    ptr(1, "RAG に AIX-META の具体的な状況を構造で渡せていない", ["not_delivered"], ["aix1"]),
    ptr(2, "地図の駅ごとの数が毎朝出ていない", ["no_measure"], ["route_map"]),
    ptr(3, "第2の竹内の予想が外れた所を材料に足していない", ["left_off"], ["conductor"]),
    ptr(4, "会社の住所は本町駅からと答える", ["other"], ["reply"]),
  ];
  const pr = [prior("found_gap", 30, TEXT, SAID - D), prior("weakness", 31, "地図の駅ごとの数が毎朝出ていない（駅の数え）", SAID - 3 * D), prior("flow_red", 32, "改善の流れの詰まり: 試験の段上げ", SAID - D)];
  const r = precogRateOf(ps, pr);
  assert.equal(r.units, 4);
  assert.equal(r.n, 3);
  assert.equal(r.hits, 2);
  assert.equal(r.pct, 66.7);
  assert.deepEqual(r.bySrc, { found_gap: 1, weakness: 1, flow_red: 0 });
  assert.deepEqual(r.missList.map((m) => m.ids), [[3]]);
  assert.deepEqual(r.missList[0].kinds, ["left_off"]);
  assert.equal(r.tau, PRECOG_TAU);
});
t("線ちょうど（sim = τ）は当たり", () => {
  const q = "abcd を直す所がまだある";
  const u = precogUnitsOf([ptr(1, q, ["no_measure"], [])]);
  assert.ok(precogCounted(u[0]), "作り文は分母に入る長さ");
  const best = precogBestOf(u[0], [prior("found_gap", 1, "ab", SAID - D)])!;
  assert.ok(best.sim > 0 && best.sim < 1);
  assert.equal(precogRateOf([ptr(1, q, ["no_measure"], [])], [prior("found_gap", 1, "ab", SAID - D)], { tau: best.sim, weighted: false }).hits, 1);
  assert.equal(precogRateOf([ptr(1, q, ["no_measure"], [])], [prior("found_gap", 1, "ab", SAID - D)], { tau: best.sim + 0.001, weighted: false }).hits, 0);
});
t("重み: どの文書にもある組は 0・少ない組ほど重い・見たことの無い組は一番重い", () => {
  const idf = precogIdfOf(["ちゃんと地図", "ちゃんと返信", "ちゃんと試験"]);
  assert.equal(idf.get("ちゃ"), 0);
  assert.ok((idf.get("地図") ?? 0) > 0);
  assert.equal(idf.get(""), Math.log(4));
});
t("重みの包含: よくある組だけの一致は低く、少ない組の一致は高い（v1 の見本の型）", () => {
  const texts = ["ちゃんとようにする地図", "ちゃんとようにする返信", "ちゃんとようにする試験", "ちゃんとようにする約束"];
  const idf = precogIdfOf(texts);
  const q = precogBigrams("ちゃんとようにする地図の駅");
  const common = precogBigrams("ちゃんとようにする返信の文");
  const rare = precogBigrams("地図の駅の数");
  assert.ok(precogContain(q, common) > precogContain(q, rare), "重みなしだと、よくある組の行の方が近く見える");
  assert.ok(precogContain(q, rare, idf) > precogContain(q, common, idf), "重みありだと、少ない組の行の方が近い");
});
t("分母: 選択肢への答え・案の了承は入れない（v1 の見本の型）", () => {
  const us = precogUnitsOf([ptr(1, "長さで分ける（おすすめ）ようにしておいて", ["no_measure"], []), ptr(2, "【決定】AIX のピッカーの分かれ目（竹内さん「この通り」）", ["not_subdivided"], ["aix1"]), ptr(3, "main に入れたら全員 on (推し) にしておく", ["left_off"], [])]);
  for (const u of us) assert.equal(precogCounted(u), false, u.quote);
});
t("分母 0 の時は率を出さない（null）", () => { assert.equal(precogRateOf([], []).pct, null); });
// ── v1.2（12/30 統括役・#2094 の手①②） ──
t("指摘の言葉: なぜ・放置・できていない・弱い・抜け・足りない・忘れ・ボトルネックは指摘／頼みだけ・ほめ・問いは指摘でない", () => {
  for (const q of ["RAG との連携もなんでそんな弱いんかな", "こういうとこ放置せずに", "具体的にできることにできてへんから", "手つけてないこと多い・忘れてる",
    "今多分ここがボトルネックになってると思う", "土台が足りておらずで精密になっていない", "俺に言われずにもできるように", "抜けを見つけたら正本へ"]) assert.equal(precogIsPointer({ quote: q }), true, q);
  for (const q of ["これちゃんと強化するようにお願い", "このままいけば質はかなりあがるかな", "試験のたびの振り返りを作ってよいで", "どこまで質上がるか教えて"]) assert.equal(precogIsPointer({ quote: q }), false, q);
});
t("分母（v1.2 ①）: pointerOnly の時だけ指摘の言葉の物に絞る（既定は今まで通り）", () => {
  const [ask, ptrU] = precogUnitsOf([ptr(1, "地図の駅ごとの数を毎朝出すようにして", ["no_measure"], ["route_map"]), ptr(2, "地図の駅ごとの数が毎朝出ていない", ["no_measure"], ["route_map"])]);
  assert.equal(precogCounted(ask), true, "既定は頼みも数える（v1.1）");
  assert.equal(precogCounted(ask, { pointerOnly: true }), false);
  assert.equal(precogCounted(ptrU, { pointerOnly: true }), true);
  const r = precogRateOf([ptr(1, "地図の駅ごとの数を毎朝出すようにして", ["no_measure"], ["route_map"]), ptr(2, "地図の駅ごとの数が毎朝出ていない", ["no_measure"], ["route_map"])], [], { pointerOnly: true });
  assert.equal(r.units, 2); assert.equal(r.n, 1);
});
t("近さ（v1.2 ②）: 同じ向きは 1・直交は 0・長さ違いと空は 0", () => {
  assert.equal(precogCosine([1, 2, 3], [2, 4, 6]).toFixed(6), "1.000000");
  assert.equal(precogCosine([1, 0], [0, 1]), 0);
  assert.equal(precogCosine([1, 0], [1, 0, 0]), 0);
  assert.equal(precogCosine(null, [1]), 0);
  assert.equal(precogCosine([0, 0], [1, 1]), 0);
});
t("似ているかの差し替え（v1.2 ②）: simOf を渡すと字の組を使わない・時間と分野と指摘から作った行の門は今まで通り", () => {
  const vec: Record<string, number[]> = { [U.quote]: [1, 0], A: [0.9, 0.1], B: [0, 1] };
  const simOf: PrecogSimOf = (u, r) => precogCosine(vec[u.quote], vec[r.text]);
  const best = precogBestOf(U, [prior("found_gap", 40, "A", SAID - D), prior("found_gap", 41, "B", SAID - D)], { simOf });
  assert.equal(best?.id, 40, "字の組では1つも重ならない文でも、近さで選ぶ");
  assert.ok((best?.sim ?? 0) > 0.99);
  assert.equal(precogBestOf(U, [prior("found_gap", 42, "A", SAID - 30 * 60_000)], { simOf }), null, "30分前は数えない（時間の門）");
  assert.equal(precogBestOf(U, [prior("found_gap", 2092, "A", SAID - D)], { simOf }), null, "指摘から作った行は数えない");
  const r = precogRateOf([ptr(1, U.quote, ["not_delivered"], ["aix1"], [2092])], [prior("weakness", 43, "A", SAID - D)], { tau: 0.9, simOf, pointerOnly: true });
  assert.equal(r.n, 1, "「渡せていない」は指摘の言葉"); assert.equal(r.hits, 1); assert.deepEqual(r.bySrc, { found_gap: 0, weakness: 1, flow_red: 0 });
  assert.equal(precogRateOf([ptr(1, U.quote, ["not_delivered"], ["aix1"], [2092])], [prior("weakness", 43, "A", SAID - D)], { tau: 0.995, simOf }).hits, 0, "τ を越えなければ外れ");
});

// ── v1.3（12/30 統括役・#2094）: 近さで候補を絞り、同じ弱い所かを判定に任せる ──
t("候補（v1.3）: 門を通った行の近い順に k 本・floor より下は渡さない・同じ近さは id の小さい方", () => {
  const vec: Record<string, number[]> = { [U.quote]: [1, 0], A: [0.95, 0.05], B: [0.8, 0.2], C: [0.8, 0.2], D: [0.6, 0.4], E: [0.1, 0.9] };
  const simOf: PrecogSimOf = (u, r) => precogCosine(vec[u.quote], vec[r.text]);
  const ps = [prior("found_gap", 52, "C", SAID - D), prior("weakness", 51, "B", SAID - D), prior("found_gap", 50, "A", SAID - D), prior("flow_red", 53, "D", SAID - D), prior("found_gap", 54, "E", SAID - D), prior("found_gap", 55, "A", SAID - 30 * 60_000), prior("found_gap", 2092, "A", SAID - D)];
  const c = precogCandidatesOf(U, ps, { simOf });
  assert.deepEqual(c.map((x) => x.id), [50, 51, 52], "近い順・同じ近さは id の小さい方・3本まで");
  assert.equal(c[0].text, "A", "判定に渡す題を持つ");
  assert.deepEqual(precogCandidatesOf(U, ps, { simOf, k: 10 }).map((x) => x.id), [50, 51, 52, 53], "E は floor 0.4 の下・55 は時間の門・2092 は指摘から作った行");
  assert.deepEqual(precogCandidatesOf(U, ps, { simOf, floor: 0.999 }), [], "floor を上げれば候補なし（A の近さは 0.9986）");
});
t("判定の問い（v1.3）: system は固定・名前を入れない・広い指摘の答え（broad）を持つ／user は指摘と番号付きの候補（長い題は切る・改行は1つの空白）", () => {
  assert.ok(PRECOG_JUDGE_SYSTEM.includes("JSON だけ") && !/\$\{/.test(PRECOG_JUDGE_SYSTEM));
  assert.ok(PRECOG_JUDGE_SYSTEM.includes("\"broad\"") && PRECOG_JUDGE_SYSTEM.includes("\"same\""));
  assert.ok(!/竹内|社長/.test(PRECOG_JUDGE_SYSTEM), "外に出す問いに名前・肩書きを入れない");
  // v1.4（12/30 夜の1回を目で読んだ偏り2つ）: 広い＝名が1つも無い時だけ・同じ＝主な欠けを覆う時だけ（細い欠け・同じ分野の別の欠けは違う）
  assert.equal(PRECOG_JUDGE_VERSION, 1.4);
  assert.ok(/名が1つも無い広い話/.test(PRECOG_JUDGE_SYSTEM) && /名が1つでもあれば[^\n]*broad にしない/.test(PRECOG_JUDGE_SYSTEM), "広いは名が1つも無い時だけ");
  assert.ok(/主な欠けを覆っている/.test(PRECOG_JUDGE_SYSTEM) && /同じ分野の別の欠けや、指摘の一部だけの細い欠けは違う/.test(PRECOG_JUDGE_SYSTEM), "同じは主な欠けを覆う時だけ");
  // 例は目で読んだ組の部品から取らない（問いを見本に合わせると一致が見かけだけ上がる）
  for (const w of ["最終チェック", "影の比べ", "日付の把握", "AIX のボタン", "地図"]) assert.ok(!PRECOG_JUDGE_SYSTEM.includes(w), `例に目の組の部品 ${w} を使わない`);
  const long = "あ".repeat(PRECOG_JUDGE_TEXT_CHARS + 10);
  const s = precogJudgeUser("RAG に\n渡せていない", [{ text: "一つ目の行" }, { text: long }]);
  const lines = s.split("\n");
  assert.equal(lines[0], "指摘: 「RAG に 渡せていない」");
  assert.equal(lines[1], "候補:");
  assert.equal(lines[2], "1. 一つ目の行");
  assert.equal([...lines[3]].length, 3 + PRECOG_JUDGE_TEXT_CHARS + 1, "番号＋切った題＋…");
  assert.ok(lines[3].endsWith("…"));
  assert.equal(lines.length, 4);
});
t("答えの読み（v1.3）: 番号・null・文字の番号は読む・broad が true なら same は null／範囲の外・小数・JSON でない物は読めない（undefined）", () => {
  assert.deepEqual(parsePrecogJudge('{"broad": false, "same": 2, "why": "同じ欠け"}', 3), { same: 2, broad: false, why: "同じ欠け" });
  assert.deepEqual(parsePrecogJudge('前置き {"same": null, "why": "話題だけ同じ"} 後ろ', 3), { same: null, broad: false, why: "話題だけ同じ" });
  assert.deepEqual(parsePrecogJudge('{"same": "1"}', 3), { same: 1, broad: false, why: "" });
  assert.deepEqual(parsePrecogJudge('{"broad": true, "same": null, "why": "名指しなし"}', 3), { same: null, broad: true, why: "名指しなし" });
  assert.deepEqual(parsePrecogJudge('{"broad": true, "same": 2}', 3), { same: null, broad: true, why: "" }, "広いと言ったら番号は使わない（控えめに）");
  assert.deepEqual(parsePrecogJudge('{"broad": "true", "same": 1}', 3), { same: 1, broad: false, why: "" }, "true の字は広いと読まない");
  assert.equal(parsePrecogJudge('{"same": 4}', 3), undefined, "候補の数より大きい");
  assert.equal(parsePrecogJudge('{"same": 0}', 3), undefined);
  assert.equal(parsePrecogJudge('{"same": 1.5}', 3), undefined);
  assert.equal(parsePrecogJudge('{"same": true}', 3), undefined);
  assert.equal(parsePrecogJudge("同じです", 3), undefined);
  assert.equal(parsePrecogJudge('{"same": 1,', 3), undefined, "壊れた JSON");
  assert.equal(parsePrecogJudge(null, 3), undefined);
  assert.equal(parsePrecogJudge('{"same": 1, "why": "' + "あ".repeat(60) + '"}', 3)?.why.length, 40, "訳は40字まで");
});
t("判定の率（v1.3）: 当たりは候補の出どころで数える・読めない答えと広い指摘は分母から外す・候補なしは外れ", () => {
  const cand = (src: PrecogPrior["src"], id: number) => ({ src, id, sim: 0.6, text: "x" });
  const rows = [
    { ids: [1], said_at: at(SAID), kinds: ["no_measure"], cands: [cand("found_gap", 1), cand("weakness", 2)], same: 2, why: "" },
    { ids: [2], said_at: at(SAID), kinds: ["no_measure"], cands: [cand("flow_red", 3)], same: 1, why: "" },
    { ids: [3], said_at: at(SAID), kinds: ["no_measure"], cands: [cand("found_gap", 4)], same: null, why: "" },
    { ids: [4], said_at: at(SAID), kinds: ["no_measure"], cands: [cand("found_gap", 5)], same: undefined, why: "" },
    { ids: [5], said_at: at(SAID), kinds: ["no_measure"], cands: [], same: undefined, why: "" },
    { ids: [6], said_at: at(SAID), kinds: ["no_measure"], cands: [cand("found_gap", 6)], same: null, broad: true, why: "" },
  ];
  const r = precogJudgedRateOf(rows);
  assert.equal(r.n, 4, "読めない1つと広い1つを外す（候補なしは外れで分母に残す）");
  assert.equal(r.hits, 2); assert.equal(r.unread, 1); assert.equal(r.noCand, 1); assert.equal(r.broad, 1);
  assert.equal(r.pct, 50);
  assert.deepEqual(r.bySrc, { found_gap: 0, weakness: 1, flow_red: 1 });
  assert.equal(precogJudgedRateOf([]).pct, null);
});

console.log(`precog-rate: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
