// scripts/line-watch-backup.ts — 見張り（line_watch_turns）の付け直しの前の控えと、戻す台本（作業員L・2026-12-02・LLM なし）
//   統括役の決め（12/02）: 書き手を端末で付け直す（line-watch-rejudge --days=60 --apply）前に、該当の行の控えを取り、戻せるようにする。
//   控えは付け直しが書く列を全部（line-watch-turn-eval の patch と同じ列）。置き場は手元だけ（会話の送信の写しを含む＝リポジトリに置かない）。
//   実行:
//     控え: npx tsx --env-file=.env.local scripts/line-watch-backup.ts --backup --days=60 --out=<file.json>
//     戻す（既定は dry＝違う行を数えるだけ）: npx tsx --env-file=.env.local scripts/line-watch-backup.ts --restore=<file.json> [--apply]
//   戻すのは控えにある行だけ・控えの値をそのまま書く（控えの後に新しく出来た行は触らない）。書くのは 22〜9時だけ（営業時間の DB の重さ）
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";

export const BACKUP_COLS = ["id", "staff_first_at", "staff_texts", "staff_aix", "decision_id", "verdict", "verdict_detail", "scene_key", "draft_ready_before_staff", "judge_version", "evaluated_at"] as const;
type Row = Record<(typeof BACKUP_COLS)[number], unknown> & { id: number };

/** 控えと今の行の違い（書き手・判定・全体）を数える（純関数） */
export function backupDiff(backup: readonly Row[], now: ReadonlyMap<number, Row>): { same: number; changed: number; writerChanged: number; verdictChanged: number; missing: number } {
  let same = 0, changed = 0, writerChanged = 0, verdictChanged = 0, missing = 0;
  const w = (r: Row) => (r.verdict_detail as { staff_writer?: string } | null)?.staff_writer ?? null;
  for (const b of backup) {
    const n = now.get(b.id);
    if (!n) { missing++; continue; }
    if (JSON.stringify(BACKUP_COLS.map((c) => b[c])) === JSON.stringify(BACKUP_COLS.map((c) => n[c]))) { same++; continue; }
    changed++;
    if (w(b) !== w(n)) writerChanged++;
    if (b.verdict !== n.verdict) verdictChanged++;
  }
  return { same, changed, writerChanged, verdictChanged, missing };
}

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);

async function readRows(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const out: Row[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await q(f, f + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

if (require.main === module) {
  (async () => {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
    const cols = BACKUP_COLS.join(", ");
    if (flag("backup")) {
      const days = Number(arg("days", "60")), out = arg("out");
      if (!out) throw new Error("--out=<file.json> が要る");
      const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const rows = await readRows((f, t) => sb.from("line_watch_turns").select(cols).gte("customer_turn_at", since).order("id").range(f, t));
      writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, since, n: rows.length, rows }));
      const w = rows.reduce((m, r) => { const k = String((r.verdict_detail as { staff_writer?: string } | null)?.staff_writer ?? "不明"); m[k] = (m[k] ?? 0) + 1; return m; }, {} as Record<string, number>);
      console.log(`控え ${rows.length}行（直近${days}日）→ ${out}｜書き手 ${JSON.stringify(w)}`);
      return;
    }
    const file = arg("restore");
    if (!file) { console.log("使い方: --backup --days=60 --out=<file> ／ --restore=<file> [--apply]"); return; }
    const bk = JSON.parse(readFileSync(file, "utf8")) as { at: string; rows: Row[] };
    const ids = bk.rows.map((r) => r.id);
    const now = new Map<number, Row>();
    for (let i = 0; i < ids.length; i += 200) for (const r of await readRows((f, t) => sb.from("line_watch_turns").select(cols).in("id", ids.slice(i, i + 200)).order("id").range(f, t))) now.set(r.id, r);
    const d = backupDiff(bk.rows, now);
    console.log(`控え（${bk.at}）${bk.rows.length}行｜今と同じ ${d.same}・違う ${d.changed}（書き手 ${d.writerChanged}・判定 ${d.verdictChanged}）・今は無い ${d.missing}`);
    if (!flag("apply")) { console.log("（dry: 書いていない。--apply で違う行を控えの値に戻す）"); return; }
    const h = new Date(Date.now() + 9 * 3600_000).getUTCHours();
    if (h >= 9 && h < 22) { console.log(`営業時間（JST ${h}時）なので書かない（22〜9時に流す）`); return; }
    const todo = bk.rows.filter((b) => { const n = now.get(b.id); return n && JSON.stringify(BACKUP_COLS.map((c) => b[c])) !== JSON.stringify(BACKUP_COLS.map((c) => n[c])); });
    let ok = 0, fail = 0;
    for (let i = 0; i < todo.length; i += 8) {
      await Promise.all(todo.slice(i, i + 8).map(async (b) => {
        const { id, ...patch } = b;
        const { error } = await sb.from("line_watch_turns").update(patch as never).eq("id", id);
        if (error) { fail++; console.error(`id ${id}: ${error.message}`); } else ok++;
      }));
    }
    console.log(`戻した ${ok}行・失敗 ${fail}`);
  })().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
