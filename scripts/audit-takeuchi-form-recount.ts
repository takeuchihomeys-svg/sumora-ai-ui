// scripts/audit-takeuchi-form-recount.ts — 竹内さんの書き方の型（10/08 に手打ち 1,896通で取った物）を最新の LINE で数え直す（読むだけ・LLM なし）
//
// 2026-12-04 作業員D（竹内さんの承認 12/04 夕「おねがい」・統括役の頼み）: 10/08 の物差しと同じ数え方で、10/08 まで／10/09 から今日／全期間を並べる。
//   対象: messages.staff_writer='takeuchi' かつ AIX でない（is_aix_generated が true でない）・テストの会話を除く。
//   物差し（app/lib/takeuchi-reply-form-r13.ts・takeuchi-wording-r11.ts・sent-shape.ts と同じ形）:
//     ①何卒の率（全体・本文の最後の形ごと・お客様の発言の場面ごと）②了承だけへの返しの開口語と何卒 ③検討中を閉じる（誘わない）
//     ④何時でも／いつでも ⑤約束の文末の「ね」・文末の「ね」全部 ⑥さん達 ⑦形（行・空行・1行の字数）
//     ＋新しい形の候補: 開口の1行・締めの1行の多い順（前と今で増えた物）
//   出すのは数だけ（名前・会話 id は出さない）。全件読みは夜（22時〜）に回す（営業時間は --days=7 で試すだけ）
// 実行: npx tsx --env-file=.env.local scripts/audit-takeuchi-form-recount.ts [--split=2026-10-09] [--days=400] [--json=<出力>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isTestConversation } from "../app/lib/test-conversations";
import { isAckOnlyAgree } from "../app/lib/takeuchi-reply-form-r13";
import { customerSceneOf, type CustomerScene } from "../app/lib/sent-shape";
import { isShortAckOnly } from "../app/lib/previous-send-note";
import { isConditionFormMessage } from "../app/lib/reply-context";
import { sentencesOf } from "../app/lib/text-diff-types";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const SPLIT = Date.parse(`${arg("split", "2026-10-09")}T00:00:00+09:00`);
const DAYS = Number(arg("days", "400"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type Msg = { conversation_id: string; sender: string; created_at: string; text: string | null; is_aix_generated: boolean | null; staff_writer: string | null };
const NANI = /何卒(?:よろしく|宜しく)お願い(?:致します|いたします|します)/;
const QUESTION_END = /(?:でしょうか|ますか|ませんか|ですか)[😊😌🙇✨！!？?。\s]*$/;
const SASHU_END = /ご査収/;
const FACT_END = /(?:となります|ございます)[😊😌🙇✨！!。\s]*$/;
const OKIGARU_END = /お気軽に/;
const ZENRYOKU = /全力でサポートさせて(?:頂|いただ)きます/;
const PROMISE_NE = /(?:(?:頂|いただ)きます|(?:致|いた)します)ね(?=[！!。、😊😌🌟✨\s]|$)/;
const ANY_NE_END = /ね[😊😌🙇✨！!。\s]*$/m;
const INVITE = /内覧|ご案内|お申込|申込|ご都合|日程|何日|何時頃|お気に召されましたら/;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const normLine = (s: string) => s.normalize("NFKC").replace(/[^\n]{0,15}?(?:さん|様)(?=[、,!！\s]|お世話|はじめ|ご連絡|$)/, "〇〇さん").replace(/\d+/g, "N").replace(/[😊😌🙇✨🌟❤️♪]/gu, "").trim().slice(0, 30);

type Bucket = {
  n: number; convs: Set<string>; nani: number;
  byEnd: Record<string, [number, number]>; byScene: Record<string, [number, number]>;
  ack: { n: number; haiEmoji: number; hai: number; nani: number };
  cons: { n: number; noInvite: number };
  itsu: { nanji: number; itsudemo: number };
  ne: { promise: number; any: number };
  santachi: number;
  lines: number[]; blankMulti: [number, number]; lineChars: number[];
  open: Map<string, number>; close: Map<string, number>;
};
const mk = (): Bucket => ({ n: 0, convs: new Set(), nani: 0, byEnd: {}, byScene: {}, ack: { n: 0, haiEmoji: 0, hai: 0, nani: 0 }, cons: { n: 0, noInvite: 0 }, itsu: { nanji: 0, itsudemo: 0 }, ne: { promise: 0, any: 0 }, santachi: 0, lines: [], blankMulti: [0, 0], lineChars: [], open: new Map(), close: new Map() });
const inc = (o: Record<string, [number, number]>, k: string, hit: boolean) => { const v = o[k] ?? [0, 0]; v[0]++; if (hit) v[1]++; o[k] = v; };

(async () => {
  const msgs: Msg[] = [];
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  for (let i = 0; ; i += 1000) {
    const r = await sb.from("messages").select("conversation_id, sender, created_at, text, is_aix_generated, staff_writer")
      .gte("created_at", since).in("sender", ["staff", "customer"]).order("created_at", { ascending: true }).range(i, i + 999);
    if (r.error) throw new Error(r.error.message);
    msgs.push(...((r.data ?? []) as Msg[]));
    if ((r.data ?? []).length < 1000) break;
  }
  const by = new Map<string, Msg[]>();
  for (const m of msgs) { if (isTestConversation(m.conversation_id)) continue; if (!by.has(m.conversation_id)) by.set(m.conversation_id, []); by.get(m.conversation_id)!.push(m); }
  const B = { before: mk(), after: mk(), all: mk() };
  for (const [cid, ms] of by) {
    let lastCustomer: string | null = null; let firstStaff = true;
    for (const m of ms) {
      if (m.sender === "customer") { lastCustomer = m.text ?? ""; continue; }
      const text = (m.text ?? "").trim();
      if (m.staff_writer !== "takeuchi" || m.is_aix_generated || !text || /^\[(?:画像|動画|スタンプ|ファイル)\]/.test(text)) { if (text) firstStaff = false; continue; }
      const scene: CustomerScene | "初回" = firstStaff ? "初回" : customerSceneOf(lastCustomer, { isConditionForm: isConditionFormMessage, isShortAck: isShortAckOnly });
      firstStaff = false;
      const lines = text.split("\n");
      const body = lines.filter((l) => l.trim() && !NANI.test(l));
      const lastBody = body[body.length - 1] ?? "";
      const end = QUESTION_END.test(lastBody) ? "質問" : SASHU_END.test(lastBody) ? "ご査収" : FACT_END.test(lastBody) ? "事実" : OKIGARU_END.test(lastBody) ? "お気軽に" : ZENRYOKU.test(lastBody) ? "全力でサポート" : "その他";
      const hasNani = NANI.test(text);
      const ack = isAckOnlyAgree(lastCustomer);
      const considering = !!lastCustomer && /検討(?:します|させて|致します|いたします|して(?:から|み))/.test(lastCustomer);
      const sents = sentencesOf(text).length;
      for (const b of [Date.parse(m.created_at) < SPLIT ? B.before : B.after, B.all]) {
        b.n++; b.convs.add(cid); if (hasNani) b.nani++;
        inc(b.byEnd, end, hasNani); inc(b.byScene, String(scene), hasNani); if (end === "全力でサポート") inc(b.byEnd, scene === "初回" ? "全力でサポート・初回" : "全力でサポート・初回以外", hasNani); if (ack) inc(b.byEnd, /😊/.test(lines[0]) ? "了承・開口に絵文字" : "了承・開口に絵文字なし", hasNani);
        if (ack) { b.ack.n++; if (/^はい😊！！/.test(text)) b.ack.haiEmoji++; else if (/^はい[！!]/.test(text)) b.ack.hai++; if (hasNani) b.ack.nani++; }
        if (considering) { b.cons.n++; if (!INVITE.test(text)) b.cons.noInvite++; }
        b.itsu.nanji += (text.match(/何時でも/g) ?? []).length; b.itsu.itsudemo += (text.match(/いつでも/g) ?? []).length;
        if (PROMISE_NE.test(text)) b.ne.promise++; if (ANY_NE_END.test(text)) b.ne.any++;
        if (/さん達|さんたち/.test(text)) b.santachi++;
        b.lines.push(lines.length);
        if (sents >= 3) { b.blankMulti[0]++; if (/\n\s*\n/.test(text)) b.blankMulti[1]++; }
        for (const l of lines) if (l.trim()) b.lineChars.push(l.length);
        const o = normLine(lines.find((l) => l.trim()) ?? ""), c = normLine(lastBody);
        if (o) b.open.set(o, (b.open.get(o) ?? 0) + 1); if (c) b.close.set(c, (b.close.get(c) ?? 0) + 1);
      }
    }
  }
  const med = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const p90 = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]; };
  const sum = (b: Bucket) => ({
    n: b.n, convs: b.convs.size, nani: pct(b.nani, b.n),
    byEnd: Object.fromEntries(Object.entries(b.byEnd).map(([k, [n, h]]) => [k, { n, nani: pct(h, n) }])),
    byScene: Object.fromEntries(Object.entries(b.byScene).map(([k, [n, h]]) => [k, { n, nani: pct(h, n) }])),
    ack: { n: b.ack.n, haiEmoji: pct(b.ack.haiEmoji, b.ack.n), hai: pct(b.ack.hai, b.ack.n), nani: pct(b.ack.nani, b.ack.n) },
    considering: { n: b.cons.n, noInvite: pct(b.cons.noInvite, b.cons.n) },
    itsu: b.itsu, ne: b.ne, santachi: b.santachi,
    shape: { linesMed: med(b.lines), blank3plus: pct(b.blankMulti[1], b.blankMulti[0]), lineCharsP90: p90(b.lineChars) },
    topOpen: [...b.open].sort((x, y) => y[1] - x[1]).slice(0, 12), topClose: [...b.close].sort((x, y) => y[1] - x[1]).slice(0, 12),
  });
  const out = { at: new Date().toISOString(), split: new Date(SPLIT).toISOString(), before: sum(B.before), after: sum(B.after), all: sum(B.all) };
  const jf = arg("json", ""); if (jf) writeFileSync(jf, JSON.stringify(out, null, 1));
  const row = (k: string, f: (s: ReturnType<typeof sum>) => unknown) => console.log(`${k.padEnd(28)} 前 ${JSON.stringify(f(out.before))}｜今 ${JSON.stringify(f(out.after))}｜全 ${JSON.stringify(f(out.all))}`);
  console.log(`=== 竹内さんの手打ち（前＝${arg("split", "2026-10-09")} より前／今＝それ以後）===`);
  row("通数・会話数", (s) => [s.n, s.convs]);
  row("①何卒の率（全体）", (s) => s.nani);
  for (const k of ["質問", "ご査収", "事実", "お気軽に", "全力でサポート", "全力でサポート・初回", "全力でサポート・初回以外", "了承・開口に絵文字", "了承・開口に絵文字なし", "その他"]) row(`①何卒・本文の最後=${k}`, (s) => s.byEnd[k] ?? null);
  for (const k of ["初回", "短い了承・お礼", "質問", "申込・審査・書類", "検討中・一時保留", "条件提示", "条件フォーム受領", "内覧の話", "その他"]) row(`①何卒・場面=${k}`, (s) => s.byScene[k] ?? null);
  row("②了承だけへの返し", (s) => s.ack);
  row("③検討中を誘わず閉じる", (s) => s.considering);
  row("④何時でも／いつでも", (s) => s.itsu);
  row("⑤文末の「ね」（約束・全部）", (s) => s.ne);
  row("⑥さん達", (s) => s.santachi);
  row("⑦形（行の中央・3文以上の空行率・1行の字数 p90）", (s) => s.shape);
  console.log("\n開口の1行（今の多い順）:"); for (const [k, v] of out.after.topOpen) console.log(`  ${v}  ${k}`);
  console.log("締めの1行（今の多い順）:"); for (const [k, v] of out.after.topClose) console.log(`  ${v}  ${k}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
