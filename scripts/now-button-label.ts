// scripts/now-button-label.ts — 竹内さんの番に「今のボタンで読むと」の印（ア 押した／イ ボタンがあったのに手打ち／ウ ボタンが無かった頃の手打ち／エ 返信）を付ける
//   台帳 #1826・KB 4b2ab4bd（竹内さん 12/26 11時）・統括役 12/26 11時台「印は今夜で・迷う物だけ伏せた文で夜に DeepSeek・印が合っているかは竹内さんが実際に押した番で測る」
// 2026-12-26 作業員W2:
//   読み＝app/lib/now-button.ts（aix-should-be と aix-by-text-turn を束ねるだけ・新しい読みは作らない）・番＝scripts/lib/now-button-turns.ts（#1682 の turns.jsonl と同じ切り方）
//   文は takeuchi_records（竹内さんの sure の送信・伏せ済み）の quote だけ。messages は通の印（送り手・時刻・書き手・AIX の印）だけ読む＝本文を読まない
//   出力は本文なし（会話は頭8字）: <out>/now-button.jsonl（番ごと）・now-button-msgs.jsonl（記録の行ごと）・now-button-summary.json と日付の写し
//   一致の数え方（c932b191: ボタンがあったのに手打ちの番は外れ）は変えない（ここは学ぶ・当てはめる側の正解だけ）
//
// 実行:
//   夜（JST 22時〜翌9時）: npx tsx --env-file=.env.local scripts/now-button-label.ts            … 印と数え（DB は読むだけ・LLM 0）
//                          LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/now-button-label.ts --llm [--llm-max=200] [--llm-check=60] [--cap-usd=0.5]
//                                                                                                … 迷う番だけ伏せた文で DeepSeek（memory/test_protocol_brain.md・入口 setupLlmTest）
//                                                                                                  答えは <out>/now-button-llm.json（番の鍵と答えの鍵だけ）に書く
//                          … --apply                                                              … takeuchi_records.axis_values.now_button に足す（押した番での当たりが門を通った時だけ・他の鍵は消さない）
//                                                                                                  --llm の無い回は 24時間以内の now-button-llm.json の答えを使う（答えを見てから書ける・--no-llm-file で使わない）
//   昼（JST 9〜22時）: --convs=<頭8字,…>（5つまで）の見本だけ（ファイルにも表にも書かない・--llm と --apply は断る）
import { createClient } from "@supabase/supabase-js";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { TEST_CONVERSATION_IDS } from "../app/lib/test-conversations";
import {
  readTurn, readTypedText, pressCheckOf, pressCheckLine, pressCheckPasses, nowButtonSummaryOf, nowButtonMorningLine, nowButtonActOf, resolveTornByPick,
  NOW_BUTTON_VERSION, PICK_REPLY, type TurnRead, type PressCheckRow,
} from "../app/lib/now-button";
import { recordByMessageId, nowButtonTurnsOf, turnKeyOf, pickPromptOf, pickOf, pressedTextsOf, stableJsonOf, parseLlmPicksFile, PICK_SYSTEM, type NbMsg, type NbAix, type NbRec, type NbTurn, type PickCandidate, type LlmPicksFile } from "./lib/now-button-turns";
import type { LlmTestHarness } from "./lib/llm-test-harness";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const APPLY = flag("apply");
const LLM = flag("llm");
const LLM_MAX = Math.max(0, Number(arg("llm-max", "800")) || 0);
const LLM_CHECK = Math.max(0, Number(arg("llm-check", "80")) || 0);
const CAP_USD = Number(arg("cap-usd", "0.8")) || 0.8;
/** 夜の DeepSeek を同時に投げる数（PC と DeepSeek に重くしない） */
const LLM_PAR = 4;
const CONVS = arg("convs").split(",").map((x) => x.trim()).filter(Boolean);
/** 夜の答えを表に入れてよい線（押した番の迷うで当たった割合・数） */
const LLM_GATE = { minAgree: 0.9, minN: 20 } as const;
/** 押した番の迷うで当たりが低い時は、手打ちの番には聞かない（無駄に払わない） */
const LLM_STOP_BELOW = 0.7;

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const pc = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "-");
const inc = (m: Record<string, number>, k: string, v = 1) => { m[k] = (m[k] ?? 0) + v; };
type FileTurn = { conv: string; n: number; at: string; act: string; scope: string; writerSrc: string | null };
type OutRow = Record<string, unknown>;

async function main() {
  const jstH = (new Date().getUTCHours() + 9) % 24;
  const daytime = jstH >= 9 && jstH < 22;
  if (daytime && (!CONVS.length || CONVS.length > 5 || APPLY || LLM)) throw new Error("JST 9〜22時は --convs=<頭8字>（5つまで）の見本だけ（--llm と --apply は夜だけ）");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（takeuchi_records は公開キーで読めない）");
  const sample = CONVS.length > 0;
  const outDir = arg("out", join(examCacheRoot(), "full-record"));
  const turnsPath = join(outDir, "turns.jsonl");
  if (!existsSync(turnsPath)) throw new Error(`全部の記録の番が無い: ${turnsPath}（先に scripts/full-record-turns.ts）`);
  const fileTurns = readFileSync(turnsPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as FileTurn);
  const fileBy = new Map(fileTurns.map((r) => [turnKeyOf(r.conv, r.at), r]));
  const skip = new Set<string>(TEST_CONVERSATION_IDS);

  // ① 竹内さんの記録（伏せ済みの文）
  const cols = "id, origin_ref, kind, said_at, conversation_id, scene_raw, quote, context, also_in, axis_values";
  let recs: NbRec[] = [];
  if (sample) {
    for (const p of CONVS) {
      recs.push(...await fetchAllRows<NbRec>((a, b) => sb.from("takeuchi_records").select(cols).in("kind", ["sent_line", "pressed_aix"]).is("retired_at", null).like("conversation_id", `${p}%`).order("id").range(a, b), { label: `takeuchi_records ${p}` }));
    }
  } else {
    recs = await fetchAllRows<NbRec>((a, b) => sb.from("takeuchi_records").select(cols).in("kind", ["sent_line", "pressed_aix"]).is("retired_at", null).order("id").range(a, b), { label: "takeuchi_records" });
  }
  recs = recs.filter((r) => r.conversation_id && !skip.has(r.conversation_id));
  const kindN = recs.reduce((m, r) => (inc(m, r.kind), m), {} as Record<string, number>);
  console.log(`竹内さんの記録 ${recs.length}（${Object.entries(kindN).map(([k, v]) => `${k} ${v}`).join("・")}）・全部の記録の番 ${fileTurns.length}（${turnsPath}）`);

  // ② 会話ごとに番を切る（通の印だけ・本文を読まない）
  const byMsg = recordByMessageId(recs);
  const convIds = [...new Set(recs.map((r) => r.conversation_id as string))];
  const built: NbTurn[] = [];
  const t0 = Date.now();
  for (let ci = 0; ci < convIds.length; ci++) {
    const c = convIds[ci];
    if (ci && ci % 50 === 0) console.log(`  … ${ci}/${convIds.length}（${Math.round((Date.now() - t0) / 1000)}秒）`);
    const [msgs, aix] = await Promise.all([
      fetchAllRows<NbMsg>((a, b) => sb.from("messages").select("id, sender, created_at, staff_writer, is_aix_generated").eq("conversation_id", c).order("created_at").range(a, b), { label: "messages" }),
      fetchAllRows<NbAix>((a, b) => sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at").eq("conversation_id", c).not("sent_at", "is", null).order("created_at").range(a, b), { label: "aix_usage_logs" }),
    ]);
    built.push(...nowButtonTurnsOf(c, msgs.map((m) => ({ ...m, id: String(m.id) })), aix, byMsg));
  }

  // ③ 番の印（決まりの読み）
  const reads = new Map<string, { turn: NbTurn; read: TurnRead; file: FileTurn | null }>();
  let notInFile = 0;
  for (const bt of built) {
    const k = turnKeyOf(bt.conv8, bt.at);
    const file = fileBy.get(k) ?? null;
    if (!file) notInFile++;
    reads.set(k, { turn: bt, read: readTurn(bt.input), file });
  }
  console.log(`番を切った ${built.length}（全部の記録の番に無い ${notInFile}＝12/25 の表より後の通・書き手の違い）・${Math.round((Date.now() - t0) / 1000)}秒`);

  // ④ 押した番での当たり（決まりの読み・LLM 0）: 押した番の AIX の通の文を手打ちとして読み（手打ちの番と同じ readTurn）、押したボタンと比べる
  const recByRef = new Map(recs.map((r) => [r.origin_ref, r]));
  const checkRows: Array<PressCheckRow & { k: string; scope: string | null; texts: string[] }> = [];
  let pressedNoText = 0;
  for (const [k, x] of reads) {
    const ty = String(x.turn.input.pressed?.aixType ?? "");
    if (!ty || ty === "unknown") continue;
    const texts = pressedTextsOf(x.turn, recByRef);
    if (!texts.length) { pressedNoText++; continue; }
    checkRows.push({ aixType: ty, text: texts, at: x.turn.at, k, scope: x.file?.scope ?? null, texts });
  }
  const check = pressCheckOf(checkRows);
  const checkIn = pressCheckOf(checkRows.filter((r) => r.scope === "in"));
  console.log(`${pressCheckLine(check)}（押した番で AIX の文の通が無い ${pressedNoText} は外した）`);
  console.log(`  申込より前の番だけ: ${pressCheckLine(checkIn)}`);
  console.log(`  ボタンごと（決まった中で同じ/決まった・迷う・読めない）: ${Object.entries(check.byButton).sort((a, b) => b[1].n - a[1].n).map(([kk, v]) => `${kk} ${v.same}/${v.decided}・${v.torn}・${v.missed}`).join("／")}`);
  console.log(`  食い違い（押した→読んだ）: ${Object.entries(check.confusions).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([kk, v]) => `${kk} ${v}`).join("・") || "なし"}`);
  console.log(`  当たりの門（ちょうど同じボタン 90% 以上・決まった 30 以上）: ${pressCheckPasses(check) ? "通る" : "通らない"}`);
  // 迷うの候補に押したボタンが無い番（押した→候補の鍵・理由の型＝鍵と話題の名だけ・本文なし）: 夜の DeepSeek は候補の中からしか選べない＝多い型は候補の作り方を直す
  const tornMiss: Record<string, number> = {};
  for (const r of checkRows) {
    const rd = readTurn({ at: r.at, pressed: null, typed: r.texts.map((x) => ({ text: x, at: r.at })) });
    if (rd.label === "迷う" && !rd.alts.some((kk) => kk.split("/")[0] === r.aixType)) inc(tornMiss, `${r.aixType}→[${rd.alts.join(",")}]（${rd.why}）`);
  }
  const tornMissN = Object.values(tornMiss).reduce((a, b) => a + b, 0);
  console.log(`  迷うの候補に押したボタンが無い ${tornMissN}: ${Object.entries(tornMiss).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([kk, v]) => `${kk} ${v}`).join("／") || "なし"}`);

  // ⑤ 夜の DeepSeek（迷う番だけ・伏せた文だけ・申込以降の番は渡さない）
  const llm = { checkN: 0, checkAgree: 0, asked: 0, picked: 0, reply: 0, none: 0, usd: 0, calls: 0, fail: 0, stopped: "" };
  const llmPick = new Map<string, string>();
  let llmApplied = false;
  if (LLM && !sample) {
    let h: LlmTestHarness | null = null;
    try {
      const { setupLlmTest } = await import("./lib/llm-test-harness");
      h = await setupLlmTest("now-button-label");
      const { deepseekJson, cost, maskForLlm } = await import("./lib/aix-eval-common");
      const { AIX_CATALOG } = await import("../app/lib/aix-catalog");
      const candOf = (key: string): PickCandidate => {
        const [button, picker] = key.split("/");
        const e = AIX_CATALOG.find((x) => x.key === key) ?? AIX_CATALOG.find((x) => x.aixType === button && !x.picker) ?? AIX_CATALOG.find((x) => x.aixType === button);
        return { key, button: e?.button ?? button, picker: e?.picker?.label ?? picker ?? null, staffOnly: e?.staffOnly ?? "", when: e?.when ?? "" };
      };
      const ask = async (typed: string[], ctx: string | null, alts: string[]): Promise<string | null> => {
        if (cost.usd >= CAP_USD) { llm.stopped = `費用の上限 $${CAP_USD}`; return null; }
        const user = pickPromptOf({ typed: typed.map((x) => maskForLlm(x, [])), customerContext: ctx ? maskForLlm(ctx, []) : null, candidates: alts.map(candOf) });
        const j = await deepseekJson(PICK_SYSTEM, user, 200);
        return pickOf(j, alts);
      };
      // 押した番（申込より前の番）の迷うで当たりを測る（手打ちの番と同じ読み・同じ問い）
      const tornPressed = checkRows.filter((r) => r.scope === "in")
        .map((r) => ({ r, read: readTurn({ at: r.at, pressed: null, typed: r.texts.map((x) => ({ text: x, at: r.at })) }) }))
        .filter((x) => x.read.label === "迷う").slice(0, LLM_CHECK);
      for (let i = 0; i < tornPressed.length && !llm.stopped; i += LLM_PAR) {
        await Promise.all(tornPressed.slice(i, i + LLM_PAR).map(async ({ r, read }) => {
          const p = await ask(r.texts, reads.get(r.k)?.turn.customerContext ?? null, read.alts);
          if (p === null) return;
          llm.checkN++;
          if (p !== PICK_REPLY && p.split("/")[0] === r.aixType) llm.checkAgree++;
        }));
      }
      console.log(`夜の答えの当たり（押した番の迷う ${llm.checkN}）: ちょうど同じボタン ${llm.checkAgree}＝${pc(llm.checkAgree, llm.checkN)}`);
      if (llm.checkN >= LLM_GATE.minN && llm.checkAgree / llm.checkN < LLM_STOP_BELOW) llm.stopped = `押した番の当たりが ${Math.round(LLM_STOP_BELOW * 100)}% より下`;
      // 手打ちの迷う番（申込より前・記録の文がある番）
      if (!llm.stopped) {
        const torn = [...reads.entries()].filter(([, x]) => x.read.label === "迷う" && x.file?.scope === "in" && x.turn.input.typed.length > 0).slice(0, LLM_MAX);
        for (let i = 0; i < torn.length && !llm.stopped; i += LLM_PAR) {
          await Promise.all(torn.slice(i, i + LLM_PAR).map(async ([k, x]) => {
            llm.asked++;
            const p = await ask(x.turn.input.typed.map((m) => String(m.text ?? "")), x.turn.customerContext, x.read.alts);
            if (p === null) { llm.none++; return; }
            llmPick.set(k, p);
            if (p === PICK_REPLY) llm.reply++; else llm.picked++;
          }));
        }
      }
      llm.usd = cost.usd; llm.calls = cost.calls; llm.fail = cost.fail;
      llmApplied = llm.checkN >= LLM_GATE.minN && llm.checkAgree / llm.checkN >= LLM_GATE.minAgree;
      console.log(`夜の DeepSeek: 呼んだ ${llm.calls}・$${llm.usd.toFixed(4)}・失敗 ${llm.fail}・手打ちの迷う ${llm.asked}（ボタン ${llm.picked}・返信 ${llm.reply}・答え無し ${llm.none}）${llm.stopped ? `・止めた: ${llm.stopped}` : ""}・答えを印に入れる: ${llmApplied ? "はい" : `いいえ（押した番の当たりが ${LLM_GATE.minAgree * 100}% 未満か ${LLM_GATE.minN} 未満）`}`);
    } finally {
      if (h) await h.finish();
    }
  }
  // 夜の答えのファイル（番の鍵と答えの鍵だけ）: --llm の回が書き、--llm の無い回（--apply）が読む＝答えを見てから表に書ける・DeepSeek を2度呼ばない
  const llmFile = join(outDir, "now-button-llm.json");
  let llmFromFile = false;
  if (LLM && !sample) {
    mkdirSync(outDir, { recursive: true });
    const body: LlmPicksFile = { at: new Date().toISOString(), version: NOW_BUTTON_VERSION, checkN: llm.checkN, checkAgree: llm.checkAgree, applied: llmApplied, picks: Object.fromEntries(llmPick) };
    writeFileSync(llmFile, JSON.stringify(body, null, 1));
    console.log(`夜の答えを書いた: ${llmFile}（${llmPick.size}番）`);
  } else if (!sample && !flag("no-llm-file") && existsSync(llmFile)) {
    const f = parseLlmPicksFile(readFileSync(llmFile, "utf8"), NOW_BUTTON_VERSION, Date.now());
    if (f) {
      for (const [k, v] of Object.entries(f.picks)) llmPick.set(k, v);
      llmApplied = f.applied; llmFromFile = true;
      llm.checkN = f.checkN; llm.checkAgree = f.checkAgree;
      for (const v of llmPick.values()) { if (v === PICK_REPLY) llm.reply++; else llm.picked++; }
      console.log(`夜の答えのファイルを使う（${f.at}・${llmPick.size}番・押した番の迷うでの当たり ${pc(f.checkAgree, f.checkN)}・印に入れる ${f.applied ? "はい" : "いいえ"}）: ${llmFile}（使わない時は --no-llm-file）`);
    } else console.log(`夜の答えのファイルは使わない（版が違う・24時間より古い・形が崩れた）: ${llmFile}`);
  }

  // ⑥ 番の印（夜の答えを入れた後）と出力
  const finalOf = (k: string, read: TurnRead, at: string): TurnRead => (llmApplied && llmPick.has(k) ? { ...read, ...resolveTornByPick(read, llmPick.get(k), at) } : read);
  const outTurns: OutRow[] = [];
  const labeled: Array<TurnRead & { at: string; scope: string }> = [];
  const status: Record<string, number> = {};
  const convsWithRec = new Set(recs.map((r) => String(r.conversation_id).slice(0, 8)));
  for (const f of fileTurns) {
    const k = turnKeyOf(f.conv, f.at);
    const x = reads.get(k);
    if (!x) { const st = convsWithRec.has(f.conv) ? "番が合わない" : "記録の外"; inc(status, st); if (!sample) outTurns.push({ conv: f.conv, n: f.n, at: f.at, scope: f.scope, act: f.act, status: st }); continue; }
    const r = finalOf(k, x.read, f.at);
    inc(status, "印あり");
    // 記録の無い手打ちだけの番（押していない・記録の文が0）は印を付けない（エ と区別する）
    const noText = !x.turn.input.pressed && x.turn.input.typed.length === 0;
    if (noText) { inc(status, "手打ちの記録が無い"); }
    else labeled.push({ ...r, at: f.at, scope: f.scope });
    if (!sample) outTurns.push({
      conv: f.conv, n: f.n, at: f.at, scope: f.scope, act: f.act, status: noText ? "手打ちの記録が無い" : "印あり",
      label: noText ? null : r.label, key: r.key, button: r.button, picker: r.picker, via: r.via, strength: r.strength, existedBy: r.existed?.by ?? null, existedFrom: r.existed?.from ?? null,
      beforeRecord: r.beforeRecord, typedN: r.typedN, typedRecs: x.turn.typedRefs.length, typedNoRec: x.turn.typedNoRec, alts: r.label === "迷う" ? r.alts : [], llm: llmPick.get(k) ?? null,
      nowAct: noText ? f.act : nowButtonActOf(f.act, r),
    });
  }
  const summary = nowButtonSummaryOf(labeled);
  console.log(`番の突き合わせ: ${Object.entries(status).map(([k, v]) => `${k} ${v}`).join("・")}`);
  const inScope = nowButtonSummaryOf(labeled.filter((r) => r.scope === "in"));
  console.log(`印の数（申込より前の番だけ ${inScope.turns}）: ア ${inScope.byLabel.ア}・イ ${inScope.byLabel.イ}・ウ ${inScope.byLabel.ウ}・エ ${inScope.byLabel.エ}・迷う ${inScope.byLabel.迷う}`);
  // 手打ちの迷う番の理由（申込より前・鍵と話題の名だけ・本文なし）＝夜に DeepSeek に聞く番の中身と、決まりの読みで減らせる型
  const tornWhy: Record<string, number> = {};
  for (const r of labeled) if (r.scope === "in" && r.label === "迷う") inc(tornWhy, r.why);
  console.log(`  迷うの理由（上位）: ${Object.entries(tornWhy).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([kk, v]) => `${kk} ${v}`).join("／") || "なし"}`);
  console.log(`ウ の鍵: ${Object.entries(summary.uKeys).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}（うちピッカーだけ無かった ${summary.uByPicker}）`);
  console.log(`イ の鍵（上位）: ${Object.entries(summary.iKeys).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}（記録の始まる前の イ ${summary.iBeforeRecord}）`);
  console.log(`月ごと: ${Object.entries(summary.byMonth).sort().map(([m, v]) => `${m} ${Object.entries(v).map(([l, c]) => `${l}${c}`).join("")}`).join("／")}`);
  const morning = nowButtonMorningLine(summary, check);
  console.log(morning);

  // 記録の行ごとの印（表に足す物）: 手打ち＝その通の読み（と番の印）・押した＝ア
  const turnOfRef = new Map<string, { k: string; at: string }>();
  for (const [k, x] of reads) for (const ref of [...x.turn.typedRefs, ...x.turn.aixRefs]) if (!turnOfRef.has(ref)) turnOfRef.set(ref, { k, at: x.turn.at });
  const msgRows: Array<{ id: number; ref: string; kind: string; nb: Record<string, unknown>; before: Record<string, unknown> | null }> = [];
  for (const r of recs) {
    const tr = turnOfRef.get(r.origin_ref);
    const tx = tr ? reads.get(tr.k) : undefined;
    const turnRead = tx ? finalOf(tr!.k, tx.read, tx.turn.at) : null;
    let own: { label: string; key: string | null; via: string; strength: string | null; existed_by: string | null; existed_from: string | null };
    if (r.kind === "pressed_aix") {
      const raw = String(r.scene_raw ?? "");
      const ty = raw.split("/")[0];
      const rd = readTurn({ at: r.said_at, pressed: { aixType: ty === "aix_unknown" ? "unknown" : ty, checkPattern: raw.split("/")[1] ?? null, text: r.quote }, typed: [] });
      own = { label: "ア", key: rd.key, via: rd.via, strength: rd.strength, existed_by: rd.existed?.by ?? null, existed_from: rd.existed?.from ?? null };
    } else {
      const rd = readTypedText(r.quote, r.said_at);
      own = { label: rd.label, key: rd.key, via: rd.via, strength: rd.strength, existed_by: rd.existed?.by ?? null, existed_from: rd.existed?.from ?? null };
    }
    const nb = { v: NOW_BUTTON_VERSION, ...own, turn: turnRead ? { label: turnRead.label, key: turnRead.key, at: tx!.turn.at } : null };
    msgRows.push({ id: r.id, ref: r.origin_ref, kind: r.kind, nb, before: (r.axis_values?.now_button as Record<string, unknown> | undefined) ?? null });
  }
  const msgLabelN = msgRows.reduce((m, x) => (inc(m, `${x.kind}:${String(x.nb.label)}`), m), {} as Record<string, number>);
  console.log(`記録の行ごと: ${Object.entries(msgLabelN).sort().map(([k, v]) => `${k} ${v}`).join("・")}・番に入らなかった行 ${msgRows.filter((x) => !x.nb.turn).length}`);

  if (sample) { console.log("見本（--convs）なのでファイルにも表にも書いていない"); return; }
  mkdirSync(outDir, { recursive: true });
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
  const w = (name: string, body: string) => { const p = join(outDir, name); writeFileSync(p, body); copyFileSync(p, join(outDir, name.replace(/(\.[a-z]+)$/, `-${day}$1`))); return p; };
  w("now-button.jsonl", outTurns.map((x) => JSON.stringify(x)).join("\n") + "\n");
  w("now-button-msgs.jsonl", msgRows.map((x) => JSON.stringify({ id: x.id, ref: x.ref, kind: x.kind, ...x.nb })).join("\n") + "\n");
  const sumPath = w("now-button-summary.json", JSON.stringify({ at: new Date().toISOString(), version: NOW_BUTTON_VERSION, turnsFile: turnsPath, status, summary, inScope, check, checkIn, pressedNoText, llm: { ...llm, applied: llmApplied, fromFile: llmFromFile }, morning }, null, 2));
  console.log(`書いた: ${join(outDir, "now-button.jsonl")}・now-button-msgs.jsonl・${sumPath}（と -${day} の写し）`);

  // ⑦ 表に足す（--apply・夜だけ・当たりの門を通った時だけ・他の鍵は消さない・同じ物は書かない）
  if (!APPLY) { console.log("takeuchi_records には書いていない（--apply で axis_values.now_button に足す）"); return; }
  if (!pressCheckPasses(check)) { console.log(`当たりの門を通らないので書かない（${pressCheckLine(check)}）`); return; }
  const todo = msgRows.filter((x) => stableJsonOf(x.before ?? null) !== stableJsonOf(x.nb));
  const recById = new Map(recs.map((r) => [r.id, r]));
  let wrote = 0, failed = 0;
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (x) => {
      const prev = recById.get(x.id)?.axis_values ?? {};
      const { error } = await sb.from("takeuchi_records").update({ axis_values: { ...prev, now_button: x.nb } }).eq("id", x.id);
      if (error) failed++; else wrote++;
    }));
  }
  console.log(`takeuchi_records.axis_values.now_button: 書いた ${wrote}・失敗 ${failed}・同じで飛ばした ${msgRows.length - todo.length}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
