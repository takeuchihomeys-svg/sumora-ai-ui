// scripts/audit-aix-catalog-boundary-notes.ts — #688 AIX の一覧の境目の1行（AIX_CATALOG_BOUNDARY_NOTES）の30日の当て（読むだけ・LLM なし）
// 2026-12-12 作業員R1（統括役の頼み）
//   本番の brain_decision_logs（ブレインの判断）と actual_aix_type（スタッフがその後に押した AIX）で、境目の行が当たる番を数える。
//   ・待ち合わせ（N_MEETING）: こちらの最後の文が幅の候補日（isRangeSlotOffer）× お客様がその中の時刻・その時間帯（isPickWithinOffer）
//   ・探す約束（N_PICKUP・N_ESTIMATE）: こちらの最後の文が探す約束だけ × その前の確認（＋見積）の約束を結果の文で返した後（pickupAfterCheckResult）
//   ・物件あった＝御見積書同封（N_CHECK_RESULT）: ブレイン 見積書送る × スタッフ 物件確認した→物件あった（物差しの上では同じ御見積書）
//   直る候補＝ブレインが行の向きと違い、スタッフが行の向き。悪くなる恐れ＝ブレインがスタッフと同じで、行の向きと違う。
//   材料はブレインが自分で決める番（decision_source が llm 系）にだけ効く。決め打ち（promise:*・signal:*・rule:*）の番は別に数える。
// 実行: npx tsx --env-file=.env.local scripts/audit-aix-catalog-boundary-notes.ts [--days=30] [--list]
//   ⚠ 本番 DB の読み（会話ごとの文）＝夜だけ（22〜8時）
import { createClient } from "@supabase/supabase-js";
import { isRangeSlotOffer, isPickWithinOffer, pickupAfterCheckResult } from "../app/lib/aix-catalog-boundary-notes";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const LIST = process.argv.includes("--list");
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!);
const PROP = new Set(["property_send", "property_recommendation"]);
const isMedia = (t: string) => /^\s*\[(画像|動画|スタンプ|ファイル)\]/.test(t);
const fam = (ds: string | null | undefined) => (/^(llm|two_choice|brain)/.test(String(ds ?? "")) || !ds ? "ブレイン" : "決め打ち");

type Row = { conversation_id: string; created_at: string; suggested_action: string | null; actual_aix_type: string | null; actual_check_pattern: string | null; decision_source: string | null };
type Msg = { sender: string; text: string | null; created_at: string };

(async () => {
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const rows: Row[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, suggested_action, actual_aix_type, actual_check_pattern, decision_source").gte("created_at", since).order("created_at").range(off, off + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[])); if ((data ?? []).length < 1000) break;
  }
  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const msgsOf = new Map<string, Msg[]>();
  const from = new Date(Date.now() - (DAYS + 21) * 864e5).toISOString();
  for (const c of convs) {
    const ms: Msg[] = [];
    for (let off = 0; ; off += 1000) {
      const { data } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", c).gte("created_at", from).order("created_at").range(off, off + 999);
      ms.push(...((data ?? []) as Msg[])); if ((data ?? []).length < 1000) break;
    }
    msgsOf.set(c, ms);
  }
  const tally: Record<string, Record<string, number>> = {};
  const add = (note: string, k: string) => { tally[note] ??= {}; tally[note][k] = (tally[note][k] ?? 0) + 1; };
  const list: string[] = [];
  for (const r of rows) {
    const t = Date.parse(r.created_at);
    const ms = (msgsOf.get(r.conversation_id) ?? []).filter((m) => Date.parse(m.created_at) <= t + 1000);
    const staff = ms.filter((m) => m.sender !== "customer" && !isMedia(String(m.text ?? "")) && String(m.text ?? "").trim());
    const lastStaff = staff[staff.length - 1];
    // お客様の最後の連投（最後のこちらの文より後）
    const lastStaffMs = lastStaff ? Date.parse(lastStaff.created_at) : 0;
    const custTurn = ms.filter((m) => m.sender === "customer" && Date.parse(m.created_at) > lastStaffMs).map((m) => String(m.text ?? "")).join("\n");
    const b = r.suggested_action ?? "(返信)"; const a = r.actual_aix_type ?? "(なし)"; const f = fam(r.decision_source);
    // 待ち合わせ
    if (lastStaff && isRangeSlotOffer(lastStaff.text) && custTurn && isPickWithinOffer(custTurn)) {
      const k = a === "(なし)" ? "スタッフ AIX なし" : b !== "meeting_place" && a === "meeting_place" ? "直る候補" : b === a && a !== "meeting_place" ? "悪くなる恐れ" : b === "meeting_place" && a === "meeting_place" ? "もう合っている" : "その他";
      add("N_MEETING 待ち合わせ", `${f}:${k}`);
      // (b) VIEWING_MEETING_RANGE_PICK: 戻しの網が動いた番だけ（on なら待ち合わせ場所のまま）。直る＝スタッフ待ち合わせ・悪くなる＝スタッフ内覧調整
      if (r.decision_source === "signal:viewing_flow_meeting_too_early") add("(b) VIEWING_MEETING_RANGE_PICK", a === "meeting_place" ? "直る" : a === "viewing_invite" ? "悪くなる" : `その他(${a})`);
      if (LIST) list.push(`MEET ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)} ${f} ブレイン ${b} → 実 ${a}`);
    }
    // 確認の結果の後の探す約束
    const staff21 = staff.filter((m) => Date.parse(m.created_at) >= t - 21 * 864e5).map((m) => m.text);
    if (pickupAfterCheckResult(staff21)) {
      const along = PROP.has(a); const against = a === "estimate_sheet" || a === "property_check_result";
      const k = a === "(なし)" ? "スタッフ AIX なし" : !PROP.has(b) && along ? "直る候補" : b === a && against ? "悪くなる恐れ" : PROP.has(b) && along ? "もう合っている" : "その他";
      add("N_PICKUP/N_ESTIMATE 探す約束", `${f}:${k}`);
      // (a) PROMISE_STALE_CHECK_SKIP: 古い約束の決め打ちが動いた番だけ（on なら探す約束の AIX か、ブレインの答え）。直る＝スタッフ物件の AIX・悪くなる＝スタッフ確認／見積
      if (r.decision_source === "promise:check" || r.decision_source === "promise:estimate") add("(a) PROMISE_STALE_CHECK_SKIP", along ? "直る" : against ? "悪くなる" : `その他(${a})`);
      if (LIST) list.push(`PICK ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(5, 16)} ${f} ${r.decision_source ?? ""} ブレイン ${b} → 実 ${a}`);
    }
    // 物件あった＝御見積書同封（物差しの同じ）
    if (b === "estimate_sheet" && a === "property_check_result") add("N_CHECK_RESULT 見積書→物件確認した", `${f}:実 ${r.actual_check_pattern ?? "-"}`);
  }
  console.log(`#688 境目の1行の30日の当て（${DAYS}日・ブレインの判断 ${rows.length}・会話 ${convs.length}）`);
  for (const [k, v] of Object.entries(tally)) console.log(`■ ${k}`, v);
  if (LIST) console.log(list.join("\n"));
})();
