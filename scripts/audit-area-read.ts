/**
 * 物差し: お客様の最初の条件の文に書いた地域・駅・範囲が、条件欄（desired_area 等）に正しく入ったかを1件ずつ判定する（読むだけ・2026-12-12 作業員S）。
 *
 * 竹内さん 12/12「地域や駅についてちゃんと読みとることが出来るように 読み取る力強化するようにする」（実物 b375bb14「梅田から堀江ぐらいまで」が読めずエリアに「入居時期・急ぎ」）。
 *   直す前と後の読めた率・読めなかった型ごとの件数（範囲・ラベル無し・町名・区名・路線名・通勤先・周辺・誤った欄の語・略称）を出す。
 *   「後」は AREA_RANGE_FROM_TO の読み（area-range-from-to・condition-answer-read の関所）をこの文に当てた時の見込み（DB は書かない）。
 *
 * 読み方（営業時間も可・日付で絞る）: property_customers をできた日で7日ずつ・その会話のお客様の文（できる6時間前〜10分後）を読む。
 *   保存の値は、できてから10分以内に機械が書いた値（property_condition_history）。無ければ今の値。
 *
 * 実行: npx tsx --env-file=.env.local scripts/audit-area-read.ts [--days=60] [--list] [--json]
 */
import { supabase } from "../app/lib/supabase-server";
import { judgeAreaRead, AREA_READ_KIND_LABEL, WRONG_FIELD_RE, type AreaReadVerdict } from "./lib/area-read-judge";
import { readAreaRanges } from "../app/lib/area-range-from-to";
import { areaSectionOf } from "./lib/area-read-judge";
import { readConditionAnswer } from "../app/lib/condition-answer-read";

type Pc = { id: string; created_at: string; desired_area: string | null; desired_area_note: string | null; town_names: unknown; commute_station: string | null; raw_format_text: string | null };
export type AreaReadRow = { conv8: string; pc8: string; created_at: string; text: string; saved: Record<string, unknown>; before: AreaReadVerdict; after: AreaReadVerdict; fixedBy: string | null };
export type AreaReadSummary = { days: number; rows: number; withArea: number; okBefore: number; okAfter: number; rateBefore: number; rateAfter: number; byMiss: Record<string, number>; byMissAfter: Record<string, number>; list: AreaReadRow[] };

const FIELDS = ["desired_area", "desired_area_note", "commute_station"] as const;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** 直した後の見込み（AREA_RANGE_FROM_TO の読み）: 範囲の言い方は両端の線の間の駅に・ラベル無しの答えは行の種類を見出しで決め直す */
export function simulateAfter(text: string, saved: Record<string, unknown>, before: AreaReadVerdict): { saved: Record<string, unknown>; by: string | null } {
  if (before.ok || before.noArea) return { saved, by: null };
  const prev = process.env.AREA_RANGE_FROM_TO;
  process.env.AREA_RANGE_FROM_TO = "on";
  try {
    let da = saved.desired_area as string | null | undefined;
    let by: string | null = null;
    if (da && WRONG_FIELD_RE.test(da)) {
      const a = readConditionAnswer(text);
      if (a?.desired_area && !WRONG_FIELD_RE.test(a.desired_area)) { da = a.desired_area; by = "label_gate"; }
    }
    const rs = readAreaRanges(areaSectionOf(text));
    if (rs.length && before.misses.some((m) => m === "range" || m === "empty" || m === "wrong_field")) {
      da = [...new Set(rs.flatMap((r) => r.stations))].join("・");
      by = by ? `${by}+range` : "range";
      return { saved: { ...saved, desired_area: da, desired_area_note: rs.map((r) => r.phrase).join(" ") }, by };
    }
    return { saved: { ...saved, desired_area: da }, by };
  } finally {
    if (prev === undefined) delete process.env.AREA_RANGE_FROM_TO; else process.env.AREA_RANGE_FROM_TO = prev;
  }
}

export async function runAreaRead(opts: { days?: number; endIso?: string } = {}): Promise<AreaReadSummary> {
  const days = opts.days ?? 60;
  const end = opts.endIso ? Date.parse(opts.endIso) : Date.now();
  const pcs: Pc[] = [];
  for (let s = end - days * 864e5; s < end; s += 7 * 864e5) {
    const e = Math.min(end, s + 7 * 864e5);
    const { data, error } = await supabase.from("property_customers").select("id, created_at, desired_area, desired_area_note, town_names, commute_station, raw_format_text")
      .gte("created_at", new Date(s).toISOString()).lt("created_at", new Date(e).toISOString()).limit(1000);
    if (error) throw new Error(error.message);
    pcs.push(...((data ?? []) as Pc[]));
  }
  const list: AreaReadRow[] = [];
  for (let k = 0; k < pcs.length; k += 40) {
    const chunk = pcs.slice(k, k + 40);
    const ids = chunk.map((p) => p.id);
    const [{ data: convs }, { data: hist }] = await Promise.all([
      supabase.from("conversations").select("id, property_customer_id").in("property_customer_id", ids),
      supabase.from("property_condition_history").select("property_customer_id, changed_field, new_value, created_at").in("property_customer_id", ids).in("changed_field", [...FIELDS]).order("created_at", { ascending: true }),
    ]);
    for (const p of chunk) {
      const conv = (convs ?? []).find((c) => c.property_customer_id === p.id) as { id: string } | undefined;
      const t0 = Date.parse(p.created_at);
      let text = "";
      if (conv) {
        const { data: msgs } = await supabase.from("messages").select("text, created_at").eq("conversation_id", conv.id).eq("sender", "customer")
          .gte("created_at", new Date(t0 - 6 * 3600e3).toISOString()).lte("created_at", new Date(t0 + 10 * 60e3).toISOString()).order("created_at", { ascending: true }).limit(20);
        text = (msgs ?? []).map((m) => String((m as { text: string | null }).text ?? "")).filter(Boolean).join("\n");
      }
      if (!text.trim()) text = p.raw_format_text ?? "";
      const saved: Record<string, unknown> = { desired_area: p.desired_area, desired_area_note: p.desired_area_note, town_names: p.town_names, commute_station: p.commute_station };
      for (const f of FIELDS) {
        const hs = (hist ?? []).filter((h) => h.property_customer_id === p.id && h.changed_field === f && Date.parse(h.created_at as string) <= t0 + 10 * 60e3);
        if (hs.length) saved[f] = hs[hs.length - 1].new_value;
        else { const first = (hist ?? []).find((h) => h.property_customer_id === p.id && h.changed_field === f); if (first && f === "desired_area") saved[f] = first.new_value; } // 10分以内の書き込みが無い時は最初の書き込み（後のお客様の言い直しで今の値が変わった物を誤りに数えない）
      }
      const before = judgeAreaRead(text, saved);
      const sim = simulateAfter(text, saved, before);
      const after = sim.by ? judgeAreaRead(text, sim.saved) : before;
      list.push({ conv8: conv ? conv.id.slice(0, 8) : "-", pc8: p.id.slice(0, 8), created_at: p.created_at, text, saved, before, after, fixedBy: sim.by });
    }
  }
  const withArea = list.filter((r) => !r.before.noArea);
  const count = (rows: AreaReadRow[], pick: (r: AreaReadRow) => AreaReadVerdict) => { const m: Record<string, number> = {}; for (const r of rows) for (const x of pick(r).misses) m[x] = (m[x] ?? 0) + 1; return m; };
  const okBefore = withArea.filter((r) => r.before.ok).length, okAfter = withArea.filter((r) => r.after.ok).length;
  return { days, rows: list.length, withArea: withArea.length, okBefore, okAfter, rateBefore: pct(okBefore, withArea.length), rateAfter: pct(okAfter, withArea.length), byMiss: count(list, (r) => r.before), byMissAfter: count(list, (r) => r.after), list };
}

/** 毎朝の1行（今週の読めた率・前の週より下がったら 🔴・記録だけ） */
export async function areaReadMorningLine(): Promise<string> {
  const now = Date.now();
  const cur = await runAreaRead({ days: 7, endIso: new Date(now).toISOString() });
  const prev = await runAreaRead({ days: 7, endIso: new Date(now - 7 * 864e5).toISOString() });
  const top = Object.entries(cur.byMiss).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${AREA_READ_KIND_LABEL[k] ?? k} ${n}`).join("・");
  const down = prev.withArea > 0 && cur.withArea > 0 && cur.rateBefore < prev.rateBefore;
  return `- ${down ? "🔴 " : ""}エリアの読めた率（7日）: ${cur.rateBefore}%（${cur.okBefore}/${cur.withArea}）・前の週 ${prev.rateBefore}%（${prev.okBefore}/${prev.withArea}）${top ? `｜読めなかった型 ${top}` : ""}（scripts/audit-area-read.ts）`;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
  const days = Number(arg("days") ?? 60);
  const r = await runAreaRead({ days });
  if (process.argv.includes("--json")) { console.log(JSON.stringify({ ...r, list: undefined })); return; }
  console.log(`=== エリアの読み取りの物差し（${days}日・お客様の行 ${r.rows}・文に地域あり ${r.withArea}）===`);
  console.log(`読めた率: 直す前 ${r.rateBefore}%（${r.okBefore}/${r.withArea}）→ AREA_RANGE_FROM_TO の見込み ${r.rateAfter}%（${r.okAfter}/${r.withArea}）`);
  console.log("読めなかった型（前 → 後）:");
  for (const k of Object.keys(AREA_READ_KIND_LABEL)) if (r.byMiss[k] || r.byMissAfter[k]) console.log(`  ${AREA_READ_KIND_LABEL[k]}: ${r.byMiss[k] ?? 0} → ${r.byMissAfter[k] ?? 0}`);
  if (process.argv.includes("--list")) {
    for (const x of r.list.filter((y) => !y.before.ok)) {
      console.log(`\n■ 会話 ${x.conv8}（客 ${x.pc8}・${x.created_at.slice(0, 16)}）型 ${x.before.misses.join(",")} → 後 ${x.after.ok ? "読めた" : x.after.misses.join(",")}${x.fixedBy ? `（${x.fixedBy}）` : ""}`);
      console.log(`  取りこぼし: ${x.before.missedWords.join("・")}`);
      console.log(`  保存: ${String(x.saved.desired_area ?? "").slice(0, 80)}｜note ${String(x.saved.desired_area_note ?? "").slice(0, 40)}｜通勤 ${x.saved.commute_station ?? ""}`);
      console.log(`  文: ${x.text.replace(/\s+/g, " ").slice(0, 160)}`);
    }
  }
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
