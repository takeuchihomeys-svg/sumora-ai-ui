/**
 * Cursor 改善鎖 × Claude Code 完了線の抜け点検（2026-12-08）。
 *   竹内さん「これで改善の仕組みとしてクロードコードと比べて抜けている部分はないか」
 *
 * Claude Code が守ってきた完了線（F64・絶対ルール）に対し、
 * Cursor 側の最新改善鎖がまだ「言っているだけ／配線されていない」物を機械で出す。
 *
 * 使いどころ:
 *   ・ext-verify-latest-improve／improve-best／change-premise --check
 *   ・申し送りが Claude 管轄（API・DB・migrate）なら handoff を次の手に出す
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type ParityItem = {
  id: string;
  /** Claude Code 側の完了線 */
  claudeHas: string;
  /** Cursor 側で必要な物 */
  cursorNeed: string;
  /** 配線済みか（ファイル／文字列） */
  wired: (root: string) => boolean;
  /** 未配線の時の次の手 */
  next: string;
  /** 人／Claude にしか閉じられない */
  humanOrClaude?: boolean;
};

function has(root: string, rel: string, re?: RegExp): boolean {
  const p = join(root, rel);
  if (!existsSync(p)) return false;
  if (!re) return true;
  try {
    return re.test(readFileSync(p, "utf8"));
  } catch {
    return false;
  }
}

/** Cursor vs Claude Code の改善完了線チェックリスト */
export const IMPROVE_PARITY_ITEMS: readonly ParityItem[] = [
  {
    id: "db_before_cause",
    claudeHas: "絶対ルール6: 原因判断の前に本番DBを読む",
    cursorNeed: "improve-best が search_audits を読む／F64① DB証拠",
    wired: (r) =>
      has(r, "scripts/ext-improve-best.ts", /search_audits/) &&
      has(r, "app/lib/root-cause-improve-loop.ts", /本番DBで測った/),
    next: "improve-best と F64 を回し、画面の文だけで原因を決めない",
  },
  {
    id: "f64_root_cause",
    claudeHas: "F64 根本改善完了線（DB＋型＋試験＋F58＋実証印）",
    cursorNeed: "verify／improve-best が F64 を関所に含む",
    wired: (r) =>
      has(r, "app/lib/ext-latest-improve-verify.ts", /root-cause-improve-loop/) &&
      has(r, "scripts/ext-improve-best.ts", /root-cause-improve-loop/),
    next: "LATEST_IMPROVE_GATES と improve-best に F64 を足す",
  },
  {
    id: "latest_verify",
    claudeHas: "直し後に試験で閉じる（置き去り禁止）",
    cursorNeed: "ext-verify-latest-improve 一本",
    wired: (r) => has(r, "scripts/ext-verify-latest-improve.ts", /LATEST_IMPROVE_GATES/),
    next: "scripts/ext-verify-latest-improve.ts を復元する",
  },
  {
    id: "tsc_gate",
    claudeHas: "絶対ルール5: コミット前 tsc（型エラー増禁止）",
    cursorNeed: "最新改善 verify か release で tsc-gate",
    wired: (r) =>
      has(r, "app/lib/ext-latest-improve-verify.ts", /tsc-gate/) ||
      has(r, "scripts/ext-release.ts", /tsc-gate/),
    next: "verify ゲートか ext-release に tsc-gate を残す",
  },
  {
    id: "work_log",
    claudeHas: "作業区切りを work_log に残す（hook／scripts/work-log.ts）",
    cursorNeed: "verify／improve-best 完了時に work_log への案内か自動1行",
    wired: (r) =>
      has(r, "scripts/ext-verify-latest-improve.ts", /work-log/) &&
      has(r, "scripts/ext-improve-best.ts", /work-log/),
    next: "試験・最善の出口に work_log 案内を書く",
  },
  {
    id: "supervisor",
    claudeHas: "統括の生の言葉（supervisor-talk）・矛盾はそのまま",
    cursorNeed: "改善完了線に統括確認の次の手（強制実行はしない）",
    wired: (r) =>
      has(r, "scripts/ext-improve-best.ts", /supervisor-talk/) ||
      has(r, "app/lib/improve-parity-with-claude.ts", /supervisor-talk/),
    next: "improve-best の次の手に統括確認を出す",
  },
  {
    id: "claude_handoff",
    claudeHas: "API／DB／migrate は Claude Code 管轄",
    cursorNeed: "拡張直しで API・表が要る時の申し送り案内",
    wired: (r) =>
      has(r, "scripts/ext-improve-best.ts", /Claude Code|申し送り/) &&
      has(r, "app/lib/improve-parity-with-claude.ts", /Claude Code/),
    next: "improve-best に Claude 管轄の次の手を出す",
  },
  {
    id: "runtime_proof",
    claudeHas: "完了＝本番監査の実証印（F64⑤）まで",
    cursorNeed: "再読込→2客→監査印（now_wait_sync 等）。自動化不可の人の手",
    wired: () => true, // 案内は常に出す（機械完了にしない）
    next: "chrome 再読込→自動2客→監査に now_wait_sync／now_press_soft_sync → ext-reflect-ready",
    humanOrClaude: true,
  },
  {
    id: "improve_until_done",
    claudeHas: "原因を見つけたら同じ回で直し、試験まで閉じる",
    cursorNeed: "improve-until-done の正本と、原因だけで止めた入力を赤にする試験。連携は模擬の印まで見る",
    wired: (r) =>
      has(r, "app/lib/improve-until-done.ts", /evaluateImproveUntilDone/) &&
      has(r, "app/lib/improve-until-done.ts", /checkImproveLinkCoverage/) &&
      has(r, "scripts/improve-until-done.ts", /checkImproveLinkCoverage/) &&
      has(r, "scripts/change-premise.ts", /checkImproveLinkCoverage/) &&
      has(r, "tests/chrome-extension/bulk-tier-link-v28389.test.js", /trigger: "single"/),
    next: "原因の報告で止めない関所を change-premise と improve-best に残す",
  },
  {
    id: "dual_source_soft_rules",
    claudeHas: "秒・表の正本は1つ（写しは試験で突合）",
    cursorNeed: "now-wait-sync-rules.ts ↔ bulk-dl 契約試験",
    wired: (r) =>
      has(r, "app/lib/now-wait-sync-rules.ts", /NOW_PRESS_SOFT_MIN_MS/) &&
      has(r, "app/lib/__tests__/now-wait-sync-rules.test.ts", /bulk-dl と契約一致/),
    next: "軟保険の秒・表を変える時は rules と bulk-dl を同じ回で直す",
  },
] as const;

export type ParityGap = {
  id: string;
  claudeHas: string;
  cursorNeed: string;
  next: string;
  humanOrClaude?: boolean;
};

export function checkImproveParityWithClaude(root = process.cwd()): ParityGap[] {
  const out: ParityGap[] = [];
  for (const it of IMPROVE_PARITY_ITEMS) {
    if (it.humanOrClaude) {
      out.push({
        id: it.id,
        claudeHas: it.claudeHas,
        cursorNeed: it.cursorNeed,
        next: it.next,
        humanOrClaude: true,
      });
      continue;
    }
    if (!it.wired(root)) {
      out.push({
        id: it.id,
        claudeHas: it.claudeHas,
        cursorNeed: it.cursorNeed,
        next: it.next,
      });
    }
  }
  return out;
}

/** 配線抜けだけ（人の手は別枠） */
export function checkImproveParityWiringGaps(root = process.cwd()): ParityGap[] {
  return checkImproveParityWithClaude(root).filter((g) => !g.humanOrClaude);
}

export function renderImproveParityGuide(root = process.cwd()): string {
  const all = checkImproveParityWithClaude(root);
  const wire = all.filter((g) => !g.humanOrClaude);
  const human = all.filter((g) => g.humanOrClaude);
  const lines: string[] = [];
  lines.push("■ Cursor × Claude Code 改善完了線の抜け");
  if (!wire.length) lines.push("  ✅ 機械配線の抜けは無い（Claude 完了線と揃っている）");
  else {
    lines.push(`  ❌ 配線抜け ${wire.length}:`);
    for (const g of wire) {
      lines.push(`    ・[${g.id}] Claude: ${g.claudeHas}`);
      lines.push(`      Cursor要: ${g.cursorNeed} → ${g.next}`);
    }
  }
  lines.push("  【人／実機／Claude 管轄（機械では閉じない）】");
  for (const g of human) lines.push(`    ・[${g.id}] ${g.next}`);
  return lines.join("\n");
}
