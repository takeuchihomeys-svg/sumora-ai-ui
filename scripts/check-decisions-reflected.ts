// scripts/check-decisions-reflected.ts — 「竹内さんが決めたのに本番に入っていない」の洗い出し（決まった計算・LLM は迷う物だけ・費用の上限つき）
//
// 2026-12-06 作業員C（竹内さん 12/06 夜「打ち合わせしたけど反映されていない土台がもっとあるはず。その点も改善して、ひたすら回し、質が上がるよう仕組み化する」）
//   読む物: 設計知見（現行・P0/P1・札「竹内さんの決定」）／記憶の fact_*.md・feedback_*.md／owner_questions の答え済み（kb_id の無い物）
//   比べる物: 台帳 work_items・rollout_overrides・本番の env の写し（exam-queue/prod-env.json）・段階の名簿の既定・コード（app/ scripts/lib）
//   分け方は scripts/lib/decisions-reflected.ts（入っている／一部だけ（pct）／止めたまま／台帳にあるが作りかけ／考え方・運用／迷う／作っていない）
//   12/11 作業員D（統括役の頼み a・b）: 止めたまま・一部だけを決めの日からの日数つきで毎朝に（古い順）／pct は「入っている」でなく「一部だけ」／
//     止めたまま3日を超える数を quality_daily core:decision_off_days_gt3 に（self-improve）。scripts/decided-not-reflected.ts（F・12/10）の★と
//     名簿の外の A/B/C 分けはここへ寄せた（あちらは退役）
//   食い違い: 札「竹内さんの決定」・P0 の行どうしで embedding が近い組（--conflicts・夜だけ）を候補に。--llm で DeepSeek に「食い違う／同じ／別」を聞く
//   --write: 作っていない物を台帳に1行ずつ（origin=meeting・持ち主なし＝統括役が割り振る・同じ設計知見の行があれば足さない）
//   毎朝の1枚（self-improve）は checkDecisionsReflected() を呼び、数と上位だけ出す（記録だけ・台帳は書かない）
// 実行: npx tsx --env-file=.env.local scripts/check-decisions-reflected.ts [--json=<出力>] [--md=<出力>] [--conflicts] [--llm] [--cap-usd=0.3] [--write] [--top=10]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { readAsEnvSwitch } from "./lib/decisions-reflected"; // 2027-01-02 統括役: 定数の名前をスイッチと数えない・別の1行
import { daysSince, classifyEnvSwitch, type EnvClass, defaultOnInCode, termsCoOccur, keyTerms, switchesByComment, switchStageEntries, switchesCitingKbOf, classifyDecision, worthOrder, maskNames, id8sIn, cosine, STATUS_JA, type Decision, type LedgerRow, type SwitchState, type Verdict, type Status } from "./lib/decisions-reflected";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const MEMORY_DIR = "C:/Users/竹内 悠馬/.claude/projects/c--Users-------sumora-ai-ui/memory";
const PROD_ENV = "C:/Users/竹内 悠馬/sumora-ai-ui/.claude/exam-cache/exam-queue/prod-env.json";

function codeText(): string {
  let out = "";
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "node_modules" || f.startsWith(".") || f === "__tests__") continue;
      const p = join(d, f); const st = statSync(p);
      if (st.isDirectory()) walk(p); else if (/\.(ts|tsx|js)$/.test(f)) out += `␞${p.replace(/\\/g, "/")}\n` + readFileSync(p, "utf8") + "\n";
    }
  };
  for (const d of ["app", "scripts/lib", "chrome-extension"]) { try { walk(d); } catch { /* 無い */ } }
  return out;
}

async function pageAll<T>(q: (from: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await q(from);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return all;
}

function memoryDecisions(kbIds: Set<string>): Decision[] {
  if (!existsSync(MEMORY_DIR)) return [];
  const out: Decision[] = [];
  for (const f of readdirSync(MEMORY_DIR)) {
    if (!/^(fact|feedback)_.*\.md$/.test(f)) continue;
    const body = readFileSync(join(MEMORY_DIR, f), "utf8");
    // 設計知見の id を引いている記憶は、その設計知見の行で数える（二重に数えない）
    const cites = (body.match(/\b[0-9a-f]{8}\b/g) ?? []).filter((x) => kbIds.has(x));
    if (cites.length) continue;
    const desc = body.match(/^description:\s*(.+)$/m)?.[1] ?? "";
    const name = body.match(/^name:\s*(.+)$/m)?.[1] ?? f;
    if (!/竹内/.test(body)) continue;
    out.push({ key: `memory:${f}`, src: "memory", title: `${name}（${desc.slice(0, 60)}）`, text: body.slice(0, 4000), priority: f.startsWith("feedback_") ? 1 : 1, tags: [], createdAt: statSync(join(MEMORY_DIR, f)).mtime.toISOString() });
  }
  return out;
}

export type DecisionsReflected = {
  n: number; byStatus: Record<Status, number>; bySrc: Record<string, Record<Status, number>>;
  notBuilt: Array<{ d: Decision; v: Verdict }>; builtOff: Array<{ d: Decision; v: Verdict }>; unsure: Array<{ d: Decision; v: Verdict }>;
  /** 一部だけ（pct）の決め（古い順） */
  partial: Array<{ d: Decision; v: Verdict; days: number | null }>;
  /** 止めたままの決め（古い順・★＝決めの向きが off かも は後ろ） */
  offByAge: Array<{ d: Decision; v: Verdict; days: number | null }>;
  /** 止めたまま3日を超える数（★を除く） */
  offDaysGt3: number;
  /** 名簿の外（env だけ）のスイッチの A/B/C/V/? の数（決めに出た物だけ） */
  envClasses: Record<string, number>;
  conflicts: Array<{ a: string; b: string; ta: string; tb: string; cos: number; llm?: string }>;
  usage: { calls: number; usd: number };
  /** 2026-12-24 作業員W1（台帳 #1636 ③）: 決めごとの分け（設計知見の id と分けだけ）。朝の1枚で決めの木の親6本ごとに数える（app/lib/kb-tree-attach.ts） */
  //   2027-01-02 統括役: ledger（決めをつないだ台帳の行）も持つ＝型が「その他」の指摘の点検（owner-feedback-check の decisionPointerCheck）が台帳の段を読む
  verdicts?: Array<{ kbId: string | null; status: Status; why?: string; ledger?: number[] }>;
};

export async function checkDecisionsReflected(sb: SupabaseClient, o: { conflicts?: boolean; llm?: boolean; capUsd?: number } = {}): Promise<DecisionsReflected> {
  type KbR = { id: string; title: string; insight: string | null; rationale: string | null; context: string | null; applied_to: string | null; tags: string[] | null; priority: number | null; created_at: string };
  const kb = (await pageAll<KbR>((from) => sb.from("system_design_thinking").select("id,title,insight,rationale,context,applied_to,tags,priority,created_at")
    .eq("is_current", true).order("created_at").range(from, from + 999)))
    .filter((r) => (r.priority ?? 9) <= 1 || (r.tags ?? []).includes("竹内さんの決定"));
  const kbId8 = new Set(kb.map((r) => r.id.slice(0, 8)));
  type Q = { id: string; topic: string | null; question: string | null; answer: string | null; kb_id: string | null; answered_at: string | null };
  const qs = await pageAll<Q>((from) => sb.from("owner_questions").select("id,topic,question,answer,kb_id,answered_at").eq("status", "answered").order("answered_at").range(from, from + 999));
  const ledger = await pageAll<LedgerRow>((from) => sb.from("work_items").select("id,title,stage,switch_name,kb_ids").order("id").range(from, from + 999));
  const { data: ov } = await sb.from("rollout_overrides").select("switch_name,stage");
  const prodEnv: Record<string, string> = existsSync(PROD_ENV) ? (JSON.parse(readFileSync(PROD_ENV, "utf8")).env ?? {}) : {};

  const decisions: Decision[] = [
    ...kb.map((r) => ({ key: `kb:${r.id}`, src: "kb" as const, kbId: r.id, title: r.title, text: `${r.insight ?? ""}\n${r.rationale ?? ""}\n${r.context ?? ""}`, appliedTo: r.applied_to, priority: r.priority, tags: r.tags ?? [], createdAt: r.created_at })),
    ...memoryDecisions(kbId8),
    ...qs.filter((q) => !q.kb_id && (q.answer ?? "").trim()).map((q) => ({ key: `question:${q.id}`, src: "question" as const, title: `${q.topic ?? ""}: ${(q.question ?? "").slice(0, 60)}`, text: `${q.question ?? ""}\n答え: ${q.answer ?? ""}`, priority: 1, tags: [], createdAt: q.answered_at })),
  ];

  const code = codeText();
  const ids = id8sIn(code);
  const staged = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage.kind]));
  const ovMap = new Map((ov ?? []).map((r: { switch_name: string; stage: string }) => [r.switch_name, String(r.stage)]));
  const stateCache = new Map<string, SwitchState>();
  const labelOf = new Map<string, string>();
  const isPct = (x: string) => /^pct:\d+$/i.test(String(x).trim());
  // 名簿の外（env だけ）のスイッチの読み方（decided-not-reflected の classifyEnvSwitch・B＝既定 off・戻す注記あり＝決めが off 側）
  const codeLines = code.split(/\r?\n/);
  const envClassCache = new Map<string, EnvClass>();
  const envClassOf = (name: string): EnvClass => {
    if (!envClassCache.has(name)) envClassCache.set(name, classifyEnvSwitch(name, codeLines.filter((l) => l.includes(name))));
    return envClassCache.get(name)!;
  };
  const envOnly = new Set<string>();
  const switchState = (name: string): SwitchState => {
    if (stateCache.has(name)) return stateCache.get(name)!;
    let s: SwitchState;
    // 環境の名前として読まれている物だけ（env.X・"X"）。12/06 夜: 定数の LEARN_MECHANISMS・DETAIL_DEGREE をスイッチ off と数えた
    // 2027-01-02 統括役: 字が `"X"` であるだけではスイッチにしない（readAsEnvSwitch・KEEP_STEP／RULE_STEP の決め 10本が止めたままに落ちていた）。段の名簿・段の表にある名前は今まで通り
    if (!staged.has(name) && !ovMap.has(name) && !readAsEnvSwitch(name, code)) s = "absent";
    // 12/11 作業員D（b）: pct:N は「一部だけ」（前は on に数えた）。yuma は off と同じ（本番のお客様には出ない）
    else if (ovMap.has(name)) { const st = ovMap.get(name)!; s = /^(?:off|yuma)$/i.test(st) ? "off" : isPct(st) ? "partial" : "on"; labelOf.set(name, st); }
    else if (prodEnv[name] != null) s = ["off", "0", "false", ""].includes(String(prodEnv[name]).trim().toLowerCase()) ? "off" : "on";
    else if (staged.has(name)) { const k = staged.get(name); s = k === "off" ? (defaultOnInCode(name, code) ? "on" : "off") : k === "pct" ? "partial" : k === "yuma" ? "off" : "on"; if (k === "pct") labelOf.set(name, "pct（既定）"); }
    else { envOnly.add(name); s = defaultOnInCode(name, code) || new RegExp(`${name}\\s*\\?\\?\\s*"on"`).test(code) ? "on" : "off"; }
    stateCache.set(name, s);
    return s;
  };
  // 決めの本文の「work_items #962」「台帳 #222」も同じ決めの行（12/06 夜: kb_ids の無い台帳の行が拾えず「作っていない」に出た）
  const ledgerIdsIn = (d: Decision): Set<number> => new Set([...`${d.text}\n${d.appliedTo ?? ""}`.matchAll(/(?:work_items|台帳)\s*#(\d{2,5})/g)].map((m) => Number(m[1])));
  const ledgerOf = (d: Decision, switches: string[]): LedgerRow[] => { const named = ledgerIdsIn(d); return ledger.filter((w) =>
    named.has(w.id) ||
    (d.kbId && (w.kb_ids ?? []).some((k) => k === d.kbId || d.kbId!.startsWith(k) || k.startsWith(d.kbId!.slice(0, 8))))
    || (w.switch_name && switches.includes(w.switch_name))
    || (d.kbId && w.title.includes(d.kbId.slice(0, 8)))); };
  const normCode = code.normalize("NFKC");
  const codeFiles = normCode.split("␞");
  const stageEntries = existsSync("app/lib/switch-stage.ts") ? switchStageEntries(readFileSync("app/lib/switch-stage.ts", "utf8")) : [];
  const ctx = { switchState, ledgerOf, kbIdCitedInCode: (id8: string) => ids.has(id8), fileExists: (p: string) => existsSync(p), phraseInCode: (ph: string) => ph.length >= 8 && normCode.includes(ph), termsInCode: (t: string[]) => termsCoOccur(t, codeFiles), switchesByTerms: (t: string[]) => switchesByComment(t, stageEntries), switchesCitingKb: (id8: string) => switchesCitingKbOf(stageEntries, id8), stageLabel: (n: string) => labelOf.get(n) ?? "pct", envClass: (n: string) => (envOnly.has(n) ? envClassOf(n) : "?") };

  const res = decisions.map((d) => ({ d, v: classifyDecision(d, ctx) }));
  const usage = { calls: 0, usd: 0 };
  // 迷う物だけ DeepSeek に「このコードの抜き出しで決めが入っているか」を聞く（--llm・上限 capUsd の半分まで）。
  // 12/06 夜の初回: 語の線を足したら「作っていない」144→16、代わりに迷うが 47→168 に増えた → 迷うを読んで in／not_built に戻す
  if (o.llm) {
    const { callDeepSeek } = await import("../app/lib/vision-alt-provider");
    const { altPriceOf } = await import("../app/lib/llm-price");
    const cap = (o.capUsd ?? 0.3) / 2;
    const snippets = (terms: string[]): string => {
      // 語の多いファイル上位3つから、語ごとに前後 400字（12/06 夜: 1ファイル 160/240字では DeepSeek が「入っていない」と言い過ぎた）
      // 珍しい語ほど重く（1/出てくるファイルの数）。12/06 夜: 数だけで選ぶと aix/action・migrate-schema 等の大きいファイルばかり選ばれた
      const df = new Map(terms.map((w) => [w, codeFiles.filter((f) => f.includes(w)).length || 1]));
      const ranked = codeFiles.map((f) => ({ f, n: terms.reduce((s, w) => s + (f.includes(w) ? 1 / df.get(w)! : 0), 0) })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 3);
      if (!ranked.length) return "";
      const out: string[] = [];
      for (const { f } of ranked) {
        out.push(`■ ${f.split("\n")[0].trim()}`);
        const seen: number[] = [];
        for (const w of terms) { const i = f.indexOf(w); if (i < 0 || seen.some((s) => Math.abs(s - i) < 400)) continue; seen.push(i); out.push(f.slice(Math.max(0, i - 400), i + 400).replace(/\s+/g, " ")); }
      }
      return out.join("\n…\n");
    };
    for (const x of res.filter((r) => r.v.status === "unsure").sort((a, b) => worthOrder(a.d, b.d))) {
      if (usage.usd >= cap) break;
      if (/^試験の正解/.test(x.v.why)) continue; // spec.json の問題で確かめる物（コードを読ませても答えが出ない）
      const code = snippets(keyTerms(x.d.title));
      if (!code) continue;
      const prompt = `竹内さんの決め:\n${maskNames(`${x.d.title}\n${x.d.text}`).slice(0, 900)}\n\nコードの抜き出し（語の多いファイル上位3つ）:\n${code.slice(0, 6000)}\n\nこの決めは、このコード（指示文・材料の文・会社の事実・計算）に入っているか。1行で「答え｜理由（30字）」。答えは 入っている／入っていない／食い違う（コードが決めと逆の事を言う）／分からない のどれか`.replace(/\\/g, "／");
      const r = await callDeepSeek("あなたはコードの点検係。1行だけで答える。", prompt, { thinking: false, temperature: 0, maxTokens: 120, timeoutMs: 45_000 });
      usage.calls++;
      if (!r) continue;
      const p = altPriceOf(r.model || "deepseek"); if (p) usage.usd += ((r.usage.input - r.usage.cacheHit) * p.in + r.usage.cacheHit * p.read + r.usage.output * p.out) / 1e6;
      const a = r.text.trim().split("\n")[0];
      const where = code.split("\n")[0].replace(/^■ /, "").slice(0, 60);
      if (/^入っている/.test(a)) x.v = { ...x.v, status: "in", why: `DeepSeek: ${a.slice(0, 60)}（${where}）` };
      // 食い違う・入っていないは自動で数を動かさず「迷う」のまま理由に残す（目で読む一覧へ）。食い違うは引越し業者の型（12/06 夜に本番で見つかった）
      else if (/^(?:食い違う|入っていない)/.test(a)) x.v = { ...x.v, why: `DeepSeek: ${a.slice(0, 70)}（${where}）` };
    }
  }
  const zero = (): Record<Status, number> => ({ in: 0, partial: 0, built_off: 0, in_ledger: 0, principle: 0, unsure: 0, not_built: 0 });
  const byStatus = zero(); const bySrc: Record<string, Record<Status, number>> = {};
  for (const { d, v } of res) { byStatus[v.status]++; (bySrc[d.src] ??= zero())[v.status]++; }
  const pick = (s: Status) => res.filter((x) => x.v.status === s).sort((a, b) => worthOrder(a.d, b.d));

  const conflicts: DecisionsReflected["conflicts"] = [];
  if (o.conflicts) {
    type E = { id: string; title: string; embedding: string | null };
    const emb = (await pageAll<E>((from) => sb.from("system_design_thinking").select("id,title,embedding").eq("is_current", true).contains("tags", ["竹内さんの決定"]).order("created_at").range(from, from + 999)))
      .map((r) => ({ id: r.id, title: r.title, v: r.embedding ? (JSON.parse(r.embedding) as number[]) : null })).filter((r) => r.v);
    for (let i = 0; i < emb.length; i++) for (let j = i + 1; j < emb.length; j++) {
      const c = cosine(emb[i].v!, emb[j].v!);
      if (c >= 0.9) conflicts.push({ a: emb[i].id.slice(0, 8), b: emb[j].id.slice(0, 8), ta: emb[i].title, tb: emb[j].title, cos: Math.round(c * 1000) / 1000 });
    }
    conflicts.sort((a, b) => b.cos - a.cos);
    if (o.llm && conflicts.length) {
      const { callDeepSeek } = await import("../app/lib/vision-alt-provider");
      const { altPriceOf } = await import("../app/lib/llm-price");
      const cap = o.capUsd ?? 0.3;
      const byId = new Map(kb.map((r) => [r.id.slice(0, 8), r]));
      for (const c of conflicts.slice(0, 60)) {
        if (usage.usd >= cap) break;
        const A = byId.get(c.a), B = byId.get(c.b);
        const prompt = `2つの決まりを読み、食い違うか答える。1語だけ: 食い違う／同じ／別\nA（${A?.created_at.slice(0, 10)}）: ${maskNames(`${c.ta}\n${A?.insight ?? ""}`).slice(0, 600)}\nB（${B?.created_at.slice(0, 10)}）: ${maskNames(`${c.tb}\n${B?.insight ?? ""}`).slice(0, 600)}`;
        const r = await callDeepSeek("あなたは決まりの整理係。答えは1語だけ。", prompt, { thinking: false, temperature: 0, maxTokens: 8, timeoutMs: 30_000 });
        usage.calls++;
        if (r) { const p = altPriceOf(r.model || "deepseek"); if (p) usage.usd += ((r.usage.input - r.usage.cacheHit) * p.in + r.usage.cacheHit * p.read + r.usage.output * p.out) / 1e6; c.llm = r.text.trim().slice(0, 6); }
      }
    }
  }
  const now = Date.now();
  const aged = (s: Status) => res.filter((x) => x.v.status === s).map((x) => ({ ...x, days: daysSince(x.d.createdAt, now) }))
    .sort((a, b) => Number(!!a.v.offHint) - Number(!!b.v.offHint) || Number(!!a.v.partialOk) - Number(!!b.v.partialOk) || (b.days ?? -1) - (a.days ?? -1) || worthOrder(a.d, b.d));
  const offByAge = aged("built_off");
  const envClasses: Record<string, number> = {};
  for (const n of envOnly) envClasses[envClassOf(n)] = (envClasses[envClassOf(n)] ?? 0) + 1;
  return { n: res.length, byStatus, bySrc, notBuilt: pick("not_built"), builtOff: pick("built_off"), unsure: pick("unsure"), partial: aged("partial"), offByAge,
    offDaysGt3: offByAge.filter((x) => !x.v.offHint && (x.days ?? 0) > 3).length, envClasses, conflicts, usage,
    verdicts: res.map(({ d, v }) => ({ kbId: d.kbId ?? null, status: v.status, why: v.why, ledger: v.ledger })) };
}

/** 毎朝の1枚の見出しと上位（名前は伏せる） */
export function decisionsMorningLines(r: DecisionsReflected, top = 10): string[] {
  const b = r.byStatus;
  const conf = r.conflicts.filter((c) => !c.llm || /食い違/.test(c.llm));
  return [
    `### 芯: 決めたのに入っていない（決め ${r.n}・作っていない ${b.not_built}・止めたまま ${b.built_off}（3日超 ${r.offDaysGt3}）・一部だけ ${b.partial}${r.partial.some((x) => x.v.partialOk) ? `（うち一部でよい ${r.partial.filter((x) => x.v.partialOk).length}）` : ""}・台帳で作りかけ ${b.in_ledger}・迷う ${b.unsure}・入っている ${b.in}・考え方 ${b.principle}${r.conflicts.length ? `・食い違いの候補 ${conf.length}` : ""}）`,
    ...r.notBuilt.slice(0, top).map(({ d, v }) => `- 作っていない｜P${d.priority ?? "-"}｜${maskNames(d.title).slice(0, 70)}｜${d.src === "kb" ? `KB ${d.kbId!.slice(0, 8)}` : d.src}｜${v.why}`),
    ...offLines(r, top),
  ];
}

/** 止めたまま・一部だけを決めの日からの日数つきで（古い順・★＝決めの向きが off かも・◎＝一部でよいの決め）。12/11 作業員D（統括役の頼み a・b） */
export function offLines(r: Pick<DecisionsReflected, "offByAge" | "partial">, top = 10): string[] {
  const src = (d: Decision) => (d.src === "kb" ? `KB ${d.kbId!.slice(0, 8)}` : d.src);
  const days = (n: number | null) => (n == null ? "?日" : `${n}日`);
  return [
    ...r.offByAge.slice(0, top).map(({ d, v, days: n }) => `- 止めたまま${v.offHint ? "★" : ""}｜P${d.priority ?? "-"}｜${days(n)}｜${maskNames(d.title).slice(0, 60)}｜${src(d)}｜${v.why}`),
    ...r.partial.slice(0, top).map(({ d, v, days: n }) => `- 一部だけ${v.partialOk ? "◎" : ""}｜P${d.priority ?? "-"}｜${days(n)}｜${maskNames(d.title).slice(0, 60)}｜${src(d)}｜${v.why}`),
  ];
}
/** self-improve の coreFix に出す止めたままの上位（★を除く・3日超・古い順） */
export function offFixTop(r: Pick<DecisionsReflected, "offByAge">, n = 3): string[] {
  return r.offByAge.filter((x) => !x.v.offHint && (x.days ?? 0) > 3).slice(0, n)
    .map(({ d, v, days }) => `止めたまま ${days}日: ${maskNames(d.title).slice(0, 50)}（${d.src === "kb" ? `KB ${d.kbId!.slice(0, 8)}` : d.src}・${v.switches.slice(0, 2).join("・") || v.why.slice(0, 30)}）→ 段上げか影の比べ`);
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const top = Number(arg("top", "10"));
  const r = await checkDecisionsReflected(sb, { conflicts: flag("conflicts"), llm: flag("llm"), capUsd: Number(arg("cap-usd", "0.3")) });
  console.log(decisionsMorningLines(r, top).join("\n"));
  console.log(`\n出どころ別: ${Object.entries(r.bySrc).map(([k, v]) => `${k} ${Object.entries(v).filter(([, n]) => n).map(([s, n]) => `${STATUS_JA[s as Status]} ${n}`).join("・")}`).join("／")}`);
  console.log(`\n名簿の外（env だけ）のスイッチ: ${Object.entries(r.envClasses).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}（A 既定 on／B 既定 off・戻す注記あり＝決めが off 側／C 既定 off・注記なし／V 値／? 読めない）`);
  if (r.conflicts.length) console.log(`\n食い違いの候補（近さ 0.90 以上・${r.conflicts.length}組${flag("llm") ? `・DeepSeek ${r.usage.calls}回 $${r.usage.usd.toFixed(4)}` : ""}）:\n${r.conflicts.filter((c) => !c.llm || /食い違/.test(c.llm)).slice(0, top).map((c) => `- ${c.cos}｜${c.a}「${maskNames(c.ta).slice(0, 40)}」×${c.b}「${maskNames(c.tb).slice(0, 40)}」${c.llm ? `→ ${c.llm}` : ""}`).join("\n")}`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ ...r, notBuilt: r.notBuilt.map((x) => ({ key: x.d.key, title: maskNames(x.d.title), p: x.d.priority, why: x.v.why })), builtOff: r.builtOff.map((x) => ({ key: x.d.key, title: maskNames(x.d.title), p: x.d.priority, why: x.v.why, switches: x.v.switches, ledger: x.v.ledger })), unsure: r.unsure.map((x) => ({ key: x.d.key, title: maskNames(x.d.title), p: x.d.priority, why: x.v.why })) }, null, 1));
  if (arg("md")) writeFileSync(arg("md"), [`# 決めたのに入っていない（${new Date().toISOString().slice(0, 16)}）`, ...decisionsMorningLines(r, 1000), "", "## 止めたまま（影の比べ・段上げの候補）", ...r.builtOff.map(({ d, v }) => `- P${d.priority ?? "-"}｜${maskNames(d.title).slice(0, 80)}｜${v.why}${v.ledger.length ? `｜台帳 #${v.ledger.join(",#")}` : ""}`)].join("\n"));
  if (flag("write")) {
    let added = 0;
    for (const { d, v } of r.notBuilt) {
      if (v.ledger.length) continue;
      const title = `決めたのに入っていない: ${maskNames(d.title).slice(0, 90)}`;
      const { data: dup } = await sb.from("work_items").select("id").eq("title", title).limit(1);
      if (dup?.length) continue;
      const { error } = await sb.from("work_items").insert({ title, origin: "meeting", stage: "todo", owner: null, kb_ids: d.kbId ? [d.kbId] : [], priority: (d.priority ?? 2) * 10 + 50, next_step: `check-decisions-reflected: ${v.why}。中身を読み、作る物（コード・スイッチ・指示文）を決めて持ち主を割り振る（出どころ ${d.src === "kb" ? `KB ${d.kbId!.slice(0, 8)}` : d.key.replace(/^memory:/, "記憶 ")}）` });
      if (!error) added++;
    }
    console.log(`\n台帳に足した: ${added}行（origin=meeting・持ち主なし）`);
  }
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/check-decisions-reflected.ts")) main().catch((e) => { console.error(e); process.exit(1); });
