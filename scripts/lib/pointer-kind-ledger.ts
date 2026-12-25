// scripts/lib/pointer-kind-ledger.ts — 竹内さんの指摘の重点の型（毎朝の重みの上位3）を台帳の行にし、型の数が線の下に戻れば自動で閉じる（純関数＋書く口・LLM なし）
//
// 2026-12-25 作業員W2（台帳 #1695 ③・#797・統括役 12/25 4時「毎朝 self-improve の重みの上位3型（link_broken 311.5・not_subdivided 296.8・no_measure 242.8）を
//   『細分化:』『連携:』の行に（持ち主は持ち場・完了は『その型の数が線の下』・戻れば自動で閉じる）。作業員の1日の仕事に上位の型を1本」）。
//   なぜ要る（本番 12/25 に読んだ数）: 毎朝の1枚は「重点の型「連携が切れている」の穴から直す」と書くのに、その型の点検は穴 0（この型を数える点検が無い＝
//   owner-feedback-check の runChecks が空を返す・quality_daily check_gaps:link_broken は毎日 0）。細分化の穴（項目 181）は台帳の行 0。
//   台帳の自動の行は持ち主が統括役か、もういない作業員（12/16 からの self-improve の行 11 のうち もういない作業員 4・統括役 7・W1/W2 は 0）。
//   形（scripts/lib/flow-ledger-sync.ts と同じ口・繰り返し＋型ごとの分かれ道）:
//     重点の上位3の型ごとに1行。数 > 線で開いた行が無い → 作る ／ 数 ≤ 線で開いた行がある → done で閉じる（作業員が「直した」と言っただけでは閉じない）／
//     数が読めない朝（その点検が落ちた）→ 触れない ／ 数 > 線で開いた行がある → 触れない（更新の時刻を動かさない＝投げ出しの見張りを欺かない）。
//     上位3から外れても、開いた行は数で閉じる（線の下に戻るまで残る）。一度閉じた後にまた線を超えて上位3なら、新しい行（再発が台帳に見える）。
//     表に無い型（数える点検の無い型）が上位3に入れば「数える点検を作る」行（入れ物が無い時の新しく作る行・#1695 ③）。表に足して数が読めた朝に done。
//   持ち主は表の持ち場をそのまま書く（scripts/lib/live-owner.ts の読み替えを通さない＝12/25 15時の時点で表が 11/24 の2人体制（作業員A・L）のままで、W1・W2 を統括役に読み替えていた。
//   表を W1・W2 に直す枝 w2-live-owner-1225 の後も、持ち場の名前は今いる人を書くので結果は同じ）。
//   線は 12/25 の数の半分で始める（仮・統括役の決め待ち）。数え方（what）を変えた時は線も同じコミットで直す（数え方だけ広げると、直さずに線の下へ落ちて閉じる）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { POINTER_KINDS, POINTER_KIND_JA, type PointerKind } from "../../app/lib/owner-pointers";

export const KIND_LEDGER_V = "k1-2026-12-25";
/** 行を足す時の札（自己改善の芯＝足りない土台・細分化・連携の弱い所・統括の判断の4つの点検を毎日回す・竹内さん 11/21） */
export const KIND_LEDGER_KB = ["b0eb9d27"] as const;
export const KIND_LEDGER_PRIORITY = 1;
const CLOSED = new Set(["on", "done", "dropped"]);

export type KindSpec = {
  kind: PointerKind;
  /** 題の頭（統括役の頼みの「連携:」「細分化:」・物差しは「物差し:」） */
  head: string;
  /** その型の数の数え方（毎朝の1枚のどの数か） */
  what: string;
  /** 線（数がこれ以下で完了）。12/25 の数の半分（仮） */
  line: number;
  /** 持ち場の持ち主（今いる人・live-owner を通さずそのまま書く） */
  owner: string;
  /** なぜその持ち主か */
  station: string;
};

/** 正本: 重点の型ごとの数え方・線・持ち場（足す・直す時はここだけ）。12/25 の数: 連携の弱い所 17・細分化の項目 181・物差しの無いスイッチ 233 */
export const POINTER_KIND_LEDGER: readonly KindSpec[] = [
  { kind: "link_broken", head: "連携: ", what: "芯③ 連携が弱い の弱い所（連携の地図の届いていない行＋書き手の欄の届いていない・使われていない＋物件オススメ→売上サポ）", line: 8, owner: "作業員W1", station: "連携の地図（#1473）と切れ目の物差し（#1719）の持ち主" },
  { kind: "not_subdivided", head: "細分化: ", what: "芯② 細分化が足りない の項目（場面の札の無い返信・AIX の決まり＋1つの欄に複数の意味＋連携の地図で値の来る所が決まっていない行）", line: 90, owner: "作業員W2", station: "現状の把握の細分化（#804）と連携・連鎖の輪（#1695）の持ち主" },
  { kind: "no_measure", head: "物差し: ", what: "物差しが無いスイッチ（連携の地図と台帳のスイッチで scripts/ の直下の台本に名前が出ない物）", line: 116, owner: "統括役", station: "スイッチの段と効き（owner-feedback-check の KIND_OWNER と同じ）" },
];
const DEFAULT_HEAD = "重点の型: ";
export const specOfKind = (k: string, specs: readonly KindSpec[] = POINTER_KIND_LEDGER): KindSpec | undefined => specs.find((s) => s.kind === k);
const isKind = (k: string): k is PointerKind => (POINTER_KINDS as readonly string[]).includes(k) && k !== "other";

/** 数を線の下へ の行の題（数は入れない＝毎朝同じ題で重ねる） */
export function kindCountTitle(kind: PointerKind, specs: readonly KindSpec[] = POINTER_KIND_LEDGER): string {
  return `${specOfKind(kind, specs)?.head ?? DEFAULT_HEAD}重点の型「${POINTER_KIND_JA[kind]}」の数を線の下へ（${kind}）`;
}
/** 数える点検を作る の行の題（表に無い型が上位3に入った時）。頭はいつも「重点の型: 」（表に足した後も同じ題で読め、数が読めた朝に done で閉じる） */
export function kindBuildTitle(kind: PointerKind): string {
  return `${DEFAULT_HEAD}重点の型「${POINTER_KIND_JA[kind]}」を数える点検を作る（${kind}）`;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** この口の行か（頭は表の頭か「重点の型: 」だけ・ほかの「連携:」「細分化:」の行＝ brain-reach・subdivide-leaves・#992 の行は null） */
export function kindOfLedgerTitle(title: string, specs: readonly KindSpec[] = POINTER_KIND_LEDGER): { kind: string; build: boolean } | null {
  const heads = [...new Set([...specs.map((s) => s.head), DEFAULT_HEAD])].map(esc).join("|");
  const m = new RegExp(`^(?:${heads})重点の型「[^」]+」(の数を線の下へ|を数える点検を作る)（([a-z_]+)）$`).exec(String(title ?? "").trim());
  return m ? { kind: m[2], build: m[1] === "を数える点検を作る" } : null;
}

export type KindLedgerRow = { id: number; title: string; stage: string; owner?: string | null };
export type KindCreate = { kind: PointerKind; build: boolean; title: string; owner: string; priority: number; done: string; next: string };
export type KindClose = { id: number; kind: string; stage: "done" | "dropped"; why: string };
export type KindState = "over" | "under" | "unread" | "no_check";
export type KindFocus = { kind: PointerKind; ja: string; rank: number; w: number; count: number | null; line: number | null; owner: string; state: KindState; rowId: number | null; action: "create" | "close" | "keep" | "none" };
export type KindPlan = { v: string; create: KindCreate[]; close: KindClose[]; keep: Array<{ id: number; kind: string; count: number | null; line: number | null; state: KindState }>; focus: KindFocus[] };

/**
 * 1回の朝の計画（純関数）。
 * @param focus 方針の重点の型（focusOf の kinds・重みの大きい順）。other は数えない・上位 top だけ
 * @param counts 型ごとのその朝の数（読めなかった型は null か無し）
 * @param ledger 台帳の行（題に「重点の型「」を含む行・段は何でも）
 */
export function planKindLedger(input: {
  focus: ReadonlyArray<{ k: string; w: number }>;
  counts: Readonly<Partial<Record<string, number | null>>>;
  details?: Readonly<Partial<Record<string, string>>>;
  ledger: ReadonlyArray<KindLedgerRow>;
  specs?: readonly KindSpec[];
  top?: number;
}): KindPlan {
  const specs = input.specs ?? POINTER_KIND_LEDGER;
  const top = input.top ?? 3;
  const countOf = (k: string): number | null => { const c = input.counts[k]; return typeof c === "number" && Number.isFinite(c) ? c : null; };
  const close: KindClose[] = [];
  const keep: KindPlan["keep"] = [];
  const openAfter = new Map<string, number>(); // `${kind}|${build}` → 開いたまま残る行の id（一番古い行）
  const doneNow = new Map<string, number>(); // 数の行をこの朝 done で閉じた型 → 行の id
  const rows = [...input.ledger].sort((a, b) => a.id - b.id);
  for (const row of rows) {
    if (CLOSED.has(row.stage)) continue;
    const p = kindOfLedgerTitle(row.title, specs);
    if (!p) continue;
    const key = `${p.kind}|${p.build}`;
    if (!isKind(p.kind)) { close.push({ id: row.id, kind: p.kind, stage: "dropped", why: `型の名「${p.kind}」が今の指摘の型に無い` }); continue; }
    const want = p.build ? kindBuildTitle(p.kind) : kindCountTitle(p.kind, specs);
    if (row.title.trim() !== want) { close.push({ id: row.id, kind: p.kind, stage: "dropped", why: `題が今の形でない（今の題: ${want}）＝今の題の行で見る` }); continue; }
    if (openAfter.has(key)) { close.push({ id: row.id, kind: p.kind, stage: "dropped", why: `同じ型の行が先に開いている（#${openAfter.get(key)}）＝そちらで見る` }); continue; }
    const s = specOfKind(p.kind, specs), c = countOf(p.kind);
    if (p.build) {
      if (s && c != null) close.push({ id: row.id, kind: p.kind, stage: "done", why: `数える点検ができた（数 ${c}・線 ${s.line}・${s.what}）` });
      else { keep.push({ id: row.id, kind: p.kind, count: c, line: s?.line ?? null, state: s ? "unread" : "no_check" }); openAfter.set(key, row.id); }
      continue;
    }
    if (!s) { close.push({ id: row.id, kind: p.kind, stage: "dropped", why: "表（scripts/lib/pointer-kind-ledger.ts）からこの型を外した" }); continue; }
    if (c == null) { keep.push({ id: row.id, kind: p.kind, count: null, line: s.line, state: "unread" }); openAfter.set(key, row.id); continue; }
    if (c <= s.line) { close.push({ id: row.id, kind: p.kind, stage: "done", why: `数 ${c} ≤ 線 ${s.line}（${s.what}）` }); doneNow.set(p.kind, row.id); continue; }
    keep.push({ id: row.id, kind: p.kind, count: c, line: s.line, state: "over" }); openAfter.set(key, row.id);
  }
  const create: KindCreate[] = [];
  const focus: KindFocus[] = [];
  const fk = input.focus.filter((f) => isKind(f.k)).slice(0, top);
  fk.forEach((f, i) => {
    const kind = f.k as PointerKind, s = specOfKind(kind, specs), c = countOf(kind), rank = i + 1;
    const base = { kind, ja: POINTER_KIND_JA[kind], rank, w: f.w, count: c, line: s?.line ?? null, owner: s?.owner ?? "統括役" };
    const detail = (input.details?.[kind] ?? "").trim();
    if (!s) {
      const open = openAfter.get(`${kind}|true`) ?? null;
      if (open == null) create.push({ kind, build: true, title: kindBuildTitle(kind), owner: "統括役", priority: KIND_LEDGER_PRIORITY,
        done: `この型（${POINTER_KIND_JA[kind]}）の数を毎朝数える点検を作り、scripts/lib/pointer-kind-ledger.ts の表に数え方・線・持ち場を足す＝表に入って数が読めた朝に自動で閉じる`,
        next: `重点の型の上位 ${rank}（重み ${f.w}）なのに数える点検が無い（owner-feedback-check の runChecks は空を返す＝穴 0 は数えていない印）。今ある点検から数を作るか、新しく作る（#1695 ③）` });
      focus.push({ ...base, owner: "統括役", state: "no_check", rowId: open, action: open == null ? "create" : "keep" });
      return;
    }
    const open = openAfter.get(`${kind}|false`) ?? null;
    const closedId = doneNow.get(kind) ?? null;
    if (c == null) { focus.push({ ...base, state: "unread", rowId: open, action: open == null ? "none" : "keep" }); return; }
    if (c <= s.line) { focus.push({ ...base, state: "under", rowId: closedId, action: closedId != null ? "close" : "none" }); return; }
    if (open != null) { focus.push({ ...base, state: "over", rowId: open, action: "keep" }); return; }
    create.push({ kind, build: false, title: kindCountTitle(kind, specs), owner: s.owner, priority: KIND_LEDGER_PRIORITY,
      done: `毎朝の自己改善（scripts/self-improve.ts）の重点の型「${POINTER_KIND_JA[kind]}」の数（${s.what}）が線 ${s.line} 以下になる＝その朝に自動で閉じる（数が読めない朝は触れない・また線を超えて上位3に入れば新しい行）`,
      next: `重点の型の上位 ${rank}（竹内さんの指摘の重み ${f.w}）・今の数 ${c}・線 ${s.line}・持ち場: ${s.station}${detail ? `｜今の穴の上位: ${detail.slice(0, 220)}` : ""}（#1695 ③・${KIND_LEDGER_V}）` });
    focus.push({ ...base, state: "over", rowId: null, action: "create" });
  });
  return { v: KIND_LEDGER_V, create, close, keep, focus };
}

export type KindWriteResult = { created: Array<{ id: number; kind: string }>; closed: Array<{ id: number; kind: string; stage: string }>; failed: number };

/** 朝の1枚の行（見出しは芯＝統括の受け持ち・穴のまとまり）。res が null なら書いていない（--write の無い回） */
export function kindLedgerLines(plan: KindPlan, res: KindWriteResult | null): string[] {
  const out = [`### 芯: 重点の型の台帳（竹内さんの指摘の重みの上位${plan.focus.length || 3}・数が線の下で自動で閉じる・#1695 ③）`];
  if (!plan.focus.length) out.push("- 重点の型: なし");
  const createdOf = (kind: string) => res?.created.find((x) => x.kind === kind)?.id ?? null;
  for (const f of plan.focus) {
    const num = f.state === "no_check" ? "数える点検が無い" : f.count == null ? "数が読めない（その点検が落ちた・行に触れない）" : `数 ${f.count}／線 ${f.line}${f.state === "under" ? "（線の下）" : ""}`;
    const row = f.action === "create" ? (res ? (createdOf(f.kind) != null ? `行を作った #${createdOf(f.kind)}` : "行を作れなかった") : "行を作る（--write で書く）")
      : f.action === "close" ? `閉じる #${f.rowId}` : f.rowId != null ? `開いた行 #${f.rowId}` : "行なし";
    out.push(`- ${f.rank}. ${f.ja}（重み ${f.w}）: ${num}｜${f.owner}｜${row}`);
  }
  const outside = plan.keep.filter((k) => !plan.focus.some((f) => f.kind === k.kind));
  if (outside.length) out.push(`- 上位の外で開いたまま（数で閉じる）: ${outside.map((k) => `#${k.id} ${POINTER_KIND_JA[k.kind as PointerKind] ?? k.kind}（${k.count == null ? "数が読めない" : `${k.count}／線 ${k.line}`}）`).join("・")}`);
  const closes = plan.close;
  if (closes.length) out.push(`- 閉じる${res ? "（書いた）" : "（--write で書く）"}: ${closes.map((c) => `#${c.id} ${c.stage === "done" ? "済み" : "外す"}（${c.why.slice(0, 60)}）`).join("・")}`);
  if (res?.failed) out.push(`- 🔴 台帳に書けなかった ${res.failed}件`);
  return out;
}

/** quality_daily の行: 数の読めた型ごと pointer_kind:<型>（value=数・n=線）と まとめ pointer_kind:focus_over（value=上位のうち線を超えた型の数・n=数の読めた上位の型の数） */
export function kindCountRows(plan: KindPlan, counts: Readonly<Partial<Record<string, number | null>>>, day: string, specs: readonly KindSpec[] = POINTER_KIND_LEDGER): Array<{ day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> }> {
  const rows: Array<{ day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> }> = [];
  for (const s of specs) {
    const c = counts[s.kind];
    if (typeof c !== "number" || !Number.isFinite(c)) continue;
    const f = plan.focus.find((x) => x.kind === s.kind);
    rows.push({ day, metric: `pointer_kind:${s.kind}`, scope: "all", value: c, n: s.line, detail: { v: plan.v, line: s.line, owner: s.owner, what: s.what, rank: f?.rank ?? null, w: f?.w ?? null, over: c > s.line } });
  }
  const read = plan.focus.filter((f) => f.count != null);
  rows.push({ day, metric: "pointer_kind:focus_over", scope: "all", value: read.filter((f) => f.state === "over").length, n: read.length,
    detail: { v: plan.v, focus: plan.focus.map((f) => ({ kind: f.kind, rank: f.rank, w: f.w, count: f.count, line: f.line, state: f.state, row: f.rowId, action: f.action, owner: f.owner })) } });
  return rows;
}

/** 書く口（--write の時だけ呼ぶ）: 作る行は持ち場の持ち主をそのまま・閉じる行は done（点検で線の下に戻った）か dropped（理由つき） */
export async function writeKindLedger(sb: SupabaseClient, plan: KindPlan, nowMs: number = Date.now(), actor = "self-improve"): Promise<KindWriteResult> {
  const iso = new Date(nowMs).toISOString();
  const created: KindWriteResult["created"] = [], closed: KindWriteResult["closed"] = [];
  let failed = 0;
  for (const c of plan.create) {
    const { data, error } = await sb.from("work_items").insert({
      title: c.title, area: "指摘の点検", origin: "found_gap", requested_at: iso, stage: "todo", priority: c.priority, owner: c.owner,
      done_definition: c.done.slice(0, 2000), next_step: c.next.slice(0, 2000), kb_ids: [...KIND_LEDGER_KB],
    }).select("id").single();
    if (error || !data) { failed++; continue; }
    const id = Number((data as { id: number }).id);
    created.push({ id, kind: c.kind });
    await sb.from("work_item_events").insert({ item_id: id, to_stage: "todo", actor, kind: "assign", note: `持ち主 ${c.owner}・重点の型 ${c.kind}${c.build ? "（数える点検を作る）" : ""}・#1695 ③` });
  }
  for (const c of plan.close) {
    const { error } = await sb.from("work_items").update({ stage: c.stage, done_at: iso, next_step: (c.stage === "done" ? `点検で線の下に戻った（${iso.slice(0, 16)}Z）: ${c.why}` : `閉じた理由: ${c.why}`).slice(0, 2000) }).eq("id", c.id);
    if (error) { failed++; continue; }
    closed.push({ id: c.id, kind: c.kind, stage: c.stage });
  }
  return { created, closed, failed };
}
