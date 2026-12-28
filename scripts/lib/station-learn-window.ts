// 駅の学び（scripts/station-miss-learn.ts）の読む窓（search_audits の created_at の下限）
// 2026-12-28 作業員W2（#2022 ⑦ の数え直し）:
//   統括役 12/28（#2022 の返事・⑦ の 9/28 からの数え直しについて）「22時より後に読むだけ（LLM 0・書かない）で回してください。
//   数（証拠・書く案・迷う物）を私に送り、書くのは私の OK の後。」・竹内さん 12/28 16時台「まえだおしでやっていくようにおねがい」
//   （KB 6203424b の要約: 準備ができた物から出す・営業時間の DB の全件読みは夜のまま）。
//   今の台本は窓が30日の決め打ち（since30）で、9/28 からを読む道が無い → --since=YYYY-MM-DD で窓を広げる（昼に作って夜に回す）。
// 理解の書面（4点）:
//   ① 形: 分かれ道1つ（--since が無い＝今まで通り30日／有る＝その日の JST 0時から）。有る時だけ門が2つ（書く・戻すと一緒でない／夜だけ）。
//   ② 前提: 入口は引数の字と今の時刻と「書く・戻すの引数があるか」と「= の無い --since があるか」。出口は窓の下限（ISO）と出力の札（30日／M/Dから）。
//      例外: = の無い --since・字の形が違う・無い日（2/30）・今より先の日・昼（JST 9〜22時）・書く／戻すと一緒 → 読まずに止める（1行の訳）。
//   ③ 入れ物: 台本の窓は1か所（search_audits の .gte）だけ。札は出力の5か所の「30日」を同じ札で出す（--since が無い時は1字も変わらない）。
//   ④ 言い直し: 9/28 からの全部の記録で ⑦ の案を数える道を、書かない・夜だけの形で足す。書くのは今まで通り30日の窓の毎朝の鎖だけ。
export const STATION_LEARN_WINDOW_DAYS = 30;
export const STATION_LEARN_DEFAULT_LABEL = "30日";
const DAY_MS = 86_400_000;
const JST_MS = 9 * 3_600_000;

/** JST の時（0〜23） */
export const stationLearnJstHour = (ms: number): number => new Date(ms + JST_MS).getUTCHours();
/** 窓を広げて読む（全件読み）のは夜だけ（JST 22〜8時・9〜22時は DB の全件読みをしない決まり） */
export const stationLearnWideReadOk = (ms: number): boolean => { const h = stationLearnJstHour(ms); return h >= 22 || h < 9; };

export type StationLearnWindow =
  | { ok: true; iso: string; label: string; since: string | null }
  | { ok: false; error: string };

/**
 * 読む窓。sinceArg が空なら今まで通り（今から30日・札「30日」）。
 * sinceArg が YYYY-MM-DD なら、その日の JST 0時から（札「M/Dから」）。読むだけ・夜だけ。
 * writeAsked: --apply-sure・--apply-alias・--apply-close・--revert=・--revert-alias= のどれかがある時 true。
 * bareSince: 「--since」だけ（= が無い）の時 true（「--since 2026-09-28」と空白で書くと日付が読まれず黙って30日になる→止める）。
 */
export function stationLearnWindowOf(sinceArg: string | null | undefined, nowMs: number, o: { writeAsked: boolean; bareSince?: boolean }): StationLearnWindow {
  if (o.bareSince) return { ok: false, error: "--since は --since=YYYY-MM-DD の形で書く（= を付ける・空白で分けると日付が読まれない）" };
  const s = String(sinceArg ?? "").trim();
  if (!s) return { ok: true, iso: new Date(nowMs - STATION_LEARN_WINDOW_DAYS * DAY_MS).toISOString(), label: STATION_LEARN_DEFAULT_LABEL, since: null };
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return { ok: false, error: `--since の形が違う（YYYY-MM-DD）: ${s.slice(0, 20)}` };
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d) - JST_MS; // その日の JST 0時
  const back = new Date(ms + JST_MS);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return { ok: false, error: `--since の日が無い: ${s}` };
  if (ms > nowMs) return { ok: false, error: `--since が今より先: ${s}` };
  if (o.writeAsked) return { ok: false, error: "--since は読むだけ（--apply-sure・--apply-alias・--apply-close・--revert・--revert-alias と一緒に使わない）" };
  if (!stationLearnWideReadOk(nowMs)) return { ok: false, error: "--since で窓を広げて読むのは夜だけ（JST 22〜8時・9〜22時は DB の全件読みをしない）" };
  return { ok: true, iso: new Date(ms).toISOString(), label: `${mo}/${d}から`, since: s };
}
