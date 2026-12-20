// scripts/audit-viewing-skip-apply.ts — はたけ 54f412ce（12/10 17:27 申込の取りこぼし）の型を30日で数える（読むだけ・LLM なし・夜だけ）
// 2026-12-10 作業員F（統括役の頼み・竹内さん「かなりチャンスの部分なので申込へつなげる」）
//   (i)  こちらが内覧を誘った後に、お客様が「内覧なしで進めたい・内覧は不要」と言った番 → その後の申込（deal_outcomes.applied_at・AIX application_push）の数
//        と、その番の次のこちらの一手（申込へ／どのお部屋か聞く／内覧へ戻す／他）
//   (ii) ブレインの current_property（digest.prop）が前の番にあり、間に別の物件の送付が無いのに今の番で null になった番
//        → そのうち、次のこちらの文・AIX が前の物件を前提にした数（建物の名前か号室が出る）・実例3つ
// 実行: npx tsx --env-file=.env.local scripts/audit-viewing-skip-apply.ts --days=30 [--examples=3]
//   会話 id は頭8字だけ・お客様の名前は出さない（文の抜き出しは「〇〇さん/様」を伏せる）
import { createClient } from "@supabase/supabase-js";
import { textNamesProperty, textNamesOtherProperty, sameBuilding } from "../app/lib/property-building-match";
import { carryCurrentProperty } from "../app/lib/current-property-carry";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const EXAMPLES = Number(arg("examples", "3"));
const SMALL = process.argv.includes("--small");
{
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (!SMALL && h >= 9 && h < 22) { console.error("昼（9〜22時）は重い読みをしない。--small（1日）か夜に"); process.exit(1); }
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const since = new Date(Date.now() - (SMALL ? 1 : DAYS) * 86400_000).toISOString();
const id8 = (s: string) => String(s).slice(0, 8);
const mask = (t: string) => String(t ?? "").replace(/[^\s、。！!？?]{1,12}(さん|様)/g, "〇〇$1").replace(/\s+/g, " ").slice(0, 90);

type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const NO_VIEW_RE = /内[覧見](?:なし|無し|なく|無く|せず|不要|しなくて|はしなくて|は(?:大丈夫|いい|いらない|結構|不要|しない)|いらない)|見ずに|見なくて(?:も)?(?:大丈夫|いい|OK)|内[覧見]しないで/;
export const VIEW_INVITE_RE = /内[覧見][^。\n]{0,20}(?:いかが|どう|可能|ご案内|日程|ご都合|行け|させて)|ご案内(?:可能|させて)/;
const APPLY_RE = /申込|申し込み|お申込/;
const WHICH_ROOM_RE = /どちら|どの(?:お部屋|物件|号室)|どれ(?:に|で)/;

(async () => {
  const msgs = await pageAll<Msg>((a, b) => sb.from("messages").select("conversation_id, sender, text, created_at, is_aix_generated").gte("created_at", since).order("created_at").range(a, b));
  const aix = await pageAll<{ conversation_id: string; aix_type: string | null; created_at: string; sent_at: string | null; property_names: unknown }>((a, b) =>
    sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at, sent_at, property_names").gte("created_at", since).order("created_at").range(a, b));
  const deals = await pageAll<{ conversation_id: string; applied_at: string | null }>((a, b) => sb.from("deal_outcomes").select("conversation_id, applied_at").not("applied_at", "is", null).range(a, b));
  const appliedAt = new Map<string, string[]>();
  for (const d of deals) if (d.applied_at) appliedAt.set(d.conversation_id, [...(appliedAt.get(d.conversation_id) ?? []), d.applied_at]);
  const byConv = new Map<string, Msg[]>();
  for (const m of msgs) byConv.set(m.conversation_id, [...(byConv.get(m.conversation_id) ?? []), m]);
  const aixByConv = new Map<string, typeof aix>();
  for (const x of aix) aixByConv.set(x.conversation_id, [...(aixByConv.get(x.conversation_id) ?? []), x]);
  const isCust = (m: Msg) => m.sender === "customer";

  // ---- (i) ----
  const rowsI: Array<{ conv: string; at: string; applied: boolean; next: string; text: string }> = [];
  for (const [cid, ms] of byConv) {
    let lastInviteAt = 0; let lastTurnAt = 0;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i]; const t = Date.parse(m.created_at);
      if (!isCust(m)) { if (VIEW_INVITE_RE.test(m.text ?? "")) lastInviteAt = t; continue; }
      if (!NO_VIEW_RE.test(String(m.text ?? "").normalize("NFKC"))) continue;
      if (!lastInviteAt || t - lastInviteAt > 14 * 86400_000 || t - lastTurnAt < 3600_000) continue; // 誘いの後14日以内・同じ連投は1番
      lastTurnAt = t;
      const ap = (appliedAt.get(cid) ?? []).some((x) => Date.parse(x) >= t - 3600_000)
        || (aixByConv.get(cid) ?? []).some((x) => x.aix_type === "application_push" && Date.parse(x.sent_at ?? x.created_at) >= t);
      const nextStaff = ms.slice(i + 1).find((x) => !isCust(x) && Date.parse(x.created_at) - t < 24 * 3600_000);
      const nextAix = (aixByConv.get(cid) ?? []).find((x) => Date.parse(x.sent_at ?? x.created_at) >= t && Date.parse(x.sent_at ?? x.created_at) - t < 24 * 3600_000);
      const nt = nextStaff?.text ?? "";
      const next = nextAix?.aix_type === "application_push" ? "AIX 申込" : !nextStaff && !nextAix ? "こちらの一手なし（24時間）"
        : WHICH_ROOM_RE.test(nt) ? "どのお部屋か聞く" : APPLY_RE.test(nt) ? "返信で申込へ" : /内[覧見]/.test(nt) ? "内覧へ戻す" : nextAix ? `AIX ${nextAix.aix_type}` : "他";
      rowsI.push({ conv: id8(cid), at: m.created_at, applied: ap, next, text: mask(m.text ?? "") });
    }
  }
  const convsI = new Set(rowsI.map((r) => r.conv));
  const appliedConvs = new Set(rowsI.filter((r) => r.applied).map((r) => r.conv));
  console.log(`\n(i) 内覧の誘いの後に「内覧なしで進めたい・不要」の番（${SMALL ? 1 : DAYS}日）: ${rowsI.length}番・${convsI.size}会話・その後に申込 ${appliedConvs.size}会話`);
  const byNext = new Map<string, { n: number; ap: number }>();
  for (const r of rowsI) { const e = byNext.get(r.next) ?? { n: 0, ap: 0 }; e.n++; if (r.applied) e.ap++; byNext.set(r.next, e); }
  for (const [k, v] of [...byNext].sort((a, b) => b[1].n - a[1].n)) console.log(`  次の一手 ${k}: ${v.n}番（申込 ${v.ap}）`);
  for (const r of rowsI.slice(0, 12)) console.log(`  ${r.conv} ${r.at.slice(0, 16)} 申込${r.applied ? "あり" : "なし"} 次=${r.next}「${r.text}」`);

  // ---- (ii) ----
  const logs = await pageAll<{ conversation_id: string; created_at: string; digest: Record<string, unknown> | null; suggested_action?: string | null; suggested_reply_mode?: string | null; decision_source?: string | null }>((a, b) =>
    sb.from("brain_decision_logs").select("conversation_id, created_at, digest, suggested_action, suggested_reply_mode, decision_source").gte("created_at", since).order("created_at").range(a, b));
  const logsByConv = new Map<string, typeof logs>();
  for (const l of logs) logsByConv.set(l.conversation_id, [...(logsByConv.get(l.conversation_id) ?? []), l]);
  const propOf = (d: Record<string, unknown> | null) => { const p = d?.prop; return typeof p === "string" && p.trim() && p !== "null" ? p.trim() : null; };
  const bkeyOf = (p: string) => p.normalize("NFKC").replace(/\s*\d+号室?$/, "").replace(/\s+/g, "").slice(0, 10);
  const roomOf = (p: string) => p.normalize("NFKC").match(/(\d{2,4})号/)?.[1] ?? null;
  const SEND_TYPES = new Set(["property_send", "property_recommendation", "property_pickup", "station_pickup"]);
  const rowsII: Array<{ conv: string; at: string; prev: string; assumed: boolean; carried: boolean; reread: boolean; why: string; nextAix: string; how: string; cust: string; brain: string; staff: string }> = [];
  for (const [cid, ls] of logsByConv) {
    for (let i = 1; i < ls.length; i++) {
      const prev = propOf(ls[i - 1].digest); const cur = propOf(ls[i].digest);
      if (!prev || cur) continue;
      const t0 = Date.parse(ls[i - 1].created_at), t1 = Date.parse(ls[i].created_at);
      const between = (byConv.get(cid) ?? []).filter((m) => { const t = Date.parse(m.created_at); return t > t0 && t <= t1; });
      const bk = bkeyOf(prev), room = roomOf(prev);
      const otherSent = (aixByConv.get(cid) ?? []).some((x) => SEND_TYPES.has(String(x.aix_type)) && Date.parse(x.created_at) > t0 && Date.parse(x.created_at) <= t1);
      // 12/11: 照合は property-building-match（号室だけの一致・Ⅶ/VI の取り違えを止めた）。古い照合は --old-match
      const OLD = process.argv.includes("--old-match");
      const known = [...new Set((aixByConv.get(cid) ?? []).flatMap((x) => (x.property_names ?? []) as string[]))];
      const otherNamed = !OLD ? between.some((m) => textNamesOtherProperty(m.text, prev, known.filter((n) => !sameBuilding(n, prev)))) : between.some((m) => { const tx = String(m.text ?? "").normalize("NFKC"); const rooms = [...tx.matchAll(/(\d{2,4})号室/g)].map((x) => x[1]); return rooms.some((r) => r !== room) && !tx.replace(/\s+/g, "").includes(bk); });
      if (otherSent || otherNamed) continue;
      const after = (byConv.get(cid) ?? []).filter((m) => !isCust(m) && Date.parse(m.created_at) > t1 && Date.parse(m.created_at) - t1 < 24 * 3600_000);
      const aixAfter = (aixByConv.get(cid) ?? []).filter((x) => Date.parse(x.sent_at ?? x.created_at) > t1 && Date.parse(x.sent_at ?? x.created_at) - t1 < 24 * 3600_000);
      const hitTxt = after.find((m) => { if (!OLD) return textNamesProperty(m.text, prev); const tx = String(m.text ?? "").normalize("NFKC").replace(/\s+/g, ""); return (bk.length >= 3 && tx.includes(bk)) || (!!room && tx.includes(`${room}号`)); });
      const hitAix = aixAfter.find((x) => OLD ? JSON.stringify(x.property_names ?? "").normalize("NFKC").replace(/\s+/g, "").includes(bk) : ((x.property_names ?? []) as string[]).some((n) => sameBuilding(n, prev)));
      const lastCust = [...between].reverse().find(isCust);
      // 持ち越しの当て（CURRENT_PROPERTY_CARRY を on にして読む）: 今の番のお客様の発言＝最後のこちらの文の後のお客様の発言（無ければ空）
      // 12/11 C の調べ: 間にお客様の発言が無い番の中に、同じお客様の番をブレインが読み直した番（再読み）がある。
      //   ブレイン（unrepliedTurn）と同じく「その時点の会話で、最後のこちらの文の後のお客様の発言」を今の発言にする（最後がこちらの文なら空）
      const upTo = (byConv.get(cid) ?? []).filter((m) => Date.parse(m.created_at) <= t1);
      const lastStaffIdx = upTo.map((m) => !isCust(m)).lastIndexOf(true);
      const reread = !between.some(isCust) && upTo.length > 0 && isCust(upTo[upTo.length - 1]);
      const turnCust = upTo.slice(lastStaffIdx + 1).filter(isCust).map((m) => String(m.text ?? "")).join(" ");
      const why: string[] = [];
      const carried = carryCurrentProperty(null, { prevProp: prev, prevAt: ls[i - 1].created_at, customerText: turnCust, hasImage: turnCust.startsWith("[画像]"),
        messagesNewestFirst: (byConv.get(cid) ?? []).filter((m) => Date.parse(m.created_at) <= t1).reverse() as never, aixLogs: (aixByConv.get(cid) ?? []).filter((x) => Date.parse(x.created_at) <= t1) as never, knownNames: known, why, env: { CURRENT_PROPERTY_CARRY: "on" } });
      rowsII.push({ conv: id8(cid), at: ls[i].created_at, prev, assumed: !!(hitTxt || hitAix), carried: !!carried, reread, why: why.join(",") + "|" + mask(turnCust).slice(0, 20), how: hitAix ? `AIX ${hitAix.aix_type}` : hitTxt ? "スタッフの文" : "-", cust: mask(lastCust?.text ?? ""),
        brain: `${ls[i].suggested_reply_mode ?? "-"}/${String(ls[i].suggested_action ?? "").slice(0, 60)} ds=${String(ls[i].decision_source ?? "").slice(0, 40)}`, staff: mask(String((hitTxt ?? after[0])?.text ?? "")).slice(0, 90), nextAix: aixAfter.map((x) => x.aix_type).join(",") });
    }
  }
  const asm = rowsII.filter((r) => r.assumed);
  console.log(`\n(ii) 前の番に物件・間に別の物件なし・今の番で current_property が null（${SMALL ? 1 : DAYS}日・ブレインの判断 ${logs.length}）: ${rowsII.length}番・${new Set(rowsII.map((r) => r.conv)).size}会話`);
  console.log(`  そのうち次のこちらの文・AIX（24時間）が前の物件を前提にした: ${asm.length}番（文 ${asm.filter((r) => r.how === "スタッフの文").length}・AIX ${asm.filter((r) => r.how.startsWith("AIX")).length}）`);
  console.log(`  再読みの番（間にお客様の発言が無く、同じお客様の番を読み直した）: ${rowsII.filter((r) => r.reread).length}番（前提にした ${asm.filter((r) => r.reread).length}）・今の発言はブレインと同じく最後のこちらの文の後のお客様の発言で読む`);
  console.log(`  持ち越し（CURRENT_PROPERTY_CARRY）の当て: 前提にした ${asm.length}番のうち持ち越す ${asm.filter((r) => r.carried).length}／前提にしなかった ${rowsII.length - asm.length}番のうち持ち越す ${rowsII.filter((r) => !r.assumed && r.carried).length}`);
  for (const r of rowsII.filter((x) => process.argv.includes("--carry-ex") && !x.assumed && x.carried).slice(0, EXAMPLES)) console.log(`  持ち越すが前提にしなかった ${r.conv} ${r.at.slice(0, 16)} 前=${r.prev} お客様「${r.cust.slice(0, 30)}」 次 AIX=${r.nextAix || "-"} 次の文「${r.staff.slice(0, 60)}」`);
  for (const r of asm.slice(0, EXAMPLES)) console.log(`  例 ${r.carried ? "持" : "－" + r.why} ${r.conv} ${r.at.slice(0, 16)} 前=${r.prev} 前提=${r.how} お客様「${r.cust}」` + (process.argv.includes("--detail") ? `
      ブレイン ${r.brain}
      こちら「${r.staff}」` : ""));
  if (process.argv.includes("--only-ii")) return;

  // ---- (iii) 同じ建物の別の部屋に当たって見失う型（統括役 12/10 夕）: current_property が null の番を台帳で off/on 2回読み、
  //   off は「決まらない」で on（PROPERTY_THREAD_SAME_BUILDING_FOCUS）は1部屋に決まる番を数える
  const { loadPropertyThreads } = await import("../app/lib/property-thread-server");
  const { buildPropertyThreadNote } = await import("../app/lib/property-thread");
  const KEY = "PROPERTY_THREAD_SAME_BUILDING_FOCUS"; const saved = process.env[KEY];
  const nullTurns = logs.filter((l) => !propOf(l.digest));
  const rowsIII: Array<{ conv: string; at: string; on: string }> = []; let undecided = 0;
  for (const l of nullTurns) {
    const asOf = new Date(Date.parse(l.created_at) - 1000).toISOString();
    process.env[KEY] = "off"; const s0 = await loadPropertyThreads(l.conversation_id, { asOf });
    const n0 = s0 ? buildPropertyThreadNote(s0) : "";
    if (!/決まらない/.test(n0)) continue;
    undecided++;
    process.env[KEY] = "on"; const s1 = await loadPropertyThreads(l.conversation_id, { asOf });
    const n1 = s1 ? buildPropertyThreadNote(s1) : "";
    if (!/決まらない/.test(n1) && /▶/.test(n1)) rowsIII.push({ conv: id8(l.conversation_id), at: l.created_at, on: (n1.split("\n").find((x) => x.includes("▶")) ?? "").slice(0, 90) });
  }
  if (saved === undefined) delete process.env[KEY]; else process.env[KEY] = saved;
  console.log(`\n(iii) 同じ建物の別の部屋に当たって見失う型: current_property が null の番 ${nullTurns.length}・▶ が「決まらない」${undecided}・そのうち同じ建物の絞りで1部屋に決まる ${rowsIII.length}番・${new Set(rowsIII.map((r) => r.conv)).size}会話`);
  for (const r of rowsIII.slice(0, Math.max(EXAMPLES, 5))) console.log(`  例 ${r.conv} ${r.at.slice(0, 16)} on: ${r.on}`);
})().catch((e) => { console.error(e); process.exit(1); });
