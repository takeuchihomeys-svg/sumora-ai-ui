// scripts/lib/limit-over-1000.ts — 1,000行の上限で静かに切れうる読みを1つのファイルから拾う（純関数・作業員L・11/29）
//   .limit(N)（N>1000）を書いた所のうち、同じ読みの前後（前8行・後2行）に readRowsUpTo・fetchAllRows・.range( が無い物
export type LimitSite = { file: string; line: number; limit: number };
export function limitOverSites(file: string, text: string): LimitSite[] {
  const lines = text.split(/\r?\n/);
  const out: LimitSite[] = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/\.limit\(([0-9_]+)\)/g)) {
      const n = Number(m[1].replace(/_/g, ""));
      if (!(n > 1000)) continue;
      // 同じ文だけを見る（前は「;」で終わる行の次から・最大8行／後は「;」のある行まで・最大2行）＝隣の文の包みで数え漏らさない
      let s0 = i; while (s0 - 1 >= 0 && i - (s0 - 1) <= 8 && !/;\s*(\/\/.*)?$/.test(lines[s0 - 1])) s0--;
      let e0 = i; while (e0 < lines.length - 1 && e0 - i < 2 && !/;/.test(lines[e0])) e0++;
      const win = lines.slice(s0, e0 + 1).join("\n");
      if (/readRowsUpTo|fetchAllRows|\.range\(/.test(win)) continue;
      out.push({ file, line: i + 1, limit: n });
    }
  });
  return out;
}
/** 朝の1枚の1行（今日と前の日の数） */
export function limitOverMorningLine(now: { app: number | null; scripts: number | null; day: string }, prev: { app: number | null; scripts: number | null } | null): string | null {
  if (now.app == null && now.scripts == null) return null;
  const d = (a: number | null, b: number | null | undefined) => (a == null || b == null ? "" : a === b ? "（前の日と同じ）" : a > b ? `（+${a - b}）` : `（${a - b}）`);
  return `- 1,000行の上限で切れうる読み（${now.day}）: app ${now.app ?? "—"}${d(now.app, prev?.app)}・scripts ${now.scripts ?? "—"}${d(now.scripts, prev?.scripts)}（limit が 1,000 を超え、全部読む包みが無い所）`;
}
