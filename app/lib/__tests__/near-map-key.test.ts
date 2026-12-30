// app/lib/__tests__/near-map-key.test.ts — 入口の意見の近い番を地図（駅・細かい状態）の重みで並べ直す（台帳 #1890 A・2026-12-28 作業員W2）
//   実行: npx tsx app/lib/__tests__/near-map-key.test.ts（DB・LLM には繋がない・作り物の sb と fetch・値は作り物だけ）
//   確かめる事（文言の有無でなく構造）:
//     ① 段: 既定 off・記録だけ／使うの読み分け（use が強い）・名簿に3つとも既定 off
//     ② 引き: 80件・線 0.3 の答えから取り出す文の側（線 0.2・頭 40件）は、今の 40件・線 0.2 の答えと同じ（乱数の答え 300通り）
//     ③ 今の番の鍵: 駅は resolveRouteNode と同じ・細かい状態は表の網（turn-backdata.burstBefore＋turn-substate-src.substateNetV2Of＝網 v2・12/30 から・env を見ない）と同じ（束の切れ目・12通・画像の行）
//     ④ 点と並べ方: 重みは 0.05／0.1・null 同士は重みにしない・線 0.3（0.3 は入る・NaN は入らない）・上位 40・同点は近い順→鍵の順
//     ⑤ 意見: 重み 0 で線 0.2 の内なら今の意見と同じ・重みで多数が替わる・手本の選び直し（同じ組だけ）・上位2つの形
//     ⑥ 受け取り: off／時間切れ／記録だけは同じ物をそのまま返す（1字も変わらない）・使うは1行と読む側の1行と inBand を替える・列が読めない時と例外は今のまま・ログは数と id だけ
//     ⑦ サーバー（作り物の sb）: off は RPC 40／0.2・列の読み無し・map 無し（今と同じ）。記録だけ・使うは 80／0.3・列の読み1回・文の側の答えは off と同じ・時間（tookMs）
//     ⑥b 試験の届きの門の印（統括役の決め 12/28 午後）: off・時間切れ・記録だけ・列が読めない・1行が今と同じ番は印なし（渡した material_marks は1字も変わらない）・使う段で1行が替わった番だけ near_map_key＝1（他の欄は触らない）
//     ⑥c 持つの印（#1890 の次の手・統括役の決め 12/30 9時台）: 使う段で今の番に細かい状態がある番だけ near_map_sub＝1（1行が替わったかに依らない・列が読めない・壊れた map も付く）・
//        細かい状態の無い番・記録だけ・off・時間切れ・map 無しは書かない・名は連携の地図の分母の字と同じ
//     ⑧ 画面（.tsx）から新しい部品に届かない（12/18 の失敗の型）
//     ⑨ brain-core の受け取りは今ある try の中の1行だけ（if・try を足さない・その1行にも ?. ?? 三項 && || を置かない＝flow-budget・印は materialMarks を渡す・前の行は nearTrace・後ろの r の使い方は今のまま・使う名の宣言はこの行より前・地図の部品の名はこの1行だけ）＋悪い作り10を止める自己点検
//   悪い入力: 列の読みの誤り・0行・行の駅が他の駅・駅の無い番（重み 0）・時間切れ（null）・壊れた map
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
delete process.env.REPLAY_FLOOR_FILE;
delete process.env.NEAR_MAP_KEY;
delete process.env.NEAR_MAP_KEY_RECORD;
delete process.env.NEAR_SUB_READ;
delete process.env.NEAR_OPINION_TOP2;
process.env.OPENAI_API_KEY = "test-key-not-real"; // 埋め込みは作り物の fetch が返す

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  NEAR_MAP_BAND, NEAR_MAP_FETCH, NEAR_MAP_TOP, NEAR_MAP_W_NODE, NEAR_MAP_W_SUB, NEAR_TEXT_FETCH, NEAR_MAP_LOG_TAG,
  nearMapReadMode, nearMapKeyOn, nearMapKeyRecordOn, nearTextHitsOf, nearMapBurstOf, nearMapQueryOf, nearMapScore, nearMapRank,
  nearSameGroup, nearMapOpinion, nearOpinionAtTake, NEAR_MAP_MARK, NEAR_MAP_SUB_MARK, nearMapMarksOf, type NearMapHit, type NearMapCtx, type NearTakeResult, type NearMapTrace,
} from "../near-map-key";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { NEAR_REACH_SWITCHES } from "../../../scripts/lib/near-opinion-reach";
import { nearOpinion, nearOpinionDigest, nearOpinionLine, nearOpinionReadLine, NEAR_OPINION_BAND, type NearTurnRow } from "../conductor-near-opinion";
import { resolveRouteNode } from "../apply-route-map";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { burstBefore, substateIdOf, type BdMsg } from "../../../scripts/lib/turn-backdata";
import { substateNetV2Of } from "../../../scripts/lib/turn-substate-src";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}${info === undefined ? "" : ` → ${JSON.stringify(info).slice(0, 600)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");

// ─── 作り物の fetch（埋め込みだけ） ───
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.startsWith("https://api.openai.com/v1/embeddings")) return new Response(JSON.stringify({ data: [{ embedding: [0.01, 0.02, 0.03] }] }), { status: 200, headers: { "content-type": "application/json" } });
  throw new Error("net off (test)");
}) as typeof fetch;

// ─── 乱数（種つき） ───
let seed = 1890;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const H = (key: string, distance: number, route: "aix" | "reply", o: Partial<NearMapHit> = {}): NearMapHit => ({ key, distance, route, aix: route === "aix" ? "aix_a" : null, picker: null, situation: null, focus: null, node: null, sub: null, ...o });
const Q_MAP = { node: "proposing", sub: "cost_installment" };
/** 文の近さだけでは返信と AIX が半々（意見なし）・同じ駅と細かい状態の AIX の番が線 0.24〜0.27 に 30 */
const weightPool = (sit?: { rep?: string; map?: string }): NearMapHit[] => [
  ...Array.from({ length: 20 }, (_, i) => H(`rep${i}`, 0.21 + i * 0.002, "reply", sit?.rep ? { situation: sit.rep } : {})),
  ...Array.from({ length: 20 }, (_, i) => H(`mix${i}`, 0.2 + i * 0.001, i % 2 ? "aix" : "reply")),
  ...Array.from({ length: 30 }, (_, i) => H(`map${i}`, 0.24 + i * 0.001, "aix", { node: Q_MAP.node, sub: Q_MAP.sub, ...(sit?.map ? { situation: sit.map } : {}) })),
];

(async () => {
  // ── ① 段 ──
  t("既定（env なし）は off", nearMapReadMode({}) === "off" && !nearMapKeyOn({}) && !nearMapKeyRecordOn({}));
  t("NEAR_MAP_KEY_RECORD=on は記録だけ", nearMapReadMode({ NEAR_MAP_KEY_RECORD: "on" }) === "record");
  t("NEAR_MAP_KEY=on は使う", nearMapReadMode({ NEAR_MAP_KEY: "on" }) === "use");
  t("両方 on は使う（use が強い）", nearMapReadMode({ NEAR_MAP_KEY: "on", NEAR_MAP_KEY_RECORD: "on" }) === "use");
  t("off の文字は off", nearMapReadMode({ NEAR_MAP_KEY: "off", NEAR_MAP_KEY_RECORD: "off" }) === "off");
  for (const name of ["NEAR_MAP_KEY_RECORD", "NEAR_MAP_KEY", "NEAR_SUB_READ"]) {
    const s = STAGED_SWITCHES.find((x) => x.name === name);
    t(`名簿に ${name}（既定 off・読み込み時の定数でない）`, !!s && s.defaultStage.kind === "off" && !s.loadTimeOnly && !s.codeDefaultOnDay, s);
  }
  {
    const cid = "00000000-0000-4000-8000-000000001890";
    const ctx = { conversationId: cid, overrides: [{ switch_name: "NEAR_MAP_KEY_RECORD", stage: "all" }], loadedAt: Date.now(), fellBack: false };
    t("表の段 all（入れ物の中）で記録だけ", runWithSwitchStage(ctx, () => nearMapReadMode({})) === "record");
    const ctx2 = { ...ctx, overrides: [{ switch_name: "NEAR_MAP_KEY_RECORD", stage: "all" }, { switch_name: "NEAR_MAP_KEY", stage: "all" }] };
    t("表の段 all 2つ（入れ物の中）で使う", runWithSwitchStage(ctx2, () => nearMapReadMode({})) === "use");
  }
  t("定数: 線 0.3・80件・上位 40・重み 0.05／0.1・文の側 40", NEAR_MAP_BAND === 0.3 && NEAR_MAP_FETCH === 80 && NEAR_MAP_TOP === 40 && NEAR_MAP_W_NODE === 0.05 && NEAR_MAP_W_SUB === 0.1 && NEAR_TEXT_FETCH === 40 && NEAR_OPINION_BAND === 0.2);

  // ── ② 引き: 80／0.3 の答えの文の側 ＝ 今の 40／0.2 の答え ──
  {
    let bad = 0, sawMoreThan40 = 0, sawFew = 0;
    for (let k = 0; k < 300; k++) {
      const n = Math.floor(rnd() * 160);
      const pool = Array.from({ length: n }, (_, i) => ({ key: `k${k}-${i}`, distance: Math.round(rnd() * 0.45 * 1e6) / 1e6 })).sort((a, b) => a.distance - b.distance || (a.key < b.key ? -1 : 1));
      const rpc = (count: number, band: number) => pool.filter((h) => h.distance <= band).slice(0, count); // 正確な並び（EXPLAIN は seq scan＝距離の順の頭）
      const oldAns = rpc(40, 0.2), newAns = rpc(NEAR_MAP_FETCH, NEAR_MAP_BAND);
      if (JSON.stringify(nearTextHitsOf(newAns)) !== JSON.stringify(oldAns)) bad++;
      if (pool.filter((h) => h.distance <= 0.2).length > 40) sawMoreThan40++;
      if (oldAns.length < 40) sawFew++;
    }
    t("80／0.3 の答えの頭（線 0.2・40件）は今の答えと同じ（300通り・40件を超える場合と足りない場合の両方を含む）", bad === 0 && sawMoreThan40 > 5 && sawFew > 5, { bad, sawMoreThan40, sawFew });
    t("文の側は線 0.2 を超えない・40件まで", nearTextHitsOf([{ distance: 0.2 }, { distance: 0.2000001 }]).length === 1 && nearTextHitsOf(Array.from({ length: 50 }, () => ({ distance: 0.1 }))).length === 40);
  }

  // ── ③ 今の番の鍵 ──
  {
    const chrono: BdMsg[] = [
      { id: "1", sender: "staff", text: "作り物のこちらの文", atMs: 1 },
      { id: "2", sender: "customer", text: "審査は通りますか（作り物）", atMs: 2 },
      { id: "3", sender: "staff", text: "作り物の返事", atMs: 3 },
      { id: "4", sender: "customer", text: "分割で払えますか（作り物）", atMs: 4 },
      { id: "5", sender: "customer", text: "[画像]", atMs: 5 },
      { id: "6", sender: "customer", text: null, atMs: 6 },
    ];
    const newest = [...chrono].reverse().map((m) => ({ sender: m.sender, text: m.text }));
    t("束は表の作りと同じ（こちらの通で切れる・画像の行と空の行も入る・時刻順）", JSON.stringify(nearMapBurstOf(newest)) === JSON.stringify(burstBefore(chrono, chrono.length)), { a: nearMapBurstOf(newest), b: burstBefore(chrono, chrono.length) });
    const many: BdMsg[] = Array.from({ length: 20 }, (_, i) => ({ id: String(i), sender: "customer", text: `作り物 ${i}`, atMs: i }));
    t("束は12通まで（表の作りと同じ・新しい方から）", JSON.stringify(nearMapBurstOf([...many].reverse())) === JSON.stringify(burstBefore(many, many.length)) && nearMapBurstOf([...many].reverse()).length === 12);
    t("頭がこちらの通なら束は空（表の作りも空）", nearMapBurstOf([{ sender: "staff", text: "x" }, { sender: "customer", text: "分割" }]).length === 0 && burstBefore([{ id: "a", sender: "customer", text: "分割", atMs: 1 }, { id: "b", sender: "staff", text: "x", atMs: 2 }], 2).length === 0);
    t("通が無い・null は空", nearMapBurstOf(null).length === 0 && nearMapBurstOf(undefined).length === 0 && nearMapBurstOf([]).length === 0);
    const q = nearMapQueryOf({ stage: null, searching: null, ledger: null, routeType: null, messages: newest });
    t("細かい状態は表の網（substateNetV2Of＝網 v2）と同じ", q.sub === substateNetV2Of(burstBefore(chrono, chrono.length)) && q.sub !== null, q);
    // 2026-12-30（#1890・統括役の決め）: 今の番の網は v2 固定（表の LLM の札が無い行の網と同じ）・env を見ない。v1 と v2 で札が割れる作り物の束で確かめる
    {
      const one = (text: string) => [{ sender: "customer", text }];
      const condForm = "ご希望条件\nエリア：作り物の町\n家賃：7万円まで\n間取り：1K\n入居時期：3月\n保証会社：利用可";
      const pet = "ペットは飼えますか（作り物）";
      const qa = nearMapQueryOf({ messages: one(condForm) }), qb = nearMapQueryOf({ messages: one(pet) });
      t("網 v1 と v2 で札が割れる束は v2 の札（表の網）・v1 の札ではない", qa.sub === substateNetV2Of([condForm]) && qa.sub === "hearing_many_conditions" && substateIdOf([condForm]) === "apply_screening_worry", { qa, v1: substateIdOf([condForm]) });
      t("網 v1 では状態なし・v2 では状態ありの束も v2 の札", qb.sub === "proposing_detail_question" && qb.sub === substateNetV2Of([pet]) && substateIdOf([pet]) === null, { qb, v1: substateIdOf([pet]) });
      const envWas = process.env.ROUTE_SUBSTATE_NET_V2;
      try {
        const subs: Array<string | null> = [];
        for (const v of ["off", "on", undefined]) { if (v === undefined) delete process.env.ROUTE_SUBSTATE_NET_V2; else process.env.ROUTE_SUBSTATE_NET_V2 = v; subs.push(nearMapQueryOf({ messages: one(condForm) }).sub, nearMapQueryOf({ messages: one(pet) }).sub); }
        t("env の ROUTE_SUBSTATE_NET_V2（off・on・無い）で今の番の札は変わらない（env を見ない）", JSON.stringify(subs) === JSON.stringify(["hearing_many_conditions", "proposing_detail_question", "hearing_many_conditions", "proposing_detail_question", "hearing_many_conditions", "proposing_detail_question"]), subs);
      } finally { if (envWas === undefined) delete process.env.ROUTE_SUBSTATE_NET_V2; else process.env.ROUTE_SUBSTATE_NET_V2 = envWas; }
    }
    t("段階が無い番は駅 null（重み 0）", q.node === null);
    const stages = [null, "first", "searching", "proposing", "viewing", "applying", "after_viewing"] as const;
    const reasons = [null, "pickup_promised", "watch_promised", "sent_after_focus"] as const;
    const routeTypes = [null, "condition_feedback", "property_question"] as const;
    let diff = 0, combos = 0, diffState = 0;
    const seen = new Set<string>();
    for (const stage of stages) for (const reason of reasons) for (const routeType of routeTypes) for (const sent of [0, 3]) {
      const sig = { stage: stage as never, searching: reason ? { active: true, reason: reason as never } : null, ledger: { propertiesSentCount: sent, pickupPromisedUnfulfilled: reason === "pickup_promised", estimateSent: false, conditionAsked: sent > 0 } as never, routeType: routeType as never };
      const want = resolveRouteNode(sig).node ?? null;
      const got = nearMapQueryOf({ ...sig, messages: [] }).node;
      const gotState = nearMapQueryOf({ state: { stage: sig.stage, searching: sig.searching }, ledger: sig.ledger, routeType: sig.routeType, messages: [] }).node;
      combos++;
      if (want !== got) diff++;
      if (want !== gotState) diffState++;
      if (got) seen.add(got);
    }
    t(`駅は resolveRouteNode と同じ（${combos}通り・駅が2つ以上出る）`, diff === 0 && seen.size >= 2, { diff, seen: [...seen] });
    t(`brain-core の渡し方（state に customerState・?. ?? は部品の中）でも駅は同じ（${combos}通り）`, diffState === 0 && combos > 100, { diffState });
    t("state が null・無い番は段階なし＝resolveRouteNode の stage null と同じ", nearMapQueryOf({ state: null, ledger: null, routeType: null, messages: [] }).node === (resolveRouteNode({ stage: null, searching: null, ledger: null, routeType: null }).node ?? null)
      && nearMapQueryOf({ messages: [] }).node === (resolveRouteNode({ stage: null, searching: null, ledger: null, routeType: null }).node ?? null));
    t("壊れた入力でも投げない（null の鍵）", (() => {
      try {
        const r = nearMapQueryOf({ stage: "searching" as never, searching: { get active(): boolean { throw new Error("x"); } } as never, ledger: null, routeType: null, messages: [{ sender: "customer", get text(): string { throw new Error("y"); } }] });
        return r.sub === null;
      } catch { return false; }
    })());
  }

  // ── ④ 点と並べ方 ──
  {
    const q = Q_MAP;
    t("点: 同じ駅 +0.05・同じ細かい状態 +0.1・両方 +0.15", nearMapScore(H("a", 0.2, "aix", { node: "proposing" }), q) === 0.85 && nearMapScore(H("a", 0.2, "aix", { sub: "cost_installment" }), q) === 0.9 && nearMapScore(H("a", 0.2, "aix", { node: "proposing", sub: "cost_installment" }), q) === 0.95);
    t("点: 違う駅・違う状態は 0", nearMapScore(H("a", 0.2, "aix", { node: "hearing", sub: "viewing_dates" }), q) === 0.8);
    t("点: 今の番の鍵が null なら行も null でも重みにしない（null 同士は同じにしない）", nearMapScore(H("a", 0.2, "aix"), { node: null, sub: null }) === 0.8 && nearMapScore(H("a", 0.2, "aix", { node: "x" }), { node: null, sub: null }) === 0.8);
    const hits = [H("far", 0.3, "aix"), H("over", 0.3000001, "aix"), H("nan", Number.NaN, "aix"), H("near", 0.1, "reply"), H("boost", 0.25, "aix", { node: "proposing", sub: "cost_installment" })];
    const r = nearMapRank(hits, q);
    t("並べ方: 線 0.3 は入る・超えと NaN は入らない", r.map((x) => x.key).join(",") === "near,boost,far", r.map((x) => [x.key, x.score]));
    t("並べ方: 元の距離（d0）と点を持つ", r[1].d0 === 0.25 && r[1].score === 0.9);
    const tie = nearMapRank([H("b", 0.2, "aix"), H("a", 0.2, "aix"), H("c", 0.15, "aix")], q);
    t("同じ近さは鍵の順", tie.map((x) => x.key).join(",") === "c,a,b", tie.map((x) => [x.key, x.score, x.d0]));
    const tie2 = nearMapRank([H("y", 0.2, "aix", { node: "proposing" }), H("x", 0.15, "aix")], q);
    t("同点（0.85）は元の距離の近い方が先", tie2.map((x) => x.key).join(",") === "x,y", tie2.map((x) => [x.key, x.score]));
    const big = nearMapRank(Array.from({ length: 70 }, (_, i) => H(`h${String(i).padStart(2, "0")}`, 0.1 + i * 0.002, "reply")), q);
    t("上位 40 まで", big.length === 40 && big[39].key === "h39");
  }

  // ── ⑤ 意見 ──
  {
    const qNone = { node: null, sub: null };
    let same = 0, total = 0;
    for (let k = 0; k < 200; k++) {
      const n = 3 + Math.floor(rnd() * 37);
      const rows: NearMapHit[] = Array.from({ length: n }, (_, i) => {
        const aix = rnd() < 0.7;
        return H(`r${k}-${String(i).padStart(2, "0")}`, Math.round(rnd() * 0.2 * 1e6) / 1e6, aix ? "aix" : "reply", aix ? { aix: rnd() < 0.8 ? "aix_a" : "aix_b" } : { focus: rnd() < 0.5 ? "promise_make" : null });
      });
      const textOp = nearOpinion(rows.map((r) => ({ key: r.key, distance: r.distance, route: r.route, aix: r.aix, picker: r.picker, situation: r.situation, focus: r.focus })), { top2: false });
      const mapOp = nearMapOpinion(nearMapRank(rows, qNone), { top2: false });
      total++;
      if (nearOpinionDigest(textOp) === nearOpinionDigest(mapOp) && (textOp?.exemplar.key ?? null) === (mapOp?.exemplar.key ?? null)) same++;
    }
    t("重み 0・線 0.2 の内・40件以下なら今の意見と同じ（200通り・手本も同じ）", same === total, { same, total });
    const q = Q_MAP;
    const pool = weightPool();
    const noW = nearMapOpinion(nearMapRank(pool, qNone), { top2: false });
    const withW = nearMapOpinion(nearMapRank(pool, q), { top2: false });
    t("重みなしは意見なし（割合 0.8 未満）・重みありは AIX の意見", noW === null && withW?.move === "AIX" && withW.aix === "aix_a" && withW.n === 40, { noW: nearOpinionDigest(noW), withW: nearOpinionDigest(withW) });
    t("重みありの手本は一番点の高い同じ一手の番（同じ駅・状態の AIX）", !!withW && withW.exemplar.key.startsWith("map"), withW?.exemplar.key);
    t("意見の行の距離は 1−点（線の外の番も意見に入る＝線は付けない）", !!withW && Math.abs(withW.exemplar.distance - (1 - nearMapScore(pool.find((h) => h.key === withW.exemplar.key)!, q))) < 1e-9);
    const pref = nearMapOpinion(nearMapRank(pool, q), { top2: false, preferKey: "mix1" });
    t("preferKey が同じ組（AIX:aix_a）なら手本にする", pref?.exemplar.key === "mix1" && nearOpinionDigest(pref) === nearOpinionDigest(withW));
    const prefBad = nearMapOpinion(nearMapRank(pool, q), { top2: false, preferKey: "mix0" });
    t("preferKey が違う組（返信）なら選ばない", !!prefBad && prefBad.exemplar.key === withW?.exemplar.key);
    const prefNone = nearMapOpinion(nearMapRank(pool, q), { top2: false, preferKey: "nothing" });
    t("preferKey が並びに無ければ選ばない", !!prefNone && prefNone.exemplar.key === withW?.exemplar.key);
    t("5件未満は意見なし（今と同じ線）", nearMapOpinion(nearMapRank(pool.slice(40, 44), q), { top2: false }) === null);
    t("minShare を渡すとその線（0.5 なら半々でも出る）", nearMapOpinion(nearMapRank(pool.slice(20, 40), qNone), { top2: false, minShare: 0.5 }) !== null && nearMapOpinion(nearMapRank(pool.slice(20, 40), qNone), { top2: false }) === null);
    const t2 = nearMapOpinion(nearMapRank(pool, q), { top2: true, preferKey: "mix1" });
    t("上位2つの形も作れる・preferKey は1つ目の手本にも", !!t2?.top2 && t2.top2.top[0].exemplar.key === "mix1" && t2.exemplar.key === "mix1", t2 ? nearOpinionDigest(t2) : null);
    const aixRow = pool[45], repRow = pool[0];
    t("nearSameGroup: AIX は種類・返信は重点（無ければ返信なら何でも）",
      nearSameGroup({ move: "AIX", aix: "aix_a", share: 1, n: 5, agree: 5, exemplar: aixRow }, aixRow) && !nearSameGroup({ move: "AIX", aix: "aix_b", share: 1, n: 5, agree: 5, exemplar: aixRow }, aixRow)
      && nearSameGroup({ move: "返信", aix: null, share: 1, n: 5, agree: 5, exemplar: repRow, replyFocus: null }, repRow) && !nearSameGroup({ move: "返信", aix: null, share: 1, n: 5, agree: 5, exemplar: repRow, replyFocus: "promise_make" }, repRow)
      && !nearSameGroup({ move: "AIX", aix: "aix_a", share: 1, n: 5, agree: 5, exemplar: aixRow }, repRow));
  }

  // ── ⑥ 受け取り ──
  {
    const q = Q_MAP;
    const ctx: NearMapCtx = { conversationId: "00000000-0000-4000-8000-0000000018a0", stage: "searching" as never, searching: { active: true, reason: "sent_after_focus" } as never, ledger: null, routeType: null, messages: [{ sender: "customer", text: "分割で払えますか（作り物の秘密の語 ZZQX）" }] };
    const qc = nearMapQueryOf(ctx);
    t("受け取りの鍵（作り物の番）: 駅 proposing・細かい状態 cost_installment", qc.node === q.node && qc.sub === q.sub, qc);
    const pool = weightPool({ rep: "場面: question\nお客様: 作り物の秘密の語 ZZQX", map: "場面: question\nお客様: 作り物" });
    const base: NearTakeResult = { op: null, line: "", inBand: 10 };
    const logs: string[] = [];
    const log = (s: string) => { logs.push(s); };
    // off（map が無い）
    const offR: NearTakeResult = { ...base };
    const offJson = JSON.stringify(offR);
    const offTrace: NearMapTrace = { stage: "done", ms: {}, end: "ok", mapMode: "off", tookMs: 321.4 };
    const got = nearOpinionAtTake(offR, ctx, offTrace, { log });
    t("off: 同じ物をそのまま返す（1字も変わらない）", got === offR && JSON.stringify(got) === offJson && !("map" in offR) && offTrace.read === undefined);
    const l0 = JSON.parse(logs[0] ?? "{}");
    t("off: ログは1行（時間と段だけ）", logs.length === 1 && l0.tag === NEAR_MAP_LOG_TAG && l0.mode === "off" && l0.tookMs === 321 && l0.timeout === false && !("now" in l0) && l0.conversationId === ctx.conversationId, l0);
    // 時間切れ（null）
    logs.length = 0;
    t("時間切れ: null をそのまま", nearOpinionAtTake(null, ctx, { stage: "rpc", ms: {}, end: "clock", mapMode: "record" }, { log }) === null);
    const l1 = JSON.parse(logs[0] ?? "{}");
    t("時間切れ: ログに timeout と終わり方（clock）と段", l1.timeout === true && l1.end === "clock" && l1.mode === "record" && l1.tookMs === null, l1);
    // 記録だけ
    logs.length = 0;
    const recR: NearTakeResult = { ...base, map: { mode: "record", hits: pool, colsOk: true, exemplarText: null, anatomyLine: "", minShare: 0.8 } };
    const recJson = JSON.stringify(recR);
    const recTrace: NearMapTrace = { stage: "done", ms: {}, end: "ok", mapMode: "record", tookMs: 400, read: "元の読む側の1行" };
    const gotRec = nearOpinionAtTake(recR, ctx, recTrace, { log });
    t("記録だけ: 同じ物をそのまま返す（材料は今のまま）・読む側の1行も今のまま", gotRec === recR && JSON.stringify(gotRec) === recJson && recTrace.read === "元の読む側の1行");
    const l2 = JSON.parse(logs[0] ?? "{}");
    t("記録だけ: ログに was／now／moved・駅と細かい状態・同じ駅の数", l2.was === "-" && typeof l2.now === "string" && l2.now.startsWith("AIX:aix_a:40") && l2.moved === true && l2.node === "proposing" && l2.sub === "cost_installment" && l2.sameNode === 30 && l2.sameSub === 30 && l2.hits === 70 && l2.ranked === 40, l2);
    t("ログは数と id だけ（お客様の言葉・状況の文を写さない）", !logs.join("\n").includes("ZZQX") && !logs.join("\n").includes("場面") && Object.values(l2).every((v) => v === null || typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 80)));
    // 使う
    logs.length = 0;
    const useR: NearTakeResult & { extra?: number } = { op: null, line: "", inBand: 10, extra: 7, map: { mode: "use", hits: pool, colsOk: true, exemplarText: null, anatomyLine: "【近い返信の型】作り物", minShare: 0.8 } };
    const useJson = JSON.stringify(useR);
    const useTrace: NearMapTrace = { stage: "done", ms: {}, end: "ok", mapMode: "use", tookMs: 500 };
    const gotUse = nearOpinionAtTake(useR, ctx, useTrace, { log })!;
    const want = nearMapOpinion(nearMapRank(pool, q), { minShare: 0.8 });
    t("使う: 並べ替えた意見（純関数と同じ）・inBand は並べた数・他の欄はそのまま", gotUse !== useR && nearOpinionDigest(gotUse.op) === nearOpinionDigest(want) && gotUse.inBand === 40 && (gotUse as typeof useR).extra === 7 && !!gotUse.map, nearOpinionDigest(gotUse.op));
    t("使う: 材料の1行は意見の1行（AIX の時は返信の型の1行を足さない）", gotUse.line === nearOpinionLine(want, null) && !gotUse.line.includes("近い返信の型") && gotUse.line.length > 0);
    t("使う: 読む側の1行も並べ替えた意見の物", useTrace.read === nearOpinionReadLine(want) && !!useTrace.read);
    t("使う: 受け取った元の答えは変えない", JSON.stringify(useR) === useJson);
    // 使う・竹内さんの文
    const repPool: NearMapHit[] = Array.from({ length: 12 }, (_, i) => H(`r${i}`, 0.25 + i * 0.001, "reply", { focus: "promise_make", node: "proposing" }));
    const useTx: NearTakeResult = { op: null, line: "", inBand: 0, map: { mode: "use", hits: repPool, colsOk: true, exemplarText: { key: "r3", text: "作り物の竹内さんの文" }, anatomyLine: "【近い返信の型】作り物", minShare: 0.8 } };
    const gotTx = nearOpinionAtTake(useTx, ctx, null, { log })!;
    t("使う: 手本が文のある番（preferKey）なら竹内さんの文を添える・返信は型の1行を足す", gotTx.op?.exemplar.key === "r3" && gotTx.line === `${nearOpinionLine(gotTx.op, "作り物の竹内さんの文")}\n【近い返信の型】作り物` && gotTx.line.includes("作り物の竹内さんの文"), gotTx.line);
    const useTx2: NearTakeResult = { ...useTx, map: { ...useTx.map!, exemplarText: { key: "not-in-pool", text: "作り物の別の文" } } };
    const gotTx2 = nearOpinionAtTake(useTx2, ctx, null, { log })!;
    t("使う: 手本が違う番なら竹内さんの文は添えない", !gotTx2.line.includes("作り物の別の文") && gotTx2.op?.exemplar.key !== "not-in-pool" && gotTx2.line.length > 0);
    // 使う・意見が無くなる
    const thin: NearTakeResult = { op: null, line: "元の1行", inBand: 3, map: { mode: "use", hits: pool.slice(0, 3), colsOk: true, exemplarText: null, anatomyLine: "", minShare: 0.8 } };
    const thinTrace: NearMapTrace = { stage: "done", ms: {}, read: "元の読む側" };
    const gotThin = nearOpinionAtTake(thin, ctx, thinTrace, { log })!;
    t("使う: 並べ替えで意見が無い時は1行を空に・読む側の1行を消す", gotThin.line === "" && gotThin.op === null && thinTrace.read === undefined && gotThin.inBand === 3);
    // 列が読めない
    logs.length = 0;
    const colsBad: NearTakeResult = { op: null, line: "元", inBand: 1, map: { mode: "use", hits: pool, colsOk: false, exemplarText: null, anatomyLine: "", minShare: 0.8 } };
    t("列が読めない時は使う段でもそのまま返す", nearOpinionAtTake(colsBad, ctx, null, { log }) === colsBad && JSON.parse(logs[0] ?? "{}").why === "cols");
    // 壊れた map・ログが投げる
    const broken = { op: null, line: "元", inBand: 1, map: { mode: "use", hits: null, colsOk: true } } as unknown as NearTakeResult;
    t("壊れた map（hits が null）は投げずにそのまま", nearOpinionAtTake(broken, ctx, null, { log }) === broken);
    t("ログが投げても答えは今のまま（同じ物）", nearOpinionAtTake(useR, ctx, null, { log: () => { throw new Error("log down"); } }) === useR);
    t("off のログが投げても同じ物", nearOpinionAtTake(offR, ctx, null, { log: () => { throw new Error("x"); } }) === offR);
    // 駅の無い番（重み 0）
    logs.length = 0;
    const ctxNone: NearMapCtx = { stage: null, searching: null, ledger: null, routeType: null, messages: [] };
    const gotNone = nearOpinionAtTake({ ...useR }, ctxNone, null, { log })!;
    const ln = JSON.parse(logs[0] ?? "{}");
    t("駅も細かい状態も無い番は重み 0（文の近さの順・意見なし）", gotNone.op === null && ln.node === null && ln.sub === null && ln.sameNode === 0 && ln.sameSub === 0 && ln.conversationId === null, ln);
    // ⑥b 試験の届きの門の印（統括役の決め 12/28 午後: 全部 off の時に材料と meta が1字も変わらない・使う段で材料の1行が替わった番だけ）
    {
      const E = (x: unknown) => JSON.stringify(x);
      const mm0: Record<string, number> = { brought_estimate_material: 1 };
      const mmJson = E(mm0);
      const mmOff: Record<string, number> = { ...mm0 }, mmTo: Record<string, number> = { ...mm0 }, mmRec: Record<string, number> = { ...mm0 };
      const toTrace: NearMapTrace = { stage: "rpc", ms: {}, end: "clock", mapMode: "use" };
      nearOpinionAtTake(null, ctx, toTrace, { log: () => undefined, marks: mmTo });
      nearOpinionAtTake(offR, ctx, { ...offTrace }, { log: () => undefined, marks: mmOff });
      nearOpinionAtTake(recR, ctx, { ...recTrace }, { log: () => undefined, marks: mmRec });
      t("印: off・時間切れ・記録だけは印を付けない（渡した material_marks は1字も変わらない）",
        offTrace.mark === undefined && toTrace.mark === undefined && recTrace.mark === undefined && E(mmOff) === mmJson && E(mmTo) === mmJson && E(mmRec) === mmJson
        && E(nearMapMarksOf(offTrace)) === "{}" && E(nearMapMarksOf(toTrace)) === "{}" && E(nearMapMarksOf(recTrace)) === "{}", { offTrace, toTrace, recTrace, mmOff, mmTo, mmRec });
      // 2026-12-30（#1890・網を v2 固定にした時の統括役の条件「off の時に材料と meta が1字も同じになることを試験で止めてください」）:
      //   網の env（ROUTE_SUBSTATE_NET_V2 の off・on・無い）を替えても、off（map が無い）と記録だけの番は同じ物をそのまま返し、渡した material_marks も1字も変わらない
      {
        const envWas = process.env.ROUTE_SUBSTATE_NET_V2;
        const bad: string[] = [];
        try {
          for (const v of ["off", "on", undefined]) {
            if (v === undefined) delete process.env.ROUTE_SUBSTATE_NET_V2; else process.env.ROUTE_SUBSTATE_NET_V2 = v;
            const mmA: Record<string, number> = { ...mm0 }, mmB: Record<string, number> = { ...mm0 };
            const trA: NearMapTrace = { ...offTrace, read: undefined, mark: undefined }, trB: NearMapTrace = { ...recTrace, read: "元の読む側の1行", mark: undefined };
            const gA = nearOpinionAtTake(offR, ctx, trA, { log: () => undefined, marks: mmA });
            const gB = nearOpinionAtTake(recR, ctx, trB, { log: () => undefined, marks: mmB });
            if (gA !== offR || E(gA) !== offJson || E(mmA) !== mmJson || trA.read !== undefined || trA.mark !== undefined) bad.push(`off:${v}`);
            if (gB !== recR || E(gB) !== recJson || E(mmB) !== mmJson || trB.read !== "元の読む側の1行" || trB.mark !== undefined) bad.push(`record:${v}`);
          }
        } finally { if (envWas === undefined) delete process.env.ROUTE_SUBSTATE_NET_V2; else process.env.ROUTE_SUBSTATE_NET_V2 = envWas; }
        t("網の env を替えても off と記録だけの番は同じ物・material_marks も trace も1字も変わらない", bad.length === 0, bad);
      }
      const mmUse: Record<string, number> = { ...mm0 };
      nearOpinionAtTake({ ...useR }, ctx, { mapMode: "use" }, { log: () => undefined, marks: mmUse });
      t("印: 使う段で1行が替わった番は渡した materialMarks に near_map_key＝1・今の番に細かい状態があるので持つの印 near_map_sub＝1（他の欄はそのまま）", E(mmUse) === E({ ...mm0, near_map_sub: 1, near_map_key: 1 }), mmUse);
      const mmNoTr: Record<string, number> = {};
      nearOpinionAtTake({ ...useR }, ctx, null, { log: () => undefined, marks: mmNoTr });
      t("印: trace が無くても materialMarks には書く", mmNoTr.near_map_key === 1 && mmNoTr.near_map_sub === 1);
      t("印: 使う段で材料の1行が替わった番は near_map_key＝1（SWITCH_TARGET_MARK.NEAR_MAP_KEY と同じ名）",
        gotUse.line !== useR.line && useTrace.mark === 1 && E(nearMapMarksOf(useTrace)) === E({ near_map_key: 1 }) && NEAR_MAP_MARK === "near_map_key" && SWITCH_TARGET_MARK.NEAR_MAP_KEY === NEAR_MAP_MARK, useTrace);
      const sameLine = nearOpinionLine(want, null);
      const sameR: NearTakeResult = { ...useR, line: sameLine };
      const sameTrace: NearMapTrace = { stage: "done", ms: {}, end: "ok", mapMode: "use", mark: 1 };
      const mmSame: Record<string, number> = { ...mm0 };
      const gotSame = nearOpinionAtTake(sameR, ctx, sameTrace, { log: () => undefined, marks: mmSame })!;
      t("印: 使う段でも材料の1行が今と同じ番は届きの印なし（残っていた印も消す・materialMarks は持つの印 near_map_sub だけ足す）", gotSame !== sameR && gotSame.line === sameLine && sameLine.length > 0 && sameTrace.mark === undefined && E(nearMapMarksOf(sameTrace)) === "{}" && E(mmSame) === E({ ...mm0, near_map_sub: 1 }), { sameTrace, mmSame });
      const thinT: NearMapTrace = { stage: "done", ms: {}, mapMode: "use" };
      nearOpinionAtTake({ ...thin }, ctx, thinT, { log: () => undefined });
      t("印: 並べ替えで意見が無くなり1行が空に替わった番も印＝1（材料が替わった）", thinT.mark === 1);
      const cbT: NearMapTrace = { mapMode: "use" }, brT: NearMapTrace = { mapMode: "use" }, nkT: NearMapTrace = { mapMode: "use" };
      const mmCols: Record<string, number> = { ...mm0 }, mmBroken: Record<string, number> = { ...mm0 }, mmNoMap: Record<string, number> = { ...mm0 };
      nearOpinionAtTake(colsBad, ctx, cbT, { log: () => undefined, marks: mmCols });
      nearOpinionAtTake(broken, ctx, brT, { log: () => undefined, marks: mmBroken });
      nearOpinionAtTake({ op: null, line: "", inBand: 0 }, ctx, nkT, { log: () => undefined, marks: mmNoMap });
      t("印: 列が読めない・壊れた map・map の無い答えは届きの印なし（near_map_key も trace.mark も無い）・持つの印は列が読めない番と壊れた map の番に付く（届かない番として分母に見える）・map の無い答えは何も書かない",
        cbT.mark === undefined && brT.mark === undefined && nkT.mark === undefined && E(mmCols) === E({ ...mm0, near_map_sub: 1 }) && E(mmBroken) === E({ ...mm0, near_map_sub: 1 }) && E(mmNoMap) === mmJson, { mmCols, mmBroken, mmNoMap });
      // ⑥c 持つの印（2026-12-30 作業員W2・#1890 の次の手・統括役の決め 12/30 9時台「NEAR_MAP_KEY の分母を「状態を持つ番」に締める」）
      {
        const ctxNode: NearMapCtx = { ...ctx, messages: [{ sender: "customer", text: "作り物の秘密の語 ZZQX" }] };
        const qn = nearMapQueryOf(ctxNode), qs = nearMapQueryOf(ctx);
        const mmNode: Record<string, number> = { ...mm0 }, mmNone: Record<string, number> = { ...mm0 }, mmRec2: Record<string, number> = { ...mm0 };
        nearOpinionAtTake({ ...useR }, ctxNode, { mapMode: "use" }, { log: () => undefined, marks: mmNode });
        nearOpinionAtTake({ ...useR }, ctxNone, { mapMode: "use" }, { log: () => undefined, marks: mmNone });
        t("持つの印: 今の番に細かい状態の無い番（駅だけ・何も無い）は使う段でも near_map_sub を書かない", qn.node !== null && qn.sub === null && mmNode.near_map_sub === undefined && mmNone.near_map_sub === undefined, { qn, mmNode, mmNone });
        nearOpinionAtTake(recR, ctx, { ...recTrace }, { log: () => undefined, marks: mmRec2 });
        t("持つの印: 記録だけの段は今の番に細かい状態があっても書かない（材料も meta も1字も変わらない）", qs.sub !== null && E(mmRec2) === mmJson, mmRec2);
        t("持つの印の名は near_map_sub（連携の地図の分母が読む字と同じ・届きの印とは別の名）", NEAR_MAP_SUB_MARK === "near_map_sub" && (NEAR_MAP_SUB_MARK as string) !== NEAR_MAP_MARK); // 字が決まった定数どうしの !== は型で TS2367 になる＝片方を string に広げて実行時に比べる（統括役 12/30 1230h）
      }
      const badMarks: Array<NearMapTrace | null | undefined> = [null, undefined, {}, { mark: 0 }, { mark: -1 }, { mark: Number.NaN }, { mark: Number.POSITIVE_INFINITY }, { mark: "1" as never }];
      t("印の読み: 悪い入力（無い・0・負・NaN・無限・字）は空の物", badMarks.every((x) => E(nearMapMarksOf(x)) === "{}"));
      t("W1 の届きの数えの名簿に NEAR_MAP_KEY がある（統括役の OK・日ごとの段の組）", (NEAR_REACH_SWITCHES as readonly string[]).includes("NEAR_MAP_KEY"));
    }
  }

  // ── ⑦ サーバー（作り物の sb） ──
  {
    type Res = { data: unknown; error: { message: string } | null };
    const OK_EMPTY: Res = { data: [], error: null };
    type Call = { table: string; cols: string; inArgs: unknown[] };
    const tNow = "2026-12-20T10:00:00.000Z";
    const q = Q_MAP;
    type Row = { source_key: string; distance: number; turn_at: string | null; focus: string | null; actual: { route?: string; aix?: string | null; picker?: string | null } | null; node: string | null; sub: string | null };
    const P: Row[] = [];
    const R = (i: number, d: number, route: string, nd: string | null = null, sb: string | null = null, at: string | null = "2026-12-01T00:00:00.000Z"): Row => ({ source_key: `msg:00000000-0000-4000-9000-${String(i).padStart(12, "0")}`, distance: d, turn_at: at, focus: null, actual: { route, aix: route === "aix" ? "aix_a" : null, picker: null }, node: nd, sub: sb });
    for (let i = 0; i < 5; i++) P.push(R(i, 0.1 + i * 0.01, "reply"));
    for (let i = 5; i < 10; i++) P.push(R(i, 0.15 + (i - 5) * 0.01, "aix"));
    for (let i = 10; i < 40; i++) P.push(R(i, 0.24 + (i - 10) * 0.001, "aix", q.node, q.sub));
    for (let i = 40; i < 65; i++) P.push(R(i, 0.205 + (i - 40) * 0.001, "reply")); // 線 0.2〜0.23 の返信 25（重みなしの上位 40 は返信が多い＝意見なし）
    P.push(R(90, 0.12, "aix", null, null, "2026-12-25T00:00:00.000Z"), R(91, 0.13, "aix", null, null, "2026-12-25T00:00:00.000Z"), R(92, 0.21, "aix", null, null, "2026-12-25T00:00:00.000Z"));
    P.push({ ...R(93, 0.11, "reply"), actual: null }, { ...R(94, 0.22, "reply"), actual: { route: "none" } });
    P.sort((a, b) => a.distance - b.distance);
    const sitOf = (key: string) => `場面: question\nお客様: 作り物 ${key.slice(-3)}`;
    const mk = (o: { cols?: "ok" | "error" | "empty" | "throw"; colsDelayMs?: number; rpcEmpty?: boolean } = {}) => {
      const calls: Call[] = [];
      const rpcArgs: Array<Record<string, unknown>> = [];
      const sb = {
        from(table: string) {
          const c: Call = { table, cols: "", inArgs: [] };
          calls.push(c);
          const settle = (): Promise<Res> => {
            if (table === "conductor_turn_vectors" && c.cols.includes("route_node")) {
              if (o.cols === "throw") return Promise.reject(new Error("cols failed (test)"));
              if (o.cols === "error") return Promise.resolve({ data: null, error: { message: "x" } });
              if (o.cols === "empty") return Promise.resolve(OK_EMPTY);
              const keys = new Set((c.inArgs[1] as string[]) ?? []);
              const data = P.filter((p) => keys.has(p.source_key)).map((p) => ({ source_key: p.source_key, route_node: p.node, route_substate: p.sub, situation: sitOf(p.source_key) }));
              return new Promise((r) => setTimeout(() => r({ data, error: null }), o.colsDelayMs ?? 0));
            }
            if (table === "conductor_turn_vectors" && c.cols === "source_key, situation") {
              const keys = new Set((c.inArgs[1] as string[]) ?? []);
              return Promise.resolve({ data: P.filter((p) => keys.has(p.source_key)).map((p) => ({ source_key: p.source_key, situation: sitOf(p.source_key) })), error: null });
            }
            return Promise.resolve(OK_EMPTY);
          };
          const qq = {
            select(cc?: string) { c.cols = cc ?? ""; return qq; }, eq: () => qq, neq: () => qq, gte: () => qq, lt: () => qq, lte: () => qq,
            in(...a: unknown[]) { c.inArgs = a; return qq; }, or: () => qq, order: () => qq, limit: () => qq, range: () => qq, maybeSingle: () => qq,
            then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null) { return settle().then(ok, ng); },
          };
          return qq;
        },
        rpc(_name: string, args: Record<string, unknown>) {
          rpcArgs.push(args);
          if (o.rpcEmpty) return Promise.resolve({ data: [], error: null });
          const data = P.filter((p) => p.distance <= Number(args.max_distance)).slice(0, Number(args.match_count)).map((p) => ({ source_key: p.source_key, distance: p.distance, turn_at: p.turn_at, focus: p.focus, actual: p.actual }));
          return Promise.resolve({ data, error: null });
        },
      };
      return { sb: sb as unknown as SupabaseClient, calls, rpcArgs };
    };
    const { nearOpinionForTurn } = await import("../conductor-near-opinion-server");
    const turnArgs = { conversationId: "00000000-0000-4000-8000-0000000018b0", propertyCustomerId: null, turnAt: tNow, scene: "question", customerTurn: "分割で払えますか（作り物）" };
    type Tr = { stage: string; ms: Record<string, number>; end?: string; read?: string; mapMode?: "off" | "record" | "use"; tookMs?: number; mark?: number };
    const newTrace = (): Tr => ({ stage: "start", ms: {} });
    const colsCalls = (calls: Call[]) => calls.filter((c) => c.table === "conductor_turn_vectors" && c.cols.includes("route_node"));
    const textPart = (r: { op: unknown; line: string; inBand: number } | null) => JSON.stringify(r ? { op: r.op, line: r.line, inBand: r.inBand } : null);

    // off
    const off = mk();
    const offTr = newTrace();
    const offRes = await nearOpinionForTurn(off.sb, turnArgs, offTr);
    t("off: RPC は 40件・線 0.2（今と同じ）", off.rpcArgs.length === 1 && off.rpcArgs[0].match_count === 40 && off.rpcArgs[0].max_distance === 0.2, off.rpcArgs);
    t("off: 列の読みをしない・答えに map を付けない", colsCalls(off.calls).length === 0 && !!offRes && !("map" in offRes));
    const offRows: NearTurnRow[] = P.filter((p) => p.distance <= 0.2).slice(0, 40).filter((p) => (p.actual?.route === "aix" || p.actual?.route === "reply") && Date.parse(p.turn_at!) < Date.parse(tNow)).map((p) => ({ key: p.source_key, distance: p.distance, route: p.actual!.route as "aix" | "reply", aix: p.actual!.aix ?? null }));
    t("off: 答えは今の読み（線 0.2 の 10件・半々＝意見なし）", !!offRes && offRes.op === null && offRes.line === "" && offRes.inBand === offRows.length && offRows.length === 10 && nearOpinion(offRows) === null, offRes);
    t("off: 段は off・時間を書く・終わりは ok・地図の待ちの段は無い", offTr.mapMode === "off" && typeof offTr.tookMs === "number" && offTr.tookMs >= 0 && offTr.end === "ok" && !("map_wait" in offTr.ms), offTr);
    const offLogs: string[] = [];
    t("off: 受け取りは同じ物（1字も変わらない）", nearOpinionAtTake(offRes, { stage: null, searching: null, ledger: null, routeType: null }, offTr, { log: (s) => { offLogs.push(s); } }) === offRes && offLogs.length === 1 && JSON.parse(offLogs[0]).mode === "off");
    const mmE: Record<string, number> = { a: 1 };
    nearOpinionAtTake(offRes, { state: null, ledger: null, routeType: null }, offTr, { log: () => undefined, marks: mmE });
    t("off: 印なし（渡した material_marks に何も足さない）", offTr.mark === undefined && JSON.stringify(nearMapMarksOf(offTr)) === "{}" && JSON.stringify(mmE) === JSON.stringify({ a: 1 }));

    // 記録だけ
    process.env.NEAR_MAP_KEY_RECORD = "on";
    const rec = mk();
    const recTr = newTrace();
    const recRes = await nearOpinionForTurn(rec.sb, turnArgs, recTr);
    t("記録だけ: RPC は 80件・線 0.3", rec.rpcArgs[0]?.match_count === 80 && rec.rpcArgs[0]?.max_distance === 0.3, rec.rpcArgs);
    const cc = colsCalls(rec.calls);
    const wantKeys = P.filter((p) => p.distance <= 0.3).slice(0, 80).filter((p) => (p.actual?.route === "aix" || p.actual?.route === "reply") && Date.parse(p.turn_at!) < Date.parse(tNow)).map((p) => p.source_key);
    t("記録だけ: 列の読みは1回・鍵は線 0.3 の内の今より前の返信と AIX の番", cc.length === 1 && JSON.stringify(cc[0].inArgs[1]) === JSON.stringify(wantKeys) && cc[0].inArgs[0] === "source_key", { n: cc.length, keys: (cc[0]?.inArgs[1] as string[] | undefined)?.length, want: wantKeys.length });
    t("記録だけ: 文の側の答え（op・line・inBand）は off と同じ", !!recRes && textPart(recRes) === textPart(offRes));
    t("記録だけ: map（段・行・列が読めた）", !!recRes?.map && recRes.map.mode === "record" && recRes.map.colsOk === true && recRes.map.hits.length === wantKeys.length && recRes.map.hits.filter((h) => h.node === q.node && h.sub === q.sub).length === 30, recRes?.map && { mode: recRes.map.mode, n: recRes.map.hits.length });
    t("記録だけ: 行の状況の文は列の読みから（手本の要約に使う）", !!recRes?.map && recRes.map.hits.every((h) => typeof h.situation === "string" && h.situation.includes("作り物")));
    t("記録だけ: 段は record・地図の待ちの段・終わりは ok", recTr.mapMode === "record" && "map_wait" in recTr.ms && recTr.stage === "done" && recTr.end === "ok" && typeof recTr.tookMs === "number", recTr);
    const ctx: NearMapCtx = { conversationId: turnArgs.conversationId, stage: "searching" as never, searching: { active: true, reason: "sent_after_focus" } as never, ledger: null, routeType: null, messages: [{ sender: "customer", text: turnArgs.customerTurn }] };
    const recLogs: string[] = [];
    t("記録だけ: 受け取りは同じ物", nearOpinionAtTake(recRes, ctx, recTr, { log: (s) => { recLogs.push(s); } }) === recRes);
    t("記録だけ: 印なし（意見が替わっても材料は今のまま）", recTr.mark === undefined && JSON.stringify(nearMapMarksOf(recTr)) === "{}");
    const rl = JSON.parse(recLogs[0] ?? "{}");
    t("記録だけ: ログの now は AIX の意見（重みで多数が替わる）・was は意見なし", rl.was === "-" && String(rl.now).startsWith("AIX:aix_a:") && rl.moved === true && rl.sameNode === 30, rl);
    delete process.env.NEAR_MAP_KEY_RECORD;

    // 使う
    process.env.NEAR_MAP_KEY = "on";
    const use = mk();
    const useTr = newTrace();
    const useRes = await nearOpinionForTurn(use.sb, turnArgs, useTr);
    t("使う: map.mode は use・読みの答え（文の側）は off と同じ", useRes?.map?.mode === "use" && textPart(useRes) === textPart(offRes));
    const mmU: Record<string, number> = { a: 1 };
    const taken = nearOpinionAtTake(useRes, ctx, useTr, { log: () => undefined, marks: mmU })!;
    const wantOp = nearMapOpinion(nearMapRank(useRes!.map!.hits, nearMapQueryOf(ctx)), { minShare: 0.8 });
    t("使う: 受け取りは並べ替えた意見の1行・読む側の1行", taken.op?.move === "AIX" && nearOpinionDigest(taken.op) === nearOpinionDigest(wantOp) && taken.line === nearOpinionLine(wantOp, null) && useTr.read === nearOpinionReadLine(wantOp) && taken.inBand === 40, { d: nearOpinionDigest(taken.op), line: taken.line.slice(0, 80) });
    t("使う: 手本の要約（状況の文）は列の読みから付く", !!taken.op?.exemplar.situation && taken.line.includes("作り物"));
    const subNow = nearMapQueryOf(ctx).sub !== null; // 今の番に網 v2 の細かい状態があれば持つの印 near_map_sub が先に付く（#1890 の次の手 12/30）
    t("使う: 材料の1行が替わった番に印 near_map_key＝1（渡した materialMarks にも・今の番に細かい状態があれば持つの印 near_map_sub も先に）", taken.line !== useRes!.line && useTr.mark === 1 && JSON.stringify(nearMapMarksOf(useTr)) === JSON.stringify({ [NEAR_MAP_MARK]: 1 }) && JSON.stringify(mmU) === JSON.stringify({ a: 1, ...(subNow ? { [NEAR_MAP_SUB_MARK]: 1 } : {}), [NEAR_MAP_MARK]: 1 }), { subNow, mmU });
    for (const mode of ["error", "empty", "throw"] as const) {
      const bad = mk({ cols: mode });
      const tr = newTrace();
      const res = await nearOpinionForTurn(bad.sb, turnArgs, tr);
      t(`使う・列の読み ${mode}: 答えは返す（文の側は同じ）・colsOk false・終わりは ok`, !!res && res.map?.colsOk === false && tr.end === "ok" && textPart(res) === textPart(offRes), { colsOk: res?.map?.colsOk, end: tr.end });
      t(`使う・列の読み ${mode}: 受け取りはそのまま`, nearOpinionAtTake(res, ctx, tr, { log: () => undefined }) === res);
    }
    const slow = mk({ colsDelayMs: 80 });
    const slowTr = newTrace();
    const p = nearOpinionForTurn(slow.sb, turnArgs, slowTr);
    await new Promise((r) => setTimeout(r, 30));
    t("使う・列の読みが遅い: 待っている間は地図の待ちの段・終わりはまだ", slowTr.stage === "map_wait" && slowTr.end === undefined, slowTr);
    const slowRes = await p;
    t("使う・列の読みが遅い: 読めたら ok・時間は待ちの分を含む", slowTr.end === "ok" && !!slowRes?.map?.colsOk && (slowTr.tookMs ?? 0) >= 60, { end: slowTr.end, tookMs: slowTr.tookMs });
    const zero = mk({ rpcEmpty: true });
    const zTr = newTrace();
    const zRes = await nearOpinionForTurn(zero.sb, turnArgs, zTr);
    t("使う・近い番 0件: 答えは 0件・map の行は空・colsOk true・列の読みは無し・ok", !!zRes && zRes.inBand === 0 && zRes.op === null && zRes.map?.hits.length === 0 && zRes.map.colsOk === true && colsCalls(zero.calls).length === 0 && zTr.end === "ok", zRes);
    delete process.env.NEAR_MAP_KEY;

    process.env.NEAR_MAP_KEY_RECORD = "on";
    const noTr = await nearOpinionForTurn(mk().sb, { ...turnArgs, minShare: 0.5 });
    t("trace なし・minShare 0.5: 答えを返す・map の minShare は渡した値", !!noTr && noTr.map?.minShare === 0.5 && noTr.op !== null);
    delete process.env.NEAR_MAP_KEY_RECORD;
  }

  // ── ⑧ 画面（.tsx）から届かない ──
  {
    const { importsOf, resolveSpec } = await import("../../../scripts/lib/merge-precheck");
    const SKIP = new Set(["node_modules", ".next", ".git", "chrome-extension", "scripts", "tests", "public", ".claude", "__tests__"]);
    const roots: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir))) {
        if (SKIP.has(e)) continue;
        const p = `${dir}/${e}`;
        const st = statSync(join(ROOT, p));
        if (st.isDirectory()) walk(p);
        else if (/\.tsx$/.test(e)) roots.push(p);
      }
    };
    for (const d of ["app", "components", "lib", "src"]) if (existsSync(join(ROOT, d))) walk(d);
    const has = (p: string) => existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile();
    const parent = new Map<string, string | null>();
    let wave = roots.slice();
    for (const r of wave) parent.set(r, null);
    while (wave.length) {
      const next: string[] = [];
      for (const f of wave) {
        let src = "";
        try { src = readFileSync(join(ROOT, f), "utf8"); } catch { continue; }
        for (const spec of importsOf(f, src).specs) {
          const r = resolveSpec(f, spec, has);
          if (!r || parent.has(r)) continue;
          parent.set(r, f);
          next.push(r);
        }
      }
      wave = next;
    }
    const NEW = ["app/lib/near-map-key.ts", "app/lib/near-sub-read.ts", "app/lib/near-sub-read-server.ts"];
    const chainOf = (p: string) => { const out: string[] = []; let c: string | null = p; while (c != null && out.length < 40) { out.unshift(c); c = parent.get(c) ?? null; } return out; };
    const reached = NEW.filter((p) => parent.has(p));
    t(`画面（.tsx ${roots.length}本）から新しい部品3つに届かない（届いた: ${reached.length}）`, roots.length > 20 && reached.length === 0, reached.map(chainOf));
    t("（自己点検）辿りは取り込みを辿る（届いたファイルが頭の数より多い）", parent.size > roots.length, { reached: parent.size, roots: roots.length });
    const srv = "app/lib/conductor-near-opinion-server.ts";
    t("入口の意見のサーバーの部品にも画面から届かない（新しい部品の入口）", !parent.has(srv), parent.has(srv) ? chainOf(srv) : null);
    const importers: string[] = [];
    const walkTs = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir))) {
        if (e === "node_modules" || e === ".next" || e === ".git" || e === ".claude" || e === "__tests__") continue;
        const p = `${dir}/${e}`;
        const st = statSync(join(ROOT, p));
        if (st.isDirectory()) walkTs(p);
        else if (/\.(ts|tsx)$/.test(e) && !NEW.includes(p)) { const s = readFileSync(join(ROOT, p), "utf8"); if (/["']@\/app\/lib\/near-(?:map-key|sub-read(?:-server)?)["']|["']\.\/near-(?:map-key|sub-read(?:-server)?)["']/.test(s)) importers.push(p); }
      }
    };
    walkTs("app");
    const allowed = new Set(["app/lib/conductor-near-opinion-server.ts", "app/lib/brain-core.ts"]);
    t("新しい部品を取り込むのは入口の2か所だけ（試験と台本を除く）", importers.length >= 1 && importers.every((p) => allowed.has(p)), importers);
  }

  // ── ⑨ brain-core の受け取りの1行（#1890 の2つ目のコミット・統括役「今ある try の中の1行だけ（if・try は足さない）」） ──
  {
    const TAKE_LINE = 'const r = (await import("@/app/lib/near-map-key")).nearOpinionAtTake(await mpf.take<Awaited<ReturnType<typeof import("@/app/lib/conductor-near-opinion-server").nearOpinionForTurn>> | null>("nearOpinion"), { conversationId, state: customerState, ledger: brainLedger.facts, routeType: routeTypeNow, messages: typedMessages }, nearTrace, { marks: materialMarks });';
    const SIGNALS = "stage: customerState?.stage ?? null, searching: customerState?.searching ?? null, ledger: brainLedger.facts, routeType: routeTypeNow ?? null";
    const takeLineProblems = (src0: string): string[] => {
      const lines = src0.replace(/\r\n/g, "\n").split("\n");
      const out: string[] = [];
      const at = lines.map((l, k) => (l.includes("nearOpinionAtTake(") ? k : -1)).filter((k) => k >= 0);
      if (at.length !== 1) return [`calls:${at.length}`];
      const i = at[0];
      const raw = lines[i];
      const cut = raw.indexOf(" // ");
      const code = (cut >= 0 ? raw.slice(0, cut) : raw).trim();
      if (code !== TAKE_LINE) out.push("line");
      if (/\bif \(|\btry \{|\bcatch\b/.test(code)) out.push("if_try");
      if (/\?\.|\?\?|\s\?\s|&&|\|\||&&=|\|\|=|\?\?=/.test(code)) out.push("branch"); // flow-budget（#1888）: 大きな関数の分かれ道を増やさない
      if ((lines[i - 1] ?? "").trim() !== "const nearTrace = mpNearTrace;") out.push("prev");
      if (!(lines[i + 1] ?? "").trim().startsWith("if (r?.line) customerStateBlockText +=")) out.push("next");
      let tryAt = -1;
      for (let k = i - 1; k >= Math.max(0, i - 8); k--) if (/^\s*try \{\s*$/.test(lines[k])) { tryAt = k; break; }
      if (tryAt < 1 || !/\.nearOpinionOn\(\)\) \{\s*$/.test(lines[tryAt - 1])) out.push("wrap_try");
      let catchAt = -1;
      for (let k = i + 1; k <= Math.min(lines.length - 1, i + 8); k++) if (/^\s*\} catch \(e\)/.test(lines[k])) { catchAt = k; break; }
      if (catchAt < 0 || !lines[catchAt].includes("near-opinion skipped")) out.push("wrap_catch");
      if (lines.filter((l) => l.includes("near-map-key")).length !== 1) out.push("module_lines");
      if (lines.join("\n").split(SIGNALS).length - 1 < 3) out.push("signals");
      for (const d of [/^\s*const typedMessages\b/, /^\s*const mpf\b/, /^\s*const mpNearTrace\b/, /^\s*const brainLedger\b/, /^\s*let routeTypeNow\b/, /^\s*const customerState\b/, /^\s*const materialMarks\b/]) {
        const k = lines.findIndex((l) => d.test(l));
        if (k < 0 || k > i) out.push("decl:" + d.source);
      }
      return out;
    };
    const real = readFileSync(join(ROOT, "app/lib/brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
    const probs = takeLineProblems(real);
    t("brain-core の受け取り: 今ある try の中の1行だけ・if と try を足していない・前後の行は今のまま・宣言は前・部品の名はこの1行だけ", probs.length === 0, probs);
    const nTake = (real.match(/mpf\.take</g) ?? []).length;
    t("brain-core の受け取り: mpf.take の数は登録の数と同じまま（受け取りは1か所）", nTake === (real.match(/mpf\.register\(/g) ?? []).length && nTake > 0, { take: nTake });
    t("brain-core の受け取り: 駅の鍵は他の resolveRouteNode と同じ手元の物（customerState・brainLedger.facts・routeTypeNow）を渡す", real.split(SIGNALS).length - 1 >= 3 && TAKE_LINE.includes("state: customerState, ledger: brainLedger.facts, routeType: routeTypeNow"));
    // 悪い作りを止める（自己点検）
    const bad: Array<[string, string, string]> = [
      ["if を足した", real.replace(TAKE_LINE, "if (true) " + TAKE_LINE), "if_try"],
      ["呼ぶ所が2か所", real + "\n// nearOpinionAtTake(", "calls:2"],
      ["材料の通（messages）を渡さない", real.replace(", messages: typedMessages }", " }"), "line"],
      ["前の行を替えた", real.replace("const nearTrace = mpNearTrace;", "const nearTrace = { ...mpNearTrace };"), "prev"],
      ["try の外へ出した", real.replace(/\n(\s*)try \{\n(\s*const \{ nearOpinionDigest \} = await import\("@\/app\/lib\/conductor-near-opinion"\);)/, "\n$1{\n$2"), "wrap_try"],
      ["使う名の宣言が後ろ", real.replace("const customerState = customerStateRes.state;", "const customerStateX = customerStateRes.state;") + "\n  const customerState = 1;", "decl:^\\s*const customerState\\b"],
      ["部品の名を別の行でも使う", real + '\n  void import("@/app/lib/near-map-key");', "module_lines"],
      ["受け取りの1行に ?. ?? を戻した（分かれ道 +）", real.replace("state: customerState,", "stage: customerState?.stage ?? null,"), "branch"],
      ["印の1行を後ろに足した（文 +1）", real.replace(TAKE_LINE, TAKE_LINE + '\n      Object.assign(materialMarks, {});'), "next"],
      ["印の入れ物を渡さない", real.replace(", nearTrace, { marks: materialMarks });", ", nearTrace);"), "line"],
    ];
    for (const [name, src, want] of bad) {
      const p = takeLineProblems(src);
      t(`（自己点検）悪い作りを止める: ${name}`, src !== real && p.includes(want), p);
    }
  }

  // ── 自己点検（試験が悪い作りを止める） ──
  {
    const pool = weightPool();
    const inverted = pool.map((h) => ({ ...h, distance: h.node === Q_MAP.node ? Math.min(0.3, h.distance + 0.15) : h.distance }));
    t("（自己点検）重みを逆にした並びは AIX の意見にならない", nearMapOpinion(nearMapRank(inverted, { node: null, sub: null }), { top2: false }) === null);
    t("（自己点検）ROOT は倉庫の根", existsSync(join(ROOT, "app/lib/brain-core.ts")));
  }

  console.log(`near-map-key: ${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
