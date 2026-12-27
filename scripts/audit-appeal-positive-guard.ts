// scripts/audit-appeal-positive-guard.ts — 訴求の入力のお客様の読みの歯止め（APPEAL_POSITIVE_GUARD・台帳 #1903）を全部の記録で off と on で読む（読むだけ・LLM 0・書かない）
//
// 2026-12-27 作業員W2（#1903・柱5）: 番の作り方は scripts/audit-appeal-timing.ts と同じ（お客様の連投→48時間以内の次のこちらの応答・YUMA／グループ／申込以降を除く）。
//   同じ番を off と on で読み、前向き→別の読みに変わった番を理由×場面と人の応答（内覧の訴求・見積・確認・申込・探す続き）で数える。
//   止める線: 訴求の必須（off）が on で外れた番のうち、人の手打ちの返信が内覧の訴求を入れていた番＝外しすぎの候補（目で読む・0 に近いこと）。
//   ついでに数える（柱5 の子の候補）: ① 返信の読み（classifyCustomerResponse）が前向きで、歯止めの型に当たる番（場面を問わない・返信の向きにも効いている読み違いの候補）
//   ② 訴求の必須の番のうち、直前のこちらの文が探す約束（「オススメできるお部屋を…お送りさせて頂きます」）なのに物件を見せた場面と読んだ番
//   重い読み（messages の 6/1〜 全部）なので JST 22時〜翌9時だけ流す（--daytime で外す＝統括役が決めた時だけ）。
//
// 使い方: npx tsx --env-file=.env.local scripts/audit-appeal-positive-guard.ts [--show]   （SINCE=2026-06-01 が既定）
//   --show は手元の画面に、さん／様の前と URL を伏せた本文の頭を出す（外に出さない）
import { createClient } from "@supabase/supabase-js";
import { analyzeSubstance, classifyLastStaffTurn, classifyCustomerResponse } from "../app/lib/reply-context";
import { isTestConversation } from "../app/lib/test-conversations";
import { detectAppeal, isPostApplyText, buildAppealInput, resolveAppealTiming, appraisalGuardOf, type AppealTimingInput, type AppealTimingVerdict } from "../app/lib/appeal-timing";

const SINCE = process.env.SINCE ?? "2026-06-01";
const SHOW = process.argv.includes("--show");
const SW = "APPEAL_POSITIVE_GUARD";
type M = { id: string; conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; staff_writer: string | null; staff_writer_confidence: string | null };
type L = { conversation_id: string; aix_type: string | null; created_at: string; sent_at: string | null };
type E = { id: string; conversation_id: string | null; created_at: string; was_ai_used: boolean | null; was_ai_modified: boolean | null; ai_draft: string | null; sent_reply: string | null };
type Read = { input: AppealTimingInput; verdict: AppealTimingVerdict };
type Row = {
  cid: string; at: string; id8: string; writer: string; ck: string; cust: string; reply: string | null; respAix: string[]; aiUnedited: boolean;
  off: Read; on: Read; promiseScene: boolean; ckGuard: string | null;
};

/** JST の時（0〜23） */
export function jstHour(nowMs: number): number { return new Date(nowMs + 9 * 3600_000).getUTCHours(); }
/** 重い読みを流してよい時間か（JST 22時〜翌9時） */
export function heavyReadOk(nowMs: number): boolean { const h = jstHour(nowMs); return h >= 22 || h < 9; }
/** 探す約束の文（物件を見せた文ではない）: 「〜をピックアップしてお送りさせて頂きます」「出来次第お送り」・🌟／ご査収／号室の無い文 */
export function isSearchPromiseText(t: string | null | undefined): boolean {
  const s = String(t ?? "");
  return /(?:ピックアップ|お探し|探させて)[^\n。！!]{0,20}(?:お送りさせて(?:頂|いただ)きます|お送り(?:致|いた)します|出来次第|でき次第)/.test(s) && !/🌟|ご査収|号室|募集に出ました|ピックアップさせて(?:頂|いただ)きました/.test(s);
}
const norm = (t: string) => t.replace(/\s+/g, "");
const mask = (t: string) => t.replace(/https?:\/\/\S+/g, "[URL]").replace(/[^\s、。！!？?\n「」]{1,12}(さん|様)/g, "〇〇$1").replace(/\s+/g, " ");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const ESTIMATE_RE = /見積/;
const CHECK_RE = /確認させて(?:頂|いただ)|募集状況/;
const CONTINUE_RE = /引き続き|新着|(?:ピックアップ|お探し|探させ|お調べ)(?:させて)?(?:頂|いただ)|(?:出|で)次第|随時|他の(?:お部屋|物件)も/;

async function readAll<T>(f: (a: number, b: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let p = 0; p < 500; p++) {
    const { data, error } = await f(p * 1000, p * 1000 + 999);
    if (error) throw new Error(JSON.stringify(error));
    const r = (data ?? []) as T[];
    out.push(...r);
    if (r.length < 1000) break;
  }
  return out;
}
function readWith(on: boolean, build: () => AppealTimingInput): Read {
  const prev = process.env[SW];
  if (on) process.env[SW] = "on"; else delete process.env[SW];
  try { const input = build(); return { input, verdict: resolveAppealTiming(input) }; }
  finally { if (prev === undefined) delete process.env[SW]; else process.env[SW] = prev; }
}

async function main() {
  if (!heavyReadOk(Date.now()) && !process.argv.includes("--daytime")) {
    console.log(`JST ${jstHour(Date.now())}時: messages の全部の読みは重いので 22時〜翌9時だけ流す（--daytime で外す＝統括役が決めた時だけ）`);
    return;
  }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const [msgs, logs, convs, exs] = await Promise.all([
    readAll<M>((a, b) => sb.from("messages").select("id, conversation_id, sender, text, created_at, is_aix_generated, staff_writer, staff_writer_confidence").gte("created_at", SINCE).order("created_at").order("id").range(a, b)),
    readAll<L>((a, b) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at, sent_at").gte("created_at", SINCE).order("created_at").order("id").range(a, b)),
    readAll<{ id: string; line_source_type: string | null }>((a, b) => sb.from("conversations").select("id, line_source_type").order("id").range(a, b)),
    readAll<E>((a, b) => sb.from("ai_reply_examples").select("id, conversation_id, created_at, was_ai_used, was_ai_modified, ai_draft, sent_reply").gte("created_at", SINCE).not("ai_draft", "is", null).order("created_at").order("id").range(a, b)),
  ]);
  console.log(`読んだ行: messages ${msgs.length}・aix_usage_logs ${logs.length}・conversations ${convs.length}・ai_reply_examples ${exs.length}（${SINCE}〜）`);
  const group = new Set(convs.filter((c) => c.line_source_type === "group").map((c) => c.id));
  const byConv = new Map<string, M[]>();
  for (const m of msgs) {
    if (isTestConversation(m.conversation_id) || group.has(m.conversation_id)) continue;
    if (!byConv.has(m.conversation_id)) byConv.set(m.conversation_id, []);
    byConv.get(m.conversation_id)!.push(m);
  }
  const logsBy = new Map<string, L[]>();
  for (const l of logs) { if (!logsBy.has(l.conversation_id)) logsBy.set(l.conversation_id, []); logsBy.get(l.conversation_id)!.push(l); }
  const exBy = new Map<string, E[]>();
  for (const e of exs) { if (!e.conversation_id) continue; if (!exBy.has(e.conversation_id)) exBy.set(e.conversation_id, []); exBy.get(e.conversation_id)!.push(e); }

  const rows: Row[] = [];
  for (const [cid, list] of byConv) {
    const cl = logsBy.get(cid) ?? [];
    const lt = (l: L) => Date.parse(l.sent_at ?? l.created_at);
    let i = 0;
    while (i < list.length) {
      if (list[i].sender !== "customer") {
        if (list[i].sender === "staff" && isPostApplyText(list[i].text)) break;
        i++; continue;
      }
      const cStart = i;
      while (i < list.length && list[i].sender === "customer" && (i === cStart || Date.parse(list[i].created_at) - Date.parse(list[i - 1].created_at) < 6 * 3600_000)) i++;
      const custMsgs = list.slice(cStart, i);
      const custText = custMsgs.map((m) => m.text ?? "").filter((t) => t && !/^\[/.test(t)).join("\n");
      const cAt = Date.parse(custMsgs[custMsgs.length - 1].created_at);
      const rStart = i;
      while (i < list.length && list[i].sender !== "customer" && Date.parse(list[i].created_at) - cAt < 48 * 3600_000) i++;
      const resp = list.slice(rStart, i).filter((m) => m.sender === "staff" && (m.text ?? "").trim() && !/^\[/.test(m.text ?? ""));
      if (!custText.trim() || resp.length === 0) continue;
      if (resp.some((m) => isPostApplyText(m.text))) break;
      const respEnd = Date.parse(resp[resp.length - 1].created_at);
      const respLogs = cl.filter((l) => l.aix_type && lt(l) >= cAt && lt(l) <= respEnd + 3 * 60_000);
      const isAixMsg = (m: M) => Boolean(m.is_aix_generated) || respLogs.some((l) => Math.abs(lt(l) - Date.parse(m.created_at)) <= 3 * 60_000);
      const replyMsg = resp.find((m) => !isAixMsg(m)) ?? null;
      const cands = (exBy.get(cid) ?? []).filter((e) => Date.parse(e.created_at) >= cAt - 60_000 && Date.parse(e.created_at) <= respEnd + 10 * 60_000);
      const ex = replyMsg ? (cands.find((e) => norm(e.sent_reply ?? "") === norm(replyMsg.text ?? "")) ?? null) : null;
      const aiUnedited = Boolean(ex && replyMsg && ex.was_ai_used && !ex.was_ai_modified && norm(ex.sent_reply ?? "") === norm(replyMsg.text ?? ""));
      const before = list.slice(0, cStart);
      const prevStaff = [...before].reverse().find((m) => m.sender === "staff" && (m.text ?? "").trim() && !/^\[/.test(m.text ?? ""));
      const staffTurn = classifyLastStaffTurn(prevStaff?.text ?? "", { lastStaffAt: prevStaff?.created_at ?? null });
      const sub = analyzeSubstance(custText, undefined, { staffAskedQuestion: staffTurn.kind === "question_to_customer" });
      const cr = classifyCustomerResponse(sub, staffTurn, { recentStaffText: prevStaff?.text ?? "" });
      const cStartAt = Date.parse(custMsgs[0].created_at);
      const aixBefore = cl.filter((l) => l.aix_type && lt(l) < cStartAt).map((l) => ({ aixType: l.aix_type, at: new Date(lt(l)).toISOString() }));
      const greeted = cl.some((l) => l.aix_type === "greeting_viewing" && lt(l) < cStartAt);
      const appealMsgs = [...before, ...custMsgs].map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));
      const build = () => buildAppealInput({ msgs: appealMsgs, aixLogs: aixBefore, customerKind: cr.kind, viewingStage: greeted ? "done" : null });
      const off = readWith(false, build);
      const on = readWith(true, build);
      const staffBeforeText = before.filter((m) => m.sender !== "customer").map((m) => m.text ?? "").join("\n");
      const lastShownStaff = [...before].reverse().find((m) => m.sender === "staff" && /🌟|号室|オススメ(?:出来|でき)る|ご査収|御見積書|お見積書|募集中/.test(m.text ?? "")) ?? null;
      const wm = replyMsg ?? resp[0];
      rows.push({
        cid, at: custMsgs[0].created_at, id8: String(custMsgs[custMsgs.length - 1].id).slice(0, 8),
        writer: wm.staff_writer && wm.staff_writer_confidence === "sure" ? wm.staff_writer : wm.staff_writer ? `${wm.staff_writer}?` : "unknown",
        ck: cr.kind, cust: custText, reply: replyMsg?.text ?? null, respAix: respLogs.map((l) => l.aix_type ?? ""), aiUnedited, off, on,
        promiseScene: isSearchPromiseText(lastShownStaff?.text),
        ckGuard: cr.kind === "positive" ? (appraisalGuardOf(custText, staffBeforeText)?.why ?? null) : null,
      });
    }
  }
  const human = rows.filter((r) => !r.aiUnedited);
  console.log(`番 ${rows.length}（AI の下書きのまま ${rows.length - human.length} を除いた人の番 ${human.length}）`);
  const respClass = (r: Row) => {
    const t = r.reply ?? "";
    const a = detectAppeal(t);
    return {
      viewing: a.viewing || r.respAix.includes("viewing_invite"), viewingText: a.viewing, apply: a.apply || r.respAix.includes("application_push"),
      estimate: ESTIMATE_RE.test(t) || r.respAix.includes("estimate_sheet"), check: CHECK_RE.test(t) || r.respAix.includes("property_check_result"),
      cont: CONTINUE_RE.test(t) || r.respAix.includes("property_send") || r.respAix.includes("property_recommendation") || r.respAix.includes("condition_hearing"),
    };
  };
  const line = (name: string, s: Row[]) => {
    const c = s.map(respClass);
    console.log(`  ${name} ${s.length}番: 人の応答 内覧の訴求か内覧へ! ${c.filter((x) => x.viewing).length}（文 ${c.filter((x) => x.viewingText).length}・${pct(c.filter((x) => x.viewing).length, s.length)}）・見積 ${c.filter((x) => x.estimate).length}・確認 ${c.filter((x) => x.check).length}・申込 ${c.filter((x) => x.apply).length}・探す続き ${c.filter((x) => x.cont).length}・どれも無し ${c.filter((x) => !x.viewing && !x.estimate && !x.check && !x.apply && !x.cont).length}`);
  };
  const byWhy = (s: Row[]) => [...new Set(s.map((r) => String(r.on.input.positiveGuard)))].map((w) => `${w} ${s.filter((r) => String(r.on.input.positiveGuard) === w).length}`).join("・");
  const byScene = (s: Row[]) => [...new Set(s.map((r) => r.off.input.scene))].map((sc) => `${sc} ${s.filter((r) => r.off.input.scene === sc).length}`).join("・");

  const pos = human.filter((r) => r.off.input.customer === "positive");
  const flipped = pos.filter((r) => r.on.input.customer !== "positive");
  console.log(`\n=== 前向き（off）${pos.length}番 → on で読み直した ${flipped.length}番（${pct(flipped.length, pos.length)}）`);
  console.log(`  理由: ${byWhy(flipped) || "-"}`);
  console.log(`  場面: ${byScene(flipped) || "-"}`);
  const changedOther = human.filter((r) => r.off.input.customer !== "positive" && JSON.stringify(r.on) !== JSON.stringify(r.off));
  console.log(`  前向き以外の番で off と on が違う番 ${changedOther.length}（0 であること＝歯止めは前向きの番だけ）`);

  const must = human.filter((r) => r.off.verdict.level === "must");
  const mustOff = must.filter((r) => r.on.verdict.level !== "must");
  console.log(`\n=== 訴求の必須（off）${must.length}番 → on で外れた ${mustOff.length}番（理由: ${byWhy(mustOff) || "-"}）`);
  line("外れた", mustOff);
  line("外れなかった", must.filter((r) => r.on.verdict.level === "must"));
  const harm = mustOff.filter((r) => respClass(r).viewing);
  console.log(`  ⚠ 外しすぎの候補（外れたのに人は内覧の訴求か内覧へ! を入れた）${harm.length}番（目で読む）`);
  const shown = must.filter((r) => r.off.input.scene === "after_pickup" || r.off.input.scene === "after_recommend");
  console.log(`  物件提案の後（ピックアップ・オススメ）の必須 ${shown.length}番 → 外れた ${shown.filter((r) => r.on.verdict.level !== "must").length}番`);

  const ckMiss = human.filter((r) => r.ckGuard);
  console.log(`\n=== 子の候補① 返信の読み（classifyCustomerResponse）が前向きで歯止めの型に当たる番（場面を問わない）${ckMiss.length}番: ${[...new Set(ckMiss.map((r) => String(r.ckGuard)))].map((w) => `${w} ${ckMiss.filter((r) => r.ckGuard === w).length}`).join("・") || "-"}`);
  const promise = must.filter((r) => r.promiseScene);
  console.log(`=== 子の候補② 訴求の必須の番のうち、物件を見せた場面の元が探す約束の文だった番 ${promise.length}番（on でも残る ${promise.filter((r) => r.on.verdict.level === "must").length}）`);

  if (SHOW) {
    const wJa = (w: string) => (w === "takeuchi" ? "竹内さん" : w === "employee" ? "従業員" : "不明");
    const show = (name: string, s: Row[], n: number) => {
      console.log(`\n--- ${name}（${s.length}番の頭 ${Math.min(n, s.length)}）`);
      for (const r of s.slice(0, n)) {
        const x = respClass(r);
        console.log(`  - ${r.at.slice(0, 10)} ${r.cid.slice(0, 8)}/${r.id8} ${wJa(r.writer)} ${r.off.input.scene} ${r.off.input.customer}→${r.on.input.customer}（${r.on.input.positiveGuard ?? "-"}）[${x.viewing ? "内覧" : ""}${x.estimate ? "見積" : ""}${x.check ? "確認" : ""}${x.apply ? "申込" : ""}${x.cont ? "続" : ""}] 客「${mask(r.cust).slice(0, 60)}」→「${mask(r.reply ?? "(AIX " + r.respAix.join(",") + ")").slice(0, 50)}」`);
      }
    };
    show("⚠ 外しすぎの候補", harm, 40);
    show("必須が外れた番", mustOff, 60);
    show("前向き→読み直した番（必須でない番も）", flipped.filter((r) => r.off.verdict.level !== "must"), 40);
    show("子の候補②（探す約束の文を見せた場面と読んだ必須）", promise, 20);
  }
}
if (process.argv[1] && /audit-appeal-positive-guard/.test(process.argv[1])) main().catch((e) => { console.error(e); process.exitCode = 1; });
