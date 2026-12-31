// scripts/audit-opener-adders.ts — 下書きが「かしこまりました」等で始まり、スタッフの送った文は使っていない番を、決まり（O 行）ごとに数える（夜だけ・読むだけ・LLM なし）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 19:00「変な部分でかしこまりました等入るばあいもある そこも恐らく古いルールが原因となる」）。
//   台帳は scripts/lib/opener-adders.ts（O01〜O34・W 行と同じ形・既存の決定 bb5c8797／155566ff／18c6ef71／7c3a63fa との食い違いの印）。
//   送った例（ai_reply_examples）の reply_context_snapshot を読む:
//     数える番＝下書き（ai_draft）の挨拶・名前の行の後の1行目が かしこまりました／承知しました／承りました で始まり、送った文（sent_reply）の頭3行に無い番
//     どこで入ったか: 生成の素の文（postprocess.rawGen[0]）が既に かしこまりました＝生成の前の決まり（greeting.openerReason の枝・方向の型・往復の型）／
//       素の文に無く下書きにある＝出口（O29 承知の置き換え・O30 enforceOpener・O31 その他）
//   書き手（竹内さん／他のスタッフ）は送った例に列が無いので分けない（全体）。
// 書く（quality_daily・scope all・brain-dir-loss と同じ表）:
//   opener:all（value＝数えた番・n＝下書きが かしこまりました で始まる番）・opener:<鍵>（直近の日数・上位40）・opener:conflict:<KB id8>
// 実行（夜 22〜8時 JST・--force で外す）:
//   npx tsx --env-file=.env.local scripts/audit-opener-adders.ts [--days=30] [--list] [--write]
//   npx tsx scripts/audit-opener-adders.ts --self-test
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { OPENER_RULES, openerHitOf, startsKashiko, headLine, kashikoOnGreeting, kashikoThenAnswer, type Snap } from "./lib/opener-adders";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
const DAY_MS = 86400_000;
type Item = { exId: string; conv: string; at: string; keys: string[]; conflicts: string[]; stage: string };

function selfTest() {
  let pass = 0, fail = 0;
  const ok = (c: boolean, m: string) => { if (c) pass++; else { fail++; console.log(`✗ ${m}`); } };
  ok(startsKashiko("はたけさんお世話になっております！！\nかしこまりました！！\n内覧なしでも"), "挨拶の行の後の かしこまりました を頭と見る");
  ok(!startsKashiko("はい😊！！\nかしこまりました"), "はい で始まれば かしこまりました の頭ではない");
  ok(headLine("〇〇さん\nかしこまりました！！").head.startsWith("かしこまりました"), "名前だけの行を飛ばす");
  ok(kashikoOnGreeting("Aさんお世話になっております！！\nかしこまりました！！\n\n本文"), "挨拶の直後の受け＝18c6ef71 の形");
  ok(!kashikoOnGreeting("Aさんお世話になっております！！\n\nかしこまりました！！\n本文"), "空行を挟めば 18c6ef71 の形でない");
  // 54f412ce 17:27 の形（控えは本番の形を写した・本文は短くした）
  const s54: Snap = { greeting: { openerReason: "行動要求あり", audit: { customerKind: "other" } }, effectiveReplyDirection: "内覧不要を受け止め、どのお部屋で進めるかを確認して申込へ前進する", turnPair: { ruleId: null, customer: "other" }, substance: { kinds: ["request"], isAckOnly: false }, postprocess: { rawGen: ["かしこまりました！！\n内覧なしでのお進めも問題ございません😊！！"], exitEdits: [] } };
  const h = openerHitOf("かしこまりました！！\n内覧なしでのお進めも問題ございません😊！！", "はい😊！！\n内覧なしでも問題ございません！！", s54);
  ok(!!h && h.stage === "gen" && h.keys.includes("O01"), "54f412ce: 生成・O01（行動要求あり）");
  ok(openerHitOf("かしこまりました！！\nx", "かしこまりました！！\ny", s54) === null, "スタッフも使った番は数えない");
  const sAck: Snap = { greeting: { openerReason: "了承・感想・保留の受け止め（正解 了承のみ→はい37）", audit: { customerKind: "ack_only" } }, turnPair: { ruleId: "CR_ANY" }, substance: { kinds: [], isAckOnly: true }, postprocess: { rawGen: ["かしこまりました😊！！\nx"] } };
  const h2 = openerHitOf("かしこまりました😊！！\nx", "はい😊！！\nx", sAck);
  ok(!!h2 && h2.keys.includes("O11") && h2.keys.includes("O19:CR_ANY") && h2.conflicts.includes("155566ff") && h2.conflicts.includes("bb5c8797"), "了承だけ×CR_ANY の手本: O11・O19・155566ff・bb5c8797");
  const sExit: Snap = { greeting: { openerReason: "分類不能: LLM の開口語を尊重" }, substance: { kinds: ["statement"] }, postprocess: { rawGen: ["承知しました！！\nx"], exitEdits: [] } };
  const h3 = openerHitOf("かしこまりました！！\nx", "x", sExit);
  ok(!!h3 && h3.stage === "exit" && h3.keys[0] === "O29", "素の文が承知→出口の置き換え O29");
  ok(kashikoThenAnswer("かしこまりました！！\n内覧なしでのお進めも問題ございません😊！！\n\n1月ご入居に向けて、どのお部屋でお進めされるかお聞かせください！！") && !kashikoThenAnswer("かしこまりました！！\nお申込みし審査かけさせて頂きます😊！！"),"54f412ce: かしこまりました＋答えの1文を拾う・引き受けは拾わない");
  ok(OPENER_RULES.every((r) => /^O\d\d$/.test(r.id)) && new Set(OPENER_RULES.map((r) => r.id)).size === OPENER_RULES.length, "台帳の id は O＋2桁で重ならない");
  console.log(`audit-opener-adders self-test: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

// 2026-12-25 作業員W1（台帳 #1719・同じ型の数え）: 12/10 から晩の予定に無く止まっていた＝晩の費用0の仕事に入れた。読みが途中で落ちた窓は書かない（failed・半端な数を残さない）
async function countWindow(sb: SupabaseClient, fromIso: string, toIso: string) {
  const items: Item[] = []; const rows = new Map<string, Row>();
  let scanned = 0, kashikoDraft = 0, failed = false; const answerItems: Item[] = [];
  for (let p = 0; p < 80; p++) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, created_at, conversation_id, sent_reply, ai_draft, snap:reply_context_snapshot")
      .gte("created_at", fromIso).lt("created_at", toIso).order("created_at").order("id").range(p * 250, p * 250 + 249);
    if (error) { console.log(`⚠ ${error.message}`); failed = true; break; }
    for (const r of (data ?? []) as Row[]) {
      if (TEST_IDS.has(r.conversation_id) || !r.ai_draft || !r.sent_reply) continue;
      scanned++;
      if (startsKashiko(String(r.ai_draft))) kashikoDraft++;
      if (kashikoThenAnswer(String(r.ai_draft))) { const hh = openerHitOf(String(r.ai_draft), "", (r.snap ?? {}) as Snap); answerItems.push({ exId: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? "").slice(0, 8), at: String(r.created_at ?? ""), keys: hh?.keys ?? [], conflicts: hh?.conflicts ?? [], stage: hh?.stage ?? "unknown" }); rows.set(String(r.id).slice(0, 8), r); }
      const h = openerHitOf(String(r.ai_draft), String(r.sent_reply), (r.snap ?? {}) as Snap);
      if (!h) continue;
      const it = { exId: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? "").slice(0, 8), at: String(r.created_at ?? ""), ...h };
      items.push(it); rows.set(it.exId, r);
    }
    if ((data ?? []).length < 250) break;
    if (p === 79) { failed = true; console.log("⚠ 80頁（2万行）で読み切れなかった"); }
  }
  return { items, rows, scanned, kashikoDraft, answerItems, failed };
}

const ex3 = (xs: Item[]) => xs.slice(-3).map((x) => `${x.conv}/${x.exId}`).join(" ");

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const nowMs = Date.now();
  const day = new Date(nowMs + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10); // 晩の鍵（F の nightKeyOf と同じ）
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const w = await countWindow(sb, new Date(nowMs - days * DAY_MS).toISOString(), new Date(nowMs).toISOString());
  if (w.failed) { console.log("⚠ 窓を読み切れなかった＝書かない"); process.exitCode = 1; return; }
  const byKey = new Map<string, Item[]>(); const byConf = new Map<string, Item[]>();
  for (const x of w.items) {
    for (const k of x.keys) byKey.set(k, [...(byKey.get(k) ?? []), x]);
    for (const c of x.conflicts) byConf.set(c, [...(byConf.get(c) ?? []), x]);
  }
  const groups = [...byKey].sort((a, b) => b[1].length - a[1].length);
  const name = (k: string) => OPENER_RULES.find((r) => r.id === k.split(":")[0])?.name.slice(0, 44) ?? "";
  const st = { gen: w.items.filter((x) => x.stage === "gen").length, exit: w.items.filter((x) => x.stage === "exit").length, unknown: w.items.filter((x) => x.stage === "unknown").length };
  console.log(`=== 下書きが かしこまりました等で始まり、送った文は使っていない番（直近 ${days}日）===`);
  console.log(`送った例 ${w.scanned}・下書きが かしこまりました で始まる ${w.kashikoDraft}・うち送った文は使っていない ${w.items.length}（会話 ${new Set(w.items.map((x) => x.conv)).size}）`);
  console.log(`どこで: 生成 ${st.gen}・出口 ${st.exit}・素の文の控え無し ${st.unknown}`);
  console.log("\n--- 決まりの鍵ごと（重なりあり）---");
  for (const [k, xs] of groups) console.log(`  ${k.padEnd(22)} ${String(xs.length).padStart(4)}  ${name(k)}  例 ${ex3(xs)}`);
  console.log("\n--- 既存の決定との食い違いの印 ---");
  for (const [c, xs] of [...byConf].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${c} ${xs.length}  例 ${ex3(xs)}`);
  const ansBy = new Map<string, Item[]>(); for (const x of w.answerItems) for (const k of x.keys) ansBy.set(k, [...(ansBy.get(k) ?? []), x]);
  console.log(`
--- かしこまりました＋その場で答える1文（送った文を問わない・54f412ce 17:27 の形）: ${w.answerItems.length} ---`);
  for (const [k, xs] of [...ansBy].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${k.padEnd(22)} ${String(xs.length).padStart(4)}  ${name(k)}  例 ${ex3(xs)}`);
  if (flag("list")) {
    console.log("\n--- 実例（目で読む・外へ渡さない）---");
    for (const [k, xs] of groups.slice(0, 6)) for (const x of xs.slice(-2)) {
      const r = w.rows.get(x.exId)!;
      console.log(`■ ${k} ${x.conv}/${x.exId} ${x.at.slice(0, 16)} ${x.stage} [${x.conflicts.join(",")}] 理由=${String(r.snap?.greeting?.openerReason ?? "").slice(0, 30)} 型=${r.snap?.turnPair?.ruleId ?? "-"}`);
      console.log(`  下書き: ${String(r.ai_draft ?? "").replace(/\s+/g, " ").slice(0, 120)}`);
      console.log(`  送った: ${String(r.sent_reply ?? "").replace(/\s+/g, " ").slice(0, 120)}`);
    }
  }
  if (flag("write")) {
    const q = [
      { metric: "opener:all", scope: "all", value: w.items.length, n: w.kashikoDraft, detail: { days, scanned: w.scanned, stage: st, keys: groups.length } },
      ...groups.slice(0, 40).map(([k, xs]) => ({ metric: `opener:${k}`.slice(0, 120), scope: "all", value: xs.length, n: w.items.length, detail: { key: k, rule: k.split(":")[0], examples: ex3(xs), conflicts: [...new Set(xs.flatMap((x) => x.conflicts))] } })),
      { metric: "opener:answer_first", scope: "all", value: w.answerItems.length, n: w.kashikoDraft, detail: { keys: Object.fromEntries([...ansBy].map(([k, xs]) => [k, xs.length])), examples: ex3(w.answerItems) } },
      ...[...byConf].map(([c, xs]) => ({ metric: `opener:conflict:${c}`, scope: "all", value: xs.length, n: w.items.length, detail: { examples: ex3(xs) } })),
    ].map((r) => ({ day, source: "scripts/audit-opener-adders.ts", ...r }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
