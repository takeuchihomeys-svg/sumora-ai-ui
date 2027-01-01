// scripts/lib/importance-floor.ts — 重要度の床: 竹内さんが答えたのに本番に届いていない行を、点の足し算でなく床で柱の列の前に置く（台帳 #2242・KB 47a264e1）。LLM 0・DB 0・純関数
//
// 竹内さん 01/01 20時台「抜けてしまうのってさ、重要度がめっちゃ低いからが原因になっちゃうから。ここで直したとしてもさ、また抜けてしまう可能性あるんじゃないかな。
//   そういった部分でさ、めっちゃ重要なところちゃんと分かるようにせなあかへんし、ブレインの部分もちゃんとせなあかへんわけ。」
// 12/26 17時台にも同じ形（「設計知見にわたしても優先順位ひくいとやらないという場合ある」KB 931ffc7f・#1881 ①）で、決めの重さを並べの点に足した（scripts/lib/pillar-rank.ts）。
//   それでも沈み直した訳（01/01 の本番の台帳）:
//   ①点の足し算: 開いた 964本のうち「重要の印」（竹内さんの頼み 242・P1 の決めにつながる 451）が 506本＝半分が重要で何も分けられない。印の行の 299本が柱の 21番目より後ろ
//   ②前に出すのが人の手: 点の高い物は「前に出す候補」に出るだけで、手の帯（0〜99）へ上げるのは統括役（人の手のつなぎ目）
//   ③竹内さんの答えが印に無い: 竹内さんが 12/28 に答えた #996 は並び 135・12/27 に答えた #666 は 280・#77 は 179 で 33日動かない。
//     01/01 の数え: 45日で答えの付いた問いの source_ref が指す開いた行 56本（柱の子 50・その下 4・柱の外 2）・柱の子の動かせる行 38本が 7本の柱に散る
// 理解の書面（私の要約）:
//   ①形: 分かれ道（竹内さんの答えが指す行か）→ 指す行は柱の列の床の帯へ → 柱の「次」に合流。
//     柱の今（作り中の行・作り中の孫を持つ子・試験中の今）は床の前に残す＝作業員を途中で回さない（8a553342）。床は「今の次」で、今を追い越さない
//   ②前提: 床の印は強い印だけ（少数にする）＝竹内さんが答えた問い（owner_questions の status≠open・45日）が source_ref で名指しした開いた行。
//     竹内さんの頼み・P1 の決めにつながるだけの行は床にしない（多すぎて床の意味が無くなる・点の足し算は今まで通り pillar-rank）。
//     「並べ: 後でよい（理由）」を書いた行は手で後ろにした物＝床にしない。柱の子の下（孫）と柱の外の行は動かさず、点検で名前を出す（柱へつなぐのは人の手）
//   ③入れ物: pillar_order の床の帯 FLOOR_TOP〜FLOOR_TOP+FLOOR_SIZE-1（今使っている -3〜0・手の帯 1〜99・自動の帯 100〜より前）。
//     柱の今はその前（FLOOR_TOP より小さい数）。帯の中は今の並びの順（手で前に置いた物を崩さない・新しく入る物は帯の後ろ）→答えの古い順。柱の今は「済みでない子のうち並びが一番前」（must-do-pillars.ts currentKid）なので、この数の並びで表せる
//   ④言い直し: 「竹内さんが答えた物は、並べの点がどうであっても今やっている物のすぐ後ろに置き、その列が3日動かなければ赤にする。直した後も同じ形で沈まないよう、付け方そのものを床にする」
//
// 2つ目の組＝作って止まった行（台帳 #2246・KB d9a37376）:
//   竹内さん 01/01 22時前「これちゃんと連携させたらさ、ちゃんとそれできるようにしとかならへんで。それを忘れて放棄とか今までしてたことあったけど、
//     ちゃんと土台とか強化した部分をフル活用できるように、ちゃんと重要として考えとかなあかへんね。」
//   実例: BRAIN_PRIORITY_KB_SITUATION は 12/23 に作ったまま段の表に行が無く、状況の表 738件が一度もブレインに届いていない（#2243）。#2030 は残り1手で止まった。
//   01/01 22:04 の本番: built_off 222行・コミットあり 72・3日以上動かない 31（柱1 7・柱3 9・柱4 1・柱5 5・柱6 1・柱8 6・柱9 2）
//   理解の書面（私の要約）:
//   ①形: 分かれ道（作ったまま off の行が動いているか）→ 3日動かない行は床の帯へ → 柱の次に合流。今は追い越さない・竹内さんが答えた行の後ろ
//   ②前提: 強い印だけ＝段が built_off（作り終えて off）でコミットがある行（作った証拠がある）。コミットの無い built_off は数えない（作った証拠が無い）。
//     試験中・試験の通過（passed）は動かさない（MOVABLE の外・係が進める）。「並べ: 後でよい」は床にしない。竹内さんが答えた行と重なれば答えの組だけ
//   ③入れ物: 同じ床の帯（答えた行 → 作って止まった行の順）・流れの点検 important_sunk の同じ行に数と沈みを出す
//   ④言い直し: 「作った物・つないだ物は本番で使われて効くまで追う。忘れて沈まないよう、作って止まった物も重要の印で今のすぐ後ろへ出し、床の先頭が止まれば赤にする」
export const FLOOR_TOP = -40;
export const FLOOR_SIZE = 30;
export const FLOOR_IDLE_DAYS = 3;
export const FLOOR_ANSWER_DAYS = 45;
/** 作って止まった行が床に入る日数（作り終えて off のまま進みが無い日数） */
export const BUILT_IDLE_DAYS = 3;
/** 作って止まった行が柱の床の先頭で赤になる日数＝床に入ってから3日（入る日数＋3） */
export const BUILT_HEAD_IDLE_DAYS = BUILT_IDLE_DAYS + 3;
export const PILLAR_PREFIX = "【絶対・柱";
const LATER = /並べ[:：]\s*後でよい/;
const OPEN = new Set(["todo", "waiting_owner", "built_off", "building", "testing", "passed", "blocked"]);
const MOVABLE = new Set(["todo", "waiting_owner", "built_off"]);
const ACTIVE = new Set(["building", "testing"]);
const DAY = 86_400_000;

export type AnsweredQ = { id: string; answered_at: string | null; source_ref: string | null };
export type FloorRow = { id: number; parent_id: number | null; pillar_order: number | null; stage: string; title?: string | null; owner?: string | null; progress_at?: string | null; updated_at?: string | null; next_step?: string | null; commits?: ReadonlyArray<string> | null };
/** place: 柱の子（床に置ける）／柱の子の下（via＝柱の子）／柱の外（親をたどっても柱に着かない・親なしも）
 *  source: 無し・"answer"＝竹内さんが答えた問いが指す行（qid・answeredAt あり）／"built"＝作って止まった行（qid・answeredAt は null・commits＝コミットの数） */
export type FloorHit = { id: number; place: "kid" | "deeper" | "off_pillar"; pillar: number | null; via: number | null; qid: string | null; answeredAt: string | null; stage: string; owner: string | null; order: number | null; idleDays: number | null; inBand: boolean; later: boolean; source?: "answer" | "built"; commits?: number };
/** kind: floor＝床の行を床の帯へ／guard＝柱の今を床の前へ（今を追い越させない）。source・idleDays・commits は台帳の1行の文のため */
export type FloorMove = { id: number; pillar: number; from: number | null; to: number; kind: "floor" | "guard"; qid: string | null; enterBand: boolean; source?: "answer" | "built"; idleDays?: number | null; commits?: number };
const isBuilt = (h: { source?: "answer" | "built" }) => h.source === "built";

/** 問いの source_ref が名指しする台帳の行の番号（「#2236 …」の形・重ねない） */
export function refIdsOf(ref: string | null | undefined): number[] {
  const out: number[] = [];
  for (const m of String(ref ?? "").matchAll(/#(\d{2,5})(?!\d)/g)) { const n = Number(m[1]); if (!out.includes(n)) out.push(n); }
  return out;
}
export const inFloorBand = (o: number | null | undefined) => o != null && o >= FLOOR_TOP && o < FLOOR_TOP + FLOOR_SIZE;
const isPillar = (r: FloorRow | undefined) => !!r && String(r.title ?? "").startsWith(PILLAR_PREFIX) && r.stage !== "dropped";
const ord = (o: number | null | undefined) => o ?? Number.POSITIVE_INFINITY;

/** 行から親をたどって柱に着くか: { pillar, via＝柱のすぐ下の行 }・着かなければ null（深さ 8 まで・輪は止める） */
export function pillarOf(id: number, byId: ReadonlyMap<number, FloorRow>): { pillar: number; via: number } | null {
  let cur = id;
  const seen = new Set<number>();
  for (let d = 0; d < 8; d++) {
    if (seen.has(cur)) return null;
    seen.add(cur);
    const p = byId.get(cur)?.parent_id;
    if (p == null) return null;
    if (isPillar(byId.get(p))) return { pillar: p, via: cur };
    cur = p;
  }
  return null;
}

/** 床の行: 45日以内に答えの付いた問いが名指しした開いた行（柱の行そのものは除く）。同じ行を複数の問いが指す時は一番新しい答え */
export function floorHits(answers: ReadonlyArray<AnsweredQ>, rows: ReadonlyArray<FloorRow>, nowMs: number): FloorHit[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  const best = new Map<number, { qid: string; at: string }>();
  for (const q of answers) {
    if (!q.answered_at || nowMs - Date.parse(q.answered_at) > FLOOR_ANSWER_DAYS * DAY) continue;
    for (const id of refIdsOf(q.source_ref)) {
      const cur = best.get(id);
      if (!cur || Date.parse(q.answered_at) > Date.parse(cur.at)) best.set(id, { qid: q.id.slice(0, 8), at: q.answered_at });
    }
  }
  const out: FloorHit[] = [];
  for (const [id, a] of best) {
    const r = byId.get(id);
    if (!r || !OPEN.has(r.stage) || isPillar(r)) continue;
    const path = pillarOf(id, byId);
    const place: FloorHit["place"] = !path ? "off_pillar" : path.via === id ? "kid" : "deeper";
    const moved = r.progress_at ?? r.updated_at ?? null;
    // 動いた時刻が答えより前なら、答えの時から数える（答えの後に動いていない日数）
    const from = moved ? Math.max(Date.parse(moved), Date.parse(a.at)) : Date.parse(a.at);
    out.push({ id, place, pillar: path?.pillar ?? null, via: place === "deeper" ? path!.via : null, qid: a.qid, answeredAt: a.at, stage: r.stage, owner: r.owner ?? null, order: r.pillar_order, idleDays: Number.isFinite(from) ? Math.floor((nowMs - from) / DAY) : null, inBand: inFloorBand(r.pillar_order), later: LATER.test(r.next_step ?? ""), source: "answer" });
  }
  return out.sort((x, y) => (x.pillar ?? 1e9) - (y.pillar ?? 1e9) || atMs(x) - atMs(y) || x.id - y.id);
}
const atMs = (h: FloorHit) => (h.answeredAt ? Date.parse(h.answeredAt) : 0);

/** 作って止まった行（#2246・KB d9a37376）: 段が built_off でコミットがあり、進み（progress_at、無ければ updated_at）から BUILT_IDLE_DAYS 日以上動かない行。
 *  柱の行そのもの・skip（竹内さんが答えた行＝答えの組が先）は除く。並べは柱→今の並び→番号 */
export function builtHits(rows: ReadonlyArray<FloorRow>, nowMs: number, skip: ReadonlySet<number> = new Set()): FloorHit[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  const out: FloorHit[] = [];
  for (const r of rows) {
    if (r.stage !== "built_off" || skip.has(r.id) || isPillar(r)) continue;
    const commits = (r.commits ?? []).filter((c) => String(c ?? "").trim()).length;
    if (!commits) continue;
    const moved = Date.parse(String(r.progress_at ?? r.updated_at ?? ""));
    if (!Number.isFinite(moved)) continue;
    const idle = Math.floor((nowMs - moved) / DAY);
    if (idle < BUILT_IDLE_DAYS) continue;
    const path = pillarOf(r.id, byId);
    const place: FloorHit["place"] = !path ? "off_pillar" : path.via === r.id ? "kid" : "deeper";
    out.push({ id: r.id, place, pillar: path?.pillar ?? null, via: place === "deeper" ? path!.via : null, qid: null, answeredAt: null, stage: r.stage, owner: r.owner ?? null, order: r.pillar_order, idleDays: idle, inBand: inFloorBand(r.pillar_order), later: LATER.test(r.next_step ?? ""), source: "built", commits });
  }
  return out.sort((x, y) => (x.pillar ?? 1e9) - (y.pillar ?? 1e9) || ord(x.order) - ord(y.order) || x.id - y.id);
}

/** 床の行の全部: 竹内さんが答えた行（先）＋作って止まった行（答えた行と重なる物は答えの組だけ） */
export function importanceHits(answers: ReadonlyArray<AnsweredQ>, rows: ReadonlyArray<FloorRow>, nowMs: number): FloorHit[] {
  const a = floorHits(answers, rows, nowMs);
  return [...a, ...builtHits(rows, nowMs, new Set(a.map((h) => h.id)))];
}

/** 床に置く行（柱の子・動かせる段・「後でよい」でない） */
const floorable = (h: FloorHit) => h.place === "kid" && MOVABLE.has(h.stage) && !h.later;

/** 柱の今（床の前に残す行）: 柱の子のうち、作り中／作り中の孫を持つ／（床を入れる前の）柱の今で試験中。並びの順 */
export function pillarGuards(pillar: number, rows: ReadonlyArray<FloorRow>, byId: ReadonlyMap<number, FloorRow>): FloorRow[] {
  const kids = rows.filter((r) => r.parent_id === pillar && OPEN.has(r.stage) && !isPillar(r));
  const keep = new Set<number>();
  for (const r of rows) {
    if (r.stage !== "building") continue;
    const p = pillarOf(r.id, byId);
    if (p && p.pillar === pillar) keep.add(p.via);
  }
  const now = [...kids].sort((a, b) => ord(a.pillar_order) - ord(b.pillar_order) || a.id - b.id)[0];
  if (now && ACTIVE.has(now.stage)) keep.add(now.id);
  return kids.filter((k) => keep.has(k.id)).sort((a, b) => ord(a.pillar_order) - ord(b.pillar_order) || a.id - b.id);
}

/** 床の並べ: 床の行がある柱ごとに、柱の今を FLOOR_TOP の前へ・床の行を FLOOR_TOP から（竹内さんが答えた行 → 作って止まった行・組の中は今の並びの順・同じ並びは答えの古い順）。
 *  帯からあふれた物は帯の最後（点検で見える） */
export function floorMoves(hits: ReadonlyArray<FloorHit>, rows: ReadonlyArray<FloorRow>): FloorMove[] {
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  const out: FloorMove[] = [];
  const pillars = [...new Set(hits.filter(floorable).map((h) => h.pillar!))];
  for (const p of pillars) {
    // 組の中は今の並びの順を崩さない（手の帯で統括役が前に置いた物は前・自動の帯は点の順・帯の中の物は帯の順）。同じ並びは答えの古い順
    const floor = hits.filter((h) => h.pillar === p && floorable(h)).sort((a, b) => Number(isBuilt(a)) - Number(isBuilt(b)) || ord(a.order) - ord(b.order) || atMs(a) - atMs(b) || a.id - b.id);
    const floorIds = new Set(floor.map((h) => h.id));
    const guards = pillarGuards(p, rows, byId).filter((g) => !floorIds.has(g.id));
    guards.forEach((g, j) => {
      const to = FLOOR_TOP - guards.length + j;
      // もう床の前にいる今は動かさない（手で -41 より前に置いた物を崩さない）
      if (g.pillar_order != null && g.pillar_order < FLOOR_TOP) return;
      out.push({ id: g.id, pillar: p, from: g.pillar_order, to, kind: "guard", qid: null, enterBand: false });
    });
    floor.forEach((h, i) => {
      const to = FLOOR_TOP + Math.min(i, FLOOR_SIZE - 1);
      if (h.order !== to) out.push({ id: h.id, pillar: p, from: h.order, to, kind: "floor", qid: h.qid, enterBand: !h.inBand, source: h.source ?? "answer", idleDays: h.idleDays, ...(isBuilt(h) ? { commits: h.commits ?? 0 } : {}) });
    });
  }
  return out;
}

/** 床の帯に入った時だけ行の next_step に足す1行（帯の中の並び替えでは足さない） */
export function floorLedgerLine(m: FloorMove, atJst: string): string {
  if (isBuilt(m)) return `[${atJst} 並べの床] 作ったまま off で ${m.idleDays ?? "?"}日動かない行（コミット ${m.commits ?? "?"}）＝柱 #${m.pillar} の床の帯へ（並び ${m.from ?? "なし"} → ${m.to}・柱の今と竹内さんが答えた行の後ろ）。本番で使われて効くまで前に置く（KB d9a37376）`;
  return `[${atJst} 並べの床] 竹内さんが答えた問い ${m.qid ?? "?"} が指す行＝柱 #${m.pillar} の床の帯へ（並び ${m.from ?? "なし"} → ${m.to}・柱の今のすぐ後ろ）。答えを本番に届けるまで前に置く（KB 47a264e1）`;
}

export type FloorVerdict = { state: "ok" | "bad" | "unknown"; why: string; sunk: FloorHit[] };
/** 沈み: ①床に置ける行が帯の外（並べが回っていない）②柱の子の下・柱の外（床に置けない＝柱へつなぐ）③答えが来たのに竹内さん待ち
 *  ④柱ごとの床の先頭が動かない（列が進んでいない）＝答えた行は答えの後 FLOOR_IDLE_DAYS 日・作って止まった行は BUILT_HEAD_IDLE_DAYS 日（床に入って3日）。
 *  「並べ: 後でよい」は沈みに数えない */
export function floorVerdict(hits: ReadonlyArray<FloorHit> | null | undefined): FloorVerdict {
  if (hits == null) return { state: "unknown", why: "竹内さんへの問いか台帳を読めなかった", sunk: [] };
  const live = hits.filter((h) => !h.later);
  const built = live.filter(isBuilt);
  const ans = live.filter((h) => !isBuilt(h));
  const builtPart = built.length ? `・作って止まった行 ${built.length}本（作ったまま off・コミットあり・${BUILT_IDLE_DAYS}日以上動かない・柱の子 ${built.filter((h) => h.place === "kid").length}）` : "";
  if (!live.length) return { state: "ok", why: "竹内さんが答えた問いが指す開いた行も、作って止まった行も無い", sunk: [] };
  const heads = new Set<number>();
  for (const p of new Set(live.filter(floorable).map((h) => h.pillar!))) {
    // 先頭は床の並べ（floorMoves）と同じ順＝答えた行 → 作って止まった行・組の中は並びの順
    const head = live.filter((h) => h.pillar === p && floorable(h)).sort((a, b) => Number(isBuilt(a)) - Number(isBuilt(b)) || ord(a.order) - ord(b.order) || atMs(a) - atMs(b) || a.id - b.id)[0];
    if (head) heads.add(head.id);
  }
  const why = (h: FloorHit): string | null => {
    if (h.stage === "waiting_owner") return "答えが来たのに竹内さん待ち";
    if (h.place === "deeper") return `柱の子 #${h.via} の下＝床に置けない`;
    if (h.place === "off_pillar") return "柱の外＝並べの外";
    if (floorable(h) && !h.inBand) return `並び ${h.order ?? "なし"}＝床の帯の外`;
    const limit = isBuilt(h) ? BUILT_HEAD_IDLE_DAYS : FLOOR_IDLE_DAYS;
    if (heads.has(h.id) && h.idleDays != null && h.idleDays >= limit) return `柱の床の先頭が ${h.idleDays}日動かない`;
    return null;
  };
  const sunk = live.filter((h) => why(h));
  const kids = ans.filter((h) => h.place === "kid").length;
  const base = `竹内さんが答えた問いが指す開いた行 ${ans.length}本（柱の子 ${kids}・柱の子の下 ${ans.filter((h) => h.place === "deeper").length}・柱の外 ${ans.filter((h) => h.place === "off_pillar").length}）${builtPart}`;
  if (!sunk.length) return { state: "ok", why: `${base}は、どれも床の帯か柱の今で、柱ごとの床の先頭が動いている（答えた行 ${FLOOR_IDLE_DAYS}日・作って止まった行 ${BUILT_HEAD_IDLE_DAYS}日以内）`, sunk: [] };
  const rank = (h: FloorHit) => (h.stage === "waiting_owner" ? 0 : h.place !== "kid" ? 1 : !h.inBand ? 2 : 3);
  const worst = [...sunk].sort((a, b) => rank(a) - rank(b) || Number(isBuilt(a)) - Number(isBuilt(b)) || (b.idleDays ?? 0) - (a.idleDays ?? 0)).slice(0, 6);
  const one = (h: FloorHit) => isBuilt(h)
    ? `#${h.id}（${h.stage}・${h.owner ?? "持ち主なし"}・作って ${h.idleDays ?? "?"}日動かない・${why(h)}）`
    : `#${h.id}（${h.stage}・${h.owner ?? "持ち主なし"}・答え ${h.qid} から ${h.idleDays ?? "?"}日・${why(h)}）`;
  return { state: "bad", why: `${base}のうち沈み ${sunk.length}本: ${worst.map(one).join("・")}${sunk.length > worst.length ? ` ほか ${sunk.length - worst.length}本` : ""}`, sunk };
}
