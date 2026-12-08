// scripts/backfill-search-mode-1209.ts — 前からいる物件出しの客に「検索の形」（condition_tiers.search_mode）を補う（作業員L 2代目・2026-12-09 0時・竹内さんの決め）
//   本番の SEARCH_MODE_BRAIN は「その客の番が来た時」だけ決めるので、前からいる客は形が空のまま。
//   本番と同じ材料（readSearchModeMaterial・顧客の発言の頭20件）・同じ決まり（SEARCH_MODE_FIELD）・同じ受け取り（acceptBrainSearchMode）で、
//   LLM だけ DeepSeek に替えて決める。decided_by は "brain-deepseek-backfill-1209"。
//   ・DeepSeek に渡す前に、会話の文は必ず maskPII で伏せる（名前・電話・住所・メール・申込の値）。絶対。
//   ・迷う時は needs_check=true（acceptBrainSearchMode が certainty low に下げる）。推測で埋めない。
//   ・対象: 会話につながった property_customers で search_mode が無い人。申込以降（DRAFT_SKIP_STATUSES・is_post_apply）は外す。会話の無い人は数えて外す。
//   ・書く所は本番と同じ condition_tiers.search_mode だけ。数えた時から updated_at が変わっていない・search_mode が空の行だけ書く。他の欄は触らない・消さない。
// 既定は書かない（--dry）。--apply --out=<前後の JSON> の時だけ書く。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-search-mode-1209.ts [--limit=10] [--apply --out=<json>] [--concurrency=4]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync, readFileSync } from "node:fs";
import { SEARCH_MODE_FIELD, searchModeMaterialText, searchModeStored, searchModeCustomerMsgs } from "../app/lib/search-mode-brain";
import { maskPII } from "../app/lib/pii-mask";
import { readProviderTarget } from "../app/lib/llm-alt-provider";
import { DRAFT_SKIP_STATUSES } from "../app/lib/conversation-status";
import { readAreaWording, areaReadingLine, SAME_NAME_PENDING_NOTE } from "../app/lib/search-mode-area-reading";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const DECIDED_BY_OLD = "brain-deepseek-backfill-1209";
// 2026-12-09 1時 竹内さん「駅の人か地域の人かをちゃんと把握・ブレインと連携」: 本番と同じ関数（searchModeCondSuffix の材料＋希望エリアの読みの1行・searchModeStored の受け取り）を通す
const DECIDED_BY = "brain-deepseek-backfill-1209-reading5";
// --redo: 先に当てた（DECIDED_BY_OLD）人も、この道で流し直す（前後を比べる）
const redo = process.argv.includes("--redo");
// 12/09 1時の流し直し（-reading）は材料の行が黙って空になっていた（表の段が env より先に効いた）ので、それも流し直す
const REDO_FROM = new Set([DECIDED_BY_OLD, "brain-deepseek-backfill-1209-reading", "brain-deepseek-backfill-1209-reading2", "brain-deepseek-backfill-1209-reading3", "brain-deepseek-backfill-1209-reading4"]);
// --ids-from=<前の前後の JSON>: 要確認・食い違いの人だけ流し直す（12/09 統括役: 直した読みで 12人＋45人だけ）。--skip=<id8,...> は竹内さんの答え待ちで要確認のまま残す人
const idsFrom = arg("ids-from");
const onlySet: Set<string> | null = idsFrom ? new Set((JSON.parse(readFileSync(idsFrom, "utf8")) as Array<{ id: string; after_search_mode?: { needs_check?: boolean; area_mismatch?: string } | null }>)
  .filter((r) => r.after_search_mode && (r.after_search_mode.needs_check || r.after_search_mode.area_mismatch)).map((r) => r.id)) : null;
// --only-ids=<id8,...>: 決めの来た人だけ流し直す（--apply 可）
const onlyIds = (arg("only-ids") ?? "").split(",").filter(Boolean);
const skip = new Set((arg("skip") ?? "").split(",").filter(Boolean));
// 料金（app/lib/llm-price.ts の deepseek-v4-pro: 一致 $0.022／不一致 $0.66／出力 $1.98 per 1M）
const PRICE = { hit: 0.022, miss: 0.66, out: 1.98 };

type Pc = { id: string; customer_name: string | null; desired_area: string | null; town_names: string[] | null; condition_tiers: Record<string, unknown> | null; updated_at: string };
type Conv = { id: string; property_customer_id: string; status: string | null; is_post_apply: boolean | null; customer_name: string | null; updated_at: string };
type Msg = { sender: string; text: string | null; created_at: string };

const ref = (iso: string) => (iso ?? "").slice(5, 16).replace("T", " ");

const SYSTEM = `あなたは不動産仲介の会社のブレイン（統括）です。お客様との LINE の会話と顧客条件から、物件を探す時の「検索の形」を1つだけ決めます。
出力は JSON だけ。最上位に次の欄1つ: ${SEARCH_MODE_FIELD}
決まり: 迷う時・根拠が弱い時は certainty を low にする（推測で埋めない）。根拠の quote はお客様の言葉そのまま（伏せ字はそのまま）。会話の文の一部は個人情報を伏せてある。`;

async function fetchAll<T>(build: (f: number, t: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let f = 0; f < 50000; f += 1000) {
    const { data, error } = await build(f, f + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function callDeepSeek(user: string): Promise<{ json: unknown; usage: { hit: number; miss: number; out: number } }> {
  const t = readProviderTarget(process.env, "deepseek");
  if (!t) throw new Error("DeepSeek の鍵が無い");
  let lastErr = "";
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(t.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t.apiKey}` },
        body: JSON.stringify({ model: t.model, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }], response_format: { type: "json_object" }, temperature: 0, max_tokens: 800, thinking: { type: "disabled" } }),
      });
      if (!res.ok) { lastErr = `${res.status} ${(await res.text()).slice(0, 120)}`; continue; }
      const j = (await res.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_cache_hit_tokens?: number; prompt_cache_miss_tokens?: number; prompt_tokens?: number; completion_tokens?: number } };
      const u = j.usage ?? {};
      const hit = u.prompt_cache_hit_tokens ?? 0;
      const usage = { hit, miss: u.prompt_cache_miss_tokens ?? Math.max(0, (u.prompt_tokens ?? 0) - hit), out: u.completion_tokens ?? 0 };
      const text = j.choices?.[0]?.message?.content ?? "";
      return { json: JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")), usage };
    } catch (e) { lastErr = (e as Error).message; }
  }
  throw new Error(lastErr || "呼べなかった");
}

(async () => {
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  // --hold-ids=<id8,...>: 区と駅が同じ名前の語だけの人を、竹内さんの決めが来るまで要確認に下げる（LLM なし・12/09 統括役）。
  //   読みが「決め待ち」の時だけ下げる。数えた時と同じ at・decided_by の行だけ書く
  const holdIds = (arg("hold-ids") ?? "").split(",").filter(Boolean);
  if (holdIds.length) {
    const { data, error } = await db.from("property_customers").select("id, desired_area, condition_tiers, updated_at").not("condition_tiers->search_mode", "is", null);
    if (error) throw new Error(error.message);
    const rows = ((data ?? []) as Pc[]).filter((r) => holdIds.includes(r.id.slice(0, 8)));
    const plan = rows.flatMap((r) => {
      const rd = readAreaWording(r.desired_area);
      if (!rd.unread.includes(SAME_NAME_PENDING_NOTE)) { console.log(`  ${r.id.slice(0, 8)}「${r.desired_area}」決め待ちの語ではないので下げない`); return []; }
      const sm = (r.condition_tiers as { search_mode: Record<string, unknown> }).search_mode;
      return [{ id: r.id, updated_at: r.updated_at, before: r.condition_tiers, after_search_mode: { ...sm, certainty: "low", needs_check: true, area_reading: rd.kind, area_hold: areaReadingLine(rd), held_at: new Date().toISOString() } }];
    });
    for (const p of plan) console.log(`  ${p.id.slice(0, 8)} → 要確認（${p.after_search_mode.area_hold}）`);
    if (!apply) { console.log("（書いていない・--apply --out= で書く）"); return; }
    writeFileSync(arg("out")!, JSON.stringify(plan, null, 1));
    let ok = 0;
    for (const p of plan) {
      const sm = (p.before as { search_mode: { at: string; decided_by: string } }).search_mode;
      const { data: d2, error: e2 } = await db.from("property_customers").update({ condition_tiers: { ...(p.before as Record<string, unknown>), search_mode: p.after_search_mode } })
        .eq("id", p.id).eq("updated_at", p.updated_at).eq("condition_tiers->search_mode->>at", sm.at).eq("condition_tiers->search_mode->>decided_by", sm.decided_by).select("id");
      if (e2) console.warn(`  ${p.id.slice(0, 8)} 書けず: ${e2.message}`); else if (!(d2 ?? []).length) console.warn(`  ${p.id.slice(0, 8)} 数えた後に変わっていたので飛ばした`); else ok++;
    }
    console.log(`下げた ${ok}/${plan.length}（前後は ${arg("out")}）`);
    return;
  }
  const lim = Number(arg("limit") ?? 0) || Infinity;
  const conc = Math.max(1, Number(arg("concurrency") ?? 4));
  const onlyId = arg("id"); // 比べ用: 本番で決めた人を1人だけ（--dry のみ・書かない）
  if (onlyId && apply) throw new Error("--id は --dry だけ");
  const t0 = readProviderTarget(process.env, "deepseek");
  if (!t0) throw new Error("DeepSeek の鍵が無い");

  const pcs = await fetchAll<Pc>((f, t) => db.from("property_customers").select("id, customer_name, desired_area, town_names, condition_tiers, updated_at").order("id").range(f, f + (t - f)));
  const convs = await fetchAll<Conv>((f, t) => db.from("conversations").select("id, property_customer_id, status, is_post_apply, customer_name, updated_at").not("property_customer_id", "is", null).order("id").range(f, f + (t - f)));
  const byPc = new Map<string, Conv[]>();
  for (const c of convs) (byPc.get(c.property_customer_id) ?? byPc.set(c.property_customer_id, []).get(c.property_customer_id)!).push(c);

  let has = 0, noConv = 0, postApply = 0;
  const targets: Array<{ pc: Pc; conv: Conv; names: string[] }> = [];
  for (const pc of pcs) {
    if (onlyId && !pc.id.startsWith(onlyId)) continue;
    if (onlySet && !onlySet.has(pc.id)) continue;
    if (onlyIds.length && !onlyIds.includes(pc.id.slice(0, 8))) continue;
    if (skip.has(pc.id.slice(0, 8))) continue;
    const sm0 = (pc.condition_tiers as { search_mode?: { decided_by?: string } } | null)?.search_mode;
    if (!onlyId && sm0 && !(redo && REDO_FROM.has(String(sm0.decided_by)))) { has++; continue; }
    if (onlyId) console.log(`本番の決定: ${JSON.stringify((pc.condition_tiers as { search_mode?: unknown } | null)?.search_mode)}`);
    const cs = (byPc.get(pc.id) ?? []).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (!cs.length) { noConv++; continue; }
    if (cs.some((c) => c.is_post_apply || DRAFT_SKIP_STATUSES.has(String(c.status ?? "")))) { postApply++; continue; }
    targets.push({ pc, conv: cs[0], names: [pc.customer_name, ...cs.map((c) => c.customer_name)].filter((x): x is string => !!x) });
  }
  console.log(`property_customers ${pcs.length}・もう形あり ${has}・会話なし（外す）${noConv}・申込以降（外す）${postApply}・対象 ${targets.length}（今回 ${Math.min(lim, targets.length)}）・model ${t0.model}`);

  const run = targets.slice(0, lim);
  const results: Array<{ id: string; conv8: string; area: string; line?: string; rawCert?: string; before: unknown; updated_at: string; after: Record<string, unknown> | null; why: string }> = [];
  const usage = { calls: 0, hit: 0, miss: 0, out: 0, fail: 0 };
  let i = 0;
  const worker = async () => {
    while (i < run.length) {
      const { pc, conv, names } = run[i++];
      const area = String(pc.desired_area ?? "");
      try {
        const { data: ms, error } = await db.from("messages").select("sender, text, created_at").eq("conversation_id", conv.id).order("created_at", { ascending: true }).limit(1000);
        if (error) throw new Error(error.message);
        // 伏せる（絶対）: DeepSeek に渡る会話の文は全部ここを通す
        const masked = ((ms ?? []) as Msg[]).filter((m) => m.text).map((m) => ({ ...m, text: maskPII(String(m.text), names) }));
        // 材料は本番と同じ関数（顧客の頭20件・検索の形の材料＋希望エリアの読みの1行）
        const condLine = `顧客条件: 希望エリア=${area || "（無し）"}${pc.town_names?.length ? `・町=${pc.town_names.join("・")}` : ""}${searchModeMaterialText(pc, masked, true)}`;
        const custTexts = searchModeCustomerMsgs(masked, true).map((m) => m.text as string);
        const talk = masked.slice(-60).map((m) => `[${ref(m.created_at)}] ${m.sender === "customer" ? "お客様" : "スタッフ"}: ${String(m.text).replace(/\s+/g, " ").slice(0, 300)}`).join("\n");
        const user = maskPII(`${condLine}\n\n【会話（新しい60件・古い順）】\n${talk}`, names);
        usage.calls++;
        const { json, usage: u } = await callDeepSeek(user);
        usage.hit += u.hit; usage.miss += u.miss; usage.out += u.out;
        const raw = (json as { search_mode?: unknown } | null)?.search_mode;
        if (!raw) { results.push({ id: pc.id, conv8: conv.id.slice(0, 8), area, line: condLine, before: pc.condition_tiers, updated_at: pc.updated_at, after: null, why: "希望エリアの話なし（null）" }); continue; }
        // 受け取りは本番の recordBrainSearchMode と同じ関数（searchModeStored・読みと食い違いも残す）
        const st = searchModeStored(raw, pc, custTexts, conv.id);
        if (!st) { results.push({ id: pc.id, conv8: conv.id.slice(0, 8), area, line: condLine, before: pc.condition_tiers, updated_at: pc.updated_at, after: null, why: "形が違う" }); continue; }
        results.push({ id: pc.id, conv8: conv.id.slice(0, 8), area, line: condLine, before: pc.condition_tiers, updated_at: pc.updated_at, after: { ...st, decided_by: DECIDED_BY }, why: "決めた", rawCert: String((raw as { certainty?: unknown }).certainty ?? "") });
      } catch (e) {
        usage.fail++;
        results.push({ id: pc.id, conv8: conv.id.slice(0, 8), area, before: pc.condition_tiers, updated_at: pc.updated_at, after: null, why: `失敗: ${(e as Error).message.slice(0, 80)}` });
      }
    }
  };
  await Promise.all(Array.from({ length: conc }, worker));

  const cost = (usage.hit * PRICE.hit + usage.miss * PRICE.miss + usage.out * PRICE.out) / 1e6;
  const byMode: Record<string, number> = {};
  let needs = 0, mism = 0;
  const needList: string[] = [];
  const kindCount: Record<string, number> = {};
  for (const r of results) {
    const ak = (r.after as { area_reading?: string } | null)?.area_reading;
    if (ak) kindCount[ak] = (kindCount[ak] ?? 0) + 1;
    const am = r.after as { area_mismatch?: string; needs_check?: boolean; certainty?: string; mode?: string; place?: string | null; basis?: unknown[] } | null;
    if (am?.area_mismatch) mism++;
    if (am?.needs_check) {
      const why = r.rawCert === "high" ? ((am.basis ?? []).length ? "受け取りで下げた（材料の候補と逆）" : "受け取りで下げた（根拠なし）") : "ブレインが low";
      needList.push(`  ${r.id.slice(0, 8)}「${r.area.slice(0, 50)}」→ ${am.mode}/${am.place ?? "null"}・${why}${am.area_mismatch ? `・食い違い（${am.area_mismatch}）` : ""}
      ${(r.line ?? "").match(/希望エリアの読み.*$/)?.[0] ?? "（読みの行なし）"}`);
    }
    const a = r.after as { mode?: string; place?: string | null; needs_check?: boolean } | null;
    const k = a ? `${a.mode}${a.mode === "tiered" ? `(${a.place ?? "?"})` : ""}` : r.why.startsWith("失敗") ? "失敗" : r.why;
    byMode[k] = (byMode[k] ?? 0) + 1;
    if (a?.needs_check) needs++;
  }
  console.log("見本:");
  for (const r of results.slice(0, 15)) {
    const a = r.after as { mode?: string; place?: string | null; certainty?: string; needs_check?: boolean; basis?: Array<{ text: string }> } | null;
    console.log(`  ${r.id.slice(0, 8)}（会話 ${r.conv8}）「${r.area.slice(0, 40)}」→ ${a ? `${a.mode}/${a.place ?? "null"}/${a.certainty}/needs_check=${a.needs_check}・根拠「${(a.basis?.[0]?.text ?? "").slice(0, 30)}」` : r.why}`);
  }
  if (process.argv.includes("--list-needs")) { console.log(`要確認の全員（${needList.length}）:`); for (const x of needList) console.log(x); }
  console.log(`材料の行が入った ${results.filter((r) => /希望エリアの読み/.test(r.line ?? "")).length}／${results.filter((r) => r.line).length}`);
  console.log(`読みの種類 ${JSON.stringify(kindCount)}・食い違い ${mism}`);
  console.log(`形ごと ${JSON.stringify(byMode)}・要確認 ${needs}・呼び出し ${usage.calls}・失敗 ${usage.fail}・トークン 一致${usage.hit}/不一致${usage.miss}/出力${usage.out}・費用 $${cost.toFixed(4)}`);
  if (!apply) { console.log("（書いていない・--apply --out= で書く）"); return; }

  const plan = results.filter((r) => r.after);
  writeFileSync(arg("out")!, JSON.stringify(results.map((r) => ({ id: r.id, conv8: r.conv8, why: r.why, updated_at: r.updated_at, before: r.before, after_search_mode: r.after })), null, 1));
  let ok = 0, skipped = 0, bad = 0;
  for (const p of plan) {
    const prev = (p.before && typeof p.before === "object" ? p.before : {}) as Record<string, unknown>;
    // 数えた時と同じ行だけ: updated_at が同じ・search_mode が空（その間に本番のブレインが書いた行・条件が書き換わった行は飛ばす）
    const prevAt = (prev.search_mode as { at?: string } | undefined)?.at;
    let q = db.from("property_customers").update({ condition_tiers: { ...prev, search_mode: p.after } }).eq("id", p.id).eq("updated_at", p.updated_at);
    q = prevAt ? q.eq("condition_tiers->search_mode->>at", prevAt).eq("condition_tiers->search_mode->>decided_by", String((prev.search_mode as { decided_by?: string }).decided_by)) : q.is("condition_tiers->search_mode", null);
    const { data, error } = await q.select("id");
    if (error) { bad++; console.warn(`  ${p.id.slice(0, 8)} 書けず: ${error.message}`); continue; }
    if (!(data ?? []).length) { skipped++; console.warn(`  ${p.id.slice(0, 8)} 数えた後に変わっていたので飛ばした`); continue; }
    ok++;
  }
  console.log(`書いた ${ok}/${plan.length}・飛ばした ${skipped}・書けず ${bad}（前後は ${arg("out")}）`);
})().catch((e) => { console.error(e); process.exit(1); });
