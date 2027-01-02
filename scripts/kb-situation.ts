// scripts/kb-situation.ts — 竹内さんの決定（設計知見 P1）に「状況」を付ける・34問で当て方を比べる（app/lib/brain-kb-situation.ts）
//
// 使い方:
//   写し（DB を読むだけ）: npx tsx --env-file=.env.local scripts/kb-situation.ts --snapshot [--out=scripts/.out/kb-p1.json]
//   状況を付ける（Haiku・付いていない行だけ・上限 $1）: npx tsx --env-file=.env.local scripts/kb-situation.ts --structure [--in=scripts/.out/kb-p1.json] [--max-usd=1] [--dry] [--only=id8,id8,…]
//     2026-12-24 W2（統括役 12/24）: --only＝その行だけ付ける（id の頭で当てる）。送る前に題・本文・理由の人の名前を伏せる（maskNamesForStructure・伏せ残りがあれば送らない）
//     → app/lib/kb-situations.json（DB には書かない。新しい決定が増えたら同じ命令で足りない行だけ足す）
//   比べ（LLM なし・DB なし）: npx tsx scripts/kb-situation.ts --eval [--in=scripts/.out/kb-p1.json] [--labels=scripts/brain-exam/kb-situation-labels.json] [--show]
//     34問（優先順位の段の確かめの問題）で、旧＝場面の語の点（pickPulledRows の P1・上位5）と新＝状況の当て方（上位3）の精度・拾い率
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { TRIGGERS, SENT_FLAGS, STAGES, QUALIFIERS, normalizeKbSituation, turnSituationOf, type KbSituation, type TurnFacts } from "../app/lib/brain-kb-situation";
import { maskForLlm } from "../app/lib/design-knowledge-curation";

const argv = process.argv.slice(2);
const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => argv.includes(`--${k}`);
const IN = arg("in") ?? "scripts/.out/kb-p1.json";
const SIT_FILE = "app/lib/kb-situations.json";
export const PRIO_34 = "q047,q048,q053,q054,q055,q076,q077,q078,q079,q106,q107,q139,q150,q138,q140,q141,q142,q143,q144,q149,q151,q156,q157,q163,q133,q134,q135,q136,q137,q160,q168,q181,q186,q194".split(",");

export type KbRow = { id: string; title: string; insight: string | null; rationale: string | null; context: string | null; tags: string[] | null; priority: number | null; created_at: string };

async function snapshot() {
  const { createClient } = await import("@supabase/supabase-js");
  const { loadRagRows } = await import("../app/lib/design-knowledge-rag-server");
  const { isReplyP1Decision } = await import("../app/lib/brain-priority-server");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const rows = await loadRagRows(sb);
  const p1 = rows.filter((r) => r.is_current && isReplyP1Decision(r));
  const out = arg("out") ?? IN;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(p1.map((r) => { const x = r as unknown as KbRow; return { id: x.id, title: x.title, insight: x.insight, rationale: x.rationale, context: x.context, tags: x.tags, priority: x.priority, created_at: x.created_at }; }), null, 1));
  console.log(`現行 ${rows.length}行・返信の P1 の決定 ${p1.length}行 → ${out}`);
}

// ── 状況を付ける（Haiku） ──────────────────────────────────────────────────
/** 札付けの前置き（語彙と注意）。夜の札付け scripts/kb-sit-tag.ts も同じ物を使う（正本は1つ） */
export const KB_SIT_SYSTEM = `あなたは不動産仲介（スモラ）の LINE 返信のルール集を整理する係です。各ルール（竹内さんの決定）が「どんな状況の番に当てる決まりか」を決まった語彙で書き出します。
語彙（これ以外の値は使わない）:
triggers（お客様が今回何を言った・聞いた・頼んだか。ルールが当てはまるきっかけ。複数可）:
${Object.entries(TRIGGERS).map(([k, v]) => `  ${k}: ${v}`).join("\n")}
stages（会話の段。ルールが段を限る時だけ。限らなければ []）: ${STAGES.join(" / ")}
requires（ルールが当てはまる前提として「もう送った・した事」。前提が無ければ []）／excludes（「まだしていない事」が前提の時の物）:
${Object.entries(SENT_FLAGS).map(([k, v]) => `  ${k}: ${v}`).join("\n")}
qualifiers（きっかけの他に、ルールが当てはまるのに要る状況の条件。題・本文に条件が書いてある時だけ。無ければ []。例「他社と比べているお客様への見積は」→ [competitor]・「物件を出し切った後に条件を足した番」→ [exhausted]・「初回の挨拶の番の持ち込み」→ [first_contact]・「7日以上前の資料の見積の依頼」→ [old_material]・「物件を指さない初期費用の問い」→ [unspecified_property]・「約束の直後のお礼」→ [after_promise]）:
${Object.entries(QUALIFIERS).map(([k, v]) => `  ${k}: ${v}`).join("\n")}
knower（そのルールが扱う問いの答えを知っているのは誰）: materials＝会話・こちらが送った物・資料・会社の事実・業界の一般の知識で答えられる／staff＝スタッフ・管理会社・保証会社に確かめないと分からない（空き・管理会社の判断・まだ作っていない見積・この方の審査の見込み）／any＝問わない
action（ルールが決めている対応）: reply＝この返信で答える／promise＝確かめる・作る・探すと約束する／aix＝AIX ボタンで送る／style＝書き方・言い回し・挨拶・仕組みの決まり（状況で選ばない）
about（ルールが決めている事）: handling＝お客様の言った事をどう扱うか（返信で答える／確かめると約束／AIX のどれで送る／何を先に扱う／誘う・閉じる）／content＝文の中身・言い回し・AIX の文（1通目・2通目・テンプレート）の作り方・書き方・締めの一文（扱いは決めない）／system＝仕組み・画面・運用・cron・記録
match（triggers の当て方）: any＝どれか1つのきっかけがあれば当たる（例「空き状況・見積など確かめれば分かる問い」）／all＝全部のきっかけが同じ番にある時だけ当たる（例「1つの発言に内見＋初期費用の複数の依頼」「見てみたい＋他の候補も」）
general: 特定のきっかけ（お客様の言った事の型）に結び付かない決まり（全部の番に当たる原則・書き方・仕組み・画面・運用）なら true。広くても「ある型のお客様の言葉をどう扱うか」の決まり（例「内覧の日程の調整はスタッフが決めて AIX・確認の約束は要らない」→ [viewing_time, viewing_request]・「検討中は誘わず閉じる」→ [considering]・「送った物件が刺さっているかを読む」→ [interest]・「審査は気に入った部屋ならかけてみる」→ [screening_concern, apply_intent]）は general=false で triggers を付ける。1つの行に別々の決まりが並ぶ時は、それぞれのきっかけを全部 triggers に入れて match=any
注意: 題の話題の語（費用・審査・内覧）だけで triggers を広げない。ルールが本当に当てはまるきっかけだけ。例「見積の依頼の番は約束の返信」→ triggers [cost_request]・excludes []・knower staff・action promise。「送った見積の金額の確かめは返信で答える」→ [cost_confirm_sent]・requires [estimate_sent]・materials・reply。「審査の相談→AIX 管理会社に確認した」→ [screening_concern]・staff・aix（申込の流れの質問 apply_process ではない）。
答えは JSON の配列だけ: [{"id":"…","general":false,"about":"handling|content|system","match":"any|all","triggers":[…],"qualifiers":[…],"stages":[…],"requires":[…],"excludes":[…],"knower":"…","action":"…","aix":"AIX のボタン名・キー（action=aix の時だけ・無ければ null）","summary":"状況→対応 を40字以内"}]`;

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/**
 * 2026-12-24 作業員W2（統括役 12/24「本文と理由の人の名前を伏せてから送って」）: 札付け（Haiku）に送る前に人の名前を伏せる。
 *   記入欄の値・電話・メールは maskForLlm（設計知見を外に渡す時の共通の伏せ）。そのうえで
 *   ① 事例の書き出しの名前（例「KAWASAKI 12/10:」＝LINE の表示名＋日付）② 敬称つきの名前（〇〇様・〇〇さん 等。竹内さん・お客様・管理会社さん等の役の言葉は残す）
 */
const NAME_ROLE_RE = /竹内|スモラ|客|皆|オーナー|管理|担当|社員|従業員|スタッフ|業者|大家|相手|他社|子|家族|奥|旦那|彼女|彼氏|友達|〇|○|◯|＊|\*/;
/** 敬称の形でも名前でない語（同様・お疲れ様・たくさん・おかげさま・赤ちゃん 等） */
const NOT_NAME_BEFORE_RE = /(?:同|仕|模|異|多|一|有|態|今|疲れ|苦労|世話|馳走|待たせ|如何|たく|みな|おじ|おば|おかげ|赤|隣|医者|屋)$/;
const KNOWN_LATIN = new Set(["AIX", "LINE", "AI", "OK", "KB", "URL", "LLM", "SUUMO", "TPO", "OCR", "RAG", "DB", "API", "SNS", "PDF", "ID", "No"]);
export function maskNamesForStructure(text: string): string {
  return maskForLlm(text)
    .replace(/(^|[\s。「（(：:])([A-Za-zＡ-Ｚａ-ｚ][A-Za-zＡ-Ｚａ-ｚ.\-ー]{1,20})(?=\s*\d{1,2}\/\d{1,2})/g, (m, pre: string, w: string) => (KNOWN_LATIN.has(w) ? m : `${pre}［名前］`))
    .replace(/([^\s、。・「」『』（）()：:，,！!？?／/［］]{1,8})(様(?![子々式相変])|さま|さん|くん|ちゃん(?!と)|氏)/g, (m, w: string, h: string) => (NAME_ROLE_RE.test(w) || NOT_NAME_BEFORE_RE.test(w) ? m : `［名前］${h}`));
}
/** 伏せ残り（送らない）: 書き出しの形の名前が残る */
export function nameLeftForStructure(text: string): string | null {
  const m = text.match(/(?:^|[\s。「（(：:])([A-Za-zＡ-Ｚａ-ｚ]{3,20})\s*\d{1,2}\/\d{1,2}/);
  return m && !KNOWN_LATIN.has(m[1]) ? "書き出しの名前" : null;
}
export function rowText(r: KbRow): string {
  const m = (x: unknown, n: number) => maskNamesForStructure(clip(x, n));
  return `id: ${r.id}\n題: ${m(r.title, 300)}\n本文: ${m(r.insight, 700)}\n理由: ${m(r.rationale, 250)}\n札: ${(r.tags ?? []).join(" / ")}`;
}
async function structure() {
  const rows = JSON.parse(readFileSync(IN, "utf8")) as KbRow[];
  const cur: Record<string, KbSituation> = existsSync(SIT_FILE) ? Object.fromEntries((JSON.parse(readFileSync(SIT_FILE, "utf8")).items as KbSituation[]).map((s) => [s.id, s])) : {};
  const only = (arg("only") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const miss = only.filter((o) => !rows.some((r) => r.id.startsWith(o)));
  if (miss.length) console.log(`--only で写しに無い行: ${miss.join(",")}`);
  const todo = rows.filter((r) => (!only.length || only.some((o) => r.id.startsWith(o))) && (flag("force") || !cur[r.id]));
  const left = todo.map((r) => [r.id.slice(0, 8), nameLeftForStructure(rowText(r))] as const).filter(([, w]) => w);
  if (left.length) { console.log(`伏せ残りがあるので送らない: ${left.map(([id, w]) => `${id}（${w}）`).join("・")}`); return; }
  const masked = todo.filter((r) => rowText(r) !== `id: ${r.id}\n題: ${clip(r.title, 300)}\n本文: ${clip(r.insight, 700)}\n理由: ${clip(r.rationale, 250)}\n札: ${(r.tags ?? []).join(" / ")}`);
  console.log(`伏せた行 ${masked.length}/${todo.length}${masked.length ? `（${masked.map((r) => r.id.slice(0, 8)).join(",")}）` : ""}`);
  const maxUsd = Number(arg("max-usd") ?? "1");
  const B = 8;
  const estIn = todo.reduce((a, r) => a + rowText(r).length, 0) * 1.1 + Math.ceil(todo.length / B) * KB_SIT_SYSTEM.length * 1.1;
  const estUsd = (estIn / 1e6) * 1 + ((todo.length * 220) / 1e6) * 5;
  console.log(`付いていない行 ${todo.length}/${rows.length}・見込み 約 $${estUsd.toFixed(3)}（上限 $${maxUsd}）`);
  if (flag("dry") || !todo.length) return;
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  let usd = 0;
  for (let i = 0; i < todo.length; i += B) {
    if (usd >= maxUsd) { console.log(`上限 $${maxUsd} に届いた → 止める（残り ${todo.length - i}行）`); break; }
    const batch = todo.slice(i, i + B);
    const res = await ai.messages.create({ model: "claude-haiku-4-5-20251001", max_tokens: 4000, temperature: 0, system: KB_SIT_SYSTEM, messages: [{ role: "user", content: batch.map(rowText).join("\n\n---\n\n") }] });
    usd += (res.usage.input_tokens / 1e6) * 1 + (res.usage.output_tokens / 1e6) * 5;
    const txt = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
    let arr: unknown[] = [];
    try { arr = JSON.parse(txt.slice(txt.indexOf("["), txt.lastIndexOf("]") + 1)); } catch { console.log(`  読めない答え（${i}）: ${txt.slice(0, 120)}`); }
    for (const x of arr) {
      const id = String((x as Record<string, unknown>)?.id ?? "");
      const r = batch.find((b) => b.id === id || b.id.startsWith(id));
      const s = r ? normalizeKbSituation(r.id, x) : null;
      if (s) cur[s.id] = s;
    }
    console.log(`  ${Math.min(i + B, todo.length)}/${todo.length}・累計 $${usd.toFixed(4)}`);
  }
  const ids = new Set(rows.map((r) => r.id));
  const items = Object.values(cur).sort((a, b) => (a.id < b.id ? -1 : 1));
  writeFileSync(SIT_FILE, JSON.stringify({ note: "竹内さんの決定（設計知見 P1・返信の決定）の状況。scripts/kb-situation.ts --structure で Haiku が付けた（DB には書かない）。語彙は app/lib/brain-kb-situation.ts", builtAt: new Date().toISOString(), model: "claude-haiku-4-5-20251001", items }, null, 1) + "\n");
  console.log(`書いた ${items.length}行（写しに無い行 ${items.filter((s) => !ids.has(s.id)).length}）・費用 $${usd.toFixed(4)} → ${SIT_FILE}`);
}

// ── 比べ（34問） ────────────────────────────────────────────────────────────
type Labels = Record<string, { relevant: string[]; note: string }>;
/** 試験の問題 → 番の事実（台帳・会話の写しから。本番の brain-core と同じ意味の事実） */
export function factsOfProblem(p: Record<string, any>): TurnFacts {
  const L = p.ledger ?? {};
  const logs = (L.aix_usage_logs ?? []).map((x: any) => x.row ?? x);
  const ctx = (p.context ?? []) as Array<{ s: string; t: string; aix?: boolean }>;
  const estimateSent = logs.some((r: any) => r.estimate_sent === true || r.aix_type === "estimate_sheet") || (L.estimate_records ?? []).length > 0 || ctx.some((m) => m.s === "staff" && /御?見積書(?:を)?(?:同封|お送り|送付)/.test(m.t ?? ""));
  const propertiesSent = (L.sent_properties ?? []).length + logs.filter((r: any) => /property_(?:send|recommendation)/.test(String(r.aix_type))).length;
  const viewingBooked = (L.viewings ?? []).length > 0 || logs.some((r: any) => r.aix_type === "meeting_place");
  const lastStaff = [...ctx].reverse().find((m) => m.s === "staff")?.t ?? "";
  const promiseOpen = /(?:確認|交渉|ピックアップ|ご用意)させて(?:頂|いただ)きます|お送りさせて(?:頂|いただ)きます(?!。?$)|確認出来次第|出次第/.test(lastStaff);
  const status = [...logs].reverse().find((r: any) => r.conversation_status)?.conversation_status ?? null;
  return { text: String(p.customer ?? ""), hasImage: /\[画像\]/.test(String(p.customer ?? "")), estimateSent, propertiesSent, viewingBooked, promiseOpen, status, firstContact: !ctx.some((m) => m.s === "staff"), lastStaff: lastStaff || null, ...(p.at ? { nowMs: Date.parse(String(p.at)) } : {}) }; // 2026-12-23 作業員W1（#818・R2）: 前のこちらの通（--context の時だけ当て方に使う）
}

async function evaluate() {
  const { loadExamProblems } = await import("./lib/exam-brain-io");
  const { pickPulledRows } = await import("../app/lib/brain-priority-server");
  const { resolveReplyScene } = await import("../app/lib/reply-scene");
  const rows = JSON.parse(readFileSync(IN, "utf8")) as KbRow[];
  const sits = existsSync(SIT_FILE) ? (JSON.parse(readFileSync(SIT_FILE, "utf8")).items as KbSituation[]) : [];
  const order = new Map(rows.map((r, i) => [r.id, i]));
  const sitMap = new Map(sits.filter((s) => order.has(s.id)).map((s) => [s.id, s]));
  const labelsFile = arg("labels") ?? "scripts/brain-exam/kb-situation-labels.json";
  const labels: Labels = existsSync(labelsFile) ? JSON.parse(readFileSync(labelsFile, "utf8")).labels : {};
  const { full } = loadExamProblems(".");
  const rag = rows.map((r) => ({ ...r, is_current: true })) as never[];
  const tot = { old3: { tp: 0, n: 0 }, old: { tp: 0, n: 0 }, neu: { tp: 0, n: 0 }, rel: 0, oldHit: 0, neuHit: 0, oldWrong: 0, neuWrong: 0 };
  const per: Array<Record<string, unknown>> = [];
  for (const id of PRIO_34) {
    const p = full.get(id) as Record<string, any> | undefined;
    if (!p) { console.log(`${id}: 問題が無い`); continue; }
    const f = factsOfProblem(p);
    const scene = resolveReplyScene({ customerText: f.text }).scene;
    const old = pickPulledRows(rag, scene, f.text, "2026-10-23T00:00:00Z", { p1: true }).filter((r) => r.priority !== 0).map((r) => r.id);
    const t = turnSituationOf(f);
    // 本番と同じ道（pickPulledRows の状況の枝）で引く
    const neu = pickPulledRows(rag, scene, f.text, "2026-10-23T00:00:00Z", { situation: t, sits: sitMap, context: flag("context") ? { on: true, lastStaff: f.lastStaff ?? null } : null }).filter((r) => r.priority !== 0).map((r) => ({ id: r.id, why: r.sit ?? "" }));
    const rel = new Set((labels[id]?.relevant ?? []).map((pre) => rows.find((r) => r.id.startsWith(pre))?.id ?? `?${pre}`));
    for (const x of rel) if (x.startsWith("?")) console.log(`${id}: 正解の id ${x.slice(1)} が写しに無い`);
    const oldTp = old.filter((x) => rel.has(x)).length, neuTp = neu.filter((m) => rel.has(m.id)).length;
    const old3 = old.slice(0, 3); tot.old3.tp += old3.filter((x) => rel.has(x)).length; tot.old3.n += old3.length;
    tot.old.tp += oldTp; tot.old.n += old.length; tot.neu.tp += neuTp; tot.neu.n += neu.length; tot.rel += rel.size;
    tot.oldHit += oldTp; tot.neuHit += neuTp;
    if (old.length > oldTp) tot.oldWrong++;
    if (neu.length > neuTp) tot.neuWrong++;
    per.push({ id, scene, triggers: t.triggers, sent: Object.entries(t.sent).filter(([, v]) => v).map(([k]) => k), stage: t.stage, knower: t.knower, old, neu: neu.map((m) => `${m.id.slice(0, 8)}(${m.why})`), rel: [...rel] });
    if (flag("show")) {
      const title = (x: string) => clip(rows.find((r) => r.id === x)?.title, 80);
      console.log(`\n## ${id} 場面=${scene} きっかけ=${t.triggers.join(",")} 前提=${per.at(-1)!.sent} 段=${t.stage} 知る=${JSON.stringify(t.knower)}`);
      console.log(`  C: ${clip(f.text, 120)}`);
      for (const x of old) console.log(`  旧 ${rel.has(x) ? "○" : "×"} ${x.slice(0, 8)} ${title(x)}`);
      for (const m of neu) console.log(`  新 ${rel.has(m.id) ? "○" : "×"} ${m.id.slice(0, 8)} [${m.why}] ${title(m.id)}`);
      for (const x of rel) if (!old.includes(x) && !neu.some((m) => m.id === x)) console.log(`  　 ・正解だが どちらも引かない ${x.slice(0, 8)} ${title(x)}`);
    }
  }
  const pr = (o: { tp: number; n: number }) => (o.n ? o.tp / o.n : 0);
  const rc = (h: number) => (tot.rel ? h / tot.rel : 0);
  console.log(`\n【34問の比べ】正解の行（関係する決定）計 ${tot.rel}件・関係する決定が1つ以上ある問題 ${Object.values(labels).filter((l) => l.relevant.length).length}問`);
  console.log(`  旧（場面の語の点・上位5）: 引いた ${tot.old.n}件・当たり ${tot.old.tp} → 精度 ${(pr(tot.old) * 100).toFixed(0)}%・拾い率 ${(rc(tot.oldHit) * 100).toFixed(0)}%・違う決定を引いた問題 ${tot.oldWrong}問`);
  console.log(`  旧（同じ数で比べる・上位3）: 引いた ${tot.old3.n}件・当たり ${tot.old3.tp} → 精度 ${(pr(tot.old3) * 100).toFixed(0)}%・拾い率 ${(rc(tot.old3.tp) * 100).toFixed(0)}%`);
  console.log(`  新（状況の当て方・上位3）: 引いた ${tot.neu.n}件・当たり ${tot.neu.tp} → 精度 ${(pr(tot.neu) * 100).toFixed(0)}%・拾い率 ${(rc(tot.neuHit) * 100).toFixed(0)}%・違う決定を引いた問題 ${tot.neuWrong}問`);
  if (arg("json")) writeFileSync(arg("json")!, JSON.stringify({ tot, per }, null, 1));
}

const main = flag("snapshot") ? snapshot : flag("structure") ? structure : flag("eval") ? evaluate : async () => console.log("--snapshot / --structure / --eval");
if (/kb-situation.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e); process.exit(1); });
