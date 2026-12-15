// app/lib/pref-map-columns-sync.ts — こだわりの地図の「登録の列から作った項目（src=columns）」を、条件を書いた後に今の列で付け直す（純関数・DB/LLM なし）
//
// 2026-12-15 作業員W3（統括役の頼み・物件検索とブレインの連携＝こだわりの地図の残り・竹内さんの決定 f77f229c・P0 3041baaa「作った部品が本番に届いているか」）:
//   先に本番を読んだ（12/15 昼・軽い数え）:
//     地図を持つ客 416人・項目 2413 のうち src=columns 2408・message 5。地図の時刻は 415人が 12/09 13時（scripts/pref-map-backfill.ts の一回きりの埋め戻し）。
//     12/09 14時より後に入った客 13人のうち地図あり 0人。条件が書き変わった客 215人の地図も 12/09 のまま。
//     地図の作り手 PREF_MAP_BRAIN は off（段の表に無い）＝地図を作り直す道が本番に無い。
//     一方で読む側（PREF_MAP_JUDGE・PREF_MAP_TIERS・PREF_MAP_WRITE_ARBITER・PREF_MAP_ARBITER_PATHS）は all。
//     → 読む側は「12/09 の列」の地図を読み、新しい客は地図なし（今まで通り）になっている＝決めた連携が新しい客に届いていない。
//   直し（PREF_MAP_COLUMNS_SYNC・既定 off・condition-tiers-store.saveConditionTiersAfterWrite の中だけ）:
//     条件を書いた後の段の作り直しと同じ所で、埋め戻しと同じ決定論（buildConditionTiers({columns})→prefMapRuleItems）で地図の src=columns の項目を付け直す。
//     ＝埋め戻し（統括役 12/09 に --apply 済み）を、条件が変わるたびに続ける形。新しい判断は足さない。
//   守る事:
//     ・src=columns でない項目（ブレイン・発言・フォーム）と要確認（needs_check）の項目は触らない（ブレインの答えが勝つ）
//     ・列から読めた項目が地図に無い → 足す（src=columns・強く言った=false・ゆるめる順なし＝埋め戻しと同じ形）
//     ・列の強さが変わった → 強さと字を今の列に。字だけの違いは requoteOf と同じ線（同じ強さの節の字なら書き換えない）
//     ・列から読めなくなった項目（列を空にした）→ src=columns の項目だけ外す
//     ・merged の行は触らない。中身が同じなら書かない（samePrefMap）
//   WRITE_ARBITER は src=columns の項目を比べない（pref-map-write-arbiter の 2）＝付け直しで条件の書き込みが止まる事は増えない。
import { buildConditionTiers } from "./condition-tiers";
import { readPrefMap, mergePrefMap, prefMapRuleItems, samePrefMap, type PrefItem, type PrefMap, type RuleItem } from "./pref-map";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const prefMapColumnsSyncOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_COLUMNS_SYNC", env, STAGE_OFF);

/** 付け直しに読む列（埋め戻し scripts/pref-map-backfill.ts と同じ列＋status） */
export const SYNC_COLUMNS = ["desired_area", "floor_plan", "rent_max", "rent_min", "building_age", "walk_minutes", "initial_cost_limit", "move_in_time", "preferences", "ng_points", "floor_area_min"] as const;

export type SyncRow = { status?: string | null; condition_tiers?: unknown } & Record<string, unknown>;
export type SyncChange = { item: string; kind: "add" | "strength" | "quote" | "remove"; from?: string; to?: string };
export type SyncResult = { next: PrefMap | null; prev: PrefMap | null; changes: SyncChange[]; why: string };

/** 列 → 決定論の読み（項目ごとの強さ・字）。読めない時は null */
export function columnsRuleOf(row: SyncRow): { rule: RuleItem[]; parts: Array<{ item: string; strength: string; text: string }> } | null {
  const columns: Record<string, unknown> = {};
  for (const k of SYNC_COLUMNS) columns[k] = (row[k] as unknown) ?? null;
  if (!Object.values(columns).some((v) => v != null && String(v).trim() !== "")) return { rule: [], parts: [] };
  try {
    const t = buildConditionTiers({ columns: columns as never });
    const parts = (t?.parts ?? []).map((p) => ({ item: String(p.item), strength: String(p.strength), text: String(p.text ?? "") }));
    return { rule: prefMapRuleItems(t?.parts ?? []), parts };
  } catch {
    return null;
  }
}

/** 字が同じ強さの節のどれかと同じか（requoteOf と同じ線: 字の選び方が違うだけなら書き換えない） */
function quoteStillFits(q: string, item: string, strength: string, parts: ReadonlyArray<{ item: string; strength: string; text: string }>): boolean {
  const s = q.trim();
  if (!s) return false;
  return parts.some((p) => p.item === item && p.strength === strength && (p.text === s || p.text.startsWith(s) || p.text.slice(0, 30) === s));
}

/** 1人分の付け直し（純関数）。next=null は書かない */
export function prefMapColumnsSync(row: SyncRow, at: string): SyncResult {
  const prev = readPrefMap(row as { condition_tiers?: unknown });
  if (String(row.status ?? "") === "merged") return { next: null, prev, changes: [], why: "merged（触らない）" };
  const r = columnsRuleOf(row);
  if (!r) return { next: null, prev, changes: [], why: "列を読めない（今のまま）" };
  const byRule = new Map(r.rule.map((x) => [x.item, x] as const));
  const changes: SyncChange[] = [];
  const kept: PrefItem[] = [];
  for (const x of prev?.items ?? []) {
    if (x.src !== "columns" || x.needs_check) { kept.push(x); continue; }
    const ru = byRule.get(x.item);
    if (!ru) { changes.push({ item: x.item, kind: "remove", from: x.strength }); continue; }
    const to = (ru.texts[0] ?? "").slice(0, 30);
    if (ru.strength !== x.strength) {
      changes.push({ item: x.item, kind: "strength", from: x.strength, to: ru.strength });
      kept.push({ ...x, strength: ru.strength, quote: to, at });
      continue;
    }
    if (to && to !== (x.quote ?? "") && !quoteStillFits(x.quote ?? "", x.item, x.strength, r.parts)) {
      changes.push({ item: x.item, kind: "quote", from: x.quote ?? "", to });
      kept.push({ ...x, quote: to });
      continue;
    }
    kept.push(x);
  }
  const have = new Set(kept.map((x) => x.item));
  for (const ru of r.rule) {
    if (have.has(ru.item)) continue;
    changes.push({ item: ru.item, kind: "add", to: ru.strength });
    kept.push({ item: ru.item, strength: ru.strength, emphasis: false, relax_rank: null, quote: (ru.texts[0] ?? "").slice(0, 30), src: "columns", at });
  }
  if (!changes.length) return { next: null, prev, changes, why: prev ? "地図あり・同じ" : "列から読める項目が0" };
  if (!prev && !kept.length) return { next: null, prev, changes: [], why: "列から読める項目が0" };
  // full=true で作り直す（外した項目を消すため）。disagree（ブレインとの食い違いの記録）は前の物を残す
  const next = mergePrefMap(prev ? { ...prev, items: [] } : null, kept, { at, conv: prev?.conv || "columns", full: true });
  if (samePrefMap(prev, next)) return { next: null, prev, changes: [], why: "地図あり・同じ" };
  return { next, prev, changes, why: prev ? "地図あり・列から付け直す" : "地図なし・列から作る" };
}
