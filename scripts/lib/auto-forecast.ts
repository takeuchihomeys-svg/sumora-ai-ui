// scripts/lib/auto-forecast.ts — on にした直しに見込みを自動で付ける（2026-12-07 作業員D・竹内さんの決定 12/07「改善の循環を速く」・統括役の決め②）
//
// 穴: on の直し 68件のうち見込みのある物は 3件だけ＝7日後の突き合わせ（metric-map-server.forecastCheck）が一度も動いていなかった（measured 0件）。
// 決まり（統括役の決め）: 段の表で off 以外にした直し（または台帳で on）に、見込みが無ければ自動で付ける。既定は「前の値から 2pt を下回らない・窓7日」。
//   物差しの選び（印→効く葉の物差しが本番の番ごとに残っていない＝葉を絞れない間の決まり・純関数）:
//     記録だけ・画面・cron（audit-switch-marks の MARK_EXEMPT）… 付けない（理由を forecast_basis に「見込みを付けない理由: …」）
//     書き手の段の印（writer-marks-table）… reply_match（竹内さんの番の返信の一致）
//     それ以外（ブレインの材料・判断）… core:conductor_aix（AIX の番の一致・7日・毎朝の芯）
//   前の値は本番に入る前の日までの quality_daily の最新（forecast_before）。幅は forecastCheck が「前の値 −2pt」で作る（NO_BAND_TOL）
//   2026-12-24 作業員W1（台帳 #1591・統括役の決め 3・C 確かめ）: 切替 FORECAST_WATCH_TURNS（既定 all）が on の時は、記録だけ以外の直しを全部
//     見張りの番の一致（watch:match_7d・7日で約126番）にする。core:conductor_aix（竹内さんの AIX の番だけ・7日で n 2〜7）と
//     reply_match takeuchi（14日で n 0〜7）は MIN_N 5 に届かず、7日・14日の突き合わせがほとんど判断保留のまま積もっていた（12/24 で pending 177・窓を過ぎた 162）。
//     線は forecast-watch-turns.watchWindowVerdict（前の7日から max(2pt, 2.5×SE)）。watchTurns を渡さない時は 12/07 の形（試験 system-check も同じ答え）
//   書くのは --write の時だけ・JST 9〜22時は書かない（統括役: 書き込みは22時以降・毎朝の1枚は 9時前）
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { WATCH_FORECAST_METRIC } from "./forecast-watch-turns";

export const AUTO_FORECAST_WINDOW_DAYS = 7;
export type AutoForecast = { metric: string; scope: string; basis: string } | { skip: string };

/** 直し1つの物差しの選び（純関数） */
export function autoForecastFor(sw: string, o: { exempt: Readonly<Record<string, string>>; writer: Readonly<Record<string, string>>; watchTurns?: boolean }): AutoForecast {
  if (o.exempt[sw]) return { skip: `見込みを付けない理由: ブレインの材料に入らない（${o.exempt[sw].slice(0, 60)}）` };
  if (o.watchTurns) return { metric: WATCH_FORECAST_METRIC, scope: "all", basis: "自動（12/24・統括役の決め 3）: 見張りの番の一致（7日・約126番）が、本番に入る前の7日から max(2pt, 2.5×SE) を超えて下がらない・窓7日（core:conductor_aix・reply_match takeuchi は n が細く判定に使わない）" };
  if (o.writer[sw]) return { metric: "reply_match", scope: "takeuchi", basis: "自動（12/07）: 書き手の段の直し＝返信の一致（竹内さんの番）が前の値 −2pt を下回らない・窓7日" };
  return { metric: "core:conductor_aix", scope: "all", basis: "自動（12/07）: ブレインの直し＝AIX の番の一致（7日）が前の値 −2pt を下回らない・窓7日（印→葉の物差しが番ごとに残っていないので全体の物差し）" };
}

const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
export const writeHourOk = (nowMs: number) => { const h = new Date(nowMs + 9 * 3600e3).getUTCHours(); return h < 9 || h >= 22; };

type Item = { id: number; stage: string; switch_name: string | null; forecast_metric: string | null; forecast_basis: string | null };
export type AutoForecastOut = { lines: string[]; planned: number; skipped: number; written: number };

/** 見込みの無い on の直し（段の表で off 以外・または台帳で on）に見込みを付ける。write でない時は数えるだけ */
export async function applyAutoForecasts(sb: SupabaseClient, o: { write?: boolean; now?: number; exempt: Readonly<Record<string, string>>; writer: Readonly<Record<string, string>>; watchTurns?: boolean }): Promise<AutoForecastOut> {
  const now = o.now ?? Date.now();
  const out: AutoForecastOut = { lines: [], planned: 0, skipped: 0, written: 0 };
  const [{ data: wi, error }, { data: ro }] = await Promise.all([
    // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む
    fetchAllRowsResult<Item>((a, b) => sb.from("work_items").select("id,stage,switch_name,forecast_metric,forecast_basis").not("switch_name", "is", null).not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "auto-forecast work_items", enabled: true }),
    sb.from("rollout_overrides").select("switch_name,stage,updated_at").limit(1000),
  ]);
  if (error) { out.lines.push(`- 見込みの自動: 台帳を読めない（${error.message}）`); return out; }
  const roMap = new Map(((ro ?? []) as Array<{ switch_name: string; stage: string; updated_at: string }>).map((r) => [r.switch_name, r]));
  const items = ((wi ?? []) as Item[]).filter((it) => !it.forecast_metric && !String(it.forecast_basis ?? "").startsWith("見込みを付けない理由")
    && (it.stage === "on" || String(roMap.get(it.switch_name!)?.stage ?? "off").trim().toLowerCase() !== "off"));
  const canWrite = !!o.write && writeHourOk(now);
  for (const it of items) {
    const sw = it.switch_name!;
    const f = autoForecastFor(sw, o);
    if ("skip" in f) {
      out.skipped++;
      if (canWrite) { const { error: e } = await sb.from("work_items").update({ forecast_basis: f.skip, updated_at: new Date(now).toISOString() }).eq("id", it.id); if (!e) out.written++; }
      continue;
    }
    // 本番に入った時: 台帳の on の記録 → 段の表の時刻
    const { data: ev } = await sb.from("work_item_events").select("at").eq("item_id", it.id).eq("to_stage", "on").order("at", { ascending: true }).limit(1);
    const startIso = (ev?.[0] as { at?: string } | undefined)?.at ?? roMap.get(sw)?.updated_at ?? null;
    if (!startIso) { out.lines.push(`- #${it.id} ${sw}: 本番に入った時が分からない（見込みを付けない）`); continue; }
    const { data: q } = await sb.from("quality_daily").select("value").eq("metric", f.metric).eq("scope", f.scope).lt("day", jstDay(Date.parse(startIso))).order("day", { ascending: false }).limit(1);
    const before = (q?.[0] as { value?: number | string | null } | undefined)?.value;
    const beforeN = before == null ? null : Number(before);
    out.planned++;
    if (canWrite) {
      const { error: e } = await sb.from("work_items").update({
        forecast_metric: f.metric, forecast_window_days: AUTO_FORECAST_WINDOW_DAYS, forecast_before: beforeN, forecast_basis: f.basis,
        forecast_at: new Date(now).toISOString(), forecast_start_at: startIso, forecast_verdict: "pending", updated_at: new Date(now).toISOString(),
      }).eq("id", it.id);
      if (e) out.lines.push(`  書けない #${it.id}: ${e.message}`); else out.written++;
    }
  }
  out.lines.unshift(`- 見込みの自動（on の直しで見込みの無い物）: 付ける ${out.planned}・付けない（記録だけ等）${out.skipped}${o.write ? (canWrite ? `・書いた ${out.written}` : "・JST 9〜22時なので書かない") : "（数えるだけ）"}`);
  return out;
}
