// 質の仕組みの点検（scripts/lib/quality-chain-health.ts）の遡りの印の比べ（2026-12-11 作業員C）
// 2026-12-25 作業員W1（台帳 #1719）: ① の6本・赤の種類・台帳の口の決まり（受け持ち・上限・順）・晩ごとの赤の続き・流れの点検の判定・読み（1,000行の頁・読めない時）・
//   書く台本 → 晩の予定 → 読み の鎖（書く台本の metric と ① の名簿と読みが同じか）
// 実行: npx tsx scripts/lib/__tests__/quality-chain-health.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
import {
  chainHealth, chainNights, chainRefMs, redStreakOf, qualityChainVerdict, qualityChainFacts, qualityChainHealth, readChainInputs,
  ledgerKeyCovered, planLedgerAdds, ledgerMaxArg, NIGHT_JOBS, LEDGER_TOP_CHECK, QUALITY_CHAIN_LEDGER_MAX, QUALITY_CHAIN_LEDGER_OWNER, CHAIN_RED_NIGHTS,
  type QRow, type LedRow, type ChainNight,
} from "../quality-chain-health";
import { qualityChainNightSteps, nightZeroCostSteps, nightResultsMorningSteps } from "../exam-night-jobs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let fail = 0, pass = 0;
const ok = (name: string, cond: boolean, d?: unknown) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : ""}`); } };

const now = Date.parse("2026-12-10T23:30:00Z"); // 12/11 08:30 JST → 昨夜＝2026-12-10
const cur = (day: string, oldest: string): QRow => ({ day, metric: "brain_dir_loss:cursor", scope: "all", value: 22, n: 1, detail: { oldest, done: false } });
const prog = (day: string, value: number): QRow => ({ day, metric: "root_layer:progress", scope: "all", value, n: 1, detail: { oldest: "2026-09-11T14:01:23Z", done: false } });
const q = (day: string, metric: string, value = 1, scope = "all"): QRow => ({ day, metric, scope, value, n: 100, detail: null });
const JOB_METRICS = ["root_layer:read", "brain_dir_loss:all", "aix_match:all", "fc_health:miss_rate", "aix_text_weak:all", "opener:all", "aix_flip:estimate_sheet:property_check_result"];
const jobs = (day: string) => JOB_METRICS.map((m) => q(day, m));
const jst = (s: string) => Date.parse(`${s}+09:00`);

// ① 同じ行が2つ（2つの読みが同じ行を取った）→ 初回の1行なので進んだ扱い・赤なし
{
  const one = cur("2026-12-10", "2026-11-10T13:08:19Z");
  const p = prog("2026-12-10", 90);
  const h = chainHealth([one, { ...one }, p, { ...p }], [], [], now);
  ok("同じ行2つ: cursor の進まずの赤が出ない", !h.reds.some((r) => r.includes("brain_dir_loss:cursor")));
  ok("同じ行2つ: root_layer:progress の進まずの赤が出ない", !h.reds.some((r) => r.includes("root_layer:progress")));
}
// ② 別の日で oldest が同じ → 進まずの赤が出る
{
  const h = chainHealth([cur("2026-12-10", "2026-11-10T13:08:19Z"), cur("2026-12-09", "2026-11-10T13:08:19Z")], [], [], now);
  ok("別の日で oldest が同じ: 進まずの赤", h.reds.some((r) => r.includes("brain_dir_loss:cursor") && r.includes("進んでいない") && r.includes("2026-12-09")));
  ok("赤の種類: 遡りの進まずは back", h.items.some((x) => x.kind === "back" && x.text.includes("進んでいない")) && h.reds.length === h.items.length);
}
// ③ ① の名簿は7本（F 1・D 5＝12/10 の D の晩の台本の全部・W1 1＝12/25 の行き過ぎの見張り #1729 A）
{
  // 2026-12-27 統括役（#1880）: 輪のつなぎ目の表を足して9本（統括役 1）・書く最初の晩のある物は 12/27 の地図の表と輪のつなぎ目の表の2本
  // 2026-12-27 作業員W1（#598）: 同じ env を逆の既定で読む所の数えを足して10本（W1 3）・書く最初の晩のある物は 12/27 の3本
  // 2026-12-27 作業員W1（#1771）: AIX をデータベースで管理する表（朝の鎖）を足して11本（W1 4）・書く最初の晩のある物は 12/27 の4本
  // 2026-12-28 作業員W2（#1960）: バックデータの毎朝の点検（朝の鎖）を足して12本（W2 1）・書く最初の晩のある物は 12/27 の4本と 12/28 の1本
  // 2026-12-28 作業員W2（#2002 (a)）: 地図の木の追客の枝（晩の鎖）を足して13本（W2 2）・書く最初の晩のある物に 12/29 の1本
  // 2026-12-29 作業員W1（#1677 ③）: 印の置き場の見張り（晩の鎖）を足して14本（W1 5）・書く最初の晩のある物に 12/30 の1本
  // 2026-12-29 作業員W1（#1964 ②）: 駅の想定の表（晩の鎖）を足して15本（W1 6）・書く最初の晩のある物に 12/28 の1本
  // 2026-12-30 作業員W1（#1889）: RAG の効きの数（晩の鎖）を足して16本（W1 7）・書く最初の晩のある物に 12/30 の1本
  // 2026-12-31 統括役（#2045）: 返信の外れの最初に切れたつなぎ（晩の鎖）を足して17本（統括役 2）・書く最初の晩のある物に 12/31 の1本
  // 2026-12-31 統括役（#1965 ①・#2068・作業員W2 の気づき）: 朝の鎖の GRASP_HIT_MORNING_STEP の2つ（grasp:substate・grasp:hit:*）と MAP_TWO_STEP_MORNING_STEP（two_step）を足して20本（W2 5）・書く最初の晩のある物に 12/30 の1本と 12/31 の2本
  // 2027-01-01 作業員W2（#2225・#2184）: 朝の鎖の EXAM_SHADOW_AGREE_MORNING_STEP（exam_shadow_agree）と EXAM_TAKEUCHI_MORNING_STEP（exam_takeuchi:coverage）を足して22本（W2 7）・書く最初の晩のある物に 01/01 と 01/02 の2本
  // 2027-01-02 作業員W1（#1667）: 晩の鎖の第2の竹内の輪（st2_loop:scored_new）を足して23本（W1 8）・書く最初の晩のある物に 01/02 の1本
  // 2027-01-02 統括役（#2253）: 朝の鎖の EXIT_PLAN_MORNING_STEP（exit_chain）を足して24本（統括役 3）・書く最初の晩のある物に 01/02 の1本
  // 2027-01-02 統括役（#2304）: 晩の鎖の決めの札（kb_sit:reach）を足して29本（統括役 4）・書く最初の晩のある物に 01/02 の1本
  ok("①: 名簿は29本（F 1・D 5・W1 12・統括役 4・W2 7）・書く最初の晩のある物は 12/27 の地図の表・輪のつなぎ目の表・逆の既定の数え・AIX の表と 12/28 のバックデータの点検と 12/29 の追客の枝と 12/30 の印の置き場の見張りと 12/28 の駅の想定の表と 12/30 の RAG の効きの数と 12/31 の返信の外れの最初に切れたつなぎと 12/30 の AIX-META の朝の数えと 12/31 の把握の欄ごとの当たりと 12/31 の地図の2段の一手と 01/01 の影の向きの合う率と 01/02 の竹内さんの番の分けと 01/02 の第2の竹内の輪と 01/02 の出口の数と 01/02 の外れの層の表と 01/01 の事実の根の表と 01/01 の土台の穴を台帳へと 01/02 の見立て係の影と決めの札", NIGHT_JOBS.length === 29 && NIGHT_JOBS.filter((j) => j.owner === "W2").length === 7 && NIGHT_JOBS.filter((j) => j.owner === "D").length === 5 && NIGHT_JOBS.filter((j) => j.owner === "F").length === 1 && NIGHT_JOBS.filter((j) => j.owner === "W1").length === 12 && NIGHT_JOBS.filter((j) => j.owner === "統括役").length === 4 && NIGHT_JOBS.filter((j) => j.from).map((j) => j.from).join() === "2026-12-27,2026-12-27,2026-12-27,2026-12-27,2026-12-28,2026-12-29,2026-12-30,2026-12-28,2026-12-30,2026-12-31,2026-12-30,2026-12-31,2026-12-31,2027-01-01,2027-01-02,2027-01-02,2027-01-02,2027-01-02,2027-01-01,2027-01-01,2027-01-02,2027-01-02");
  // 2027-01-02 作業員W1（#2217・#2221）: 3段の印は晩の鍵で書く foundation_gap:*（miss_layer:*・fact_root:* は「今-1日」の day＝0時の前に回った晩に偽の赤）
  ok("①: 外れの層・事実の根・土台の穴の印は foundation_gap:* の3本（段ごとに1本・ほかの段の行に当たらない）", ["foundation_gap:miss_layer", "foundation_gap:fact_root", "foundation_gap:summary"].every((m) => NIGHT_JOBS.filter((j) => j.re.test(m)).length === 1)
    && !NIGHT_JOBS.some((j) => j.re.test("miss_layer:coverage") || j.re.test("fact_root:coverage")));
  const h0 = chainHealth([], [], [], now);
  ok("①: 何も書いていない晩は7本とも job の赤", h0.items.filter((x) => x.kind === "job").length === 7 && h0.line.includes("昨夜の書き 0/7"), h0.line);
  ok("①: 7本とも書いた晩は job の赤なし", !chainHealth(jobs("2026-12-10"), [], [], now).items.some((x) => x.kind === "job"));
  ok("①: 晩の鍵の翌日の日付（JST の日付で書く台本）も昨夜の書き", chainHealth(jobs("2026-12-11"), [], [], now).line.includes("昨夜の書き 7/7"));
  ok("①: 2晩前の行は昨夜の書きにしない", chainHealth(jobs("2026-12-09"), [], [], now).line.includes("昨夜の書き 0/7"));
  const hf = chainHealth(jobs("2026-12-10").filter((r) => !r.metric.startsWith("aix_flip:")), [], [], now);
  ok("①: 行き過ぎの見張りだけ書いていない＝その1本の赤（W1）", hf.reds.length === 1 && hf.reds[0].includes("AIX の順番の行き過ぎ（W1）"), hf.reds);
  const h5 = chainHealth(jobs("2026-12-10").filter((r) => !r.metric.startsWith("opener:")), [], [], now);
  ok("①: 1本だけ書いていない＝その1本の赤（下書きの頭・D）", h5.reds.length === 1 && h5.reds[0].includes("下書きの頭のかしこまり（D）"), h5.reds);
}
// ③b 2026-12-27 作業員W1（#1762・統括役の条件④）: 地図を軸の点検の表は 12/27 の晩から見る（足す前の晩を「書いていない」と数えない）
{
  const at = (s: string) => Date.parse(`${s}+09:00`);
  const now27 = at("2026-12-28T08:30:00"); // 昨夜＝2026-12-27
  // 2026-12-27 作業員W1（#1771）: AIX の表は朝（晩の鍵の翌日の日付）に書く＝12/28 の行で 12/27 の晩の書きになる
  const with27 = [...jobs("2026-12-27"), q("2026-12-27", "map_axis:holes"), q("2026-12-27", "loop:joints"), q("2026-12-27", "env_default:mismatch"), q("2026-12-28", "aix_registry:red", 73, "takeuchi")];
  ok("①b: 12/27 の晩は11本とも書けば赤なし（昨夜の書き 11/11）", chainHealth(with27, [], [], now27).line.includes("昨夜の書き 11/11") && !chainHealth(with27, [], [], now27).items.some((x) => x.kind === "job"), chainHealth(with27, [], [], now27).line);
  const miss = chainHealth([...jobs("2026-12-27"), q("2026-12-27", "loop:joints"), q("2026-12-27", "env_default:mismatch"), q("2026-12-28", "aix_registry:red", 73, "takeuchi")], [], [], now27);
  ok("①b: 地図の表だけ書いていない＝その1本の赤（W1）", miss.reds.length === 1 && miss.reds[0].includes("地図を軸の点検の1枚の表（W1）"), miss.reds);
  // 2026-12-27 統括役（#1880）: 輪のつなぎ目の表だけ書いていない＝その1本の赤（統括役）
  const missLj = chainHealth([...jobs("2026-12-27"), q("2026-12-27", "map_axis:holes"), q("2026-12-27", "env_default:mismatch"), q("2026-12-28", "aix_registry:red", 73, "takeuchi")], [], [], now27);
  ok("①b: 輪のつなぎ目の表だけ書いていない＝その1本の赤（統括役）", missLj.reds.length === 1 && missLj.reds[0].includes("改善の輪のつなぎ目の表（統括役）"), missLj.reds);
  // 2026-12-27 作業員W1（#598）: 逆の既定の数えだけ書いていない＝その1本の赤（W1）
  const missEd = chainHealth([...jobs("2026-12-27"), q("2026-12-27", "map_axis:holes"), q("2026-12-27", "loop:joints"), q("2026-12-28", "aix_registry:red", 73, "takeuchi")], [], [], now27);
  ok("①b: 逆の既定の数えだけ書いていない＝その1本の赤（W1）", missEd.reds.length === 1 && missEd.reds[0].includes("同じ env を逆の既定で読む所の数え（W1）"), missEd.reds);
  // 晩の鍵の翌日の日付（0時を過ぎて書いた晩）も昨夜の書き
  const late = chainHealth([...jobs("2026-12-27"), q("2026-12-27", "map_axis:holes"), q("2026-12-27", "loop:joints"), q("2026-12-28", "env_default:mismatch"), q("2026-12-28", "aix_registry:red", 73, "takeuchi")], [], [], now27);
  ok("①b: 逆の既定の数えを 0時を過ぎて書いた（12/28 の日付）晩も昨夜の書き 11/11", late.line.includes("昨夜の書き 11/11") && !late.items.some((x) => x.kind === "job"), late.line);
  // 2026-12-27 作業員W1（#1771）: AIX の表だけ書いていない＝その1本の赤（W1）・2晩前の朝の行（12/27 の晩より前の日付 12/26）は書きにしない
  const missAr = chainHealth([...jobs("2026-12-27"), q("2026-12-27", "map_axis:holes"), q("2026-12-27", "loop:joints"), q("2026-12-27", "env_default:mismatch"), q("2026-12-26", "aix_registry:red", 73, "takeuchi")], [], [], now27);
  ok("①b: AIX の表だけ書いていない＝その1本の赤（W1）", missAr.reds.length === 1 && missAr.reds[0].includes("AIX をデータベースで管理する表（W1）"), missAr.reds);
  const before = chainHealth(jobs("2026-12-26"), [], [], at("2026-12-27T08:30:00"));
  ok("①b: 書く最初の晩より前（12/26）は地図の表を数えない（昨夜の書き 7/7）", before.line.includes("昨夜の書き 7/7") && !before.items.some((x) => x.kind === "job"), before.line);
  // 2026-12-28 作業員W2（#1960）: バックデータの毎朝の点検は 12/28 の晩から見る＝12/27 の晩（上の 11/11）は数えない。12/28 の晩は朝（12/29）の行で書き
  const now28 = at("2026-12-29T08:30:00"); // 昨夜＝2026-12-28
  // 2026-12-29 作業員W1（#1964 ②）: 駅の想定の表（12/28 の晩から）も 12/28 の晩に書いた形（12/28 22:25 の本番の行と同じ日付）＝13本
  const base28 = [...jobs("2026-12-28"), q("2026-12-28", "map_axis:holes"), q("2026-12-28", "loop:joints"), q("2026-12-28", "env_default:mismatch"), q("2026-12-29", "aix_registry:red", 73, "takeuchi"), q("2026-12-28", "route:station_expect", 9)];
  const with28 = chainHealth([...base28, q("2026-12-29", "backdata:rows", 1449)], [], [], now28);
  ok("①c: 12/28 の晩は13本とも書けば赤なし（昨夜の書き 13/13・バックデータは朝の 12/29 の行）", with28.line.includes("昨夜の書き 13/13") && !with28.items.some((x) => x.kind === "job"), with28.line);
  const missSe = chainHealth([...base28.filter((r) => r.metric !== "route:station_expect"), q("2026-12-29", "backdata:rows", 1449)], [], [], now28);
  ok("①c: 駅の想定の表だけ書いていない＝その1本の赤（W1）", missSe.reds.length === 1 && missSe.reds[0].includes("駅の想定の表（W1）"), missSe.reds);
  const missBd = chainHealth(base28, [], [], now28);
  ok("①c: バックデータの点検だけ書いていない＝その1本の赤（W2）", missBd.reds.length === 1 && missBd.reds[0].includes("バックデータの毎朝の点検（W2）"), missBd.reds);
  const oldBd = chainHealth([...base28, q("2026-12-27", "backdata:rows", 1449)], [], [], now28);
  ok("①c: 2晩前の朝の行（12/27）は 12/28 の晩の書きにしない（止まった朝を古い行で緑にしない）", oldBd.reds.length === 1 && oldBd.reds[0].includes("バックデータの毎朝の点検（W2）"), oldBd.reds);
  const ns = chainNights([...jobs("2026-12-26"), ...with27], [], [], now27, 3);
  ok("①b: 晩ごと: 足した晩より前の晩を地図の表・輪のつなぎ目の表の赤にしない（続きが伸びない）", redStreakOf(ns, ["job"]) === 0 && !ns.some((x) => x.items.some((i) => i.text.includes("地図を軸の点検") || i.text.includes("輪のつなぎ目") || i.text.includes("逆の既定") || i.text.includes("AIX をデータベース"))), ns.map((x) => [x.night, x.items.length]));
}
// ①d 2026-12-30 作業員W1（#1889・統括役 12/30「試験も1本：今夜の初回の前＝明朝の点検で『まだ走っていない』を赤にしない形か確かめる」）:
//   RAG の効きの数は 12/30 の晩が初回（晩の鎖の終わり・0時を過ぎて書くので日付は 12/31 の事が多い）。12/30 の間（昨夜＝12/29）の点検は数えない・
//   12/31 の朝（昨夜＝12/30）からは数える＝書いた晩は緑・書かない晩（飛ばした: メモリ も）は赤。名簿の re は rag:* の3行だけに当たる
{
  const rag = NIGHT_JOBS.find((j) => j.name === "RAG の効きの数");
  ok("①d: 名簿に RAG の効きの数（W1・12/30 の晩から・rag:* だけ）", !!rag && rag.owner === "W1" && rag.from === "2026-12-30" && ["rag:knowledge:top", "rag:reply_examples:top_in50", "rag:aix_examples:top_in50"].every((m) => rag.re.test(m)) && !rag.re.test("grasp:substate") && !rag.re.test("brag:x"));
  // 2026-12-31 統括役（#1965 ①・#2068・作業員W2 の気づき 12/31 07時台）: 朝の鎖の GRASP_HIT_MORNING_STEP と MAP_TWO_STEP_MORNING_STEP は名簿にあり、その metric だけに当たる（段の名で書く・何本目は #1961 でずれた）・鎖の段はその metric を書く引数
  const gs = NIGHT_JOBS.find((j) => j.name === "AIX-META の朝の数え（細かい状態の入る率）"), gh = NIGHT_JOBS.find((j) => j.name === "把握の欄ごとの当たり"), ts2 = NIGHT_JOBS.find((j) => j.name === "地図の2段の一手の後の2段目の AIX");
  ok("①e: 名簿に朝の鎖の grasp の段（grasp:substate は 12/30 の晩から・grasp:hit:* は 12/31 の晩から）と2段目の段（two_step は 12/31 の晩から）・W2・ほかの metric に当たらない", !!gs && !!gh && !!ts2 && [gs, gh, ts2].every((j) => j!.owner === "W2") && gs!.from === "2026-12-30" && gh!.from === "2026-12-31" && ts2!.from === "2026-12-31" && gs!.re.test("grasp:substate") && !gs!.re.test("grasp:substate:out_of_map") && !gs!.re.test("grasp:hit:sg") && gh!.re.test("grasp:hit:sg") && gh!.re.test("grasp:hit:cp") && !gh!.re.test("grasp:substate") && ts2!.re.test("map:promise:kept_true:two_step") && !ts2!.re.test("map:promise:kept_true"));
  ok("①e: 朝の鎖の grasp の段は --write と --hit・2段目の段は --write（名簿の行が書かれる引数）", nightResultsMorningSteps().some((s) => s.args[0] === "scripts/grasp-hit-daily.ts" && s.args.includes("--write") && s.args.includes("--hit")) && nightResultsMorningSteps().some((s) => s.args[0] === "scripts/map-two-step-daily.ts" && s.args.includes("--write")));
  const ragRed = (h: ReturnType<typeof chainHealth>) => h.items.some((x) => x.kind === "job" && x.text.includes("RAG の効きの数"));
  for (const s of ["2026-12-30T08:30:00", "2026-12-30T15:00:00", "2026-12-30T23:59:00"]) ok(`①d: 初回の前（${s}・昨夜＝12/29）は書いていなくても赤にしない`, !ragRed(chainHealth([], [], [], jst(s))));
  const morning = jst("2026-12-31T06:30:00");
  const none = chainHealth([], [], [], morning);
  ok("①d: 初回の晩の翌朝（12/31・昨夜＝12/30）に書いていなければ赤（飛ばした晩も見える）", ragRed(none) && none.reds.some((r) => r.includes("RAG の効きの数（W1）が昨夜（2026-12-30）")), none.reds.filter((r) => r.includes("RAG")));
  const rows31 = [q("2026-12-31", "rag:knowledge:top", 0.153, "takeuchi"), q("2026-12-31", "rag:reply_examples:top_in50", 0.278, "takeuchi"), q("2026-12-31", "rag:aix_examples:top_in50", 0.192, "takeuchi")];
  ok("①d: 0時を過ぎて書いた（12/31 の日付）晩は緑", !ragRed(chainHealth(rows31, [], [], morning)));
  ok("①d: 0時より前に書いた（12/30 の日付）晩も緑", !ragRed(chainHealth([q("2026-12-30", "rag:knowledge:top", 0.153, "takeuchi")], [], [], morning)));
  ok("①d: 2晩前（12/29）の行では緑にしない", ragRed(chainHealth([q("2026-12-29", "rag:knowledge:top", 0.153, "takeuchi")], [], [], morning)));
}
// ④ 上位の型と台帳（W 行の受け持ち）・効き目
{
  const by = (key: string, v: number): QRow => q("2026-12-10", `brain_dir_loss:by:${key}`, v);
  const led = (id: number, title: string, stage = "todo"): LedRow => ({ id, title, stage, updated_at: "2026-12-10T10:00:00Z", created_at: "2026-12-10T10:00:00Z" });
  const h = chainHealth([by("W14:CR_ANY", 9), by("W18", 5), by("W02", 4)], [led(1, "材料に下げる: W14（方向の型）")], [], now);
  ok("③: W 行の台帳は往復の型つきの鍵も受け持つ（W14 → W14:CR_ANY）", !h.reds.some((r) => r.includes("W14:CR_ANY")), h.reds);
  ok("③: 台帳の行の無い上位の型（5件以上）は ledger の赤・4件は数えない", h.items.filter((x) => x.kind === "ledger").length === 1 && h.reds.some((r) => r.includes("W18（5件）")) && !h.reds.some((r) => r.includes("W02")), h.items);
  const onLed: LedRow = { id: 7, title: "材料に下げる: W05", stage: "on", updated_at: "2026-11-20T00:00:00Z", created_at: "2026-11-01T00:00:00Z" };
  const ev = [{ item_id: 7, at: "2026-11-25T00:00:00Z", to_stage: "on" }];
  const s = (day: string, v: number): QRow => q(day, "brain_dir_loss:by:W05", v);
  ok("④: 段上げから7日たって減っていない直しは effect の赤", chainHealth([s("2026-11-24", 10), s("2026-12-10", 12)], [onLed], ev, now).items.some((x) => x.kind === "effect" && x.text.includes("W05 10→12")));
  ok("④: 減っていれば赤なし", !chainHealth([s("2026-11-24", 10), s("2026-12-10", 3)], [onLed], ev, now).items.some((x) => x.kind === "effect"));
  // W 行（W14）の台帳は往復の型つきの鍵の和で見る（数えは鍵ごとの行しか書かない＝和で見ないと W 行の効き目が測れず素通り）
  const wLed: LedRow = { ...onLed, id: 8, title: "材料に下げる: W14（方向の型）" };
  const wEv = [{ item_id: 8, at: "2026-11-25T00:00:00Z", to_stage: "on" }];
  const w = (day: string, sub: string, v: number): QRow => q(day, `brain_dir_loss:by:W14:${sub}`, v);
  const wRows = [w("2026-11-24", "CR_ANY", 6), w("2026-11-24", "A1", 4), w("2026-12-10", "CR_ANY", 7), w("2026-12-10", "A1", 5)];
  ok("④: W 行は往復の型つきの鍵の和で見る（10→12＝効いていない）", chainHealth(wRows, [wLed], wEv, now).items.some((x) => x.kind === "effect" && x.text.includes("W14 10→12")), chainHealth(wRows, [wLed], wEv, now).items);
  ok("④: 和が減っていれば赤なし（10→3）", !chainHealth([w("2026-11-24", "CR_ANY", 6), w("2026-11-24", "A1", 4), w("2026-12-10", "CR_ANY", 3)], [wLed], wEv, now).items.some((x) => x.kind === "effect"));
  const after2 = [w("2026-12-10", "CR_ANY", 3), w("2026-12-10", "A1", 3)];
  ok("④: 同じ行が2つでも和に2回入れない（10→6 は効いている・2回入れると 10→12 に見える）", !chainHealth([...wRows.slice(0, 2), ...after2, ...after2], [wLed], wEv, now).items.some((x) => x.kind === "effect"));
  ok("④: W の頭が同じ別の鍵（W140）は和に入れない", !chainHealth([w("2026-11-24", "CR_ANY", 10), q("2026-12-10", "brain_dir_loss:by:W140:X", 50), w("2026-12-10", "CR_ANY", 2)], [wLed], wEv, now).items.some((x) => x.kind === "effect"));
}
// ⑤ 台帳の口（audit-brain-direction-loss・audit-aix-takeuchi-root の --ledger と ③ が同じ決まり）
{
  const c = [{ key: "W03", n: 7 }, { key: "W14:CR_ANY", n: 20 }, { key: "W09", n: 12 }, { key: "W11", n: 9 }, { key: "W02", n: 5 }, { key: "W04", n: 6 }, { key: "W07", n: 8 }];
  const p = planLedgerAdds(c, new Set(["W14"]), 3);
  ok("口: 受け持つ行がある型は足さない（W14 → W14:CR_ANY）", p.covered.map((x) => x.key).join() === "W14:CR_ANY", p);
  ok("口: 残りを件数の多い順に上限まで・上限の外は次の晩", p.add.map((x) => x.key).join() === "W09,W11,W07" && p.deferred.map((x) => x.key).join() === "W03,W04,W02", p);
  ok("口: 同じ鍵が2つあっても1行（足した鍵はその晩の受け持ち）", (() => { const r = planLedgerAdds([{ key: "W03", n: 7 }, { key: "W03", n: 6 }], new Set(), 5); return r.add.length === 1 && r.covered.length === 1; })());
  ok("口: W の行の鍵を足すと、同じ晩の往復の型つきは受け持ち", planLedgerAdds([{ key: "W09", n: 9 }, { key: "W09:CR_ANY", n: 8 }], new Set(), 5).covered.map((x) => x.key).join() === "W09:CR_ANY");
  ok("口: 上限 0・壊れた上限は足さない（全部次の晩）", planLedgerAdds(c, new Set(), 0).add.length === 0 && planLedgerAdds(c, new Set(), Number.NaN).add.length === 0 && planLedgerAdds(c, new Set(), -2).deferred.length === c.length);
  ok("口: AIX の根本は同じ鍵だけで受け持つ（覆いの決まりを渡せる）", planLedgerAdds([{ key: "material:no_read", n: 9 }], new Set(["material"]), 5, (h, k) => h.has(k)).add.length === 1);
  ok("口: 入力の並びを変えない（並べ替えは写しで）", c[0].key === "W03" && c[1].key === "W14:CR_ANY");
  ok("受け持ち: 同じ鍵・W の頭の往復の型だけ（W140・W14: ・B14:x は受け持たない）", ledgerKeyCovered(new Set(["W14"]), "W14") && ledgerKeyCovered(new Set(["W14"]), "W14:CR_ANY") && !ledgerKeyCovered(new Set(["W14"]), "W140") && !ledgerKeyCovered(new Set(["W14"]), "W14:") && !ledgerKeyCovered(new Set(["B14"]), "B14:x"));
  ok("--ledger-max: 数字だけ読む・ほかは既定", ledgerMaxArg(undefined) === QUALITY_CHAIN_LEDGER_MAX && ledgerMaxArg("3") === 3 && ledgerMaxArg(" 0 ") === 0 && ledgerMaxArg("-1") === QUALITY_CHAIN_LEDGER_MAX && ledgerMaxArg("2.5") === QUALITY_CHAIN_LEDGER_MAX && ledgerMaxArg("abc") === QUALITY_CHAIN_LEDGER_MAX && ledgerMaxArg("") === QUALITY_CHAIN_LEDGER_MAX);
  ok("口の既定: 上限＝③ の上位の数（5）・持ち主は統括役", LEDGER_TOP_CHECK === 5 && QUALITY_CHAIN_LEDGER_MAX === LEDGER_TOP_CHECK && QUALITY_CHAIN_LEDGER_OWNER === "統括役");
}
// ⑥ 晩ごとの赤の続き（流れの点検が読む）
{
  ok("基準の朝: 8:30 は同じ日の 7:00", chainRefMs(jst("2026-12-11T08:30:00")) === jst("2026-12-11T07:00:00"));
  ok("基準の朝: 6:59 は前の日の 7:00", chainRefMs(jst("2026-12-11T06:59:00")) === jst("2026-12-10T07:00:00"));
  ok("基準の朝: 23:00（晩の鎖の途中）は同じ日の 7:00＝まだ終わっていない晩を見ない", chainRefMs(jst("2026-12-10T23:00:00")) === jst("2026-12-10T07:00:00"));
  ok("基準の朝: ちょうど 7:00 はその時刻", chainRefMs(jst("2026-12-11T07:00:00")) === jst("2026-12-11T07:00:00"));
  const ns = chainNights([...jobs("2026-12-09"), ...jobs("2026-12-10")], [], [], jst("2026-12-13T08:30:00"), 7);
  ok("晩ごと: 新しい晩が先頭・7晩", ns.length === 7 && ns[0].night === "2026-12-12" && ns[6].night === "2026-12-06", ns.map((x) => x.night));
  // 晩の鍵の翌日の行も昨夜の書き（JST の日付で書く台本のため）＝書いた晩の前の晩（12/08）は緑に見える。先頭からの続き（今の赤の長さ）はずれない
  const pat = ns.map((x) => (x.items.some((i) => i.kind === "job") ? "R" : "G")).join("");
  ok("晩ごと: 書いた晩（12/10・12/09）と前の晩は緑・書いていない晩は赤", pat === "RRGGGRR", pat);
  ok("続き: 新しい晩から job の赤が2晩・台帳の赤は0晩", redStreakOf(ns, ["job"]) === 2 && redStreakOf(ns, ["ledger", "effect"]) === 0);
  ok("続き: 全部赤なら読んだ晩の数", redStreakOf(chainNights([], [], [], jst("2026-12-13T08:30:00"), 4), ["job"]) === 4);
  ok("続き: 1晩も読めない時は0", redStreakOf([], ["job"]) === 0);
  // 後の晩の行で前の晩を見ない: 遡りの印が 12/09・12/10・12/12 に後ろへ進む。12/10 の晩の朝には 12/12 の印は見えない（見えると「昨夜書かれていない（最後 12/12）」の赤になる）
  const cs = [cur("2026-12-09", "2026-11-20T00:00:00Z"), cur("2026-12-10", "2026-11-10T00:00:00Z"), cur("2026-12-12", "2026-11-01T00:00:00Z")];
  const n10 = chainNights(cs, [], [], jst("2026-12-13T08:30:00"), 3).find((x) => x.night === "2026-12-10");
  ok("晩ごと: その朝に見えていた行だけで当てる（後の晩の印で前の晩を赤にしない）", !!n10 && !n10.items.some((x) => x.kind === "back"), n10);
}
// ⑦ 流れの点検の判定
{
  const f = (ks: Array<Array<"job" | "back" | "ledger" | "effect">>, maxNights = 7) => ({ nights: ks.map((k, i): ChainNight => ({ night: `2026-12-${String(24 - i).padStart(2, "0")}`, items: k.map((kind) => ({ kind, text: `🔴 ${kind}` })) })), maxNights });
  ok("判定: 読んでいない＝？・読めない＝？", qualityChainVerdict(undefined, "jobs").state === "unknown" && qualityChainVerdict(null, "ledger").state === "unknown" && qualityChainVerdict({ nights: [], maxNights: 7 }, "jobs").state === "unknown");
  ok("判定: 晩の数え＝job と back・台帳＝ledger と effect", qualityChainVerdict(f([["back"], ["job"], ["back"]]), "jobs").state === "bad" && qualityChainVerdict(f([["back"], ["job"], ["back"]]), "ledger").state === "ok" && qualityChainVerdict(f([["effect"], ["ledger"], ["effect"]]), "ledger").state === "bad");
  ok(`判定: ${CHAIN_RED_NIGHTS}晩続いたら赤・それより短い赤は緑のまま何晩目か`, CHAIN_RED_NIGHTS === 3 && qualityChainVerdict(f([["job"], ["job"], []]), "jobs").state === "ok" && /（2晩目・3晩続いたら赤）/.test(qualityChainVerdict(f([["job"], ["job"], []]), "jobs").why));
  ok("判定: 赤の文は新しい晩の物を3つまで・ほか", /^2026-12-24 の晩まで 3晩続いた赤 4: job／job／job ほか1$/.test(qualityChainVerdict(f([["job", "job", "job", "job"], ["job"], ["job"]]), "jobs").why), qualityChainVerdict(f([["job", "job", "job", "job"], ["job"], ["job"]]), "jobs").why);
  ok("判定: 読んだ晩が全部赤＝N晩以上", /7晩以上続いた赤/.test(qualityChainVerdict(f(Array.from({ length: 7 }, () => ["job"] as Array<"job">)), "jobs").why) && /3晩続いた赤/.test(qualityChainVerdict(f([["job"], ["job"], ["job"]], 7), "jobs").why));
}
// ⑧ 読み（偽の DB・PostgREST と同じく1回 1,000行で切る）と、書く台本 → 晩の予定 → 読み の鎖
type Tab = Record<string, Array<Record<string, unknown>>>;
const likeRe = (p: string) => new RegExp(`^${p.replace(/\\(.)|%|_|[.*+?^${}()|[\]\\]/g, (m, esc: string | undefined) => (esc !== undefined ? esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : m === "%" ? ".*" : m === "_" ? "." : `\\${m}`))}$`);
/** 偽の DB が受けた問い合わせ（⑨ の読みの数え・2026-12-29 W1）: 表と、絞りの [種類, 列, 値] */
type ReadLog = Array<{ table: string; f: Array<[string, string, unknown]> }>;
function fakeSb(tab: Tab, o: { failLike?: RegExp; log?: ReadLog } = {}) {
  return {
    from: (t: string) => {
      let rows = [...(tab[t] ?? [])]; let cols: string[] | null = null; let err = false; let lim = 1000;
      const rec: ReadLog[number] = { table: t, f: [] };
      o.log?.push(rec);
      const pick = (r: Record<string, unknown>) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c] ?? null])) : r);
      const done = (xs: Array<Record<string, unknown>>) => Promise.resolve(err ? { data: null, error: { message: "fake down" } } : { data: xs.map(pick), error: null });
      const b: Record<string, (...a: never[]) => unknown> = {
        select: (c: string) => { cols = c.split(",").map((s) => s.trim()); return b; },
        like: (c: string, p: string) => { rec.f.push(["like", c, p]); if (o.failLike?.test(p)) err = true; const re = likeRe(p); rows = rows.filter((r) => re.test(String(r[c]))); return b; },
        eq: (c: string, v: unknown) => { rec.f.push(["eq", c, v]); rows = rows.filter((r) => r[c] === v); return b; },
        in: (c: string, vs: unknown[]) => { rec.f.push(["in", c, vs]); rows = rows.filter((r) => vs.includes(r[c])); return b; },
        gte: (c: string, v: string) => { rec.f.push(["gte", c, v]); rows = rows.filter((r) => String(r[c]) >= v); return b; },
        order: () => b,
        limit: (n: number) => { lim = n; return b; },
        range: (a: number, z: number) => done(rows.slice(a, Math.min(z, a + 999) + 1)),
        then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => done(rows.slice(0, Math.min(lim, 1000))).then(res, rej),
      };
      return b;
    },
  };
}
void (async () => {
  const night = "2026-12-10";
  const tab: Tab = {
    quality_daily: [
      ...Array.from({ length: 1200 }, (_, i) => ({ day: night, metric: `root_layer:read:K${i}`, scope: "all", value: 1, n: 1, detail: { examples: "x" } })),
      ...JOB_METRICS.filter((m) => !m.startsWith("root_layer:")).map((m) => ({ day: night, metric: m, scope: m.startsWith("aix_") ? "takeuchi" : "all", value: 1, n: 10, detail: { hit: 3 } })),
      { day: night, metric: "brain_dir_loss:cursor", scope: "all", value: 22, n: 1, detail: { oldest: "2026-11-10T00:00:00Z", done: false } },
      { day: "2026-12-09", metric: "brain_dir_loss:cursor", scope: "all", value: 22, n: 1, detail: { oldest: "2026-11-20T00:00:00Z", done: false } },
      { day: night, metric: "root_layer:progress", scope: "all", value: 90, n: 1, detail: { oldest: "2026-09-11T00:00:00Z", done: false } },
      { day: night, metric: "aix_root:progress", scope: "all", value: 1, n: 1, detail: { oldest: "2026-11-01T00:00:00Z", done: false } },
      { day: night, metric: "aix_root:material:material:no_read", scope: "employee", value: 9, n: 10, detail: null },
    ],
    work_items: [{ id: 3, title: "材料に下げる: W18", stage: "todo", updated_at: "2026-12-10T00:00:00Z", created_at: "2026-12-10T00:00:00Z" }, { id: 4, title: "別の仕事", stage: "todo", updated_at: null, created_at: null }],
    work_item_events: [{ id: 1, item_id: 3, at: "2026-12-10T00:00:00Z", to_stage: "todo" }],
  };
  const r = await readChainInputs(fakeSb(tab), now, 0);
  ok("読み: 読めた（errors なし）", r.errors.length === 0, r.errors);
  ok("読み: 1晩 1,000行を超える層の行も全部（頁で読む・.limit で切らない）", r.rows.filter((x) => /^root_layer:read:/.test(x.metric)).length === 1200, r.rows.length);
  ok("読み: 印の行は1つずつ・detail つき（value だけの読みの同じ行と重ねない）", r.rows.filter((x) => x.metric === "root_layer:progress").length === 1 && r.rows.find((x) => x.metric === "root_layer:progress")?.detail?.oldest === "2026-09-11T00:00:00Z" && r.rows.filter((x) => x.metric === "brain_dir_loss:cursor").length === 2);
  ok("読み: 印でない行は detail を読まない（軽い読み）", r.rows.filter((x) => /^root_layer:read:/.test(x.metric)).every((x) => x.detail === null) && r.rows.find((x) => x.metric === "aix_match:all")?.detail === null);
  ok("読み: AIX の根本は竹内さん本人の番だけ", !r.rows.some((x) => x.metric.startsWith("aix_root:material") && x.scope !== "takeuchi"));
  ok("読み: 台帳は2つの頭の行だけ・その出来事", r.led.map((l) => l.id).join() === "3" && r.ev.length === 1 && r.ev[0].item_id === 3);
  // 段上げした W 行の効き目: 7日より前の往復の型つきの鍵の行も読む（④ が和で見る）
  const tabW: Tab = { ...tab, work_items: [...tab.work_items, { id: 9, title: "材料に下げる: W14", stage: "on", updated_at: "2026-11-25T00:00:00Z", created_at: "2026-11-01T00:00:00Z" }], quality_daily: [...tab.quality_daily, { day: "2026-11-20", metric: "brain_dir_loss:by:W14:CR_ANY", scope: "all", value: 8, n: 100, detail: null }] };
  const rW = await readChainInputs(fakeSb(tabW), now, 0);
  ok("読み: 段上げした W 行は往復の型つきの鍵の40日の行も読む", rW.errors.length === 0 && rW.rows.some((x) => x.day === "2026-11-20" && x.metric === "brain_dir_loss:by:W14:CR_ANY"), rW.rows.filter((x) => x.metric.includes("W14")));
  const h = chainHealth(r.rows, r.led, r.ev, now);
  ok("鎖: ① の7本の metric は全部読みに入る（名簿に足して読みを忘れると「書いていない」に見える）", h.line.includes("昨夜の書き 7/7"), h.line);
  const facts = await qualityChainFacts(fakeSb(tab), now, 3);
  ok("事実: 読めれば晩ごとの赤（3晩）", !!facts && facts.nights.length === 3 && facts.maxNights === 3 && facts.nights[0].night === night, facts?.nights.map((x) => x.night));
  ok("事実: 読めない所があれば null（読めずに「書いていない」と取り違えない）", (await qualityChainFacts(fakeSb(tab, { failLike: /opener/ }), now, 3)) === null);
  const hb = await qualityChainHealth(fakeSb(tab, { failLike: /opener/ }), now);
  ok("朝の1行: 読めない時は赤の先頭に「読みが落ちた」", hb.reds[0]?.startsWith("🔴 質の仕組みの点検の読みが落ちた（") && hb.items[0]?.kind === "job" && hb.reds.length === hb.items.length, hb.reds.slice(0, 2));
  // 書く台本 → 晩の予定 → 読み: ① の名簿の各 metric を書く台本が晩の費用0の仕事にある（F の差の根本の層は F の段）
  const ROOT = join(__dirname, "..", "..", "..");
  const writers: Array<[string, RegExp]> = [["scripts/audit-brain-direction-loss.ts", /metric: "brain_dir_loss:all"/], ["scripts/audit-aix-takeuchi-root.ts", /metric: "aix_match:all"/], ["scripts/audit-final-check-health.ts", /metric: "fc_health:/], ["scripts/audit-aix-text-weak.ts", /metric: `aix_text_weak:/], ["scripts/audit-opener-adders.ts", /metric: "opener:all"/]];
  ok("鎖: D の5本は ① の名簿の metric を書く", writers.every(([f, re]) => re.test(readFileSync(join(ROOT, f), "utf8"))));
  ok("鎖: D の5本は晩の費用0の仕事に1本ずつ", writers.every(([f]) => qualityChainNightSteps({}).filter((s) => s.args[0] === f).length === 1));
  ok("自己点検: 名簿の D の5本と書く台本の5本は同じ数", NIGHT_JOBS.filter((j) => j.owner === "D").length === writers.length);
  // 2026-12-27 作業員W1（#1762）: 地図を軸の点検の表 → 晩の予定 → 読み の鎖（名簿の metric を書く・晩に1本・読みに入る）
  {
    const lib = readFileSync(join(ROOT, "scripts/lib/map-axis-table.ts"), "utf8");
    ok("鎖: 地図の表の台本は名簿の metric（map_axis:holes）を書く", /MAP_AXIS_METRIC = "map_axis:holes"/.test(lib) && NIGHT_JOBS.some((j) => j.re.test("map_axis:holes")));
    const t27: Tab = { quality_daily: [{ day: "2026-12-27", metric: "map_axis:holes", scope: "all", value: 16, n: 29, detail: null }], work_items: [], work_item_events: [] };
    const r27 = await readChainInputs(fakeSb(t27), Date.parse("2026-12-28T08:30:00+09:00"), 0);
    ok("鎖: 地図の表の行は読みに入る（名簿に足して読みを忘れると「書いていない」に見える）", r27.errors.length === 0 && r27.rows.some((x) => x.metric === "map_axis:holes" && x.day === "2026-12-27"), r27);
  }
  // 2026-12-27 統括役（#1880）: 輪のつなぎ目の表 → 晩の予定 → 読み の鎖（名簿の metric を書く・晩に1本・読みに入る）
  {
    const lib = readFileSync(join(ROOT, "scripts/lib/loop-joints.ts"), "utf8");
    ok("鎖: 輪のつなぎ目の台本は名簿の metric（loop:joints）を書く", /LOOP_JOINTS_METRIC = "loop:joints"/.test(lib) && NIGHT_JOBS.some((j) => j.re.test("loop:joints")));
    ok("鎖: 輪のつなぎ目の台本は晩の費用0の仕事に1本", nightZeroCostSteps("x.json", { env: {} }).filter((s) => s.args[0] === "scripts/audit-loop-joints.ts").length === 1);
    const tl: Tab = { quality_daily: [{ day: "2026-12-27", metric: "loop:joints", scope: "all", value: 24, n: 934, detail: null }], work_items: [], work_item_events: [] };
    const rl = await readChainInputs(fakeSb(tl), Date.parse("2026-12-28T08:30:00+09:00"), 0);
    ok("鎖: 輪のつなぎ目の行は読みに入る", rl.errors.length === 0 && rl.rows.some((x) => x.metric === "loop:joints" && x.day === "2026-12-27"), rl);
  }
  // 2026-12-27 作業員W1（#598）: 逆の既定の数え → 晩の予定 → 読み の鎖（名簿の metric を書く・晩に1本・読みに入る）
  {
    const lib = readFileSync(join(ROOT, "scripts/lib/env-default-reads.ts"), "utf8");
    ok("鎖: 逆の既定の数えの台本は名簿の metric（env_default:mismatch）を書く", /ENV_DEFAULT_MISMATCH_METRIC = "env_default:mismatch"/.test(lib) && NIGHT_JOBS.some((j) => j.re.test("env_default:mismatch")));
    ok("鎖: 逆の既定の数えの台本は晩の費用0の仕事に1本", nightZeroCostSteps("x.json", { env: {} }).filter((s) => s.args[0] === "scripts/audit-env-default-reads.ts").length === 1);
    const te: Tab = { quality_daily: [{ day: "2026-12-27", metric: "env_default:mismatch", scope: "all", value: 1, n: 1599, detail: null }], work_items: [], work_item_events: [] };
    const re = await readChainInputs(fakeSb(te), Date.parse("2026-12-28T08:30:00+09:00"), 0);
    ok("鎖: 逆の既定の数えの行は読みに入る", re.errors.length === 0 && re.rows.some((x) => x.metric === "env_default:mismatch" && x.day === "2026-12-27"), re);
  }
  // 2026-12-27 作業員W1（#1771）: AIX をデータベースで管理する表 → 朝の回 → 読み の鎖（名簿の metric を書く・朝の回に1本で晩の初めには無い・読みに入る）
  {
    const lib = readFileSync(join(ROOT, "scripts/lib/aix-registry.ts"), "utf8");
    ok("鎖: AIX の表の台本は名簿の metric（aix_registry:red）を書く", /AIX_REGISTRY_METRIC = "aix_registry:red"/.test(lib) && NIGHT_JOBS.some((j) => j.re.test("aix_registry:red")));
    ok("鎖: AIX の表の台本は朝の回に1本・晩の初めの仕事には無い", nightResultsMorningSteps().filter((s) => s.args[0] === "scripts/aix-registry-build.ts").length === 1 && !nightZeroCostSteps("x.json", { env: {} }).some((s) => s.args[0] === "scripts/aix-registry-build.ts"));
    const ta: Tab = { quality_daily: [{ day: "2026-12-28", metric: "aix_registry:red", scope: "takeuchi", value: 73, n: 86, detail: null }], work_items: [], work_item_events: [] };
    const ra = await readChainInputs(fakeSb(ta), Date.parse("2026-12-28T08:30:00+09:00"), 0);
    ok("鎖: AIX の表の行は読みに入る（朝の日付・scope takeuchi）", ra.errors.length === 0 && ra.rows.some((x) => x.metric === "aix_registry:red" && x.day === "2026-12-28"), ra);
  }
  // 2026-12-28 作業員W2（#1960）: バックデータの毎朝の点検 → 朝の回 → 読み の鎖（名簿の metric を書く・朝の回に1本で晩の初めには無い・読みに入る）
  {
    const lib = readFileSync(join(ROOT, "scripts/lib/backdata-check.ts"), "utf8");
    ok("鎖: バックデータの点検は名簿の metric（backdata:rows）を毎回書く・名簿は backdata:rows の1つだけに当たる", /row\("backdata:rows", c\.rows, c\.rows/.test(lib) && NIGHT_JOBS.some((j) => j.re.test("backdata:rows")) && !NIGHT_JOBS.some((j) => j.re.test("backdata:filled") || j.re.test("backdata:rows:x")));
    ok("鎖: バックデータの点検の台本は朝の回に1本・晩の初めの仕事には無い", nightResultsMorningSteps().filter((s) => s.args[0] === "scripts/audit-backdata-daily.ts").length === 1 && !nightZeroCostSteps("x.json", { env: {} }).some((s) => s.args[0] === "scripts/audit-backdata-daily.ts"));
    const tb: Tab = { quality_daily: [{ day: "2026-12-29", metric: "backdata:rows", scope: "all", value: 1449, n: 1449, detail: null }, { day: "2026-12-29", metric: "backdata:filled", scope: "all", value: 100, n: 1449, detail: null }], work_items: [], work_item_events: [] };
    const rb = await readChainInputs(fakeSb(tb), Date.parse("2026-12-29T08:30:00+09:00"), 0);
    ok("鎖: バックデータの点検の行は読みに入る（朝の日付・scope all・backdata:rows だけ＝ほかの backdata:* は読まない）", rb.errors.length === 0 && rb.rows.some((x) => x.metric === "backdata:rows" && x.day === "2026-12-29") && !rb.rows.some((x) => x.metric === "backdata:filled"), rb);
  }
  // ⑨ 2026-12-29 作業員W1（#1964 ② の途中で見つけた・統括役 12/29 12時台「名簿の行が全部読み口に入っているかを1つずつ見る形に加えて、読み口から1本外すと落ちる自己点検（変異）も」）:
  //   名簿 NIGHT_JOBS に足して読み口 readChainInputs に足し忘れた2本（地図の木の追客の枝 route:map_followup・印の置き場の見張り switch_mark_place_red）は、
  //   どの試験も止めなかった（行ごとの読みの試験は、足した人が書いた時だけあった）。名簿の全部の行に見本の metric を1つずつ置き、読み口がその見本を読む問い合わせを
  //   持つか・行を返すかを見る。見本の無い名簿の行も止める（名簿に足したら見本も足す＝そこで読み口を考える）
  {
    const NIGHT_JOB_SAMPLES: Readonly<Record<string, { metric: string; scope?: string; nextDay?: true }>> = {
      "root-cause-diff": { metric: "root_layer:read:K1" },
      "brain-dir-loss": { metric: "brain_dir_loss:all" },
      "AIX のボタン比べ": { metric: "aix_match:all", scope: "takeuchi" },
      "fc-health": { metric: "fc_health:miss_rate" },
      "AIX の文が弱いボタン": { metric: "aix_text_weak:all", scope: "takeuchi" },
      "下書きの頭のかしこまり": { metric: "opener:all" },
      "AIX の順番の行き過ぎ": { metric: "aix_flip:estimate_sheet:property_check_result", scope: "takeuchi" },
      "地図を軸の点検の1枚の表": { metric: "map_axis:holes" },
      "改善の輪のつなぎ目の表": { metric: "loop:joints" },
      "同じ env を逆の既定で読む所の数え": { metric: "env_default:mismatch" },
      "AIX をデータベースで管理する表": { metric: "aix_registry:red", scope: "takeuchi", nextDay: true }, // 朝に書く＝晩の鍵の翌日の日付
      "バックデータの毎朝の点検": { metric: "backdata:rows", nextDay: true },
      "地図の木の追客の枝": { metric: "route:map_followup" },
      "印の置き場の見張り": { metric: "switch_mark_place_red" },
      "駅の想定の表": { metric: "route:station_expect" }, // 2026-12-29 W1（#1964 ②）
      "RAG の効きの数": { metric: "rag:knowledge:top", scope: "takeuchi" }, // 2026-12-30 W1（#1889）
      "返信の外れの最初に切れたつなぎ": { metric: "root_chain:all", scope: "takeuchi" }, // 2026-12-31 統括役（#2045）
      "AIX-META の朝の数え（細かい状態の入る率）": { metric: "grasp:substate", nextDay: true }, // 2026-12-31 統括役（#1965 ①・朝に書く＝晩の鍵の翌日の日付）
      "把握の欄ごとの当たり": { metric: "grasp:hit:sg", scope: "takeuchi", nextDay: true }, // 2026-12-31 統括役（#1965 ①・朝に書く）
      "地図の2段の一手の後の2段目の AIX": { metric: "map:promise:kept_true:two_step", scope: "takeuchi", nextDay: true }, // 2026-12-31 統括役（#2068・朝に書く）
      "試験の判定と本番の影の向きが合う率": { metric: "exam_shadow_agree", nextDay: true }, // 2027-01-01 W2（#2184・朝に書く・scope all）
      "第2の竹内の輪（採点→外れ→考え）": { metric: "st2_loop:scored_new", scope: "takeuchi" }, // 2027-01-02 W1（#1667・晩に書く・day は晩の日）
      "出口の数（作ったまま off の次の手）": { metric: "exit_chain:off", nextDay: true }, // 2027-01-02 統括役（#2253・朝に書く）・W2（#2233）: 表の決まりの内の形（exit_chain:off・scope all）
      "竹内さんの番を試験の正解に分けたか": { metric: "exam_takeuchi:coverage", nextDay: true }, // 2027-01-01 W2（#2225・朝に書く・書いたかの印は scope all）
      "外れの層の表（本番の番の切れ目）": { metric: "foundation_gap:miss_layer" }, // 2027-01-02 W1（#2217・晩に書く・day は晩の鍵・scope all）
      "事実の違いの根の表": { metric: "foundation_gap:fact_root" }, // 2027-01-02 W1（#2221・晩に書く・day は晩の鍵・scope all）
      "土台の穴を台帳へ": { metric: "foundation_gap:summary" }, // 2027-01-02 W1（#2221・晩に書く・day は晩の鍵・scope all）
      "決めの札（決めが番に届く数）": { metric: "kb_sit:reach" }, // 2027-01-02 統括役（#2304・晩に書く・day は晩の鍵・scope all）
      "第2の竹内の見立て係の影": { metric: "backlog_st2:shadow" }, // 2027-01-02 W1（#2235・晩に書く・day は晩の鍵・scope all）
    };
    const night9 = "2027-01-02", now9 = jst("2027-01-03T08:30:00"); // 2027-01-01 W2（#2225）: 01/02 の晩から数える行を足したので 01/02 へ。 昨夜＝12/31（名簿の全部の行の書く最初の晩より後・2026-12-31 統括役 #2045: 12/31 の晩から数える行を足したので1晩後ろへ）
    const next9 = new Date(Date.parse(`${night9}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const sampleRow = (name: string) => { const s = NIGHT_JOB_SAMPLES[name]; return s ? { day: s.nextDay ? next9 : night9, metric: s.metric, scope: s.scope ?? "all" } : null; };
    const noSample = NIGHT_JOBS.filter((j) => !NIGHT_JOB_SAMPLES[j.name]).map((j) => j.name);
    ok("⑨: 名簿の全部の行に見本がある（名簿に足したら見本も足す）", noSample.length === 0, noSample);
    ok("⑨: 見本は名簿の行と同じ数・名簿に無い見本は無い", Object.keys(NIGHT_JOB_SAMPLES).length === NIGHT_JOBS.length && Object.keys(NIGHT_JOB_SAMPLES).every((n) => NIGHT_JOBS.some((j) => j.name === n)), Object.keys(NIGHT_JOB_SAMPLES).filter((n) => !NIGHT_JOBS.some((j) => j.name === n)));
    ok("⑨: 見本はその行の re だけに当たる", NIGHT_JOBS.every((j) => { const s = sampleRow(j.name); return !!s && j.re.test(s.metric) && NIGHT_JOBS.filter((k) => k.re.test(s.metric)).length === 1; }), NIGHT_JOBS.filter((j) => { const s = sampleRow(j.name); return !s || !j.re.test(s.metric); }).map((j) => j.name));
    ok("⑨: 見本の晩は名簿のどの行の書く最初の晩より後（from で外れる行を作らない）", NIGHT_JOBS.every((j) => !j.from || j.from <= night9), NIGHT_JOBS.filter((j) => j.from && j.from > night9).map((j) => j.name));
    const t9: Tab = { quality_daily: NIGHT_JOBS.flatMap((j) => { const s = sampleRow(j.name); return s ? [{ ...s, value: 1, n: 1, detail: null }] : []; }), work_items: [], work_item_events: [] };
    const log: ReadLog = [];
    const r9 = await readChainInputs(fakeSb(t9, { log }), now9, 0);
    // 読み口の問い合わせ（quality_daily）がその見本の行を通すか（metric・scope・日の絞りを全部当てる）
    type Rd = ReadLog[number];
    const admits = (rd: Rd, s: { day: string; metric: string; scope: string }) => rd.table === "quality_daily" && rd.f.some(([, c]) => c === "metric") && rd.f.every(([op, c, v]) => {
      const x = c === "metric" ? s.metric : c === "scope" ? s.scope : c === "day" ? s.day : null;
      if (x == null) return true;
      if (op === "eq") return x === v;
      if (op === "like") return likeRe(String(v)).test(x);
      if (op === "in") return Array.isArray(v) && v.includes(x);
      if (op === "gte") return x >= String(v);
      return true;
    });
    const reads9 = log.filter((rd) => rd.table === "quality_daily");
    const unreadBy = (rds: ReadonlyArray<Rd>) => NIGHT_JOBS.filter((j) => { const s = sampleRow(j.name); return !!s && !rds.some((rd) => admits(rd, s)); }).map((j) => j.name);
    ok("⑨: 読み口は名簿の行ごとに、その見本を読む問い合わせを1本以上持つ", reads9.length > 0 && unreadBy(reads9).length === 0, unreadBy(reads9));
    const lost = NIGHT_JOBS.filter((j) => !r9.rows.some((x) => x.metric === sampleRow(j.name)?.metric)).map((j) => j.name);
    ok("⑨: 読み口は名簿の全部の行の見本を返す（1つずつ）", r9.errors.length === 0 && lost.length === 0, { lost, errors: r9.errors });
    const h9 = chainHealth(r9.rows, r9.led, r9.ev, now9);
    ok(`⑨: 読んだ行で昨夜の書き ${NIGHT_JOBS.length}/${NIGHT_JOBS.length}・job の赤なし`, h9.line.includes(`昨夜の書き ${NIGHT_JOBS.length}/${NIGHT_JOBS.length}`) && !h9.items.some((x) => x.kind === "job"), h9.line);
    // 変異（読み口から1本ずつ外す）: 外した問い合わせだけが読んでいた名簿の行が、上の点検で名指しで落ちる（ほかの行は落ちない）。
    //   上の点検で落ちた行（base）は数えない＝本物の読み漏れの時に、同じ行が変異の全部の行に重ねて出ない
    const base9 = new Set(unreadBy(reads9));
    let soleN = 0;
    for (let i = 0; i < reads9.length; i++) {
      const sole = NIGHT_JOBS.filter((j) => { const s = sampleRow(j.name); if (!s) return false; const cov = reads9.filter((rd) => admits(rd, s)); return cov.length === 1 && cov[0] === reads9[i]; }).map((j) => j.name);
      soleN += sole.length;
      const got = unreadBy(reads9.filter((_, k) => k !== i)).filter((n) => !base9.has(n));
      ok(`⑨ 変異: 読み口から ${i + 1}本目（${JSON.stringify(reads9[i].f.filter(([, c]) => c === "metric").map(([op, , v]) => `${op}:${String(v)}`))}）を外すと、それだけが読んでいた行が名指しで落ちる`, got.join("|") === sole.join("|"), { got, sole });
    }
    ok("⑨ 変異: 名簿の行は全部、外すと落ちる問い合わせを持つ（2本で重ねて読む行は無い）", soleN === NIGHT_JOBS.length, { soleN, jobs: NIGHT_JOBS.length });
  }
  console.log(`quality-chain-health: ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
