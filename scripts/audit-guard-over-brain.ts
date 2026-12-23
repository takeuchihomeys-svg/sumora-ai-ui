// scripts/audit-guard-over-brain.ts — 後ろの決め打ち（guard:estimate_to_reply・rule:two_stage_promise）がブレイン自身の AIX を返信にした番を、
//   入口の統括の重点（digest.fc）とスタッフの実際の一手で分ける（読むだけ・LLM なし・夜だけ・費用0）
//
// 2026-12-23 W2（統括役の頼み・台帳 #744・#1473・KB 246945a7・7c013cf3）:
//   「AIX と返信の分け」の17番で、統括の重点が AIX の向きなのに返信にした3番（20732・22160・23855）は、3番ともブレイン自身の答え（la）が
//   estimate_sheet で、後ろの guard:estimate_to_reply（「費用を聞いていない」）が統括とブレインの両方を上書きしていた。17番中10番は
//   後ろの決め打ち（two_stage_promise 6・estimate_to_reply 3・first_contact 1）が道を決め、どれも重点を読まない。
//   ここでは60日の本番の判断の記録で、その書き換えを「重点（と方向の文）で残すと、直る番・正しい書き換えを壊す番」に分けて数える。
//   作ってよいのは、ある線で 直る ≥ --fix-min（既定10）かつ 壊す 0 の時だけ（統括役 12/23・既定 off・中身は override-demote の形・brain-core は呼び出し1行）。
//
// スタッフの実際の一手（番の後〜次のお客様の発言まで・最大24時間。audit-two-stage-brain-aix.ts と同じ見方）:
//   直る＝スタッフがブレインと同じ AIX をすぐ押した／壊す＝スタッフは約束の文（を打ってから AIX も含む＝約束が要った）／
//   中身＝約束でない手打ち／別の AIX／一手なし（直るにも壊すにも数えない）
// 重なり: 2段の既存の下げ（TWO_STAGE_KEEP_BRAIN_AIX の種類 pickup・TWO_STAGE_KEEP_AIX_AFTER_PROMISE・TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN・
//   BRAIN_DEMOTE_BROUGHT_ESTIMATE・BRAIN_DEMOTE_WORK_SUPPORT・BRAIN_DEMOTE_CHECK_PROMISE〈check_question〉）が拾う番を「既存」として別に出す。
// #643 の数え（同じ読みで）: digest.dir に AIX と書いたのに suggested_reply_mode が返信の番を、上書きした決め打ちの名前ごとに数える。
//
// 実行（22〜9時だけ）: npx tsx --env-file=.env.local scripts/audit-guard-over-brain.ts [--days=60] [--fix-min=10]
//   名指しの試し（昼も可・狭い読み）: --watch-ids=22160,23855（line_watch_turns の id の会話だけを読む）
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { focusOfAix } from "../app/lib/conductor-focus";
import { KEEP_BRAIN_AIX_KINDS_DEFAULT, KEEP_AIX_AFTER_PROMISE_KINDS, promiseIsLast, noCustomerTurnSinceOurs } from "../app/lib/two-stage-keep-brain-aix";
import { STAFF_ESTIMATE_DECL_RE } from "../app/lib/reply-context";
import { latestStaffBlock } from "../app/lib/done-state";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "60"));
const FIX_MIN = Number(arg("fix-min", "10"));
const WATCH_IDS = arg("watch-ids", "").split(",").map(Number).filter(Boolean);
if (!WATCH_IDS.length) {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 9 && h < 22) { console.error("昼（9〜22時）は重い読みをしない"); process.exit(1); }
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
const PROMISE_TXT_RE = /ピックアップ(?:して|させて)|お送りさせて頂きます|確認(?:させて頂きます|出来次第|でき次第|しご連絡)|出次第|お調べ|(?:御|お)?見積(?:書|り|もり)?[^\n。]{0,24}(?:作成|お送り|送付|ご用意)/;
const key = (s: string | null | undefined) => (s ? String(s).split("/")[0].trim() || null : null);
const POST_APPLY = new Set(["applying", "application", "screening", "contract", "approved", "closed_won", "closed_lost", "lost"]);
type Act = "fixedNow" | "promiseThenAix" | "worse" | "content" | "otherAix" | "none";
const ACTS: Act[] = ["fixedNow", "promiseThenAix", "worse", "content", "otherAix", "none"];
const ACT_JA: Record<Act, string> = { fixedNow: "直る", promiseThenAix: "約束→AIX", worse: "約束だけ", content: "中身", otherAix: "別AIX", none: "なし" };
type Row = { conversation_id: string; created_at: string; suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null; conversation_status: string | null; la: string | null; fc: string | null; dir: string | null };
type Cell = Record<Act, number>;
const cell = (): Cell => ({ fixedNow: 0, promiseThenAix: 0, worse: 0, content: 0, otherAix: 0, none: 0 });
const fix = (c: Cell) => c.fixedNow;
const brk = (c: Cell) => c.worse + c.promiseThenAix;
const fmt = (c: Cell) => ACTS.map((a) => `${ACT_JA[a]} ${c[a]}`).join("・");

function overrideOf(ds: string): string {
  if (/estimate_to_reply/.test(ds)) return "estimate_to_reply";
  const ts = ds.match(/two_stage_promise\(([^)]+)\)/);
  if (ts) return `two_stage(${ts[1]})`;
  if (/two_stage/.test(ds)) return "two_stage(other)";
  if (/first_contact/.test(ds)) return "first_contact";
  const plus = ds.match(/\+([a-z_]+)/);
  if (plus) return plus[1];
  const g = ds.match(/(?:guard|rule|signal|promise):([a-zA-Z_0-9]+)/);
  if (g) return g[0];
  return "llm"; // 出所の無い番＝ブレインの素の答えのまま（決め打ちなし）
}

(async () => {
  let convs: string[] | null = null;
  if (WATCH_IDS.length) {
    const { data: wt, error: we } = await sb.from("line_watch_turns").select("conversation_id").in("id", WATCH_IDS);
    if (we) throw we;
    convs = [...new Set(((wt ?? []) as Array<{ conversation_id: string }>).map((w) => w.conversation_id))];
  }
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from("brain_decision_logs").select("conversation_id, created_at, suggested_action, suggested_reply_mode, decision_source, conversation_status, la:digest->>la, fc:digest->>fc, dir:digest->>dir")
      .gte("created_at", since);
    if (convs) q = q.in("conversation_id", convs);
    const { data, error } = await q.order("created_at").range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  const live = rows.filter((r) => !isTestConversation(r.conversation_id) && !POST_APPLY.has(String(r.conversation_status ?? "")));
  const isReply = (r: Row) => r.suggested_reply_mode !== "aix" && !r.suggested_action;
  const famOf = (r: Row): "estimate_to_reply" | "two_stage" | null => {
    const ds = String(r.decision_source ?? "");
    if (/estimate_to_reply/.test(ds)) return "estimate_to_reply";
    if (/two_stage/.test(ds) && !/first_contact/.test(ds)) return "two_stage";
    return null;
  };
  const targets = live.filter((r) => isReply(r) && key(r.la) && famOf(r));
  const dirAix = live.filter((r) => isReply(r) && /AIX|ＡＩＸ/i.test(String(r.dir ?? "")));
  console.log(`後ろの決め打ちがブレインの AIX を返信にした番（${DAYS}日・判断の記録 ${rows.length}・申込前の本番 ${live.length}）: estimate_to_reply ${targets.filter((r) => famOf(r) === "estimate_to_reply").length}・two_stage ${targets.filter((r) => famOf(r) === "two_stage").length}（行・重複あり）／#643 方向の文に AIX・返信 ${dirAix.length}行`);

  // 番ごと（同じ最後のお客様の発言）に1つ。スタッフの一手はその番で1回だけ読む
  type Turn = { r: Row; act: Act; noCust: boolean; promiseLast: boolean; prevEstPromise: boolean };
  const byKey = new Map<string, Turn>();
  const keyOfRow = new Map<Row, string>();
  const union = [...new Set([...targets, ...dirAix])];
  for (const r of union) {
    const t = Date.parse(r.created_at);
    const { data: before } = await sb.from("messages").select("id, sender, text, created_at, is_aix_generated").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(20);
    const meaningful = (before ?? []).filter((m) => String(m.text ?? "").trim());
    const lastCust = meaningful.find((m) => m.sender === "customer");
    const k = `${r.conversation_id}:${lastCust?.id ?? r.created_at}`;
    keyOfRow.set(r, k);
    if (byKey.has(k)) continue;
    const end = new Date(t + 24 * 3600_000).toISOString();
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", r.conversation_id).gt("created_at", r.created_at).lte("created_at", end).order("created_at").limit(50);
    const nextCust = (ms ?? []).find((m) => m.sender === "customer");
    const until = nextCust ? Date.parse(nextCust.created_at) : t + 24 * 3600_000;
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, created_at").eq("conversation_id", r.conversation_id).gt("created_at", r.created_at).lte("created_at", new Date(until).toISOString()).order("created_at").limit(10);
    const staffText = (ms ?? []).filter((m) => m.sender !== "customer" && !m.is_aix_generated && Date.parse(m.created_at) <= until && String(m.text ?? "").trim().length > 10);
    const raw = key(r.la);
    const sameAx = raw ? (ax ?? []).find((a) => key(a.aix_type) === raw) : (ax ?? [])[0];
    let act: Act;
    if (sameAx) act = staffText.some((m) => PROMISE_TXT_RE.test(m.text ?? "") && Date.parse(m.created_at) < Date.parse(sameAx.created_at)) ? "promiseThenAix" : "fixedNow";
    else if ((ax ?? []).length) act = "otherAix";
    else if (staffText.some((m) => PROMISE_TXT_RE.test(m.text ?? ""))) act = "worse";
    else act = staffText.length ? "content" : "none";
    // 前のこちらの塊（お客様の今の発言の前・6時間の区切り）に本当の見積の約束（台帳の網 STAFF_ESTIMATE_DECL_RE）があるか＝#1442 の見方（AI が知り得る）
    const lines = [...(before ?? [])].reverse().map((m) => ({ sender: m.sender === "customer" ? "customer" as const : "staff" as const, text: String(m.text ?? ""), t: Number.isFinite(Date.parse(m.created_at)) ? Date.parse(m.created_at) : null }));
    const prevBlock = latestStaffBlock(lines).text ?? "";
    byKey.set(k, { r, act, noCust: noCustomerTurnSinceOurs(before ?? []), promiseLast: promiseIsLast((before ?? []) as Parameters<typeof promiseIsLast>[0], t), prevEstPromise: STAFF_ESTIMATE_DECL_RE.test(prevBlock) });
  }
  const turnsOf = (rs: Row[]) => { const seen = new Set<string>(); const out: Turn[] = []; for (const r of rs) { const k = keyOfRow.get(r)!; if (seen.has(k)) continue; seen.add(k); out.push(byKey.get(k)!); } return out; };

  const head = (fc: string | null) => String(fc ?? "").split("|")[0] || "(なし)";
  const focusOf = (fc: string | null) => head(fc).split(":")[0] || "(なし)";
  const nearOf = (fc: string | null) => String(fc ?? "").match(/束:([a-z_]+)/)?.[1] ?? null;
  const kindOf = (r: Row) => String(r.decision_source ?? "").match(/two_stage_promise\(([^)]+)\)/)?.[1] ?? (famOf(r) === "estimate_to_reply" ? "estimate_to_reply" : "other");
  /** 既存の下げが拾う番（2段だけ。estimate_to_reply は BRAIN_DEMOTE_TURN_GUARDS〈家族ごと・既定 off〉だけ） */
  const existing = (tu: Turn): string | null => {
    if (famOf(tu.r) !== "two_stage") return null;
    const kd = kindOf(tu.r);
    if (KEEP_BRAIN_AIX_KINDS_DEFAULT.includes(kd)) return "TWO_STAGE_KEEP_BRAIN_AIX";
    if (tu.promiseLast && KEEP_AIX_AFTER_PROMISE_KINDS.includes(kd)) return "TWO_STAGE_KEEP_AIX_AFTER_PROMISE";
    if (tu.noCust) return "TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN";
    if (kd === "brought_estimate") return "BRAIN_DEMOTE_BROUGHT_ESTIMATE";
    if (kd === "work_support") return "BRAIN_DEMOTE_WORK_SUPPORT";
    if (kd === "check_question") return "BRAIN_DEMOTE_CHECK_PROMISE";
    return null;
  };
  const LINES: Array<{ name: string; test: (tu: Turn) => boolean }> = [
    { name: "重点 promise_keep", test: (tu) => focusOf(tu.r.fc) === "promise_keep" },
    { name: "重点 promise_keep:fulfill_now", test: (tu) => head(tu.r.fc) === "promise_keep:fulfill_now" },
    { name: "近い番の束 promise_keep", test: (tu) => nearOf(tu.r.fc) === "promise_keep" },
    { name: "重点か束が promise_keep", test: (tu) => focusOf(tu.r.fc) === "promise_keep" || nearOf(tu.r.fc) === "promise_keep" },
    { name: "重点がブレインの AIX の向きと同じ", test: (tu) => { const f = focusOf(tu.r.fc); const la = key(tu.r.la); return !!la && focusOfAix(la, { openPromise: f === "promise_keep" }) === f; } },
    { name: "方向の文に AIX", test: (tu) => /AIX|ＡＩＸ/i.test(String(tu.r.dir ?? "")) },
    { name: "方向の文に AIX かつ 重点 promise_keep", test: (tu) => /AIX|ＡＩＸ/i.test(String(tu.r.dir ?? "")) && focusOf(tu.r.fc) === "promise_keep" },
    { name: "重点 promise_make（逆の線・約束の返信が正しいはず）", test: (tu) => focusOf(tu.r.fc) === "promise_make" },
    { name: "前のこちらの塊に見積の約束（台帳の網・#1442）", test: (tu) => tu.prevEstPromise },
    { name: "前のこちらの塊に見積の約束 かつ 重点 promise_keep", test: (tu) => tu.prevEstPromise && focusOf(tu.r.fc) === "promise_keep" },
  ];

  for (const fam of ["estimate_to_reply", "two_stage"] as const) {
    const tus = turnsOf(targets.filter((r) => famOf(r) === fam));
    const all = cell(); for (const tu of tus) all[tu.act]++;
    console.log(`\n## ${fam}: 番 ${tus.length}（重点の記録あり ${tus.filter((tu) => !!tu.r.fc).length}）: ${fmt(all)}`);
    const byFocus = new Map<string, Cell>();
    for (const tu of tus) { const f = head(tu.r.fc); const c = byFocus.get(f) ?? cell(); c[tu.act]++; byFocus.set(f, c); }
    console.log("  重点ごと:");
    for (const [f, c] of [...byFocus.entries()].sort((a, b) => (fix(b[1]) + brk(b[1])) - (fix(a[1]) + brk(a[1])))) console.log(`    ${f}: ${fmt(c)}`);
    if (fam === "two_stage") {
      const byKind = new Map<string, Cell>();
      for (const tu of tus) { const kd = kindOf(tu.r); const c = byKind.get(kd) ?? cell(); c[tu.act]++; byKind.set(kd, c); }
      console.log("  2段の種類ごと:");
      for (const [kd, c] of [...byKind.entries()].sort((a, b) => (fix(b[1]) + brk(b[1])) - (fix(a[1]) + brk(a[1])))) console.log(`    ${kd}: ${fmt(c)}`);
    }
    console.log(`  線（残すと 直る／壊す・きれい＝直る ${FIX_MIN} 以上かつ壊す 0）:`);
    for (const ln of LINES) {
      const hit = tus.filter(ln.test);
      const c = cell(); for (const tu of hit) c[tu.act]++;
      const fresh = hit.filter((tu) => !existing(tu));
      const cf = cell(); for (const tu of fresh) cf[tu.act]++;
      const clean = fix(c) >= FIX_MIN && brk(c) === 0;
      console.log(`    ${clean ? "★" : " "} ${ln.name}: 番 ${hit.length}・直る ${fix(c)}・壊す ${brk(c)}（${fmt(c)}）／既存の下げの外だけ: 直る ${fix(cf)}・壊す ${brk(cf)}`);
    }
    const ex = new Map<string, number>(); for (const tu of tus) { const e = existing(tu); if (e) ex.set(e, (ex.get(e) ?? 0) + 1); }
    if (ex.size) console.log(`  既存の下げが拾う番: ${[...ex.entries()].map(([k2, n]) => `${k2} ${n}`).join("・")}`);
    const fixes = tus.filter((tu) => tu.act === "fixedNow").slice(0, 8).map((tu) => `${tu.r.conversation_id.slice(0, 8)} ${tu.r.created_at.slice(5, 16)}Z ${key(tu.r.la)} ${head(tu.r.fc)}`);
    const breaks = tus.filter((tu) => tu.act === "worse" || tu.act === "promiseThenAix").slice(0, 8).map((tu) => `${tu.r.conversation_id.slice(0, 8)} ${tu.r.created_at.slice(5, 16)}Z ${key(tu.r.la)} ${head(tu.r.fc)} ${ACT_JA[tu.act]}`);
    if (fixes.length) console.log(`  直るの例: ${fixes.join("｜")}`);
    if (breaks.length) console.log(`  壊すの例: ${breaks.join("｜")}`);
  }

  // #643: 方向の文に AIX と書いたのに返信。上書きした決め打ちの名前ごと（番ごとに1つ）
  const d643 = turnsOf(dirAix);
  const byOv = new Map<string, Cell>();
  for (const tu of d643) { const o = overrideOf(String(tu.r.decision_source ?? "")); const c = byOv.get(o) ?? cell(); c[tu.act]++; byOv.set(o, c); }
  const llmOnly = byOv.get("llm") ?? cell(); // 決め打ちなし＝ブレインの素の答えが返信なのに方向の文は AIX（判断の中の食い違い）
  console.log(`\n## #643 方向の文に AIX・最終は返信: 番 ${d643.length}（ブレインの素の答えも返信＝判断の中の食い違い ${Object.values(llmOnly).reduce((a, b) => a + b, 0)}）`);
  for (const [o, c] of [...byOv.entries()].sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))) {
    const n = Object.values(c).reduce((a, b) => a + b, 0);
    console.log(`    ${o}: ${n}番（${ACTS.map((a) => `${a === "fixedNow" ? "スタッフ AIX" : ACT_JA[a]} ${c[a]}`).join("・")}）`);
  }
  console.log("  ※ #643 の行では「直る」はスタッフが何かの AIX を押した番（素の答えが返信の番はブレインの AIX の種類が無いため）");
})().catch((e) => { console.error(e); process.exit(1); });
