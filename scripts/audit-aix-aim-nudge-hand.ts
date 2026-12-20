// scripts/audit-aix-aim-nudge-hand.ts — AIX_BRAIN_AIM_NUDGE の数え直し（手打ちの誘いも正解・前の誘いに入れる）と、初めての2通目の条件の当て（読むだけ・LLM なし）
// 2026-12-09 作業員L2（台帳 #796・87e7dba6 の読み直し）。
//   分かった事: 竹内さんは AIX の2通目に誘いを入れず、1〜26分後に手打ちの別の通で誘う事が多い（初めての2通目で誘いなしと数えた 35 のうち 24）。
//   ここでは audit-aix-aim-nudge.ts の写し（--cache・竹内さん本人の AIX の送信）に、会話ごとに1回だけ読んだ通（送る30日前〜30分後）と sent_properties を足して数える。
//   正解＝AIX の通の中の誘い、無ければ送った後30分以内・間にお客様の発言なしの手打ちの誘い（prevSecondInviteFromMessages と同じ門）。
//   初めての番の条件（統括役 12/09 の案）: 物件1〜3件・大阪府内・深夜でない・空きあり→内覧／入居まで約7日以内か「1部屋のみ」→申込。物件の数は sent_properties（画像のカードでも数えられる）。
//   本文はファイルに出さない（写しは scratchpad・git に入れない）。画面には id8 と数だけ。
// 実行: npx tsx --env-file=.env.local scripts/audit-aix-aim-nudge-hand.ts --cache=<audit-aix-aim-nudge の写し> --aug=<足した写しの置き場（scratchpad）> [--rule=v1|v2]
//   v1＝物件1〜3件・府内・深夜でない・空きあり→内覧／入居7日以内か1部屋のみ→申込（案1）。v2＝初めては内覧・深夜だけ外す（案2）
import { createClient } from "@supabase/supabase-js";
import { outOfAreaInTexts } from "../app/lib/company-facts";
import { isAckOnlyTurn } from "../app/lib/ack-topic-scope";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolveAimNudgeKind, applyAimNudge, prevSecondInviteFromMessages, inviteKindOfText, HAS_VIEWING_INVITE_RE, HAS_APPLY_PUSH_RE, HAND_INVITE_WINDOW_MS, type AimNudgeKind, type NudgeMsg } from "../app/lib/aix-aim-nudge";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const CACHE = arg("cache"), AUG = arg("aug"), RULE = arg("rule", "v1");
const CLOSING = /ご査収ください|お気軽にお申し付けください|お気軽にご連絡ください/;
type Row = { conv: string; type: string; at: string; status: string | null; texts: string[]; turn: string; node?: string | null; branch?: string | null; viewSched?: boolean };
type Msg = { sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null };
type Aug = Record<string, { msgs: Msg[]; sp: { sent_at: string; recruitment_status: string | null; property_name: string | null }[] }>;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");

/** 入居までの日数（お客様の条件の文から・決まらない時 null・未定は 999） */
export function moveInDays(text: string, atMs: number): number | null {
  const at = new Date(atMs);
  const seg = text.match(/(?:入居[^\n]{0,12}?(?:時期)?[】\]）)]?\s*[⇒→:：]?\s*|^①\s*)([^\n]{1,20})/m)?.[1];
  if (!seg) return null;
  if (/即|すぐ|出来るだけ早|できるだけ早|なるべく早|早めに|急ぎ/.test(seg)) return 7;
  if (/未定|良い物件があれば|いい物件があれば/.test(seg)) return 999;
  if (/今年中|年内/.test(seg)) return Math.round((Date.UTC(at.getUTCFullYear(), 11, 31) - atMs) / 864e5);
  const d = seg.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})/);
  const m = seg.match(/(来年)?\s*(\d{1,2})\s*月\s*(上旬|初|頭|中旬|中|下旬|末)?/);
  if (!m && !d) return null;
  const mon = d ? +d[1] : +m![2]; let y = at.getUTCFullYear(); if (m?.[1] || mon < at.getUTCMonth() + 1) y++;
  const day = d ? +d[2] : /上旬|初|頭/.test(m![3] ?? "") ? 5 : /下旬|末/.test(m![3] ?? "") ? 25 : 15;
  return Math.round((Date.UTC(y, mon - 1, day) - atMs) / 864e5);
}
const OUT_OF_OSAKA = /兵庫駅|神戸|元町|西宮|芦屋|明石|姫路|京都|奈良|和歌山|滋賀/; // 尼崎・三ノ宮は内覧可（fact_viewing_area）
const NOT_VACANT = /2番手|お申込(?:が)?(?:は)?(?:い|入)って|募集(?:が)?終了|募集に出ていない|退去予定|完成予定/;

(async () => {
  const rows: Row[] = JSON.parse(readFileSync(CACHE, "utf8"));
  rows.sort((a, b) => a.at.localeCompare(b.at));
  let aug: Aug = AUG && existsSync(AUG) ? JSON.parse(readFileSync(AUG, "utf8")) : {};
  const convs = [...new Set(rows.map((r) => r.conv))].filter((c) => !aug[c]);
  for (const c of convs) {
    const ts = rows.filter((r) => r.conv === c).map((r) => Date.parse(r.at));
    const from = new Date(Math.min(...ts) - 30 * 864e5).toISOString(), to = new Date(Math.max(...ts) + 31 * 60e3).toISOString();
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", c).gte("created_at", from).lte("created_at", to).order("created_at").limit(2000);
    const { data: sp } = await sb.from("sent_properties").select("sent_at, recruitment_status, property_name").eq("conversation_id", c).lte("sent_at", to).limit(300);
    aug[c] = { msgs: (ms ?? []) as Msg[], sp: (sp ?? []) as Aug[string]["sp"] };
    await new Promise((r) => setTimeout(r, 60));
  }
  if (AUG && convs.length) writeFileSync(AUG, JSON.stringify(aug));

  const toN = (m: Msg): NudgeMsg => ({ sender: m.sender, text: m.text, isAix: !!m.is_aix_generated, atMs: Date.parse(m.created_at) });
  /** 竹内さんの正解: AIX の通の中、無ければ送った後30分以内・間に客なしの手打ち */
  const truthOf = (r: Row): { kind: AimNudgeKind | null; hand: boolean } => {
    const own = inviteKindOfText(r.texts.join("\n"));
    if (own) return { kind: own, hand: false };
    const t0 = Date.parse(r.at);
    for (const m of aug[r.conv].msgs.filter((m) => Date.parse(m.created_at) > t0 + 0)) {
      if (Date.parse(m.created_at) - t0 > HAND_INVITE_WINDOW_MS) break;
      if (m.sender === "customer") { if (isAckOnlyTurn(m.text)) continue; break; } // 12/09: お礼だけの通は挟まってよい（dfca2838）
      if (m.is_aix_generated) continue;
      const k = inviteKindOfText(m.text, { strictLine: true }); if (k) return { kind: k, hand: true };
    }
    return { kind: null, hand: false };
  };
  const prevOf = (r: Row) => prevSecondInviteFromMessages(aug[r.conv].msgs.filter((m) => Date.parse(m.created_at) < Date.parse(r.at) - 5 * 60e3).map(toN));

  let pop = 0, withN = 0, same = 0, sameOld = 0, noN = 0, wrong = 0, handTruth = 0;
  const first: { r: Row; truth: AimNudgeKind | null; rule: AimNudgeKind | null; why: string }[] = [];
  const wrongList: string[] = [];
  for (const r of rows) {
    const body = r.texts.find((t) => CLOSING.test(t)); if (!body) continue;
    pop++;
    const tr = truthOf(r); if (tr.hand) handTruth++;
    const prevInvite = prevOf(r);
    const k = resolveAimNudgeKind({ node: r.node, branch: r.branch, customerTurnText: r.turn, viewingScheduled: r.viewSched });
    const strip = body.replace(HAS_APPLY_PUSH_RE, "").replace(HAS_VIEWING_INVITE_RE, "");
    if (tr.kind) {
      withN++;
      const fin = applyAimNudge({ node: r.node, branch: r.branch, customerTurnText: r.turn, body: strip, viewingScheduled: r.viewSched, prevInvite, nowMs: Date.parse(r.at), outOfArea: outOfAreaInTexts(r.texts) });
      if (fin.added === tr.kind) same++;
      if (k.kind === tr.kind) sameOld++;
    } else {
      noN++;
      const a = applyAimNudge({ node: r.node, branch: r.branch, customerTurnText: r.turn, body, viewingScheduled: r.viewSched, prevInvite, nowMs: Date.parse(r.at), outOfArea: outOfAreaInTexts(r.texts) });
      if (a.added) { wrong++; wrongList.push(`${r.conv.slice(0, 8)} ${r.at.slice(5, 10)} ${r.type} 駅=${r.node} 足した=${a.added}`); }
    }
    if (prevInvite === null) {
      const t0 = Date.parse(r.at);
      const before = aug[r.conv].msgs.filter((m) => Date.parse(m.created_at) < t0 - 3 * 60e3);
      let md: number | null = null;
      for (const m of before.filter((m) => m.sender === "customer").reverse()) { md = moveInDays(m.text ?? "", t0); if (md !== null) break; }
      const nProp = aug[r.conv].sp.filter((p) => Math.abs(Date.parse(p.sent_at) - t0) <= 10 * 60e3).length;
      const sentAll = aug[r.conv].msgs.filter((m) => m.sender !== "customer" && Math.abs(Date.parse(m.created_at) - t0) <= 3 * 60e3).map((m) => m.text ?? "").join("\n");
      const hour = new Date(t0 + 9 * 3600e3).getUTCHours();
      const single = /1部屋のみ|残り1部屋|ラスト1部屋/.test(sentAll);
      let rule: AimNudgeKind | null = null, why = "";
      if (RULE === "v2") {
        // 統括役 12/09 の2つ目の案: 初めての2通目は内覧の一言・深夜（22〜8時）だけ外す・申込は添えない
        if (r.node && ["applying", "won", "apply_prep", "viewing_scheduled", "viewed"].includes(r.node)) why = "対象外の駅";
        else if (hour >= 22 || hour < 8) why = "深夜";
        else { rule = "viewing"; why = "初めて"; }
        first.push({ r, truth: tr.kind, rule, why });
        continue;
      }
      if (r.node && ["applying", "won", "apply_prep", "viewing_scheduled"].includes(r.node)) why = "対象外の駅";
      else if (OUT_OF_OSAKA.test(sentAll)) why = "府外";
      else if (NOT_VACANT.test(sentAll)) why = "空きなし";
      else if ((md !== null && md <= 7) || single) { rule = "apply"; why = md !== null && md <= 7 ? "入居7日以内" : "1部屋のみ"; }
      else if (hour >= 22 || hour < 8) why = "深夜";
      else if (nProp > 3) why = `物件${nProp}件`;
      else { rule = "viewing"; why = `物件${nProp}件`; }
      first.push({ r, truth: tr.kind, rule, why });
    }
  }
  const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
  console.log(`# 数え直し（手打ちの誘いも正解・前の誘いに入れる）対象 ${rows.length}・締めの行がある通 ${pop}（手打ちで正解になった ${handTruth}）`);
  console.log(`① 竹内さんが誘った番 ${withN}: 実際に同じ一言を添える ${same}（${pct(same, withN)}）／狙いだけで同じ向き ${sameOld}（${pct(sameOld, withN)}）`);
  console.log(`② 誘わなかった番 ${noN}: 添えてしまった ${wrong}（${pct(wrong, noN)}）`);
  for (const w of wrongList.slice(0, 20)) console.log("   誤り " + w);
  const fm = first.filter((f) => f.rule && f.rule === f.truth).length, fadd = first.filter((f) => f.rule).length, fw = first.filter((f) => f.rule && !f.truth).length, fk = first.filter((f) => f.rule && f.truth && f.rule !== f.truth).length;
  const fmiss = first.filter((f) => !f.rule && f.truth).length, ftrue = first.filter((f) => f.truth).length;
  console.log(`\n# 初めての2通目（前の2通目なし）${first.length}・竹内さんが誘った ${ftrue}`);
  console.log(`条件で添える ${fadd}: 同じ ${fm}・向き違い ${fk}・誘っていないのに添えた（誤り）${fw}／添えないが竹内さんは誘った ${fmiss}`);
  const tab: Record<string, Record<string, number>> = {};
  for (const f of first) { const k = `${f.rule ?? "添えない"}:${f.why.replace(/\d+件/, (s) => (parseInt(s.slice(2)) <= 3 ? "1-3件" : "4件+"))}`; tab[k] ??= {}; const t = f.truth ?? "none"; tab[k][t] = (tab[k][t] ?? 0) + 1; }
  for (const [k, v] of Object.entries(tab).sort()) console.log(`  ${k} 竹内さん=${JSON.stringify(v)}`);
  for (const f of first.filter((f) => f.truth === "apply")) console.log(`   申込 ${f.r.conv.slice(0, 8)} ${f.r.at.slice(5, 16)} ${f.r.type} 駅=${f.r.node}`);
  for (const f of first.filter((f) => f.rule && f.truth !== f.rule)) console.log(`   外れ ${f.r.conv.slice(0, 8)} ${f.r.at.slice(5, 10)} ${f.r.type} 条件=${f.rule}(${f.why}) 竹内さん=${f.truth ?? "なし"}`);
})().catch((e) => { console.error(e); process.exit(1); });
