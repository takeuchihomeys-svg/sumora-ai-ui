// scripts/rag-map-compare.ts — 統括の判断の引き方の比べ A0／A1（台帳 #1726・LLM 0・DB 0・本文なし・会話 id は出さない）
//
// 2026-12-25 作業員W2（統括役 12/25 10時すぎ #1726）: 全部の記録の表（scripts/full-record-turns.ts の出力＝竹内さんの番・申込より前）だけで、
//   A0 引かない／A1 地図の位置（駅＋分かれ道＋場面＋合図→少なければ上の段へ）を同じ物差しで比べる（純関数は scripts/lib/rag-map-compare.ts）。
//   ついでに番ごとの行き先の印（24時間の返事・14日の内覧・30日の申込・7日の止まり）と印の揺れを <exam-cache>/full-record/turn-outcomes.jsonl に書く
//   （W1 の #1727 の H4 行き先・H5 順番が読む・突き合わせは会話の頭8字＋番の時刻 at・関数は scripts/lib/turn-outcomes.ts）。
// 実行: npx tsx scripts/rag-map-compare.ts [--dir=<exam-cache の full-record>] [--out=<結果の json>] [--no-outcomes]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { OUTCOME_LABELS, LABEL_NOISE_NOTE, labelNoiseOf, nearActsOf, turnOutcomeOf, type Milestones } from "./lib/turn-outcomes";
import { BACKOFF, DEFAULT_OPTS, GRAINS, GRAIN_NOTE, METHODS, MISS_NOTE, brierTable, compareRecords, convBootstrap, hitAt, hitDiff, hitTable, missTable, sliceTable, type CmpTurn, type CompareOpts, type EvalRec } from "./lib/rag-map-compare";
// 2026-12-25 作業員W2（統括役 12/25 12時台「地図に版を付けて…版が変わったら表を版ごとに分けて出す」）: 見出しに表の地図の版（A1 の鍵＝表の駅・分かれ道はこの版の物）
import { currentMapVocab, tableMapVersionOf } from "./lib/route-map-version";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** scripts/lib/llm-cassette.examCacheRoot と同じ決まり（LLM の口を読み込まないために写した） */
function cacheRoot(): string {
  const e = String(process.env.EXAM_CACHE_DIR ?? "").trim();
  if (e) return resolve(e);
  try { return join(dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim()), ".claude", "exam-cache"); }
  catch { return resolve("scripts/.exam-cache"); }
}
const dir = arg("dir") || join(cacheRoot(), "full-record");
const readJsonl = <T>(f: string): T[] => readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

function main() {
  const turnsAll = readJsonl<CmpTurn>(join(dir, "turns.jsonl"));
  const convs = readJsonl<{ conv: string; milestones?: Milestones }>(join(dir, "convs.jsonl"));
  const summary = JSON.parse(readFileSync(join(dir, "summary.json"), "utf8")) as { at?: string; mapVersion?: unknown };
  const snapshotMs = Date.parse(summary.at ?? "");
  if (!Number.isFinite(snapshotMs)) throw new Error("summary.json の at が読めない（表を作った時刻）");
  const ms = new Map(convs.map((c) => [c.conv, c.milestones ?? {}]));
  const turns = turnsAll.filter((t) => t.scope === "in");
  const map = tableMapVersionOf(summary, turns, currentMapVocab());
  const L: string[] = [];
  L.push(`# 統括の判断の引き方の比べ A0／A1（#1726・LLM 0・DB 0）表 ${summary.at}（${dir}・地図の版 ${map.v}＝${map.note}）・竹内さんの番（申込より前）${turns.length}・会話 ${new Set(turns.map((t) => t.conv)).size}`);

  // ── 番ごとの行き先の印（W1 #1727 も読む） ──
  if (!argv.includes("--no-outcomes")) {
    const byConv = new Map<string, CmpTurn[]>();
    for (const t of turns) { if (!byConv.has(t.conv)) byConv.set(t.conv, []); byConv.get(t.conv)!.push(t); }
    const rows = turns.map((t) => ({ conv: t.conv, n: t.n, at: t.at, ...turnOutcomeOf(t, ms.get(t.conv), snapshotMs), noise: labelNoiseOf(t), near72: nearActsOf(t, byConv.get(t.conv) ?? [], 72), act: t.act }));
    const f = join(dir, "turn-outcomes.jsonl");
    writeFileSync(f, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const cnt = (lab: (typeof OUTCOME_LABELS)[number]) => { const k = rows.filter((r) => r[lab] === true).length, u = rows.filter((r) => r[lab] === null).length; return `${lab} 陽 ${k}・陰 ${rows.length - k - u}・まだ ${u}`; };
    L.push(`行き先の印（${f}・${rows.length}番）: ${OUTCOME_LABELS.map(cnt).join("｜")}`);
    const nz = new Map<string, number>(); for (const r of rows) for (const x of r.noise) nz.set(x, (nz.get(x) ?? 0) + 1);
    L.push(`正解の印の揺れ（落とさず別に数える）: ${[...nz.entries()].map(([k, v]) => `${LABEL_NOISE_NOTE[k as keyof typeof LABEL_NOISE_NOTE]} ${v}`).join("・")}（ピッカー空・pickup_type 空は表に無い＝作り直しで足す）`);
  }

  const run = (o: CompareOpts) => compareRecords(turns, ms, snapshotMs, o);
  const show = (name: string, recs: EvalRec[]) => {
    const h = hitTable(recs);
    L.push(`\n## ${name}（数えた番 ${recs.length}・会話 ${new Set(recs.map((r) => r.conv)).size}）`);
    for (const g of GRAINS) L.push(`  ${GRAIN_NOTE[g]}: ${METHODS.map((m) => `${m} ${g === "path" ? `1つ目 ${h[m][g][0]}%` : `1〜4つ目 ${h[m][g].join("/")}%`}`).join("　")}`);
    const lv = new Map<string, number>(); for (const r of recs) lv.set(r.level, (lv.get(r.level) ?? 0) + 1);
    L.push(`  A1 が使った段: ${[...BACKOFF, "G"].map((k) => `${k} ${lv.get(k) ?? 0}`).join("・")}`);
  };

  const recs = run(DEFAULT_OPTS);
  show("主: 他の会話の事例だけ（流れは別に渡る＝事例の効き）・段の最少 5・縮め 5", recs);
  const ci = (f: (xs: ReadonlyArray<EvalRec>) => number | null) => { const c = convBootstrap(recs, f); return c.lo === null || c.hi === null ? "—" : `${Math.round(c.lo * 10) / 10}〜${Math.round(c.hi * 10) / 10}`; };
  L.push(`  A1−A0 の差（点・会話で束ねたブートストラップ 1000回の95%）: 返信の型 2つ目まで ${ci(hitDiff("kind", 2))}・ボタン 2つ目まで ${ci(hitDiff("button", 2))}・道 1つ目 ${ci(hitDiff("path", 1))}`);
  L.push(`  A1 の幅: 返信の型 2つ目まで ${ci(hitAt("A1", "kind", 2))}%・ボタン 2つ目まで ${ci(hitAt("A1", "button", 2))}%`);
  const bt = brierTable(recs);
  L.push(`  行き先の Brier（小さいほど良い・A0＝いつも同じ割合）: ${OUTCOME_LABELS.map((lab) => `${lab} n${bt[lab].n} 陽${bt[lab].base}% A0 ${bt[lab].A0} → A1 ${bt[lab].A1}（技量 ${bt[lab].skill}%）`).join("｜")}`);
  for (const lab of OUTCOME_LABELS) {
    const c = convBootstrap(recs.filter((r) => r.y[lab] !== null && r.pred.A0[lab] !== undefined), (xs) => {
      const b = (m: "A0" | "A1") => xs.reduce((s, r) => s + (r.pred[m][lab]! - (r.y[lab] ? 1 : 0)) ** 2, 0) / xs.length;
      const b0 = b("A0"); return b0 ? (1 - b("A1") / b0) * 100 : null;
    }, 500);
    L.push(`    ${lab} の技量の95%: ${c.lo === null ? "—" : `${Math.round(c.lo * 10) / 10}〜${Math.round(c.hi! * 10) / 10}%`}`);
  }
  const mt = missTable(recs);
  L.push(`  A1 の1つ目の外れの型（返信の型の粒・外れ ${mt.reduce((s, x) => s + x.n, 0)}）: ${mt.map((x) => `${MISS_NOTE[x.type].split("（")[0]} ${x.n}（${x.pctOfMiss}%）`).join("・")}`);
  const sl = (name: string, f: (r: EvalRec) => string, top = 8) => L.push(`  ${name}（上位2つ目まで A0→A1・返信の型｜ボタン）: ${sliceTable(recs, f, top).map((x) => `${x.key} n${x.n} ${x.kind2[0]}→${x.kind2[1]}｜${x.button2[0]}→${x.button2[1]}`).join("・")}`);
  sl("駅ごと", (r) => r.station);
  sl("場面ごと", (r) => r.scene);
  sl("書き手の確かさ", (r) => (r.writerSrc === "device" ? "端末で確か" : "文の癖の推定"), 2);
  sl("印の揺れ", (r) => (r.noise.includes("pair") ? "返信＋AIX の組" : r.noise.includes("aix_no_press") ? "押した記録の無い AIX" : "1つの手"), 3);
  sl("月ごと", (r) => r.at.slice(0, 7), 8);

  const allPast = run({ ...DEFAULT_OPTS, otherConvOnly: false });
  show("参考: 同じ会話の前の番も引く（流れと重なる）", allPast);
  for (const mp of [3, 10]) show(`感度: 段の最少 ${mp}`, run({ ...DEFAULT_OPTS, minPast: mp }));

  // 出力の名に表の地図の版（版が変わった表の結果は別のファイル）
  const out = arg("out") || join(cacheRoot(), "rag-compare", `A0A1-${new Date(snapshotMs + 9 * 3_600_000).toISOString().slice(0, 10)}-${map.v}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), table: summary.at, map: { v: map.v, how: map.how, current: map.current, note: map.note, dir }, n: recs.length, opts: DEFAULT_OPTS, hit: hitTable(recs), brier: bt, miss: mt, hitAllPast: hitTable(allPast) }, null, 1));
  L.push(`\n結果: ${out}`);
  console.log(L.join("\n"));
  if (!existsSync(out)) process.exitCode = 1;
}
main();
