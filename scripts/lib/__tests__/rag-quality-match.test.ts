// scripts/lib/__tests__/rag-quality-match.test.ts — RAG の外れの3つの分け・文書の側の欄の型・返信の一致との比べ（台帳 #1889・2026-12-30 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/rag-quality-match.test.ts（リポジトリの根から）・値は全部作り物（会話の id も番の id も）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RAG_MATCH_HIT, RAG_MISS_KINDS, RAG_SHAPE_KINDS, ragMatchLines, ragMatchSplitOf, ragMissKindOf, ragMissLines, ragMissSplitOf, ragPoolFilterDropOf, ragShapeKindOf,
  ragTopOracleOf, ragTurnFileRowsOf, ragTurnMarkOf, ragTurnScoreOf, ragUndecided, ragWatchMatchOf,
  type RagRow, type RagTurnFileItem, type RagTurnScore,
} from "../rag-quality";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");
const hitS = (rank: number): RagTurnScore => ({ state: "decided", hit: true, hit1: rank === 1, rank, oracleSim: 0.8, bestSim: 0.8, censoredAt: null });
const missS = (rank: number | null): RagTurnScore => ({ state: "decided", hit: false, hit1: false, rank, oracleSim: 0.8, bestSim: 0.6, censoredAt: null });

// ① 一致の印（reply_match_28d と同じ線: owner-model-metrics の TEXT_HIT・竹内さんの番・na と空は数えない）
{
  ok(ragWatchMatchOf("same", "takeuchi") === true && ragWatchMatchOf("same_meaning", "takeuchi") === true, "same と same_meaning は一致");
  ok(ragWatchMatchOf("partial", "takeuchi") === false && ragWatchMatchOf("different", "takeuchi") === false, "partial と different は一致でない");
  ok(ragWatchMatchOf("na", "takeuchi") === null && ragWatchMatchOf(null, "takeuchi") === null && ragWatchMatchOf("  ", "takeuchi") === null, "na と空は数えない");
  ok(ragWatchMatchOf("same", "other") === null && ragWatchMatchOf("same", null) === null, "書き手が竹内さんでない番は数えない");
  const src = readFileSync(join(ROOT, "scripts/lib/owner-model-metrics.ts"), "utf8");
  const m = src.match(/const TEXT_HIT = new Set\(\[([^\]]*)\]\)/);
  ok(!!m, "源: owner-model-metrics の TEXT_HIT が読める");
  const theirs = new Set((m?.[1] ?? "").split(",").map((x) => x.trim().replace(/^"|"$/g, "")).filter(Boolean));
  ok(theirs.size === RAG_MATCH_HIT.size && [...theirs].every((x) => RAG_MATCH_HIT.has(x)), "源: 一致の線が reply_match_28d（TEXT_HIT）と同じ");
  ok(/eq\("verdict_detail->>staff_writer", "takeuchi"\)/.test(src) && /neq\("verdict", "na"\)/.test(src), "源: reply_match_28d は staff_writer=takeuchi・na を外す");
}

// ② 外れの3つの分け（絞りを先に・次に順位・残りは引けていない）
{
  ok(ragMissKindOf(hitS(3), false) === null && ragMissKindOf(hitS(3), true) === null, "当たりは分けない（絞りがあっても）");
  ok(ragMissKindOf(ragUndecided("no_gold"), true) === null, "決められない番は分けない");
  ok(ragMissKindOf(missS(15), true) === "filter_drop", "絞りで落ちた正解があれば絞り（順位より先）");
  ok(ragMissKindOf(missS(15), false) === "below_rank", "引いた中にあるが上位 k の外＝線より下の順位");
  ok(ragMissKindOf(missS(null), false) === "not_fetched", "引いた中に無い＝引けていない");
  ok(RAG_MISS_KINDS.join(",") === "not_fetched,filter_drop,below_rank", "分けは3つ（統括役の順）");
}

// ③ ragTopOracleOf は ragTurnScoreOf と同じ線（作り物の並び 300 通りで、当たり⇔正解が上位 k の id にある・決まる⇔正解の id がある）
{
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let agree = 0, cases = 0;
  for (let c = 0; c < 300; c++) {
    const ids = Array.from({ length: 10 }, (_, i) => `r${i}`);
    const conv = (i: number) => (rnd() < 0.15 ? "conv-self" : `conv-${i}`);
    const prod: RagRow[] = ids.filter(() => rnd() < 0.7).map((id, i) => ({ id, sim: 1 - i * 0.05, conv: conv(i) }));
    const gold: RagRow[] = ids.filter(() => rnd() < 0.8).map((id, i) => ({ id, sim: Math.round(rnd() * 100) / 100, conv: conv(i), lineSim: rnd() }));
    const k = 1 + Math.floor(rnd() * 5);
    const line = rnd() < 0.5 ? null : 0.4;
    const o = { prod, gold, convId: "conv-self", k, line, leak: "conversation" as const };
    const s = ragTurnScoreOf(o);
    const t = ragTopOracleOf(o);
    cases++;
    const same = s.state === "decided" ? t.oracleId !== null && s.hit === t.topIds.includes(t.oracleId) : t.oracleId === null;
    if (same) agree++;
  }
  ok(cases === 300 && agree === 300, `正解と上位 k の id は採点と同じ線（${agree}/${cases}）`);
  const t = ragTopOracleOf({ prod: [{ id: "a", sim: 0.9, conv: "conv-self" }, { id: "b", sim: 0.8 }, { id: "c", sim: 0.7 }], gold: [{ id: "a", sim: 0.99, conv: "conv-self" }, { id: "c", sim: 0.9 }], convId: "conv-self", k: 1, line: null, leak: "conversation" });
  ok(t.oracleId === "c" && t.topIds.join(",") === "b", "漏れの守りで同じ会話の行は正解にも上位にも入れない");
}

// ④ 文書の側の欄の型（絞りの外の外れだけ・駅が無い番・段が分からない・正解の段が違う・上位に段の違う行・同じ形の欄が無い）
{
  const base = { kind: "below_rank" as const, station: true, turnStage: "proposing", oracleStage: "proposing", topStages: ["proposing", "proposing"] };
  ok(ragShapeKindOf({ ...base, kind: null }) === null && ragShapeKindOf({ ...base, kind: "filter_drop" }) === null, "当たりと絞りの外れは型を付けない");
  ok(ragShapeKindOf({ ...base, station: false }) === "no_station", "番に駅が無い");
  ok(ragShapeKindOf({ ...base, oracleStage: null }) === "stage_unknown" && ragShapeKindOf({ ...base, turnStage: " " }) === "stage_unknown", "段が分からない");
  ok(ragShapeKindOf({ ...base, oracleStage: "hearing" }) === "oracle_other_stage", "正解の行の段が番と違う");
  ok(ragShapeKindOf({ ...base, topStages: ["proposing", "hearing"] }) === "stage_can_sort", "上位に段の違う行＝段の欄で並べ直せば届きうる");
  ok(ragShapeKindOf(base) === "no_field", "正解も上位も番と同じ段＝文書の側に同じ形の欄が無い");
  ok(ragShapeKindOf({ ...base, topStages: ["proposing", null, ""] }) === "no_field", "段の無い上位の行は段で分けられない（同じ扱い）");
  const norm = (s: string) => (s === "condition_hearing" ? "hearing" : s);
  ok(ragShapeKindOf({ ...base, turnStage: "hearing", oracleStage: "condition_hearing", topStages: ["hearing"], norm }) === "no_field", "段の言い換えは norm でそろえる");
  ok(ragShapeKindOf({ ...base, kind: "not_fetched" }) === "no_field", "引けていない外れにも型を付ける");
  ok(RAG_SHAPE_KINDS.length === 5, "型は5つ");
}

// ⑤ 返信の手本の段階の絞り（filter_states）で落ちた正解
{
  const pool = [
    { id: "p1", sim: 0.9, conv: "c1", gold: 0.5, state: "proposing" },
    { id: "h1", sim: 0.85, conv: "c2", gold: 0.9, state: "hearing" },
    { id: "p2", sim: 0.8, conv: "c3", gold: 0.6, state: "proposing" },
    { id: "s1", sim: 0.75, conv: "conv-self", gold: 0.99, state: "hearing" },
    { id: "h2", sim: 0.3, conv: "c4", gold: 0.95, state: "hearing" },
  ];
  const base = { pool, allowed: ["proposing"], convId: "conv-self", line: 0.5, oracleSim: 0.6, k: 2, fetch: 3 };
  const d = ragPoolFilterDropOf(base);
  ok(d !== null && d.id === "h1" && d.state === "hearing" && d.reach === true, "絞りの外の段の行が正解より近い＝落ちた（同じ会話の行と線の下の行は除く・上位 k に入った）");
  ok(ragPoolFilterDropOf({ ...base, allowed: ["proposing", "hearing"] }) === null, "一番近い行が絞りの中なら落ちていない");
  ok(ragPoolFilterDropOf({ ...base, oracleSim: 0.9 }) === null, "絞りの中の正解と同じ近さなら落ちていない（上の時だけ）");
  ok(ragPoolFilterDropOf({ ...base, k: 1 })?.reach === false, "絞りが無くても上位 k の外なら reach は false");
  ok(ragPoolFilterDropOf({ ...base, fetch: 1 })?.reach === false, "本番の引く数の外なら reach は false");
  ok(ragPoolFilterDropOf({ ...base, line: null })?.id === "h2", "線が無ければ線の下の行も候補");
  ok(ragPoolFilterDropOf({ ...base, pool: pool.map((r) => ({ ...r, gold: r.id === "h1" ? null : r.gold })), line: 0.5 }) === null, "送った文の埋め込みが無い行は候補にしない（次の候補は線の下か同じ会話）");
}

// ⑥ 引けた番と引けなかった番の一致（場面でそろえる・少ない場面はまとめる）
{
  const mk = (scene: string, hit: boolean, nAll: number, nMatch: number) => Array.from({ length: nAll }, (_, i) => ({ scene, hit, match: i < nMatch }));
  // 引けた番が易しい場面（ack）に寄っている作り物: 場面の中では差が 0
  const items = [...mk("ack", true, 40, 32), ...mk("ack", false, 10, 8), ...mk("cost", true, 10, 3), ...mk("cost", false, 40, 12), ...mk("rare", true, 2, 2), ...mk("rare", false, 1, 0)];
  const s = ragMatchSplitOf(items);
  ok(s.n === 103 && s.hit.n === 52 && s.hit.match === 37 && s.miss.n === 51 && s.miss.match === 20, "総数（引けた 52 番・一致 37／引けなかった 51 番・一致 20）");
  ok(s.diffPt === Math.round((37 / 52 - 20 / 51) * 1000) / 10, "そのままの差");
  ok(s.scenes.map((r) => r.scene).join(",") === "ack,cost,ほか" && s.merged.join(",") === "rare", "少ない側が5番未満の場面は「ほか」にまとめる");
  const w = (a: number, b: number) => (a * b) / (a + b);
  const adj = (w(40, 10) * 0 + w(10, 40) * 0 + w(2, 1) * (1 - 0)) / (w(40, 10) + w(10, 40) + w(2, 1));
  ok(s.adjPt === Math.round(adj * 1000) / 10, `場面をそろえた差（${s.adjPt}点）は重み nh·nm/(nh+nm) の平均`);
  ok((s.diffPt ?? 0) > 30 && (s.adjPt ?? 0) < 10, "引けた番が易しい場面に寄ると、そのままの差は大きく、そろえた差は小さい");
  ok(s.hitShare !== null && Math.abs(s.hitShare - 52 / 103) < 1e-9, "引けた番の割合");
  const e = ragMatchSplitOf([]);
  ok(e.n === 0 && e.diffPt === null && e.adjPt === null && e.hitShare === null && e.scenes.length === 0, "番が無い時は数を作らない");
  const only = ragMatchSplitOf(mk("ack", true, 6, 3));
  ok(only.diffPt === null && only.adjPt === null, "引けなかった番が無い時は差を作らない");
  ok(ragMatchSplitOf([{ scene: null, hit: true, match: true }]).scenes[0]?.scene === "ほか", "場面の無い番も数える（少なければ「ほか」）");
  const lines = ragMatchLines("一致（その時にあった行だけ）", s);
  ok(lines.length === 2 && lines[0].includes("引けた番 37/52") && lines[0].includes("場面をそろえた差") && lines[1].includes("ほか＝rare") && !lines.join("").includes("undefined"), "出力の行（本文なし）");
  ok(ragMatchLines("x", e)[0].includes("一致の印のある番なし"), "番が無い時の行");
}

// ⑦ 外れの分けの数えと出力の行・番ごとの結果のファイルの行（番の id と当たりの印・一致の印だけ）
{
  const its = [
    { score: hitS(1), kind: null, shape: null, reach: null },
    { score: missS(null), kind: "not_fetched" as const, shape: "no_field" as const, reach: null },
    { score: missS(20), kind: "below_rank" as const, shape: "stage_can_sort" as const, reach: null },
    { score: missS(null), kind: "filter_drop" as const, shape: null, reach: true },
    { score: missS(null), kind: "filter_drop" as const, shape: null, reach: false },
    { score: ragUndecided("no_gold"), kind: null, shape: null, reach: null },
  ];
  const s = ragMissSplitOf(its);
  ok(s.decided === 5 && s.miss === 4 && s.by.not_fetched === 1 && s.by.below_rank === 1 && s.by.filter_drop === 2 && s.dropReach === 1, "外れ 4（引けていない 1・順位 1・絞り 2・うち上位に入った 1）");
  ok(s.shape.no_field === 1 && s.shape.stage_can_sort === 1 && Object.values(s.shape).reduce((a, b) => a + b, 0) === 2, "欄の型は絞りの外の外れだけ");
  const l = ragMissLines("外れの分け（その時にあった行だけ）", s, 12, null);
  ok(l.length === 2 && l[0].includes("外れ 4/5") && l[0].includes("段階の絞りで落ちた 2（50%）") && l[0].includes("上位12に入った 1") && l[1].includes("絞りの外の外れ 2"), "外れの分けの行");
  ok(ragMissLines("x", ragMissSplitOf([{ score: hitS(2), kind: null, shape: null, reach: null }]), 8)[0].includes("外れなし"), "外れの無い時の行");
  ok(ragTurnMarkOf({ score: hitS(3), kind: null, shape: null }) === "h3" && ragTurnMarkOf({ score: missS(null), kind: "not_fetched", shape: "no_field" }) === "m:not_fetched:-:no_field"
    && ragTurnMarkOf({ score: missS(15), kind: "below_rank", shape: null }) === "m:below_rank:15" && ragTurnMarkOf({ score: ragUndecided("rpc_error"), kind: null, shape: null }) === "u:rpc_error", "印の形");
  const it = (key: string, match: boolean | null, score: RagTurnScore): RagTurnFileItem => ({ key, match, score, kind: score.state === "decided" && !score.hit ? "not_fetched" : null, shape: null });
  const at = { knowledge: [it("msg:t1", true, hitS(2)), it("msg:t2", null, missS(null))], reply_examples: [it("msg:t1", true, missS(null))], aix_examples: [it("msg:t3", false, hitS(1))] };
  const now = { knowledge: [it("msg:t1", true, hitS(1)), it("msg:t2", null, missS(null))], reply_examples: [it("msg:t1", true, hitS(4))], aix_examples: [it("msg:t3", false, hitS(1))] };
  const rows = ragTurnFileRowsOf(at, now);
  const allowed = new Set(["id", "v", "kn", "re", "ax", "kn_now", "re_now", "ax_now"]);
  ok(rows.length === 3 && rows.every((r) => Object.keys(r).every((k) => allowed.has(k))), "ファイルの行は番の id・印・一致の印だけ（ほかの欄を作らない）");
  const t1 = rows.find((r) => r.id === "msg:t1");
  ok(t1?.kn === "h2" && t1?.kn_now === "h1" && t1?.re === "m:not_fetched:-" && t1?.re_now === "h4" && t1?.v === 1, "その時にあった行だけと今の表の印を並べる");
  ok(!("v" in (rows.find((r) => r.id === "msg:t2") ?? {})) && rows.find((r) => r.id === "msg:t3")?.v === 0, "一致の印は数える番だけ（1／0）");
}

// ⑧ 源: 晩の台本は見張りの判定と場面・駅を読み、番ごとの結果は ragTurnFileRowsOf だけで書く・返信の手本は全部の段でも引く
{
  const src = readFileSync(join(ROOT, "scripts/audit-rag-quality.ts"), "utf8");
  ok(src.includes("vd:verdict, sw:verdict_detail->>staff_writer"), "源: 見張りの判定と書き手を読む");
  ok(/select\(`source_key, conversation_id, turn_at, stage, act_kind, aix_type, scene, route_node,/.test(src), "源: 近い番の表の場面と駅を読む");
  ok(src.includes("ragTurnFileRowsOf(itemsAt, items)") && (src.match(/writeFileSync\(/g) ?? []).length === 1, "源: 番ごとの結果のファイルは1か所・ragTurnFileRowsOf の行だけ");
  ok(src.includes("filter_states: WRITER_ALL_STATES"), "源: 返信の手本は全部の段でも引く");
  ok(!/from\("[a-z_]+"\)\.(insert|update|delete)\(/.test(src), "源: DB に書く（insert・update・delete）は無い（書くのは --write の quality_daily の upsert だけ）");
}

console.log(`rag-quality-match: ok ${n}`);
