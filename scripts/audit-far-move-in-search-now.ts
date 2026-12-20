// scripts/audit-far-move-in-search-now.ts — 至急の直し 9e1690b14（FAR_MOVE_IN_SEARCH_NOW・入居の時期）の全件監査（LLM なし・読みだけ・2026-12-07 作業員A）
//   「おかしな文を1通見つけた時」の⑦: 直近60日の番（line_watch_turns）で、下書きか実送信に時期の約束（本格的に・頃から・お部屋を抑える事が出来るのが）がある番に
//   新しい関数を off と on で当て、変わる／変わらないに分け、前後を目で読むための抜き書きを出す（お客様の名前・番号は maskPII で伏せる・会話は頭8字）。
//   もう1つ: 60日のお客様の通の全部に MOVE_IN_EARLY_OK_RE と「まで」の読みを当て、拾いすぎ・取りこぼしの言い方を出す。
//   npx tsx --env-file=<exam-night>/.env.local scripts/audit-far-move-in-search-now.ts [--days=60] [--full]
import { createClient } from "@supabase/supabase-js";
import { moveInEarlyOk, farMoveInTurn, farMoveInFactLine, MOVE_IN_EARLY_OK_RE, MOVE_IN_DEADLINE_AFTER_RE, resolveMoveInStart, normalizeDateText } from "../app/lib/contact-promise";
import { maskPII } from "../app/lib/pii-mask";

const DAYS = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7) ?? 60);
const FULL = process.argv.includes("--full");
const PROMISE_RE = /本格的に|頃から|ごろから|(?:抑|押)さ?える(?:事|こと)が(?:出来|でき)るのが/;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const clip = (s: string | null | undefined, n = 140) => maskPII(String(s ?? ""), [], { keepDates: true }).replace(/\s+/g, " ").slice(0, n);
const sentenceOf = (s: string, re: RegExp) => { const t = String(s ?? ""); const i = t.search(re); return i < 0 ? "" : clip(t.slice(Math.max(0, i - 50), i + 70), 130); };
const withEnv = <T>(v: string | undefined, f: () => T): T => { const old = process.env.FAR_MOVE_IN_SEARCH_NOW; if (v === undefined) delete process.env.FAR_MOVE_IN_SEARCH_NOW; else process.env.FAR_MOVE_IN_SEARCH_NOW = v; try { return f(); } finally { if (old === undefined) delete process.env.FAR_MOVE_IN_SEARCH_NOW; else process.env.FAR_MOVE_IN_SEARCH_NOW = old; } };

type Turn = { id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string; draft_first: string | null; draft_last: string | null; staff_texts: unknown; staff_aix: unknown };
async function main() {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const all: Turn[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, customer_last_at, draft_first, draft_last, staff_texts, staff_aix").gte("customer_last_at", since).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...((data ?? []) as Turn[]));
    if (!data || data.length < 1000) break;
  }
  const staffText = (t: Turn) => (Array.isArray(t.staff_texts) ? (t.staff_texts as Array<{ text?: string } | string>).map((x) => (typeof x === "string" ? x : x?.text ?? "")).join("\n") : "");
  const draftText = (t: Turn) => `${t.draft_first ?? ""}\n${t.draft_last ?? ""}`;
  const hits = all.filter((t) => PROMISE_RE.test(draftText(t)) || PROMISE_RE.test(staffText(t)));
  console.log(`番 ${all.length}・時期の約束が下書きか実送信にある番 ${hits.length}（下書き ${hits.filter((t) => PROMISE_RE.test(draftText(t))).length}・実送信 ${hits.filter((t) => PROMISE_RE.test(staffText(t))).length}）\n`);
  const tally = { changed: 0, same: 0, closer: 0, farther: 0, sameDist: 0 };
  for (const t of hits) {
    const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", t.conversation_id).maybeSingle();
    let moveIn: string | null = null;
    if (cv?.property_customer_id) { const { data: pc } = await sb.from("property_customers").select("move_in_time").eq("id", cv.property_customer_id).maybeSingle(); moveIn = (pc?.move_in_time as string | null) ?? null; }
    const { data: cm } = await sb.from("messages").select("text, created_at").eq("conversation_id", t.conversation_id).eq("sender", "customer").gte("created_at", t.customer_turn_at).lte("created_at", t.customer_last_at).order("created_at");
    const { data: sm } = await sb.from("messages").select("text, created_at").eq("conversation_id", t.conversation_id).neq("sender", "customer").lt("created_at", t.customer_turn_at).order("created_at", { ascending: false }).limit(30);
    const customerTurn = ((cm ?? []) as Array<{ text: string | null; created_at: string }>).map((m) => ({ text: m.text, at: m.created_at }));
    const staffHistory = ((sm ?? []) as Array<{ text: string | null; created_at: string }>).reverse().map((m) => ({ text: m.text, at: m.created_at }));
    const nowIso = t.customer_last_at;
    const run = (v: string | undefined) => withEnv(v, () => ({ plan: farMoveInTurn({ customerTurn, conditionMoveIn: moveIn, staffHistory, nowIso }), fact: farMoveInFactLine(moveIn, nowIso) }));
    const off = run("off"), on = run(undefined);
    const offP = !!off.plan || !!off.fact, onP = !!on.plan || !!on.fact;
    const changed = offP !== onP || !!off.plan !== !!on.plan;
    const staffPromised = PROMISE_RE.test(staffText(t));
    const staffAix = JSON.stringify(t.staff_aix ?? []);
    // 近さ: スタッフが時期の約束をした番は「約束を出す」側が近い・しなかった番は「出さない」側が近い
    const distOff = offP === staffPromised ? 0 : 1, distOn = onP === staffPromised ? 0 : 1;
    if (changed) { tally.changed++; if (distOn < distOff) tally.closer++; else if (distOn > distOff) tally.farther++; else tally.sameDist++; } else tally.same++;
    if (!changed && !FULL) continue;
    const why: string[] = [];
    const custAll = customerTurn.map((m) => m.text ?? "").join("\n");
    if (moveInEarlyOk(custAll) || moveInEarlyOk(moveIn, { field: true })) why.push("③早くても可");
    const s = resolveMoveInStart(moveIn, nowIso);
    if (moveIn && !withEnv(undefined, () => resolveMoveInStart(moveIn, nowIso)) && withEnv("off", () => resolveMoveInStart(moveIn, nowIso))) why.push("①期限（まで）");
    console.log(`■ ${t.conversation_id.slice(0, 8)} ${nowIso.slice(0, 10)} ${changed ? "【変わる】" : "変わらない"} off=${off.plan ? `約束(${off.plan.contact.m}/${off.plan.contact.d})` : "-"}${off.fact ? "+事実" : ""} → on=${on.plan ? `約束(${on.plan.contact.m}/${on.plan.contact.d})` : "-"}${on.fact ? "+事実" : ""}  理由=${why.join("・") || "②110日以内"}${s ? "" : ""}`);
    console.log(`   条件の入居: ${clip(moveIn, 40)}`);
    console.log(`   お客様: ${clip(custAll, 200)}`);
    console.log(`   下書き: ${sentenceOf(draftText(t), PROMISE_RE) || "（時期の約束なし）"}`);
    console.log(`   実送信: ${sentenceOf(staffText(t), PROMISE_RE) || clip(staffText(t), 100) || "（手打ちなし）"}  AIX=${staffAix.slice(0, 80)}`);
    console.log(`   近さ: スタッフ ${staffPromised ? "約束した" : "約束しない"}・off ${distOff ? "外れ" : "当たり"}・on ${distOn ? "外れ" : "当たり"}\n`);
  }
  console.log(JSON.stringify(tally));

  // ── 正規表現の当たり（60日のお客様の通の全部）──
  const msgs: Array<{ conversation_id: string; text: string | null; created_at: string }> = [];
  for (let from = 0; ; from += 1000) {
    const { data: ms, error: me } = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "customer").gte("created_at", since).order("created_at").range(from, from + 999);
    if (me) throw new Error(me.message);
    msgs.push(...((ms ?? []) as typeof msgs));
    if (!ms || ms.length < 1000) break;
  }
  const early = msgs.filter((m) => MOVE_IN_EARLY_OK_RE.test(normalizeDateText(m.text ?? "")));
  console.log(`\n③ MOVE_IN_EARLY_OK_RE の当たり: お客様の通 ${msgs.length} のうち ${early.length}`);
  // ③が効いて約束が消える通（その通1つを番として off で約束あり→on で無し）＝拾いすぎの影響
  const moveInOf = new Map<string, string | null>();
  for (const m of early) {
    if (!moveInOf.has(m.conversation_id)) {
      const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", m.conversation_id).maybeSingle();
      let mi: string | null = null;
      if (cv?.property_customer_id) { const { data: pc } = await sb.from("property_customers").select("move_in_time").eq("id", cv.property_customer_id).maybeSingle(); mi = (pc?.move_in_time as string | null) ?? null; }
      moveInOf.set(m.conversation_id, mi);
    }
    const mi = moveInOf.get(m.conversation_id) ?? null;
    const runE = (v: string | undefined) => withEnv(v, () => farMoveInTurn({ customerTurn: [{ text: m.text, at: m.created_at }], conditionMoveIn: mi, staffHistory: [], nowIso: m.created_at }));
    const o = runE("off"), n = runE(undefined);
    console.log(`   ③の影響 ${m.conversation_id.slice(0, 8)} 条件の入居「${clip(mi, 30)}」 off=${o ? `約束(${o.contact.m}/${o.contact.d})` : "-"} on=${n ? "約束" : "-"}`);
  }
  for (const m of early) { const t = normalizeDateText(m.text ?? ""); const mm = t.match(MOVE_IN_EARLY_OK_RE)!; console.log(`   ${moveInEarlyOk(m.text) ? "残す" : "外す"} ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 10)} 「${mm[0]}」 … ${clip(t.slice(Math.max(0, (mm.index ?? 0) - 40), (mm.index ?? 0) + 60), 110)}`); }
  const MISS_RE = /早く見つかれば|早めでも|早くても|早い分には|早まる(?:可能性|かも)|前後しても|早く決まれば|見つかればすぐ|いい(?:部屋|物件)が(?:あれば|見つかれば)すぐ|時期は(?:未定|決まってい)|それより前でも|前でも(?:大丈夫|いい|OK)/;
  const miss = msgs.filter((m) => { const t = normalizeDateText(m.text ?? ""); return MISS_RE.test(t) && !MOVE_IN_EARLY_OK_RE.test(t); });
  console.log(`\n③の取りこぼしの候補（似た言い方で当たらない通）: ${miss.length}`);
  for (const m of miss) { const t = normalizeDateText(m.text ?? ""); const mm = t.match(MISS_RE)!; console.log(`   ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 10)} 「${mm[0]}」 … ${clip(t.slice(Math.max(0, (mm.index ?? 0) - 40), (mm.index ?? 0) + 60), 110)}`); }
  const dl = msgs.filter((m) => { const t = normalizeDateText(m.text ?? ""); const mm = t.match(/(?:\d{1,2}|[０-９]{1,2})\s*月[^。\n]{0,4}/); return mm && mm.index != null && MOVE_IN_DEADLINE_AFTER_RE.test(t.slice(mm.index + mm[0].replace(/[^。\n]{0,4}$/, "").length)); });
  console.log(`\n①「〇月まで」の形のお客様の通: ${dl.length}（参考）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
