// scripts/audit-prevaix-boundary-v2.ts — PREVAIX_BOUNDARY_V2（aix-boundary の旧3行→V2 の3行）の30日の当て（読むだけ・LLM なし・書かない）
// 2026-12-13 作業員W1（統括役の頼み・R2 の 12/12 の見直しの案）
//   本番の brain_decision_logs の番ごとに、brain-core と同じ読み（checkPromiseFlowOf・pickupPromiseFlowOf・prevAixOf・ESTIMATE_TURN_RE）で
//   旧の行（v2On=false）と V2 の行（v2On=true）を出し、行が言う向き（boundaryExpect）がスタッフのその後の AIX（actual_aix_type・無ければ「返信」）と合うかを数える。
//   行が言う向きに要る事実は会話から決まった手順で読む（近似・下に書く）:
//     roomOrigin: 21日以内にお客様が物件（URL・【物件の資料／画面／写真】・物件名）を送り、その後にこちらの物件の AIX が無い＝持ち込み／こちらの物件の AIX が後＝送った部屋
//     checkOpen: こちらの最後の確認の約束（CHECK_PROMISE_RE・手打ち）の後に 物件確認した が無い、または最後の 物件確認した の後にお客様が部屋を持ち込んだ＝まだ
//     conditionsReady: 一番新しい埋まったフォーム（analyzeSumoraForm）＋お客様の文で condition-tiers の tiersSearchReady
//     候補の数（ack_ready／ack_not_ready）: property_pickups の その時点で作られていて・まだ送っていない行
//   ⚠ スタッフの「AIX なし」は返信と数える（その番に AIX を押していない）。申込以降と YUMA などのテストの会話は外す。
// 実行: npx tsx --env-file=.env.local scripts/audit-prevaix-boundary-v2.ts [--days=30] [--list]
//   ⚠ 本番 DB の読み（会話ごとの文）＝夜だけ（22〜8時）。--anytime で外す
import { createClient } from "@supabase/supabase-js";
import { boundariesFor, boundaryExpect, prevAixOf, ESTIMATE_TURN_RE, type BoundaryFacts } from "../app/lib/aix-boundary";
import { checkPromiseFlowOf, CHECK_PROMISE_RE } from "../app/lib/check-promise-flow";
import { pickupPromiseFlowOf } from "../app/lib/pickup-promise-flow";
import { analyzeSumoraForm } from "../app/lib/condition-format";
import { buildConditionTiers, formValuesForTiers, tiersSearchReady } from "../app/lib/condition-tiers";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";
import { TEST_ONLY_CONVERSATION_IDS } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const LIST = process.argv.includes("--list");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
type Row = { conversation_id: string; created_at: string; actual_aix_type: string | null; conversation_status: string | null };
type Msg = { sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
type Aix = { aix_type: string | null; sent_at: string | null };
type Pick = { created_at: string; sent_at: string | null; expired_at: string | null };
const PROP = /^(?:property_send|property_recommendation)/;
const BROUGHT_STRICT = /https?:\/\/|物件名|^\s*\[画像\]\s*【(?:物件の資料|物件の画面|物件の写真|間取り図)[^】]{0,12}】/;
const EST_PROMISE = /(?:御|お)見積(?:書|り)?[^。！\n]{0,20}(?:お送り|作成|ご連絡)/;
const POST_APPLY_TEXT = /賃貸借契約書|印鑑(?:登録)?証明|重要事項説明|審査(?:に|が)?(?:通過|承認|通り)|契約書類|ご契約日|お申込(?:み)?(?:頂き|いただき)ありがとう/;
let skippedPost = 0;
const OLD = new Set(["estimate_vs_check_prev_none", "estimate_vs_check_prev_check", "pickup_ack_not_ready"]);
const NEW = new Set(["estimate_vs_check_v2_origin", "estimate_vs_check_v2_promise", "pickup_ack_v2_conditions"]);
const PAIR: Record<string, string> = { estimate_vs_check_prev_none: "estimate_vs_check_v2_origin", estimate_vs_check_prev_check: "estimate_vs_check_v2_promise", pickup_ack_not_ready: "pickup_ack_v2_conditions" };

(async () => {
  const jst = new Date(Date.now() + 9 * 3600_000).getUTCHours();
  if (jst >= 9 && jst < 22 && !process.argv.includes("--anytime")) { console.error("営業時間（9〜22時 JST）は流さない"); process.exit(2); }
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const rows: Row[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, actual_aix_type, conversation_status").gte("created_at", since).order("created_at").range(off, off + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[])); if ((data ?? []).length < 1000) break;
  }
  const test = new Set(TEST_ONLY_CONVERSATION_IDS);
  const use = rows.filter((r) => !test.has(r.conversation_id) && !isPostApplyStatus(r.conversation_status));
  const convs = [...new Set(use.map((r) => r.conversation_id))];
  const from = new Date(Date.now() - (DAYS + 60) * 864e5).toISOString();
  const M = new Map<string, Msg[]>(), A = new Map<string, Aix[]>(), P = new Map<string, Pick[]>();
  for (const c of convs) {
    const ms: Msg[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", c).gte("created_at", from).order("created_at").range(off, off + 999);
      ms.push(...((data ?? []) as Msg[])); if ((data ?? []).length < 1000) break;
    }
    M.set(c, ms);
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, sent_at").eq("conversation_id", c).not("sent_at", "is", null).gte("sent_at", from).limit(1000);
    A.set(c, (ax ?? []) as Aix[]);
    const { data: pk } = await sb.from("property_pickups").select("created_at, sent_at, expired_at").eq("conversation_id", c).gte("created_at", from).limit(2000);
    P.set(c, (pk ?? []) as Pick[]);
  }
  const tally: Record<string, { n: number; oldHit: number; newHit: number; newNull: number; acts: Record<string, number> }> = {};
  const diffs: string[] = [];
  for (const r of use) {
    const t = Date.parse(r.created_at);
    const ms = (M.get(r.conversation_id) ?? []).filter((m) => Date.parse(m.created_at) <= t + 1000);
    const msgs = ms.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: !!m.is_aix_generated }));
    const aix = (A.get(r.conversation_id) ?? []).filter((a) => Date.parse(String(a.sent_at)) <= t);
    const aixRows = aix.map((a) => ({ aix_type: a.aix_type, sent_at: a.sent_at, created_at: a.sent_at }));
    let k = ms.length - 1; while (k >= 0 && ms[k].sender === "customer") k--;
    const burst = ms.slice(k + 1).map((m) => String(m.text ?? "")).join("\n");
    if (!burst.trim()) continue;
    // 申込以降の会話は対象外（conversation_status が残っていない番がある＝84b560f4 の契約書類の番）。30日以内の文に契約・審査の形跡があれば外す
    if (ms.some((m) => t - Date.parse(m.created_at) <= 30 * 864e5 && POST_APPLY_TEXT.test(String(m.text ?? "")))) { skippedPost++; continue; }
    const checkScene = checkPromiseFlowOf(msgs, aixRows, t).scene;
    const pfPre = pickupPromiseFlowOf(msgs, aixRows, 0, t);
    let pickupScene: string | null = null;
    if (pfPre.promised && !pfPre.fulfilled) {
      const pend = (P.get(r.conversation_id) ?? []).filter((p) => Date.parse(p.created_at) <= t && (!p.sent_at || Date.parse(p.sent_at) > t) && (!p.expired_at || Date.parse(p.expired_at) > t)).length;
      pickupScene = pickupPromiseFlowOf(msgs, aixRows, pend, t).scene;
    }
    const prevAix = prevAixOf(aixRows, t);
    const lastEstAix = Math.max(0, ...aix.filter((a) => a.aix_type === "estimate_sheet" || a.aix_type === "property_check_result").map((a) => Date.parse(String(a.sent_at))));
    const estOpen = ms.some((m) => m.sender !== "customer" && !m.is_aix_generated && Date.parse(m.created_at) > lastEstAix && t - Date.parse(m.created_at) <= 21 * 864e5 && EST_PROMISE.test(String(m.text ?? "")));
    const ctx = { checkScene, pickupScene, customerAsked: /[?？]|ですか|ますか|でしょうか|教えて/.test(burst), prevAixOn: true, prevAix, estimateTurn: ESTIMATE_TURN_RE.test(burst) || estOpen };
    const oldIds = boundariesFor({ ...ctx, v2On: false }).map((b) => b.id).filter((id) => OLD.has(id));
    const newIds = boundariesFor({ ...ctx, v2On: true }).map((b) => b.id).filter((id) => NEW.has(id));
    if (!oldIds.length && !newIds.length) continue;
    // 事実
    const w21 = ms.filter((m) => t - Date.parse(m.created_at) <= 21 * 864e5);
    const lastBrought = Math.max(0, ...w21.filter((m) => m.sender === "customer" && BROUGHT_STRICT.test(String(m.text ?? ""))).map((m) => Date.parse(m.created_at)));
    const lastOurProp = Math.max(0, ...aix.filter((a) => PROP.test(String(a.aix_type ?? "")) && t - Date.parse(String(a.sent_at)) <= 30 * 864e5).map((a) => Date.parse(String(a.sent_at))));
    const roomOrigin: BoundaryFacts["roomOrigin"] = lastBrought && lastBrought > lastOurProp ? "brought" : lastOurProp ? "sent" : null;
    const lastCheckPromise = Math.max(0, ...ms.filter((m) => m.sender !== "customer" && !m.is_aix_generated && CHECK_PROMISE_RE.test(String(m.text ?? "")) && t - Date.parse(m.created_at) <= 21 * 864e5).map((m) => Date.parse(m.created_at)));
    // 確認がまだ＝確認の約束の後に結果を返していない、または最後の 物件確認した の後にお客様が新しく部屋を持ち込んだ（まだ確かめていない・44fd05d5）
    const lastCheckAix = Math.max(0, ...aix.filter((a) => a.aix_type === "property_check_result").map((a) => Date.parse(String(a.sent_at))));
    const checkOpen = (lastCheckPromise ? lastCheckAix <= lastCheckPromise : false) || (lastBrought > 0 && lastBrought > lastCheckAix);
    const form = [...ms].reverse().find((m) => m.sender === "customer" && analyzeSumoraForm(m.text).isFilledForm);
    const fv = form ? analyzeSumoraForm(form.text) : null;
    const tiers = buildConditionTiers({ form: fv ? formValuesForTiers({ isFilledForm: fv.isFilledForm, labelCount: Object.keys(fv.values).length, values: fv.values }) : null, texts: ms.filter((m) => m.sender === "customer" && t - Date.parse(m.created_at) <= 30 * 864e5).map((m) => String(m.text ?? "")).slice(-30) });
    const conditionsReady = tiersSearchReady(tiers).ready;
    const facts: BoundaryFacts = { roomOrigin, checkOpen, conditionsReady };
    const actual = r.actual_aix_type ?? "返信";
    for (const o of oldIds) {
      const nId = PAIR[o];
      const eo = boundaryExpect(o, facts), en = boundaryExpect(nId, facts);
      tally[o] ??= { n: 0, oldHit: 0, newHit: 0, newNull: 0, acts: {} };
      const x = tally[o]; x.n++; x.acts[actual] = (x.acts[actual] ?? 0) + 1; if (eo === actual) x.oldHit++; if (en === actual) x.newHit++; if (en == null) x.newNull++;
      if (LIST || (eo === actual) !== (en === actual)) diffs.push(`${(eo === actual) === (en === actual) ? "  " : en === actual ? "＋" : "－"} ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)} ${o} 旧→${eo} V2→${en ?? "決まらない"} 実→${actual} 事実 ${JSON.stringify(facts)}`);
    }
  }
  console.log(`PREVAIX_BOUNDARY_V2 の当て（${DAYS}日・ブレインの判断 ${rows.length}・使った ${use.length}・会話 ${convs.length}・申込以降の形跡で外した番 ${skippedPost}）`);
  console.log("行 | 当たる番 | 旧の行が合う | V2 の行が合う | V2 が決まらない");
  for (const [k, v] of Object.entries(tally)) console.log(`${k} → ${PAIR[k]} | ${v.n} | ${v.oldHit} | ${v.newHit} | ${v.newNull} | 実際: ${Object.entries(v.acts).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}`).join("・")}`);
  console.log("食い違い（＋＝V2 だけ合う・－＝旧だけ合う）:");
  console.log(diffs.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
