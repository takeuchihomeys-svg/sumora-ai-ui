// app/lib/__tests__/near-opinion-line.test.ts — 近い番の意見を読む口と meta の読む側の1行（台帳 #1793・2026-12-26 作業員W1）
//   実行: npx tsx app/lib/__tests__/near-opinion-line.test.ts（DB・LLM には繋がない・作り物の sb と fetch・値は作り物だけ）
//   確かめる事（文言の有無でなく構造）:
//     ① 見つけ: 本番で LLM に届くのは文の統括の設計図の注記だけ。on で符号（timeout・-|n・AIX:…・返信/…・T2/…）が注記に1つも入らない。
//        off は注記が1字も同じ（新しい鍵は読まない・今は符号が書き手に入る＝直す前の形を残して確かめる）
//     ② 読む所は nearOpinionTextOf の1つ: コードの中の meta.near_opinion の生の読みは digest（brain-decision-ledger）と口の中だけ。
//        口を呼ぶ所の一覧（NEAR_OPINION_READERS）とコードが同じ・LLM に届く読みは1つだけ
//     ③ 書く側: 読みが時計より先に終えた番だけ meta に置く（時間切れの後に遅れて書かれた1行は入れない）・brain-core は meta の1行と型の1行だけ
//     ④ 読む側の1行の形: 旧の形も上位2つも nearParts が型・一手・なぜを読む・他のお客様の言葉と竹内さんの実際の文は入らない・悪い入力は何も渡さない
//     ⑤ 書き手の印 near_opinion_line（12/26 統括役の頼み）: on で1行が書き手に渡す注記に載った番だけ（段の門と値の門を別々に）・表と点検で印ありに入る・
//        許しの名簿や MARK_EXEMPT に入れて逃がしていない・generate-reply と brain-core は行を足していない
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.test";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon";
delete process.env.REPLAY_FLOOR_FILE;
delete process.env.NEAR_OPINION_LINE_TO_COMPOSE;
delete process.env.NEAR_OPINION_TOP2;
delete process.env.COMPOSE_DECIDED; // 既定 on（設計図に近い番の意見の行が出る）
delete process.env.OPENAI_API_KEY; // 埋め込みは後で作り物の鍵と fetch で返す
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { nearOpinionTextOf, nearOpinionLineToComposeOn, nearOpinionLineForMeta, isNearOpinionCode, NEAR_OPINION_READERS, NEAR_OPINION_LINE_SWITCH, NEAR_OPINION_LINE_MAX, NEAR_OPINION_PLAN_ROW, nearOpinionLineInWriterNote } from "../near-opinion-line";
import { writerPartMarksOf, noteWriterPartMarks } from "../writer-part-marks";
import { withWriterMarks, writerMarksNow } from "../writer-mark-server";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { targetMarkOf } from "../../../scripts/lib/exam-snapshot-need";
import { offSwitchesInDir, markCoverage } from "../../../scripts/lib/switch-mark-coverage";
import { coveredSwitches, loadAllowlist, MARK_EXEMPT } from "../../../scripts/audit-switch-marks";
import { nearOpinion, nearOpinionDigest, nearOpinionLine, nearOpinionReadLine, type NearTurnRow, type NearOpinion } from "../conductor-near-opinion";
import { runWithSwitchStage, STAGED_SWITCHES } from "../switch-stage";
import { readComposeContext, composeContextLines, handoffCarried } from "../compose-sentence-plan";
import { writerNoteOf, deliveryCheckOf } from "../delivery-check";
import { nearParts, SUB_FIELDS } from "../decided-subfields";
import { DELIVER_FIELDS } from "../conductor-decided";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}${info === undefined ? "" : ` → ${JSON.stringify(info)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const ctx = (stage: string | null) => ({ conversationId: "00000000-0000-4000-8000-000000000001", overrides: stage ? [{ switch_name: NEAR_OPINION_LINE_SWITCH, stage }] : [], loadedAt: 0, fellBack: false });
const on = <T,>(fn: () => T): T => runWithSwitchStage(ctx("all"), fn);
const off = <T,>(fn: () => T): T => runWithSwitchStage(ctx("off"), fn); // 2026-12-27 W1（#1793 既定 all）: off は表の行 off で見る（戻し方と同じ）
const def = <T,>(fn: () => T): T => runWithSwitchStage(ctx(null), fn); // 既定（表の行なし）

// ─── 作り物の近い番（場面の名前・作り物の問いだけ）───
const sit = (scene: string, i: number) => `場面: ${scene}\n進み: proposing\n直前のこちら: 返信\n開いている約束: なし\n送った物: なし\nお客様: 作り物の問い ${i}`;
const row = (i: number, route: "aix" | "reply", aix: string | null, o: { d?: number; picker?: string | null; focus?: string | null; scene?: string } = {}): NearTurnRow =>
  ({ key: `msg:${i}`, distance: o.d ?? 0.05 + i * 0.01, route, aix, picker: o.picker ?? null, focus: o.focus ?? null, situation: sit(o.scene ?? "property_share", i) });
const opAix = nearOpinion([1, 2, 3, 4, 5].map((i) => row(i, "aix", "property_check_result")).concat([row(6, "reply", null)]), { top2: false })!;
const opReply = nearOpinion([1, 2, 3, 4, 5].map((i) => row(i, "reply", null, { focus: "promise_make", scene: "viewing_request" })), { top2: false })!;
const opTop2 = nearOpinion([
  ...[1, 2, 3, 4, 5].map((i) => row(i, "aix", "property_check_result", { picker: "available" })),
  ...[6, 7, 8].map((i) => row(i, "reply", null, { focus: "promise_make" })),
  row(9, "reply", null, { focus: "answer" }),
], { top2: true })!;
const TAKEUCHI_TEXT = "作り物の竹内さんの最初の文です"; // ブレインの材料の1行にだけ入る（読む側の1行には入らない）
const CODE_ANYWHERE = /timeout|-\|\d|T2\/|AIX:[a-z_]*:\d|返信(?:\/[a-z_]+)?:\d+:[\d.]+/;

(async () => {
  // ── ④ 読む側の1行の形（純関数） ──
  t("作り物の意見が3つできる（AIX・返信の約束・上位2つ）", !!opAix && opAix.move === "AIX" && !!opReply && opReply.move === "返信" && !!opTop2?.top2, { opAix: nearOpinionDigest(opAix), opReply: nearOpinionDigest(opReply), opTop2: nearOpinionDigest(opTop2) });
  const lAix = nearOpinionReadLine(opAix), lReply = nearOpinionReadLine(opReply), lTop2 = nearOpinionReadLine(opTop2);
  for (const [name, l, op] of [["AIX", lAix, opAix], ["返信", lReply, opReply], ["上位2つ", lTop2, opTop2]] as const) {
    const p = nearParts(l);
    t(`${name}: nearParts が型・一手・なぜを読む（旧の形も上位2つも同じ形）`, !!p.type && !!p.move && !!p.why && p.why.includes(`${op.n}件中 ${op.agree}件`), { l, p });
    t(`${name}: 符号の形ではない・他のお客様の言葉（作り物の問い）と竹内さんの実際の文が入らない`, !isNearOpinionCode(l) && !CODE_ANYWHERE.test(l) && !l.includes("作り物の問い") && !l.includes(TAKEUCHI_TEXT) && !l.includes("お客様「"), l);
    t(`${name}: ブレインの材料の1行（nearOpinionLine）には要約と竹内さんの文が入る＝読む側の1行は別に作った物`, nearOpinionLine(op, TAKEUCHI_TEXT).includes("作り物の問い") && nearOpinionLine(op, TAKEUCHI_TEXT).includes(TAKEUCHI_TEXT));
    t(`${name}: 上限の字数の内（meta の1行・設計図の 120字で一手まで読める）`, l.length <= NEAR_OPINION_LINE_MAX && l.slice(0, 120).includes("最初の一手は"), l.length);
  }
  t("AIX: 一手はボタン・一番近い番は場面の名前だけ", lAix.includes("最初の一手は AIX【property_check_result】") && lAix.includes("一番近い番: ［property_share］") && lAix.includes("6件のうち 5件（83%）"), lAix);
  t("上位2つ: 1つ目はボタン×ピッカー・2つ目も数と割合（ブレイン向けの添え書きは外す）", lTop2.includes("AIX【property_check_result/available】") && /2つ目は 返信（[^）]*） 3件（33%）/.test(lTop2) && !lTop2.includes("スタッフが確かめて選ぶ"), lTop2);
  t("悪い入力: 意見なしは空・場面の無い要約・「不明」は一番近い番を書かない", nearOpinionReadLine(null) === ""
    && !nearOpinionReadLine({ ...opAix, exemplar: { ...opAix.exemplar, situation: null } } as NearOpinion).includes("一番近い番")
    && !nearOpinionReadLine({ ...opAix, exemplar: { ...opAix.exemplar, situation: "場面: 不明\nお客様: 作り物" } } as NearOpinion).includes("一番近い番"));

  // ── 切替（段で読む・既定 all＝12/28 から） ──
  t("切替: 既定 all・表の行 off で off・名簿に既定 all で1行", def(() => nearOpinionLineToComposeOn()) && !off(() => nearOpinionLineToComposeOn()) && on(() => nearOpinionLineToComposeOn())
    && STAGED_SWITCHES.filter((s) => s.name === NEAR_OPINION_LINE_SWITCH).length === 1 && STAGED_SWITCHES.find((s) => s.name === NEAR_OPINION_LINE_SWITCH)?.defaultStage.kind === "all");
  { const g = globalThis as { __switchStagedOn?: unknown }; const keep = g.__switchStagedOn; g.__switchStagedOn = undefined;
    t("切替: 口の無い所（画面）は既定 all・env の =off で止まるだけ", nearOpinionLineToComposeOn({}) && nearOpinionLineToComposeOn({ NEAR_OPINION_LINE_TO_COMPOSE: "on" }) && !nearOpinionLineToComposeOn({ NEAR_OPINION_LINE_TO_COMPOSE: "off" }) && !nearOpinionLineToComposeOn({ NEAR_OPINION_LINE_TO_COMPOSE: " OFF " }));
    g.__switchStagedOn = keep; }

  // ── 読む口（nearOpinionTextOf）: off＝今の near_opinion そのまま／on＝読む側の1行だけ ──
  const metas: Array<{ name: string; m: Record<string, unknown>; opinion: boolean }> = [
    { name: "時間切れ", m: { near_opinion: "timeout", near_opinion_end: "clock" }, opinion: false },
    { name: "意見なし -|n", m: { near_opinion: "-|3" }, opinion: false },
    { name: "読まない番", m: {}, opinion: false },
    { name: "AIX の意見", m: { near_opinion: `${nearOpinionDigest(opAix)}|6`, near_opinion_line: lAix }, opinion: true },
    { name: "返信の意見", m: { near_opinion: `${nearOpinionDigest(opReply)}|5`, near_opinion_line: lReply }, opinion: true },
    { name: "上位2つの意見", m: { near_opinion: `${nearOpinionDigest(opTop2)}|9`, near_opinion_line: lTop2 }, opinion: true },
    { name: "悪い: 1行が符号", m: { near_opinion: "AIX:x:6:0.83|7", near_opinion_line: "timeout" }, opinion: false },
    { name: "悪い: 1行が文字でない", m: { near_opinion: "-|2", near_opinion_line: 123 }, opinion: false },
    { name: "悪い: 1行が空白", m: { near_opinion: "-|2", near_opinion_line: "   " }, opinion: false },
  ];
  t("作り物の符号は本物の形（digest の符号の形に当たる）", metas.filter((x) => typeof x.m.near_opinion === "string").every((x) => isNearOpinionCode(x.m.near_opinion)), metas.map((x) => x.m.near_opinion));
  for (const x of metas) {
    t(`口 off: ${x.name} は near_opinion をそのまま`, off(() => nearOpinionTextOf(x.m)) === x.m.near_opinion);
    const v = on(() => nearOpinionTextOf(x.m));
    t(`口 on: ${x.name} は ${x.opinion ? "読む側の1行" : "何も渡さない"}`, x.opinion ? v === x.m.near_opinion_line : v === undefined, v);
  }
  t("口: meta でない物は undefined（例外にしない）", [null, undefined, "x", 3, []].every((m) => on(() => nearOpinionTextOf(m)) === undefined && off(() => nearOpinionTextOf(m)) === undefined));

  // ── ① 見つけ: 本番で LLM に届くのは文の統括の設計図の注記だけ（generate-reply の note0 と同じ関数）→ on で符号が1つも入らない ──
  const nearRow = (note: string) => note.split("\n").find((l) => l.startsWith("- 近い番の意見（竹内さんの似た番）: ")) ?? null;
  for (const x of metas) {
    const noteOn = on(() => writerNoteOf(x.m).compose);
    const r = nearRow(noteOn);
    t(`設計図 on: ${x.name} → ${x.opinion ? "読む側の1行（120字）" : "近い番の意見の行なし"}・符号なし`,
      !CODE_ANYWHERE.test(noteOn) && (x.opinion ? r === `- 近い番の意見（竹内さんの似た番）: ${String(x.m.near_opinion_line).trim().slice(0, 120)}` : r === null), { r });
    const noteOff = off(() => writerNoteOf(x.m).compose);
    const { near_opinion_line: _drop, ...without } = x.m; void _drop;
    t(`設計図 off: ${x.name} → 1字も同じ（新しい鍵は読まない）・今は符号が書き手に入る`, noteOff === off(() => writerNoteOf(without).compose)
      && (typeof x.m.near_opinion === "string" ? nearRow(noteOff) === `- 近い番の意見（竹内さんの似た番）: ${x.m.near_opinion}` : nearRow(noteOff) === null), { r: nearRow(noteOff) });
    // 文脈の行の関数（composeContextLines）を直に通しても同じ（設計図の注記の外の行には出さない）
    t(`文脈の行 on: ${x.name} の符号なし`, !on(() => composeContextLines(readComposeContext(x.m))).some((l) => CODE_ANYWHERE.test(l)));
  }
  { // 受け渡しの数え（記録）・届いたかの確かめ（記録）・AIX の統括の受け渡し（本番に配線なし）も同じ口
    const m = metas[3].m, mt = metas[0].m;
    const noteOn = on(() => writerNoteOf(m).compose);
    const carried = on(() => handoffCarried(m, noteOn)).find((c) => c.key === "near_opinion");
    t("受け渡しの数え on: 近い番の意見の行は運ばれた（missing 0）・時間切れの番は数えない", !!carried && carried.n === 1 && carried.missing === 0 && !on(() => handoffCarried(mt, on(() => writerNoteOf(mt).compose))).some((c) => c.key === "near_opinion"), carried);
    const dOn = on(() => deliveryCheckOf(m)), dOff = off(() => deliveryCheckOf(m));
    t("届いたかの確かめ on: near と下の欄（型・一手・なぜ）が全部 ok", dOn.fields.near === "ok" && dOn.subs["near.type"] === "ok" && dOn.subs["near.move"] === "ok" && dOn.subs["near.why"] === "ok", { f: dOn.fields.near, s: dOn.subs });
    t("届いたかの確かめ off: 今の形（符号は書き手に届いた扱い・下の欄は符号から読めない＝値なし）", dOff.fields.near === "ok" && dOff.subs["near.why"] === "no_value" && dOff.subs["near.move"] === "no_value" && dOff.subs["near.type"] === "no_value", { f: dOff.fields.near, s: dOff.subs });
    const dT = on(() => deliveryCheckOf(mt));
    t("届いたかの確かめ on: 時間切れの番は値なし（符号を届いた扱いにしない）", dT.fields.near === "no_value" && dT.subs["near.why"] === "no_value", { f: dT.fields.near, s: dT.subs });
    t("AIX の統括の受け渡し: on は読む側の1行（80字）・off は符号のまま", on(() => DELIVER_FIELDS.near.value(m)) === lAix.slice(0, 80) && off(() => DELIVER_FIELDS.near.value(m)) === String(m.near_opinion) && on(() => DELIVER_FIELDS.near.value(mt)) === null);
    t("下の欄の表: near の3つは口を通る（on で値・時間切れは null）", ["near.type", "near.move", "near.why"].every((s) => { const f = SUB_FIELDS.find((x) => x.sub === s)!; return !!on(() => f.value(m)) && on(() => f.value(mt)) === null; }));
  }

  // ── ② 読む所は1つ（コードを読む・文言でなく呼び方の数え） ──
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx?$/.test(name)) out.push(p);
    }
    return out;
  };
  const rel = (p: string) => p.slice(ROOT.length + 1).replace(/\\/g, "/");
  /** 1行のコードの部分: 行の注記（// の後）・JSDoc／ブロックの注記の行を外す */
  const codeOf = (line: string): string => { const s = line.trimStart(); if (s.startsWith("//") || s.startsWith("*") || s.startsWith("/*")) return ""; const k = line.search(/(^|[\s,;{}()])\/\//); return k < 0 ? line : line.slice(0, k + 1); };
  /** " か ' の中か（その位置より前の引用符の数が奇数）。テンプレートの ` はコードとして数える（${…} の中の読みを見落とさない） */
  const inQuote = (code: string, at: number) => { const pre = code.slice(0, at).replace(/\\["']/g, ""); return (pre.split('"').length - 1) % 2 === 1 || (pre.split("'").length - 1) % 2 === 1; };
  const raw: string[] = [], callers = new Set<string>();
  for (const f of walk(join(ROOT, "app"))) {
    const txt = readFileSync(f, "utf8");
    if (!txt.includes("near_opinion") && !txt.includes("nearOpinionTextOf")) continue;
    txt.split(/\r?\n/).forEach((line, i) => {
      const code = codeOf(line);
      for (const mm of code.matchAll(/\.near_opinion(?![\w])/g)) if (!inQuote(code, mm.index ?? 0)) raw.push(`${rel(f)}:${i + 1}`);
      if (/nearOpinionTextOf\(/.test(code) && !/export function nearOpinionTextOf\(/.test(code)) callers.add(rel(f));
    });
  }
  const rawFiles = [...new Set(raw.map((x) => x.replace(/:\d+$/, "")))].sort();
  t("meta.near_opinion の生の読みは digest（brain-decision-ledger）と口（near-opinion-line）だけ", JSON.stringify(rawFiles) === JSON.stringify(["app/lib/brain-decision-ledger.ts", "app/lib/near-opinion-line.ts"]), raw);
  const listed = [...new Set(NEAR_OPINION_READERS.map((r) => r.file))].sort();
  t("口を呼ぶ所＝読む所の一覧（足したら一覧に1行・LLM に届くかを書く）", JSON.stringify([...callers].sort()) === JSON.stringify(listed), { callers: [...callers].sort(), listed });
  const llm = NEAR_OPINION_READERS.filter((r) => r.llm);
  t("LLM に届く読みは1つだけ＝文の統括の設計図の注記（readComposeContext）", llm.length === 1 && llm[0].file === "app/lib/compose-sentence-plan.ts" && llm[0].where.startsWith("readComposeContext"), llm);
  { const gr = readFileSync(join(ROOT, "app/api/generate-reply/route.ts"), "utf8");
    t("その道の本番の配線: generate-reply が readComposeContext(brainMeta…) で設計図を作り sentencePlanNote(plan) を書き手の注記に入れる", /ctx: readComposeContext\(brainMeta/.test(gr) && /const note0 = \[sentencePlanNote\(plan\)/.test(gr)); }

  // ── ③ 書く側: brain-core は meta の1行と型の1行だけ・時間切れの後の遅い1行は入れない ──
  const bc = readFileSync(join(ROOT, "app/lib/brain-core.ts"), "utf8").split(/\r?\n/);
  const bcLines = bc.map((l, i) => ({ l, i })).filter(({ l }) => /near_opinion_line|near-opinion-line/.test(codeOf(l)));
  t("brain-core: 新しい鍵に触れるコードの行は型の1行と meta の1行だけ", bcLines.length === 2 && /^ {2}near_opinion_line\?: string;/.test(bcLines[0].l)
    && /near_opinion_line: await \(async \(\) => \{ try \{ return \(await import\("@\/app\/lib\/near-opinion-line"\)\)\.nearOpinionLineForMeta\(mpNearTrace, nearOpinionNote\); \} catch \{ return undefined; \} \}\)\(\)/.test(bcLines[1].l),
    bcLines.map((x) => x.i + 1));
  t("brain-core: 同じ trace を読みに渡し（mpNearTrace）・時間切れの印は \"timeout\"（口の守りと同じ語）",
    bc.some((l) => /nearOpinionForTurn\(supabase, .*mpNearTrace\)/.test(l)) && bc.some((l) => /nearOpinionNote = r === null \? "timeout" : /.test(l)));
  t("書く側の守り: note が無い・timeout・空・trace が無い・read が文字でない／空／符号 → 入れない", [
    nearOpinionLineForMeta({ stage: "x", read: lAix }, null), nearOpinionLineForMeta({ stage: "x", read: lAix }, "timeout"), nearOpinionLineForMeta({ stage: "x", read: lAix }, ""),
    nearOpinionLineForMeta(null, "AIX:a:6:0.83|6"), nearOpinionLineForMeta({ stage: "x", read: 1 }, "AIX:a:6:0.83|6"), nearOpinionLineForMeta({ stage: "x", read: "  " }, "AIX:a:6:0.83|6"),
    nearOpinionLineForMeta({ stage: "x", read: "-|4" }, "AIX:a:6:0.83|6"),
  ].every((v) => v === undefined) && nearOpinionLineForMeta({ stage: "x", read: `${lAix}\n` }, "AIX:a:6:0.83|6") === lAix && nearOpinionLineForMeta({ stage: "x", read: "あ".repeat(300) }, "-|1")?.length === NEAR_OPINION_LINE_MAX);

  // 読み（サーバー）を作り物の sb で通す: 意見を返す時だけ trace.read・brain-core と同じ形の競争で、時計が先なら遅れて書かれた1行は meta に入らない
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = String(input instanceof Request ? input.url : input);
    if (u.startsWith("https://api.openai.com/v1/embeddings")) return new Response(JSON.stringify({ data: [{ embedding: [0.01, 0.02, 0.03] }] }), { status: 200, headers: { "content-type": "application/json" } });
    throw new Error("net off (test)");
  }) as typeof fetch;
  process.env.OPENAI_API_KEY = "test-key-not-real";
  type Res = { data: unknown; error: { message: string } | null };
  type Hit = { source_key: string; distance: number; turn_at: string; focus: string | null; actual: { route: string; aix: string | null } };
  const hits: Hit[] = [
    ...[1, 2, 3, 4, 5].map((i): Hit => ({ source_key: `msg:${i}`, distance: 0.05 + i * 0.01, turn_at: "2026-12-01T00:00:00.000Z", focus: null, actual: { route: "aix", aix: "property_check_result" } })),
    { source_key: "msg:6", distance: 0.12, turn_at: "2026-12-01T00:00:00.000Z", focus: null, actual: { route: "reply", aix: null } },
  ];
  interface Q extends PromiseLike<Res> {
    select(c?: string): Q; eq(...a: unknown[]): Q; neq(...a: unknown[]): Q; gte(...a: unknown[]): Q; lt(...a: unknown[]): Q; lte(...a: unknown[]): Q;
    in(...a: unknown[]): Q; or(...a: unknown[]): Q; order(...a: unknown[]): Q; limit(...a: unknown[]): Q; range(...a: unknown[]): Q; maybeSingle(): Q;
  }
  const fakeSb = (rpcDelayMs: number): SupabaseClient => {
    const from = (table: string): Q => {
      let cols = "";
      const q: Q = {
        select(c?: string) { cols = c ?? ""; return q; }, eq: () => q, neq: () => q, gte: () => q, lt: () => q, lte: () => q, in: () => q, or: () => q, order: () => q, limit: () => q, range: () => q, maybeSingle: () => q,
        then<A = Res, B = never>(ok?: ((v: Res) => A | PromiseLike<A>) | null, ng?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
          const res: Res = table === "conductor_turn_vectors" && cols.startsWith("source_key") ? { data: hits.slice(0, 5).map((h) => ({ source_key: h.source_key, situation: sit("property_share", 1) })), error: null }
            : table === "messages" && cols.startsWith("text, conversation_id") ? { data: null, error: null } : { data: [], error: null };
          return Promise.resolve(res).then(ok, ng);
        },
      };
      return q;
    };
    return { from, rpc: () => new Promise<Res>((r) => setTimeout(() => r({ data: hits, error: null }), rpcDelayMs)) } as unknown as SupabaseClient;
  };
  const { nearOpinionForTurn } = await import("../conductor-near-opinion-server");
  const turn = { conversationId: "00000000-0000-4000-8000-000000000002", propertyCustomerId: null, turnAt: "2026-12-20T10:00:00.000Z", scene: "question", customerTurn: "作り物の今の問い" };
  type Trace = { stage: string; ms: Record<string, number>; end?: string; read?: string };
  // brain-core 2381〜2384（競争）・4399（note）・meta の1行と同じ式
  const race = (tr: Trace, rpcDelayMs: number, waitMs: number) => Promise.race([
    nearOpinionForTurn(fakeSb(rpcDelayMs), turn, tr),
    new Promise<null>((res) => setTimeout(() => res(null), waitMs)),
  ]);
  const noteOf = (r: { op: NearOpinion | null; inBand: number } | null) => (r === null ? "timeout" : `${nearOpinionDigest(r.op)}|${r.inBand}`);
  const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  { // 読みが先に意見を返す → meta に読む側の1行（ブレインの材料の1行とは別・他のお客様の言葉なし）
    const tr: Trace = { stage: "start", ms: {} };
    const r = await race(tr, 0, 3_000);
    const metaLine = nearOpinionLineForMeta(tr, noteOf(r));
    t("読みが先: 意見を返し、meta の1行＝読む側の1行（ブレインの1行は別・要約の言葉は meta に無い）", !!r?.op && !!r.line && r.line.includes("作り物の問い") && !!metaLine && metaLine === nearOpinionReadLine(r.op) && !metaLine.includes("作り物の問い"), { metaLine });
  }
  { // 時計が先 → 読みは後から意見を返して trace.read を書くが、note は timeout＝meta に入らない（ブレインが見ていない1行）
    const tr: Trace = { stage: "start", ms: {} };
    const r = await race(tr, 120, 30);
    const atMeta = nearOpinionLineForMeta(tr, noteOf(r));
    await later(250);
    const read = tr.read;
    t("時計が先: note timeout・遅れて書かれた1行は meta に入らない（読みは後から read を書いている）", r === null && atMeta === undefined && typeof read === "string" && !!read && nearOpinionLineForMeta(tr, noteOf(r)) === undefined, { atMeta, read: !!read });
  }

  // ── ⑤ 書き手の印 near_opinion_line（12/26 統括役の頼み・switch-mark-coverage）: on で1行が書き手に渡す注記に実際に載った番だけ ──
  t("印: 行の頭は1つ（字は今と同じ・composeContextLines が書く頭＝印が探す頭）", NEAR_OPINION_PLAN_ROW === "- 近い番の意見（竹内さんの似た番）: "
    && on(() => composeContextLines(readComposeContext(metas[3].m))).includes(`${NEAR_OPINION_PLAN_ROW}${lAix.trim().slice(0, 120)}`));
  for (const x of metas) {
    const noteOn = on(() => writerNoteOf(x.m).compose), noteOff = off(() => writerNoteOf(x.m).compose);
    const mOn = on(() => writerPartMarksOf({ composeSentencePlan: { note: noteOn } })), mOff = off(() => writerPartMarksOf({ composeSentencePlan: { note: noteOff } }));
    t(`印 on: ${x.name} → ${x.opinion ? "印あり" : "印なし"}`, (mOn.near_opinion_line === 1) === x.opinion, mOn);
    t(`印 off: ${x.name} → 印なし（注記の値は今の符号）`, mOff.near_opinion_line === undefined, mOff);
    // 2つの門を別々に確かめる: 段が off なら on の注記でも印なし／段が on でも符号の値（off の注記）は印なし
    t(`印の門: ${x.name}（段 off×on の注記・段 on×off の注記はどちらも印なし）`, !off(() => nearOpinionLineInWriterNote(noteOn)) && !on(() => nearOpinionLineInWriterNote(noteOff)));
  }
  t("印の悪い入力: 注記なし・文字でない・値が空・値が符号・行の途中の頭は印なし", on(() => [null, undefined, "", 123 as unknown as string, NEAR_OPINION_PLAN_ROW, `${NEAR_OPINION_PLAN_ROW}  `, `${NEAR_OPINION_PLAN_ROW}timeout`, `${NEAR_OPINION_PLAN_ROW}-|4`, `x${NEAR_OPINION_PLAN_ROW}作り物の1行`].every((n) => !nearOpinionLineInWriterNote(n)))
    && on(() => nearOpinionLineInWriterNote(`見出し\n${NEAR_OPINION_PLAN_ROW}作り物の1行\n次の行`)));
  t("印: 設計図の印（compose_sentence_plan）と並ぶ・ほかの印は変えない", JSON.stringify(on(() => writerPartMarksOf({ composeSentencePlan: { note: on(() => writerNoteOf(metas[3].m).compose) } }))) === JSON.stringify({ compose_sentence_plan: 1, near_opinion_line: 1 })
    && JSON.stringify(on(() => writerPartMarksOf({ composeSentencePlan: { note: "1文ずつ" } }))) === JSON.stringify({ compose_sentence_plan: 1 }));
  {
    const noteOnAix = on(() => writerNoteOf(metas[3].m).compose), noteOffAix = off(() => writerNoteOf(metas[3].m).compose);
    const got = await on(() => withWriterMarks(async () => { noteWriterPartMarks({ composeSentencePlan: { note: noteOnAix } }); await later(2); return writerMarksNow(); }));
    const gotOff = await off(() => withWriterMarks(async () => { noteWriterPartMarks({ composeSentencePlan: { note: noteOffAix } }); return writerMarksNow(); }));
    const gotStop = await on(() => withWriterMarks(async () => { noteWriterPartMarks({ composeSentencePlan: { note: noteOnAix } }, { WRITER_PART_MARKS: "off" }); return writerMarksNow(); }));
    noteWriterPartMarks({ composeSentencePlan: { note: noteOnAix } }); // 器の外（本番）: 何も起きない・落ちない
    t("器の中: on は near_opinion_line を数える・off は設計図の印だけ・WRITER_PART_MARKS=off は何も・器の外は null", got?.near_opinion_line === 1 && got.compose_sentence_plan === 1
      && gotOff?.compose_sentence_plan === 1 && gotOff.near_opinion_line === undefined && gotStop === null && writerMarksNow() === null, { got, gotOff, gotStop });
  }
  t("印の表: 書き手の段（draft）・台帳 #1793・試験の辞書が読む（targetMarkOf）", SWITCH_WRITER_MARK[NEAR_OPINION_LINE_SWITCH]?.mark === "near_opinion_line" && SWITCH_WRITER_MARK[NEAR_OPINION_LINE_SWITCH]?.path === "draft"
    && SWITCH_WRITER_MARK[NEAR_OPINION_LINE_SWITCH]?.ledger === 1793 && targetMarkOf(NEAR_OPINION_LINE_SWITCH) === "near_opinion_line");
  {
    const offSw = offSwitchesInDir(join(ROOT, "app", "lib"));
    const cov = markCoverage(offSw, coveredSwitches(), loadAllowlist());
    // 2026-12-27 W1（#1793 既定 all）: 既定 all になったので既定 off の名簿（switch-mark-coverage の数える側）からは外れる。印の表（SWITCH_WRITER_MARK）には残す
    t("印の点検（switch-mark-coverage と同じ数え）: 既定 all なので既定 off の名簿に出ない・印の要らない名簿にも入れていない", !offSw.includes(NEAR_OPINION_LINE_SWITCH) && !cov.fresh.includes(NEAR_OPINION_LINE_SWITCH), { fresh: cov.fresh });
    t("逃がさない: 許しの名簿（switch-mark-allowlist.json）にも印の要らない名簿（MARK_EXEMPT）にも入れていない", !loadAllowlist().has(NEAR_OPINION_LINE_SWITCH) && !(NEAR_OPINION_LINE_SWITCH in MARK_EXEMPT));
  }
  { // 配線: generate-reply は書き手に渡す注記（composeSentencePlan.note）と同じ物で印を置く（route も brain-core も行を足していない）
    const gr = readFileSync(join(ROOT, "app", "api", "generate-reply", "route.ts"), "utf8");
    t("配線: 書き手に渡す注記と印の口が同じ composeSentencePlan（generate-reply は今の2行のまま）", gr.includes("if (composeSentencePlan) noteWriterPartMarks({ composeSentencePlan });") && gr.includes("if (composeSentencePlan?.note) lines.push(composeSentencePlan.note.trim());")
      && !gr.includes("near_opinion_line") && !/writer-part-marks|near_opinion_line"\)/.test(readFileSync(join(ROOT, "app", "lib", "brain-core.ts"), "utf8")));
    const wp = readFileSync(join(ROOT, "app", "lib", "writer-part-marks.ts"), "utf8");
    t("配線: 印の名前は字で1つ（表と配線の試験 writer-mark が探す形）", wp.split('noteWriterMark("near_opinion_line")').length - 1 === 1);
  }

  console.log(`near-opinion-line: ${pass} ok / ${fail} ng`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
