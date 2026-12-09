// scripts/decided-not-reflected.ts — 根本①「決めたのに届いていない」を毎朝見つける（スイッチの段だけを見る・DB 読みだけ）
//
// 2026-12-10 作業員F（統括役の頼み・見回り 04:11）: 設計知見の現行 P0/P1 の竹内さんの決め（題が【決定】／【絶対・最優先】、または
//   題・本文・経緯に「竹内さん…決め／決定／承認」）のうち、題・本文・根拠・経緯にスイッチ名（大文字と _ の語）が出る行を拾い、
//   段の表 rollout_overrides と段階の名簿 STAGED_SWITCHES の既定で今の段を出す。off／yuma のままの物を「届いていないかも」として並べる。
//   ・スイッチの近くの文に「off のまま／既定 off／入れない／戻す／止める」がある物は「決めが off かも」の印を付ける（決めの中身は人が読む）
//   ・段階の名簿に無いスイッチは env だけで読む物＝本番の env の値はここから見えないので「名簿の外」として別に数える
//   ・広い洗い出し（台帳・記憶・コードまで比べる）は scripts/check-decisions-reflected.ts。こちらはスイッチの段に絞った速い版
// 実行: npx tsx --env-file=.env.local scripts/decided-not-reflected.ts [--json=<出力>] [--top=40] [--all]（--all は pct も並べる）
import { createClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { stageOf, type RolloutOverride, type Stage } from "../app/lib/rollout";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const TOP = Number(arg("top", "40"));

const DECIDED_RE = /竹内さん.{0,12}(?:決め|決定|承認)/;
const SWITCH_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
/** スイッチ名でない大文字の語（環境・鍵・表の名前など） */
const NOT_SWITCH = /^(?:NEXT_PUBLIC_|SUPABASE_|DEEPSEEK_API|OPENAI_API|ANTHROPIC_API|CRON_SECRET|LLM_TEST_|EXAM_|VERCEL_|LINE_CHANNEL|GOOGLE_)/;
/**
 * ★（決めの向きが off かも）の手がかり。2026-12-10 作業員F（統括役の頼み）: 「既定 off」「戻す時は 名=off」「まだ off のまま」は**作りの状態**で、
 *   決めの向きではない（12/10 朝の★10 を目で読むと全部 on 側の決めだった）。作りの状態の言い方を先に消し、残りに「off／止める／入れない…と決め」の形がある時だけ★
 */
export const BUILD_STATE_RE = /(?:まだ\s*)?既定\s*(?:は\s*)?off(?:\s*のまま)?|(?:戻す|止める|戻し|止め)(?:時|には|なら|方)?[はに]?\s*[:：]?\s*[A-Z][A-Z0-9_]*\s*=\s*off|[A-Z][A-Z0-9_]*\s*=\s*off\s*で(?:戻す|戻せる|止める|止まる|確かめる)|まだ\s*off\s*のまま|off\s*のまま(?:で)?(?:試験|待ち|作り)/g;
export const OFF_DECISION_RE = /(?:off|止め|やめ|入れない|戻す|戻し|外す|使わない)[^。\n]{0,12}(?:と決め|と決定|決めた|でよい|のまま(?:にする|とする|でよい))/;
/** スイッチの近くの文が「決めの向きが off」を言っているか（作りの状態の言い方は数えない） */
export function offDecisionHint(near: string): boolean {
  return OFF_DECISION_RE.test(String(near ?? "").replace(BUILD_STATE_RE, " "));
}

export type Row = { id: string; title: string; insight: string | null; rationale: string | null; context: string | null; priority: number | null; created_at: string };
export type Hit = { id8: string; sw: string; stage: string; inList: boolean; offHint: boolean; day: string; title: string };

export function stageLabel(s: Stage): string { return s.kind === "pct" ? `pct:${s.pct}` : s.kind; }
/** 決めの行か（題の札・または竹内さんの決め／決定／承認の言葉） */
export function isDecisionRow(r: Pick<Row, "title" | "insight" | "context">): boolean {
  const t = String(r.title ?? "");
  return t.startsWith("【決定】") || t.startsWith("【絶対・最優先】") || DECIDED_RE.test(`${t}\n${r.insight ?? ""}\n${r.context ?? ""}`);
}
/** 文に出るスイッチ名（重複なし）と、その近く（前後60字）に「決めの向きが off」の手がかりがあるか（作りの状態の言い方は数えない） */
export function switchesIn(text: string): Array<{ sw: string; offHint: boolean }> {
  const out = new Map<string, boolean>();
  for (const m of String(text ?? "").matchAll(SWITCH_RE)) {
    const sw = m[0];
    if (NOT_SWITCH.test(sw)) continue;
    // 同じ文（。と改行で区切る）の中だけ・前後60字まで（隣の文の決めを拾わない）
    const at = m.index ?? 0;
    const lo = Math.max(at - 60, text.lastIndexOf("。", at) + 1, text.lastIndexOf("\n", at) + 1);
    const ends = [text.indexOf("。", at + sw.length), text.indexOf("\n", at + sw.length)].filter((x) => x >= 0);
    const near = text.slice(lo, Math.min(at + sw.length + 60, ...(ends.length ? ends : [text.length])));
    out.set(sw, (out.get(sw) ?? false) || offDecisionHint(near));
  }
  return [...out].map(([sw, offHint]) => ({ sw, offHint }));
}

/**
 * 名簿の外（env だけで読む）スイッチの分け（2026-12-10 作業員F・統括役の頼み）。本番の env に名前が無い時、コードの既定で分ける:
 *   A＝既定 on（!== "off"・flagOn 等）＝決めは届いている／B＝既定 off だがコードの注記が「戻す: 名=on」＝決めが off 側（止める決め）／
 *   C＝既定 off で戻す注記も無い＝決めが届いていない候補／V＝数や語の値（既定の値で動く）／?＝読み方が分からない（目で読む）
 */
export type EnvClass = "A" | "B" | "C" | "V" | "?";
export function classifyEnvSwitch(name: string, codeLines: ReadonlyArray<string>): EnvClass {
  const readRe = new RegExp(`env\\.${name}\\b|env\\[["']${name}["']\\]`);
  const reads = codeLines.filter((l) => readRe.test(l));
  const revertRe = new RegExp(`戻す[^。]{0,40}${name}=on`);
  const revert = codeLines.some((l) => revertRe.test(l));
  const offDefault = reads.some((l) => /[!=]==\s*"on"|isOnSwitch\(/.test(l));
  const onDefault = reads.some((l) => /!==\s*"off"|===\s*"off"|flagOn\(/.test(l));
  if (offDefault && !onDefault) return revert ? "B" : "C";
  if (onDefault && !offDefault) return "A";
  if (reads.some((l) => /Number\(|parseInt|parseFloat|===\s*"[a-z]+"/.test(l))) return "V";
  return "?";
}
/** スイッチ名 → それが出るコードの行（env を読む行と注記） */
const codeLinesBySwitch = new Map<string, string[]>();
function codeSwitchNames(root: string): Set<string> {
  const names = new Set<string>();
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "node_modules" || f.startsWith(".") || f === "__tests__") continue;
      const p = join(d, f); const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f)) {
        const text = readFileSync(p, "utf8");
        const found = new Set<string>();
        for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[["']([A-Z][A-Z0-9_]+)["']\]/g)) { const n = m[1] ?? m[2]; names.add(n); found.add(n); }
        if (found.size) for (const line of text.split(/\r?\n/)) for (const n of found) if (line.includes(n)) codeLinesBySwitch.set(n, [...(codeLinesBySwitch.get(n) ?? []), line]);
      }
    }
  };
  walk(root);
  return names;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase の環境変数がありません");
  const sb = createClient(url, key);
  const rows: Row[] = [];
  for (let a = 0; ; a += 500) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, rationale, context, priority, created_at")
      .eq("is_current", true).lte("priority", 1).order("created_at").range(a, a + 499);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < 500) break;
  }
  const { data: ov, error: ovErr } = await sb.from("rollout_overrides").select("switch_name, stage, updated_at");
  if (ovErr) throw new Error(ovErr.message);
  const overrides = (ov ?? []) as unknown as RolloutOverride[];
  const staged = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage] as const));
  const inCode = codeSwitchNames(join(__dirname, "..", "app"));

  const decided = rows.filter(isDecisionRow);
  const hits: Hit[] = []; const outside = new Map<string, string[]>();
  for (const r of decided) {
    const text = [r.title, r.insight, r.rationale, r.context].filter(Boolean).join("\n");
    for (const { sw, offHint } of switchesIn(text)) {
      const day = new Date(Date.parse(r.created_at) + 9 * 3600e3).toISOString().slice(5, 10);
      if (staged.has(sw)) {
        // env は空で読む＝段の表と名簿の既定だけ（本番の env の値はここから見えない）
        const st = stageOf(sw, {}, overrides, staged.get(sw));
        hits.push({ id8: r.id.slice(0, 8), sw, stage: stageLabel(st), inList: true, offHint, day, title: String(r.title ?? "").slice(0, 60) });
      } else if (inCode.has(sw)) {
        outside.set(sw, [...(outside.get(sw) ?? []), r.id.slice(0, 8)]);
      }
    }
  }
  const notOn = hits.filter((h) => h.stage === "off" || h.stage === "yuma");
  const partial = hits.filter((h) => h.stage.startsWith("pct:"));
  const on = hits.filter((h) => h.stage === "all");
  const swNotOn = [...new Set(notOn.map((h) => h.sw))];

  console.log(`決めの行（現行 P0/P1）: ${decided.length}／うちスイッチ名が出る組: ${hits.length + [...outside.values()].reduce((n, v) => n + v.length, 0)}`);
  console.log(`段の名簿にある組: all ${on.length}・pct ${partial.length}・off/yuma ${notOn.length}（スイッチ ${swNotOn.length} 個）・名簿の外（env だけ）のスイッチ ${outside.size} 個`);
  console.log(`\n■ off／yuma のまま（新しい決め順・★＝近くの文に「off／止める…と決め」＝決めの向きが off かも（「既定 off」等の作りの状態は数えない）・⚠ 段の表と名簿の既定だけで読む＝本番の env に <名>=on があれば実際は on）`);
  const sorted = [...notOn].sort((a, b) => (a.offHint === b.offHint ? b.day.localeCompare(a.day) : a.offHint ? 1 : -1));
  for (const h of sorted.slice(0, TOP)) console.log(`  ${h.offHint ? "★" : " "} ${h.id8} ${h.day} ${h.sw} = ${h.stage}  ${h.title}`);
  if (sorted.length > TOP) console.log(`  …ほか ${sorted.length - TOP}`);
  if (flag("all")) {
    console.log(`\n■ 一部（pct）`);
    for (const h of partial.sort((a, b) => b.day.localeCompare(a.day))) console.log(`    ${h.id8} ${h.day} ${h.sw} = ${h.stage}  ${h.title}`);
  }
  // 名簿の外: 本番の env の名前の一覧（--env-names=<1行1名のファイル>・値は見ない＝`vercel env ls production` の名前の列）があれば、
  //   名前のある物は「env」、無い物はコードの既定で A/B/C/V/? に分ける（一覧が無い時は全部コードの既定で分ける＝env に値があれば違う）
  const envNamesFile = arg("env-names");
  const envNames = envNamesFile ? new Set(readFileSync(envNamesFile, "utf8").split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) : null;
  const outsideClass: Record<string, { cls: EnvClass | "env"; kb: string[] }> = {};
  for (const [sw, kb] of outside) outsideClass[sw] = { cls: envNames?.has(sw) ? "env" : classifyEnvSwitch(sw, codeLinesBySwitch.get(sw) ?? []), kb };
  const byCls = (c: string) => Object.entries(outsideClass).filter(([, v]) => v.cls === c);
  console.log(`\n■ 名簿の外（env だけで読む）${outside.size} 個${envNames ? `・本番の env に名前あり ${byCls("env").length}（値はここでは見ない）` : "・--env-names 無し＝本番の env に値があれば下の分けと違う"}`);
  console.log(`  A 既定 on（届いている）${byCls("A").length}／B 既定 off・戻す注記あり（決めが off 側）${byCls("B").length}／V 値 ${byCls("V").length}／? 読めない ${byCls("?").length}`);
  console.log(`  C 既定 off・戻す注記なし＝決めが届いていない候補 ${byCls("C").length}:`);
  for (const [sw, v] of byCls("C")) console.log(`    ${sw}  KB ${v.kb.join(",")}`);
  for (const c of ["B", "?", "env"]) if (byCls(c).length) console.log(`  ${c}: ${byCls(c).map(([sw]) => sw).join(" ")}`);
  const json = arg("json");
  if (json) writeFileSync(json, JSON.stringify({ at: new Date().toISOString(), decided: decided.length, notOn: sorted, partial, onCount: on.length, outside: outsideClass }, null, 2));
}

if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
