// 実行: npx tsx scripts/lib/__tests__/second-takeuchi-thoughts.test.ts
// 2026-12-24 作業員W1（台帳 #1613／#1624）: ②考えの最初の種（軸9・原則10・足した11＝12/25 #1667 で順番3本・12/26 #1763 で順番1本）と、根拠の記録の id への引き直し（合成の id だけ）
import { seedThoughts, workThoughts, thoughtRows, thoughtEmbedText, isWorkThought, ST2_THOUGHT_READERS, ST2_WORK_READERS, ST2_WORK_SCENE, ST2_NOT_WORK_CS } from "../second-takeuchi-thoughts";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AXES, PRINCIPLES } from "../takeuchi-model";
import { ST2_THOUGHT_ID_RE } from "../../../app/lib/second-takeuchi-records";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const seeds = seedThoughts();
console.log("種");
t("軸9・原則10・足した11（書き方4・順番7）", seeds.length === AXES.length + PRINCIPLES.length + 11 && seeds.filter((s) => s.kind === "style").length === 4 && seeds.filter((s) => s.kind === "order").length === 7, String(seeds.length));
// 2026-12-26 作業員W1（#1763・KB a033d71a・be51dbe5）: 今の状況→今回返す事→次の予想は「順に行う手」の形（分かれ道でない＝when_no は無い）・場面を限らない
{
  const sn = seeds.find((s) => s.id === "or:situation_then_next");
  t("順に読む考え（今の状況→今回返す事→次の予想）: 順番の種類・場面を限らない・根拠は RAG と地図の決め", !!sn && sn.kind === "order" && sn.scenes.length === 0 && sn.kb8.join() === "a033d71a,be51dbe5" && sn.when_no === null && !!sn.when_yes);
  t("言い分に3つの段がこの順で出る（今の状況 → 今回 → 次の予想）", !!sn && sn.statement.indexOf("今の状況") >= 0 && sn.statement.indexOf("今の状況") < sn.statement.indexOf("今回") && sn.statement.indexOf("今回") < sn.statement.indexOf("次の予想"), sn?.statement);
}
// 2026-12-25 作業員W1（#1667 ③・当てはめの輪 (e) の正解の考え）: 足した順番の考え3つは分かれ道の形（両側）・根拠は試験の問題の決め
{
  const pr = seeds.find((s) => s.id === "or:promise_then_aix"), ck = seeds.find((s) => s.id === "or:check_before_estimate"), pl = seeds.find((s) => s.id === "or:place_after_date_fixed");
  t("順番の考え3つがある（約束の返信が先か・見積の前の確認・日にちが決まったら待ち合わせ）", !!pr && !!ck && !!pl && [pr, ck, pl].every((s) => s!.kind === "order"));
  t("約束の返信と見積の前の確認は分かれ道（when_yes と when_no の両方）", !!pr?.when_yes && !!pr?.when_no && !!ck?.when_yes && !!ck?.when_no);
  t("根拠の決め（初期費用は返信が先 a55046e1・7日以上は確認が先 72696e93・待ち合わせが先 5cb26143）", !!pr?.kb8.includes("a55046e1") && !!ck?.kb8.includes("72696e93") && !!ck?.kb8.includes("aa2c50ef") && pl?.kb8.join() === "5cb26143");
  t("持ち込みの見積の決め 7b18f795 は両方の考えの根拠（約束が先・確認が先）", !!pr?.kb8.includes("7b18f795") && !!ck?.kb8.includes("7b18f795"));
}
t("id は表の CHECK の形・重ならない", seeds.every((s) => ST2_THOUGHT_ID_RE.test(s.id)) && new Set(seeds.map((s) => s.id)).size === seeds.length, seeds.filter((s) => !ST2_THOUGHT_ID_RE.test(s.id)).map((s) => s.id).join());
t("軸は ax:・原則は pr:（takeuchi-model の id のまま）", AXES.every((a) => seeds.some((s) => s.id === `ax:${a.id}` && s.kind === "axis")) && PRINCIPLES.every((p) => seeds.some((s) => s.id === `pr:${p.id}` && s.kind === "principle" && s.rank === p.rank)));
t("根拠の id は8字の小文字の16進だけ", seeds.every((s) => [...s.kb8, ...s.q8].every((x) => /^[0-9a-f]{8}$/.test(x))));
t("段の軸に「申込したことある人」の決めを足した", seeds.find((s) => s.id === "ax:stage")!.kb8.includes("337c7690"));
t("軸の値は axis_values に（文の言い換えをしない）", JSON.stringify(seeds.find((s) => s.id === "ax:timing")!.axis_values) === JSON.stringify({ values: AXES.find((a) => a.id === "timing")!.values }));
t("足した考えは根拠の決めを持つ（何卒・見積の次の一手）", seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.kb8.join() === "8ab7558d,8a8f4004" && seeds.find((s) => s.id === "or:estimate_next_by_stage")!.q8.join() === "e9af6c50");
t("何卒の考えは付ける時・付けない時の両方を持つ", !!seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.when_yes && !!seeds.find((s) => s.id === "st:nanitozo_by_end_role")!.when_no);

console.log("表の行");
{
  const kbFull = new Map([["8ab7558d", "8ab7558d-0000-4000-8000-000000000001"], ["8a8f4004", "8a8f4004-0000-4000-8000-000000000002"], ["238d40e8", "238d40e8-0000-4000-8000-000000000003"]]);
  const qFull = new Map([["674d88cc", "674d88cc-0000-4000-8000-000000000004"]]);
  const recId = new Map([["kb:8ab7558d-0000-4000-8000-000000000001", 11], ["kb:8a8f4004-0000-4000-8000-000000000002", 12], ["oq:674d88cc-0000-4000-8000-000000000004", 14]]);
  const { rows, noEvidence, badId } = thoughtRows(seeds, { kbFull, qFull, recId });
  const nan = rows.find((r) => r.id === "st:nanitozo_by_end_role");
  t("根拠の記録の id（決め2つ）", !!nan && nan.evidence_record_ids.join() === "11,12" && nan.kb_ids.length === 2 && nan.status === "hypothesis");
  const blank = rows.find((r) => r.id === "st:blank_after_greeting");
  t("決めの記録が無くても答えの記録があれば入る（kb_ids は引けた決めの uuid）", !!blank && blank.evidence_record_ids.join() === "14" && blank.kb_ids.join() === "238d40e8-0000-4000-8000-000000000003");
  t("根拠の記録が1つも無い考えは入れない（表の CHECK と同じ）", noEvidence.includes("st:greeting_overnight") && !rows.some((r) => r.id === "st:greeting_overnight") && rows.every((r) => r.evidence_record_ids.length >= 1));
  t("読む所は4つ・作った人の印", rows.every((r) => r.readers.join() === ST2_THOUGHT_READERS.join() && r.created_by === "second-takeuchi-import --thoughts"));
  t("id の形の違う種・重なりは入れない", thoughtRows([{ ...seeds[0], id: "ax:Bad-Id" }, seeds[0], seeds[0]], { kbFull, qFull, recId }).badId.join() === "ax:Bad-Id," + seeds[0].id && badId.length === 0);
}

// 2026-12-26 統括役（台帳 #1827・KB f0245bdf）: 竹内さんが仕事を頼む時の考え方（場面 work・重み em:）。お客様の番の29本とは別の束・同じ表
console.log("仕事の進め方");
{
  const w = workThoughts();
  const P0 = new Set(["75e7121d", "d16cfe1b", "8805bd74", "2e164f41", "d923859f", "80b32481", "415c8259", "57dc5b01", "8b0ff31f", "c645508d"]);
  t("16本（12/26 #1827 の12＋#1763 の3＋12/27 原因の見つけ方 1）・全部 重み（emphasis）・id は em:・表の CHECK の形・重ならない", w.length === 16 && w.every((x) => x.kind === "emphasis" && x.id.startsWith("em:") && ST2_THOUGHT_ID_RE.test(x.id)) && new Set(w.map((x) => x.id)).size === 16, w.map((x) => x.id).join());
  t("場面は work だけ・読む所は統括役・問いの予想・報告（試験と毎朝の自己改善は読まない）", w.every((x) => x.scenes.join() === ST2_WORK_SCENE && (x.readers ?? []).join() === "conductor,question,report") && !ST2_WORK_READERS.includes("exam") && !ST2_WORK_READERS.includes("self_improve"));
  t("お客様の番の30本（seedThoughts）に混ざらない・id も重ならない", seeds.every((x) => !isWorkThought(x)) && w.every((x) => isWorkThought(x)) && !w.some((x) => seeds.some((y) => y.id === x.id)) && seeds.length === 30);
  // 2026-12-26 作業員W1（#1763・KB 632f50ea・be51dbe5・bbf36ee2・454664c1）: 根本・地図・連携の考え方の3本（根拠は全部 P1＝rank 1）
  {
    const ma = w.find((x) => x.id === "em:map_axis_check"), el = w.find((x) => x.id === "em:exam_linkage"), sf = w.find((x) => x.id === "em:self_find");
    t("#1763 の3本: 地図を軸の点検・試験は連携を数える・自分で見つける（根拠の決め）", !!ma && !!el && !!sf && ma.kb8.join() === "632f50ea,be51dbe5" && el.kb8.join() === "bbf36ee2" && sf.kb8.includes("454664c1"));
    t("#1763 の3本は P1 の決めだけ＝rank 1（P0 の根本 75e7121d は持たない）", [ma, el, sf].every((x) => !!x && x.rank === 1 && !x.kb8.includes("75e7121d")));
    t("地図を軸の点検は4つ（土台・連携・統括・把握）を言う・試験は4つの段（持つ・届く・使う・反映）を言う", !!ma && ["土台", "連携", "統括", "把握"].every((k) => ma.statement.includes(k)) && !!el && ["持った", "届いた", "使った", "反映した"].every((k) => el.statement.includes(k)));
    t("自分で見つけた物を台帳に入れるのは統括役（当たらない時に書く）", !!sf?.when_no && sf.when_no.includes("統括役"));
  }
  // 2026-12-27 統括役（竹内さん「このように原因見つけていく考え　第二の竹内も持つように」・KB ecfbebff・6b7250db・b3c18415）
  {
    const cb = w.find((x) => x.id === "em:cause_by_numbers");
    t("12/27 原因の見つけ方: 根拠は ecfbebff・6b7250db・b3c18415（全部 P1＝rank 1）", !!cb && cb.kb8.join() === "ecfbebff,6b7250db,b3c18415" && cb.rank === 1);
    t("原因の見つけ方は 土台→届き→判断 の順・本番 DB の数・先読み・試算・柔らかく を言う", !!cb && ["流れの土台", "届き", "判断", "本番 DB", "先読み", "試算", "柔らかく"].every((k) => cb.statement.includes(k)) && cb.statement.indexOf("流れの土台") < cb.statement.indexOf("届き（") && cb.statement.indexOf("届き（") < cb.statement.indexOf("判断（"));
    t("当たらない時も「直した後に同じ物差しで効きを測る」を残す", !!cb?.when_no && cb.when_no.includes("同じ物差し"));
  }
  t("どれも根拠の決め（8字の16進）と当たる時を持つ", w.every((x) => x.kb8.length >= 1 && x.kb8.every((k) => /^[0-9a-f]{8}$/.test(k)) && !!x.when_yes), w.filter((x) => !x.kb8.length || !x.when_yes).map((x) => x.id).join());
  t("rank は根拠の決めの段（P0 を1つでも持てば 0・無ければ 1）", w.every((x) => x.rank === (x.kb8.some((k) => P0.has(k)) ? 0 : 1)), w.filter((x) => x.rank !== (x.kb8.some((k) => P0.has(k)) ? 0 : 1)).map((x) => x.id).join());
  t("竹内さんの言った4つ（根本から・土台から細かく・全部の記録で・つなぐ）が入っている", ["em:root_first", "em:foundation_subdivide", "em:all_history", "em:connect_first"].every((id) => w.some((x) => x.id === id)));
  t("今日の決め（指示は最善の方法を先に f0245bdf）と根本の P0（75e7121d）が根拠にある", w.find((x) => x.id === "em:best_way_first")!.kb8.includes("f0245bdf") && w.find((x) => x.id === "em:root_first")!.kb8.includes("75e7121d"));
  const kbFull = new Map([["75e7121d", "75e7121d-0000-4000-8000-000000000011"]]);
  const recId = new Map([["kb:75e7121d-0000-4000-8000-000000000011", 10000]]);
  const { rows: wr, noEvidence: wn } = thoughtRows(w, { kbFull, qFull: new Map(), recId });
  const root = wr.find((r) => r.id === "em:root_first");
  t("表の行: 読む所は仕事の進め方の3つ・場面 work・根拠の記録の id", !!root && root.readers.join() === "conductor,question,report" && root.scenes.join() === "work" && root.evidence_record_ids.join() === "10000" && wn.length === w.length - 1);
  const sr = thoughtRows(seeds, { kbFull: new Map([["8ab7558d", "8ab7558d-0000-4000-8000-000000000001"]]), qFull: new Map(), recId: new Map([["kb:8ab7558d-0000-4000-8000-000000000001", 11]]) }).rows;
  t("表の行: お客様の番の考えの読む所は今まで通り4つ", sr.length >= 1 && sr.every((r) => r.readers.join() === ST2_THOUGHT_READERS.join()));
  const tx = thoughtEmbedText({ name: "名", statement: "言い分", when_yes: "当", when_no: null });
  t("埋め込みの文: 名前・言い分・当たる時（無い欄は入れない）", tx === "名\n言い分\n当たる時: 当");
  t("絞りの値は場面 work を含む配列の形（PostgREST の cs）", ST2_NOT_WORK_CS === "{work}");
}

// 自己点検（構造）: 考えの表を読む台本は、お客様の番だけを読むなら work の絞りを付ける。全部を読んでよいのは統括役の入口・取り込み・問いの予想だけ
console.log("表を読む台本の見張り");
{
  const root = join(__dirname, "..", "..", "..");
  // 2027-01-02 作業員W1（#1667）: 第2の竹内の輪（scripts/st2-loop.ts）は問いの予想を取り込みと同じ関数で作り直す（仕事の進め方の問いも入る）＝全部を読んでよい所。
  //   本番の番（お客様の番）の外れの候補は lib（scripts/lib/st2-loop.ts の actThoughtCandidates）が場面 work の考えを外す（試験 st2-loop.test が見る）
  const ALL_OK = new Set(["scripts/ask-second-takeuchi.ts", "scripts/second-takeuchi-import.ts", "app/lib/second-takeuchi-import-server.ts", "scripts/st2-loop.ts"]);
  const MUST_FILTER = ["scripts/thought-problem-seeds.ts", "scripts/thought-problems-exam.ts", "scripts/strategy-kb-link.ts"];
  const files: string[] = [];
  for (const d of ["scripts", "scripts/lib", "app/lib"]) {
    const dir = join(root, d);
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) if (n.endsWith(".ts")) files.push(`${d}/${n}`);
  }
  const readers = files.filter((p) => /from\("takeuchi_thoughts"\)\s*\.select\(/.test(readFileSync(join(root, p), "utf8")));
  const bad = readers.filter((p) => !ALL_OK.has(p) && !readFileSync(join(root, p), "utf8").includes(`.not("scenes", "cs", ST2_NOT_WORK_CS)`));
  t("表を読む台本は全部、work の絞りを付けるか、全部を読んでよい所", readers.length >= 6 && bad.length === 0, `読む ${readers.length}・絞りの無い ${bad.join(",")}`);
  t("お客様の番を読む3つ（試験の種・試験の考え・作戦の表）は絞りを付けている", MUST_FILTER.every((p) => readers.includes(p) && readFileSync(join(root, p), "utf8").includes(`.not("scenes", "cs", ST2_NOT_WORK_CS)`)), MUST_FILTER.filter((p) => !readers.includes(p)).join());
  t("悪い入力: 絞りの無い新しい読み口は見張りに引っかかる", (() => { const src = `sb.from("takeuchi_thoughts").select("id")`; return /from\("takeuchi_thoughts"\)\s*\.select\(/.test(src) && !src.includes(`.not("scenes", "cs", ST2_NOT_WORK_CS)`); })());
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
