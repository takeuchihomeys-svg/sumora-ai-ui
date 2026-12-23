// scripts/audit-check-result-offer.ts — 型0（judge:aix_not_reply）の2つの誘いを過去の会話に当てて、出る番と誤って出る番を数える（読むだけ・DB に書かない）
// 2026-12-11 作業員D（統括役「30日の 42番に当てて AIX の候補が出る番の数と、誤って出る番を数える」・提案 86f45e86）。当ては app/lib/check-result-offer.ts。
//   (b) STAFF_RESULT_TYPED_NUDGE: 手打ち（is_aix_generated でない）のスタッフの通ごとに、その時までの会話で staffResultTypedNudgeOf を当てる
//       → 出た通の数・ピッカー付きの数・目読み用の抜き出し（--list）。AIX で送った結果の通（比べの分母）も数える
//   (b') 42番（line_watch_turns の staff_texts に結果の言い方＝広い網）のうち、誘いが出る数（取りこぼし）
//   (a) CHECK_RESULT_AIX_OFFER: スタッフの約束の通の直後の状態で checkResultOfferOf を当てる（下書き由来は watch の draft_last で別に数える）
//       効き＝その後3日以内に結果を送った（手打ち・AIX どちらでも）／誤り＝3日以内に結果が来なかった
// 実行（夜）: npx tsx --env-file=.env.local scripts/audit-check-result-offer.ts [--days=30] [--list] [--self-test]
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { looksLikeCheckResultText, checkResultSentences, checkResultOfferOf, staffResultTypedNudgeOf, OFFER_MAX_AGE_MS, type OfferMsg } from "../app/lib/check-result-offer";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
/** 42番を数えた時の広い網（管理会社・代表・オーナーへの確認／交渉の過去形） */
export const WIDE_RESULT_RE = /(管理会社|代表|オーナー|大家|保証会社)(様)?(に|へ|と|の方に)?(確認|交渉|問い?合わせ|相談)|確認(させて頂き|させていただき)ました(ところ|が)/;
type M = { conversation_id: string; sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };

export type Tally = { typed: number; typedResult: number; nudge: number; nudgePicker: number; aixResult: number; offer: number; offerPicker: number; offerHit: number; offerHitAix: number; offerMiss: number };
/** 1会話の当て（古い順の通） */
export function tallyConversation(ms: ReadonlyArray<M>, list?: string[]): Tally {
  const t: Tally = { typed: 0, typedResult: 0, nudge: 0, nudgePicker: 0, aixResult: 0, offer: 0, offerPicker: 0, offerHit: 0, offerHitAix: 0, offerMiss: 0 };
  const msgs: OfferMsg[] = ms.map((m) => ({ sender: m.sender, text: m.text, rawCreatedAt: m.created_at }));
  const offered = new Set<string>();
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (m.sender !== "staff" || !m.text) continue;
    const before = msgs.slice(Math.max(0, i - 12), i);
    if (m.is_aix_generated) { if (looksLikeCheckResultText(m.text)) t.aixResult++; }
    else {
      t.typed++;
      if (looksLikeCheckResultText(m.text)) t.typedResult++;
      const nd = staffResultTypedNudgeOf(before, m.text, false);
      if (nd) { t.nudge++; if (nd.checkPattern) t.nudgePicker++; list?.push(`nudge ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 16)} ${nd.checkPattern ?? "-"}｜${(checkResultSentences(m.text)[0] ?? "").slice(0, 70)}`); }
    }
    // (a) この通を送った直後の状態
    const upTo = msgs.slice(Math.max(0, i - 12), i + 1);
    const of = checkResultOfferOf(upTo, null, Date.parse(m.created_at));
    if (!of) continue;
    let k = i; while (k >= 0 && ms[k].sender !== "customer") k--;
    const blockKey = `${k}`;
    if (offered.has(blockKey)) continue;
    offered.add(blockKey);
    t.offer++; if (of.checkPattern) t.offerPicker++;
    const limit = Date.parse(m.created_at) + OFFER_MAX_AGE_MS;
    const hit = ms.slice(i + 1).some((x) => x.sender === "staff" && Date.parse(x.created_at) <= limit && looksLikeCheckResultText(x.text));
    const hitAix = !hit && ms.slice(i + 1).some((x) => x.sender === "staff" && Date.parse(x.created_at) <= limit && !!x.is_aix_generated);
    if (hit) t.offerHit++; else if (hitAix) t.offerHitAix++; else t.offerMiss++;
    list?.push(`offer ${hit ? "効き" : hitAix ? "AIX" : "誤り"} ${m.conversation_id.slice(0, 8)} ${m.created_at.slice(0, 16)} ${of.checkPattern ?? "-"}（${of.topic}）`);
  }
  return t;
}

function selfTest() {
  let bad = 0; const ok = (c: boolean, msg: string) => { if (!c) { bad++; console.log(`✗ ${msg}`); } };
  const at = (min: number) => new Date(Date.parse("2026-12-09T03:00:00Z") + min * 60_000).toISOString();
  const c = "c0000000-0000";
  const ms: M[] = [
    { conversation_id: c, sender: "customer", text: "猫は飼えますか？", created_at: at(0), is_aix_generated: false },
    { conversation_id: c, sender: "staff", text: "ペットにつきまして管理会社に確認させて頂きます！！", created_at: at(5), is_aix_generated: false },
    { conversation_id: c, sender: "staff", text: "管理会社に確認させて頂きましたが、猫の飼育は出来ませんでした", created_at: at(30), is_aix_generated: false },
    { conversation_id: c, sender: "customer", text: "駐車場はありますか？", created_at: at(60), is_aix_generated: false },
    { conversation_id: c, sender: "staff", text: "駐車場につきまして確認させて頂きます", created_at: at(65), is_aix_generated: false },
  ];
  const t = tallyConversation(ms);
  ok(t.nudge === 1 && t.nudgePicker === 1, `手打ちの結果に誘い ${JSON.stringify(t)}`);
  ok(t.offer === 2 && t.offerHit === 1 && t.offerMiss === 1, `約束の後の誘い 効き1・誤り1 ${JSON.stringify(t)}`);
  ok(WIDE_RESULT_RE.test(ms[2].text!), "広い網");
  console.log(bad ? `✗ ${bad}件` : "✓ 全部"); if (bad) process.exit(1);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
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
  const list: string[] = [];
  const sum: Tally = { typed: 0, typedResult: 0, nudge: 0, nudgePicker: 0, aixResult: 0, offer: 0, offerPicker: 0, offerHit: 0, offerHitAix: 0, offerMiss: 0 };
  for (const ms of byConv.values()) {
    ms.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const t = tallyConversation(ms, flag("list") ? list : undefined);
    for (const k of Object.keys(sum) as (keyof Tally)[]) sum[k] += t[k];
  }
  // (b') 42番: watch の staff_texts に広い網の言い方がある番のうち、誘いが出る通がある番
  // 2026-12-24 W1（KB 4dfe36db・関所の頁なし）: 30日は 701行だが --days=45 で 1,055・60 で 1,486（1回の select は 1,000 で切れる）→ 全部読む
  const wt = await fetchAllRows<{ id: number; conversation_id: string; staff_texts: Array<{ text?: string }> | null; draft_last: string | null }>((a, b) => sb.from("line_watch_turns").select("id, conversation_id, staff_texts, draft_last").gte("customer_turn_at", from).order("id").range(a, b), { label: "line_watch_turns" });
  let wide = 0, wideNudge = 0, draftPromise = 0;
  for (const w of (wt ?? []) as Array<{ id: number; conversation_id: string; staff_texts: Array<{ text?: string }> | null; draft_last: string | null }>) {
    if (TEST_IDS.has(w.conversation_id)) continue;
    const texts = (w.staff_texts ?? []).map((x) => String(x?.text ?? ""));
    if (texts.some((x) => WIDE_RESULT_RE.test(x) && !/させて(頂|いただ)きます|次第/.test(x))) { wide++; if (texts.some((x) => looksLikeCheckResultText(x))) wideNudge++; }
    if (w.draft_last && /(確認|交渉)(を)?(させて(頂|いただ)き|いたし|致し)ます|次第/.test(w.draft_last)) draftPromise++;
  }
  console.log(`期間 ${days}日・会話 ${byConv.size}・通 ${rows.length}`);
  console.log(`(b) 手打ちのスタッフの通 ${sum.typed}: 結果の文 ${sum.typedResult}／誘いが出る ${sum.nudge}（ピッカー付き ${sum.nudgePicker}）。比べ: AIX で送った結果の通 ${sum.aixResult}`);
  console.log(`(b') watch の番で広い網の結果の言い方 ${wide}: 誘いの網に当たる ${wideNudge}（取りこぼし ${wide - wideNudge}）`);
  console.log(`(a) 約束の後の誘い ${sum.offer}（ピッカー付き ${sum.offerPicker}）: 3日以内に結果を送った＝効き ${sum.offerHit}／結果の文は無いが AIX を送った ${sum.offerHitAix}／どちらも無い＝誤り ${sum.offerMiss}`);
  console.log(`(a') watch で AI の最後の下書きが確認の約束の番 ${draftPromise}（下書き由来の誘いの上限）`);
  if (flag("list")) for (const l of list) console.log(l);
}
void main();
