// scripts/lib/det-audit-verdict.ts — 決定論の当て直し（LLM なし・費用0）の結果を、係の試験の結果と同じ置き場・同じ判定の1行で書く口
//
// 2026-12-24 作業員W1（統括役の頼み・束F/G 25本の確かめの道の「分け1」）:
//   出口の決定論・決まった計算のスイッチ（AIX_BRAIN_AIM_NUDGE・STAR_SENT_LIKE・PREF_MAP_EQUIP・PREF_MAP_AIX_ABOUT・TWO_MESSAGE_SEND_TEMPLATE の席）は
//   LLM の試験の道具に乗らず、当て直しの台本（scripts/audit-*.ts）が画面に数を出すだけだった＝段上げの表（exam-queue/results/<label>.json の verdict）に
//   証拠が残らず、「作ったまま off」の山から出る道が無かった（流れの詰まり）。
//   ここで当て直しの数（比べた数・悪化の番・直った番）から判定の1行を作り、results/<label>.json と results.md に係と同じ形で書く。
//   判定の言葉は試験の土台の表（exam-foundation.verdictClassOf）がそのまま読む形: 「確かな悪化0・…」「確かな悪化 N（…）」「比べた問題が少ない（…）」。
//   12/05 の決め（記録だけ・出口の決定論は Claude の確かめが要らない）の範囲の物だけに使う＝ claudeExempt に理由を書く。LLM の材料を変えるスイッチには使わない。
//   自動で on にする道（audit-night-results の --apply）は依頼の控え（brain-exam）が無い結果を読まない＝ここで書いた物で自動では段が上がらない（段は統括役が決める）。
// 個人情報: 悪化の番は id8・日付・AIX の種類だけ（お客様の文・名前は入れない）。
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const DET_MIN_COMPARED = 3;
export const DET_RUNNER = "det-audit";
export type DetWorse = { id: string; why: string };
export type DetAuditInput = {
  label: string; owner: string; switch: string;
  /** 当て直しの元（台本と範囲） */ source: string;
  /** 比べた数（当て直した番の数） */ compared: number;
  /** 悪化の番（決めた線を越えた番） */ worse: readonly DetWorse[];
  /** 直った番（効き） */ fixed: readonly string[];
  /** 悪化の線（何を悪化に数えたか・1行） */ line: string;
  /** Claude の確かめが要らない理由（12/05 の決めのどれか） */ claudeExempt: string;
  minCompared?: number; at?: string; note?: string;
};
export type DetResult = {
  label: string; owner: string; switch: string; runner: typeof DET_RUNNER; usd: 0; verdict: string;
  worseSure: DetWorse[]; better: number; compared: number; source: string; line: string; claudeExempt: string; at: string; note?: string;
};

export const DET_LABEL_RE = /^det-[a-z0-9][a-z0-9-]{2,60}$/;

/** 判定の1行（純関数・verdictClassOf が読む形） */
export function detVerdictLine(i: Pick<DetAuditInput, "compared" | "worse" | "fixed" | "minCompared">): string {
  const min = i.minCompared ?? DET_MIN_COMPARED;
  const tail = `比べた ${i.compared}・直った ${i.fixed.length}・決まった計算（当て直し・LLM なし）`;
  if (i.compared < min) return `比べた問題が少ない（${i.compared} < ${min}・決まった計算）`;
  if (i.worse.length) return `確かな悪化 ${i.worse.length}（${i.worse.slice(0, 3).map((w) => `${w.id}[${w.why}]`).join("・")}）・${tail}`;
  return `確かな悪化0・${tail}`;
}

/** 結果の json（純関数）。label は det- で始める（係の試験の label と取り違えない） */
export function detResultOf(i: DetAuditInput): DetResult {
  if (!DET_LABEL_RE.test(i.label)) throw new Error(`label は det- で始める英小文字・数字・ハイフン（${i.label}）`);
  if (!i.switch.trim()) throw new Error("switch が空");
  if (!i.claudeExempt.trim()) throw new Error("claudeExempt が空（12/05 の決めの範囲の物だけに使う）");
  if (!Number.isFinite(i.compared) || i.compared < 0) throw new Error(`compared が数でない（${i.compared}）`);
  return {
    label: i.label, owner: i.owner, switch: i.switch, runner: DET_RUNNER, usd: 0, verdict: detVerdictLine(i),
    worseSure: i.worse.map((w) => ({ id: w.id, why: w.why })), better: i.fixed.length, compared: i.compared,
    source: i.source, line: i.line, claudeExempt: i.claudeExempt, at: i.at ?? new Date().toISOString(), ...(i.note ? { note: i.note } : {}),
  };
}

/** results.md の1行（係の cmd の行と同じ列: 時刻・スイッチ・持ち主・label・判定・合格の変化・良くなった・費用） */
export function detResultsMdLine(r: DetResult): string {
  return `| ${r.at.slice(0, 16)} | ${r.switch} | ${r.owner} | ${r.label} | ${r.verdict.replace(/\|/g, "／")} | 当て直し ${r.compared} | 直った ${r.better} | $0 |`;
}

/** 書く（results/<label>.json と results.md）。係が書いた結果（runner が det-audit でない）は決して上書きしない。同じ label の当て直しは force の時だけ */
export function writeDetResult(resultsDir: string, r: DetResult, o: { force?: boolean } = {}): { file: string; overwrote: boolean } {
  const file = join(resultsDir, `${r.label}.json`);
  let overwrote = false;
  if (existsSync(file)) {
    let prev: { runner?: string } | null = null;
    try { prev = JSON.parse(readFileSync(file, "utf8")) as { runner?: string }; } catch { prev = null; }
    if (prev?.runner !== DET_RUNNER) throw new Error(`${r.label}.json は係の結果（runner=${prev?.runner ?? "?"}）＝上書きしない`);
    if (!o.force) throw new Error(`${r.label}.json はもうある（当て直し）＝上書きは --force`);
    overwrote = true;
  }
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(file, JSON.stringify(r, null, 1));
  appendFileSync(join(resultsDir, "results.md"), detResultsMdLine(r) + "\n");
  return { file, overwrote };
}

/** 分け1の5本のつなぎ方の表（どの台本の数を、何を悪化・何を直ったとして渡すか）。1311 だけ台本につないだ（12/24）・残りは表だけ */
export const DET_AUDIT_WIRING: ReadonlyArray<{ ledger: number; switch: string; script: string; compared: string; worse: string; fixed: string; wired: boolean }> = [
  { ledger: 1311, switch: "AIX_BRAIN_AIM_NUDGE", script: "scripts/audit-aix-aim-nudge.ts --write-verdict=det-…", compared: "竹内さん本人の AIX の2通目で締めの行がある通", worse: "竹内さんが誘いを入れなかった通に添えた（誤添え）・竹内さんと違う向きを添えた", fixed: "竹内さんが入れた誘いと同じ一言を添えた", wired: true },
  { ledger: 379, switch: "STAR_SENT_LIKE", script: "scripts/audit-star-sent-like.ts", compared: "像のある🌟の回", worse: "スタッフの🌟との1位一致が当たり→外れになった回", fixed: "外れ→当たりになった回", wired: false },
  { ledger: 1233, switch: "PREF_MAP_EQUIP", script: "（新しく）pickup-rejudge-equipment を過去のピックアップに off/on で当て直す", compared: "地図のあるお客様のピックアップの候補", worse: "スタッフが実際に送った物件（sent_properties）を外した", fixed: "スタッフが送らなかった物件を外した", wired: false },
  { ledger: 1235, switch: "PREF_MAP_AIX_ABOUT", script: "（新しく）api/aix/pref-equipment の先入れを過去の AIX【物件について】に当て直す（照らす元は aix_usage_logs.picker_choices・prefill の列）", compared: "地図のあるお客様の【物件について】の送信", worse: "送った文に無い設備を先入れした（スタッフが消す手間）", fixed: "送った文の設備を先入れできた", wired: false },
  { ledger: 421, switch: "TWO_MESSAGE_SEND_TEMPLATE（席の部分だけ）", script: "scripts/two-msg-shape-eval.ts", compared: "物件を送る AIX の番（two-msg-shapes.json）", worse: "竹内さんの型（AIX だけ・AIX→返信）に入らない席を作った", fixed: "竹内さんの AIX→返信 の番に席を作れた", wired: false },
];
