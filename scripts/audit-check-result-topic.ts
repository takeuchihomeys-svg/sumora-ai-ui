// scripts/audit-check-result-topic.ts — 型0（judge:aix_not_reply）の誘い (b) のピッカーを、結果の文で読む（CHECK_RESULT_PICK_FROM_RESULT）と今の読み（お客様の問いの語彙）で比べる（読むだけ・DB に書かない）
// 2026-12-12 作業員R2（統括役の型0・竹内さん KB 207387d6）。当ては app/lib/check-result-topic.ts・app/lib/check-result-offer.ts。
//   ① 30日の手打ちの結果（staffResultTypedNudgeOf が出る通）: 目読みの正解（GOLD・会話 id の頭8字＋分）と比べる。
//      直る＝今は誤り／無し → 新しい読みで正しい。悪くなる＝今は正しい → 新しい読みで誤り／無し。誤り＝正解に無いピッカーを先に選んでしまう。
//   ② 60日の AIX【物件確認した】の送信（aix_usage_logs・スタッフが実際に選んだ check_pattern が正解）: 送った文に当てて、別のピッカーを読む数（誤り）。
//      ①の誘いは手打ちの文に出るが、AIX の文は手打ちの結果と同じ言い方の文が多い＝読みの誤りの見張りに使う。
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-check-result-topic.ts [--days=30] [--aix-days=60] [--list] [--self-test]
import { createClient } from "@supabase/supabase-js";
import { staffResultTypedNudgeOf, checkResultSentences, type OfferMsg } from "../app/lib/check-result-offer";
import { resultTopicPickOf } from "../app/lib/check-result-topic";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);

/**
 * 目読みの正解（2026-12-12 作業員R2・30日の手打ちの結果 38通を1通ずつ読んだ）。鍵＝会話 id の頭8字＋送った時刻（UTC の分）。
 * 値＝当たりにするピッカー（複数はどれでも当たり）。"" はピッカー無しで開くのが正しい（項目に無い話題）。
 */
export const GOLD: Readonly<Record<string, ReadonlyArray<string>>> = {
  "110b3053 2026-11-12T09:44": ["unavailable"],
  "110b3053 2026-11-24T04:57": ["mgmt_initial_cost"], // 鍵交換と消毒は外せない
  "110b3053 2026-11-26T02:34": ["unavailable"],
  "110b3053 2026-11-27T02:51": ["unavailable"],
  "110b3053 2026-11-30T03:20": ["mgmt_initial_cost"], // パッケージ商品の取り外し
  "2cb0feb7 2026-11-12T06:09": ["mgmt_rent_negotiation"],
  "2cb0feb7 2026-11-21T06:30": ["vacate_date", ""], // 退去立会いの後の内覧
  "2cb0feb7 2026-11-21T06:52": ["mgmt_move_in"],
  "2cb0feb7 2026-11-21T07:19": ["vacate_date", ""],
  "2cb0feb7 2026-11-22T07:43": ["mgmt_move_in"],
  "2cb0feb7 2026-11-26T02:17": ["mgmt_equipment", "mgmt_initial_cost"], // 残置の照明を無償で
  "2cc8695b 2026-12-05T07:42": ["unavailable"],
  "3bc32fb5 2026-12-09T08:48": ["mgmt_move_in", "vacate_date"],
  "3bc32fb5 2026-12-09T09:11": ["mgmt_initial_cost"], // 鍵交換は必須
  "3d2b1f6a 2026-11-12T02:43": ["mgmt_initial_cost"], // 代表の割引
  "3d2b1f6a 2026-11-24T02:26": ["mgmt_application_status"],
  "3d2b1f6a 2026-12-03T02:14": ["mgmt_screening", "mgmt_guarantor", ""],
  "51bdf318 2026-12-04T03:19": ["mgmt_initial_cost"], // 24時間コールセンターは必須
  "51bdf318 2026-12-04T06:13": [""], // 1階のお部屋
  "54f412ce 2026-12-09T06:25": ["mgmt_initial_cost", "unavailable"], // 敷礼0の部屋は出ていない
  "58ae93f3 2026-11-16T06:55": ["unavailable"],
  "58ae93f3 2026-12-09T04:18": ["room_vacancies", "alternative"], // 1Kのみ募集中
  "5f0befb7 2026-12-01T02:19": ["unavailable"],
  "7d5c6008 2026-12-04T09:23": ["mgmt_floor_color"],
  "7ec16043 2026-11-24T04:36": ["mgmt_parking"],
  "7f73dc32 2026-11-17T02:12": ["mgmt_screening", ""],
  "851a4789 2026-12-02T06:32": ["mgmt_pet"],
  "a3cc571e 2026-12-05T02:29": ["room_vacancies"],
  "a3cc571e 2026-12-10T01:08": ["unavailable"],
  "a8dd6ec6 2026-11-20T02:26": ["mgmt_application_status"], // キャンセルの連絡がまだ
  "ac34b364 2026-11-17T08:21": ["mgmt_initial_cost"], // 害虫防除の施工費
  "ae321772 2026-12-11T08:51": ["mgmt_equipment"], // エレベーター
  "ae321772 2026-12-11T09:56": ["room_vacancies"],
  "af78236a 2026-12-09T09:13": ["unavailable"],
  "b3bae304 2026-11-21T02:49": ["mgmt_move_in"],
  "f2967621 2026-12-09T01:23": ["unavailable"],
  "fecda03f 2026-11-12T07:33": ["mgmt_rent_negotiation"],
  "fff5b6a3 2026-11-19T08:31": ["unavailable"],
};
export type Grade = "正" | "誤" | "無し";
export function grade(cp: string | null | undefined, gold: ReadonlyArray<string>): Grade {
  if (!cp) return gold.includes("") ? "正" : "無し";
  return gold.includes(cp) ? "正" : "誤";
}
/** 募集状況の仲間（物件確認した の結果の選び肢）。② はこの仲間の中の取り違え（物件あった↔物件なかった）も誤りに数える */
const VAC = new Set(["available", "unavailable", "alternative", "room_vacancies", "other_room_check", "exclusive", "mgmt_availability"]);

function selfTest() {
  let bad = 0; const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log(`✗ ${m}`); } };
  const r = (t: string) => resultTopicPickOf(t)?.checkPattern ?? null;
  ok(r("鍵交換の件管理会社に交渉させていただきましたが、鍵交換必須とのご返答でした！！") === "mgmt_initial_cost", "鍵交換");
  ok(r("害虫防除施工費 管理会社に省く事が可能か交渉させていただきましたが契約時に必須とのご返事でした!!") === "mgmt_initial_cost", "害虫");
  ok(r("管理会社に交渉させて頂きましたが、すでにお申し込みが入っており家賃の減額や礼金の減額は考えていないとのご返事でした。") === "mgmt_rent_negotiation", "家賃");
  ok(r("お送り頂きましたメゾンの募集状況確認させて頂きましたが募集に出ていないお部屋となります！！") === "unavailable", "募集なし");
  ok(r("確認させていただきましたが、現在1Kのお部屋のみ募集中となります！！") === "room_vacancies", "のみ");
  ok(r("ロイヤル募集中となります！！ 小型犬のみ飼育可能なお部屋となり現在1番手でお申込みが入っている為、2番手以降でのお申込となります！！ 🌟最大限割引しました初期費用の御見積書同封させて頂きました！") === "available", "募集中＋ペット＋見積の定型は物件あった");
  ok(r("【A 701号室】 初期費用さらに 🌟12,000円割引させて頂き 初期費用：323,000円") === null, "見積書の定型は読まない");
  ok(r("管理会社担当者に確認させていただき、ホワイト調の床もマンション内にはございます。とのことです！！") === "mgmt_floor_color", "床");
  ok(r("管理会社に確認させていただき、1階のお部屋との事です!!") === null, "1階は読まない");
  ok(r("管理会社に確認させていただきラシーヌ日本橋は1番手の方が審査承認、契約手続き中となり2番手お申込みキャンセルとのご返答でした。") === "mgmt_application_status", "申込状況");
  ok(grade(null, [""]) === "正" && grade("x", ["y"]) === "誤" && grade(null, ["y"]) === "無し", "grade");
  const nd = staffResultTypedNudgeOf([{ sender: "customer", text: "鍵交換と消毒はぬけないですか？" }], "管理会社に交渉させていただきましたがどちらもご契約時に必須のものとこご返答でした。", false, { fromResult: true });
  ok(nd?.checkPattern === null || nd?.checkPattern === "mgmt_initial_cost", `結果の文に項目の語が無い時は問いに落ちる ${JSON.stringify(nd)}`);
  console.log(bad ? `✗ ${bad}件` : "✓ 全部"); if (bad) process.exit(1);
}

type M = { conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
async function main() {
  if (flag("self-test")) return selfTest();
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const aixDays = Math.max(1, Number(arg("aix-days", "60")) || 60);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  // ① 手打ちの結果
  const from = new Date(Date.now() - days * 86400_000).toISOString();
  const rows: M[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, sender, text, created_at, is_aix_generated")
      .gte("created_at", from).order("conversation_id").order("created_at").range(off, off + 999);
    if (error) { console.log(`読めない: ${error.message}`); return; }
    rows.push(...((data ?? []) as M[]).filter((r) => !TEST_IDS.has(r.conversation_id)));
    if ((data ?? []).length < 1000) break;
  }
  const byConv = new Map<string, M[]>();
  for (const r of rows) { const a = byConv.get(r.conversation_id) ?? []; a.push(r); byConv.set(r.conversation_id, a); }
  const t = { n: 0, gold: 0, oldOk: 0, oldBad: 0, oldNone: 0, newOk: 0, newBad: 0, newNone: 0, fixed: 0, worse: 0, noGold: 0 };
  const lines: string[] = [];
  for (const ms of byConv.values()) {
    ms.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const msgs: OfferMsg[] = ms.map((m) => ({ sender: m.sender, text: m.text, rawCreatedAt: m.created_at }));
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      if (m.sender !== "staff" || !m.text || m.is_aix_generated) continue;
      const before = msgs.slice(Math.max(0, i - 12), i);
      const o = staffResultTypedNudgeOf(before, m.text, false);
      if (!o) continue;
      const nw = staffResultTypedNudgeOf(before, m.text, false, { fromResult: true });
      t.n++;
      const key = `${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 16)}`;
      const g = GOLD[key];
      if (!g) { t.noGold++; lines.push(`正解なし ${key} 今:${o.checkPattern ?? "-"} 新:${nw?.checkPattern ?? "-"}｜${(checkResultSentences(m.text)[0] ?? m.text).replace(/\s+/g, " ").slice(0, 70)}`); continue; }
      t.gold++;
      const a = grade(o.checkPattern, g), b = grade(nw?.checkPattern, g);
      if (a === "正") t.oldOk++; else if (a === "誤") t.oldBad++; else t.oldNone++;
      if (b === "正") t.newOk++; else if (b === "誤") t.newBad++; else t.newNone++;
      if (a !== "正" && b === "正") t.fixed++;
      if (a === "正" && b !== "正") t.worse++;
      lines.push(`${a}→${b} ${key} 今:${o.checkPattern ?? "-"} 新:${nw?.checkPattern ?? "-"} 正解:${g.map((x) => x || "無し").join("/")}`);
    }
  }
  console.log(`① ${days}日の手打ちの結果で誘いが出る通 ${t.n}（目読みの正解あり ${t.gold}・正解なし ${t.noGold}）`);
  console.log(`   今の読み: 正 ${t.oldOk}・誤 ${t.oldBad}・無し ${t.oldNone}`);
  console.log(`   結果の文で読む: 正 ${t.newOk}・誤 ${t.newBad}・無し ${t.newNone}  → 直る ${t.fixed}・悪くなる ${t.worse}`);
  // ② AIX の送信（スタッフが選んだピッカーが正解）
  const aFrom = new Date(Date.now() - aixDays * 86400_000).toISOString();
  const { data: au, error: ae } = await sb.from("aix_usage_logs").select("conversation_id, check_pattern, generated_text, sent_at")
    .eq("aix_type", "property_check_result").not("sent_at", "is", null).gte("sent_at", aFrom).limit(5000);
  if (ae) { console.log(`AIX の記録が読めない: ${ae.message}`); return; }
  const s2 = { n: 0, ok: 0, famOk: 0, bad: 0, none: 0 };
  const conf = new Map<string, number>();
  for (const r of (au ?? []) as Array<{ conversation_id: string; check_pattern: string | null; generated_text: string | null; sent_at: string }>) {
    if (TEST_IDS.has(r.conversation_id) || !r.check_pattern || r.check_pattern === "interior_photo" || !r.generated_text) continue;
    s2.n++;
    const p = resultTopicPickOf(r.generated_text)?.checkPattern ?? null;
    if (!p) { s2.none++; continue; }
    if (p === r.check_pattern) s2.ok++;
    else if (VAC.has(p) && VAC.has(r.check_pattern) && !(["available", "unavailable"].includes(p) && ["available", "unavailable"].includes(r.check_pattern))) s2.famOk++;
    else { s2.bad++; const k = `${r.check_pattern}←${p}`; conf.set(k, (conf.get(k) ?? 0) + 1); if (flag("list")) lines.push(`AIX誤 ${r.conversation_id.slice(0, 8)} ${r.sent_at.slice(0, 16)} 実:${r.check_pattern} 読み:${p}｜${r.generated_text.replace(/\s+/g, " ").slice(0, 90)}`); }
  }
  console.log(`② ${aixDays}日の AIX【物件確認した】の送信 ${s2.n}: 同じ ${s2.ok}・募集状況の仲間（別の部屋↔部屋の数 等）${s2.famOk}・別のピッカー ${s2.bad}・読めない ${s2.none}`);
  if (conf.size) console.log(`   別のピッカーの内訳: ${[...conf].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  if (flag("list")) for (const l of lines) console.log(l);
}
void main();
