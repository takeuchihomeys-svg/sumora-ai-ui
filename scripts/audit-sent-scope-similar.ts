// scripts/audit-sent-scope-similar.ts — 「送った物の中から〇〇」を条件の変更と読んだ外れ（会話 3bc32fb5・12/08 18:40）と同じ型が他に無いかを洗い出す（読むだけ・LLM なし・費用 0）
// 2026-12-09 作業員F（竹内さん「これほかにもこんなことおきていないか。類似の部分もしらべていくかたちで」・KB 00a691b7）
//
// 型（1番ずつ1つに振る・本文と名前は出さない＝会話の頭8字・時刻・型・数だけ。--show で本文の頭を手元にだけ出す）
//   A 範囲の読み違い: お客様が送った範囲の語（ピックアップされてるとこから・この中で・送ってもらった物件で 等）＋属性（設備・家賃・初期費用・駅徒歩・ペット・階・間取り・入居日・募集状況…）
//       → ブレインが condition_change_type を立てた番（条件の変更・探し直しと読んだ）
//   B 逆向き: 指し示しの守り（brain-cond-object-guard.brainCondPointsAtObject）が当たる番なのに、スタッフ（竹内さん本人）は条件の約束・新しい物件出しをした番（守りの誤り）
//   C 対象の読み違い: お客様が持ち込んだ物件（画像・URL・資料）／「ここは・この物件」の指し示しに、ブレインが condition_change_type を立てた番
//   D 答える AIX が無い: 送った範囲の問いで、ブレインは返信（AIX なし）・スタッフは AIX（どの AIX か＝答えに使った AIX を数える）／スタッフも手打ちで答えた番（AIX の候補）
//   E 送った範囲の問いで、ブレインもスタッフも条件と読まなかった番（正しく読めた側の数・物差しの分母）
//   ほかに: 条件の書き換えが起きたか（番の後 15分の property_condition_history）・下書きが「新たに／ご条件で…ピックアップ」を書いたか
//
// 実行（昼は --days=2 まで・長い窓は 22時〜翌8時）:
//   npx tsx --env-file=.env.local scripts/audit-sent-scope-similar.ts --days=2
//   npx tsx --env-file=.env.local scripts/audit-sent-scope-similar.ts --days=120 --json=scripts/.replay-out/sent-scope-similar-120.json
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { brainCondPointsAtObject } from "../app/lib/brain-cond-object-guard";
import { sentScopeAttrOf, SENT_SCOPE_WIDE_RE } from "../app/lib/sent-scope-attr";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "2"));
const SHOW = process.argv.includes("--show");
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ");
const hour = Number(new Date(Date.now() + 9 * 3600_000).toISOString().slice(11, 13));
if (days > 3 && hour >= 9 && hour < 22 && !process.argv.includes("--daytime-ok")) {
  console.error(`昼（JST 9〜22時）は --days=3 まで（今 ${hour}時）。長い窓は 22時より後に流す`);
  process.exit(2);
}

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const since = new Date(Date.now() - days * 86_400_000).toISOString();

// 候補を見つける広い網（SQL の ~ ・POSIX）。本番の網（SENT_SCOPE_RE）より広い＝見つける側。型の判定は TS の側
const SCOPE_SQL = "(ピックアップ|ピック|送って|送られ|おくって|紹介して|提案して|頂いた|いただいた|もらった|くれた|この|その|上記|今回|候補|さっき|先ほど|前回|今まで).{0,14}(中|とこ|ところ|やつ|物件|お部屋|部屋)(で|から|に|の|は|って)";
const PICKUP_PROMISE_RE = /ピックアップ(?:して|させて)[^。\n]{0,20}(?:お送り|送らせ)|新たに[^。\n]{0,20}(?:ピックアップ|探|お送り)|ご条件で[^。\n]{0,40}(?:ピックアップ|探)|(?:お部屋|物件)探し[^。\n]{0,10}(?:させて|致し)|出次第[^。\n]{0,12}お送り/;
const DRAFT_NEW_SEARCH_RE = /新たに[^。\n]{0,30}(?:ピックアップ|探|お送り)|ご条件で[^。\n]{0,60}(?:ピックアップ|探)/;

type Dec = { id: string; conversation_id: string; created_at: string; analyzed_msg_ts: string | null; suggested_action: string | null; suggested_reply_mode: string | null; suggested_check_pattern: string | null; digest: Record<string, unknown> | null };
type Watch = { id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null; decision_id: string | null; draft_first: string | null; staff_texts: Array<{ at: string; text: string }> | null; staff_aix: Array<{ at: string; aix_type: string; check_pattern: string | null; sub: string | null; by: string | null }> | null; verdict: string | null; brain_action: string | null; brain_reply_mode: string | null };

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

function staffOf(w: Watch | null): { kind: string; detail: string } {
  if (!w) return { kind: "見張りなし", detail: "" };
  const aix = (w.staff_aix ?? []).filter((a) => a.by !== "auto");
  const texts = (w.staff_texts ?? []).map((s) => String(s.text ?? "")).filter((t) => t && t !== "[画像]");
  if (aix.length) return { kind: `AIX:${aix[0].aix_type}${aix[0].check_pattern ? `/${aix[0].check_pattern}` : ""}`, detail: aix.map((a) => `${a.aix_type}${a.check_pattern ? `/${a.check_pattern}` : ""}${a.sub ? `(${a.sub})` : ""}`).join("・") };
  if (!texts.length) return { kind: "スタッフの一手なし", detail: "" };
  const all = texts.join("\n");
  if (PICKUP_PROMISE_RE.test(all)) return { kind: "返信:探す約束", detail: all.slice(0, 80) };
  return { kind: "返信:答え", detail: all.slice(0, 80) };
}

(async () => {
  // ① ブレインの判断（窓の全部・digest だけ）
  const decs = (await pageAll<Dec>((f, t) => sb.from("brain_decision_logs")
    .select("id, conversation_id, created_at, analyzed_msg_ts, suggested_action, suggested_reply_mode, suggested_check_pattern, digest")
    .gte("created_at", since).order("created_at").range(f, t))).filter((d) => !isTestConversation(d.conversation_id));
  // ② 送った範囲の語のお客様の発言（広い網）
  const scopeMsgs = (await pageAll<{ conversation_id: string; created_at: string; text: string }>((f, t) => sb.from("messages")
    .select("conversation_id, created_at, text").eq("sender", "customer").gte("created_at", since)
    .filter("text", "match", SCOPE_SQL).order("created_at").range(f, t))).filter((m) => !isTestConversation(m.conversation_id));
  // ③ 見張りの番
  const watches = (await pageAll<Watch>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, decision_id, draft_first, staff_texts, staff_aix, verdict, brain_action, brain_reply_mode")
    .gte("customer_turn_at", since).order("customer_turn_at").range(f, t))).filter((w) => !isTestConversation(w.conversation_id));
  const watchByDec = new Map(watches.filter((w) => w.decision_id).map((w) => [w.decision_id!, w]));
  const watchesByConv = new Map<string, Watch[]>();
  for (const w of watches) watchesByConv.set(w.conversation_id, [...(watchesByConv.get(w.conversation_id) ?? []), w]);
  const decsByConv = new Map<string, Dec[]>();
  for (const d of decs) decsByConv.set(d.conversation_id, [...(decsByConv.get(d.conversation_id) ?? []), d]);

  const condOf = (d: Dec | null) => { const c = d?.digest?.cond; return typeof c === "string" && c && c !== "none" ? c : null; };
  // 候補の番: cond が立った判断 ＋ 送った範囲の語の発言の直後の判断
  const cand = new Map<string, { dec: Dec | null; watch: Watch | null; conv: string; at: string; fromScopeMsg: boolean }>();
  for (const d of decs) if (condOf(d)) cand.set(d.id, { dec: d, watch: watchByDec.get(d.id) ?? null, conv: d.conversation_id, at: d.analyzed_msg_ts ?? d.created_at, fromScopeMsg: false });
  for (const m of scopeMsgs) {
    const at = Date.parse(m.created_at);
    const d = (decsByConv.get(m.conversation_id) ?? []).find((x) => { const a = Date.parse(x.analyzed_msg_ts ?? x.created_at); return a >= at - 1000 && a <= at + 30 * 60_000; }) ?? null;
    const w = (watchesByConv.get(m.conversation_id) ?? []).find((x) => Date.parse(x.customer_turn_at) <= at + 1000 && Date.parse(x.customer_last_at ?? x.customer_turn_at) >= at - 1000) ?? (d ? watchByDec.get(d.id) ?? null : null);
    const key = d?.id ?? `msg:${m.conversation_id}:${m.created_at}`;
    const prev = cand.get(key);
    cand.set(key, { dec: d, watch: prev?.watch ?? w, conv: m.conversation_id, at: d?.analyzed_msg_ts ?? m.created_at, fromScopeMsg: true });
  }

  type Row = { conv8: string; at: string; type: string; attr: string; reason: string | null; scopeWord: string | null; sentCount: number; cond: string | null; shift: string | null; brainAix: string | null; brainMode: string | null; rdir: string | null; staff: string; staffDetail: string; draftNewSearch: boolean; condWrite: string[]; cause: string; text?: string };
  const rows: Row[] = [];
  for (const c of cand.values()) {
    // 番の本文（未返信のお客様の発言の束）: 見張りの番の範囲、無ければ判断の前 15分
    const w = c.watch;
    const from = w ? w.customer_turn_at : new Date(Date.parse(c.at) - 15 * 60_000).toISOString();
    const to = w ? (w.customer_last_at ?? w.customer_turn_at) : c.at;
    const { data: ms } = await sb.from("messages").select("text, created_at, image_url").eq("conversation_id", c.conv).eq("sender", "customer")
      .gte("created_at", new Date(Date.parse(from) - 1000).toISOString()).lte("created_at", new Date(Date.parse(to) + 1000).toISOString()).order("created_at").limit(30);
    const text = ((ms ?? []) as Array<{ text: string | null; image_url: string | null }>).map((m) => m.text ?? (m.image_url ? "[画像]" : "")).filter(Boolean).join("\n");
    if (!text.trim()) continue;
    const { count: sentCount } = await sb.from("sent_properties").select("id", { count: "exact", head: true }).eq("conversation_id", c.conv).lt("sent_at", from);
    const sent = sentCount ?? 0;
    const cond = condOf(c.dec);
    const dg = (c.dec?.digest ?? {}) as Record<string, unknown>;
    const reason = brainCondPointsAtObject(text, { sentAny: sent > 0 });
    const scope = SENT_SCOPE_WIDE_RE.exec(text.normalize("NFKC"));
    const attr = sentScopeAttrOf(text);
    const st = staffOf(w);
    const staffCondPromise = st.kind === "返信:探す約束" || /AIX:property_(?:send|recommendation|search)/.test(st.kind);
    const brainAix = (c.dec?.suggested_action || (typeof dg.aix === "string" ? dg.aix : "")) || null;
    const brainReply = !brainAix || c.dec?.suggested_reply_mode !== "aix";
    // 条件の書き換え（番の後 15分の履歴）
    let condWrite: string[] = [];
    {
      const { data: conv } = await sb.from("conversations").select("property_customer_id").eq("id", c.conv).maybeSingle();
      const pcid = (conv as { property_customer_id?: string } | null)?.property_customer_id;
      if (pcid) {
        const { data: h } = await sb.from("property_condition_history").select("changed_field, created_at").eq("property_customer_id", pcid)
          .gte("created_at", new Date(Date.parse(c.at) - 60_000).toISOString()).lte("created_at", new Date(Date.parse(c.at) + 15 * 60_000).toISOString()).limit(20);
        condWrite = [...new Set(((h ?? []) as Array<{ changed_field: string }>).map((x) => x.changed_field))];
      }
    }
    const draftNewSearch = DRAFT_NEW_SEARCH_RE.test(w?.draft_first ?? "");
    let type: string; let cause = "";
    if (reason && staffCondPromise && cond) { type = "B 逆向き（守りが当たるのにスタッフは条件の約束）"; cause = "守りの誤り候補"; }
    else if (cond && (reason === "brought" || reason === "point_at") && !(scope && sent > 0)) { type = `C 対象の読み違い（${reason === "brought" ? "持ち込み" : "指し示し"}に条件の変更）`; cause = staffCondPromise ? "（スタッフも条件の約束＝外れでない）" : "② 場面の読み違い"; }
    else if (cond && scope && sent > 0) { type = "A 範囲の読み違い（送った範囲の問いに条件の変更）"; cause = staffCondPromise ? "（スタッフも条件の約束＝外れでない）" : st.kind.startsWith("AIX:") ? "② 場面の読み違い＋③ AIX の番を返信" : "② 場面の読み違い"; }
    else if (cond && scope && sent === 0) { type = "A0 範囲の語あり・送付の記録 0（材料）"; cause = "① 送った記録が届いていない？"; }
    else if (!cond && scope && sent > 0 && brainReply && st.kind.startsWith("AIX:")) { type = "D 答える AIX が無い／返信にした（送った範囲の問い・スタッフは AIX）"; cause = "③ AIX の番を返信"; }
    else if (!cond && scope && sent > 0) { type = "E 送った範囲の問い・条件と読まなかった"; cause = st.kind === "返信:答え" && attr !== "比べ・選ぶ" ? "（手打ちで答えた＝AIX の候補か見る）" : ""; }
    else if (cond) { type = "Z 条件の変更（範囲・指し示しの語なし）"; cause = ""; }
    else continue;
    if (type.startsWith("Z") && !process.argv.includes("--with-z")) continue;
    rows.push({ conv8: c.conv.slice(0, 8), at: jst(c.at), type, attr, reason, scopeWord: scope?.[0] ?? null, sentCount: sent, cond, shift: typeof dg.shift === "string" ? dg.shift : null, brainAix, brainMode: c.dec?.suggested_reply_mode ?? null, rdir: typeof dg.rdir === "string" ? dg.rdir : null, staff: st.kind, staffDetail: st.detail, draftNewSearch, condWrite, cause, text: text.slice(0, 120) });
  }

  // 同じ番に判断が何本もある（作り直し・層）→ 会話×本文で1番にまとめる（見張りの一手がある方を残す）
  { const seen = new Map<string, Row>(); for (const r of rows) { const k = `${r.conv8}|${(r.text ?? "") || r.at.slice(0, 13)}|${r.type}`; const p = seen.get(k); if (!p || (p.staff === "見張りなし" && r.staff !== "見張りなし")) seen.set(k, r); } rows.splice(0, rows.length, ...seen.values()); }
  rows.sort((a, b) => a.type.localeCompare(b.type) || a.at.localeCompare(b.at));
  console.log(`■ 送った範囲・対象の読み違いの洗い出し（${days}日・判断 ${decs.length}・範囲の語の発言 ${scopeMsgs.length}・見張り ${watches.length}）`);
  const types = [...new Set(rows.map((r) => r.type))];
  console.log("\n| 型 | 件数 | 下書きが探し直し | 条件の書き換え | スタッフの一手（多い順） |\n|---|---|---|---|---|");
  for (const t of types) {
    const ys = rows.filter((r) => r.type === t);
    const sk = new Map<string, number>(); for (const y of ys) sk.set(y.staff, (sk.get(y.staff) ?? 0) + 1);
    console.log(`| ${t} | ${ys.length} | ${ys.filter((y) => y.draftNewSearch).length} | ${ys.filter((y) => y.condWrite.length).length} | ${[...sk].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")} |`);
  }
  console.log("\n1番ずつ（会話の頭8字・時刻・属性・守りの理由・送付数・ブレイン cond/shift/aix/mode/rdir・スタッフ・下書き・条件の書き換え・元）");
  for (const r of rows) console.log(`  [${r.type.split(" ")[0]}] ${r.conv8} ${r.at} 属性=${r.attr} 守り=${r.reason ?? "—"} 送付=${r.sentCount} cond=${r.cond ?? "—"}/${r.shift ?? "—"} aix=${r.brainAix ?? "—"}/${r.brainMode ?? "—"} rdir=${r.rdir ?? "—"} → ${r.staff}${r.draftNewSearch ? " 下書き=探し直し" : ""}${r.condWrite.length ? ` 書換=${r.condWrite.join(",")}` : ""} ${r.cause}${SHOW && r.text ? `\n      「${r.text.replace(/\n/g, " / ")}」${r.staffDetail ? `\n      staff: ${r.staffDetail.replace(/\n/g, " / ")}` : ""}` : ""}`);
  const json = arg("json");
  if (json) { writeFileSync(json, JSON.stringify(SHOW ? rows : rows.map(({ text: _t, staffDetail: _s, ...r }) => r), null, 1)); console.log(`\n→ ${json}`); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
