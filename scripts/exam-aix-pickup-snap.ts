// scripts/exam-aix-pickup-snap.ts — 試験の「AIX の文」の問題（aix/action の物件ピックアップした・物件オススメ）に、送った物件の売上サポの行と元のお客様の条件の段を写す（読むだけ・LLM なし）
//
// 2026-12-03 作業員C（統括役の頼み・AIX_TIER_FIT_LINE・AIX_PICKUP_AREA_EXTRA_REASON・AIX_PROPERTY_FACTS_LINE を測る入れ物）:
//   今の問題は pickup_ids を持たず、aix/action の pickupRowsForFacts が空（試験の会話 YUMA4 の property_pickups を読む）＝4つのスイッチの材料が入力まで届かなかった
//   （12/03 昼の測り: on と off で入力が同じ・差は DeepSeek の揺れだけ）。
//   ここで、その番に送った物件（property_pickups.sent_at が押した時刻の前30分〜後10分・数が画像の枚数と同じ物）の行の中身と、
//   元のお客様の条件の段（loadConditionTiers・PROPERTY_CONDITION_TIERS=on で組む）を q.snap に足す。
//   入口は isTestModeAllowed かつテスト専用の会話の時だけ写しを読む（app/lib/exam-test-snapshot.ts の examPickupRowsByIds・examTiersDeps）。本番は読まない。
//   ⚠ 段はお客様の今の行と会話から組む（履歴が無い）＝その番より後の発言が入りうる（notes に出す）。
//   個人の値: 文字は maskPII を通し、piiValueSignal が残る行は写さない（その問題は写しなし）。
// 実行: npx tsx --env-file=.env.local scripts/exam-aix-pickup-snap.ts --qfile=<名前.json> [--only=<id,…>] [--dry]
//   先に scripts/exam-aix-text-snap.ts --qfile=<同じ> で q.snap（条件・ブレインの要点）を作っておく（無ければ最小の写しを作る）
//   --rows-from-sent-images: 売上サポの行が無い番は送った画像の読みから仮の行を組む（本番の道ではない・notes に残す）／--no-rows: 行を外す（本番と同じ＝pickup_ids の行が無い送付）。段と検索の記録（searchAudits）は残す
//
// ■ 12/03 に作った束の作り方（同じ手順で作り直せるように・置き場は <倉庫の根>/.claude/exam-cache/aix-text-exam/・作る前の写しは *.bak-built）
//   共通: ① 押下を軽い読みで選ぶ（aix_usage_logs・試験の会話は除く・全件読みはしない）→ ② scripts/audit-r9s2-aix-cases.ts --fixed --ids=<押下の id,…> [--any-writer]
//         （--any-writer は --ids の番だけスタッフの文も正解にする）→ ③ scripts/exam-aix-text-build.ts --reuse-raw --raw1=<②の出力> --raw2=raw-empty.json --qfile=<束> --quota=<その種類だけ>
//         [--keep-vision＝物件オススメの1通目] → ④ scripts/exam-aix-text-snap.ts --qfile=<束> → ⑤ この道具
//   pickup-rows-1203.json（16問）: 竹内さんの【物件ピックアップした】で送った印（sent_at）のある売上サポの行がある番（11/01〜11/22）。画像の数は image_count に合わせた。段は全部1つ
//   tier2-rows-1203.json（5問）: 第二の段を持つ会話（51bdf318・0177e9ed）の6番（スタッフの文）。⑤に --rows-from-sent-images（4問は仮の行）。第二の段の間取りを使った束 3問
//   tier2-norows-1203.json（5問）: tier2-rows と同じ番で ⑤に --rows-from-sent-images --no-rows（売上サポの行なし・検索の記録あり）＝AIX_TIERS_INTENDED_LAYOUTS の測り
//   sparse-rows-1203.json（5問）: aix-pickup-text-set-sparse の10件の押下から物件オススメの1通目（--keep-vision）。行は送った文の🌟の名前で選び、
//         問題の画像は送った画像の読み（sent_image_properties）で同じ物件の物に差し替えた（番の作りが押下の近くの最初の画像を取り、5問中3問が別の物件だった）
//   ledger-rec-1203.json（20問）: scripts/exam-ledger-facts-set.ts の束（台帳の設備の行がある・売上サポの行が無い物件オススメ 30件）の押下から ②③（--keep-vision）。
//         画像は送った文の🌟の物件名と同じ名前の送った画像に差し替え、無い2問は外した（⑤は使わない＝売上サポの行が無い番）。測りは exam-aix-text.ts --prefetch-ledger
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { maskPII } from "../app/lib/pii-mask";
import { piiValueSignal } from "../app/lib/test-pii-guard";
import { questionHash, type AixQuestion } from "./lib/exam-aix-text";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const QFILE = join(examCacheRoot(), "aix-text-exam", arg("qfile", "questions.json"));
const only = arg("only").split(",").map((s) => s.trim()).filter(Boolean);
const DRY = process.argv.includes("--dry");

const ROW_COLS = "id, property_name, room_no, summary_text, pdf_text, image_lines, image_facts, location, terms, verdict, reason_codes, equipment, sent_at, created_at";
const PC_COLS = "id, parent_customer_id, desired_area, floor_plan, rent_min, rent_max, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min";

/** 文字は伏せる。伏せた後も個人の値が残れば null（写さない） */
function maskDeep(v: unknown): { v: unknown; bad: string | null } {
  let bad: string | null = null;
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") { const m = maskPII(x); const r = piiValueSignal(m); if (r) bad ??= r; return m; }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  const out = walk(v);
  return { v: out, bad };
}

type Snap = { madeAt?: string; cut?: string; notes?: string[]; pickupIds?: number[]; testSnapshot?: Record<string, unknown>; [k: string]: unknown };

async function pickupSnapOf(q: AixQuestion): Promise<{ ids: number[]; rows: unknown[]; tiers: unknown; notes: string[]; secondPlans: string[]; trim: number | null; audits: unknown[] } | string> {
  const { data: press } = await sb.from("aix_usage_logs").select("conversation_id, created_at").eq("id", q.src).maybeSingle();
  const conv = (press as { conversation_id?: string } | null)?.conversation_id;
  if (!conv) return "押下の記録なし";
  const at = Date.parse(q.at);
  const imgN = q.aixType === "property_send" ? (Array.isArray(q.body.image_urls) ? (q.body.image_urls as unknown[]).length : 0) : (q.body.image_url ? 1 : 0);
  const { data: rows } = await sb.from("property_pickups").select(ROW_COLS).eq("conversation_id", conv)
    .gte("sent_at", new Date(at - 30 * 60_000).toISOString()).lte("sent_at", new Date(at + 10 * 60_000).toISOString())
    .order("sent_at", { ascending: true }).order("rank", { ascending: true }).limit(20);
  let list = [...((rows ?? []) as Array<Record<string, unknown>>)];
  let imageFixed = false;
  // 物件オススメ（1件）: 送った束の中から、送った文（正解）か押下の物件名に名前が出る1件だけ（束の送付の印が無い時はその番より前の行から探す）
  if (q.aixType === "property_recommendation") {
    const norm = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
    const hay = norm(`${q.gold}\n${JSON.stringify(q.body.property_name ?? q.body.property_names ?? "")}`);
    const named = (rs: Array<Record<string, unknown>>) => rs.filter((r) => norm(r.property_name).length >= 3 && hay.includes(norm(r.property_name)));
    let hit = named(list);
    if (hit.length !== 1) {
      const { data: older } = await sb.from("property_pickups").select(ROW_COLS).eq("conversation_id", conv).lte("created_at", new Date(at + 2 * 60_000).toISOString())
        .order("created_at", { ascending: false }).limit(60);
      const byName = named((older ?? []) as Array<Record<string, unknown>>);
      hit = byName.length ? [byName[0]] : [];
    }
    list = hit;
    // 2026-12-03 作業員C: 番の作り（audit-r9s2 の画像を読む経路）は押下の近くの最初の画像を取る＝別の物件の画像のことがある（5問中3問・Claude が別の物件名を書いた）。
    //   送った画像の読み（sent_image_properties）でこの行と同じ名前の画像に差し替える。見つからなければ写さない
    if (list.length === 1) {
      const { data: si } = await sb.from("sent_image_properties").select("image_url, property_name, room_no, created_at").eq("conversation_id", conv)
        .gte("created_at", new Date(at - 30 * 60_000).toISOString()).lte("created_at", new Date(at + 30 * 60_000).toISOString()).limit(40);
      const want = norm(list[0].property_name);
      const img = ((si ?? []) as Array<{ image_url: string; property_name: string | null }>).find((r) => { const n = norm(r.property_name); return n.length >= 3 && (n.includes(want) || want.includes(n)); });
      if (!img) return "送った画像の中にこの物件の画像が無い";
      if (img.image_url !== q.body.image_url) { q.body = { ...q.body, image_url: img.image_url }; q.hash = questionHash(q); imageFixed = true; }
    }
  }
  // --rows-from-sent-images: 売上サポの行が無い番（スタッフが手で探して送った束）は、AIX ツールが送った画像から読んだ事実（sent_image_properties.facts）で行の形を組む。
  //   ⚠ 本番の道ではない（本番は売上サポの行がある時だけ材料が届く）＝部品が働いた時の合い方を測るためだけ。id は 900000000＋の仮の番号・notes に残す
  if (!list.length && process.argv.includes("--rows-from-sent-images")) {
    const { data: si } = await sb.from("sent_image_properties").select("property_name, room_no, created_at, facts").eq("conversation_id", conv)
      .gte("created_at", new Date(at - 60_000).toISOString()).lte("created_at", new Date(at + 120_000).toISOString()).order("created_at", { ascending: true }).limit(20);
    const seen = new Set<string>();
    (si ?? []).forEach((r0, i) => {
      const r = r0 as { property_name?: string | null; room_no?: string | null; facts?: Record<string, unknown> | null };
      const f = r.facts ?? {}; const key = `${r.property_name}|${r.room_no}`;
      if (seen.has(key)) return; seen.add(key);
      const yen = (v: unknown) => (typeof v === "number" ? `${v.toLocaleString("en-US")}円` : "");
      const summary = [`${r.property_name ?? ""} ${r.room_no ?? ""}号室`, [yen(f.rent), yen(f.admin_fee_yen)].filter(Boolean).join(" "), [f.floor_plan, f.area_sqm ? `${f.area_sqm}㎡` : ""].filter(Boolean).join(" "), f.station ? `「${f.station}」徒歩${f.walk_minutes ?? "-"}分` : ""].filter(Boolean).join("\n");
      list.push({ id: 900000000 + Math.floor(at / 1000) % 1000000 * 10 + i, property_name: r.property_name ?? null, room_no: r.room_no ?? null, summary_text: summary, pdf_text: null, image_lines: null, image_facts: null, location: null, terms: null, verdict: null, reason_codes: null, equipment: null, fromSentImages: true });
    });
  }
  if (!list.length) return "送った売上サポの行なし";
  // 押した時の画像には物件の画像の他（image_count の外）が入る番がある（作り直しの番の image_urls は送った画像全部）。本番の売上サポの送付は物件の画像の数＝行の数の時だけ行を使う。
  //   行の数が image_count と同じ時は、物件の画像の数に合わせる（property_send は画像を読まない＝並びの字だけ・on と off で同じ入力）
  const icN = Number(q.body.image_count ?? NaN);
  const trim = list.length !== imgN && q.aixType === "property_send" && list.length === icN ? icN : null;
  if (list.length !== imgN && trim === null) return `行 ${list.length} と画像 ${imgN} の数が違う（image_count ${Number.isFinite(icN) ? icN : "-"}）`;
  const m = maskDeep(list.map((r) => ({ ...r, sent_at: undefined })));
  if (m.bad) return `行に個人の値（${m.bad}）`;
  const notes: string[] = list.some((r) => r.fromSentImages) ? ["行は送った画像の読み（sent_image_properties）から組んだ仮の行（本番の道ではない）"] : [];
  // 元のお客様の条件の段（PROPERTY_CONDITION_TIERS=on で組む・今の行と会話）
  const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", conv).maybeSingle();
  const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
  let tiers: unknown = null, secondPlans: string[] = [], audits: unknown[] = [];
  if (pcId) {
    const { data: pc } = await sb.from("property_customers").select(PC_COLS).eq("id", pcId).maybeSingle();
    if (pc) {
      const srv = await import("../app/lib/condition-tiers-server");
      const t = await srv.loadConditionTiers(sb, pc as never, { ...process.env, PROPERTY_CONDITION_TIERS: "on" });
      // 2026-12-03 作業員C: 元のお客様の検索の記録（押した時刻の前12時間・AIX_TIERS_INTENDED_LAYOUTS の読みの代わり）
      const { data: au } = await sb.from("search_audits").select("filled, intended, status, created_at").eq("property_customer_id", pcId)
        .gte("created_at", new Date(at - 12 * 3_600_000).toISOString()).lte("created_at", new Date(at).toISOString()).order("created_at", { ascending: false }).limit(6);
      audits = ((au ?? []) as Array<Record<string, unknown>>).map((a) => ({ filled: a.filled ?? null, intended: a.intended ?? null, status: (a.status as string | null) ?? null }));
      const tm = maskDeep(t);
      if (tm.bad) notes.push(`段に個人の値（${tm.bad}・写さない）`);
      else tiers = tm.v;
      if (t) {
        const { tierTwoUsed } = await import("../app/lib/pickup-tiers-reason");
        const { parsePickupFact } = await import("../app/lib/pickup-send-facts");
        const layouts = list.map((r) => parsePickupFact(r as never).layout);
        secondPlans = tierTwoUsed(t, layouts)?.usedPlans ?? [];
      }
      notes.push("段は今の登録の行と会話から組んだ（その番の後の発言が入りうる）");
    }
  } else notes.push("お客様の行なし（段なし）");
  if (imageFixed) notes.push("画像を送った画像の読みでこの物件の物に差し替えた（番の作りの画像の取り違え）");
  if (trim !== null) notes.push(`画像 ${imgN} 枚を物件の画像 ${trim} 枚に合わせた（image_count）`);
  return { ids: list.map((r) => Number(r.id)), rows: m.v as unknown[], tiers, notes, secondPlans, trim, audits: maskDeep(audits).v as unknown[] };
}

(async () => {
  const j = JSON.parse(readFileSync(QFILE, "utf8")) as { questions: Array<AixQuestion & { snap?: Snap }> };
  let n = 0, second = 0;
  for (const q of j.questions) {
    if (only.length && !only.some((o) => q.id.includes(o))) continue;
    if (q.route !== "aix/action" || !["property_send", "property_recommendation"].includes(q.aixType)) continue;
    const r = await pickupSnapOf(q);
    if (typeof r === "string") { console.log(`${q.id}: 写さない（${r}）`); continue; }
    const s: Snap = q.snap ?? { madeAt: new Date().toISOString(), cut: q.at, notes: [], testSnapshot: { pickups: [], sentImages: [], aixUsage: [] } };
    if (r.trim !== null) { q.body = { ...q.body, image_urls: (q.body.image_urls as unknown[]).slice(0, r.trim), property_count: r.trim }; q.hash = questionHash(q); }
    // --no-rows: 売上サポの行を外す（本番と同じ＝pickup_ids の行が無い送付）。段と検索の記録は残す
    const noRows = process.argv.includes("--no-rows");
    if (noRows) delete s.pickupIds; else s.pickupIds = r.ids;
    s.testSnapshot = { ...(s.testSnapshot ?? {}), ...(noRows ? { pickupRows: undefined } : { pickupRows: r.rows }), conditionTiers: r.tiers, searchAudits: r.audits };
    s.notes = [...(s.notes ?? []).filter((x) => !/^段は今の登録|^お客様の行なし|^段に個人の値|^画像 d+ 枚を/.test(x)), ...r.notes];
    (s as Record<string, unknown>).tierTwoPlans = r.secondPlans;
    q.snap = s; n++; if (r.secondPlans.length) second++;
    console.log(`${q.id}: 行 ${r.ids.length}・段 ${r.tiers ? "○" : "×"}・第二の段の間取り [${r.secondPlans.join("/")}]`);
  }
  if (!DRY) writeFileSync(QFILE, JSON.stringify(j, null, 1));
  console.log(`\n写し ${n}問（第二の段を使った束 ${second}）${DRY ? "（--dry: 書かない）" : ` → ${QFILE}`}`);
})().catch((e) => { console.error(e); process.exit(1); });
