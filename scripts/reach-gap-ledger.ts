// scripts/reach-gap-ledger.ts — 連携の切れを台帳へ（晩の仕事・台帳 #1879・KB 1bb0fcab・f06c2a00）
//   npx tsx --env-file=.env.local scripts/reach-gap-ledger.ts            … 計画を出すだけ（書かない）
//   npx tsx --env-file=.env.local scripts/reach-gap-ledger.ts --apply    … 台帳に書く（晩の鎖「統括の受け持ち表」の後・scripts/lib/exam-night-jobs.ts）
// 2026-12-27 統括役（竹内さん 12/26 17時台「材料が届いていないと分かったら…本番の数で確かめられるまで直し切る輪」・12/27 0時台「仕組み作っていって」）:
//   毎晩の4つの数（own:<部品>:delivered・lift）で、同じ段（持つのに届かない／使うが数えられない／届くのに使われない／一致から遠のいた（揺れの幅の外））が
//   2晩続いた部品を段ごとに1行の台帳に載せ、段の部品が2晩続けて 0 になったら本番の数つきで閉じる。決まりは scripts/lib/reach-gap-rows.ts。
//   流れの点検 reach_gaps_linked（3時間ごと）が、この台本が回らずに台帳へ写していない物を赤にする。
// 2027-01-01 作業員W1（#2221・竹内さん 01/01「足りていない土台みつかればいれるようにする」・KB 99b8b6b5・統括役 問3＝ア）: 土台の穴の型（quality_daily foundation_gap:*）も同じ道で台帳へ。
//   書く方は scripts/foundation-gap-ledger.ts（晩の鎖で事実の根 audit-fact-root のすぐ後の1本・同じ lib reach-gap-run の runFoundationGapLedger・同じ点検 reach_gaps_linked）。
//   ここの --foundation-preview は #1879 の計画のあとに土台の穴の計画も出すだけ（書かない）＝この台本の --apply は今までと1文字も変わらない。
import { createClient } from "@supabase/supabase-js";
import { readReachGapInputs, applyReachGapPlan, partNames, REACH_LINK_TO, runFoundationGapLedger } from "./lib/reach-gap-run";
import { planReachGapLedger, reachGapVerdict, REACH_STAGES, REACH_STAGE_JA } from "./lib/reach-gap-rows";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const apply = process.argv.includes("--apply");
  const inputs = await readReachGapInputs(sb);
  if ("error" in inputs) { console.error(`連携の切れの輪: ${inputs.error}`); process.exit(1); }
  const plan = planReachGapLedger(inputs.nights, inputs.ledger, { names: partNames(), linkTo: REACH_LINK_TO });
  console.log(`## 連携の切れの輪（#1879）: 晩 ${plan.nights.join("・") || "なし"}${plan.waiting ? "（2晩目待ち＝書かない）" : ""}`);
  for (const s of REACH_STAGES) {
    const p = plan.persistent[s], l = plan.latest[s];
    console.log(`- ${REACH_STAGE_JA[s]}: 2晩続いた ${p.length}${p.length ? `（${p.join("・")}）` : ""}・この晩だけ ${l.filter((k) => !p.includes(k)).length}`);
  }
  for (const c of plan.create) console.log(`  作る: ${c.title}（${c.parts.length}部品）\n    ${c.next.slice(0, 600)}`);
  for (const u of plan.update) console.log(`  名簿の書き直し: #${u.ledgerId}（直った ${u.fixed.length}・新しく ${u.added.length}・今 ${u.parts.length}）`);
  for (const c of plan.close) console.log(`  数つきで閉じる: #${c.ledgerId}（${c.before}個→0個）`);
  for (const k of plan.linked) console.log(`  結んだ（書かない）: ${REACH_STAGE_JA[k.stage]} ${k.parts.length}部品 → #${k.ledgerId}`);
  if (process.argv.includes("--foundation-preview")) await runFoundationGapLedger(sb, { apply: false });
  if (!apply) { console.log(`（書いていない・--apply で書く）｜点検の見え方: ${reachGapVerdict({ plan }).why}`); return; }
  const r = await applyReachGapPlan(sb, plan, inputs);
  console.log(`書いた: 作った ${r.created.map((c) => `#${c.id}（${c.stage}・${c.parts}部品）`).join("・") || "0"}｜名簿 ${r.updated.map((x) => `#${x}`).join("・") || "0"}｜閉じた ${r.closed.map((x) => `#${x}`).join("・") || "0"}${r.gate ?? ""}${r.errors.length ? `｜落ち ${r.errors.length}: ${r.errors.join("／")}` : ""}`);
  if (r.errors.length) process.exitCode = 1;
}

main().catch((e) => { console.error(e instanceof Error ? e.stack ?? e.message : String(e)); process.exit(1); });
