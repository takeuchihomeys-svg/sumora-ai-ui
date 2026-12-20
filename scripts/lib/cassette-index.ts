// scripts/lib/cassette-index.ts — 近い録音の索引の行の重なりを外す（純関数・2026-12-09 作業員L2）
/** 索引の jsonl の文字から、同じ鍵（k）の2行目以降と読めない行を外す（最初の行を残す・並びはそのまま） */
export function dedupeIndexText(text: string): { text: string; keys: string[]; before: number } {
  const seen = new Set<string>(); const out: string[] = []; let before = 0;
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    before++;
    let k = "";
    try { k = String((JSON.parse(l) as { k?: unknown }).k ?? ""); } catch { continue; }
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(l);
  }
  return { text: out.length ? out.join("\n") + "\n" : "", keys: [...seen], before };
}
