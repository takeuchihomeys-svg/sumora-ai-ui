// scripts/audit-feeling-by-scene.ts — 土台「気持ち」の物差しを場面（申込までの地図の駅・分かれ道）で分けて数える（台帳 #753・2026-11-29 作業員A・読むだけ・LLM なし）
//   元は scripts/audit-writer-linkage.ts（作業員L）と同じ: 下書きを画面に出した会話（ai_draft_shown_at が窓の中）の今のブレインの答え（last_brain_meta）と出した下書き。
//   ブレインの答えが下書きより新しい会話（同じ番でない）・テストの会話は外す。場面ごとに 潜在の気持ち（latent_feeling）・種類（latent_kind）の値のある番と、下書きに入った割合。
//   場面は今の会話の meta.apply_route（番の時点の駅）。純関数 scripts/lib/feeling-by-scene.ts・試験 scripts/lib/__tests__/feeling-by-scene.test.ts
//   --write: quality_daily の writer_link:latent_kind:in_draft:scene:<場面>（scope draft＝全体の物差し writer_link:field:* と同じ・value＝入った割合・n＝数えた番・detail に latent_feeling）
//   実行: npx tsx --env-file=.env.local scripts/audit-feeling-by-scene.ts [--hours=168] [--max=400] [--min=3] [--write]
import { createClient } from "@supabase/supabase-js";
import { feelingByScene, type FeelingTurn } from "./lib/feeling-by-scene";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { LINKAGE_SWITCH_DEFAULTS } from "../app/lib/linkage-switch-defaults";
import { FOUNDATION_N, foundationOnWait } from "./lib/foundation-table";
import { qualityDailyRowProblems } from "./lib/quality-daily-scope";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
type Row = { id: string; ai_draft_shown: string | null; ai_draft_shown_at: string | null; brain_analyzed_at: string | null; last_brain_meta: Record<string, unknown> | null };

(async () => {
  const hours = Number(arg("hours", "168")) || 168, max = Number(arg("max", "400")) || 400, min = Number(arg("min", "3"));
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - hours * 36e5).toISOString();
  const { data, error } = await sb.from("conversations").select("id, ai_draft_shown, ai_draft_shown_at, brain_analyzed_at, last_brain_meta")
    .gte("ai_draft_shown_at", since).order("ai_draft_shown_at", { ascending: false }).limit(max);
  if (error) throw new Error(error.message);
  const rows = ((data ?? []) as Row[]).filter((r) => !isTestConversation(r.id) && !isNoLineTestConversation(r.id) && r.last_brain_meta && r.ai_draft_shown)
    .filter((r) => !r.brain_analyzed_at || !r.ai_draft_shown_at || Date.parse(r.brain_analyzed_at) <= Date.parse(r.ai_draft_shown_at) + 5_000);
  const turns: FeelingTurn[] = rows.map((r) => ({ meta: r.last_brain_meta!, draft: r.ai_draft_shown ?? "" }));
  const out = feelingByScene(turns);
  // 2026-11-29 統括役の決め（L の #858 と同じ扱い）: 潜在の欄を作る親（BRAIN_SEVEN_FIELDS・TURN_READ）がどれも on でない間は、値の無い場面を「弱い（0%）」でなく「on 待ち」として書く
  const swOn = (s: string) => String(process.env[s] ?? (LINKAGE_SWITCH_DEFAULTS as Record<string, string>)[s] ?? "off").trim().toLowerCase() === "on";
  const parentsOff = foundationOnWait(FOUNDATION_N.find((r) => r.id === "n.feeling") ?? {}, swOn);
  console.log(`### 気持ちを場面で分けて（${hours}時間・下書きを出した同じ番 ${turns.length}・n≥${min} の場面）${parentsOff.length ? `・on 待ち（親が off: ${parentsOff.join("・")}）` : ""}`);
  for (const s of out.filter((x) => x.turns >= min)) {
    console.log(`- ${s.scene}: ${s.turns}番・種類 値 ${s.val.latent_kind}→下書き ${s.inDraft.latent_kind}/${s.counted.latent_kind}（${pct(s.inDraft.latent_kind, s.counted.latent_kind) ?? "-"}%）・気持ち 値 ${s.val.latent_feeling}→下書き ${s.inDraft.latent_feeling}/${s.counted.latent_feeling}（${pct(s.inDraft.latent_feeling, s.counted.latent_feeling) ?? "-"}%）`);
  }
  const small = out.filter((x) => x.turns < min);
  if (small.length) console.log(`  （n<${min} の場面 ${small.length}: ${small.map((s) => `${s.scene} ${s.turns}`).join("・")}）`);
  if (process.argv.includes("--write")) {
    const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    // 値が数えられた場面は割合を書く。親が off で値の無い場面は value=null・detail.on_wait（弱いと読まない）。親が on で値の無い場面は書かない（数が無い）
    const qd = out.filter((x) => x.turns >= min && (x.counted.latent_kind > 0 || (parentsOff.length && x.val.latent_kind === 0))).map((s) => ({
      day, metric: `writer_link:latent_kind:in_draft:scene:${s.scene}`, scope: "draft", value: s.counted.latent_kind > 0 ? pct(s.inDraft.latent_kind, s.counted.latent_kind) : null, n: s.counted.latent_kind,
      detail: { hours, turns: s.turns, latent_kind_val: s.val.latent_kind, latent_feeling: { val: s.val.latent_feeling, counted: s.counted.latent_feeling, in_draft: s.inDraft.latent_feeling }, ...(s.counted.latent_kind === 0 && parentsOff.length ? { on_wait: true, parents_off: parentsOff } : {}) },
      source: "scripts/audit-feeling-by-scene.ts（作業員A・#753）",
    }));
    // 2026-12-26 統括役（#753）: 旧は scope "reply" で、CHECK quality_daily_scope_chk（takeuchi・all・draft・employee）に 11/29 から毎晩弾かれ1行も書けていなかった。
    //   エラーを画面に出すだけで exit 0 だったので、係の晩の鎖は「済み」と出していた（静かに壊れる）。書く前に照らし（quality-daily-scope.ts・#1832 ① と同じ）、書けない時は落ちとして返す
    if (qd.length) {
      const bad = qualityDailyRowProblems(qd);
      if (bad.badScope.length || bad.dupKeys.length) { console.error(`quality_daily に書かない: scope の外 ${bad.badScope.join("・") || "なし"}／同じ鍵 ${bad.dupKeys.join("・") || "なし"}`); process.exitCode = 1; return; }
      const { error: we } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" });
      if (we) { console.error(`quality_daily: ${we.message}`); process.exitCode = 1; return; }
      console.log(`書いた: quality_daily ${qd.length}行（${day}）`);
    }
    else console.log("書く行なし（数えた番のある場面が無い）");
  }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ）
})().catch((e) => { console.error(e); process.exitCode = 1; });
