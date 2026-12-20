// scripts/lib/ext-heavy-metrics.ts — 拡張の「重さ」と「詰まり」を本番の記録から分けて数える（純関数・ext-heavy-baseline.ts が使う）
//
// 2026-12-20 作業員W2（竹内さん「今もかなり重くて、それ詰まることとかも結構ある・原因はもう全部カーソルで合ってるのか」）:
//   直しの前と後を同じ物差しで比べる。重さ＝秒（1回の検索・1件の判定と送り・リアプロの頁の読み込み・頁の止まり）、
//   詰まり＝止まった回数（abandoned・cause_key stalled:*・時間切れの手）。読むのは search_audits の steps（{k,d,at}）だけ。

export type Step = { k?: string; d?: string; at?: number };
export type AuditRow = { created_at: string; status?: string | null; cause_key?: string | null; error_kind?: string | null; mode?: string | null; site?: string | null; steps?: Step[] | null };

export function pct(xs: number[], p: number): number | null {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return Math.round((a[lo] + (a[hi] - a[lo]) * (i - lo)) * 10) / 10;
}

/** 1回の検索の長さ（秒）＝ steps の最初と最後の at の差 */
export function searchSeconds(r: AuditRow): number | null {
  const ats = (r.steps ?? []).map((s) => Number(s.at)).filter((x) => Number.isFinite(x) && x > 0);
  if (ats.length < 2) return null;
  return Math.round((Math.max(...ats) - Math.min(...ats)) / 100) / 10;
}

const num = (d: string | undefined, re: RegExp): number | null => {
  const m = String(d ?? "").match(re);
  return m ? Number(m[1]) : null;
};

/** 詰まりの種類（cause_key の stalled:<site>:<所> の <所>・無ければ status） */
export function stallKind(r: AuditRow): string | null {
  const ck = String(r.cause_key ?? "");
  const m = ck.match(/^stalled:[^:]+:(.+)$/);
  if (m) return m[1];
  if (r.status === "abandoned") return ck || "abandoned";
  return null;
}

/** 時間切れの手（steps の k/d に timeout・タイムアウト・返らず） */
export const TIMEOUT_STEP = /timeout|タイムアウト|返らず|押せず/i;

/**
 * 2.8.379 から、裏（SW）が落ちて一括ループが途切れた回は拡張が error_kind=loop_lost で閉じる（前は見回り75分で abandoned）。
 *   直す前（2.8.378 まで）と比べる時は abandoned だけでなく「途切れ合計」（abandoned＋loop_lost）を見る（abandoned だけだと減って見える）。
 */
export type Metrics = {
  audits: number; finished: number; abandoned: number; stall_rate: number | null;
  loop_lost: number; cut_total: number; cut_rate: number | null;
  /** 起き直した時に待っていた物（sw_lost_inflight の「待っていた物 X」）・再読み込みの回数・起き直し後の見張りの待ち */
  sw_lost: { n: number; reload: number; waits: Array<{ name: string; n: number }> };
  sw_wd_wait: number;
  search_sec: { n: number; p50: number | null; p95: number | null };
  judge_sec: { n: number; p50: number | null; p95: number | null; ge8: number };
  send_sec: { n: number; p50: number | null; p95: number | null; ge30: number };
  realpro_nav_ms: { n: number; wait_p50: number | null; total_p50: number | null; total_p95: number | null };
  loaf_block_ms: { n: number; p50: number | null; p95: number | null };
  timeout_steps: number;
  api_refresh_timeouts: number;
  stall_top: Array<{ kind: string; n: number }>;
};

export function computeMetrics(rows: ReadonlyArray<AuditRow>): Metrics {
  const sec: number[] = [], judge: number[] = [], send: number[] = [], navW: number[] = [], navT: number[] = [], loaf: number[] = [];
  let timeoutSteps = 0, apiTo = 0, finished = 0, abandoned = 0, loopLost = 0, swLost = 0, swReload = 0, swWd = 0;
  const stalls = new Map<string, number>();
  const lostWaits = new Map<string, number>();
  for (const r of rows) {
    if (r.status === "finished") finished++;
    if (r.status === "abandoned") abandoned++;
    if (r.status !== "abandoned" && r.error_kind === "loop_lost") loopLost++;
    const s = searchSeconds(r); if (s != null) sec.push(s);
    const sk = stallKind(r); if (sk) stalls.set(sk, (stalls.get(sk) ?? 0) + 1);
    for (const st of r.steps ?? []) {
      const k = String(st.k ?? ""), d = String(st.d ?? "");
      if (k === "dl:one_send_ms") {
        const j = num(d, /判定([0-9.]+)s/); if (j != null) judge.push(j);
        const o = num(d, /送り([0-9.]+)s/); if (o != null) send.push(o);
      } else if (k === "dl:perf_nav") {
        const w = num(d, /返事待ち([0-9]+)ms/); if (w != null) navW.push(w);
        const t = num(d, /全([0-9]+)ms/); if (t != null) navT.push(t);
      } else if (k === "dl:perf_loaf") {
        const b = num(d, /塞([0-9]+)ms/); if (b != null) loaf.push(b);
      }
      if (k === "sw_lost_inflight") {
        swLost++;
        if (/（再読み込み）/.test(d)) swReload++;
        const w = d.match(/待っていた物 ([^・]+)/);
        for (const part of w ? w[1].split(",") : []) {
          const name = part.trim().split(" ")[0];
          if (name) lostWaits.set(name, (lostWaits.get(name) ?? 0) + 1);
        }
      }
      if (k === "sw_wd_wait") swWd++;
      if (k === "page:task_api_refresh_res" && /timeout/i.test(d)) apiTo++;
      if (TIMEOUT_STEP.test(k) || TIMEOUT_STEP.test(d)) timeoutSteps++;
    }
  }
  const n = rows.length;
  return {
    audits: n, finished, abandoned, stall_rate: n ? Math.round((abandoned / n) * 1000) / 10 : null,
    loop_lost: loopLost, cut_total: abandoned + loopLost, cut_rate: n ? Math.round(((abandoned + loopLost) / n) * 1000) / 10 : null,
    sw_lost: { n: swLost, reload: swReload, waits: [...lostWaits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, c]) => ({ name, n: c })) },
    sw_wd_wait: swWd,
    search_sec: { n: sec.length, p50: pct(sec, 0.5), p95: pct(sec, 0.95) },
    judge_sec: { n: judge.length, p50: pct(judge, 0.5), p95: pct(judge, 0.95), ge8: judge.filter((x) => x >= 8).length },
    send_sec: { n: send.length, p50: pct(send, 0.5), p95: pct(send, 0.95), ge30: send.filter((x) => x >= 30).length },
    realpro_nav_ms: { n: navT.length, wait_p50: pct(navW, 0.5), total_p50: pct(navT, 0.5), total_p95: pct(navT, 0.95) },
    loaf_block_ms: { n: loaf.length, p50: pct(loaf, 0.5), p95: pct(loaf, 0.95) },
    timeout_steps: timeoutSteps,
    api_refresh_timeouts: apiTo,
    stall_top: [...stalls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([kind, c]) => ({ kind, n: c })),
  };
}

/** 夜の束の作り直しの回数（scope ごと・JST の夜 22:30〜翌9時の行の数） */
export function nightRebuilds(rows: ReadonlyArray<{ created_at: string; scope?: string | null }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const h = (new Date(Date.parse(r.created_at) + 9 * 3600_000).getUTCHours() * 60) + new Date(Date.parse(r.created_at) + 9 * 3600_000).getUTCMinutes();
    if (h >= 22 * 60 + 30 || h < 9 * 60) { const s = String(r.scope ?? "?"); out[s] = (out[s] ?? 0) + 1; }
  }
  return out;
}
