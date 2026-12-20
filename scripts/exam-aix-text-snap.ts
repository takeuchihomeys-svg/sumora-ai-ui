// scripts/exam-aix-text-snap.ts — 試験の「AIX の文」の問題に、その番の時点の材料の写し（q.snap）を持たせる（読むだけ・LLM なし）
//
// 2026-10-28 作業員5（作業員3の引き継ぎ 1）: 問題は会話だけを持ち、売上サポの行・登録の条件・ブレインの判断は試験の会話（YUMA4 等）の今の行を読んでいた
//   （その番の材料が届かない＋別の作業の残りが混ざる）。RECOMMEND_SECOND_WISH_NG・PICKUP_FOCUS_ONE が試験で効いたか測れなかった。
//   写す物（その番の時点＝押した時刻・✨2通目は押した時刻＋1分まで）:
//     customerConditions … aix_generate_log.conditions_snapshot.customer_conditions（画面が送った条件の文字・その番より前で一番新しい物）
//     testPropertyCustomer … property_customers の条件の列（⚠ 履歴が無い＝今の行。その番より後に直した行は notes に出す）
//     testSnapshot.pickups / sentImages / aixUsage … property_pickups・sent_image_properties・aix_usage_logs のその番より前の行
//     testBrainMeta … brain_decision_logs.digest（その番より前で一番新しいブレインの判断の要点）から戻せる欄だけ
//       （⚠ turn_contract.situation は digest に残っていない＝AIX_CONTRACT_SITUATION は写しでは測れない）
//   書く場所は questions.json の q.snap（問題の印 hash には入れない＝今までの取り置き・結果はそのまま）。使うのは exam-aix-text.ts --snap の時だけ。
//   入口は isTestModeAllowed かつテスト専用の会話の時だけ写しを読む（app/lib/exam-test-snapshot.ts）。
//   個人の値: 条件の文字・自由記述は maskPII を通し、piiValueSignal が残れば写さない。
// 実行: npx tsx --env-file=.env.local scripts/exam-aix-text-snap.ts [--only=<id,…>] [--dry] [--situation-now（その番の situation_now を組み直して入れる・写しの問題の組で）]
//   [--apply-route（12/09・地図の駅と竹内さんの誘い・AIX_BRAIN_AIM_NUDGE の試験用）]
//   [--full-meta（12/06・会話の最新の判断がその番の物なら、要点に無い欄を足す・12月の新しい番だけ）]
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { maskPII } from "../app/lib/pii-mask";
import { piiValueSignal } from "../app/lib/test-pii-guard";
import type { AixQuestion } from "./lib/exam-aix-text";
import { manYen } from "../app/lib/man-yen";
import { rebuildSituationNowAt } from "./lib/exam-situation-now";
import { applyRouteAt, takeuchiInviteAt } from "./lib/exam-apply-route-at";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const QFILE = join(examCacheRoot(), "aix-text-exam", arg("qfile", "questions.json")); // 2026-10-29 --qfile で別の問題の組
const only = arg("only").split(",").map((s) => s.trim()).filter(Boolean);

export type AixQuestionSnap = {
  madeAt: string;
  cut: string;
  customerConditions?: string;
  testPropertyCustomer?: Record<string, unknown>;
  testSnapshot?: { pickups: unknown[]; sentImages: unknown[]; aixUsage: unknown[] };
  testBrainMeta?: Record<string, unknown>;
  /** --apply-route の時: 竹内さんの誘い（AIX の文の中＋直後30分の手打ち・AIX_BRAIN_AIM_NUDGE の採点用） */
  takeuchiInvite?: { kind: "viewing" | "apply" | null; hand: boolean };
  notes: string[];
};

const PC_COLS = "desired_area, preferences, other_requests, floor_plan, rent_max, rent_min, pet, building_age, walk_minutes, initial_cost_limit, move_in_time, floor_area_min, ng_points, additional_conditions, updated_at";
const clean = (v: unknown): string | null => {
  if (typeof v !== "string" || !v.trim()) return null;
  const m = maskPII(v);
  return piiValueSignal(m) ? null : m;
};

/** brain_decision_logs.digest（toFreshDigest＋brainDecisionDigestExtra）から、AIX の入口が読む欄だけ戻す */
export function brainMetaFromDigest(d: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!d || typeof d !== "object") return null;
  const s = (k: string) => (typeof d[k] === "string" && (d[k] as string).trim() ? (d[k] as string).trim() : null);
  const out: Record<string, unknown> = {
    action: s("aix"), customer_intent: s("intent"), customer_emotion: s("emo"), current_property: s("prop"),
    reply_direction: s("dir"), future_timeline: s("timeline"), purchase_signal_level: s("sig"), checkpoint_stage: s("cp"),
    closing_strategy: s("cs"), condition_change_type: s("cond"), hesitancy_pattern: s("hes"),
    customer_questions: Array.isArray(d.q) ? (d.q as unknown[]).filter((x) => typeof x === "string") : [],
    // 2026-10-28 digest の st（turn_contract.situation・BRAIN_DIGEST_SITUATION=on の後の行だけ）
    ...(s("st") ? { turn_contract: { situation: s("st") } } : {}),
    // 2026-11-24 作業員A（台帳 #94・統括役の頼み）: 決め手の残り（digest.mg＝brain-layers の customer_mindset.decideGap の写し）も戻す。
    //   旧は戻していなかった＝試験の写しで AIX_SECOND_LINK の材料（decideGapOfMeta）が0だった（試験の側だけの直し・本番は変えない）
    ...(() => { const g = d.mg as { p?: unknown; pt?: unknown; s?: unknown; q?: unknown } | null | undefined; const q = g && typeof g.q === "string" && g.q.trim() ? g.q.trim() : null; return q ? { customer_mindset: { decideGap: { property: typeof g!.p === "string" ? g!.p : null, point: typeof g!.pt === "string" ? g!.pt : null, solve: typeof g!.s === "string" ? g!.s : null, quote: q } } } : {}; })(),
  };
  for (const k of Object.keys(out)) if (out[k] === null) delete out[k];
  return Object.keys(out).length ? out : null;
}

async function convOf(q: AixQuestion): Promise<string | null> {
  if (q.route === "aix-template-generate" && q.kind === "tpl") {
    const [p8, at] = q.src.split("@");
    const { data } = await sb.from("aix_generate_log").select("conversation_id").eq("generated_at", at).like("conversation_id", `${p8}%`).limit(1);
    return (data?.[0] as { conversation_id?: string } | undefined)?.conversation_id ?? null;
  }
  const { data } = await sb.from("aix_usage_logs").select("conversation_id").eq("id", q.src).maybeSingle();
  return (data as { conversation_id?: string } | null)?.conversation_id ?? null;
}

async function snapOf(q: AixQuestion): Promise<AixQuestionSnap | null> {
  const conv = await convOf(q);
  if (!conv) return null;
  const notes: string[] = [];
  // その番の時点: 押した時刻（✨2通目は押した後に作る＝押下の行を含める +1分）。✨この会話に合った文（tpl）は生成の時刻より前
  const cutMs = Date.parse(q.at) + (q.kind === "second" ? 60_000 : q.kind === "tpl" ? -1000 : 1000);
  const cut = new Date(cutMs).toISOString();
  const snap: AixQuestionSnap = { madeAt: new Date().toISOString(), cut, notes };

  // 条件の文字（画面が送った物）: aix/action の番は、その押下の生成の記録（同じボタン・押す前60分〜押した1分後・✨の記録でない）の値をそのまま
  //   （見積書等は画面が条件を送らない＝null が本番の通り）。✨（aix-template-generate）は入口が登録の条件の行から組む＝下で行から作る
  if (q.route === "aix/action") {
    const { data: g } = await sb.from("aix_generate_log").select("conditions_snapshot, generated_at").eq("conversation_id", conv).eq("action_type", q.aixType)
      .gte("generated_at", new Date(Date.parse(q.at) - 60 * 60_000).toISOString()).lte("generated_at", new Date(Date.parse(q.at) + 60_000).toISOString())
      .order("generated_at", { ascending: false }).limit(5);
    const own = ((g ?? []) as Array<{ conditions_snapshot?: { source?: unknown; customer_conditions?: unknown } | null }>).find((r) => r.conditions_snapshot?.source !== "aix-template-generate");
    const raw = own?.conditions_snapshot?.customer_conditions;
    const cc = clean(raw);
    if (cc) snap.customerConditions = cc;
    else notes.push(own ? (raw ? "条件の文字に個人の値（写さない）" : "その番の画面は条件を送っていない") : "その番の生成の記録なし（条件の文字なし）");
  }

  // 登録の条件の行（履歴なし＝今の行）
  const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", conv).maybeSingle();
  const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
  if (pcId) {
    const { data: pc } = await sb.from("property_customers").select(PC_COLS).eq("id", pcId).maybeSingle();
    if (pc) {
      const row: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(pc as Record<string, unknown>)) {
        if (k === "updated_at") continue;
        if (typeof v === "string") { const c = clean(v); if (c) row[k] = c; } else if (v !== null && v !== undefined) row[k] = v;
      }
      snap.testPropertyCustomer = row;
      // ✨の入口の customerConditions の組み立て（aix-template-generate の DB の代わり・同じ形）
      if (q.route === "aix-template-generate") {
        const man = (v: unknown) => (typeof v === "number" ? manYen(v) : String(v));
        snap.customerConditions = [
          row.desired_area ? `エリア: ${row.desired_area}` : "", row.floor_plan ? `間取り: ${row.floor_plan}` : "",
          row.rent_max ? `家賃上限: ${man(row.rent_max)}万円` : "", row.walk_minutes ? `駅徒歩: ${row.walk_minutes}分以内` : "",
          row.move_in_time ? `入居希望: ${row.move_in_time}` : "", row.preferences ? `希望: ${row.preferences}` : "",
          row.ng_points ? `NG条件: ${row.ng_points}` : "", row.other_requests ? `その他: ${row.other_requests}` : "",
        ].filter(Boolean).join(" / ").slice(0, 1000) || undefined;
      }
      const up = (pc as { updated_at?: string | null }).updated_at;
      if (up && Date.parse(up) > cutMs) notes.push(`登録の条件は今の行（その番の後 ${up.slice(0, 10)} に更新）`);
    }
  } else notes.push("登録の条件の行なし");

  // 売上サポの行・送った資料の読み・AIX の履歴
  const [pk, si, au] = await Promise.all([
    sb.from("property_pickups").select("id, rank, recommended, score, verdict, reason_codes, created_at, property_name, room_no, terms, location, equipment, sent_at")
      .eq("conversation_id", conv).lte("created_at", cut).order("created_at", { ascending: false }).limit(60),
    sb.from("sent_image_properties").select("property_name, room_no, created_at, facts")
      .eq("conversation_id", conv).lte("created_at", cut).gte("created_at", new Date(cutMs - 14 * 86400_000).toISOString()).order("created_at", { ascending: false }).limit(60),
    sb.from("aix_usage_logs").select("aix_type, check_pattern, send_keyword, created_at, picker_choices, property_names, prop_statuses, sent_at") // 11/12 作業員1: 物件確認した の値（AIX_CHECK_VALUE_PREFILL の試験）・本文 generated_text は写さない（名前が入る）
      .eq("conversation_id", conv).lte("created_at", cut).order("created_at", { ascending: false }).limit(30),
  ]);
  // 送った印（sent_at）がその番より後の物は、その番の時点では送っていない
  const pickups = ((pk.data ?? []) as Array<Record<string, unknown>>).map((r) => (r.sent_at && Date.parse(String(r.sent_at)) > cutMs ? { ...r, sent_at: null } : r));
  const aixUsage = ((au.data ?? []) as Array<Record<string, unknown>>).map((r) => ({ ...r, send_keyword: clean(r.send_keyword) }));
  snap.testSnapshot = { pickups, sentImages: (si.data ?? []) as unknown[], aixUsage };
  // 2026-12-05 作業員A（--tiers・第一・第二希望の届きの組）: 元のお客様の条件の段（loadConditionTiers の結果）を写す。
  //   ⚠ 段の読みは今の行＋お客様の発言（その番より後の発言も入る）＝写しは近似。文字は clean（伏せる・個人の値が残れば落とす）を通す
  if (process.argv.includes("--tiers") && pcId) {
    try {
      process.env.PROPERTY_CONDITION_TIERS = "on";
      const { data: pcRow } = await sb.from("property_customers").select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min").eq("id", pcId).maybeSingle();
      const t = pcRow ? await (await import("../app/lib/condition-tiers-server")).loadConditionTiers(sb as never, pcRow as never) : null;
      const scrub = (v: unknown): unknown => (typeof v === "string" ? clean(v) : Array.isArray(v) ? v.map(scrub) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, scrub(x)])) : v);
      if (t) (snap.testSnapshot as Record<string, unknown>).conditionTiers = scrub(t);
      else notes.push("条件の段なし");
    } catch (e) { notes.push(`条件の段を読めない（${String(e).slice(0, 40)}）`); }
  }

  // ブレインの判断の要点
  const { data: bd } = await sb.from("brain_decision_logs").select("digest, created_at").eq("conversation_id", conv).lte("created_at", cut).not("digest", "is", null)
    .order("created_at", { ascending: false }).limit(1);
  const meta = brainMetaFromDigest((bd?.[0] as { digest?: Record<string, unknown> } | undefined)?.digest);
  if (meta) {
    for (const k of ["closing_strategy", "reply_direction", "current_property", "future_timeline"]) if (typeof meta[k] === "string") { const c = clean(meta[k]); if (c) meta[k] = c; else delete meta[k]; }
    snap.testBrainMeta = meta;
    // 2026-11-21 作業員K2（--situation-now・統括役の最優先・H の勧め (a)）: その番の時刻で切った台帳から meta.situation_now を純関数で組み直して入れる
    //   （scripts/lib/exam-situation-now.ts・本番の記録と 39番で tw/tv/se/ch 100%・oi/ou 97%・po 87% 一致＝scripts/check-exam-situation-now.ts）。
    //   書き手に渡す our_items の中身・約束の対象は clean を通す（個人の値があれば空に）。ブレインの判断の記録がある番だけ（無い番に meta を作ると入口の読みが変わる）。
    //   既定の写しは変えない＝別の問題の組（--qfile=<写し>）に付けて使う
    if (process.argv.includes("--situation-now")) {
      const sn = await rebuildSituationNowAt(sb, conv, cut) as unknown as Record<string, unknown> & { our_items?: Array<{ text: string; label: string }>; promises_open?: Array<{ object: string | null }> };
      for (const it of sn.our_items ?? []) it.text = clean(it.text) ?? "";
      for (const p of sn.promises_open ?? []) p.object = p.object ? clean(p.object) : null;
      (snap.testBrainMeta as Record<string, unknown>).situation_now = sn;
    }
    // 2026-12-06 作業員A（#796 案B・統括役「本番のブレインの判断を丸ごと持つ問題」）: --full-meta＝会話の最新の判断（conversations.last_brain_meta）が
    //   この番の判断と同じ物（analyzed_msg_ts がその番の要点の判断と同じ・その番より前）の時だけ、要点に無い欄（目的と中期・こちら側・要点・駅・札の材料・依頼）を足す。
    //   過去の番の判断の全文は DB に残っていない（digest だけ）＝12月の新しい番でしか作れない。文字は clean（伏せる・個人の値が残れば落とす）を通す
    if (process.argv.includes("--full-meta")) {
      try {
        const { data: cv } = await sb.from("conversations").select("last_brain_meta").eq("id", conv).maybeSingle();
        const full = (cv as { last_brain_meta?: Record<string, unknown> | null } | null)?.last_brain_meta ?? null;
        const { data: bd2 } = await sb.from("brain_decision_logs").select("analyzed_msg_ts").eq("conversation_id", conv).lte("created_at", cut).not("digest", "is", null).order("created_at", { ascending: false }).limit(1);
        const at = String((bd2?.[0] as { analyzed_msg_ts?: string | null } | undefined)?.analyzed_msg_ts ?? "");
        const fat = String(full?.analyzed_msg_ts ?? "");
        if (full && at && fat && Date.parse(at) === Date.parse(fat) && Date.parse(fat) <= cutMs) {
          const scrub = (v: unknown): unknown => (typeof v === "string" ? clean(v) : Array.isArray(v) ? v.map(scrub) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, scrub(x)])) : v);
          let added = 0;
          for (const k of ["turn_aims_after", "our_side_note", "main_point", "apply_route", "aix_read_src", "turn_contract", "our_send_uptake", "conductor_focus"]) {
            if (full[k] == null || full[k] === "") continue;
            const v = scrub(full[k]);
            if (v != null && v !== "") { (snap.testBrainMeta as Record<string, unknown>)[k] = v; added++; }
          }
          notes.push(`本番の判断の全文から ${added} 欄`);
        } else notes.push("本番の判断の全文はこの番の物ではない（足さない）");
      } catch (e) { notes.push(`判断の全文を読めない（${String(e).slice(0, 40)}）`); }
    }
    const age =(cutMs - Date.parse(String((bd?.[0] as { created_at?: string }).created_at))) / 3600_000;
    if (age > 24) notes.push(`ブレインの判断は ${Math.round(age)} 時間前の物`);
  } else notes.push("ブレインの判断の記録なし");
  // 2026-12-09 作業員L2（#796・AIX_BRAIN_AIM_NUDGE の試験）: --apply-route＝その番の時点の地図の駅（digest.ar・無ければ customer-state で作り直し）と竹内さんの誘いを持たせる
  if (process.argv.includes("--apply-route")) {
    try {
      const ar = await applyRouteAt(sb, conv, Date.parse(q.at), (bd?.[0] as { digest?: Record<string, unknown> } | undefined)?.digest?.ar);
      if (ar) { snap.testBrainMeta = { ...(snap.testBrainMeta ?? {}), apply_route: { node: ar.node, branch: ar.branch } }; notes.push(`地図の駅 ${ar.node}（${ar.src === "digest" ? "判断の記録" : "作り直し"}）`); }
      else notes.push("地図の駅が作れない");
      if (q.kind === "second") snap.takeuchiInvite = await takeuchiInviteAt(sb, conv, Date.parse(q.at), String((q as { gold?: unknown }).gold ?? (q as { body?: unknown }).body ?? ""));
    } catch (e) { notes.push(`地図の駅を読めない（${String(e).slice(0, 40)}）`); }
  }
  return snap;
}

(async () => {
  const j = JSON.parse(readFileSync(QFILE, "utf8")) as { questions: Array<AixQuestion & { snap?: AixQuestionSnap }> };
  let n = 0;
  for (const q of j.questions) {
    if (only.length && !only.some((o) => q.id.includes(o))) continue;
    const s = await snapOf(q);
    if (!s) { console.log(`${q.id}: 元の会話が分からない（写さない）`); continue; }
    q.snap = s; n++;
    const t = s.testSnapshot!;
    console.log(`${q.id}: 条件${s.customerConditions ? "○" : "×"} 登録${s.testPropertyCustomer ? "○" : "×"} 売上サポ ${t.pickups.length}（ng あり ${t.pickups.filter((r) => ((r as { equipment?: { match?: Array<{ result?: string }> } }).equipment?.match ?? []).some((m) => m?.result === "ng")).length}）・資料の読み ${t.sentImages.length}・AIX ${t.aixUsage.length}・ブレイン${s.testBrainMeta ? `○(${Object.keys(s.testBrainMeta).join(",")})` : "×"}${s.notes.length ? `／${s.notes.join("・")}` : ""}`);
  }
  if (!process.argv.includes("--dry")) writeFileSync(QFILE, JSON.stringify(j, null, 1));
  console.log(`\n写し ${n}問${process.argv.includes("--dry") ? "（--dry: 書かない）" : ` → ${QFILE}`}`);
})().catch((e) => { console.error(e); process.exit(1); });
