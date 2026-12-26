// scripts/audit-property-map.ts — 物件の地図を試験の写しで数える（読むだけ・LLM なし・DB なし）
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「細分化して細かくつくってちゃんと連携できていくように」）:
//   試験の写し（problems.json）の会話ごとに物件の地図（scripts/lib/property-map.ts）を作り、葉の段・同じ物件の出し直し・見送った物件の出し直しを数える。
//   物件の取り違えは、手元の答案（scripts/brain-exam/results/*.jsonl）のブレインの current_property と正解（spec.property）を照らし、正解の物件の葉の段ごとに数える。
//   --write: <exam-cache>/property-map.json に数と穴（gap-intake が読む gaps・source=property_map）を書く
//   使い方: npx tsx scripts/audit-property-map.ts [--problems=<problems.json>] [--results=<dir>] [--write]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolvePropertyThreads, type PtMsg, type PtAix, type PtEstimate } from "../app/lib/property-thread";
import { similarity } from "../app/lib/property-name-match";
import { judgeCurrentProperty } from "./lib/brain-exam-score";
import { mixupStageOf, passTimesOf, leafWithPass, prodMixupOf, sameWithMisread, buildingKeyLoose, propertyMapOf, applicationCutOf, emptyProdStageCount, addConvLeaves, PROPERTY_STAGE_JA, type PropertyStage, type PropertyLeaf, type ProdMixup } from "./lib/property-map";
import { detectPropertyPass } from "../app/lib/reply-context";
import { examCacheRoot } from "./lib/llm-cassette";
import { gapKeyOf, type Gap } from "./lib/gap-types";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Ctx = { s: string; t: string | null; aix?: boolean; ago: number; lm?: string; q?: string };
type LRow = { ago: number; row: Record<string, unknown> };
type Prob = { id: string; conv: string; at: string; context: Ctx[]; ledger?: Record<string, LRow[]> | null };
const probs = JSON.parse(readFileSync(arg("problems", "scripts/brain-exam/problems.json"), "utf8")) as Prob[];
const spec = new Map((JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; property?: string }>).map((s) => [s.id, s]));

const same = (a: string, b: string) => judgeCurrentProperty(a, b, similarity) === true;
function leavesOf(p: Prob): PropertyLeaf[] {
  const atMs = Date.parse(p.at);
  const messages: PtMsg[] = p.context.map((m) => ({ sender: m.s === "customer" ? "customer" : "staff", text: m.t ?? "", created_at: new Date(atMs - m.ago * 60_000).toISOString(), line_message_id: m.lm ?? null, quoted_message_id: m.q ?? null, is_aix_generated: !!m.aix }));
  const aix: PtAix[] = (p.ledger?.aix_usage_logs ?? []).map((r) => r.row as PtAix).filter((r) => Date.parse(String(r.created_at)) <= atMs);
  const estimates: PtEstimate[] = (p.ledger?.estimate_records ?? []).map((r) => r.row as PtEstimate).filter((r) => Date.parse(String(r.created_at)) <= atMs);
  const st = resolvePropertyThreads({ messages, imageLabels: new Map(), aix, estimates });
  // 2026-12-01 作業員C: 見送りは REACTION_PASS_WIDE の読み（detectPropertyPass の wide）にそろえて足す（物件ごとの記録の ng の話題だけでは写し全体で1件だった）
  const pass = passTimesOf(messages.map((m) => ({ sender: m.sender, text: m.text, created_at: m.created_at })), st.rooms, (t, o) => detectPropertyPass(t, o), same);
  return st.rooms.map((r) => leafWithPass(r, pass.get(r.key)));
}

// ① 会話ごと（一番新しい問題の時点の地図）
const lastByConv = new Map<string, Prob>();
for (const p of probs) { const c = lastByConv.get(p.conv); if (!c || c.at < p.at) lastByConv.set(p.conv, p); }
const byStage: Record<string, number> = {};
const byOrigin: Record<string, number> = {};
let leavesN = 0, resent = 0, resentAfterPass = 0;
const resentConvs: string[] = [], passConvs: string[] = [];
const resentByStage: Record<string, number> = {};
for (const p of lastByConv.values()) {
  const ls = leavesOf(p);
  for (const l of ls) {
    leavesN++; byStage[l.stage] = (byStage[l.stage] ?? 0) + 1; byOrigin[l.origin ?? "?"] = (byOrigin[l.origin ?? "?"] ?? 0) + 1;
    if (l.resent) { resent++; resentByStage[l.stage] = (resentByStage[l.stage] ?? 0) + 1; resentConvs.push(p.conv.slice(0, 8)); }
    if (l.resentAfterPass) { resentAfterPass++; passConvs.push(p.conv.slice(0, 8)); }
  }
}
// ② 取り違え（答案の current_property と spec.property）
const resDir = arg("results", "scripts/brain-exam/results");
const mix: Record<string, { n: number; miss: number; ids: Set<string> }> = {};
const lastAnswer = new Map<string, string | null>();
if (existsSync(resDir)) for (const f of readdirSync(resDir).filter((x) => x.endsWith(".jsonl"))) {
  for (const line of readFileSync(join(resDir, f), "utf8").split("\n")) {
    if (!line.includes("current_property")) continue;
    try { const o = JSON.parse(line) as { id: string; at?: string; brain?: { current_property?: string | null } }; if (spec.get(o.id)?.property && o.brain && "current_property" in o.brain) lastAnswer.set(`${o.id}|${f}|${o.at ?? ""}`, o.brain.current_property ?? null); } catch { /* 途中の行 */ }
  }
}
const probById = new Map(probs.map((p) => [p.id, p]));
const leafCache = new Map<string, PropertyLeaf[]>();
for (const [k, have] of lastAnswer) {
  const id = k.split("|")[0]; const want = spec.get(id)!.property!; const p = probById.get(id); if (!p) continue;
  if (!leafCache.has(id)) leafCache.set(id, leavesOf(p));
  const st = mixupStageOf(leafCache.get(id)!, want, same);
  const m = (mix[st] ??= { n: 0, miss: 0, ids: new Set() });
  m.n++; if (judgeCurrentProperty(want, have, similarity) !== true) { m.miss++; m.ids.add(id); }
}

const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const gaps: Gap[] = [];
const mk = (what: string, count: number, convs: string[], examIds: string[], station: string | null): Gap => { const g = { source: "property_map" as const, foundation: null, scene: null, station, cause: (what.startsWith("物件の取り違え") ? "misread" : "unknown") as Gap["cause"], what, count, convs: [...new Set(convs)].slice(0, 5), examIds, firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; };
if (resent) gaps.push(mk("同じ物件の出し直し", resent, resentConvs, [], null));
if (resentAfterPass) gaps.push(mk("見送った物件の出し直し", resentAfterPass, passConvs, [], null));
for (const [st, m] of Object.entries(mix)) if (m.miss) gaps.push(mk(`物件の取り違え（${PROPERTY_STAGE_JA[st as PropertyStage] ?? "地図に無い物件"}）`, m.miss, [], [...m.ids], null));

console.log(`物件の地図（写しの会話 ${lastByConv.size}・葉 ${leavesN}）`);
console.log(`  段: ${Object.entries(byStage).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? k} ${v}`).join("・")}`);
console.log(`  出所: ${Object.entries(byOrigin).map(([k, v]) => `${k === "ours" ? "こちら" : k === "customer" ? "持ち込み" : "不明"} ${v}`).join("・")}`);
console.log(`  同じ物件の出し直し ${resent}（段: ${Object.entries(resentByStage).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage]} ${v}`).join("・") || "-"}）・見送った物件の出し直し ${resentAfterPass}`);
console.log(`  取り違え（答案 ${[...lastAnswer.keys()].length}行・正解の物件の葉の段ごと 外れ/行）: ${Object.entries(mix).map(([k, m]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? "地図に無い"} ${m.miss}/${m.n}（${[...m.ids].slice(0, 6).join(",")}）`).join("・") || "-"}`);
if (process.argv.includes("--write")) {
  const f = join(examCacheRoot(), "property-map.json");
  writeFileSync(f, JSON.stringify({ day, convs: lastByConv.size, leaves: leavesN, byStage, byOrigin, resent, resentAfterPass, mixups: Object.fromEntries(Object.entries(mix).map(([k, m]) => [k, { n: m.n, miss: m.miss, ids: [...m.ids] }])), gaps }, null, 1));
  console.log(`書いた: ${f}（穴 ${gaps.length}）`);
}

// ③ 2026-12-01 作業員C（物件の地図の直し②）: 本番の照らしから取り違えを数える（--prod・DB を読む＝晩だけ・--env-file=.env.local で）
//   竹内さん本人の番で、本番のブレインの今の番の物件（brain_decision_logs.digest.prop）と、その番の後 2時間の内に竹内さんが押した物件の AIX の物件名（aix_usage_logs.property_names）を照らす。
//   数は prodMixupOf の4つ（合った・違った・ブレインが物件を出さなかった・押した AIX に物件名が無い）を、押した AIX の種類ごとに。会話は頭8字だけ
if (process.argv.includes("--prod")) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ?? "");
    // 2026-12-02 作業員C: --skip-mixups で取り違えの照らしを飛ばす（段の数えだけを流す時・昼の軽い読み）
    if (!process.argv.includes("--skip-mixups")) {
    const since = new Date(Date.now() - Number(arg("days", "14")) * 86_400_000).toISOString();
    const { data: ax, error } = await sb.from("aix_usage_logs").select("conversation_id, aix_type, property_names, created_at, sent_at")
      .gte("created_at", since).in("aix_type", ["property_check_result", "estimate_sheet", "property_recommendation", "viewing_invite", "meeting_place"]).limit(3000);
    if (error) throw new Error(error.message);
    const by: Record<string, Record<ProdMixup, number>> = {}; const missConvs: string[] = []; const missShapes: string[] = []; let misreadMerged = 0, newProp = 0;
    for (const a of (ax ?? []) as Array<{ conversation_id: string; aix_type: string; property_names: string[] | null; created_at: string; sent_at: string | null }>) {
      const at = a.sent_at ?? a.created_at;
      // 押した通の書き手（竹内さんだけ）
      const { data: w } = await sb.from("messages").select("staff_writer").eq("conversation_id", a.conversation_id).neq("sender", "customer").gte("created_at", new Date(Date.parse(at) - 120_000).toISOString()).lte("created_at", new Date(Date.parse(at) + 120_000).toISOString()).not("staff_writer", "is", null).limit(1);
      if ((w?.[0] as { staff_writer?: string } | undefined)?.staff_writer !== "takeuchi") continue;
      // その押下の前で一番新しいブレインの判断（2時間の内）
      const { data: b } = await sb.from("brain_decision_logs").select("digest, created_at").eq("conversation_id", a.conversation_id).lte("created_at", at).gte("created_at", new Date(Date.parse(at) - 2 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(1);
      const prop = ((b?.[0] as { digest?: { prop?: string | null } } | undefined)?.digest?.prop) ?? null;
      if (!b?.length) continue;
      // 2026-12-01 作業員C（1回目の数えの見直し）: 階の言い方（「1階」）は外して照らす（ART TENDOU WEST 1階 ⇔ ART TENDOU WEST が違ったに数えられた）
      const noFloor = (x: string) => x.replace(/\s*[0-9０-９]+\s*階\s*$/, ""); // 2026-12-02 作業員C: 前の版は \ が抜けて「s」の字に当たっていた（階を外せていなかった）
      let v = prodMixupOf({ brainProp: prop ? noFloor(prop) : prop, staffProps: (a.property_names ?? []).map(noFloor), same });
      let shape = "";
      if (v === "miss") {
        // 違った時だけ、その会話でこちらが送った物件の名前（sent_properties・sent_image_properties）を読む
        const [{ data: sp }, { data: sip }] = await Promise.all([sb.from("sent_properties").select("property_name").eq("conversation_id", a.conversation_id).lte("sent_at", at).limit(100), sb.from("sent_image_properties").select("property_name").eq("conversation_id", a.conversation_id).lte("created_at", at).limit(100)]);
        const sentNames = [...((sp ?? []) as Array<{ property_name: string | null }>), ...((sip ?? []) as Array<{ property_name: string | null }>)].map((x) => String(x.property_name ?? "")).filter(Boolean);
        // 2026-12-02 作業員C: 名前の読み違い（1〜2字の崩れ・英字とカナ）で、送った物件に1つだけ当たる時は同じ物件（sameWithMisread）
        if ((a.property_names ?? []).some((p) => sameWithMisread(noFloor(prop!), noFloor(p), sentNames, same))) { v = "match"; misreadMerged++; }
        // 2026-12-02 作業員C: 押した物件がその番までに送った物件に無い＝新しく探した物件の見積（5dd2d456）・取り違えに数えない
        else if (!(a.property_names ?? []).some((p) => sentNames.some((n) => sameWithMisread(noFloor(p), noFloor(n), sentNames, same)))) {
          // 2026-12-02 作業員C（043502cc の漏れ）: 送った一覧に無くても、お客様がその番の前 3日の内に名前で挙げた物件（持ち込み）は新しい物件にしない
          const { data: cm } = await sb.from("messages").select("text").eq("conversation_id", a.conversation_id).eq("sender", "customer").lte("created_at", at).gte("created_at", new Date(Date.parse(at) - 3 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(30);
          const custText = ((cm ?? []) as Array<{ text: string | null }>).map((x) => buildingKeyLoose(String(x.text ?? ""))).join("\n");
          if (!(a.property_names ?? []).some((p) => { const k = buildingKeyLoose(noFloor(p)); return k.length >= 4 && custText.includes(k); })) { newProp++; continue; }
          shape = "お客様が名前で挙げた物件と取り違え";
        }
        else shape = sentNames.some((n) => same(n, prop!)) ? "前に送った別の物件と取り違え" : "送った物件に無い名前（持ち込み・読み違い）";
      }
      const row = (by[a.aix_type] ??= { match: 0, miss: 0, brain_null: 0, no_staff_property: 0 }); row[v]++;
      if (v === "miss") {
        if (missConvs.length < 5) missConvs.push(a.conversation_id.slice(0, 8));
        missShapes.push(`${a.aix_type}｜${shape}｜ブレイン「${String(prop).slice(0, 24)}」⇔ 押した「${(a.property_names ?? []).join("・").slice(0, 40)}」｜${a.conversation_id.slice(0, 8)}`);
      }
    }
    console.log(`本番の取り違え（${arg("days", "14")}日・竹内さんが押した物件の AIX）:`);
    for (const [k, r] of Object.entries(by)) console.log(`  ${k}: 合った ${r.match}・違った ${r.miss}・ブレインが物件なし ${r.brain_null}・物件名なし ${r.no_staff_property}`);
    console.log(`  読み違いで同じ物件と見なした ${misreadMerged}・新しく探した物件で数えなかった ${newProp}`);
    for (const m of missShapes) console.log(`  違った: ${m}`);
    // 物件オススメは新しい物件を送る AIX＝今の番の物件と違って当然（取り違えに数えない・表には出す）
    const miss = Object.entries(by).filter(([k]) => k !== "property_recommendation").reduce((s, [, r]) => s + r.miss, 0);
    // 2026-12-27 統括役（#1888・流れの点検 metric_families_flowing の赤「estimate 最後 12-23」）: 取り違えが0の日も prodMixups を書く。
    //   今までは取り違え（miss）がある日だけ書いた＝見積の物差し estimate:property_match（audit-domain-close-metrics が prodMixups.estimate_sheet から書く）は
    //   別の AIX に取り違えがあった日だけ残り、合っている日が抜けた（DB の実物: 12/10・11・12・23 の4行だけ・全部 100%）。穴（gaps）は今まで通り取り違えのある日だけ
    if (process.argv.includes("--write")) {
      const f = join(examCacheRoot(), "property-map.json");
      const j = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as { gaps?: Gap[] } : { gaps: [] };
      if (miss) {
        const g = { source: "property_map" as const, foundation: null, scene: null, station: null, cause: "misread" as Gap["cause"], what: "物件の取り違え（本番）", count: miss, convs: missConvs, examIds: [], firstSeen: day, lastSeen: day };
        j.gaps = [...(j.gaps ?? []).filter((x) => x.what !== g.what), { ...g, key: gapKeyOf(g) }];
      }
      writeFileSync(f, JSON.stringify({ ...j, prodMixups: by }, null, 1));
      console.log(`書いた: ${f}${miss ? "" : "（取り違え 0・prodMixups だけ）"}`);
    }
    }
    // ④ 2026-12-02 作業員C（統括役の頼み・D の物差し pickup:chosen_rate＝竹内さんの決め「内覧が決まった段から」を本番で毎晩数える口）:
    //   前の N 日（--stage-days・既定 30）にお客様の通がある会話ごとに、申込の前（申込の門の一番早い記録の時刻）で切った物件の地図を作り、葉の段ごとに数える（prodByStage）。
    //   読みは会話ごとの軽い読み（申込の門の記録＝index のある列の limit 付き・物件の記録＝loadPropertyThreads の30日）。試験の会話（YUMA・社内・LINE 無し）は外す。
    //   見送りは物件ごとの記録の ng の話題だけ（propertyMapOf・写しの数えの wide の見送りは本文をもう1回読むので足さない）。上限 --max-convs（既定 400）
    {
      const { loadTurnApplicationRecords } = await import("../app/lib/turn-application-gate-server");
      const { loadPropertyThreads } = await import("../app/lib/property-thread-server");
      const tc = await import("../app/lib/test-conversations");
      const tests = new Set<string>([tc.YUMA_CONVERSATION_ID, ...tc.NO_LINE_TEST_CONVERSATION_IDS, ...tc.STAFF_INTERNAL_CONVERSATION_IDS]);
      const stageDays = Number(arg("stage-days", "30")), maxConvs = Number(arg("max-convs", "400"));
      const since2 = new Date(Date.now() - stageDays * 86_400_000).toISOString();
      const { data: cm, error: e2 } = await sb.from("messages").select("conversation_id").eq("sender", "customer").gte("created_at", since2).order("created_at", { ascending: false }).limit(20000);
      if (e2) throw new Error(e2.message);
      const convIds = [...new Set(((cm ?? []) as Array<{ conversation_id: string }>).map((x) => x.conversation_id))].filter((c) => !tests.has(c)).slice(0, maxConvs);
      const acc = emptyProdStageCount(); let skipped = 0, failed = 0;
      for (const c of convIds) {
        const cut = applicationCutOf(await loadTurnApplicationRecords(sb, c));
        if (cut.skip) { skipped++; continue; }
        const st = await loadPropertyThreads(c, { asOf: cut.cutAt ?? new Date().toISOString(), days: stageDays });
        if (!st) { failed++; continue; }
        addConvLeaves(acc, propertyMapOf(st).leaves);
      }
      console.log(`本番の物件の地図（${stageDays}日・申込の前・会話 ${acc.convs}／外した ${skipped}・読めなかった ${failed}・葉 ${acc.leaves}）`);
      console.log(`  段（葉）: ${Object.entries(acc.byStage).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? k} ${v}`).join("・") || "-"}`);
      console.log(`  段のある会話: ${Object.entries(acc.convsWithStage).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${PROPERTY_STAGE_JA[k as PropertyStage] ?? k} ${v}`).join("・") || "-"}`);
      if (process.argv.includes("--write")) {
        const f = join(examCacheRoot(), "property-map.json");
        const j = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown> : {};
        writeFileSync(f, JSON.stringify({ ...j, prodByStage: { day, days: stageDays, ...acc, skipped, failed } }, null, 1));
        console.log(`書いた: ${f}（prodByStage）`);
      }
    }
  })().catch((e) => { console.error(e); process.exitCode = 1; });
}
