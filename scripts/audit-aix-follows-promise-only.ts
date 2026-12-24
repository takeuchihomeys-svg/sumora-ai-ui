// scripts/audit-aix-follows-promise-only.ts — aix-follows-contract ④ BRAIN_AIX_FOLLOWS_PROMISE_ONLY（既定 off）の当てた時の監査（LLM なし・費用 0・読むだけ）
// 2026-12-24 作業員W2（統括役の頼み・本物の外れの型E・KB be81beea・竹内さんの決め ce45f2ac）
//   見張りの番（line_watch_turns）のうち、本番のブレインが 見積書送る／物件確認した の AIX を選んだ番を、その時のブレインの記録（brain_decision_logs の digest）で
//   ④ の形（依頼は約束だけ＝tc の a が0・p が1以上／aix の欄が同じ AIX／決め方の出所が promise:* でない）に分け、約束に揃えた時の道を本物の外れの表と同じ物差し
//   （scripts/lib/realmiss-table の aiCodesOf・staffCodesOf）で比べる。揃えた後の道＝下書きの約束（あれば）・無ければその AIX を果たす約束（見積→2段:estimate・確認→2段:check）。
//   見るのは「前○→後×」（悪くなる番）が0か・竹内さんの番。件数だけで決めず、×→○ と ○→× の番は scripts の読み（会話の前後）で目で読む。
//   ※ digest の aix は ブレインの aix の欄の写し（④ の rawAix の代わり）。申込以降は見張りの物差しが外す（classifyTurn の skip）
//   12/24 0時台の数（30日）: ブレインが選んだ番 91・④ の形 32・道の一致 +8（見積4・確認4・うち本物の外れ6）・悪化0
// 実行（夜だけ・9〜22時は DB の全件読みをしない）: npx tsx --env-file=.env.local scripts/audit-aix-follows-promise-only.ts [--days=30] [--force]
import { createClient } from "@supabase/supabase-js";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { aiCodesOf, burstRouteOf, replyCodesOf, staffCodesOf, type RealmissRow, type TurnClassLite } from "./lib/realmiss-table";
import { staffActsOf } from "../app/lib/customer-sim-shadow";
import { PROMISE_ONLY_AIX } from "../app/lib/aix-follows-contract";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const hourJst = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (hourJst >= 9 && hourJst < 22 && !process.argv.includes("--force")) { console.log(`今は JST ${hourJst}時＝営業時間（9〜22時）は DB の全件読みをしない。夜に回す（どうしても要る時は --force）`); process.exit(0); }
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });

type Digest = { tc?: unknown; aix?: unknown; ds?: unknown };
/** digest の tc（"件数:r返信p約束aAIXnなし…"）から ④ の形か */
export function promiseOnlyShape(tc: unknown): "promise_only" | "has_aix" | "reply_none" | "none" {
  const m = String(tc ?? "").match(/r(\d+)p(\d+)a(\d+)n(\d+)/);
  if (!m) return "none";
  if (+m[3] > 0) return "has_aix";
  return +m[2] > 0 ? "promise_only" : "reply_none";
}
const FULFIL: Record<string, string> = { estimate_sheet: "2段:estimate", property_check_result: "2段:check" };

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data, error } = await fetchAllRowsResult<RealmissRow>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix")
    .gte("customer_turn_at", since).not("verdict", "is", null).order("id").range(f, t) as never, { label: "line_watch_turns" });
  if (error) throw new Error(error.message);
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS ??= "off"; process.env.REPLY_MATCH_AIX_SAME_TEXT ??= "off"; /* 2026-12-24 W1 午後: 2本を既定 all にした（毎日の物差し）。この台本の数え方は前のまま（env で on にした時だけ数える）＝揃えるかは持ち主の決め */ // 本番の物差しと同じ（realmiss-table-build と揃える）
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const agg = new Map<string, { n: number; t: number; ids: number[] }>();
  const add = (k: string, id: number, tk: boolean) => { const v = agg.get(k) ?? { n: 0, t: 0, ids: [] }; v.n++; if (tk) v.t++; v.ids.push(id); agg.set(k, v); };
  let seen = 0, target = 0, gain = 0, loss = 0, realGain = 0;
  for (const r of data ?? []) {
    const c = classifyTurn(r as unknown as WatchTurn, isTest) as TurnClassLite;
    if (c.skip || c.aiRoute !== "aix") continue;
    const action = String(r.brain_action ?? "").trim();
    if (!PROMISE_ONLY_AIX.test(action)) continue;
    const sr = burstRouteOf(r) ?? c.staffRoute; if (!sr) continue;
    seen++;
    const last = Date.parse(String(r.customer_last_at ?? r.customer_turn_at));
    const { data: dl } = await sb.from("brain_decision_logs").select("digest").eq("conversation_id", r.conversation_id)
      .gte("created_at", new Date(last - 120_000).toISOString()).lte("created_at", new Date(last + 3_600_000).toISOString()).order("created_at").limit(1);
    const d = ((dl ?? [])[0] as { digest?: Digest } | undefined)?.digest ?? {};
    const shape = promiseOnlyShape(d.tc);
    const sameAix = String(d.aix ?? "").trim().split(/[/（(]/)[0] === action;
    const fromPromise = /^promise:/.test(String(d.ds ?? ""));
    if (shape !== "promise_only" || !sameAix || fromPromise) { add(`当てない ${action}・${shape}${sameAix ? "" : "・aix の欄が別"}${fromPromise ? "・promise:*" : ""}`, r.id, c.writerTakeuchi); continue; }
    target++;
    const staff = staffCodesOf(r, sr);
    const before = aiCodesOf(r, c.aiRoute);
    const vd = (r.verdict_detail ?? {}) as { draft_acts?: unknown };
    const acts = Array.isArray(vd.draft_acts) ? (vd.draft_acts as unknown[]).map(String) : [...staffActsOf(String(r.draft_last ?? ""))];
    const draftCodes = replyCodesOf(acts);
    const after = draftCodes.some((x) => x.startsWith("2段:")) ? draftCodes : [FULFIL[action]];
    const hb = before.every((x) => staff.includes(x)), ha = after.every((x) => staff.includes(x));
    if (!hb && ha) { gain++; if (c.cause) realGain++; }
    if (hb && !ha) loss++;
    add(`当てる ${action} 前${hb ? "○" : "×"}→後${ha ? "○" : "×"}（後=${after.join("+")}・スタッフ=${staff.join("+") || "-"}）${c.cause ? "" : "・本番の物差しは一致"}`, r.id, c.writerTakeuchi);
  }
  console.log(`範囲 ${DAYS}日: 見積書送る／物件確認した をブレインが選んだ番 ${seen}・④ の形 ${target}`);
  console.log(`道の一致: +${gain}（うち本番の物差しで本物の外れ ${realGain}）・悪くなる ${loss}`);
  for (const [k, v] of [...agg.entries()].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`  ${k}: ${v.n}（竹内さん ${v.t}） ${v.ids.slice(0, 20).join(",")}${v.ids.length > 20 ? " …" : ""}`);
  if (loss) { console.log("✗ 悪くなる番がある＝段を上げない（目で読む）"); process.exitCode = 1; }
})();
