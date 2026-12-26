// scripts/aix-registry-build.ts — AIX をデータベースで管理する表を作る（台帳 #1771・柱6・竹内さん d9c1b1f7「つくってよい（基本竹内で）」・LLM 0）
//
// 使い方（22時〜翌9時の前だけ・営業時間は全件の読みをしない）:
//   npx tsx --env-file=.env.local scripts/aix-registry-build.ts            読むだけ（行の数・赤の理由・竹内さんの番の多い行の上位を出す）
//   npx tsx --env-file=.env.local scripts/aix-registry-build.ts --write    aix_registry（ボタン×ピッカーに1行）と aix_press_whys（竹内さんの押した番に1行）に上書き・
//                                                                          quality_daily aix_registry:red（scope takeuchi）に1日1行
// 読む物（全部 fetchAllRows の .range の頁）: aix_usage_logs（全スタッフの押した記録）／conductor_turn_vectors（竹内さんの AIX の番・writer=takeuchi）／
//   brain_decision_logs（その会話の判断・選んだ判断の digest だけ後で読む）。試験の会話は isTestConversation で外す。
// 正本: ボタンの意味・境目は app/lib/aix-catalog・ブレインの知り方とおすすめと送った後の記録は app/lib/aix-map・生まれた日は app/lib/now-button。
//   表はその写しと数（毎回上書き・今回書かなかった古い行は is_current=false＝消さない）
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation } from "../app/lib/test-conversations";
import {
  AIX_REGISTRY_V, RED_CODES, RED_JA, aixRegistryWindowOk, buildPressWhys, buildRegistryRows, registryQualityRow, writeAixRegistry,
  type BrainDecision, type OwnerTurn, type RegistryWriteClient, type StaffPress,
} from "./lib/aix-registry";

const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

type Page<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
const readAll = <T,>(mk: Page<T>, label: string, max = 50_000): Promise<T[]> => fetchAllRows<T>(mk, { max, label: `aix-registry-build ${label}` });
const chunks = <T,>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const nowMs = Date.now();
  if (!aixRegistryWindowOk(nowMs)) { console.error("回さない: 営業時間（9〜22時）は全件の読みをしない。22時〜翌9時の前に回す"); process.exit(1); }
  const sb = createClient(url, key);

  // 1) 全スタッフの押した記録（参考の列）
  const staff = await readAll<StaffPress>((f, t) => sb.from("aix_usage_logs")
    .select("aix_type, check_pattern, send_mode, app_sub_mode, picker_choices, created_at, conversation_id")
    .order("created_at").order("id").range(f, t) as unknown as PromiseLike<{ data: StaffPress[] | null; error: { message: string } | null }>, "aix_usage_logs");

  // 2) 竹内さんの AIX の番（基準）。鍵はピッカーの記録の鍵・無い番はボタン（ボタンだけの行で受ける）
  type V = Omit<OwnerTurn, "key" | "sent_at"> & { k: string | null; aix_type: string | null };
  const vs = await readAll<V>((f, t) => sb.from("conductor_turn_vectors")
    .select("source_key, conversation_id, turn_at, k:aix_pickers->>key, aix_type, route_node, route_branch, route_substate, next_customer_kind, next_at, outcome_stage")
    .eq("writer", "takeuchi").in("act_kind", ["aix", "both"]).order("turn_at").order("source_key").range(f, t) as unknown as PromiseLike<{ data: V[] | null; error: { message: string } | null }>, "conductor_turn_vectors");
  const vs2 = vs.filter((v) => !isTestConversation(v.conversation_id));
  // 竹内さんの送信の時刻（source_key＝msg:<送った通の id>）。押す時に見えていた判断＝お客様の発言から送信までの間の判断
  const sentAt = new Map<string, string>();
  const msgIds = [...new Set(vs2.flatMap((v) => (v.source_key.startsWith("msg:") ? [v.source_key.slice(4)] : [])))];
  for (const ids of chunks(msgIds, 100)) {
    type M = { id: string; created_at: string };
    const ms = await readAll<M>((f, t) => sb.from("messages").select("id, created_at").in("id", ids).order("id").range(f, t) as unknown as PromiseLike<{ data: M[] | null; error: { message: string } | null }>, "messages");
    for (const m of ms) sentAt.set(`msg:${m.id}`, m.created_at);
  }
  const owner: OwnerTurn[] = vs2.map((v) => ({
    source_key: v.source_key, conversation_id: v.conversation_id, turn_at: v.turn_at, sent_at: sentAt.get(v.source_key) ?? null, key: v.k ?? v.aix_type,
    route_node: v.route_node, route_branch: v.route_branch, route_substate: v.route_substate,
    next_customer_kind: v.next_customer_kind, next_at: v.next_at, outcome_stage: v.outcome_stage,
  }));

  // 3) その会話のブレインの判断（押した番の一番古いお客様の発言の時刻から）
  const convs = [...new Set(owner.map((o) => o.conversation_id))].sort();
  const minTurn = owner.reduce((m, o) => Math.min(m, Date.parse(o.turn_at)), Infinity);
  const since = new Date(Number.isFinite(minTurn) ? minTurn : nowMs).toISOString();
  const decisionsByConv = new Map<string, BrainDecision[]>();
  let decisionN = 0;
  for (const cs of chunks(convs, 40)) {
    const ds = await readAll<BrainDecision>((f, t) => sb.from("brain_decision_logs")
      .select("id, conversation_id, created_at, suggested_action, suggested_check_pattern, decision_source")
      .in("conversation_id", cs).gte("created_at", since).order("created_at").order("id").range(f, t) as unknown as PromiseLike<{ data: BrainDecision[] | null; error: { message: string } | null }>, "brain_decision_logs");
    for (const d of ds) { const arr = decisionsByConv.get(d.conversation_id) ?? []; arr.push(d); decisionsByConv.set(d.conversation_id, arr); }
    decisionN += ds.length;
  }

  // 4) 選んだ判断の digest だけ読む（100ずつ）→ 番ごとの なぜ
  const first = buildPressWhys(owner, decisionsByConv, new Map());
  const chosen = [...new Set(first.flatMap((w) => (w.decision_id ? [w.decision_id] : [])))];
  const digestById = new Map<string, unknown>();
  for (const ids of chunks(chosen, 100)) {
    type G = { id: string; digest: unknown };
    const gs = await readAll<G>((f, t) => sb.from("brain_decision_logs").select("id, digest").in("id", ids).order("id").range(f, t) as unknown as PromiseLike<{ data: G[] | null; error: { message: string } | null }>, "digest");
    for (const g of gs) digestById.set(g.id, g.digest);
  }
  const whys = buildPressWhys(owner, decisionsByConv, digestById);

  // 5) ボタン×ピッカーの行・毎朝の1行
  const rows = buildRegistryRows({ staff, owner, whys, nowMs, isTest: (c) => isTestConversation(c) });
  const day = jstDay(nowMs);
  const q = registryQualityRow(rows, whys, day);

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "-");
  console.log(`[aix-registry] ${AIX_REGISTRY_V}・${day}・押した記録 ${staff.length}・竹内さんの AIX の番 ${owner.length}（鍵あり ${whys.length}・送信の時刻あり ${owner.filter((o) => o.sent_at).length}）・判断 ${decisionN}（会話 ${convs.length}）`);
  console.log(`  行 ${rows.length}（一覧 ${q.detail.byKind.catalog}・ボタンだけ ${q.detail.byKind.button_only}・押した記録だけ ${q.detail.byKind.extra}）・赤のある行 ${q.value}`);
  console.log(`  竹内さんの番でブレインの判断がある番 ${q.detail.whysWithDecision}/${whys.length}・ボタンが同じ ${q.detail.whysTypeHit}（${pct(q.detail.whysTypeHit, q.detail.whysWithDecision)}）・物件確認した のピッカーまで同じ ${q.detail.whysPickerHit}/${q.detail.whysPickerN}`);
  console.log(`  赤の理由: ${RED_CODES.map((c) => `${RED_JA[c]} ${q.detail.red[c]}`).join("／")}`);
  const topRows = [...rows].sort((a, b) => b.owner_n - a.owner_n || a.key.localeCompare(b.key)).slice(0, 15);
  for (const r of topRows) {
    console.log(`  - ${r.key}（${r.row_kind}）竹内 ${r.owner_n}（30日 ${r.owner_n30}）・全員 ${r.staff_n}・ブレイン ${r.brain_type_hit}/${r.brain_n}・赤 ${r.red.map((c) => RED_JA[c]).join("・") || "なし"}`);
  }

  if (!flag("write")) { console.log("  （読むだけ・--write で2つの表と quality_daily に書く）"); return; }
  const builtAt = new Date(nowMs).toISOString();
  const w = await writeAixRegistry(sb as unknown as RegistryWriteClient, rows, whys, q, builtAt);
  console.log(`[aix-registry] 書いた: aix_registry ${w.registry}・aix_press_whys ${w.whys}・quality_daily ${q.metric}（${day}・${q.scope}）`);
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
