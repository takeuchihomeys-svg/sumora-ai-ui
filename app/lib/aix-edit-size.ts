// app/lib/aix-edit-size.ts — AIX の「直した」の大きさの物差し（純関数・記録だけ・台帳 #1085）
// 2026-12-15 作業員W2（統括役 12/10「竹内さんの決め AIX の文の強化③」: was_edited がほぼ全部「直した」＝物差しが静かに壊れている穴）
//   was_edited は AixModal.tsx が生成の文と送った文を（trim・絵文字抜きの）完全一致で比べる＝1字でも違えば「直した」。
//   壊れてはいない（生成と送った文が同じ行は30日で34行・そのうち edited は0）が、「どれだけ直したか」が分からない。
//   例: property_send は 109/109 が直されたが、中身は毎回同じ足し（お気に召されたお部屋…ご案内）と件数の消し＝本当の弱さはそこ。
//   → 生成の文と竹内さんが実際に送った文の近さ（Dice・text-diff-types）とずれの型を、ボタン×ピッカーごとに数えて朝の1行に出す。
//   was_edited は「1字でも変えた」の数として残す（書き換えない）。組の作り方は scripts/audit-aix-text-vs-takeuchi.ts の A の道と同じ
//   （押下の前60分〜後1分の生成・aix-template-generate は外す・候補が複数なら送った文に一番近い版）。
//   AIX_EDIT_SIZE_MORNING（既定 off・記録だけ）で朝の self-improve に1行。答え・本文は変えない。お客様の文は出さない（鍵と数だけ）。
import { diffTexts, coreOf, dice, type DiffType } from "./text-diff-types";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export function aixEditSizeMorningOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("AIX_EDIT_SIZE_MORNING", env);
}

/** 直しの大きさの段（芯の Dice で分ける）。same＝そのまま（芯が同じ＝表面だけ）・light＝1〜2語・middle＝文の足し消し・heavy＝書き直し */
export type EditSize = "same" | "light" | "middle" | "heavy";
export const EDIT_SIZE_JA: Record<EditSize, string> = { same: "そのまま", light: "軽く", middle: "中", heavy: "書き直し" };
export const EDIT_SIZE_LINES = { light: 0.9, middle: 0.6 } as const;
export function editSizeOf(d: { same: boolean; sameCore: boolean; sim: number }): EditSize {
  if (d.same || d.sameCore) return "same";
  if (d.sim >= EDIT_SIZE_LINES.light) return "light";
  if (d.sim >= EDIT_SIZE_LINES.middle) return "middle";
  return "heavy";
}

export type EditPress = {
  conversation_id: string; aix_type: string; created_at: string; sent_at?: string | null;
  generated_text: string | null; was_edited: boolean | null;
  check_pattern?: string | null; app_sub_mode?: string | null; send_mode?: string | null; picker_choices?: Record<string, unknown> | null;
};
export type EditGen = { conversation_id: string; action_type: string; generated_text: string | null; generated_at: string; conditions_snapshot?: Record<string, unknown> | null };

/** ピッカーの鍵（audit-aix-text-vs-takeuchi と同じ） */
export function pickerOf(p: EditPress): string {
  const pc = p.picker_choices ?? null;
  return p.check_pattern ?? p.app_sub_mode ?? p.send_mode ?? (pc && typeof pc.estimate_count === "string" ? `est:${pc.estimate_count}` : "");
}

const ms = (s: string) => Date.parse(s);
/** 押下に合う生成を選ぶ（押下の前60分〜後1分・aix-template-generate を外す・送った文に一番近い版）。無ければ null */
export function pickGenFor(p: EditPress, gens: EditGen[]): EditGen | null {
  const sent = String(p.generated_text ?? "").trim();
  if (!sent) return null;
  const pt = ms(p.sent_at ?? p.created_at);
  const cand = gens.filter((g) => g.conversation_id === p.conversation_id && g.action_type === p.aix_type && !!String(g.generated_text ?? "").trim()
    && ms(g.generated_at) <= pt + 60e3 && ms(g.generated_at) >= pt - 60 * 60e3
    && String(g.conditions_snapshot?.source ?? "") !== "aix-template-generate");
  if (!cand.length) return null;
  const sc = coreOf(sent);
  return cand.map((x) => ({ x, s: dice(coreOf(x.generated_text ?? ""), sc) })).sort((a, b) => b.s - a.s || ms(b.x.generated_at) - ms(a.x.generated_at))[0].x;
}

export type EditRow = { key: string; picker: string; size: EditSize; sim: number; types: DiffType[]; wasEdited: boolean | null };
export function editRowOf(p: EditPress, g: EditGen): EditRow {
  const d = diffTexts(String(g.generated_text ?? ""), String(p.generated_text ?? ""));
  return { key: p.aix_type, picker: pickerOf(p) || "-", size: editSizeOf(d), sim: d.sim, types: d.types, wasEdited: p.was_edited };
}

export type EditGroup = {
  key: string; picker: string; n: number; sizes: Record<EditSize, number>; meanSim: number;
  /** was_edited=true なのに芯は同じか軽い（1字でも変えた＝「直した」に数えられている物） */
  editedButSmall: number; wasEdited: number;
  /** ずれの型の上位（組の数） */
  topTypes: Array<[DiffType, number]>;
};
export type EditSummary = { pairs: number; skippedNoGen: number; groups: EditGroup[]; sizes: Record<EditSize, number>; wasEdited: number; editedButSmall: number };

const zeroSizes = (): Record<EditSize, number> => ({ same: 0, light: 0, middle: 0, heavy: 0 });
export function summarizeEditSize(rows: EditRow[], skippedNoGen = 0): EditSummary {
  const by = new Map<string, EditRow[]>();
  for (const r of rows) { const k = `${r.key}｜${r.picker}`; if (!by.has(k)) by.set(k, []); by.get(k)!.push(r); }
  const groups: EditGroup[] = [];
  for (const rs of by.values()) {
    const sizes = zeroSizes(); const tc = new Map<DiffType, number>();
    for (const r of rs) { sizes[r.size]++; for (const t of new Set(r.types)) tc.set(t, (tc.get(t) ?? 0) + 1); }
    groups.push({
      key: rs[0].key, picker: rs[0].picker, n: rs.length, sizes,
      meanSim: Math.round((rs.reduce((a, r) => a + r.sim, 0) / rs.length) * 100) / 100,
      wasEdited: rs.filter((r) => r.wasEdited === true).length,
      editedButSmall: rs.filter((r) => r.wasEdited === true && (r.size === "same" || r.size === "light")).length,
      topTypes: [...tc].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3),
    });
  }
  groups.sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  const sizes = zeroSizes(); for (const r of rows) sizes[r.size]++;
  return {
    pairs: rows.length, skippedNoGen, groups, sizes,
    wasEdited: rows.filter((r) => r.wasEdited === true).length,
    editedButSmall: rows.filter((r) => r.wasEdited === true && (r.size === "same" || r.size === "light")).length,
  };
}

const TYPE_SHORT: Partial<Record<DiffType, string>> = { added: "足した", removed: "消した", paraphrase: "言い換え", number: "数字", length: "長さ", ending: "語尾", opener: "冒頭", greeting: "挨拶", order: "順番", newline: "改行", emoji: "絵文字", exclaim: "！", kana_kanji: "表記", ack_word: "受けの語", name_call: "呼びかけ" };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** 朝の1行。書き直し（heavy）の多い組を上に（組が minN 以上）。🔴＝書き直しが3割以上の組がある */
export function aixEditSizeMorningLine(s: EditSummary, opts: { days: number; minN?: number; top?: number; writer?: string } = { days: 14 }): string {
  const minN = opts.minN ?? 5, top = opts.top ?? 3;
  const who = !opts.writer || opts.writer === "takeuchi" ? "竹内さんの送信" : opts.writer === "all" ? "スタッフ全員の送信" : `${opts.writer} の送信`;
  if (!s.pairs) return `- AIX の直しの大きさ（${opts.days}日・${who}）: 組 0（生成の記録なし ${s.skippedNoGen}）`;
  const big = s.groups.filter((g) => g.n >= minN).sort((a, b) => (b.sizes.heavy + b.sizes.middle) / b.n - (a.sizes.heavy + a.sizes.middle) / a.n || b.n - a.n).slice(0, top);
  const red = s.groups.some((g) => g.n >= minN && g.sizes.heavy / g.n >= 0.3);
  const head = `- ${red ? "🔴 " : ""}AIX の直しの大きさ（${opts.days}日・${who}・組 ${s.pairs}）: そのまま ${pct(s.sizes.same, s.pairs)}%・軽く ${pct(s.sizes.light, s.pairs)}%・中 ${pct(s.sizes.middle, s.pairs)}%・書き直し ${pct(s.sizes.heavy, s.pairs)}%／was_edited ${s.wasEdited} のうち芯が同じか軽い ${s.editedButSmall}`;
  const tail = big.map((g) => `${g.key}${g.picker !== "-" ? `/${g.picker}` : ""} ${g.n}組 近さ${g.meanSim.toFixed(2)} 中＋書き直し${pct(g.sizes.middle + g.sizes.heavy, g.n)}%${g.topTypes.length ? `（${g.topTypes.map(([t, c]) => `${TYPE_SHORT[t] ?? t}${c}`).join("・")}）` : ""}`);
  return tail.length ? `${head}｜${tail.join("｜")}` : head;
}
