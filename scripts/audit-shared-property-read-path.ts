// scripts/audit-shared-property-read-path.ts — AIX【物件確認した】の物件名が、お客様の持ち込み（URL・画像）のどの読みの道で読めたか・どこで落ちたかを数える（台帳 #1671・読むだけ・LLM 0・DB に書かない）
//
// 2026-12-25 作業員W1（統括役 12/24 23時半「#1662 の直し 1〜3 の後。直す前に読みの道を調べる（推測で直さない）」・竹内さんの決め d2ea9e87）:
//   道と型の決め方は scripts/lib/shared-property-read-path.ts（純関数・試験あり）。読む物（N 日・試験の会話は除く）:
//     ① 送った AIX【物件確認した】（aix_usage_logs・aix_type=property_check_result）: 会話・時刻・送った物件名（正＝スタッフが送った欄の値）
//     ② その会話のお客様の通（messages・送信の窓＝前の物件確認した の後〜送信・14日まで）: 道を決めるためだけに読む（文は出さない・残さない）
//     ③ 受け取った時のページの読み（customer_portal_reads・その会話の行）: URL・通の id・物件名・読めたか
//   出す物: 窓の持ち込みの道の数・送った物件名がどの道で読めたか（型の数）・台帳に無い通の内訳（#1662 の「URL・画像だけ 17」の数え直し）・
//     つなげば入る見込み（ページの読み・画像の名前の線・先入れの線）。物件名・お客様の文は出さない（会話は頭8字・行は頭8字だけ）
// 実行（夜 22〜8時だけ・--force-day は統括役の OK の時だけ）:
//   npx tsx --env-file=.env.local scripts/audit-shared-property-read-path.ts [--days=30] [--json=<file>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { sharedReadsOf, sendKindOf, windowShares, READ_PATHS, READ_PATH_JA, SEND_KINDS, SEND_KIND_JA, type ReadPath, type SendKind, type ShareMsg, type PortalRead } from "./lib/shared-property-read-path";

const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? "").split("=").slice(1).join("=");
const has = (k: string) => process.argv.includes(`--${k}`);
const DAYS = Number(arg("days") || 30) || 30, JSON_OUT = arg("json");
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const notTest = (c: string | null | undefined) => !!c && !isTestConversation(c) && !isNoLineTestConversation(c);
const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "—");
const D = 86_400_000, MSG_WINDOW_DAYS = 14;

type SendDb = { id: string; conversation_id: string; created_at: string; sent_at: string | null; property_names: string[] | null };
type MsgDb = { id: string | number; sender: string | null; text: string | null; created_at: string };
type PortalDb = { conversation_id: string; url: string; message_id: string | null; property_name: string | null; status: string | null };

async function main() {
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (h >= 8 && h < 22 && !has("force-day")) return fail(`昼（JST ${h}時）は読まない（夜 22〜8時・--force-day は統括役の OK の時だけ）`);
  const t0 = Date.now();
  let reads = 0;
  const since = new Date(Date.now() - DAYS * D).toISOString(), prevSince = new Date(Date.now() - (DAYS + MSG_WINDOW_DAYS) * D).toISOString();
  // ① 送った 物件確認した（前の確認を知るため 14日前から）
  const { data: sData, error: se } = await fetchAllRowsResult<SendDb>((f, t) => (reads++, sb.from("aix_usage_logs").select("id, conversation_id, created_at, sent_at, property_names")
    .eq("aix_type", "property_check_result").gte("created_at", prevSince).order("created_at").order("id").range(f, t)), { max: 20_000, label: "aix_usage_logs（物件確認した）" });
  if (se || !sData) return fail(`aix_usage_logs: ${se?.message}`);
  const allSends = sData.filter((r) => notTest(r.conversation_id)).map((r) => ({ ...r, at: r.sent_at ?? r.created_at }));
  const sends = allSends.filter((r) => r.at >= since);
  const convs = [...new Set(sends.map((s) => s.conversation_id))];
  // ② お客様の通（会話ごとに 窓の始め〜一番遅い送信 の1回の読み）
  const msgsOf = new Map<string, ShareMsg[]>();
  for (const c of convs) {
    const cs = sends.filter((s) => s.conversation_id === c);
    const from = new Date(Math.min(...cs.map((s) => Date.parse(s.at))) - MSG_WINDOW_DAYS * D).toISOString(), to = cs.map((s) => s.at).sort().slice(-1)[0];
    const { data, error } = await fetchAllRowsResult<MsgDb>((f, t) => (reads++, sb.from("messages").select("id, sender, text, created_at")
      .eq("conversation_id", c).eq("sender", "customer").gte("created_at", from).lte("created_at", to).order("created_at").order("id").range(f, t)), { max: 5_000, label: "messages（お客様の通）" });
    if (error || !data) return fail(`messages: ${error?.message}`);
    msgsOf.set(c, data.map((m) => ({ id: String(m.id), sender: m.sender, text: m.text, created_at: m.created_at })));
  }
  // ③ ページの読み
  const portalOf = new Map<string, PortalRead[]>();
  for (let i = 0; i < convs.length; i += 100) {
    const chunk = convs.slice(i, i + 100);
    const { data, error } = await fetchAllRowsResult<PortalDb>((f, t) => (reads++, sb.from("customer_portal_reads").select("conversation_id, url, message_id, property_name, status")
      .in("conversation_id", chunk).order("conversation_id").order("url").range(f, t)), { max: 5_000, label: "customer_portal_reads" });
    if (error || !data) return fail(`customer_portal_reads: ${error?.message}`);
    for (const p of data) portalOf.set(p.conversation_id, [...(portalOf.get(p.conversation_id) ?? []), { url: p.url, message_id: p.message_id, property_name: p.property_name, status: p.status }]);
  }

  // 送信ごとに: 送信より前の通だけで道を決め（持ち込みの後の名前も送信より前だけ）、台帳の先入れと同じ窓で型を決める
  const kinds = new Map<SendKind, number>(), paths = new Map<ReadPath, number>();
  let shareN = 0, suumoWithRow = 0, suumoWithName = 0, sendsWithShare = 0;
  const rows: Array<Record<string, unknown>> = [];
  for (const s of sends) {
    const prev = allSends.filter((x) => x.conversation_id === s.conversation_id && Date.parse(x.at) < Date.parse(s.at)).map((x) => x.at).sort().slice(-1)[0] ?? null;
    const msgs = (msgsOf.get(s.conversation_id) ?? []).filter((m) => Date.parse(m.created_at) <= Date.parse(s.at));
    const win = windowShares(sharedReadsOf(msgs, portalOf.get(s.conversation_id) ?? []), s.at, prev);
    const kind = sendKindOf(s.property_names ?? [], win);
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    if (win.length) sendsWithShare++;
    for (const w of win) {
      shareN++;
      paths.set(w.path, (paths.get(w.path) ?? 0) + 1);
      if (w.path === "suumo_url_bare" && w.portalRows) suumoWithRow++;
      if (w.path === "suumo_url_bare" && w.portalNames.length) suumoWithName++;
    }
    rows.push({ id8: String(s.id).slice(0, 8), conv8: s.conversation_id.slice(0, 8), at: s.at, kind, paths: win.map((w) => w.path), portalRows: win.reduce((a, w) => a + w.portalRows, 0), portalNamed: win.some((w) => w.portalNames.length > 0), afterNamed: win.some((w) => w.afterNames.length > 0) });
  }

  const sec = Math.round((Date.now() - t0) / 1000);
  console.log(`物件確認した（直近 ${DAYS}日・試験の会話を除く）${sends.length}通・会話 ${convs.length}・窓にお客様の持ち込みがある通 ${sendsWithShare}（LLM 0・読み ${reads}回・${sec}秒）`);
  console.log(`■ 窓の持ち込みの道（持ち込み ${shareN}通）`);
  for (const p of READ_PATHS) if (paths.get(p)) console.log(`  ${String(paths.get(p)).padStart(4)} ${READ_PATH_JA[p]}${p === "suumo_url_bare" ? `（ページの読みの行あり ${suumoWithRow}・名前あり ${suumoWithName}）` : ""}`);
  console.log(`■ 送った物件名がどの道で読めたか（${sends.length}通・上から決める）`);
  for (const k of SEND_KINDS) if (kinds.get(k)) console.log(`  ${String(kinds.get(k)).padStart(4)}（${pct(kinds.get(k)!, sends.length)}） ${SEND_KIND_JA[k]}`);
  const notInLedger: SendKind[] = ["clean_dropped", "portal_fixable", "dropped_fixable", "suumo_unread", "other_url", "nameless_image", "untranscribed"];
  const nl = notInLedger.reduce((a, k) => a + (kinds.get(k) ?? 0), 0);
  console.log(`■ 持ち込みがあるのに台帳の先入れに送った物件が無い通 ${nl}（#1662 の「URL・画像だけ 17」の数え直し）: ${notInLedger.filter((k) => kinds.get(k)).map((k) => `${k} ${kinds.get(k)}`).join("・") || "なし"}`);
  console.log(`■ つなげば入る見込み: ページの読み（customer_portal_reads）を台帳に → ${kinds.get("portal_fixable") ?? 0}通／画像の名前の線 → ${kinds.get("dropped_fixable") ?? 0}通／先入れの線 → ${kinds.get("clean_dropped") ?? 0}通（新しく外れる通は直しの後に同じ台本で数える）`);
  const sum = [...kinds.values()].reduce((a, b) => a + b, 0);
  const bad = sum !== sends.length ? [`型の和 ${sum} が通の数 ${sends.length} と違う`] : [];
  if (suumoWithName > suumoWithRow) bad.push(`名前ありのページの読み ${suumoWithName} が行あり ${suumoWithRow} を超える`);
  console.log(bad.length ? `点検の問題: ${bad.join("／")}` : "点検: 問題なし（型の和＝通の数・名前ありの読み ≤ 行ありの読み）");
  if (JSON_OUT) { writeFileSync(JSON_OUT, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "")); console.log(`通ごとの型 ${rows.length}行 → ${JSON_OUT}`); }
  if (bad.length) process.exit(1);
}
main().catch((e) => { console.error(`止めた: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300)); process.exit(1); });
