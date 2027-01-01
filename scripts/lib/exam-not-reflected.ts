// scripts/lib/exam-not-reflected.ts — 試験で良い・直ったと分かったのに本番に出ていない物（自動の段上げの断り）を、理由ごとの次の手（自動の係か持ち主の台帳の行）につなぐ
//   （台帳 #2233・#2236・KB b034e57b・77a90990・LLM 0・DB 0・純関数）
//
// 2027-01-01 統括役（竹内さん 01/01 20時台「試験のところでちゃんとできてないとか、ちゃんと本番まで反映されてないと見つかったら、ちゃんとそれ反映されるように
//   必ずできるようにっていう土台を作って強化するようにお願いね。それも仕組みとしてやってかなあかへんから、他にもこれ仕組みとして欠けてるって部分があるんやったら、
//   ちゃんと見つけて強化する」）。
//   実物（quality_daily auto_stage_refusals 01/01）: 断り 7（最後の確かめがまだ 4・束の組だけ 1・守りが悪くなった 1・最後の確かめで悪化0でない 1）。
//   次へ進める係があるのは「そろった→自動で pct:10（audit-night-results --apply）」と「最後の確かめがまだ→朝に2本まで自動で積む（final-check-auto）」だけで、
//   束の組だけ・DeepSeek の組なし・守りを比べていない・最後の確かめが束だけ・悪化・効き無しは、誰が何で進めるかが決まっていなかった（記録に残るだけ）。
// 理解の書面（絶対ルール 8）:
//   ① 形＝分かれ道: 朝の判定（night-results.autoOnCandidates）の断りの理由ごとに次の手が分かれ、どれも次の朝の同じ判定に合流する（そろえば自動で段上げ）
//   ② 前提: 入口＝quality_daily auto_stage_refusals の detail.names（日ごとの 理由→スイッチ）。出口＝スイッチごとの今の理由・初めて断られた日・持ち主の行が動いた時刻。
//      例外: 本番で off 以外になった物は反映済み／台帳の行が dropped の物はやめた／竹内さんの確認待ち・AIX の文は竹内さん待ち（止まりに数えない）
//   ③ 入れ物: 放置の地図の行列 exam_not_reflected（scripts/lib/backlog-queues.ts）。理由ごとの次の手はこの表 REFUSAL_NEXT（足りない係は gapItem の行で作る）
//   ④ 言い直し: 試験で分かった事を記録だけで終わらせず、理由ごとに次の手を必ず決め、次の手が動かないまま3日を越えたら赤にする
import { AUTO_ON_CODES, AUTO_ON_CODE_JA, type AutoOnCode } from "./night-results";
import type { GenericRow } from "./backlog-queues";

export type NextMove = {
  /** auto＝毎晩・毎朝の係が進める／owner＝竹内さんの答えで進む／worker＝持ち主（作業員・統括役）の手 */
  by: "auto" | "owner" | "worker";
  who: string;
  how: string;
  /** auto の時の係（リポジトリの中の実在するファイル） */
  job?: string;
  /** 係がまだ無い時に作る台帳の行 */
  gapItem?: number;
};

/** 係を作る台帳の行（01/01 20時に #2236 の子として作った） */
export const EXAM_REFLECT_GAP_ITEMS = { autoStack: 2240, findingToRow: 2241 } as const;

/** 断りの理由ごとの次の手（理由を足したら必ずここにも足す＝Record なので型の点検が止める） */
export const REFUSAL_NEXT: Record<AutoOnCode, NextMove> = {
  ok: { by: "auto", who: "自動の段上げ", job: "scripts/audit-night-results.ts", how: "朝の --apply で最初の段（AUTO_STAGE_ON_FIRST・既定 pct:10）に書く" },
  aix: { by: "owner", who: "竹内さん", how: "AIX の文は提案タブで竹内さんが見比べる→週1のまとめた選択式（#2227）に出す（第2の竹内の見立てを ai_verdict に）" },
  pending: { by: "owner", who: "竹内さん", how: "竹内さんの確認待ち→選択式（owner_questions）で聞き、答えで進める" },
  not_staged: { by: "worker", who: "統括役", how: "段階で読む名簿（app/lib/switch-stage.ts）に足す（足さないと段の表に書いても効かない）" },
  bundle_only: { by: "worker", who: "作業員W2（係を作るまで統括役が積む）", how: "そのスイッチだけを on にした組を積む（1本ずつの試験）", gapItem: EXAM_REFLECT_GAP_ITEMS.autoStack },
  no_deepseek: { by: "worker", who: "作業員W2（係を作るまで統括役が積む）", how: "DeepSeek の組を積む（夜だけ）", gapItem: EXAM_REFLECT_GAP_ITEMS.autoStack },
  worse: { by: "worker", who: "スイッチの持ち主", how: "悪化の組の外れた問題をブレインの判断の外れの根（miss_layer・text_root）で分けて直し、同じ問題で測り直す", gapItem: EXAM_REFLECT_GAP_ITEMS.findingToRow },
  guard_worse: { by: "worker", who: "スイッチの持ち主", how: "前 合格→今 不合格の守りの問題の根を直す（一致が上がっても上げない）", gapItem: EXAM_REFLECT_GAP_ITEMS.findingToRow },
  no_ok: { by: "worker", who: "スイッチの持ち主", how: "悪化0の組が出ない訳（揺れ・悪化の問題）を分けて直す", gapItem: EXAM_REFLECT_GAP_ITEMS.findingToRow },
  no_effect: { by: "worker", who: "第2の竹内の見立て（#2235）と持ち主", how: "効いた問題0＝狙った外れの根と合っているかを見立て、狙いを直すか理由つきでやめる", gapItem: EXAM_REFLECT_GAP_ITEMS.findingToRow },
  guard_unseen: { by: "worker", who: "作業員W2（係を作るまで統括役が積む）", how: "守りの種類の問題を前と今で比べる組を積む", gapItem: EXAM_REFLECT_GAP_ITEMS.autoStack },
  no_claude: { by: "auto", who: "最後の確かめの自動の積み", job: "scripts/lib/final-check-auto.ts", how: "朝の audit-night-results --apply の中で1朝に2本まで（FINAL_CHECK_LIMITS）" },
  claude_bundle_only: { by: "worker", who: "作業員W2（係を作るまで統括役が積む）", how: "そのスイッチだけの最後の確かめを積む", gapItem: EXAM_REFLECT_GAP_ITEMS.autoStack },
  claude_not_ok: { by: "worker", who: "スイッチの持ち主", how: "最後の確かめで悪化した問題の根を直し、最後の確かめをやり直す", gapItem: EXAM_REFLECT_GAP_ITEMS.findingToRow },
  duty: { by: "worker", who: "統括役", how: "受け持ち表（scripts/lib/switch-duty-gate.ts）に行を足す（統括が数えない部品は on にしない）" },
};

/** 次の手の表の穴（仕組みの欠け）: 係の無い auto・持ち主も係を作る行も無い worker。試験と朝の1枚が見る */
export function refusalNextProblems(table: Readonly<Record<string, NextMove>>, exists: (path: string) => boolean): string[] {
  const out: string[] = [];
  for (const code of AUTO_ON_CODES) {
    const m = table[code];
    if (!m) { out.push(`${code}（${AUTO_ON_CODE_JA[code]}）: 次の手が無い`); continue; }
    if (!m.who.trim() || !m.how.trim()) out.push(`${code}: 誰が・何で が空`);
    if (m.by === "auto" && (!m.job || !exists(m.job))) out.push(`${code}: 自動の係 ${m.job ?? "（無い）"} がリポジトリに無い`);
    if (m.gapItem !== undefined && !(m.gapItem > 0)) out.push(`${code}: 係を作る台帳の行の番号が無い`);
  }
  return out;
}

/** 係がまだ無い理由（gapItem のある worker）＝「必ず反映」の仕組みの欠けとして数える */
export function refusalGaps(table: Readonly<Record<string, NextMove>> = REFUSAL_NEXT): Array<{ code: AutoOnCode; gapItem: number }> {
  return AUTO_ON_CODES.filter((c) => table[c]?.gapItem).map((c) => ({ code: c, gapItem: table[c].gapItem! }));
}

export type RefusalDay = { day: string; names: Partial<Record<string, ReadonlyArray<string>>> };
export type SwitchLedger = { id: number; stage: string; progress_at: string | null };

/**
 * スイッチごとの1行（放置の地図の行列 exam_not_reflected の GenericRow・純関数）。
 * 状態＝一番新しい日の断りの理由（ok は次の朝の自動の段上げ待ち＝開いた）／本番で off 以外＝on（反映）／台帳の行が dropped＝dropped（やめた）／
 * 台帳の行が無い＝no_row（持ち主がいない＝動かないまま止まりに数える）。作った＝初めて断られた日・動いた＝台帳の行の progress_at
 */
export function examNotReflectedRows(days: ReadonlyArray<RefusalDay>, o: { onNow: ReadonlySet<string>; ledger: ReadonlyMap<string, SwitchLedger> }): GenericRow[] {
  const first = new Map<string, string>(), lastDay = new Map<string, string>(), lastCode = new Map<string, string>();
  for (const d of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    for (const [code, names] of Object.entries(d.names)) {
      for (const sw of names ?? []) {
        if (!first.has(sw)) first.set(sw, d.day);
        if (!lastDay.has(sw) || d.day >= lastDay.get(sw)!) { lastDay.set(sw, d.day); lastCode.set(sw, code); }
      }
    }
  }
  const out: GenericRow[] = [];
  for (const [sw, f] of first) {
    const row = o.ledger.get(sw);
    const created = `${f}T00:00:00+09:00`;
    if (o.onNow.has(sw)) { out.push({ state: "on", created_at: created, closed_at: `${lastDay.get(sw)}T12:00:00+09:00`, moved_at: row?.progress_at ?? null }); continue; }
    if (row?.stage === "dropped") { out.push({ state: "dropped", created_at: created, closed_at: row.progress_at ?? `${lastDay.get(sw)}T12:00:00+09:00`, moved_at: row.progress_at }); continue; }
    out.push({ state: row ? lastCode.get(sw)! : "no_row", created_at: created, closed_at: null, moved_at: row?.progress_at ?? null });
  }
  return out;
}
