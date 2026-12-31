// scripts/takeuchi-style-questions.ts — 竹内さんの返信の「細かい部分」と AI の下書きの違いを数え、竹内さんへの問いの候補を出す（LLM なし・DB は読むだけ・本文は出さない）
//
// 2026-12-24 作業員W1（竹内さん 12/24 13時台「竹内の返信のやり方見て、細かい部分ちゃんと理解して、そこでも分からへん部分あったら、ちゃんと全部細かいところまで俺に質問」・統括役の頼み・KB 246945a7）
//   ① 見張りの番（line_watch_turns・書き手が竹内さん）の実送信（staff_texts）と本番の下書き（draft_last）の対を、scripts/lib/takeuchi-style-diff.ts で部品ごとに比べる
//   ② 部品ごとに「違った番の数・向き・例の id」と「竹内さん自身の分かれ（全部の番）・下書きの分かれ・場面ごとの竹内さんの多い値」を出す
//   ③ 候補の種類: split（竹内さん自身が割れる＝いつどちらかを聞く）・gap（竹内さんは 7割以上で決まっているのに下書きが外れる＝決めを確かめて直す）・content（中身の違い）
//   ④ もう聞いた部品は owner_questions の dedupe_key「takeuchi-style:<部品>:…」で「問い済み」と出す（新しい番が増えたら次の候補だけ見る）
//   読むのは日付で絞った見張りの番（60日で約260行）と takeuchi_exemplars（役の並び）だけ＝昼に回してよい軽い読み。お客様の文・名前は出さない（id・会話の頭8字・部品の値だけ）
//
// 使い方:
//   候補:   npx tsx --env-file=.env.local scripts/takeuchi-style-questions.ts [--days=60] [--min=5] [--json=<置き場>]
//   1部品:  … --feature=close           （向きごとの例の id をすべて出す・場面ごとの竹内さんと下書きの分かれ）
//   範囲:   … --scope=reply（既定・スタッフが AIX を押さず返信の場面の番だけ＝文の比べが同じ土俵）／--scope=all（AIX の後の手打ちの文も入れる）
//   入れる: … --insert=<問いの JSON>     （[{topic, question, options[], recommended, why, priority, dedupe_key, source_ref, ref_watch_turn_id}]・同じ dedupe_key は入れない）
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { candidateOf, gistOf, ROLE_JA, roleSeqByScene, tallyStyle, type TurnPair } from "./lib/takeuchi-style-diff";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const DEDUPE_PREFIX = "takeuchi-style:";

type WatchRow = { id: number; conversation_id: string; customer_turn_at: string; scene_key: string | null; verdict: string | null; verdict_detail: Record<string, unknown> | null; draft_last: string | null; staff_texts: unknown };

async function main() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（見張りの表は公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });

  if (arg("insert")) {
    type Q = { topic: string; question: string; options: string[]; recommended?: string | null; why: string; priority: number; dedupe_key: string; source_ref?: string; ref_watch_turn_id?: number | null };
    const qs = JSON.parse(readFileSync(arg("insert"), "utf8")) as Q[];
    for (const q of qs) {
      if (!q.dedupe_key?.startsWith(DEDUPE_PREFIX)) throw new Error(`dedupe_key は ${DEDUPE_PREFIX} で始める: ${q.dedupe_key}`);
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) throw new Error(`選択肢は2〜4つ: ${q.dedupe_key}`);
    }
    const { data: have, error: he } = await sb.from("owner_questions").select("dedupe_key").in("dedupe_key", qs.map((q) => q.dedupe_key));
    if (he) throw new Error(he.message);
    const seen = new Set(((have ?? []) as Array<{ dedupe_key: string }>).map((r) => r.dedupe_key));
    const rows = qs.filter((q) => !seen.has(q.dedupe_key)).map((q) => ({
      kind: "question", status: "open", topic: q.topic, question: q.question, options: q.options, recommended: q.recommended ?? null, why: q.why,
      priority: q.priority, dedupe_key: q.dedupe_key, source_kind: "takeuchi_style", source_ref: q.source_ref ?? "scripts/takeuchi-style-questions.ts", ref_watch_turn_id: q.ref_watch_turn_id ?? null,
    }));
    if (!rows.length) { console.log(`入れる問いなし（${qs.length} 問とも入っている）`); return; }
    const { data, error } = await sb.from("owner_questions").insert(rows).select("id, dedupe_key, priority");
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ id: string; dedupe_key: string; priority: number }>) console.log(`入れた ${r.id.slice(0, 8)} p${r.priority} ${r.dedupe_key}`);
    console.log(`入れた ${rows.length}・もう入っていた ${seen.size}`);
    return;
  }

  const days = Number(arg("days", "60")), min = Number(arg("min", "5"));
  if (!(days > 0 && days <= 90)) throw new Error("--days は 1〜90");
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows: WatchRow[] = [];
  for (let from = 0; from < 5000; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, scene_key, verdict, verdict_detail, draft_last, staff_texts")
      .gte("customer_turn_at", since).eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).neq("verdict", "na").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as WatchRow[]));
    if ((data ?? []).length < 1000) break;
  }
  const scope = arg("scope", "reply");
  if (!["reply", "all"].includes(scope)) throw new Error("--scope は reply か all");
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  // 返信の番＝場面が「返信:」でスタッフが AIX を押していない（AIX の後の手打ちの文は AIX の画像・資料を前提に書くので、下書きと同じ土俵で比べない）
  const isReplyTurn = (r: WatchRow) => String(r.scene_key ?? "").startsWith("返信") && strs((r.verdict_detail ?? {}).staff_aix).length === 0;
  const pairs: TurnPair[] = rows.filter((r) => !isTestConversation(r.conversation_id) && !isNoLineTestConversation(r.conversation_id) && (scope === "all" || isReplyTurn(r))).map((r) => {
    const vd = r.verdict_detail ?? {};
    // 最初の連投（burst=true）だけ＝見張りの判定と同じ文。後の連投（AIX の画像の後に手で打った2通目など・burst=false）は下書きと同じ土俵でないので入れない（12/24 #12406 等 6番で「答え・内覧へ」の役目の違いを水増ししていた）
    const staff = (Array.isArray(r.staff_texts) ? r.staff_texts : []).filter((x) => (x as { burst?: boolean })?.burst !== false).map((x) => String((x as { text?: string })?.text ?? "")).filter((s) => s.trim()).join("\n");
    return {
      id: r.id, conv: r.conversation_id, scene: r.scene_key, writer: "takeuchi", verdict: r.verdict, staff, draft: r.draft_last,
      missingActs: strs(vd.missing_acts), extraActs: strs(vd.extra_acts), factDiff: vd.fact_diff === true,
    };
  }).filter((p) => p.staff.trim());
  const tallies = tallyStyle(pairs, { exPer: arg("feature") ? 50 : 3 });
  const { data: asked } = await sb.from("owner_questions").select("dedupe_key, status").like("dedupe_key", `${DEDUPE_PREFIX}%`);
  const askedOf = (f: string) => ((asked ?? []) as Array<{ dedupe_key: string; status: string }>).filter((q) => q.dedupe_key.startsWith(`${DEDUPE_PREFIX}${f}:`));

  const withDraft = pairs.filter((p) => p.draft && p.draft.trim()).length;
  console.log(`竹内さんの番 ${pairs.length}（${days}日・${scope === "reply" ? "返信の番だけ" : "AIX の後の文も"}・下書きのある番 ${withDraft}）・部品 ${tallies.length}`);
  const show = arg("feature") ? tallies.filter((t) => t.feature === arg("feature")) : tallies;
  for (const t of show) {
    const kind = candidateOf(t, min);
    const a = askedOf(t.feature);
    const tk = t.takeuchi.slice(0, 3).map((x) => `${x.v} ${x.n}`).join("・"), dr = t.draft.slice(0, 3).map((x) => `${x.v} ${x.n}`).join("・");
    console.log(`\n■ ${t.ja}（${t.feature}）違った番 ${t.diffTurns}／${withDraft}・候補 ${kind}${a.length ? `・問い済み ${a.length}（${a.map((q) => q.status).join(",")}）` : ""}`);
    if (t.takeuchiN) console.log(`  竹内さん（${t.takeuchiN}番）: ${tk}・多い方 ${pct(t.topShare)}｜下書き（${t.draftN}番）: ${dr}`);
    for (const d of t.byDir.slice(0, arg("feature") ? 50 : 4)) console.log(`  ${gistOf(t.feature, d.dir)}: ${d.n}番  例 ${d.ex.join("・")}`);
    if (arg("feature")) for (const sc of [...new Set(pairs.map((p) => p.scene ?? "場面なし"))]) {
      const ps = pairs.filter((p) => (p.scene ?? "場面なし") === sc);
      const st = tallyStyle(ps).find((x) => x.feature === t.feature);
      if (st && st.takeuchiN >= 4) console.log(`  [${sc}] 竹内さん ${st.takeuchi.slice(0, 3).map((x) => `${x.v} ${x.n}`).join("・")}｜下書き ${st.draft.slice(0, 3).map((x) => `${x.v} ${x.n}`).join("・")}｜違い ${st.diffTurns}`);
    }
    if (kind === "split" && t.byScene.length) console.log(`  場面ごとの竹内さんの多い値: ${t.byScene.slice(0, 6).map((s) => `${s.scene}=${s.top} ${pct(s.share)}（${s.n}）`).join("／")}`);
  }
  if (!arg("feature")) {
    // 役目の並び（KB e94d6d27・56c23502 の①）: 場面ごとに竹内さんと下書きの多い並びと、役目のある番の割合の差（15ポイント以上だけ）
    console.log("\n■ 役目の並び（場面ごと・竹内さん｜下書き）");
    for (const r of roleSeqByScene(pairs)) {
      const gap = r.roleShare.filter((x) => Math.abs(x.takeuchi - x.draft) >= 0.15).map((x) => `${ROLE_JA[x.role] ?? x.role} 竹内さん ${pct(x.takeuchi)}・下書き ${pct(x.draft)}`);
      console.log(`  [${r.scene}] ${r.n}番: 竹内さん ${r.takeuchi.map((x) => `${x.v}（${x.n}）`).join("／")}｜下書き ${r.draft.map((x) => `${x.v}（${x.n}）`).join("／")}${gap.length ? `\n    差: ${gap.join("／")}` : ""}`);
    }
  }
  if (arg("json")) {
    writeFileSync(arg("json"), JSON.stringify({ at: new Date().toISOString(), days, turns: pairs.length, withDraft, tallies: tallies.map((t) => ({ ...t, kind: candidateOf(t, min), asked: askedOf(t.feature).length })) }, null, 1));
    console.log(`\n書いた: ${arg("json")}（本文なし・id と部品の値だけ）`);
  }
  // 役の並び（takeuchi_exemplars）: 場面ごとに締め（close）・安心（trust）の役がある割合（問いの数の裏付けに使う）
  const { data: ex } = await sb.from("takeuchi_exemplars").select("scene, sentences").limit(1000);
  const sc = new Map<string, { n: number; close: number; trust: number }>();
  for (const r of (ex ?? []) as Array<{ scene: string | null; sentences: unknown }>) {
    const roles = (Array.isArray(r.sentences) ? r.sentences : []).map((s) => String((s as { role?: string })?.role ?? ""));
    const c = sc.get(r.scene ?? "-") ?? { n: 0, close: 0, trust: 0 };
    c.n++; if (roles.includes("close")) c.close++; if (roles.includes("trust")) c.trust++;
    sc.set(r.scene ?? "-", c);
  }
  console.log(`\n手本（takeuchi_exemplars ${(ex ?? []).length}通）の役: ${[...sc.entries()].sort((a, b) => b[1].n - a[1].n).map(([s, c]) => `${s} ${c.n}通（締め ${c.close}・安心 ${c.trust}）`).join("／")}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
