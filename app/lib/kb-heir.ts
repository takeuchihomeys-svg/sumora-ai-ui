// app/lib/kb-heir.ts — 決めの id を読む時に、退役した行の今の後継ぎへも読み替える（純関数・DB なし・LLM なし・費用 0）
//
// 2027-01-02 作業員W1（台帳 #2235・統括役 01/02 16時台の頼み 3「見張りを1本増やすより、読む時に先の行へ引き継ぐ方を先に。考えの kb_ids も同じ形
//   （読む時に今の行の id に読み替え・元の id は残す）にできるなら、それで。切れた先が無い物だけを数に出す」）。
//   訳: 決めをまとめ直す（古い行を退役して新しい行へ・superseded_by）と、考え（takeuchi_thoughts）の根拠の決め（kb_ids）が古い id のまま残り、
//   新しい決めの id から考えへ渡る道が切れる。渡る道は3つ:
//     外れを考えに結ぶ（second-takeuchi-records の missThoughtLinkOf の「決めの id8 → その決めを根拠に持つ考え」）・
//     試験の問題と考えを結ぶ（scripts/lib/thought-problem-seeds の planExamThoughtRows・thoughtOfDecision）。
//   本番（01/02 17時）: 考え 46本の参照 143本のうち 3本が退役した行（3本とも後継ぎあり・1段）・見張りなし。同じ形の直しは状況の表の札（統括役 #2304 inheritSituations）。
// 理解の書面:
//   ①形＝合流（古い id と新しい id のどちらで引いても同じ考えに着く）。順に行う手ではない
//   ②前提＝入口は考えの kb_ids（uuid）と設計知見の id・is_current・superseded_by。出口は読み替えた kb_ids（元の id は元の並びで前に・後継ぎは後ろに）と
//     数（参照・退役・読み替え・切れた・読めない）。例外＝輪（a→b→a）・後継ぎも退役（何段もたどる・上限 KB_HEIR_MAX_HOPS）・後継ぎの無い退役（切れた）・
//     表に無い id（読めない＝そのまま・切れたに数えない）・8字などの uuid でない id（そのまま・数えない）・今の行（そのまま）・退いた考え（数えない）
//   ③入れ物＝kb_ids の配列のまま（列は増やさない・表には書かない＝考えの新しい版を書く所は元の kb_ids を使う。読み替えるのは結ぶ所だけ）
//   ④統括役の言葉の言い直し: 「考えの根拠の決めが退役していたら、読む所で今の決めの id も持たせる。元の id は消さない。後継ぎの無い退役（切れた）だけを数える」

/** 決めの行の系譜（system_design_thinking の id・is_current・superseded_by だけ） */
export type KbLineRow = { id: string; is_current: boolean; superseded_by?: string | null };
/** たどる段の上限（輪は見た id で止まる・本番は 01/02 で全部1段） */
export const KB_HEIR_MAX_HOPS = 8;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 表で読める決めの id（uuid の形）か。8字の id8 などは読めない（そのまま残す） */
export const isKbUuid = (x: unknown): x is string => typeof x === "string" && UUID_RE.test(x.trim());
const norm = (x: string) => x.trim().toLowerCase();

/** 系譜の表（id は小文字で引く） */
export function kbLineMapOf(rows: ReadonlyArray<KbLineRow>): Map<string, KbLineRow> {
  const by = new Map<string, KbLineRow>();
  for (const r of rows) if (r && isKbUuid(r.id)) by.set(norm(r.id), r);
  return by;
}

/** その id の今の状態: current＝今の行／inherited＝退役して今の後継ぎがある／broken＝退役して後継ぎが無い（切れた・輪・上限・先が表に無い）／unknown＝表に無い */
export type KbHeirState = "current" | "inherited" | "broken" | "unknown";
export function kbHeirOf(id: string, by: ReadonlyMap<string, KbLineRow>, maxHops = KB_HEIR_MAX_HOPS): { state: KbHeirState; heir: string | null; hops: number } {
  const k = norm(String(id ?? ""));
  let r = by.get(k);
  if (!r) return { state: "unknown", heir: null, hops: 0 };
  if (r.is_current) return { state: "current", heir: k, hops: 0 };
  const seen = new Set<string>([k]);
  for (let hop = 1; hop <= maxHops; hop++) {
    const to = norm(String(r.superseded_by ?? ""));
    if (!to || seen.has(to)) break;
    seen.add(to);
    const n = by.get(to);
    if (!n) break;
    if (n.is_current) return { state: "inherited", heir: to, hops: hop };
    r = n;
  }
  return { state: "broken", heir: null, hops: 0 };
}

/** まだ読んでいない後継ぎの id（退役した行の superseded_by のうち表に無い物・uuid だけ）＝次の段で読む物 */
export function kbLineNext(by: ReadonlyMap<string, KbLineRow>): string[] {
  const out = new Set<string>();
  for (const r of by.values()) {
    if (r.is_current) continue;
    const to = norm(String(r.superseded_by ?? ""));
    if (isKbUuid(to) && !by.has(to)) out.add(to);
  }
  return [...out];
}

export type KbIdsHeir = { ids: string[]; added: string[]; broken: string[]; unknown: string[]; retired: number };
/** kb_ids の読み替え: 元の id（元の並び・そのままの字）＋退役した id の今の後継ぎ（まだ無い物だけ後ろに足す）。切れた・読めない id も元のまま残す */
export function inheritKbIds(ids: ReadonlyArray<string> | null | undefined, by: ReadonlyMap<string, KbLineRow>): KbIdsHeir {
  const src = (ids ?? []).map((x) => String(x ?? "")).filter((x) => x.trim() !== "");
  const have = new Set(src.map(norm));
  const out: KbIdsHeir = { ids: [...src], added: [], broken: [], unknown: [], retired: 0 };
  for (const x of src) {
    if (!isKbUuid(x)) continue;
    const h = kbHeirOf(x, by);
    if (h.state === "unknown") { out.unknown.push(x); continue; }
    if (h.state === "current") continue;
    out.retired++;
    if (h.state === "broken" || !h.heir) { out.broken.push(x); continue; }
    if (!have.has(h.heir)) { have.add(h.heir); out.ids.push(h.heir); out.added.push(h.heir); }
  }
  return out;
}

/** 考えの根拠の決めの数（退いた考えは数えない） */
export type ThoughtKbHeirStat = {
  /** 数えた考え（退いていない物） */
  thoughts: number;
  /** 根拠の決めの参照（uuid の形の物） */
  refs: number;
  /** そのうち退役した行 */
  retired: number;
  /** 退役のうち今の後継ぎへ読み替えた参照 */
  inherited: number;
  /** 退役のうち後継ぎが無い参照（切れた＝考えの id と決めの id8） */
  broken: Array<{ thought: string; kb8: string }>;
  /** 表に無い参照（読めない） */
  unknown: number;
};
const thoughtRetired = (t: { status?: unknown; retired_by?: unknown }) => t.status === "retired" || (t.retired_by != null && String(t.retired_by) !== "");

/**
 * 考えの列の kb_ids を読み替えた写しを返す（元の行は変えない）。退いた考え（status retired・retired_by あり）も読み替えるが数には入れない。
 *   呼ぶ所: 結ぶ所だけ（外れ→考え・試験の問題→考え）。考えの新しい版を書く所には渡さない（表に後継ぎの id を書かない）
 */
export function inheritThoughtKbIds<T extends { id: string; kb_ids?: ReadonlyArray<string> | null }>(rows: ReadonlyArray<T>, by: ReadonlyMap<string, KbLineRow>): { rows: T[]; stat: ThoughtKbHeirStat } {
  const stat: ThoughtKbHeirStat = { thoughts: 0, refs: 0, retired: 0, inherited: 0, broken: [], unknown: 0 };
  const out = rows.map((t) => {
    const h = inheritKbIds(t.kb_ids, by);
    if (!thoughtRetired(t as unknown as { status?: unknown; retired_by?: unknown })) {
      stat.thoughts++;
      stat.refs += (t.kb_ids ?? []).filter(isKbUuid).length;
      stat.retired += h.retired;
      stat.inherited += h.retired - h.broken.length;
      stat.unknown += h.unknown.length;
      for (const b of h.broken) stat.broken.push({ thought: t.id, kb8: norm(b).slice(0, 8) });
    }
    return h.added.length ? ({ ...t, kb_ids: h.ids } as T) : t;
  });
  return { rows: out, stat };
}

/** 数の1行（切れた物だけを数に出す・0 の日も出す）。読めなかった時は元の id のまま結んだと書く */
export function thoughtKbHeirLine(s: ThoughtKbHeirStat | null, error?: string | null): string {
  const head = "考えの根拠の決め（kb_ids・#2235）";
  if (!s) return `${head}: 読めなかった（${String(error ?? "訳なし").slice(0, 120)}）＝読み替えずに元の id で結んだ`;
  const broken = s.broken.length ? `（${s.broken.slice(0, 6).map((b) => `${b.thought}→${b.kb8}`).join("・")}${s.broken.length > 6 ? "…" : ""}＝決めの後継ぎを kb-retire の --by で付けるか、考えの根拠を今の決めに直す）` : "";
  return `${head}: 考え ${s.thoughts}本・参照 ${s.refs}・退役 ${s.retired}（今の後継ぎへ読み替え ${s.inherited}・切れた ${s.broken.length}${broken}）${s.unknown ? `・表に無い ${s.unknown}` : ""}`;
}
