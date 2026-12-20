// scripts/audit-picker-suggest.ts — AIX のピッカーの【おすすめ】の旧（直近20通の両側・上から順の網）と新（picker-suggest.ts）を、実際に選んだ物と比べる（LLM なし・読むだけ）
//
// 2026-12-10 作業員L2代目（54f412ce・竹内さん 14:13・統括役の頼み）:
//   aix_usage_logs の送った AIX（30日）ごとに、その時点の直近20通を読み、旧のおすすめと新のおすすめを出し、実際に選んだ物（記録がある物だけ）と比べる。
//   ・食い違い＝おすすめがあって、実際に選んだ物と違う（新は 0 を目指す）
//   ・こちらの文だけが根拠＝旧のおすすめが、お客様の今の番の言葉では出ない（こちらの文・古い発言の語で付いた）
//   ※ 新のブレインの層（customer_questions・turn_contract）は過去の番の分が DB に残っていないため、ここではお客様の言葉の層だけで数える（新は強い方にしか動かない）
// 実行: npx tsx --env-file=.env.local scripts/audit-picker-suggest.ts [--days=30] [--list]
import { createClient } from "@supabase/supabase-js";
import { latestCustomerTurnText, requestedViewingDatesFromMessages } from "../app/lib/viewing-date-request";
import { suggestViewing, suggestPropertySend, suggestEstimate, suggestApplication, suggestMgmtCheck, suggestCostOrOther, suggestKoshoParent, suggestGreeting, checkTopicsOf, type PickerMaterial } from "../app/lib/picker-suggest";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const DAYS = Number(arg("days") ?? 30);
const LIST = process.argv.includes("--list");

type Msg = { sender: string; text: string };

// ─── 旧（page.tsx 12/10 まで）をそのまま写す ───
const OLD = {
  viewing(msgs: Msg[]): string {
    const allText = msgs.map((m) => m.text).join(" ");
    const latestTurn = latestCustomerTurnText(msgs);
    if (/変更|ずら|別の日|日程.*変え/.test(latestTurn)) return "日程変更";
    if (requestedViewingDatesFromMessages(msgs).length > 0) return "内覧日指定あり";
    if (/キャンセル|予定.*合わな|都合.*悪|厳しい.*日程|日程.*厳しい/.test(latestTurn)) return "日程変更";
    if (/退去予定|退去日|退去後|退去済|退去月|月末退去/.test(allText)) return "退去予定物件";
    return "通常";
  },
  propertySend(msgs: Msg[]): string {
    const allText = msgs.map((m) => m.text).join(" ");
    if (/代替|別の物件|空室なし|空きなし|募集終了/.test(allText)) return "alternative";
    if (/条件広げ|エリア広げ|家賃.*上げ|家賃.*上限|築年数.*広げ|条件.*変更|少し広げ/.test(allText)) return "widen";
    if (/新着|新しく出た|新しいお部屋|新規募集|新しい物件|さっき出た/.test(allText)) return "new_arrival";
    return "normal";
  },
  estimate(msgs: Msg[]): string {
    const allText = msgs.map((m) => m.text).join(" ");
    return /複数|2件|3件|両方|①.*②|複数の物件|まとめて/.test(allText) ? "multi" : "single";
  },
  app(msgs: Msg[]): string {
    const t = msgs.filter((m) => m.sender === "customer").map((m) => m.text).join(" ");
    return /申込します|申し込みます|申込みます|お申込みします|決めます|決めました|申し込みたい|お願いします/.test(t) ? "confirm" : "push";
  },
  mgmt(msgs: Msg[]): string | null {
    const allText = msgs.map((m) => m.text).join(" ");
    if (/初期費用|礼金|敷金|仲介|費用/.test(allText)) return "mgmt_initial_cost";
    if (/入居日|入居可能|いつから|入居時期/.test(allText)) return "mgmt_move_in";
    if (/駐車場|パーキング|駐輪/.test(allText)) return "mgmt_parking";
    if (/ペット|飼育|犬|猫/.test(allText)) return "mgmt_pet";
    if (/退去予定|退去日|退去月|いつ退去|退去/.test(allText)) return "vacate_date";
    return null;
  },
  cost(msgs: Msg[]): string {
    return /初期費用|礼金|敷金|仲介|費用/.test(msgs.map((m) => m.text).join(" ")) ? "initial_cost" : "other";
  },
  kosho(msgs: Msg[]): string {
    const allText = msgs.map((m) => m.text).join(" ");
    if (/オーナー|大家/.test(allText)) return "owner";
    if (/代表/.test(allText)) return "daihyo";
    return "mgmt";
  },
  greeting(msgs: Msg[]): string {
    const allText = msgs.map((m) => m.text).join(" ");
    return /ありがとうございました|いかがでしたか|お申込|申込.*ご検討|内覧.*終わ|終わりました|いかがでしょう.*内覧/.test(allText) ? "after" : "before";
  },
};

type Row = { conversation_id: string; aix_type: string; created_at: string; check_pattern: string | null; app_sub_mode: string | null; picker_choices: Record<string, unknown> | null; generated_text: string | null };

/** 実際に選んだ物（記録から）。分からなければ null */
function truthOf(r: Row): { picker: string; key: string | null } | null {
  const pc = r.picker_choices ?? {};
  switch (r.aix_type) {
    case "viewing_invite": return { picker: "内覧へ", key: (pc.viewing_mode as string) ?? null };
    case "estimate_sheet": return { picker: "見積書", key: (pc.estimate_count as string) ?? null };
    case "application_push": return { picker: "申込へ", key: r.app_sub_mode ?? null };
    case "greeting_viewing": return { picker: "挨拶（内覧前後）", key: r.app_sub_mode ? r.app_sub_mode.split(":")[0] : null };
    case "property_send": return { picker: "物件ピックアップした", key: pc.new_arrival_apply === true ? "new_arrival" : null };
    case "property_check_result": {
      const cp = r.check_pattern ?? "";
      if (/^mgmt_|^vacate_date$/.test(cp)) return { picker: "管理会社に確認した", key: cp };
      // available/unavailable/exclusive は【物件確認した】（募集状況）の道で、このピッカーを通っていない＝数えない
      if (cp === "available" || cp === "unavailable" || cp === "exclusive" || !cp) return null;
      return { picker: "管理会社に確認した", key: null };
    }
  }
  return null;
}

function newOf(picker: string, m: PickerMaterial): string | null {
  switch (picker) {
    case "内覧へ": return suggestViewing(m).key;
    case "見積書": return suggestEstimate(m).key;
    case "申込へ": return suggestApplication(m).key;
    case "挨拶（内覧前後）": return suggestGreeting(m).key;
    case "物件ピックアップした": return suggestPropertySend(m).key;
    case "管理会社に確認した": return suggestMgmtCheck(m).key;
  }
  return null;
}
function oldOf(picker: string, msgs: Msg[]): string | null {
  switch (picker) {
    case "内覧へ": return OLD.viewing(msgs);
    case "見積書": return OLD.estimate(msgs);
    case "申込へ": return OLD.app(msgs);
    case "挨拶（内覧前後）": return OLD.greeting(msgs);
    case "物件ピックアップした": return OLD.propertySend(msgs);
    case "管理会社に確認した": return OLD.mgmt(msgs);
  }
  return null;
}

(async () => {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data, error } = await sb.from("aix_usage_logs")
    .select("conversation_id,aix_type,created_at,check_pattern,app_sub_mode,picker_choices,generated_text")
    .gte("created_at", since)
    .in("aix_type", ["viewing_invite", "estimate_sheet", "application_push", "greeting_viewing", "property_send", "property_check_result"])
    .order("created_at").limit(2000);
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  type T = { n: number; truthN: number; oldBadge: number; oldWrong: number; oldStaffOnly: number; newBadge: number; newWrong: number; newRight: number; oldRight: number };
  const by = new Map<string, T>();
  const lines: string[] = [];
  // 代表・オーナー・確認した親は送った記録で区別できない → 管理会社の行の会話で「旧が付けた物」と「新が付けた物」だけ数える
  const extra = { daihyoOwnerOldCost: 0, daihyoOwnerNewCost: 0, daihyoOwnerNewNone: 0, koshoOld: new Map<string, number>(), koshoNew: new Map<string, number>() };
  // 管理会社・代表・オーナー（何について）: 選んだ記録がほぼ無い → 確認の AIX を送った番で、おすすめと「お客様の今の番の問いの話題（1つに決まる時）」を比べる
  const topic = { n: 0, topicN: 0, oldBadge: 0, oldVsTopic: 0, oldNoTopic: 0, newBadge: 0, newVsTopic: 0, costOldVsTopic: 0, costNewVsTopic: 0 };
  for (const r of rows) {
    const t = truthOf(r);
    if (!t && r.aix_type !== "property_check_result") continue;
    const { data: ms } = await sb.from("messages").select("sender,text,created_at").eq("conversation_id", r.conversation_id)
      .lt("created_at", r.created_at).order("created_at", { ascending: false }).limit(20);
    const msgs: Msg[] = ((ms ?? []) as Array<{ sender: string; text: string | null }>).reverse().filter((m) => (m.text ?? "").trim()).map((m) => ({ sender: m.sender, text: m.text ?? "" }));
    const mat: PickerMaterial = { customerTurn: latestCustomerTurnText(msgs), messages: msgs };
    if (r.aix_type === "property_check_result") {
      topic.n++;
      const tp = checkTopicsOf(mat.customerTurn);
      const one = tp.length === 1 ? tp[0] : null;
      const o = OLD.mgmt(msgs);
      const nw = suggestMgmtCheck(mat).key;
      if (one) topic.topicN++;
      if (o) topic.oldBadge++;
      if (nw) topic.newBadge++;
      if (o && one && o !== one) { topic.oldVsTopic++; if (LIST) lines.push(`旧が今の問いと違う 管理会社 ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 16)} 旧=${o} 今の問い=${one}`); }
      if (o && !tp.length) topic.oldNoTopic++;
      if (nw && one && nw !== one) { topic.newVsTopic++; lines.push(`✕新が今の問いと違う 管理会社 ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 16)} 新=${nw} 今の問い=${one}`); }
      const oc = OLD.cost(msgs), ncs = suggestCostOrOther(mat).key;
      const costOne = one ? (one === "mgmt_initial_cost" ? "initial_cost" : "other") : null;
      if (costOne && oc !== costOne) topic.costOldVsTopic++;
      if (costOne && ncs && ncs !== costOne) topic.costNewVsTopic++;
      if (oc === "initial_cost") extra.daihyoOwnerOldCost++;
      if (ncs === "initial_cost") extra.daihyoOwnerNewCost++;
      if (!ncs) extra.daihyoOwnerNewNone++;
      const ko = OLD.kosho(msgs); extra.koshoOld.set(ko, (extra.koshoOld.get(ko) ?? 0) + 1);
      const kn = suggestKoshoParent(mat).key ?? "なし"; extra.koshoNew.set(kn, (extra.koshoNew.get(kn) ?? 0) + 1);
    }
    if (!t) continue;
    const o = oldOf(t.picker, msgs);
    const nw = newOf(t.picker, mat);
    // 旧が、お客様の今の番だけでも同じ物を付けたか（こちらの文・古い発言だけが根拠の印）
    const oCust = oldOf(t.picker, msgs.filter((m) => m.sender === "customer").slice(-1).length ? [{ sender: "customer", text: mat.customerTurn }] : []);
    const x = by.get(t.picker) ?? { n: 0, truthN: 0, oldBadge: 0, oldWrong: 0, oldStaffOnly: 0, newBadge: 0, newWrong: 0, newRight: 0, oldRight: 0 };
    x.n++;
    if (o) x.oldBadge++;
    if (nw) x.newBadge++;
    if (o && o !== oCust) x.oldStaffOnly++;
    if (t.key) {
      x.truthN++;
      if (o && o !== t.key) x.oldWrong++;
      if (o && o === t.key) x.oldRight++;
      if (nw && nw !== t.key) { x.newWrong++; lines.push(`✕新 ${t.picker} ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 16)} 新=${nw} 実際=${t.key} 今の番「${mat.customerTurn.replace(/\s+/g, " ").slice(0, 40)}」`); }
      if (nw && nw === t.key) x.newRight++;
      if (LIST && o && o !== t.key) lines.push(`旧の食い違い ${t.picker} ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 16)} 旧=${o} 新=${nw ?? "なし"} 実際=${t.key}`);
    }
    by.set(t.picker, x);
  }
  console.log(`AIX の送信 ${rows.length}件（${DAYS}日）`);
  console.log("ピッカー | 送信 | 実際が分かる | 旧: おすすめ・食い違い・一致・こちらの文だけが根拠 | 新: おすすめ・食い違い・一致");
  for (const [k, v] of by) console.log(`${k} | ${v.n} | ${v.truthN} | 旧 ${v.oldBadge}・✕${v.oldWrong}・○${v.oldRight}・こちらの文${v.oldStaffOnly} | 新 ${v.newBadge}・✕${v.newWrong}・○${v.newRight}`);
  console.log(`管理会社に確認した（確認の AIX ${topic.n}番・今の問いの話題が1つ ${topic.topicN}番）: 旧 おすすめ ${topic.oldBadge}・✕今の問いと違う ${topic.oldVsTopic}・今の番に話題が無いのに付けた ${topic.oldNoTopic}／新 おすすめ ${topic.newBadge}・✕今の問いと違う ${topic.newVsTopic}`);
  console.log(`代表・オーナー（同じ番・初期費用／その他）: 旧 ✕今の問いと違う ${topic.costOldVsTopic}／新 ✕今の問いと違う ${topic.costNewVsTopic}`);
  const mg = topic.n;
  console.log(`代表・オーナー（同じ ${mg} 番で）: 旧 初期費用 ${extra.daihyoOwnerOldCost}（残りは決め打ちの その他）／新 初期費用 ${extra.daihyoOwnerNewCost}・付けない ${extra.daihyoOwnerNewNone}`);
  console.log(`確認した親（同じ ${mg} 番で）: 旧 ${[...extra.koshoOld].map(([k, n]) => `${k}${n}`).join("・")}／新 ${[...extra.koshoNew].map(([k, n]) => `${k}${n}`).join("・")}`);
  for (const l of lines) console.log(l);
})();
