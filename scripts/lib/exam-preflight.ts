// scripts/lib/exam-preflight.ts — 試験の依頼を積む時点の点検（純関数・LLM なし・費用0）
//
// 2026-11-15 作業員I（竹内さん 11/15「余計な試験をしないように具体的に細かく強化して、実際のブレインに質の高いデータを渡せるように」・統括役の数えの穴 2・3）:
//   今までは積んでから流す時に落ちていた:
//     ・作業ツリーに .env.local が無く、立ち上がりで落ちる（作業員H の3本）
//     ・見込みが上限（--cap-usd）を超え、流す前に止まる（h1115-keepaix-on の3本・fact-three-on-1113b）
//     ・前も今も解けない問題（q152 申込以降・q047 正解の書き方のずれ）＝比べに使えない
//     ・比べた問題が少なく「悪化0」が判断に使えない回（約6%）
//   → --add の時に全部確かめ、落ちる物は積まずに理由と直し方の案を出す。守りが無いのは積むが知らせる。
//   止める: EXAM_ADD_PREFLIGHT=off（今まで通り積む）／1本だけ通す: --force
// テスト: scripts/lib/__tests__/exam-preflight.test.ts
import { underUsable } from "./exam-queue-usable"; // 2026-12-24 作業員W2（#1588）: 積む前の「判断に使える形」の傘
import { isAuxLegLabel } from "./exam-matmiss-legs"; // 2026-12-30 W2（#1918 (a)）: 比べる脚でない回（下ごしらえ・入力の下見）の名の決め方は1か所

export type PreflightInput = {
  runner: string;
  cwd: string;
  /** cwd に .env.local があるか（呼ぶ側が見る） */
  hasEnvFile: boolean;
  /** .env.local のある試験の作業ツリー（替える案に出す・無ければ null） */
  fallbackCwd: string | null;
  ids: string[];
  guards: string[];
  /** 計画の見込み（前を作る分を含む） */
  planUsd: number;
  capUsd: number | null;
  /** 問題ごとの見込みの回数（揺れ4・安定1 等） */
  reps: Record<string, number>;
  unitUsd: number;
  /** 前も今も解けない問題（申込の門で外れた＝比べに使えない）→ 理由。積まない */
  unsolvable: Record<string, string>;
  /** 揺れの記録で n 回とも不合格の問題（直したい問題そのものの事がある＝積むが知らせる）→ 理由。2026-11-15 直近7日の依頼 281本に当てると、積まないにした時 123本が止まった＝直す狙いの問題を止めてしまう */
  neverPassed?: Record<string, string>;
  /** 掘り（--dig）は比べの数の線を見ない */
  dig?: boolean;
  /** 比べに要る最小の問題の数（既定 2・問題が1つだけの依頼は 1） */
  minCompare?: number;
};
/** drop＝積む前に外す問題（申込の門で外れた＝brain-exam が黙って飛ばす問題）。外した後の数で比べの線を見る */
export type PreflightResult = { go: boolean; blocks: string[]; warns: string[]; hints: string[]; comparable: string[]; drop: string[] };

export function preflightOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.EXAM_ADD_PREFLIGHT ?? "").trim().toLowerCase() !== "off";
}

/** 上限に入る分け方の案（問題を見込みの安い順に詰める） */
export function splitToCap(ids: string[], reps: Record<string, number>, unitUsd: number, capUsd: number, fixedUsd = 0): string[][] {
  const cost = (id: string) => (reps[id] ?? 1) * unitUsd * 2; // 前と今
  const parts: string[][] = [];
  let cur: string[] = [], sum = fixedUsd;
  for (const id of [...ids].sort((a, b) => cost(a) - cost(b))) {
    if (cur.length && sum + cost(id) > capUsd) { parts.push(cur); cur = []; sum = fixedUsd; }
    cur.push(id); sum += cost(id);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

export function preflightAdd(i: PreflightInput): PreflightResult {
  const blocks: string[] = [], warns: string[] = [], hints: string[] = [];
  const isExam = i.runner === "brain-exam";
  // ① 鍵（.env.local）
  if ((isExam || i.runner === "cmd") && !i.hasEnvFile) {
    blocks.push(`作業ツリーに .env.local が無い（立ち上がりで落ちる）: ${i.cwd}`);
    if (i.fallbackCwd) hints.push(`--cwd=${i.fallbackCwd} に替える（その作業ツリーを origin/main に揃えてから: cd ${i.fallbackCwd} && git fetch origin && git checkout --detach origin/main）`);
  }
  if (!isExam) return { go: !blocks.length, blocks, warns, hints, comparable: [], drop: [] };
  // ② 前も今も解けない問題（比べに使えない）
  const bad = i.ids.filter((id) => i.unsolvable[id]);
  const comparable = i.ids.filter((id) => !i.unsolvable[id]);
  // 2026-11-15: 直近7日の依頼に当てると、まるごと積まないにした時 38本が止まった＝外して積む（brain-exam は門で外れた問題を黙って飛ばしていた＝比べた問題が減っていた）
  if (bad.length) warns.push(`前も今も解けない問題を外して積む（比べに使えない）: ${bad.map((id) => `${id}（${i.unsolvable[id]}）`).join("・")}`);
  // ③ 比べられる問題の数
  const minC = i.minCompare ?? Math.min(2, i.ids.length);
  const targets = comparable.filter((id) => !i.guards.includes(id));
  if (!i.dig && targets.length + (i.guards.length ? 1 : 0) < minC) blocks.push(`両方で解ける問題が ${targets.length}問（守り ${i.guards.length}）＝比べた問題が少なく判断に使えない（${minC}問以上）`);
  // ④ 上限
  if (i.capUsd != null && i.planUsd > i.capUsd) {
    blocks.push(`見込み $${i.planUsd.toFixed(2)} が上限 $${i.capUsd.toFixed(2)} を超える（流す前に止まる）`);
    const parts = splitToCap(comparable, i.reps, i.unitUsd, i.capUsd);
    if (parts.length > 1 && parts.every((p) => p.length >= Math.min(2, minC))) hints.push(`${parts.length}本に分ける: ${parts.map((p) => `--only=${p.join(",")}`).join(" ／ ")}`);
    hints.push(`上限を --cap-usd=${(Math.ceil(i.planUsd * 10) / 10).toFixed(1)} に上げる`);
    const flaky = comparable.filter((id) => (i.reps[id] ?? 1) > 1);
    if (flaky.length) hints.push(`揺れる問題（回数 ${flaky.map((id) => `${id}×${i.reps[id]}`).join("・")}）を減らすか、夜の基準ができた後に流す（--night）`);
  }
  const np = i.ids.filter((id) => i.neverPassed?.[id] && !i.unsolvable[id]);
  if (np.length) warns.push(`記録では一度も合格していない問題（直す狙いでなければ比べに使えない）: ${np.map((id) => `${id}（${i.neverPassed![id]}）`).join("・")}`);
  // ⑤ 守り
  if (!i.guards.length && !i.dig) warns.push("守りの問題が無い（悪化0でも直していない所の悪化は見えない）。--only に道が安定した問題を1つ足すと守りになる");
  return { go: !blocks.length, blocks, warns, hints, comparable, drop: bad };
}

/** 揺れの記録から「前も今も解けない」を読む（直近の記録が n 回以上・一度も合格なし）。sig の形は exam-flake.sigOfRow（道|○✕|…） */
export function unsolvableFromObs(obs: ReadonlyArray<{ sig: string; at?: string }>, minN = 4): string | null {
  if (obs.length < minN) return null;
  const passes = obs.filter((o) => /\|○/.test(o.sig)).length;
  return passes === 0 ? `直近の記録 ${obs.length}回とも不合格` : null;
}

/**
 * 2026-12-09 作業員L2代目（統括役 13:12 ③・作業員C の数え q072・q077・q097・q113・q116・q119・q137・q150）:
 *   deepseek-all でブレインが null になり、直近の結果で一度も解けていない問題は比べに使えない（前も今も null＝「比べた問題が少ない」の回になる）。
 *   揺れの記録（brain-exam-flake）は null の回を残さないので、結果の口（exam-queue/results/*.out.log）の行で数える。
 *   EXAM_ADD_SKIP_BRAIN_NULL=on（既定 off）で積む前に外す（前も今も解けない問題と同じ扱い・--force で越える）
 */
export function skipBrainNullOn(env: Record<string, string | undefined> = process.env): boolean {
  // 2026-12-24 作業員W2（#1606 の空振り・30日 324本）: 当たった 7問×回が全部その回で比べられていた（効き0・害7）＝既定 off のまま（傘にも入れない）
  return String(env.EXAM_ADD_SKIP_BRAIN_NULL ?? "").trim().toLowerCase() === "on";
}
/**
 * 2026-12-09 作業員L2代目（統括役 14:27「比べた問題が少ない」の根の細分化）: 昼の6本のうち3本（on3d-p2b・movein-p2・areaunread-p1）で、
 *   自動で足した守りの q187 が「正解が従業員の番（spec の writer:employee）」＝brain-exam が回さない問題だった。一度も回らず、両方で解いた数の分母にだけ入る
 *   （areaunread-p1 は q187 を除けば 4/4＝全部比べられていた）。EXAM_ADD_SKIP_EMPLOYEE（12/24 から既定 on・=off で止める）で、守りの候補と狙いから外す（積む前の関所）
 */
export function skipEmployeeOn(env: Record<string, string | undefined> = process.env): boolean {
  // 2026-12-24 作業員W2（#1606 の空振り・30日 324本）: 外す 28問×回が全部「両方なし」＝害0・使えない 198→186 ⇒ 既定 on（=off か傘 EXAM_QUEUE_USABLE=off で止める）
  return underUsable("EXAM_ADD_SKIP_EMPLOYEE", env);
}
/** spec の中で正解が従業員の番の問題（brain-exam が --include-employee 無しでは回さない物・純関数） */
export function employeeIdsOf(spec: ReadonlyArray<{ id: string; writer?: string | null }>): Set<string> {
  return new Set(spec.filter((s) => s.writer === "employee").map((s) => String(s.id)));
}
/**
 * 2026-12-31 統括役（台帳 #2173・KB be7569b1）: 係の cmd の依頼（--runner=cmd --cmd="scripts/brain-exam.ts --only=…"）は、積む前の関所
 *   （正解が従業員の番の問題を外す・job.runner === "brain-exam" の時だけ）を通らなかった。12/31 の shd1231-off/bp/bare/img の4本は
 *   --only の問題が全部従業員の番＝brain-exam が1問も回さず（口に「回す前の確かめ: 0問・」）、係の判定は「流し終えた（採点は依頼者）」になった
 *   （直近14日の口 468本のうち 0問はこの4本だけ・費用 0）。cmd の brain-exam の --only を同じ名簿で見る（純関数）。
 *   all＝全部が従業員の番（積まない）・hit＝当たった問題（一部なら知らせだけ）。--include-employee があれば見ない
 */
export function cmdEmployeeSkipOf(args: ReadonlyArray<string>, ids: ReadonlyArray<string>, employee: ReadonlySet<string>): { hit: string[]; all: boolean } {
  if (args.includes("--include-employee")) return { hit: [], all: false };
  const hit = ids.filter((id) => employee.has(id));
  return { hit, all: ids.length > 0 && hit.length === ids.length };
}
/**
 * cmd の字の --only=<ids> を ids に置き換える（純関数・#2173 の「一部なら外して積む」）。依頼の字に回らない問題を残すと、
 *   後で依頼を読む所が「試した問題」に数える。引用符つき・2か所以上・残りが空の時は null（置き換えない＝知らせだけ）
 */
export function cmdWithOnly(cmd: string, ids: ReadonlyArray<string>): string | null {
  const s = String(cmd ?? "");
  if (!ids.length || [...s.matchAll(/(^|\s)--only=/g)].length !== 1) return null;
  const re = /(^|\s)--only=([^\s"']+)(?=\s|$)/;
  if (!re.test(s)) return null;
  return s.replace(re, (_m, pre: string) => `${pre}--only=${ids.join(",")}`);
}
/** 係の cmd の口（今回の分）の brain-exam の「回す前の確かめ: N問・」を数える（純関数）。zero＝0問の回・runs＝確かめの行のある回 */
export function cmdZeroProblemRuns(text: string): { zero: number; runs: number } {
  const all = [...String(text ?? "").matchAll(/回す前の確かめ: (\d+)問・/g)];
  return { zero: all.filter((m) => m[1] === "0").length, runs: all.length };
}
/** 0問の回があれば係の判定の文に出す（純関数）。全部が0問なら「0問（…）」＝使えない試験（exam-unusable の no_result）・一部なら後ろに数を足す */
export function cmdVerdictWithZero(verdict: string, z: { zero: number; runs: number }): string {
  if (!z.zero) return verdict;
  if (z.zero === z.runs) return "0問（brain-exam が1問も回さなかった＝問題が全部外れた・採点なし）";
  return `${verdict}・うち brain-exam の 0問の回 ${z.zero}/${z.runs}本`;
}
export type RowMark = { id: string; pass: boolean; brainNull: boolean; label: string; atMs: number; /** 網で止まった null（審査の事情で brain_full が Claude に回り deepseek-all の歯止めで止まった） */ screenStop?: boolean };
/** 試験の口の1行（「✕ q097#1 […] … 失敗: ブレインが null」・レーン付きは「[YUMA4] ✕ …」）を読む（純関数）。合わない行は null */
export function parseRowMark(line: string): { id: string; pass: boolean; brainNull: boolean } | null {
  // 12/09: 「○ q326#1【brain_full から違う】 […]」のように回の番号の直後に【】が付く行もある（空白なし）
  const m = line.match(/^(?:\[[^\]]{1,20}\] )?([○✕]) (q\d+)#\d+[ 【]/);
  if (!m) return null;
  return { id: m[2], pass: m[1] === "○", brainNull: m[1] === "✕" && /失敗: ブレインが null/.test(line) };
}
/**
 * 2026-12-09 作業員L2代目（統括役: 作業員D の見つけ・null の元は審査の事情の網 screeningSensitiveSignal で brain_full が Claude に回り deepseek-all で止まった）:
 *   口の全文から行を読み、null の行が「網で止まった null」かを付ける（純関数）。レーンごとに「[llm-alt] 本文に審査の事情」の brain_full の行（conversationId 付き）を覚え、
 *   そのレーンの次の行が null なら網の null。レーンは「レーン（…）: 4本 YUMA2（d040f80a・…」の行で会話の頭8文字と名を結ぶ（レーン1本の口は名なしの1本）。
 *   「=== テスト「」の行（前〔main〕と今の区切り）でレーンを組み直す
 */
/**
 * 2026-12-10 作業員C（統括役の頼み・「前の基準なし」の根）: 網の null の元はブレインの主な2つの呼び出し（brain_full・brain_fresh）。
 *   12/09 の晩は brain_fresh の網（こちらの材料の欄の「出所」に当たる）で前も今も null の17問が「前の基準なし」と出ていた（試験の無駄）。
 *   brain_fresh も網の null に数える。戻す EXAM_SCREEN_ROUTES=brain_full（カンマ区切りで名札を並べる）
 */
export function screenRoutes(env: Record<string, string | undefined> = process.env): string[] {
  const v = String(env.EXAM_SCREEN_ROUTES ?? "").trim();
  return (v ? v.split(",") : ["brain_full", "brain_fresh"]).map((x) => x.trim()).filter(Boolean);
}
/** 網の行の名札が数える名札か（純関数・名札は env で決める） */
export function screenRouteOf(line: string, routes: readonly string[] = screenRoutes()): string | null {
  const r = line.match(/"route":"([^"]+)"/)?.[1] ?? "";
  return routes.includes(r) ? r : null;
}
/**
 * 2026-12-30 W2（#1918 (a)・統括役 12/30 13時台「(a) strict のまま・null と取り違えの数えは下ごしらえを外して m・a・g だけ → OK です」）:
 *   口の行が回の頭なら、その回が比べる脚でない回（下ごしらえ -prep・-prep-main/on・入力の下見 -probe-off/on＝わざと LLM を呼ばない回・null は仕組みどおり）かを返す（純関数）。
 *   回の頭は「=== テスト「brain-exam-<名>」」（名は exam-matmiss-legs.isAuxLegLabel で見る）。係の頭（=== <時刻> …）は回の外＝false。回の頭でない行は null（今の回のまま）。
 *   12/28 の晩の口: 全部 on のブレインが null 97 のうち 94・main の 193 のうち 188 が下ごしらえの回の行だった（r1918 の突き合わせ）
 */
export function auxSectionOf(line: string): boolean | null {
  if (line.startsWith("=== テスト「")) { const m = line.match(/^=== テスト「brain-exam-([^」]+)」/); return !!m && isAuxLegLabel(m[1]); }
  if (/^=== \d{4}-\d{2}-\d{2}T/.test(line)) return false;
  return null;
}
/** stats（2026-12-30 W2・#1918 (a)）: 比べる脚でない回の行（数えなかった行）の数を足す＝黙って外さない */
export function parseRowMarksText(text: string, stats?: { aux: number }): Array<{ id: string; pass: boolean; brainNull: boolean; screenStop: boolean }> {
  const laneOf = new Map<string, string>();
  const pending = new Set<string>();
  // 2026-12-12 作業員R3（統括役の頼み）: 実物の口では「レーン（…）」の行が「=== テスト「」の行より前に出る。
  //   前は区切りで名の表を消していたので、名の表が空のまま全部のレーンを1本（""）として扱い、別のレーンの網の行で null を網の止まりと付け違えていた。
  //   区切りでは、区切りの前に「レーン（」の行が出ていない時だけ名の表を消す（レーン1本の口・名の無い区切り）。待ちの網は区切りで消す
  let laneFresh = false;
  let aux = false;
  const out: Array<{ id: string; pass: boolean; brainNull: boolean; screenStop: boolean }> = [];
  for (const l of text.split(/\r?\n/)) {
    const ax = auxSectionOf(l);
    if (ax !== null) aux = ax;
    if (l.startsWith("=== テスト「")) { if (!laneFresh) laneOf.clear(); laneFresh = false; pending.clear(); continue; }
    if (l.startsWith("レーン（")) { laneOf.clear(); pending.clear(); laneFresh = true; for (const m of l.matchAll(/(YUMA\d*)（([0-9a-f]{8})/g)) laneOf.set(m[2], m[1]); continue; }
    if (l.includes("本文に審査の事情") && screenRouteOf(l)) { const c = l.match(/"conversationId":"([0-9a-f]{8})/)?.[1] ?? ""; pending.add(laneOf.size ? (laneOf.get(c) ?? "") : ""); continue; }
    const r = parseRowMark(l);
    if (!r) continue;
    // 比べる脚でない回（下ごしらえ・入力の下見）の行は数えない（レーンの名の表と待ちの網は回の頭で組み直すので、ここで捨てても次の回に残らない）
    if (aux) { if (stats) stats.aux++; continue; }
    const lane = laneOf.size ? (l.match(/^\[([^\]]{1,20})\] /)?.[1] ?? "") : "";
    out.push({ ...r, screenStop: r.brainNull && pending.has(lane) });
    pending.delete(lane);
  }
  return out;
}
/**
 * 直近の結果で「ブレインが null で一度も解けていない」問題（純関数）。問題ごとに新しい順 last 件（既定 8）を見て、
 *   合格 0・null が minNull 回（既定 2）以上・null が半分以上の時だけ外す。1本の依頼の中の前（main）と今の2回も数える（別のコードで2回とも null＝問題の側の欠け・12/09 movein-p1 の q097・q150）
 */
export function brainNullNeverSolved(marks: ReadonlyArray<RowMark>, ids: ReadonlyArray<string>, o: { last?: number; minNull?: number } = {}): Record<string, string> {
  const last = o.last ?? 8, minNull = o.minNull ?? 2;
  const out: Record<string, string> = {};
  for (const id of ids) {
    // 網で止まった null は数えない（写しで伏せれば解ける・統括役 12/09）
    const mine = marks.filter((m) => m.id === id && !m.screenStop).slice().sort((a, b) => b.atMs - a.atMs).slice(0, last);
    if (!mine.length || mine.some((m) => m.pass)) continue;
    const nulls = mine.filter((m) => m.brainNull);
    const labels = new Set(nulls.map((m) => m.label));
    if (nulls.length >= minNull && nulls.length * 2 >= mine.length) out[id] = `直近の結果 ${mine.length}回で合格 0・ブレインが null ${nulls.length}回（${labels.size}本の依頼）`;
  }
  return out;
}

/** 夜の基準に入れる問題: 前を作る分で流す前に止まった依頼（直近 days 日・結果の verdict が「流す前に止めた」）の問題（穴1） */
export function stoppedForBaseIds(results: ReadonlyArray<{ label?: string; verdict?: string; at?: string; only?: string }>, o: { nowMs: number; days?: number }): string[] {
  const since = o.nowMs - (o.days ?? 2) * 86_400_000;
  const s = new Set<string>();
  for (const r of results) {
    if (!/^流す前に止めた/.test(String(r.verdict ?? ""))) continue;
    if (r.at && Date.parse(r.at) < since) continue;
    for (const id of String(r.only ?? "").split(",")) if (id.trim()) s.add(id.trim());
  }
  return [...s].sort();
}
