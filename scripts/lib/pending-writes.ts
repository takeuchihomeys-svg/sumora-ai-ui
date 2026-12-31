// scripts/lib/pending-writes.ts — 待たずに流した書き込みの約束を覚え、同期の長い仕事の前に少しだけ待つ（台帳 #1888・流れの点検 exam_results_in_db）
// 2026-12-27 統括役（KB ec2da13e「赤の止まりの型」・朝の1枚の「型なし 3」を見た時に原因を DB で確かめた）:
//   係（exam-conductor --run）は依頼の終わりの DB の書き込み（exam_runs・脚ごとの欠け・台帳の印）を待たずに流す（void）。
//   その直後に同期の長い仕事（朝の1枚 self-improve --write 22分など spawnSyncBeat）に入ると、同期の間は書き込みの通信が進まない。
//   12/27 の実物: spco-on-1227 はファイルが 06:33:59（済み）→ exam_runs は朝の1枚が終わった 06:57:09（23分遅れ）
//   ＝朝の1枚の中の流れの点検に「DB に無い結果 1本（spco-on-1227）」の偽の赤が出た（DB には入っていた）。
//   見回りの頭（同期の長い仕事より前）で最大 60秒だけ待つ。待ちきれない物はそのまま流す（係は止めない・書き込みは捨てない）。

export type SettleResult = { settled: number; left: number; waitedMs: number };

export type PendingWrites = {
  /** 約束を覚える（そのまま返す）。落ちても待ちの数えから外すだけ（誤りの扱いは呼ぶ側の catch） */
  track<T>(p: Promise<T>): Promise<T>;
  /** 覚えている約束が全部終わるか maxMs までの早い方まで待つ */
  settle(maxMs?: number): Promise<SettleResult>;
  size(): number;
};

/** 見回りの頭で待つ上限（DB が遅い日も係を長く止めない） */
export const PENDING_WRITES_MAX_MS = 60_000;

export function createPendingWrites(now: () => number = Date.now): PendingWrites {
  const set = new Set<Promise<void>>();
  return {
    track<T>(p: Promise<T>): Promise<T> {
      const q = p.then(() => undefined, () => undefined);
      set.add(q);
      void q.then(() => { set.delete(q); });
      return p;
    },
    async settle(maxMs = PENDING_WRITES_MAX_MS): Promise<SettleResult> {
      const before = set.size;
      if (!before) return { settled: 0, left: 0, waitedMs: 0 };
      const t0 = now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.all([...set]).then(() => undefined),
        new Promise<void>((r) => { timer = setTimeout(r, Math.max(0, maxMs)); }),
      ]);
      if (timer) clearTimeout(timer);
      await Promise.resolve(); // 終わった約束の「外す」を先に済ませる
      const left = set.size;
      return { settled: Math.max(0, before - left), left, waitedMs: now() - t0 };
    },
    size: () => set.size,
  };
}

/** 係の記録の1行（待った時だけ・ふだんは黙る）。5秒未満で全部済んだ時は出さない */
export function settleLogLine(s: SettleResult): string | null {
  if (!s.settled && !s.left) return null;
  if (!s.left && s.waitedMs < 5_000) return null;
  return `  前の依頼の DB の書き込みを待った: 済み ${s.settled}本・${Math.round(s.waitedMs / 1000)}秒${s.left ? `・待ちきれない ${s.left}本（そのまま流す）` : ""}（#1888）`;
}
