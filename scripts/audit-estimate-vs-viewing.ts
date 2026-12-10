// scripts/audit-estimate-vs-viewing.ts — 見積書送る か 内覧へ誘う か：過去の実送信の分かれ目と、その後の内覧・申込・成約の率（LLM なし・費用 0・本番 DB は読むだけ）
//
// 2026-12-10 作業員F（竹内さんの決め 12/10・KB P1・統括役の頼み）:
//   「見積おくるときは基本的に会話の流れでわかる 見積作ってほしいのかどうか そこ判断する力をちゃんと上げればより質が上がる
//    こんなのは過去のLINEみればどこで判断されているのかもちゃんと把握できるし理解もできる」「内覧にもっていった方が契約の確立もあがる」
//   ① 過去の実送信（申込以降は除く・テスト会話は除く）から、スタッフが AIX【見積書送る】を送った番と、物件を送った後に内覧へ誘った番
//      （AIX【内覧調整】か、AIX でない文で内覧の日程・都合を聞いた番）を集める
//   ② その手前の流れ（お客様の直近の言葉・直前に送った AIX・入居時期）を並べ、言葉の型（申込の意思／費用・見積／内覧の言葉／関心だけ）で分ける
//   ③ 結果の記録 deal_outcomes とつなぎ、案件ごとに「内覧へ進めた」と「見積書だけ」のその後の内覧実施・申込・成約の率（結果がまだの案件は数えない）
//   ④ 材料の行は aix-boundary の Boundary と同じ形（id・aix・vs・when・take・source）で --json に書く（コードの表には入れない・入れるのは統括役と L2 が決める）
//   言葉の型は決定論（scripts/lib/estimate-viewing-split.ts）。DeepSeek は使わない（使う時は maskPII を通し test_protocol_brain.md に従う）。
//   見本の文は名前・電話・メール・URL を伏せ、会話 id は頭8字だけ。
// 実行（重い読み＝夜 22時〜8時だけ）:
//   npx tsx --env-file=.env.local scripts/audit-estimate-vs-viewing.ts [--days=120] [--samples=4] [--json=scripts/.replay-out/estview-<日>.json]
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { applicationMaterialReason } from "../app/lib/test-pii-guard";
import { maskPII } from "../app/lib/pii-mask";
import { cueOf, CUE_JA, VIEW_INVITE_TEXT_RE, dealAt, afterApply, episodeOutcomes, groupRates, cueTable, boundaryRows, interestLeafOf, leafKey, cueWords, stripMaterial, l2LeafOf, l2LeafKey, type InterestLeaf, type SplitEvent, type SplitAction, type DealLite, type CueType } from "./lib/estimate-viewing-split";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Math.max(7, Math.min(365, Number(arg("days", "120")) || 120));
const SAMPLES = Math.max(0, Number(arg("samples", "4")) || 0);
const JSON_OUT = arg("json", `scripts/.replay-out/estview-${new Date().toISOString().slice(0, 10)}.json`);
const H = 3_600_000, DAY = 24 * H;
const PROPERTY_AIX = /^(?:property_send|property_recommendation|property_check_result|new_arrival)/;

type Msg = { id: string; conversation_id: string; sender: string; created_at: string; text: string | null; is_aix_generated: boolean | null; staff_writer: string | null };
type Press = { conversation_id: string; aix_type: string; created_at: string };
type Deal = DealLite & { conversation_id: string; property_sent_at?: string | null };

function jstHour(): number { return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hourCycle: "h23" }).format(new Date())); }

async function readAll<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await q(f, f + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}
const ms = (s: string | null | undefined) => Date.parse(String(s ?? ""));
const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : "－");

(async () => {
  const h = jstHour();
  if (h >= 8 && h < 22 && !process.argv.includes("--allow-day")) { console.log(`重い読みは夜（22時〜8時）だけ。今 JST ${h}時。`); process.exit(2); }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const nowMs = Date.now(), sinceMs = nowMs - DAYS * DAY, since = new Date(sinceMs).toISOString();

  // ① 押した AIX（見積書送る・内覧調整・物件を送った AIX）
  const presses = await readAll<Press>((f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at").gte("created_at", new Date(sinceMs - 30 * DAY).toISOString()).not("aix_type", "is", null).not("conversation_id", "is", null).order("created_at").range(f, t));
  const pressBy = new Map<string, Press[]>();
  for (const p of presses) pressBy.set(p.conversation_id, [...(pressBy.get(p.conversation_id) ?? []), p]);
  // ② 文（お客様の言葉・こちらの内覧の誘いの文）
  const msgs = await readAll<Msg>((f, t) => sb.from("messages").select("id, conversation_id, sender, created_at, text, is_aix_generated, staff_writer").gte("created_at", new Date(sinceMs - 3 * DAY).toISOString()).order("created_at").order("id").range(f, t));
  const msgBy = new Map<string, Msg[]>();
  for (const m of msgs) msgBy.set(m.conversation_id, [...(msgBy.get(m.conversation_id) ?? []), m]);

  // 候補の番
  type Raw = { conv: string; atMs: number; action: SplitAction; via: "aix" | "text" };
  const raws: Raw[] = [];
  for (const p of presses) {
    const at = ms(p.created_at); if (!(at >= sinceMs)) continue;
    if (p.aix_type === "estimate_sheet") raws.push({ conv: p.conversation_id, atMs: at, action: "estimate", via: "aix" });
    else if (p.aix_type === "viewing_invite") raws.push({ conv: p.conversation_id, atMs: at, action: "viewing", via: "aix" });
  }
  for (const [conv, mm] of msgBy) for (const m of mm) {
    const at = ms(m.created_at);
    if (!(at >= sinceMs) || m.sender === "customer" || m.is_aix_generated || !VIEW_INVITE_TEXT_RE.test(m.text ?? "")) continue;
    if ((pressBy.get(conv) ?? []).some((p) => p.aix_type === "viewing_invite" && Math.abs(ms(p.created_at) - at) < 30 * 60_000)) continue; // AIX の誘いと同じ番
    raws.push({ conv, atMs: at, action: "viewing", via: "text" });
  }
  const convs = [...new Set(raws.map((r) => r.conv))].filter((c) => !isTestConversation(c));

  // 結果の記録・入居時期・名前（伏せる用）
  const deals: Deal[] = [];
  for (let i = 0; i < convs.length; i += 200) {
    const { data, error } = await sb.from("deal_outcomes").select("conversation_id, episode_no, started_at, ended_at, property_sent_at, viewing_held_at, applied_at, won_at, result, result_certainty").in("conversation_id", convs.slice(i, i + 200));
    if (error) throw new Error(error.message);
    deals.push(...((data ?? []) as Deal[]));
  }
  const dealsBy = new Map<string, Deal[]>();
  for (const d of deals) dealsBy.set(d.conversation_id, [...(dealsBy.get(d.conversation_id) ?? []), d]);
  const moveIn = new Map<string, string>(); const names: string[] = [];
  for (let i = 0; i < convs.length; i += 200) {
    const { data } = await sb.from("conversations").select("id, customer_name, property_customer_id").in("id", convs.slice(i, i + 200));
    const rows = (data ?? []) as Array<{ id: string; customer_name: string | null; property_customer_id: string | null }>;
    for (const r of rows) if ((r.customer_name ?? "").trim().length >= 2) names.push(r.customer_name!.trim());
    const pcs = [...new Set(rows.map((r) => r.property_customer_id).filter((x): x is string => !!x))];
    const { data: pcRows } = pcs.length ? await sb.from("property_customers").select("id, move_in_time").in("id", pcs) : { data: [] };
    const mv = new Map(((pcRows ?? []) as Array<{ id: string; move_in_time: string | null }>).map((p) => [p.id, (p.move_in_time ?? "").trim()]));
    for (const r of rows) if (r.property_customer_id && mv.get(r.property_customer_id)) moveIn.set(r.id, mv.get(r.property_customer_id)!);
  }
  const mask = (s: string) => maskPII(String(s ?? ""), names).replace(/https?:\/\/\S+/g, "〈URL〉").replace(/\s+/g, " ").trim();

  // 番ごとの手前の流れ
  const skip: Record<string, number> = {}; const sk = (k: string) => { skip[k] = (skip[k] ?? 0) + 1; };
  type Ev = SplitEvent & { cust: string; prevAix: string; prevAt: number | null; moveIn: string; leaf: InterestLeaf; words: string[]; l2: ReturnType<typeof l2LeafOf>; writer: string | null };
  const events: Ev[] = [];
  const seen = new Map<string, number>();
  for (const r of raws.sort((a, b) => a.atMs - b.atMs)) {
    if (isTestConversation(r.conv)) { sk("テスト会話"); continue; }
    const ds = dealsBy.get(r.conv) ?? [];
    const d = dealAt(ds, r.atMs);
    if (afterApply(d, r.atMs)) { sk("申込以降"); continue; }
    const ps = (pressBy.get(r.conv) ?? []).filter((p) => ms(p.created_at) < r.atMs - 1000);
    const sentProperty = ps.some((p) => PROPERTY_AIX.test(p.aix_type)) || (Number.isFinite(ms(d?.property_sent_at)) && ms(d?.property_sent_at) <= r.atMs);
    if (!sentProperty) { sk("物件を送る前"); continue; }
    const k = `${r.conv}|${r.action}`; const last = seen.get(k);
    if (last != null && r.atMs - last < 6 * H) { sk("同じ手の重ね（6時間以内）"); continue; }
    seen.set(k, r.atMs);
    // お客様の直近の言葉: 番の前の最後のこちらの文より後のお客様の通（72時間以内・最大5通）。無ければ72時間以内の最後のお客様の通
    const mm = (msgBy.get(r.conv) ?? []).filter((m) => ms(m.created_at) <= r.atMs && ms(m.created_at) >= r.atMs - 72 * H);
    let i = mm.length - 1; while (i >= 0 && mm[i].sender !== "customer") i--;
    const burst: Msg[] = []; while (i >= 0 && mm[i].sender === "customer" && burst.length < 5) { burst.unshift(mm[i]); i--; }
    const custRaw = burst.map((m) => m.text ?? "").join(" ／ ");
    if (!custRaw.trim()) { sk("お客様の言葉が72時間内に無い"); continue; }
    if (applicationMaterialReason(custRaw)) { sk("申込の書類・個人の値"); continue; }
    // 資料の字（保証会社名・初期費用の欄）は言葉の型に数えない（L2 と同じ線）
    const c = cueOf(stripMaterial(custRaw));
    const near = mm.map((m) => m.text ?? "").join(" ");
    // 書き手: 番の前後2分のこちらの文の staff_writer（AIX の文も含む）
    const wm = (msgBy.get(r.conv) ?? []).find((m) => m.sender !== "customer" && Math.abs(ms(m.created_at) - r.atMs) <= 2 * 60_000 && m.staff_writer);
    const prev = ps.length ? ps[ps.length - 1].aix_type : "なし";
    events.push({ conv: r.conv, atMs: r.atMs, action: r.action, via: r.via, cue: c.cue, hits: c.hits, episode: d?.episode_no ?? null, cust: custRaw, prevAix: prev, prevAt: ps.length ? ms(ps[ps.length - 1].created_at) : null, moveIn: moveIn.get(r.conv) ?? "", leaf: interestLeafOf(stripMaterial(custRaw), moveIn.get(r.conv) ?? ""), words: cueWords(stripMaterial(custRaw)), l2: l2LeafOf(custRaw, near), writer: wm?.staff_writer ?? null });
  }

  console.log(`見積書送る か 内覧へ誘う か（本番の実送信・${DAYS}日・申込以降とテスト会話を除く・物件を送った後の番だけ）`);
  console.log(`番 ${events.length}（見積書送る ${events.filter((e) => e.action === "estimate").length}・内覧へ誘う ${events.filter((e) => e.action === "viewing").length}（AIX ${events.filter((e) => e.action === "viewing" && e.via === "aix").length}・文 ${events.filter((e) => e.action === "viewing" && e.via === "text").length}））`);
  console.log(`除いた: ${Object.entries(skip).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);

  // ② 分かれ目: お客様の言葉の型 × 手
  const table = cueTable(events);
  console.log("\n■ お客様の直近の言葉の型 × スタッフの手");
  for (const t of table) console.log(`  ${CUE_JA[t.cue].padEnd(30)} ${String(t.n).padStart(4)}番  見積書 ${t.estimate}（${pct(t.estimate, t.n)}）・内覧 ${t.viewing}（${pct(t.viewing, t.n)}）`);
  const cross = (label: string, keyOf: (e: Ev) => string) => {
    const m = new Map<string, { n: number; est: number }>();
    for (const e of events) { const k = keyOf(e); const v = m.get(k) ?? { n: 0, est: 0 }; v.n++; if (e.action === "estimate") v.est++; m.set(k, v); }
    console.log(`\n■ ${label} × スタッフの手`);
    for (const [k, v] of [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12)) console.log(`  ${k.padEnd(30)} ${String(v.n).padStart(4)}番  見積書 ${pct(v.est, v.n)}・内覧 ${pct(v.n - v.est, v.n)}`);
  };
  cross("当たった型の組（複数）", (e) => e.hits.join("+") || "無し");
  cross("直前に送った AIX", (e) => e.prevAix);
  cross("入居時期（今の顧客の行）", (e) => e.moveIn ? e.moveIn.slice(0, 14) : "（空）");
  cross("型 × 直前の AIX", (e) => `${e.cue}｜${e.prevAix}`);
  // 2026-12-10 統括役: L2 の地図の「関心」の葉（示し方×費用の気配×申込の意思×内覧できるか×入居時期）ごとに数える
  cross("関心の葉（示し方｜費用｜申込｜内覧｜入居）", (e) => leafKey(e.leaf));
  cross("L2 の葉（show|cost|apply|view）", (e) => l2LeafKey(e.l2));
  cross("L2 の軸: show", (e) => e.l2.show);
  cross("L2 の軸: view", (e) => e.l2.view);
  cross("書き手", (e) => e.writer ?? "（不明）");
  cross("葉の軸: 示し方", (e) => e.leaf.show);
  cross("葉の軸: 内覧できるか", (e) => e.leaf.viewable);
  cross("葉の軸: 入居時期", (e) => e.leaf.moveIn);

  // 見本（伏せて・頭8字）
  if (SAMPLES) {
    console.log("\n■ 見本（型 × 手ごと・伏せた文）");
    for (const cue of ["apply", "cost", "view", "interest", "other"] as CueType[]) for (const a of ["estimate", "viewing"] as SplitAction[]) {
      const es = events.filter((e) => e.cue === cue && e.action === a).slice(-SAMPLES);
      if (!es.length) continue;
      console.log(`  [${cue}→${a === "estimate" ? "見積書" : "内覧"}]`);
      for (const e of es) console.log(`    ${e.conv.slice(0, 8)} ${new Date(e.atMs).toISOString().slice(0, 10)} 前AIX=${e.prevAix} 「${Array.from(mask(e.cust)).slice(0, 90).join("")}」`);
    }
  }

  // ③ その後（案件ごと）
  const dealOf = (conv: string, ep: number | null) => (dealsBy.get(conv) ?? []).find((d) => (d.episode_no ?? null) === ep) ?? null;
  const eps = episodeOutcomes(events, dealOf, nowMs);
  const rates = groupRates(eps);
  console.log("\n■ 案件ごとのその後（内覧へ進めた＝申込の前に内覧の誘いがあった／見積書だけ＝見積書送るはあるが内覧の誘いは無い・結果がまだの案件は数えない）");
  for (const r of rates) console.log(`  ${(r.group === "viewing" ? "内覧へ進めた" : "見積書だけ").padEnd(10)} ${String(r.n).padStart(4)}案件  内覧実施 ${r.viewed}（${pct(r.viewed, r.n)}）・申込 ${r.applied}（${pct(r.applied, r.n)}）・成約 ${r.won}（${pct(r.won, r.n)}）  打ち切り ${r.censored}`);
  // 同じ型の中での比べ（関心だけ・費用の言葉の番から始まった案件）
  for (const cue of ["interest", "cost"] as CueType[]) {
    const firstCue = new Map<string, CueType>();
    for (const e of [...events].sort((a, b) => a.atMs - b.atMs)) { const k = `${e.conv}|${e.episode ?? "-"}`; if (!firstCue.has(k)) firstCue.set(k, e.cue); }
    const sub = groupRates(eps.filter((e) => firstCue.get(e.key) === cue));
    console.log(`  └ 最初の番が「${CUE_JA[cue]}」の案件だけ: ${sub.map((r) => `${r.group === "viewing" ? "内覧へ" : "見積書だけ"} ${r.n}案件・申込 ${pct(r.applied, r.n)}・成約 ${pct(r.won, r.n)}`).join("／")}`);
  }
  console.log("  ※ 相関であって因果ではない（内覧へ誘える案件はもともと温度が高い偏りがある）。申込到達が決め 10/08 の物差し・成約は確定だけ（推定の成約は数えない）で参考");

  // ④ 材料の行（Boundary と同じ形）
  const rows = boundaryRows(table, DAYS);
  console.log(`\n■ 材料の行（7割以上・5番以上で決まる型だけ・${rows.length}行）`);
  for (const r of rows) console.log(`  ${r.id}: ${r.when} → ${r.take}（${r.source}）`);
  if (JSON_OUT) {
    mkdirSync(dirname(JSON_OUT), { recursive: true });
    // 番ごとの行（L2 から受けたい形: conv8・at・直前の送った物・お客様の言葉の費用・見積・申込の語・スタッフの一手・その後の内覧・申込）＋関心の葉
    const epOf = new Map(eps.map((e) => [e.key, e] as const));
    const turns = events.map((e) => { const o = epOf.get(`${e.conv}|${e.episode ?? "-"}`); return { conv8: e.conv.slice(0, 8), at: new Date(e.atMs).toISOString(),
        // L2 の形
        before_sent: { type: e.prevAix, at: e.prevAt != null ? new Date(e.prevAt).toISOString() : null }, cust_words: Array.from(mask(e.cust)).slice(0, 30).join(""),
        cost_word: e.l2.cost_word, estimate_word: e.l2.estimate_word, apply_word: e.l2.apply_word, resend: e.l2.resend,
        staff_move: e.action === "estimate" ? "estimate_sheet" : e.via === "aix" ? "viewing_invite" : "reply_viewing", writer: e.writer,
        later: o ? { viewed: o.viewed, applied: o.applied } : null, l2_leaf: { show: e.l2.show, cost: e.l2.cost, apply: e.l2.apply, view: e.l2.view }, l2_leaf_key: l2LeafKey(e.l2),
        // F の欄（前からの物）
        prev_sent: e.prevAix, cue_words: e.words, cue: e.cue, staff_action: e.action === "estimate" ? "AIX【見積書送る】" : e.via === "aix" ? "AIX【内覧調整】" : "内覧の日程を聞く文", after: o ? { viewed: o.viewed, applied: o.applied, won: o.won, censored: o.censored } : null, leaf: e.leaf, leaf_key: leafKey(e.leaf) }; });
    const leafCounts: Record<string, { n: number; estimate: number; viewing: number }> = {};
    for (const e of events) { const k = leafKey(e.leaf); const v = (leafCounts[k] ??= { n: 0, estimate: 0, viewing: 0 }); v.n++; v[e.action]++; }
    const l2LeafCounts: Record<string, { n: number; estimate: number; viewing: number }> = {};
    for (const e of events) { const k = l2LeafKey(e.l2); const v = (l2LeafCounts[k] ??= { n: 0, estimate: 0, viewing: 0 }); v.n++; v[e.action]++; }
    writeFileSync(JSON_OUT, JSON.stringify({ builtAt: new Date().toISOString(), days: DAYS, n: events.length, skip, table, rates, boundaries: rows, leafCounts, l2LeafCounts, turns }, null, 1));
    console.log(`書いた: ${JSON_OUT}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
