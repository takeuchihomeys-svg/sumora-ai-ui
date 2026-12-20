// app/lib/learn-rebuild-new-rows.ts — 学びの束を「前の束より後に新しい材料がある時だけ」作り直す（純関数）
//
// 2026-12-20 作業員W2（竹内さん「拡張ツールかなりおもいのだが　昔のデータ蓄積される構造になっていないかな　ちゃんと重くないように」）:
//   本番の実測（human_learn_profile・realpro）: 12/18 夜は 22:51〜08:52 に約31分ごと19回作り直し、同じ材料（source_rows 312・source_to 同じ）が9回続いた。
//   作り直しのたびに版（generated_at）が変わる → 拡張は両サイトの束（約1.5〜2MB）を丸ごと取り直して storage に書く・DeepSeek Pro も1〜2回呼ばれる。
//   原因: route.ts の stale は「30分より古い」だけで決めていた（材料が増えたかを見ていない）。
//   → スイッチ LEARN_BUNDLE_REBUILD_ONLY_NEW（既定 off・switch-stage）が on の時、時間で古くても
//     「束の材料の最後（source_to）より後に human_motion_learn の行がある」か「束を作った後に search_audits の行がある」時だけ作り直す。
//   ?fresh=1・?refresh=1（手で強制）と、束が無い時は今まで通り作る。
//
// もう1つの原因（cron の広い束が狭い束に上書きされる）は supervisor-think の cron（22:50）が ?fresh=1 で束を作り直していた事
//   （下の supervisorThinkBundleUrl・LEARN_SUPERVISOR_THINK_NO_FRESH）。

/** 新しい材料を探す基準の時刻（材料の最後 source_to があればそれ・無ければ束を作った時刻） */
export function newRowsSinceIso(row: { source_to?: unknown; created_at?: unknown } | null | undefined): string | null {
  if (!row) return null;
  const to = Date.parse(String(row.source_to ?? ""));
  if (Number.isFinite(to)) return new Date(to).toISOString();
  const c = Date.parse(String(row.created_at ?? ""));
  return Number.isFinite(c) ? new Date(c).toISOString() : null;
}

/**
 * 時間で古い束を、材料が増えていないので作り直さないか（true＝作り直さない）。
 *   ・スイッチが off／強制（fresh）／束が無い／時間で古くない → false（今まで通り）
 *   ・新しい行の有無が読めなかった（null）→ false（安全側＝今まで通り作る）
 */
export function skipRebuildNoNewRows(o: {
  on: boolean;
  timeStale: boolean;
  hasBundle: boolean;
  forceFresh: boolean;
  newMotion: boolean | null;
  newAudit: boolean | null;
}): boolean {
  if (!o.on || !o.timeStale || !o.hasBundle || o.forceFresh) return false;
  if (o.newMotion === null || o.newAudit === null) return false;
  return !o.newMotion && !o.newAudit;
}

/**
 * supervisor-think の cron が束を取る URL。
 *   旧: ?fresh=1 で毎回作り直していた → 22:20 の cron の広い束（30日・source_rows 5,535〜8,919）を、
 *       28分後に狭い3日の束（75〜312行）が「最新」として上書き → 長い束の守り（shouldPreserveLongCronBundle）が外れ、
 *       以後は30分ごとに作り直しが続いていた（12/19 夜 id 3173 → 3174 13:51Z の実測）。
 *   noFresh（LEARN_SUPERVISOR_THINK_NO_FRESH・既定 off）が on の時は ?fresh=1 を付けない＝今ある束（守られた cron の束）を読む。
 */
export function supervisorThinkBundleUrl(base: string, scope: string, noFresh: boolean): string {
  return `${base}/api/human-learn-profile?scope=${encodeURIComponent(scope)}${noFresh ? "" : "&fresh=1"}`;
}
