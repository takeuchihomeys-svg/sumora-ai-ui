// scripts/lib/__tests__/condition-map-chance.test.ts — 条件の地図の行の機会の大きさの数え（台帳 #2038・2026-12-29 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/condition-map-chance.test.ts（リポジトリの根から）・値は全部作り物（お客様の文も id も無い・竹内さんの一手の文も作り文）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHANCE_AUDIT_LIMIT, CHANCE_LINE, CHANCE_RESEARCH_HOURS, askedCutFieldsOf, auditsBeforeTurn, chanceCutsAt, chanceLines, chanceMoveOf, chanceSummaryOf, chanceVerdictOf,
  laterCurrentOf, researchAfterTurn, storedModeAtTurn, type ChanceAudit, type ChanceCuts, type ChanceMoveOf, type ChanceTurn,
} from "../condition-map-chance";
import { CONDITION_MAP_LOOKBACK_DAYS, type ConditionCut } from "../../../app/lib/condition-map-brain";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const has = (p: string, s: string, m: string) => ok(src(p).includes(s), `${m}（${p} に「${s}」が無い）`);
const H = 3_600_000;
const T = Date.parse("2026-12-10T03:00:00Z");
const A = (hAgo: number, site: string, snap: Record<string, unknown> | null, it: Record<string, unknown> | null, mode = "location"): ChanceAudit =>
  ({ site, area_mode: mode, created_at: new Date(T - hAgo * H).toISOString(), atMs: T - hAgo * H, customer_snapshot: snap, intended: it });
const WANT_1LDK = { floor_plan: "1LDK", rent_max: 80000 };
const CUT_1K = { floor_plan: "1K", rent_max: 80000, is_wide: false };

// ① 本番の読みの写し: [番−14日, 番)・新しい順・12回まで
{
  const rows = Array.from({ length: 15 }, (_, i) => A(15 - i, "itandi", WANT_1LDK, CUT_1K)); // 古い順（15時間前〜1時間前）
  const got = auditsBeforeTurn(rows, T);
  ok(got.length === CHANCE_AUDIT_LIMIT && CHANCE_AUDIT_LIMIT === 12, "12回まで（本番の .limit(12)）");
  ok(got[0].atMs === T - 1 * H && got[11].atMs === T - 12 * H, "新しい順");
  const edge = [A(14 * 24 + 1, "itandi", WANT_1LDK, CUT_1K), A(14 * 24 - 1, "itandi", WANT_1LDK, CUT_1K), A(0, "itandi", WANT_1LDK, CUT_1K), A(-1, "itandi", WANT_1LDK, CUT_1K)];
  const e = auditsBeforeTurn(edge, T);
  ok(e.length === 1 && e[0].atMs === T - (14 * 24 - 1) * H, "14日より前・番の時刻ちょうど・番の後は入らない");
  ok(CONDITION_MAP_LOOKBACK_DAYS === 14, "本番の日数は14日");
}

// ② 保存した検索の形の決めは、番より前に決まっていた時だけ
{
  ok(storedModeAtTurn(null, T) === null && storedModeAtTurn("station", T) === null, "形が無い・物でない");
  ok(storedModeAtTurn({ place: "station" }, T) === null, "at が無い（いつ決まったか分からない）は渡さない");
  ok(storedModeAtTurn({ place: "station", at: new Date(T + H).toISOString() }, T) === null, "番より後に決まった物は渡さない");
  const m = storedModeAtTurn({ place: "station", needs_check: 1, at: new Date(T - H).toISOString() }, T);
  ok(!!m && m.place === "station" && m.needs_check === true, "番より前に決まった物は渡す（needs_check は真偽に）");
}

// ③ 条件の行が出るはずか（上＝外さない・下＝後の写しで外す）
{
  ok(!chanceCutsAt([], T, null, null).searched, "検索が無い");
  ok(!chanceCutsAt([A(5, "itandi", WANT_1LDK, null)], T, null, null).searched, "入れようとした値の無い回だけ＝検索なしと同じ（本番の latestAuditPerSite）");
  ok(!chanceCutsAt([A(15 * 24, "itandi", WANT_1LDK, CUT_1K)], T, null, null).searched, "15日前の検索は見ない");
  const rows = [A(48, "itandi", WANT_1LDK, CUT_1K)];
  const c = chanceCutsAt(rows, T, null, null);
  ok(c.searched && c.sites === 1 && c.upper.length === 1 && c.upper[0].field === "floor_plan" && c.upper[0].site === "itandi" && c.upper[0].narrow, "間取りが狭く切れている（上）");
  ok(c.lower.length === 1, "後の写しも今の行も無い時は下も同じ（外す物が無い）");
  ok(chanceCutsAt(rows, T, null, { floor_plan: "1K", rent_max: 80000 }).lower.length === 0, "今の行で間取りが変わっていたら下では外す");
  const later = [...rows, A(-10, "itandi", { floor_plan: "1K", rent_max: 80000 }, { floor_plan: "1K", rent_max: 80000, is_wide: false })];
  const cl = chanceCutsAt(later, T, null, { floor_plan: "1LDK", rent_max: 80000 });
  ok(cl.upper.length === 1 && cl.lower.length === 0, "番の後の最初の検索の写しが先（今の行より前の時点）");
  ok(laterCurrentOf(later, T, null)?.floor_plan === "1K" && laterCurrentOf(rows, T, { x: 1 })?.x === 1 && laterCurrentOf(rows, T, null) === null, "下の行の選び");
  const rp = chanceCutsAt([A(48, "realpro", { rent_max: 80000 }, { rent_max: 70000, is_wide: false })], T, null, null);
  ok(rp.upper.length === 1 && rp.upper[0].field === "rent" && rp.upper[0].narrow, "家賃が狭く切れている（リアプロ）");
  const st = chanceCutsAt([A(48, "reins", { desired_area: "大阪市西区" }, { station_names: ["大阪"] }, "station")], T, null, null);
  ok(st.upper.length === 1 && st.upper[0].field === "area_station" && !st.upper[0].narrow, "駅の検索に市・区の言葉を混ぜた（エリア（駅））");
}

// ④ 竹内さんの一手の分け方（AIX を先に・返信は網ごと）
{
  const mv = (actKind: string | null, aixType: string | null, replyText: string | null, cutFields: ConditionCut["field"][] = []): ChanceMoveOf => chanceMoveOf({ actKind, aixType, replyText, cutFields });
  ok(mv("aix", "property_send", null).via === "AIX:物件を送る" && mv("both", "property_recommendation", "x").move === "探し直し", "物件を送る AIX は探し直し");
  ok(mv("aix", "condition_hearing", null).via === "AIX:条件ヒアリング" && mv("aix", "condition_hearing", null).move === "条件の確かめ", "条件ヒアリングの AIX は条件の確かめ");
  ok(mv("aix", "estimate_sheet", "ピックアップさせて頂きます").via === "AIX:ほか", "AIX だけの番は返信の文を見ない");
  ok(mv("reply", null, "ご条件に合うお部屋をピックアップさせて頂きます。").via === "返信:探す宣言", "返信の探す宣言は探し直し");
  ok(mv("reply", null, "ご希望のご条件をお聞かせ頂けますでしょうか。").via === "返信:条件を聞く", "条件を聞く文は条件の確かめ（本番の STAFF_CONDITION_ASK_RE）");
  const q = mv("reply", null, "西区以外のエリアもご検討可能でしょうか？", ["area_station"]);
  ok(q.move === "条件の確かめ" && q.via === "返信:欄の問い（私の読み）" && q.askedCutField === true, "切れている欄の問い");
  ok(mv("reply", null, "西区以外のエリアもご検討可能でしょうか？", ["rent"]).askedCutField === false, "切れていない欄の問い（直す方には数えるが、切れた欄を聞いたかは別）");
  ok(mv("reply", null, "当日は駅の改札で待ち合わせでよろしいでしょうか？", ["area_station"]).move === "ほか", "待ち合わせの確かめは欄の問いにしない");
  ok(mv("reply", null, "ご予算8万円以内で探しております。").move === "ほか", "問いでない文は欄の問いにしない");
  ok(mv("reply", null, null).via === "返信の文が読めない" && mv("both", "estimate_sheet", null).via === "AIX:ほか" && mv(null, null, "  ").via === "返信の文が読めない", "文が無い時");
  ok(mv("both", "estimate_sheet", "ご希望のエリアは西区だけで宜しいでしょうか？").move === "条件の確かめ", "both は AIX で決まらなければ返信の文を見る");
  const f = askedCutFieldsOf("ご希望のエリアですが、西区以外もご検討可能でしょうか？\nまた、ご予算は8万円までで宜しいでしょうか。築年数はこだわりますか？");
  ok(f.join(",") === "area_station,rent,building_age", "問いの欄（地図の正本の順・重なりあり）");
}

// ⑤ 番の後の探し直しと、切れていた葉のその後
{
  const base = [A(48, "itandi", WANT_1LDK, CUT_1K)];
  const cuts = chanceCutsAt(base, T, null, null).upper;
  const fixed = researchAfterTurn([...base, A(-10, "itandi", WANT_1LDK, { floor_plan: "1LDK", rent_max: 80000, is_wide: false })], T, cuts, null);
  ok(fixed.researched && fixed.leaves.join() === "直った", "同じサイトの次の検索で直った");
  ok(researchAfterTurn([...base, A(-10, "itandi", WANT_1LDK, CUT_1K)], T, cuts, null).leaves.join() === "まだ", "まだ切れている");
  const other = researchAfterTurn([...base, A(-10, "realpro", WANT_1LDK, { floor_plan: "1LDK", rent_max: 80000 })], T, cuts, null);
  ok(other.researched && other.leaves.join() === "検索なし", "別のサイトだけ＝探し直したが同じサイトの検索なし");
  const late = researchAfterTurn([...base, A(-(CHANCE_RESEARCH_HOURS + 1), "itandi", WANT_1LDK, { floor_plan: "1LDK" })], T, cuts, null);
  ok(!late.researched && late.leaves.join() === "検索なし", "72時間より後は数えない");
  const noIt = researchAfterTurn([...base, A(-10, "itandi", WANT_1LDK, null)], T, cuts, null);
  ok(noIt.researched && noIt.leaves.join() === "検索なし", "入れようとした値の無い回は探し直しには数えるが、葉は比べない");
  ok(researchAfterTurn(base, T, [], null).leaves.length === 0, "切れていない番は葉が無い");
}

// ⑥ まとめ・線・行
{
  const cutOf = (field: ConditionCut["field"]): ConditionCut => ({ field, stage: "search", site: "itandi", narrow: true });
  const cuts = (upper: ConditionCut[], lower = upper): ChanceCuts => ({ searched: true, sites: 1, upper, lower });
  const M = (move: ChanceMoveOf["move"], via: ChanceMoveOf["via"], askedCutField: boolean | null = null): ChanceMoveOf => ({ move, via, askedCutField });
  const none: ChanceCuts = { searched: false, sites: 0, upper: [], lower: [] };
  const turns: ChanceTurn[] = [
    { dayJst: "2026-09-01", beforeAudits: true, hasCustomer: true, cuts: none, move: M("ほか", "返信:ほか"), research: null },
    { dayJst: "2026-09-02", beforeAudits: true, hasCustomer: false, cuts: none, move: M("ほか", "返信:ほか"), research: null },
    { dayJst: "2026-12-01", beforeAudits: false, hasCustomer: false, cuts: none, move: M("ほか", "返信:ほか"), research: null },
    { dayJst: "2026-12-01", beforeAudits: false, hasCustomer: true, cuts: none, move: M("ほか", "返信:ほか"), research: null },
    { dayJst: "2026-11-29", beforeAudits: false, hasCustomer: true, cuts: cuts([cutOf("floor_plan")]), move: M("探し直し", "AIX:物件を送る"), research: { researched: true, leaves: ["直った"] } },
    { dayJst: "2026-12-28", beforeAudits: false, hasCustomer: true, cuts: cuts([cutOf("rent"), cutOf("floor_plan")], []), move: M("条件の確かめ", "返信:欄の問い（私の読み）", true), research: { researched: false, leaves: ["検索なし", "検索なし"] } },
    { dayJst: "2026-12-29", beforeAudits: false, hasCustomer: true, cuts: cuts([cutOf("walk")]), move: M("ほか", "返信:ほか"), research: { researched: true, leaves: ["まだ"] } },
    ...Array.from({ length: 4 }, (_, i): ChanceTurn => ({ dayJst: "2026-11-28", beforeAudits: false, hasCustomer: true, cuts: cuts([]), move: i === 0 ? M("探し直し", "返信:探す宣言") : M("ほか", "返信:ほか"), research: { researched: i < 2, leaves: [] } })),
  ];
  const s = chanceSummaryOf(turns, "2026-12-29");
  ok(s.n === 11 && s.beforeAudits === 2 && s.noCustomer === 1 && s.noSearch === 1 && s.searched === 7, "番の内訳（検索の記録が始まる前は先に分ける）");
  ok(s.upper.n === 3 && s.lower.n === 2 && s.base.n === 4 && s.narrowUpper === 3, "上・下・比べの側");
  ok(s.upper.fix === 2 && s.upper.byMove["探し直し"] === 1 && s.upper.byMove["条件の確かめ"] === 1 && s.upper.askedCut === 1, "上の一手");
  ok(s.base.fix === 1 && s.base.researched === 2 && s.upper.researched === 2, "比べの側の一手と探し直し");
  ok(s.fieldsUpper.get("間取り") === 2 && s.fieldsUpper.get("家賃") === 1 && s.fieldsLower.get("家賃") === undefined, "切れていた欄は番の数（同じ番の同じ欄は1）");
  ok(s.leaves["直った"] === 1 && s.leaves["まだ"] === 1 && s.leaves["検索なし"] === 2, "葉のその後");
  ok(s.recent.from === "2026-11-29" && s.recent.to === "2026-12-28" && s.recent.upper === 2 && s.recent.lower === 1 && s.recent.searched === 2 && s.recent.maxUpperDay === 1 && s.recent.daysWithUpper === 2, "直近30日は今日を入れない前日まで");
  const v = chanceVerdictOf(s);
  ok(v.verdict === "少ない" && v.why.includes(`線 ${CHANCE_LINE.perDay}`), "1日の下の数が線の下＝少ない");
  const lines = chanceLines(s);
  ok(lines.length === 9 && lines[0].startsWith("番の内訳: 全部 11・検索の記録が始まる前 2") && lines[8].startsWith("機会の読み（私の線）: 少ない"), "行の形");
  ok(lines.every((l) => !/[0-9a-f]{8}-[0-9a-f]{4}/.test(l)), "id を出さない");
  // 線の上: 毎日の下の数が多く、比べの側より直す方の割合が高い
  const many: ChanceTurn[] = [
    ...Array.from({ length: 60 }, (_, i): ChanceTurn => ({ dayJst: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}`, beforeAudits: false, hasCustomer: true, cuts: cuts([cutOf("rent")]), move: i % 2 ? M("探し直し", "AIX:物件を送る") : M("ほか", "返信:ほか"), research: { researched: false, leaves: ["検索なし"] } })),
    ...Array.from({ length: 10 }, (_, i): ChanceTurn => ({ dayJst: "2026-12-05", beforeAudits: false, hasCustomer: true, cuts: cuts([]), move: i === 0 ? M("探し直し", "AIX:物件を送る") : M("ほか", "返信:ほか"), research: { researched: false, leaves: [] } })),
  ];
  ok(chanceVerdictOf(chanceSummaryOf(many, "2026-12-29")).verdict === "多い", "1日2番・直す方 50% と 10%＝多い");
  ok(chanceVerdictOf(chanceSummaryOf(many.slice(0, 60), "2026-12-29")).verdict === "分からない", "比べの側が0＝分からない");
  ok(chanceVerdictOf(chanceSummaryOf(turns.slice(0, 4), "2026-12-29")).verdict === "少ない", "条件の行が出るはずの番が0＝少ない");
}

// ⑦ 本番の読みと台本の形の釘（本番が変わったらここで止まる）
{
  const B = "app/lib/condition-map-brain.ts";
  has(B, '.order("created_at", { ascending: false }).limit(12);', "本番は新しい順に12回");
  has(B, ".gte(\"created_at\", sinceIso)", "本番は14日前から");
  has(B, "const latest = latestAuditPerSite(rows);", "本番はサイトごとの最新");
  has(B, "const cuts = conditionCutsOf(latest, ct?.search_mode ?? null, current);", "本番は検索の形の決めと今の行で切れている葉を出す");
  has("app/lib/brain-core.ts", "brainPickupTiersMaterial(supabase, propertyCustomerId, pc as Record<string, unknown> | null, markSink, conversationId)", "本番はお客様の行のある番で呼ぶ");
  has("app/lib/conductor-turn-vectors.ts", "source_key: `msg:${o.sendId}`", "番の鍵は竹内さんの最初の送信の id（台本は返信の文をここから読む）");
  const S = src("scripts/audit-condition-map-chance.ts");
  ok(S.includes("if (jstHour >= 9 && jstHour < 22 && !(FORCE && LIMIT > 0))"), "営業時間は回さない（手元の確かめは --force と --limit を一緒に）");
  ok(!/\.(insert|upsert|update|delete)\(/.test(S), "書かない（読むだけ）");
  ok(!S.includes("process.exit(") && S.includes("process.exitCode = 1"), "終わりは process.exitCode（落とさない）");
  ok(!S.includes("customer_name") && !S.includes("situation") && !S.includes("embedding"), "名前・状況の文・埋め込みは読まない");
  ok(S.includes('from "./lib/turn-row-kind"') && S.includes("turnSplit.main.map(withoutTurn)"), "本線だけ数える（#1963 A3）");
}
console.log(`condition-map-chance: ${n} ok`);
