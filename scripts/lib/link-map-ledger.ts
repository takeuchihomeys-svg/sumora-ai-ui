// scripts/lib/link-map-ledger.ts — 連携の地図（ブレイン・台帳 #1473）の上位の線を毎朝 台帳の行に結び、つないだ線の効きを次の朝に数える（純関数＋書く口・LLM 0）
//
// 2026-12-25 作業員W2（台帳 #797・竹内さん 11/26「ほかのも連携したらより質上がる部分を連携させていく」・統括役の完了の条件
//   「毎朝の上位3つが、次の朝までに台帳の行（持ち主つき）になり、つないだ線の効きを試験か見張りで確かめている」）。
//   今まで: 晩の brain-link-map が書く上位（summary.top・つながっていない線を 決めの外れ×10＋done なのに off 5＋統括の役 3 の順）は、
//     朝の1枚の1行の「上位: …」の文字だけで台帳の行と結ばれていなかった。台帳の口（#992 ④ linkWeakLedgerItems）は check-linkage の地図（LINKAGE_MAP）の
//     弱い所だけで、地図が2つあるのに片方だけに付いていた。12/24 晩の上位3は3つとも別の題の行がある（#1221 スイッチの行・#1565 題に決めの id・#696 題に統括の役の鍵）が、
//     線と行の結びつきは誰も数えていない＝行があるように見えて、つないだかどうか（効き）を確かめる口が無かった。
//   形（rule 8 の①）: 毎朝の繰り返しの一手。上位の線ごとに分かれ道（前の朝の印のある行／スイッチの行／題にスイッチ名／題に鍵／無い→作る）→ 全部が台帳の行に合流 →
//     次の朝、印のある行（段を問わない）の線を今の地図で見て効きを数える（届いた→この口が作った行は閉じる・人の行は一言／閉じたのに切れたまま→赤）。
//   効きは本番の届き（地図の reach＝印のある番 hit/n）と線の状態で数える＝質の効き（返信の一致）ではない（それは #1721・#1722 の物差し）。
//   持ち主（作る時だけ・重ねる時は行の持ち主のまま）: off＝段を上げるかの決め（上げるのは統括役）／no_path＝道を作るかの決め（統括役）／
//     not_reached＝on なのに印0＝地図の持ち主（#1473 作業員W1）が届きを読む。名前は live-owner の currentOwnerOf を通す（もういない名前を書かない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { mergeNextStep, titleHeadOf } from "./ledger-dedup";

export const LINK_MAP_LEDGER_V = "lm1-2026-12-25";
/** 次の一手に書く印（「連携の地図の上位 <線の id>（…）」）。次の朝はこの印で同じ行を見つけ、効きを数える */
export const NOTE_TAG = "連携の地図の上位";
/** 効きの一言の印（印の線の数えに入れない） */
export const EFFECT_TAG = "連携の地図の効き";
/** この口が作る行の題の頭（「連携の地図の上位: kb:900059a6」＝12字以上・ledger-dedup の題の頭で重ならない） */
export const OWN_HEAD = "連携の地図の上位: ";
export const TOP_N = 3;
export const MAX_AGE_H = 36;
export const LINK_MAP_LEDGER_PRIORITY = 1;
/** 地図の KB（竹内さん 12/23 16時「統括とか…全部連携できてるんかな」） */
export const LINK_MAP_LEDGER_KB = ["7c013cf3"] as const;

/** つながっていない線（brain-link-map の top と同じ3つ） */
export const CUT_STATUS: ReadonlySet<string> = new Set(["off", "not_reached", "no_path"]);
/** 届きの印で生きていると数えられる線 */
export const LIVE_STATUS: ReadonlySet<string> = new Set(["live", "partial"]);
export const STATUS_JA: Record<string, string> = { live: "生きている", partial: "一部", code: "コードで動く（届きの印なし）", off: "off", not_reached: "届かず", no_mark: "印なし", no_path: "道なし" };
/** 作る行の持ち主（持ち場）。重ねる行は行の持ち主のまま */
export const STATION_OF_STATUS: Record<string, string> = { off: "統括役", no_path: "統括役", not_reached: "作業員W1" };

export type MapLineLite = { id: string; kind: string; name: string; status: string; why?: string; switches?: string[]; reach?: { n: number; hit: number; rate?: number | null } | null };
export type MapTopLite = { id: string; kind: string; name: string; status: string; why?: string; score?: number };
export type MapFile = { at?: string; small?: boolean; days?: number; turns?: number; summary?: { top?: MapTopLite[] }; rows?: MapLineLite[] };
export type LedgerLite = { id: number; title: string; stage: string; owner: string | null; switch_name?: string | null; next_step?: string | null };

/** 地図の控えが使えるか（無い・時刻なし・36時間より古い・昼の小さい読みは使わない） */
export function mapFileUsable(j: MapFile | null, nowMs: number, maxAgeH = MAX_AGE_H): { ok: true; ageH: number } | { ok: false; why: string } {
  if (!j || !Array.isArray(j.rows) || !j.summary) return { ok: false, why: "晩の結果なし（brain-link-map.json）" };
  const at = Date.parse(String(j.at ?? ""));
  if (!Number.isFinite(at)) return { ok: false, why: "控えに時刻が無い" };
  const ageH = (nowMs - at) / 3_600_000;
  if (!(ageH <= maxAgeH)) return { ok: false, why: `古い（${Math.round(ageH)}時間前・晩の brain-link-map が書いていない）` };
  if (j.small) return { ok: false, why: "昼の小さい読み（台帳の行だけ読む回・上位が全部の地図でない）" };
  return { ok: true, ageH };
}

/** 上位 n 本（top の順・つながっていない線だけ）に、地図の行のスイッチと届きを付ける */
export function topLinesOf(j: MapFile, n = TOP_N): MapLineLite[] {
  const byId = new Map((j.rows ?? []).map((r) => [r.id, r]));
  const out: MapLineLite[] = [];
  for (const t of j.summary?.top ?? []) {
    if (!CUT_STATUS.has(t.status) || out.some((x) => x.id === t.id)) continue;
    const r = byId.get(t.id);
    out.push({ id: t.id, kind: t.kind, name: t.name, status: t.status, why: t.why ?? r?.why, switches: r?.switches ?? [], reach: r?.reach ?? null });
    if (out.length >= n) break;
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 英数字の語として含むか（前後が英数字・_ でない）。「AIX_DESK_COMMAND」が「AIX_DESK_COMMAND_X」に当たらない */
export function hasWord(text: string | null | undefined, w: string): boolean {
  if (!w) return false;
  return new RegExp(`(?<![A-Za-z0-9_])${esc(w)}(?![A-Za-z0-9_])`).test(String(text ?? ""));
}

/** 線の鍵: 題で探す語。決め＝id8／統括の役＝conductor.<鍵>・conductor:<鍵>（裸の鍵 brain・intake は他の題に当たる）／材料＝スイッチ名 */
export function lineKeysOf(l: Pick<MapLineLite, "id" | "kind" | "switches">): { id: string; titleKeys: string[]; switches: string[] } {
  const bare = l.id.includes(":") ? l.id.slice(l.id.indexOf(":") + 1) : l.id;
  const switches = [...new Set((l.switches ?? []).map((s) => String(s).trim()).filter(Boolean))];
  const titleKeys = l.id.startsWith("conductor:") ? [`conductor.${bare}`, `conductor:${bare}`] : l.id.startsWith("kb:") ? [bare] : [bare];
  return { id: l.id, titleKeys: [...new Set(titleKeys.filter(Boolean))], switches };
}

const TAG_RE = new RegExp(`${NOTE_TAG} ((?:kb|sw|conductor):[A-Za-z0-9_.\\-]+)（([^）]*)）`, "g");
/** 次の一手の印から線の id を全部（効きの一言の印は数えない） */
export function tagIdsOf(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(new RegExp(`${NOTE_TAG} ((?:kb|sw|conductor):[A-Za-z0-9_.\\-]+)`, "g"))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}
/** 印の一言（「連携の地図の上位 <id>（<状態>・<スイッチ>・…）」）に書いたスイッチ名＝同じスイッチで切れた別の線を同じ行に寄せる */
export function tagSwitchesOf(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").matchAll(TAG_RE)) for (const s of m[2].split("・").slice(1)) { const w = s.trim(); if (/^[A-Z][A-Z0-9_]{2,}$/.test(w) && !out.includes(w)) out.push(w); }
  return out;
}

export const isOpenStage = (stage: string) => stage !== "done" && stage !== "dropped";
/** 重ねる行の選び方: 台帳にある行を先に（今朝の計画の行＝負の id は後）・動いている段を先に（building → todo → built_off → on → その他）・同じ段は古い id */
const STAGE_PREF = ["building", "todo", "built_off", "on"];
function pick(rows: readonly LedgerLite[]): LedgerLite {
  const rank = (s: string) => { const i = STAGE_PREF.indexOf(s); return i < 0 ? STAGE_PREF.length : i; };
  return [...rows].sort((a, b) => Number(a.id < 0) - Number(b.id < 0) || rank(a.stage) - rank(b.stage) || a.id - b.id)[0];
}

export type MatchBy = "tag" | "own" | "switch" | "switch_in_title" | "tag_switch" | "key";
export const MATCH_JA: Record<MatchBy, string> = { tag: "前の朝の印", own: "この口の行", switch: "スイッチの行", switch_in_title: "題にスイッチ名", tag_switch: "同じスイッチの印", key: "題に鍵" };

/** 線に当たる開いた行（分かれ道の順: 前の朝の印 → この口の行 → スイッチの行 → 題にスイッチ名 → 同じスイッチの印 → 題に鍵）。無ければ null＝作る */
export function matchLedgerRow(line: Pick<MapLineLite, "id" | "kind" | "switches">, rows: readonly LedgerLite[]): { row: LedgerLite; by: MatchBy } | null {
  const k = lineKeysOf(line);
  const open = rows.filter((r) => isOpenStage(r.stage));
  const tries: Array<[MatchBy, (r: LedgerLite) => boolean]> = [
    ["tag", (r) => tagIdsOf(r.next_step).includes(k.id)],
    ["own", (r) => titleHeadOf(r.title) === titleHeadOf(`${OWN_HEAD}${k.id}`)],
    ["switch", (r) => !!r.switch_name && k.switches.includes(String(r.switch_name).trim())],
    ["switch_in_title", (r) => k.switches.some((s) => hasWord(r.title, s))],
    ["tag_switch", (r) => tagSwitchesOf(r.next_step).some((s) => k.switches.includes(s))],
    ["key", (r) => k.titleKeys.some((w) => hasWord(r.title, w))],
  ];
  for (const [by, f] of tries) { const hit = open.filter(f); if (hit.length) return { row: pick(hit), by }; }
  return null;
}

/** 印の一言（毎朝同じ文＝mergeNextStep が2度書かない・状態が変われば新しい一言） */
export function noteOfLine(l: Pick<MapLineLite, "id" | "status" | "switches">): string {
  const sw = (l.switches ?? []).slice(0, 3).join("・") || "スイッチなし";
  return `${NOTE_TAG} ${l.id}（${STATUS_JA[l.status] ?? l.status}・${sw}）: つなぐか、つながない訳を書いて閉じる（#797・晩の brain-link-map が毎晩届きを数える）`;
}
export function ownTitleOf(l: Pick<MapLineLite, "id" | "status" | "switches" | "name">): string {
  const sw = (l.switches ?? []).slice(0, 2).join("・") || "スイッチなし";
  return `${OWN_HEAD}${l.id}（${STATUS_JA[l.status] ?? l.status}・${sw}）${String(l.name ?? "").replace(/\s+/g, " ").slice(0, 50)}`;
}

/** merge＝台帳の行に一言／create＝行を作る／join＝今朝作る上位 joinRank の行に入れる（同じスイッチ・1つの根に2行を作らない） */
export type LinkPlanItem = {
  rank: number; line: MapLineLite; action: "merge" | "create" | "join";
  rowId: number | null; by: MatchBy | null; owner: string; stage: string | null; title: string; note: string; joinRank?: number;
};
/** 効きの分け: 開いた行＝connected（届いた）／unmeasured（on だが届きの印なし）／still_cut。done の行＝closed_ok／closed_but_cut（赤・つないだと閉じたのに切れたまま＝戻りも拾う）。
 *  dropped の行＝dropped（つながない訳で閉じた＝赤にしない）。線が地図から消えた＝gone */
export type EffectVerdict = "connected" | "unmeasured" | "still_cut" | "closed_but_cut" | "closed_ok" | "dropped" | "gone";
export const EFFECT_JA: Record<EffectVerdict, string> = { connected: "つないだ（届いた）", unmeasured: "on だが届きの印なし", still_cut: "切れたまま", closed_but_cut: "閉じたのに切れたまま", closed_ok: "つないで閉じた", dropped: "つながない訳で閉じた", gone: "線が地図に無い" };
export type LinkEffect = { rowId: number; lineId: string; stage: string; own: boolean; verdict: EffectVerdict; status: string | null; reach: { n: number; hit: number } | null };
export type LinkClose = { id: number; lineId: string; why: string };
export type LinkPlan = { v: string; items: LinkPlanItem[]; effects: LinkEffect[]; closes: LinkClose[]; effectNotes: Array<{ id: number; note: string }> };

/**
 * 毎朝の計画（純関数）。rows＝開いた行（題・段・持ち主・switch_name）＋印のある行（段を問わない・next_step つき）を合わせた物
 *   ownerOf＝live-owner の currentOwnerOf（作る行の持ち場の名前を今いる人に）
 */
export function planLinkMapLedger(input: { map: MapFile; rows: readonly LedgerLite[]; n?: number; ownerOf?: (owner: string) => string }): LinkPlan {
  const ownerOf = input.ownerOf ?? ((o: string) => o);
  const top = topLinesOf(input.map, input.n ?? TOP_N);
  const byId = new Map(input.rows.map((r) => [r.id, r]));
  const rows = [...byId.values()];
  // 今朝の計画の写し: 前の上位が重ねた行・作る行に印を仮に足す＝同じ朝の後の上位が同じスイッチなら同じ行に寄る（作る行は負の id）
  const local: LedgerLite[] = rows.map((r) => ({ ...r }));
  const items: LinkPlanItem[] = [];
  top.forEach((line, i) => {
    const m = matchLedgerRow(line, local);
    const note = noteOfLine(line);
    if (m && m.row.id < 0) {
      const head = items.find((x) => x.rank === -m.row.id)!;
      items.push({ rank: i + 1, line, action: "join", rowId: null, by: m.by, owner: head.owner, stage: null, title: head.title, note, joinRank: head.rank });
      m.row.next_step = `${note}／${m.row.next_step ?? ""}`;
    } else if (m) {
      items.push({ rank: i + 1, line, action: "merge", rowId: m.row.id, by: m.by, owner: m.row.owner ?? "統括役", stage: m.row.stage, title: m.row.title, note });
      m.row.next_step = `${note}／${m.row.next_step ?? ""}`;
    } else {
      const owner = ownerOf(STATION_OF_STATUS[line.status] ?? "統括役");
      const title = ownTitleOf(line);
      items.push({ rank: i + 1, line, action: "create", rowId: null, by: null, owner, stage: null, title, note });
      local.push({ id: -(i + 1), title, stage: "todo", owner, switch_name: null, next_step: note });
    }
  });
  // 効き: 印のある行（段を問わない）の線を今の地図で
  const mapById = new Map((input.map.rows ?? []).map((r) => [r.id, r]));
  const effects: LinkEffect[] = [], closes: LinkClose[] = [], effectNotes: Array<{ id: number; note: string }> = [];
  for (const r of rows) {
    const ids = tagIdsOf(r.next_step);
    const own = titleHeadOf(r.title).startsWith(OWN_HEAD.trim());
    for (const lineId of ids) {
      const l = mapById.get(lineId) ?? null;
      const open = isOpenStage(r.stage);
      const reach = l?.reach ? { n: l.reach.n, hit: l.reach.hit } : null;
      const verdict: EffectVerdict = r.stage === "dropped" ? "dropped"
        : !l ? "gone"
        : CUT_STATUS.has(l.status) ? (open ? "still_cut" : "closed_but_cut")
        : !open ? "closed_ok"
        : LIVE_STATUS.has(l.status) && (reach?.hit ?? 0) > 0 ? "connected" : "unmeasured";
      effects.push({ rowId: r.id, lineId, stage: r.stage, own, verdict, status: l?.status ?? null, reach });
      if (!open) continue;
      const rc = reach ? `届き ${reach.hit}/${reach.n}番` : "届きの数なし";
      if (verdict === "connected") {
        // この口が作った行で、印の線が全部つながった時だけ閉じる（人の行は一言だけ・閉じるのは持ち主）
        if (own && ids.every((x) => { const y = mapById.get(x); return !!y && LIVE_STATUS.has(y.status) && (y.reach?.hit ?? 0) > 0; })) {
          if (!closes.some((c) => c.id === r.id)) closes.push({ id: r.id, lineId, why: `${EFFECT_TAG} ${lineId}: 線が${STATUS_JA[l!.status] ?? l!.status}（${rc}）` });
        } else effectNotes.push({ id: r.id, note: `${EFFECT_TAG} ${lineId}: 線が${STATUS_JA[l!.status] ?? l!.status}（${rc}）→ つないだなら閉じてよい（#797）` });
      } else if (verdict === "unmeasured") effectNotes.push({ id: r.id, note: `${EFFECT_TAG} ${lineId}: 線は${STATUS_JA[l!.status] ?? l!.status}（${rc}）＝届きを数えられない → 届きの印を足すか、つないだ訳を書いて閉じる（#797）` });
      else if (verdict === "gone" && own) effectNotes.push({ id: r.id, note: `${EFFECT_TAG} ${lineId}: 線が地図に無い（地図の行が変わった）→ 閉じるか線の名前を確かめる（#797）` });
    }
  }
  return { v: LINK_MAP_LEDGER_V, items, effects, closes, effectNotes };
}

export type LinkWriteResult = { merged: number[]; created: Array<{ id: number; lineId: string }>; closed: number[]; noted: number[]; skipped: number; failed: number };

/** 書く口（--write の時だけ）: 重ねる行は next_step の頭に一言（同じ一言は書かない）・無い線は行を作る・この口の行で線が届いたら閉じる */
export async function writeLinkMapLedger(sb: SupabaseClient, plan: LinkPlan, nowMs: number = Date.now(), actor = "self-improve"): Promise<LinkWriteResult> {
  const iso = new Date(nowMs).toISOString();
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/");
  const res: LinkWriteResult = { merged: [], created: [], closed: [], noted: [], skipped: 0, failed: 0 };
  // 重ねる行の今の next_step（1行ずつ読む＝印の行の読みに無い行もある）
  const notesOf = new Map<number, string[]>();
  for (const it of plan.items) if (it.action === "merge" && it.rowId != null) notesOf.set(it.rowId, [...(notesOf.get(it.rowId) ?? []), it.note]);
  for (const e of plan.effectNotes) notesOf.set(e.id, [...(notesOf.get(e.id) ?? []), e.note]);
  const closing = new Set(plan.closes.map((c) => c.id));
  for (const [id, notes] of notesOf) {
    if (closing.has(id)) continue;
    const { data, error } = await sb.from("work_items").select("id,next_step").eq("id", id).limit(1);
    if (error || !data?.length) { res.failed++; continue; }
    let next = String((data[0] as { next_step: string | null }).next_step ?? "");
    let changed = false;
    for (const n of notes) { const m = mergeNextStep(next, n, day); if (m) { next = m; changed = true; } }
    if (!changed) { res.skipped++; continue; }
    const { error: ue } = await sb.from("work_items").update({ next_step: next, updated_at: iso }).eq("id", id);
    if (ue) { res.failed++; continue; }
    if (plan.items.some((x) => x.rowId === id)) res.merged.push(id); else res.noted.push(id);
  }
  for (const it of plan.items) {
    if (it.action !== "create") continue;
    // 同じスイッチで寄せた上位（join）の一言も、作る行の次の一手に入れる（次の朝はどの線も印で同じ行に当たる）
    const joined = plan.items.filter((x) => x.action === "join" && x.joinRank === it.rank);
    let next = `${day} ${it.note}｜${String(it.line.why ?? "").slice(0, 200)}`;
    for (const j of joined) next = mergeNextStep(next, j.note, day, 2000) ?? next;
    const ids = [it.line.id, ...joined.map((j) => j.line.id)];
    const { data, error } = await sb.from("work_items").insert({
      title: it.title, area: "連携", origin: "found_gap", requested_at: iso, stage: "todo", priority: LINK_MAP_LEDGER_PRIORITY, owner: it.owner,
      done_definition: `この線（${ids.join("・")}）が晩の brain-link-map で 生きている／一部 になり届きの番が1つ以上（この口が自動で閉じる）か、つながない訳を書いて閉じる`.slice(0, 2000),
      next_step: next.slice(0, 2000), kb_ids: [...LINK_MAP_LEDGER_KB],
    }).select("id").single();
    if (error || !data) { res.failed++; continue; }
    const id = Number((data as { id: number }).id);
    for (const lineId of ids) res.created.push({ id, lineId });
    await sb.from("work_item_events").insert({ item_id: id, to_stage: "todo", actor, kind: "assign", note: `持ち主 ${it.owner}・連携の地図の上位${[it, ...joined].map((x) => x.rank).join("・")} ${ids.join("・")}（${STATUS_JA[it.line.status] ?? it.line.status}）・#797` });
  }
  for (const c of plan.closes) {
    // 前の次の一手（印）は残す＝閉じた後も次の朝の効きの点検が読み、線が切れ直したら「閉じたのに切れたまま」で拾う
    const { data: cur, error: ce } = await sb.from("work_items").select("id,next_step").eq("id", c.id).limit(1);
    if (ce || !cur?.length) { res.failed++; continue; }
    const old = String((cur[0] as { next_step: string | null }).next_step ?? "").trim();
    const next = `${day} 点検で線が届いた（${iso.slice(0, 16)}Z）: ${c.why}${old ? `／前: ${old}` : ""}`.slice(0, 2000);
    const { error } = await sb.from("work_items").update({ stage: "done", done_at: iso, updated_at: iso, next_step: next }).eq("id", c.id);
    if (error) { res.failed++; continue; }
    res.closed.push(c.id);
    await sb.from("work_item_events").insert({ item_id: c.id, to_stage: "done", actor, kind: "stage", note: `連携の地図の効き ${c.lineId}・#797` });
  }
  return res;
}

/** 朝の1枚の行 */
export function linkMapLedgerLines(plan: LinkPlan, res: LinkWriteResult | null, mapAt: string | null): string[] {
  const at = mapAt ? new Date(Date.parse(mapAt) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "—";
  const out = [`### 芯: 連携の地図の上位${plan.items.length || TOP_N}の台帳（#797・地図 ${at}・線ごとに持ち主の行・つないだ線の効きを次の朝に数える）`];
  if (!plan.items.length) out.push("- 上位: つながっていない線なし");
  const createdOf = (lineId: string) => res?.created.find((x) => x.lineId === lineId)?.id ?? null;
  for (const it of plan.items) {
    const sw = (it.line.switches ?? []).slice(0, 2).join("・") || "スイッチなし";
    const row = it.action === "merge" ? `#${it.rowId} ${it.owner}（${it.stage}・${MATCH_JA[it.by!]}${res ? (res.merged.includes(it.rowId!) ? "・一言を足した" : "・一言はもうある") : ""}）`
      : it.action === "join" ? `上位${it.joinRank} と同じ行（${MATCH_JA[it.by!]}）${res ? (createdOf(it.line.id) != null ? ` #${createdOf(it.line.id)}` : "・🔴 行を作れなかった") : "（--write で書く）"}`
      : res ? (createdOf(it.line.id) != null ? `行を作った #${createdOf(it.line.id)} ${it.owner}` : "🔴 行を作れなかった") : `行を作る ${it.owner}（--write で書く）`;
    out.push(`- 上位${it.rank} ${it.line.id}（${STATUS_JA[it.line.status] ?? it.line.status}・${sw}）→ ${row}`);
  }
  const c = (v: EffectVerdict) => plan.effects.filter((e) => e.verdict === v);
  if (plan.effects.length) {
    const bad = c("closed_but_cut");
    out.push(`- 効き（印のある行の線 ${plan.effects.length}）: ${EFFECT_JA.connected} ${c("connected").length}（閉じる ${plan.closes.length}${res ? `・閉じた ${res.closed.length}` : ""}）・${EFFECT_JA.closed_ok} ${c("closed_ok").length}・${EFFECT_JA.dropped} ${c("dropped").length}・${EFFECT_JA.unmeasured} ${c("unmeasured").length}・${EFFECT_JA.still_cut} ${c("still_cut").length}・${EFFECT_JA.gone} ${c("gone").length}`
      + (bad.length ? `・🔴 ${EFFECT_JA.closed_but_cut} ${bad.length}（${bad.slice(0, 5).map((e) => `#${e.rowId} ${e.lineId}`).join("・")}）` : ""));
  } else out.push("- 効き: 印のある行はまだ無い（明日の朝から数える）");
  if (res?.failed) out.push(`- 🔴 台帳に書けなかった ${res.failed}件`);
  return out;
}

/** quality_daily の芯の行: core:link_map_top_owned（上位のうち持ち主つきの行がある本数／上位の本数）・core:link_map_closed_but_cut（閉じたのに切れたまま／印のある線） */
export function linkMapCoreRows(plan: LinkPlan, res: LinkWriteResult | null): Array<{ metric: string; value: number | null; n: number | null }> {
  const owned = plan.items.filter((it) => it.action === "merge" || (res != null && res.created.some((x) => x.lineId === it.line.id))).length;
  return [
    { metric: "core:link_map_top_owned", value: owned, n: plan.items.length },
    { metric: "core:link_map_closed_but_cut", value: plan.effects.filter((e) => e.verdict === "closed_but_cut").length, n: plan.effects.length },
  ];
}
