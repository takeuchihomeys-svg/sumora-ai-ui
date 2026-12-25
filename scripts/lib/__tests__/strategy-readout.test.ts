// scripts/lib/__tests__/strategy-readout.test.ts — 作戦の表の読み出しの試験（台帳 #1681 段1・2026-12-25 作業員W1・純関数・合成の番だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/strategy-readout.test.ts（リポジトリの根から）
// 見る物: 駅の順（申込以降＝申込）・次の駅に N 日以内に進んだか（後の番／節目／日の外／駅なし／戻り）・数える範囲（scope=in だけ・確かでない番）・
//   葉と穴の数・駅ごとの進める／待つ・順位は minRankN 以上の葉だけ・答えの列（節目・結末）は葉の当てに効かない・出力に会話の id が出ない・朝の1行
import { advancedWithin, isUncertainTurn, readoutOf, stationIndexOf, strategyMorningLine, mapDisagreeOf, mapDisagreeLine, signalSyncProblems, MILESTONE_STATION, type FullTurn } from "../strategy-readout";
import { MAIN_ROUTE } from "../../../app/lib/apply-route-map";
import { STRATEGY_SIGNALS } from "../../../app/lib/strategy-table";
import { SIGNALS } from "../full-record-turns";

let ok = 0;
let ng = 0;
const t = (name: string, cond: boolean, info?: unknown) => {
  if (cond) ok++;
  else { ng++; console.error(`NG ${name}`, info === undefined ? "" : JSON.stringify(info)); }
};
const DAY = 86_400_000;
const T0 = Date.parse("2026-12-01T01:00:00.000Z");
const at = (d: number) => new Date(T0 + d * DAY).toISOString();
let seq = 0;
const turn = (conv: string, d: number, station: string | null, act: string | null, o: Partial<FullTurn> = {}): FullTurn =>
  ({ conv, n: ++seq, at: at(d), scope: "in", inGuide: true, firstIsAix: false, joined: "first", station, branch: null, signal: ["その他"], act, next: null, end: "止まった", ...o });

// ── 1. 駅の順 ──
{
  const idx = (s: string) => MAIN_ROUTE.indexOf(s as (typeof MAIN_ROUTE)[number]);
  t("申込以降の番は申込の駅", stationIndexOf({ station: null, scope: "post_apply" }) === idx("applying"));
  t("駅の無い番は null", stationIndexOf({ station: null, scope: "in" }) === null);
  t("地図に無い駅は null", stationIndexOf({ station: "no_such_station", scope: "in" }) === null);
  t("見積の駅の順", stationIndexOf({ station: "estimate", scope: "in" }) === idx("estimate"));
  t("節目の駅は本線に在る", Object.values(MILESTONE_STATION).every((s) => idx(s) >= 0));
  t("確かでない番＝手引きの外・AIX が先でない・最初の番",
    isUncertainTurn({ inGuide: false, firstIsAix: false, joined: "first" }) && !isUncertainTurn({ inGuide: true, firstIsAix: false, joined: "first" }) && !isUncertainTurn({ inGuide: false, firstIsAix: false, joined: "followup" }));
}

// ── 2. 次の駅に N 日以内に進んだか ──
{
  const a = [turn("c1", 0, "estimate", "reply:answer"), turn("c1", 3, "viewing_arrange", "aix:viewing_invite")];
  t("後の番の駅が3日後に先→進んだ", advancedWithin(a, 0, 7) === true);
  const b = [turn("c2", 0, "estimate", "reply:answer"), turn("c2", 2, "estimate", "reply:answer"), turn("c2", 10, "viewing_arrange", "aix:viewing_invite")];
  t("先の駅が10日後だけ→進んでいない", advancedWithin(b, 0, 7) === false);
  t("日の幅を広げれば進んだ", advancedWithin(b, 0, 14) === true);
  const c = [turn("c3", 0, "proposing", "aix:property_send", { next: { kind: "内覧", h: 48 } })];
  t("節目（内覧）が2日後→進んだ", advancedWithin(c, 0, 7) === true);
  const d = [turn("c4", 0, "viewed", "aix:application_push", { next: { kind: "内覧", h: 10 } })];
  t("内覧済みの駅で内覧の節目は進んだと数えない", advancedWithin(d, 0, 7) === false);
  const e = [turn("c5", 0, "estimate", "reply:answer"), turn("c5", 5, null, "reply:answer", { scope: "post_apply" })];
  t("5日後に申込以降の番→進んだ", advancedWithin(e, 0, 7) === true);
  const f = [turn("c6", 0, null, "reply:answer")];
  t("駅の無い番は分母に入れない（null）", advancedWithin(f, 0, 7) === null);
  const g = [turn("c7", 0, "estimate", "reply:answer", { next: { kind: "申込", h: 200 } })];
  t("申込の節目が8日後→7日では進んでいない", advancedWithin(g, 0, 7) === false);
  const h = [turn("c8", 0, "viewing_arrange", "aix:viewing_invite"), turn("c8", 1, "proposing", "reply:promise")];
  t("戻った駅は進んだと数えない", advancedWithin(h, 0, 7) === false);
}

// ── 3. 読み出し（合成の会話） ──
{
  seq = 0;
  const turns: FullTurn[] = [
    // 会話 A: ヒアリングの約束 → 3日後に物件を送る（ピックアップの駅）→ 申込以降
    turn("convAAAA", 0, "hearing", "reply:promise"),
    turn("convAAAA", 3, "pickup", "aix:property_send"),
    turn("convAAAA", 6, null, "reply:answer", { scope: "post_apply" }),
    // 会話 B: 見積の駅で費用を気にする答え（2回・確かでない番1つ）→ 進まない
    turn("convBBBB", 0, "estimate", "reply:answer", { signal: ["費用を気にする"] }),
    turn("convBBBB", 1, "estimate", "reply:answer", { signal: ["費用を気にする"], inGuide: false }),
    // 会話 C: 穴（ご案内の駅に無い一手・一手が読めない）
    turn("convCCCC", 0, "inquiry", "aix:meeting_place"),
    turn("convCCCC", 1, "inquiry", "aix:unknown"),
    // 時刻で送った挨拶は数えない
    turn("convCCCC", 2, null, "aix:greeting_viewing", { scope: "timed_greeting" }),
  ];
  const r = readoutOf(turns, { minRankN: 2 });
  t("scope=in の番だけ数える", r.turnsIn === 6, r.turnsIn);
  t("確かでない番を除いた数", r.sure === 5, r.sure);
  t("葉に入った番", r.coverage.matched === 4, r.coverage);
  t("確かな番で葉に入った番", r.coverage.matchedSure === 3, r.coverage);
  t("割合（全部）", r.coverage.all === Math.round((4 / 6) * 1000) / 1000, r.coverage.all);
  t("穴の種類", r.holes.move_not_in_table === 1 && r.holes.no_act === 1, r.holes);
  const leaf = (id: string) => r.leaves.find((l) => l.leaf === id);
  const pc = leaf("pc_promise"), ec = leaf("ec_answer");
  t("探す約束の葉に1番・進んだ", !!pc && pc.n === 1 && pc.advN === 1 && pc.advanced === 1 && pc.advRate === 1, pc);
  t("見積の後の答えの葉に2番・進まない", !!ec && ec.n === 2 && ec.nSure === 1 && ec.advanced === 0 && ec.advRate === 0, ec);
  t("順位は minRankN 以上の葉だけ", !!ec && ec.rank === 1 && !!pc && pc.rank === null, { ec: ec?.rank, pc: pc?.rank });
  t("葉の並びは番の多い順", r.leaves[0].n >= r.leaves[1].n && r.leaves[0].leaf === "ec_answer");
  t("使われない葉も n=0 で並ぶ", r.leaves.some((l) => l.n === 0 && l.advRate === null && l.rank === null));
  t("持ち主と目標の欄", r.leaves.every((l) => l.owner === "作業員W1" && l.target === null));
  // 見積の後の答え（ec_answer）は安さを添えて内覧か申込へつなぐ＝進める・探す約束（pc_promise）は約束で締める＝待つ・物件を送る（pc_send）は進める
  t("駅ごとの進める／待つ／穴", r.pushByStation.estimate?.進める === 2 && r.pushByStation.inquiry?.穴 === 2 && r.pushByStation.hearing?.待つ === 1 && r.pushByStation.pickup?.進める === 1, r.pushByStation);
  t("駅ごとの一手の数", JSON.stringify(r.stationMoves.estimate) === JSON.stringify([["reply:answer", 2]]), r.stationMoves.estimate);
  t("穴の多い型に駅と一手", r.topHoles.some((h) => h.kind === "move_not_in_table" && h.station === "inquiry" && h.act === "aix:meeting_place" && h.n === 1));
  t("結末の内訳", !!ec && ec.ends["止まった"] === 2);
  // 駅の中の比べ（駅をまたぐ順位は駅の進みやすさが混ざる）
  t("駅ごとの葉の比べ: 見積の駅の見積の後の答え", JSON.stringify(r.byStation.estimate?.map((x) => [x.leaf, x.n, x.advanced, x.rank])) === JSON.stringify([["ec_answer", 2, 0, 1]]), r.byStation.estimate);
  t("駅ごとの葉の比べ: 件数が足りない葉は順位なし", r.byStation.hearing?.[0]?.leaf === "pc_promise" && r.byStation.hearing[0].rank === null);
  const sumByLeaf = new Map<string, number>();
  for (const xs of Object.values(r.byStation)) for (const x of xs) sumByLeaf.set(x.leaf, (sumByLeaf.get(x.leaf) ?? 0) + x.n);
  t("駅ごとの数の和は葉の数と同じ", r.leaves.filter((l) => l.n > 0).every((l) => sumByLeaf.get(l.leaf) === l.n));
  // 答えの列（節目・結末）は葉の当てに効かない（W2 12/25: 替える合図・待つ合図の材料に答えの列を入れない）
  const answerSwapped = turns.map((x) => ({ ...x, next: { kind: "成約", h: 1 }, end: "成約" }));
  const r2 = readoutOf(answerSwapped, { minRankN: 2 });
  t("答えの列を変えても葉の当ては同じ", JSON.stringify(r2.leaves.map((l) => [l.leaf, l.n])) === JSON.stringify(r.leaves.map((l) => [l.leaf, l.n])) && r2.coverage.matched === r.coverage.matched);
  t("答えの列は物差しにだけ効く", r2.leaves.find((l) => l.leaf === "ec_answer")?.advanced === 2);
  const json = JSON.stringify(r);
  t("出力に会話の id が出ない", !/conv(AAAA|BBBB|CCCC)/.test(json));
  const line = strategyMorningLine(r);
  t("朝の1行", line.startsWith("作戦の表: 竹内さんの一手が葉に入る 66.7%") && line.includes("順位の付いた葉 1/") && line.includes("（2件以上）"), line);
  const r0 = readoutOf([]);
  t("番が無い時は割合が —", r0.coverage.all === null && strategyMorningLine(r0).includes("葉に入る —"));
  t("既定の物差しは表の STRATEGY_MEASURE", r0.measure.days === 7 && r0.measure.minRankN === 10);
}

// ── 地図と違う一手の見張り（#1696 ⑤）・合図の名の揃い（2026-12-25 W1） ──
{
  const mk = (station: string | null, agree: string | null, o: Partial<FullTurn> = {}) => turn("convDDDD", 0, station, "reply:answer", { agree, ...o });
  const rep = (k: number, f: () => FullTurn) => Array.from({ length: k }, f);
  const xs: FullTurn[] = [
    ...rep(7, () => mk("viewing_scheduled", "push_missed")),
    ...rep(3, () => mk("viewing_scheduled", "aix_match")), // 内覧予定 7/10＝70%
    ...rep(5, () => mk("estimate", "other_aix")),
    ...rep(5, () => mk("estimate", "reply_invite")), // 見積 5/10＝50%（超えない）
    ...rep(6, () => mk("viewed", "pushed_off_map")), // 内覧後 6/6 だが10番に足りない
    mk("viewing_scheduled", "push_missed", { branch: "viewing_lapsed" }), // 分かれ道の番は数えない
    mk("viewing_scheduled", "push_missed", { scope: "post_apply" }), // 申込以降は数えない
    mk("viewing_scheduled", null), // 穴の番は数えない（noAgree）
    mk(null, "push_missed"), // 駅なしは数えない
  ];
  const m = mapDisagreeOf(xs);
  const vs = m.rows.find((r) => r.station === "viewing_scheduled");
  t("地図: 内覧予定は 7/10（分かれ道・申込以降・穴・駅なしを数えない）", vs?.n === 10 && vs.bad === 7 && vs.rate === 0.7, vs);
  t("地図: 合う側は全部の記録の主の物差しと同じ（AGREE_SIDE・reply_invite は合う側）", m.rows.find((r) => r.station === "estimate")?.bad === 5);
  t("地図: 半分を超える駅は10番以上だけ（見積 50% は超えない・内覧後は6番）", m.over.map((r) => r.station).join() === "viewing_scheduled", m.over);
  t("地図: 腕のある駅に印", vs?.arms === true && m.rows.find((r) => r.station === "estimate")?.arms === false);
  t("地図: 駅は本線の順", m.rows.map((r) => r.station).join() === "estimate,viewing_scheduled,viewed", m.rows.map((r) => r.station));
  t("地図: agree のある番と穴の番を数える", m.noAgree === 1 && m.withAgree === 26, { noAgree: m.noAgree, withAgree: m.withAgree });
  const line = mapDisagreeLine(m);
  t("地図: 朝の1行", line === "地図と違う一手が半分を超える駅 1（内覧予定 70%〔腕あり・段3待ち〕）（10番以上の駅）", line);
  t("地図: minN を下げると内覧後も入る", mapDisagreeOf(xs, 5).over.map((r) => r.station).join() === "viewing_scheduled,viewed");
  // 見張りの0を信じない: agree の欄が無い表（前の形の turns.jsonl）は「欄なし」と出す
  const old = xs.map((x) => { const y = { ...x }; delete y.agree; return y; });
  const m0 = mapDisagreeOf(old);
  t("地図: agree の欄が無い表は 0 と言わない", m0.withAgree === 0 && mapDisagreeLine(m0).includes("agree の欄が無い") && !/駅 0/.test(mapDisagreeLine(m0)), mapDisagreeLine(m0));
  const rAll = readoutOf(xs, { minRankN: 10 });
  t("地図: 朝の1行に入る", strategyMorningLine(rAll).includes("・地図と違う一手が半分を超える駅 1（内覧予定 70%"), strategyMorningLine(rAll));
  // 合図の名（全部の記録の表 → 作戦の表）
  t("合図: 今の名簿は揃っている", signalSyncProblems(SIGNALS, STRATEGY_SIGNALS).length === 0, signalSyncProblems(SIGNALS, STRATEGY_SIGNALS));
  t("合図: 作戦の表に無い名を止める", signalSyncProblems(["部屋を見たい", "新しい合図", "その他"], ["部屋を見たい", "その他"]).some((e) => e.includes("新しい合図")));
  t("合図: 並びの違いを止める", signalSyncProblems(["遠方", "部屋を見たい", "その他"], ["部屋を見たい", "遠方", "その他"]).includes("合図の並びが違う"));
  t("合図: その他が最後でないのを止める", signalSyncProblems(["その他", "遠方"], ["遠方", "その他"]).some((e) => e.includes("最後")));
  t("合図: 作戦の表だけにある名は止めない（全部の記録の表が後から足す間）", signalSyncProblems(["部屋を見たい", "その他"], ["部屋を見たい", "申込の意思", "その他"]).length === 0);
  t("合図: 申込の意思はその他の前", STRATEGY_SIGNALS.indexOf("申込の意思") === STRATEGY_SIGNALS.length - 2);
  const unk = readoutOf([turn("convEEEE", 0, "proposing", "reply:answer", { signal: ["見たことの無い合図"] })]);
  t("合図: 作戦の表に無い合図の番を数えて朝の1行に出す", unk.unknownSignals["見たことの無い合図"] === 1 && strategyMorningLine(unk).includes("作戦の表の合図に無い合図 見たことの無い合図 1番"), unk.unknownSignals);
}

console.log(`strategy-readout: ${ok} ok / ${ng} ng`);
if (ng) process.exit(1);
