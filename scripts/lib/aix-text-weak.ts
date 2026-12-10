// scripts/lib/aix-text-weak.ts — AIX の文の弱さをボタン・ピッカー・部分ごとに数える（純関数・LLM なし）
// 2026-12-10 作業員D（統括役・竹内さん 12/10 19:15「ここも文生成される能力が低いAIXの部分で文生成が弱いボタンがある」）。
//   1番＝ai_reply_examples の AIX の行（entry_source aix_*・ai_draft と sent_reply がある）。直した量＝1−近さ（ai_similarity が無ければ字の2字組で測る）。
//   鍵は F の root-cause-diff と同じ形「aix:<種類>[/<ピッカー>]:<部分>」（部分＝冒頭／本文／締め／全体の書き直し・ai_components がある時はその名）。
//   書き手は messages.staff_writer の一番近い送信（F と同じ）。お手本は竹内さん（scope takeuchi）。
export type AixTextRow = { id: string; conversation_id: string; created_at: string; aix_action: string | null; ai_draft: string; sent_reply: string; ai_similarity: number | null; is_full_rewrite: boolean | null; ai_components: Record<string, unknown> | null };
export type AixTextTurn = { id8: string; conv8: string; at: string; button: string; edit: number; parts: string[]; takeuchi: boolean };

const PICKER_HEADS = ["property_check_result", "property_send", "application_push"] as const;
/** aix_action → 「種類/ピッカー」（property_check_result_available → property_check_result/available） */
export function buttonOf(aixAction: string | null | undefined): string {
  const a = String(aixAction ?? "").trim() || "unknown";
  for (const h of PICKER_HEADS) if (a.startsWith(`${h}_`)) return `${h}/${a.slice(h.length + 1)}`;
  return a;
}

const norm = (s: string) => s.normalize("NFKC").replace(/[\s　]+/g, "");
function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}
/** 字の2字組の近さ（0〜1） */
export function dice(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  if (!x && !y) return 1;
  if (x.length < 2 || y.length < 2) return x === y ? 1 : 0;
  const A = bigrams(x), B = bigrams(y);
  let hit = 0; for (const [k, n] of A) hit += Math.min(n, B.get(k) ?? 0);
  return (2 * hit) / (x.length - 1 + (y.length - 1));
}

/** 下書きのかたまり（空行で分ける・無ければ行） */
function blocks(t: string): string[] {
  const b = t.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  return b.length >= 2 ? b : t.split("\n").map((x) => x.trim()).filter(Boolean);
}
/** 送った文に残らなかった部分（かたまりの近さ 0.8 未満＝直した） */
export function editedParts(draft: string, sent: string, components?: Record<string, unknown> | null, fullRewrite?: boolean | null): string[] {
  if (fullRewrite) return ["全体の書き直し"];
  const sentN = norm(sent);
  const keep = (piece: string) => { const p = norm(piece); return !p || sentN.includes(p) || bestLine(piece, sent) >= 0.8; };
  if (components && typeof components === "object") {
    const parts = Object.entries(components).filter(([, v]) => typeof v === "string" && (v as string).trim()).filter(([, v]) => !keep(v as string)).map(([k]) => k);
    if (Object.values(components).some((v) => typeof v === "string" && (v as string).trim())) return parts;
  }
  const bs = blocks(draft);
  if (!bs.length) return [];
  const out = new Set<string>();
  bs.forEach((b, i) => { if (!keep(b)) out.add(bs.length === 1 ? "本文" : i === 0 ? "冒頭" : i === bs.length - 1 ? "締め" : "本文"); });
  if (norm(sent).length > norm(draft).length * 1.3 && !out.size) out.add("足した");
  return [...out];
}
function bestLine(piece: string, sent: string): number {
  let best = 0;
  for (const s of blocks(sent)) best = Math.max(best, dice(piece, s));
  return best;
}

export function turnOf(r: AixTextRow, takeuchi: boolean): AixTextTurn {
  const sim = typeof r.ai_similarity === "number" ? r.ai_similarity : dice(r.ai_draft, r.sent_reply);
  const edit = Math.max(0, Math.min(1, 1 - sim));
  return { id8: r.id.slice(0, 8), conv8: r.conversation_id.slice(0, 8), at: r.created_at, button: buttonOf(r.aix_action), edit, parts: edit < 0.02 ? [] : editedParts(r.ai_draft, r.sent_reply, r.ai_components, r.is_full_rewrite), takeuchi };
}

export type WeakGroup = { key: string; button: string; part: string | null; n: number; edited: number; editSum: number; meanEdit: number; examples: string[] };
/** ボタンごと（part=null）と「aix:<ボタン>:<部分>」ごとに、直した量の合計で並べる */
export function weakGroups(turns: ReadonlyArray<AixTextTurn>, who: "takeuchi" | "all"): { buttons: WeakGroup[]; parts: WeakGroup[] } {
  const ts = turns.filter((t) => who === "all" || t.takeuchi);
  const add = (m: Map<string, WeakGroup>, key: string, button: string, part: string | null, t: AixTextTurn, edit: number) => {
    const g = m.get(key) ?? { key, button, part, n: 0, edited: 0, editSum: 0, meanEdit: 0, examples: [] };
    g.n++; g.editSum += edit; if (edit >= 0.02) g.edited++;
    if (edit >= 0.15 && g.examples.length < 3) g.examples.push(`${t.conv8} ${t.at.slice(0, 16)} ${t.id8}`);
    m.set(key, g);
  };
  const B = new Map<string, WeakGroup>(), P = new Map<string, WeakGroup>();
  for (const t of ts) {
    add(B, t.button, t.button, null, t, t.edit);
    for (const p of t.parts) add(P, `aix:${t.button}:${p}`, t.button, p, t, t.edit / t.parts.length);
  }
  const fin = (m: Map<string, WeakGroup>) => [...m.values()].map((g) => ({ ...g, editSum: Math.round(g.editSum * 100) / 100, meanEdit: g.n ? Math.round((g.editSum / g.n) * 100) / 100 : 0 }))
    .sort((a, b) => b.editSum - a.editSum || b.n - a.n);
  return { buttons: fin(B), parts: fin(P) };
}
