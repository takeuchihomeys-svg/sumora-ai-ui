/**
 * 拡張の「抜けを見つける」正本（2026-12-07）。
 *   竹内さん「ほかにも抜け見つかったら改善できる／みつけられるように／最善の形」
 *
 * 役割の分け:
 *   ・再発（直したのに戻る）→ EXT_REFLECT_BOTTLENECKS ＋ auditBad
 *   ・未知に近い症状 → AUDIT_SYMPTOM_WATCHERS（本番監査の印・文言を洗う）
 *   ・見つけたあと → scaffoldBottleneckLine で正本に1行足す／深く考える⑥→直し→ext-release
 *
 * 自動で「まだ誰も知らない型」を全列挙はしない。実測の印を決まった窓で洗い、
 * 正本に無い物を候補として出す＝見つけられる形。
 */
import type { ReflectBottleneck } from "./ext-reflect-bottlenecks";
import { EXT_REFLECT_BOTTLENECKS } from "./ext-reflect-bottlenecks";
import { DEEP_CAUSE_LAYERS } from "./deep-cause-checklist";

export type AuditStep = { k?: string; d?: string } | string;
export type AuditRowLite = {
  id?: string | number;
  ext_version?: string | null;
  created_at?: string | null;
  status?: string | null;
  steps?: AuditStep[] | null;
};

export type GapSignal = {
  id: string;
  /** 深く考えるの層 id（無いなら other） */
  layer: string;
  severity: "高" | "中" | "低";
  kind: "regress" | "symptom" | "version_without_bn" | "disk_ahead";
  label: string;
  evidence: string;
  next: string;
};

/** 監査1行から印キーと文言を平坦化 */
export function flattenAuditSteps(steps: AuditStep[] | null | undefined): { keys: string[]; texts: string[] } {
  const keys: string[] = [];
  const texts: string[] = [];
  if (!Array.isArray(steps)) return { keys, texts };
  for (const s of steps) {
    if (typeof s === "string") {
      keys.push(s.slice(0, 80));
      texts.push(s.slice(0, 160));
      continue;
    }
    const k = String(s?.k || "").trim();
    const d = String(s?.d || "").trim();
    if (k) keys.push(k.slice(0, 80));
    if (k || d) texts.push(`${k} ${d}`.slice(0, 200));
  }
  return { keys, texts };
}

function cmpVer(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * 症状ウォッチャー（未知に近い抜けの入口）。
 * 当たったら候補。正本 bottlenecks に since 付きで載っていて、かつ監査版 ≥ since なら
 * 「直したあとにまた出た＝再発」へ格上げ。
 */
export const AUDIT_SYMPTOM_WATCHERS: ReadonlyArray<{
  id: string;
  layer: typeof DEEP_CAUSE_LAYERS[number]["id"] | "other";
  severity: GapSignal["severity"];
  label: string;
  /** 印キーまたは文言に当たる */
  match: RegExp;
  /** 直した版（分かっている時）。無い＝まだ正本化前の候補 */
  fixedSince?: string;
  next: string;
}> = [
  {
    id: "reset_press_timeout_or_cancel",
    layer: "during_press",
    severity: "高",
    label: "リセット押す待ちのタイムアウト／取消し",
    match: /reset_press.*(timeout|cancel|late)|押せず|タイムアウト.*リセット|reset_press_late/,
    fixedSince: "2.8.333",
    next: "層=押す最中。壁時計vs見える時間・キュー取消しを change-premise --area=reset で洗う",
  },
  {
    id: "reset_press_hidden",
    layer: "during_press",
    severity: "高",
    label: "裏タブで押す待ちが間引かれた／hidden",
    match: /reset_press_hidden|reset_hidden|tab_hidden|why:\s*"tab_hidden"/,
    fixedSince: "2.8.333",
    next: "visAge／reset_press_hidden が監査と手順書と食い違っていないか見る",
  },
  {
    id: "reset_empty_misread",
    layer: "before_press",
    severity: "高",
    label: "空誤読でリセットを押さない（建物・hidden・フォーム無し）",
    match: /空とみな|already_empty|not_search_form|建物・物件|reset_empty.*skip|empty.*skip/,
    fixedSince: "2.8.333",
    next: "押す前の見送り門。建物URL・hidden を空扱いにしていないか",
  },
  {
    id: "reset_empty_check_short",
    layer: "settle_empty",
    severity: "中",
    label: "空確認が短すぎる／旧1.5秒系",
    match: /empty_check.*1\.5|verifyMs\s*=\s*1500|空確認.*秒/,
    fixedSince: "2.8.328",
    next: "empty_check 20〜30秒の正本（reset-facts）と監査秒を突合",
  },
  {
    id: "reset_stuck_grasp",
    layer: "after_press",
    severity: "高",
    label: "リセット後の把握ずれ・stuck",
    match: /reset_stuck|reset_press_late_check|把握.*リセット|reset_not_empty/,
    fixedSince: "2.8.333",
    next: "押したあと層。late_check／保険／手順書の⏳と枠の WAIT id",
  },
  {
    id: "panel_now_stuck_pressing",
    layer: "settle_empty",
    severity: "高",
    label: "把握は進んだのにいまが押す最中のまま（チャネルずれ）",
    match: /いま=.*リセットを押す最中|panel_text.*リセットを押す最中.*経過|now_wait_sync|now_press_soft_sync/,
    fixedSince: "2.8.335",
    next: "層=settle_empty／Q8。checkPanelNowClosure で書き手・潰し手を洗う。本線1本で止めない",
  },
  {
    id: "timeout_reset_empty_stuck",
    layer: "settle_empty",
    severity: "高",
    label: "タイムアウト後リセットのあと空確認の待ちで止まる／駅入力途中で検索まで行かない",
    match: /いま=.*空を確かめている最中.*経過|reset_empty_check.*経過|station_confirm_blocked|ward_verify_fail/,
    fixedSince: "2.8.371",
    next: "層=settle_empty／before_press。押した把握→空確認のいま、駅・区の部分確定→検索の印を見る",
  },
  {
    id: "timeout_kick_skip_without_reset",
    layer: "handoff_next",
    severity: "高",
    label: "取得タイムアウト／0件のあと、リセット押し無しで kick が次客へ進んだ",
    match: /acquire_timeout[\s\S]{0,400}handoff_kick|zero_count0_finish[\s\S]{0,400}裏の一括ループが消えていた/,
    fixedSince: "2.8.370",
    next: "層=handoff_next。timeout→客完了→リセット押し→押した把握→settle→empty の印が監査に残るか見る",
  },
  {
    id: "ext_or_server_behind",
    layer: "other",
    severity: "中",
    label: "拡張または本番手順書が古い",
    match: /ext_behind|server_behind/,
    next: "ext-release／再読込／attach。反映鎖を閉じる",
  },
] as const;

/** ボトルネックに任意で付ける「直したあとに監査で出たら再発」パターン */
export function bottleneckAuditBad(b: ReflectBottleneck): RegExp | null {
  const any = b as ReflectBottleneck & { auditBad?: RegExp };
  return any.auditBad || null;
}

export function discoverGapsFromAudits(opts: {
  rows: AuditRowLite[];
  diskVersion: string;
  bottlenecks?: readonly ReflectBottleneck[];
}): GapSignal[] {
  const bn = opts.bottlenecks || EXT_REFLECT_BOTTLENECKS;
  const out: GapSignal[] = [];
  const seen = new Set<string>();

  // ① この版の直しが bottlenecks に無い → 次回見つけられない
  const bnForDisk = bn.filter((b) => b.since === opts.diskVersion);
  if (opts.diskVersion && bnForDisk.length === 0) {
    out.push({
      id: "version_without_bn",
      layer: "other",
      severity: "高",
      kind: "version_without_bn",
      label: `版 ${opts.diskVersion} の直しが bottlenecks に無い`,
      evidence: `EXT_REFLECT_BOTTLENECKS に since=${opts.diskVersion} が0件`,
      next: "scaffoldBottleneckLine で1行足す。足さないと再発を仕組みが見ない",
    });
  }

  // ② 監査の版がディスクより古い（反映未完）
  const vers = [...new Set(opts.rows.map((r) => String(r.ext_version || "")).filter(Boolean))];
  if (opts.diskVersion && vers.length && !vers.some((v) => cmpVer(v, opts.diskVersion) >= 0)) {
    out.push({
      id: "disk_ahead_of_audits",
      layer: "other",
      severity: "中",
      kind: "disk_ahead",
      label: "監査にディスク版がまだ無い",
      evidence: `ディスク=${opts.diskVersion}／監査=${vers.slice(0, 5).join(",") || "0件"}`,
      next: "chrome 再読込→自動2客→ ext-reflect-ready --audit-hours=2",
    });
  }

  // ③ 症状ウォッチャー
  for (const w of AUDIT_SYMPTOM_WATCHERS) {
    const hits: string[] = [];
    for (const row of opts.rows) {
      const { texts } = flattenAuditSteps(row.steps || []);
      const blob = texts.join("\n");
      if (!w.match.test(blob)) continue;
      const ver = String(row.ext_version || "-");
      hits.push(`#${String(row.id || "?").slice(0, 8)}@${ver}`);
    }
    if (!hits.length) continue;
    const key = `sym:${w.id}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const fixed = w.fixedSince || "";
    const afterFix = opts.rows.some((r) => {
      const ver = String(r.ext_version || "");
      if (!fixed || !ver || cmpVer(ver, fixed) < 0) return false;
      const { texts } = flattenAuditSteps(r.steps || []);
      return w.match.test(texts.join("\n"));
    });
    const inBn = !!fixed && bn.some((b) => b.since === fixed);
    out.push({
      id: w.id,
      layer: w.layer,
      severity: w.severity,
      kind: afterFix ? "regress" : "symptom",
      label: afterFix ? `再発疑い: ${w.label}` : w.label,
      evidence: hits.slice(0, 6).join(" / "),
      next: w.next + (inBn ? "" : " → 直したら ext-reflect-bottlenecks に1行（auditBad も）"),
    });
  }

  // ③b fill_done があるのに page:press_sum が無い（上限で押し出された型・2.8.334）
  {
    const hits: string[] = [];
    for (const row of opts.rows) {
      const { keys } = flattenAuditSteps(row.steps || []);
      const hasFill = keys.some((k) => k === "fill_done" || k === "page:fill_done");
      const hasSum = keys.some((k) => k === "page:press_sum" || k === "press_sum");
      if (hasFill && !hasSum) hits.push(`#${String(row.id || "?").slice(0, 8)}@${String(row.ext_version || "-")}`);
    }
    if (hits.length) {
      const afterFix = opts.rows.some((r) => {
        const ver = String(r.ext_version || "");
        if (!ver || cmpVer(ver, "2.8.334") < 0) return false;
        const { keys } = flattenAuditSteps(r.steps || []);
        const hasFill = keys.some((k) => k === "fill_done" || k === "page:fill_done");
        const hasSum = keys.some((k) => k === "page:press_sum" || k === "press_sum");
        return hasFill && !hasSum;
      });
      out.push({
        id: "press_sum_dropped",
        layer: "after_press",
        severity: "高",
        kind: afterFix ? "regress" : "symptom",
        label: afterFix ? "再発疑い: fill_doneなのに press_sum が無い" : "fill_doneなのに press_sum が無い（上限押し出し）",
        evidence: hits.slice(0, 6).join(" / "),
        next: "search-audit PIN_STEP に page:press_sum。決まり press_grasp_each と突合",
      });
    }
  }

  // ④ bottlenecks の auditBad（任意）が直した版以降に出たら再発
  for (const b of bn) {
    const bad = bottleneckAuditBad(b);
    if (!bad) continue;
    const hits: string[] = [];
    for (const row of opts.rows) {
      const ver = String(row.ext_version || "");
      if (!ver || cmpVer(ver, b.since) < 0) continue;
      const { texts } = flattenAuditSteps(row.steps || []);
      if (bad.test(texts.join("\n"))) hits.push(`#${String(row.id || "?").slice(0, 8)}@${ver}`);
    }
    if (!hits.length) continue;
    const key = `bnbad:${b.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: b.id,
      layer: "other",
      severity: "高",
      kind: "regress",
      label: `再発: ${b.label}`,
      evidence: hits.slice(0, 6).join(" / "),
      next: "深く考える⑥で層を決め、正本から連鎖直し。表面パッチ禁止",
    });
  }

  const rank = { 高: 0, 中: 1, 低: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.id.localeCompare(b.id));
}

/** 見つけた抜けを正本に積む雛形（コピーして bottlenecks に足す） */
export function scaffoldBottleneckLine(o: {
  id: string;
  since: string;
  label: string;
  mustExample?: string;
  files?: ReflectBottleneck["files"];
}): string {
  const files = (o.files || ["background"]).map((f) => `"${f}"`).join(", ");
  const must = o.mustExample || "必須のコード断片";
  return [
    "  {",
    `    id: "${o.id}",`,
    `    since: "${o.since}",`,
    `    label: "${o.label}",`,
    `    must: [/${escapeRegExp(must)}/],`,
    `    files: [${files}],`,
    "  },",
  ].join("\n");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function formatGapSignals(signals: GapSignal[]): string {
  if (!signals.length) return "  （候補なし＝この窓の監査では新しい／再発の印は見つかっていない）";
  return signals
    .map((g, i) => {
      return [
        `  ${i + 1}. [${g.severity}/${g.kind}] ${g.label}`,
        `     層=${g.layer}  id=${g.id}`,
        `     証拠: ${g.evidence}`,
        `     次: ${g.next}`,
      ].join("\n");
    })
    .join("\n");
}
