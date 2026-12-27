// app/lib/route-station-misread.ts — 申込までの地図の「今どこ」の読み違いを、決まった線で番ごとに見つける（純関数・DB/LLM なし）
//
// 2026-11-23 作業員A（竹内さん 11/23・P0・台帳 #657「地図の部分もちゃんとするのといまどこなのか現状把握して申込までの地図進めれるように」）:
//   地図が読んだ駅（R の audit-route-progress-takeuchi の node）を、竹内さん本人がそれまでに送った物（AIX の種類）と内覧の日で確かめる。
//   読み違いが多い駅ほどブレインの長期の思考（道筋・KB 2d1c4c74）が外れる。型ごとに毎朝数える（route:station_misread:<型>）。
// 型（決まった線・作らない側に倒す）:
//   after_estimate … 竹内さんが前の番で御見積書を送った（aix:estimate_sheet）のに、駅が見積より前（ピックアップ・提案・気に入った）
//   after_meeting_place … 待ち合わせ場所を送った（aix:meeting_place）のに、駅が内覧予定より前
//   after_viewing_invite … 内覧調整を送った（aix:viewing_invite）のに、駅が内覧調整より前（条件ヒアリング・ピックアップ・提案）
//   viewing_passed … 駅が内覧予定のまま、内覧の日（detail の M/D）が番の日より前
//   ・分かれ道が開いている番・お客様が条件を言い直した番（rt=condition_feedback・other_property）は戻りが正しいので数えない
//   ・前の番から30日より後の送付は数えない（話が切れて探し直しの事がある）
/** sentBefore: 番の前の30日に送った AIX の種類 → 一番新しい時刻（audit-route-progress の json・2026-11-23）。ある時はこれを「前の送付」として読む（無い時は前の番の act だけ） */
export type MisreadRow = { conv: string; at: string; node: string | null; branch: string | null; act: string; rt?: string | null; detail?: string | null; sentBefore?: Record<string, string> | null };
export type MisreadKind = "after_estimate" | "after_meeting_place" | "after_viewing_invite" | "viewing_passed";
export const MISREAD_JA: Record<MisreadKind, string> = {
  after_estimate: "御見積書を送った後なのに見積より前の駅",
  after_meeting_place: "待ち合わせ場所を送った後なのに内覧予定より前の駅",
  after_viewing_invite: "内覧調整を送った後なのに内覧調整より前の駅",
  viewing_passed: "内覧の日が過ぎたのに内覧予定のまま",
};
const ORDER = ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep", "applying"];
const idx = (n: string | null | undefined) => (n ? ORDER.indexOf(n) : -1);
const SENT_FLOOR: Record<string, { kind: MisreadKind; floor: string }> = {
  estimate_sheet: { kind: "after_estimate", floor: "estimate" },
  meeting_place: { kind: "after_meeting_place", floor: "viewing_scheduled" },
  viewing_invite: { kind: "after_viewing_invite", floor: "viewing_arrange" },
};
const BACK_OK_RT = new Set(["condition_feedback", "other_property"]);
const WINDOW_MS = 30 * 864e5;

function viewingPassed(r: MisreadRow): boolean {
  const m = String(r.detail ?? "").match(/(\d{1,2})\/(\d{1,2})/);
  const t = Date.parse(r.at);
  if (!m || !Number.isFinite(t)) return false;
  const j = new Date(t + 9 * 3600e3);
  const y = j.getUTCFullYear(), mo = Number(m[1]), d = Number(m[2]);
  const yy = mo > j.getUTCMonth() + 1 + 6 ? y - 1 : y; // 1月の番で12月の内覧
  return Date.UTC(yy, mo - 1, d) < Date.UTC(y, j.getUTCMonth(), j.getUTCDate());
}

/** 番ごとの読み違い（会話ごとに時刻の順で前の番の送付を覚える） */
export function stationMisreadsOf(rows: ReadonlyArray<MisreadRow>): Array<{ conv: string; at: string; node: string | null; kind: MisreadKind }> {
  const out: Array<{ conv: string; at: string; node: string | null; kind: MisreadKind }> = [];
  const byConv = new Map<string, MisreadRow[]>();
  for (const r of rows) byConv.set(r.conv, [...(byConv.get(r.conv) ?? []), r]);
  for (const rs of byConv.values()) {
    const sorted = [...rs].sort((a, b) => a.at.localeCompare(b.at));
    const sent = new Map<MisreadKind, { floor: string; at: number }>();
    let backAt = -Infinity;
    for (const r of sorted) {
      const t = Date.parse(r.at);
      // 送付の記録（sentBefore）があれば足す（AIX が先の番の送付も見える）。条件の言い直しより前の送付は外す
      for (const [k, iso] of Object.entries(r.sentBefore ?? {})) {
        const f = SENT_FLOOR[k]; const st = Date.parse(iso);
        if (f && st > backAt && (!sent.has(f.kind) || sent.get(f.kind)!.at < st)) sent.set(f.kind, { floor: f.floor, at: st });
      }
      if (r.node === "viewing_scheduled" && !r.branch && viewingPassed(r)) out.push({ conv: r.conv, at: r.at, node: r.node, kind: "viewing_passed" });
      else if (!r.branch && !BACK_OK_RT.has(String(r.rt ?? ""))) {
        // 一番強い（駅の順が先の）送付から見る・当たった型を1つだけ
        const hit = [...sent.entries()].filter(([, v]) => t - v.at <= WINDOW_MS && idx(r.node) >= 0 && idx(r.node) < idx(v.floor)).sort((a, b) => idx(b[1].floor) - idx(a[1].floor))[0];
        if (hit) out.push({ conv: r.conv, at: r.at, node: r.node, kind: hit[0] });
      }
      const k = String(r.act).startsWith("aix:") ? String(r.act).slice(4).split("/")[0] : "";
      const f = SENT_FLOOR[k];
      if (f) sent.set(f.kind, { floor: f.floor, at: t });
      if (BACK_OK_RT.has(String(r.rt ?? ""))) { sent.clear(); backAt = t; } // 条件の言い直しの後は探し直し＝前の送付は覚えない
    }
  }
  return out;
}

/** 物差しの名前（定義は stationMisreadsOf の1つ・窓と全部の記録で名前の頭だけ変える＝物差しを割らない・統括役 12/28） */
export const MISREAD_METRIC = "route:station_misread";
/** 全部の記録（竹内さんの番・conductor_turn_vectors）で同じ関数を通した数（2026-12-28 作業員W1・#657・竹内さん 12/24 の「全部の記録で」） */
export const MISREAD_ALL_METRIC = `${MISREAD_METRIC}:all`;

/** 毎朝の1枚の行（<頭>:<型> は件数・<頭> は全部の番に対する割合）。頭の既定は窓の route:station_misread（今までと同じ行） */
export function misreadMetricRowsOf(rows: ReadonlyArray<MisreadRow>, metric: string = MISREAD_METRIC): Array<{ metric: string; value: number | null; n: number }> {
  const ms = stationMisreadsOf(rows);
  const n = rows.length;
  const out = [{ metric, value: n ? Math.round((ms.length / n) * 1000) / 10 : null, n }];
  for (const k of Object.keys(MISREAD_JA) as MisreadKind[]) out.push({ metric: `${metric}:${k}`, value: ms.filter((m) => m.kind === k).length, n });
  return out;
}

// ─── 全部の記録の行の作り（2026-12-28 作業員W1・#657・純関数）: conductor_turn_vectors の番を、窓（audit-route-progress-takeuchi の json）と同じ MisreadRow にする ───
//   駅・分かれ道は番の行のまま（本番と同じ locateApplyRoute で番の時刻に当てた物）。act は act_kind が aix／both の時 "aix:<種類>"。
//   sentBefore は番の前30日に送った 見積・待ち合わせ・内覧調整 の一番新しい時刻（窓の json と同じ意味）。detail は番の前に作られた一番新しい内覧の予定日（M/D）。
//   rt（発言の型）は行に無いので、分かれ道が条件変更の番を condition_feedback と読む（条件変更の分かれ道は物件を送った後の condition_feedback／other_property でだけ開く＝apply-route-map の resolveRouteBranch）
export type TurnVectorRow = { conversation_id: string; turn_at: string; route_node: string | null; route_branch: string | null; act_kind: string | null; aix_type: string | null };
export type SentAixRow = { conversation_id: string; aix_type: string | null; created_at: string };
export type ViewingRow = { conversation_id: string | null; scheduled_date: string | null; status: string | null; created_at: string };
/** 送付の床に使う AIX の種類（読む側の台本もこの一覧で絞る＝決まりを2つ作らない） */
export const MISREAD_SENT_AIX: readonly string[] = Object.keys(SENT_FLOOR);
const SENT_KINDS: ReadonlySet<string> = new Set(MISREAD_SENT_AIX);
const CANCELED_RE = /cancel|取消|キャンセル/i;
export function misreadRowsOfTurns(turns: ReadonlyArray<TurnVectorRow>, aix: ReadonlyArray<SentAixRow>, viewings: ReadonlyArray<ViewingRow>): MisreadRow[] {
  const aixBy = new Map<string, SentAixRow[]>();
  for (const a of aix) if (a.aix_type && SENT_KINDS.has(a.aix_type)) aixBy.set(a.conversation_id, [...(aixBy.get(a.conversation_id) ?? []), a]);
  const visBy = new Map<string, ViewingRow[]>();
  for (const v of viewings) if (v.conversation_id && v.scheduled_date && !CANCELED_RE.test(String(v.status ?? ""))) visBy.set(v.conversation_id, [...(visBy.get(v.conversation_id) ?? []), v]);
  return turns.map((t) => {
    const T = Date.parse(t.turn_at);
    const sentBefore: Record<string, string> = {};
    for (const a of aixBy.get(t.conversation_id) ?? []) {
      const k = String(a.aix_type), at = Date.parse(a.created_at);
      if (Number.isFinite(at) && at < T && T - at <= WINDOW_MS && (!sentBefore[k] || sentBefore[k] < a.created_at)) sentBefore[k] = a.created_at;
    }
    const v = (visBy.get(t.conversation_id) ?? []).filter((x) => Date.parse(x.created_at) < T).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const m = v?.scheduled_date?.match(/^\d{4}-(\d{2})-(\d{2})/);
    const act = (t.act_kind === "aix" || t.act_kind === "both") && t.aix_type ? `aix:${t.aix_type}` : String(t.act_kind ?? "");
    return { conv: t.conversation_id, at: t.turn_at, node: t.route_node, branch: t.route_branch, act, rt: t.route_branch === "condition_change" ? "condition_feedback" : null, detail: m ? `${Number(m[1])}/${Number(m[2])}` : null, sentBefore };
  });
}
