// scripts/lib/realmiss-auto.ts — 毎晩の本物の外れの表（main・全部 on）を係が自分で積む／積まれなかった晩と壊れた晩を数える（台帳 #1707・LLM なし・DB なし）
//
// 2026-12-25 作業員W2（台帳 #1707・統括役 12/25 4時「係が22時に合流の後の版で realmiss-table-run の2組（main・全部 on）を自分で積み、流す前に測れない問題
//   （材料の欠け #1698・審査の事情）を費用0で数えて線より下なら積まない（#1669 ②）。積まれなかった晩・壊れた晩は朝の報告の一番上と流れの点検に」の私の要約・
//   KB dcf0dfa4 ④・竹内さんの決め 12/23 a42e7458「試験の物差しは本物の外れの表1つ・毎晩 main と作った直しを全部 on を比べる」）:
//   ①形: 晩ごとに1回の分かれ道（積む／人が積んだので積まない／関所で止める／積めなかった）→ 合流は「その晩の2組の結果」＝朝の報告と流れの点検が同じ物を読む
//   ②前提: 12/25 までの14晩で試験0回の晩が5。表を積んでいたのは人（統括役・作業員）だけ＝人が積まない晩は流れず、流れなかった事も朝に出なかった。
//      入口は晩の窓（JST 22時〜翌2時・合流の push は 21:45 まで）。出口は2組の結果（exam-queue/results/rt-{main,on}-MMDD.json）と比べ（realmiss-uncomparable.json）
//   ③入れ物: 係の印（exam-cache/realmiss-auto/<晩>.json・1晩1つ）＝分かれ道のどれを通ったかと訳。結果の読みは係の結果のファイル（cmd の依頼の終わりに係が書く）
//   ④スイッチ: EXAM_REALMISS_AUTO（既定 on＝積む・shadow＝数えて印だけ・off＝積まない）・窓 EXAM_REALMISS_AUTO_HOUR（既定 22）〜EXAM_REALMISS_AUTO_LAST_HOUR（既定 2）・
//      晩ごとに止める印のファイル exam-cache/realmiss-auto/skip-<晩>（係を起こし直さずに止める）
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { nightKeyOf } from "./exam-night-jobs";
import type { QueueJobLite } from "./exam-cost-gate"; // 2026-12-31 W2（#1918 ①）: --add の関所が数える形（型だけ）
// 2026-12-30 W2（#1918 (c)）: 晩ごとの控え（exam-cache/realmiss-night/<晩>.json）と3つの状態（比べた 0＝赤・一部落ち＝黄・流れた＝緑）
import { missCostText, nightMissRotText, readRealmissNight, realmissNightStateOf, REALMISS_PARTIAL_RED, REALMISS_PARTIAL_WINDOW, type RealmissNightRecord } from "./realmiss-night";

type Env = Record<string, string | undefined>;
const H = 3_600_000, D = 24 * H;

export const REALMISS_AUTO_DIR = "realmiss-auto";
/** 本物の外れの表を毎晩流すと決めた晩（竹内さん 12/23 KB a42e7458）。これより前の晩は数えない */
export const REALMISS_SINCE_NIGHT = "2026-12-23";
/** 朝の報告と流れの点検が数える晩の数 */
export const REALMISS_TALLY_NIGHTS = 14;
/** 積めなかった時に同じ晩で試す回数と間（分） */
export const REALMISS_AUTO_MAX_TRIES = 3;
export const REALMISS_AUTO_RETRY_MIN = 20;
/** 関所の終わりの番号: 0＝積む・3＝積まない（測れない問題が線より下）・それ以外＝読めない（積めなかった） */
export const REALMISS_GATE_HOLD_CODE = 3;
/** 2026-12-26 統括役（12/26 の晩 rt-main-1226）: --add が断った時の理由の1行。Node の捕まえない例外は終わりの2行が「at …」と「Node.js v…」になり、
 *  印に理由（晩の上限で積まない 等）が出なかった＝「Error: 」の行を先に取る（元の行の写しにも同じ言葉が出るのでそちらは取らない）。
 *  無ければ at と Node.js の行を除いた終わりの2行。240字まで */
export function addRefusalLineOf(text: string): string {
  const ls = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const err = ls.find((l) => /^[A-Za-z]*Error:\s/.test(l));
  const why = err ? err.replace(/^Error:\s*/, "") : ls.filter((l) => !/^at\s/.test(l) && !/^Node\.js v\d/.test(l)).slice(-2).join("／");
  return why.slice(0, 240);
}

export type RealmissAutoMode = "on" | "shadow" | "off";
export function realmissAutoMode(env: Env): RealmissAutoMode {
  const v = (env.EXAM_REALMISS_AUTO ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "shadow" ? "shadow" : "on";
}
const hourOf = (v: string | undefined, d: number) => { const n = Number((v ?? "").trim()); return (v ?? "").trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : d; };
export function realmissAutoWindow(env: Env): { start: number; end: number } {
  return { start: hourOf(env.EXAM_REALMISS_AUTO_HOUR, 22), end: hourOf(env.EXAM_REALMISS_AUTO_LAST_HOUR, 2) };
}
const jstHour = (ms: number) => new Date(ms + 9 * H).getUTCHours();
export function inRealmissWindow(nowMs: number, w: { start: number; end: number }): boolean {
  const h = jstHour(nowMs);
  return w.start <= w.end ? h >= w.start && h < w.end : h >= w.start || h < w.end;
}
/** 晩の鍵（JST の日付を12時で切った日・exam-night-jobs と realmiss-table-run の nightDay と同じ式）の MMDD と2組の名前 */
export function nightLabelsOf(key: string): { mmdd: string; main: string; on: string } {
  const mmdd = key.slice(5).replace("-", "");
  return { mmdd, main: `rt-main-${mmdd}`, on: `rt-on-${mmdd}` };
}
/** 晩の始まり（その日の JST 22時）と終わり（翌朝 JST 9時＝朝の報告の窓の終わり） */
export const nightStartMs = (key: string) => Date.parse(`${key}T13:00:00Z`);
export const nightEndMs = (key: string) => Date.parse(`${key}T00:00:00Z`) + D;
const prevKey = (key: string) => new Date(Date.parse(`${key}T00:00:00Z`) - D).toISOString().slice(0, 10);

export type RealmissAutoStatus = "stacked" | "human" | "held" | "shadow" | "failed";
/** netWhere＝網の当たりの内訳（場面の文・条件の欄・前の回の止まり・2026-12-25 W2 #1669 ②・前の版の印には無い） */
export type RealmissGateCounts = { total: number; net: number; material: number; measurable: number; prepUnran: number; prepMode: string; netWhere?: { scene: number; pc: number; history: number } };
export type RealmissAutoMark = {
  key: string; at: string; status: RealmissAutoStatus; why?: string; tries?: number;
  labels?: { main: string; on: string }; head?: string | null; gate?: RealmissGateCounts | null; added?: Array<{ label: string; code: number | null }>;
  /** 2026-12-31 W2（#1918 ①）: 晩の残りに合わせた2組の上限（planned＝関所が書いた上限・main／on＝積んだ上限・scale＝同じ比・leftUsd＝積む前の晩の残り・前の版の印には無い） */
  caps?: RealmissPairCaps | null;
  /** 2026-12-31 W2（#1918 ①）: 全部 on が断られて列から戻した main のファイルの名（withdrawn/ の中・後ろに PAIR_UNDO_SUFFIX） */
  undone?: string | null;
};
export type RealmissPairCaps = { planned: { main: number; on: number }; main: number; on: number; scale: number; leftUsd: number | null };
/** 決まった印（同じ晩はもう試さない）。failed は回数と間を見てもう一度 */
const FINAL: ReadonlySet<RealmissAutoStatus> = new Set(["stacked", "human", "held", "shadow"]);

/** 積む時か（純関数）: 窓の内・その晩の決まった印が無い・積めなかった回は間を空けて3回まで */
export function realmissAutoDue(mark: RealmissAutoMark | null | undefined, nowMs: number, env: Env): { due: boolean; key: string; why: string } {
  const key = nightKeyOf(nowMs);
  if (realmissAutoMode(env) === "off") return { due: false, key, why: "EXAM_REALMISS_AUTO=off" };
  if (!inRealmissWindow(nowMs, realmissAutoWindow(env))) return { due: false, key, why: "窓の外" };
  if (!mark || mark.key !== key) return { due: true, key, why: "この晩はまだ" };
  if (FINAL.has(mark.status)) return { due: false, key, why: `この晩は済み（${mark.status}）` };
  if ((mark.tries ?? 1) >= REALMISS_AUTO_MAX_TRIES) return { due: false, key, why: `積めなかった回が ${mark.tries} 回＝この晩は試さない` };
  const at = Date.parse(mark.at);
  if (Number.isFinite(at) && nowMs - at < REALMISS_AUTO_RETRY_MIN * 60_000) return { due: false, key, why: "積めなかった回の間を空ける" };
  return { due: true, key, why: `積めなかった回の後（${mark.tries ?? 1}回目の後）` };
}

/**
 * 人（統括役・作業員）がその晩の表を積んだか（純関数）: 列・済み・結果・取り下げの置き場の名前に、その晩の2組の名前（後ろに1字まで＝rt-main-1224r）がある。
 *   列の名は「<積んだ時刻>-rt-main-1224.json」（.claimed・.skipped-* 等が付く）・結果は「rt-main-1224.json」「rt-main-1224.out.log」。別の組（rt-main-1224-sit 等）は数えない
 */
export function humanStackedLabels(names: readonly string[], mmdd: string): string[] {
  const re = new RegExp(`(?:^|-)(rt-(?:main|on)-${mmdd}[a-z]?)(?:\\.json|\\.out\\.log)`);
  // 2026-12-31 W2（#1918 ①）: 係が列から戻した main（後ろに PAIR_UNDO_SUFFIX）は人が積んだ物でも積まれた組でもない＝その晩のうちに積み直せる
  return [...new Set(names.filter((n) => !n.endsWith(PAIR_UNDO_SUFFIX)).map((n) => n.match(re)?.[1]).filter((x): x is string => !!x))].sort();
}
/**
 * 2026-12-26 統括役（#1707・竹内さんの決め a42e7458「試験の物差しは本物の外れの表1つ・毎晩」）: 晩の上限の取り分（純関数）。
 *   12/26 の晩は、昼に積んだ他の依頼が先に $8.05 を数え、22時の表の2組（$3.5 ずつ）が晩の上限 $10 で断られた（統括役が順を入れ替えて積み直した）。
 *   その晩の表が積まれる前は、費用のある他の依頼の積む前の関所で、晩の上限から表の取り分（EXAM_REALMISS_AUTO_CAP_USD・無ければ $7）を先に引く。
 *   0 になる時: 表の依頼そのもの（rt-main／rt-on-<MMDD>・後ろに1字まで）・EXAM_REALMISS_AUTO=off・EXAM_REALMISS_RESERVE=off・
 *     その晩の印が済み（stacked・human・held・shadow）か積めなかった回が上限・その晩の窓の終わり（既定 翌2時）を過ぎた。
 *   2組のうち1組だけ積まれていれば半分（積まれた組の費用は依頼の側で数える）
 */
export function realmissReserveUsd(x: { label: string; nightKey: string; nowMs: number; env: Env; names: readonly string[]; mark: RealmissAutoMark | null | undefined }): { usd: number; why: string } {
  if (realmissAutoMode(x.env) === "off") return { usd: 0, why: "EXAM_REALMISS_AUTO=off" };
  if ((x.env.EXAM_REALMISS_RESERVE ?? "").trim().toLowerCase() === "off") return { usd: 0, why: "EXAM_REALMISS_RESERVE=off" };
  const lab = nightLabelsOf(x.nightKey);
  if (new RegExp(`^rt-(?:main|on)-${lab.mmdd}[a-z]?$`).test(x.label)) return { usd: 0, why: "表の依頼そのもの" };
  const m = x.mark && x.mark.key === x.nightKey ? x.mark : null;
  if (m && (FINAL.has(m.status) || (m.tries ?? 1) >= REALMISS_AUTO_MAX_TRIES)) return { usd: 0, why: `その晩の表は ${m.status}（${m.tries ?? 1}回目）` };
  const w = realmissAutoWindow(x.env);
  // 晩の鍵の日の JST 0時から数える（12時より前の時は翌日・inRealmissWindow と同じく終わりの時ちょうどは外）
  const endMs = Date.parse(`${x.nightKey}T00:00:00Z`) - 9 * H + (w.end >= 12 ? w.end : w.end + 24) * H;
  if (!(x.nowMs < endMs)) return { usd: 0, why: "その晩の表の窓を過ぎた" };
  const capEnv = Number(x.env.EXAM_REALMISS_AUTO_CAP_USD ?? "");
  const cap = Number.isFinite(capEnv) && capEnv > 0 ? capEnv : 7;
  const got = new Set(humanStackedLabels(x.names, lab.mmdd).map((l) => (l.startsWith("rt-main-") ? "main" : "on")));
  if (got.size >= 2) return { usd: 0, why: "その晩の表の2組は積まれた" };
  return got.size === 1 ? { usd: cap / 2, why: `その晩の表の ${got.has("main") ? "on" : "main"} の組がまだ` } : { usd: cap, why: "その晩の表がまだ積まれていない" };
}

// ─── 2026-12-31 作業員W2（台帳 #1918 ①②・統括役 12/31 03:42「表の2組は両方積むか両方積まない」「係が直接書く夜の基準も同じ関所」・KB 9e0ef8e5） ───
//   12/29・12/30 の晩とも、22:05 に main を積んだ直後に全部 on が晩の上限で断られた（12/29 $9.70＋$3.50・12/30 $7.02＋$4.02 ＞ $10）＝main だけ流れて比べる相手が無く、
//   main の額が無駄になった（印 realmiss-auto/<晩>.json の added の on が code 1）。--add の関所は1本ずつ数えるので、2組の合計が入るかは main を積む前に誰も見ていなかった。
//   ① 係は main を積む前に晩の残り（--add と同じ数え）を見る: 2組の上限の合計が入ればそのまま・入らなければ2組とも同じ比で縮めて両方積む・
//      縮めると2組で REALMISS_PAIR_MIN_USD に届かない晩は両方 held。数えた後に別の依頼が入って on が断られた時は main を列から戻す（印は failed＝間を空けて積み直す）
//   ② 係が直接書く夜の基準（night-base-<日>・--add を通らない）も、表の取り分を先に引いた残りに収める（入らなければ上限を縮める・縮めても小さすぎれば積まない）
/** 2組の上限の合計の最小（縮めてもこれに届かない晩は両方 held）。main の外れの1問 約 $0.03（晩の控えの mainMissPerProblemUsd）・全部 on は約 1.35倍
 *  ＝1問の対 約 $0.07 で約14問（竹内さんの基準で比べる線 10問 REALMISS_STD_MIN を越える見込みの最小。それより小さい対は比べに足りないまま額だけ使う） */
export const REALMISS_PAIR_MIN_USD = 1;
/** 係が自分で積む依頼（夜の基準）を縮める時の最小（夜の基準の1問の数え＝4回×$0.03×0.35 約 $0.04 の約5問分） */
export const REALMISS_AUTO_JOB_MIN_USD = 0.2;
/** 列から戻した main のファイルの名の後ろ（人が積んだ印と表の取り分の数えに入れない＝同じ晩のうちに積み直せる） */
export const PAIR_UNDO_SUFFIX = ".pair-undo";
/**
 * 2027-01-02 作業員W2（台帳 #2253・#1649・統括役 01/02 7時台の決め「イ＋カ」）: 係が毎晩積む本物の外れの表の2組（rt-main・rt-on）の priority。
 *   係の並びは priority の小さい方が先（exam-conductor-core.compareJobs・6時間ごとに −1・夜の基準の 9 はいちばん後）。
 *   01/01 の晩は既定の 5 のまま積み、後から priority 1 で積まれた依頼4本と、朝から待って年を取った依頼に毎回負けて一度も流れなかった（【線】の7晩が1晩ずれた）。
 *   0＝費用0の晩の仕事（22:07〜01時台）の後の試験の1本目に、main→on の順で続けて流れる（2組は同じ値・同じ大きさ・積んだ順＝main が先）。
 *   続けて流れる事が、対の後ろ（rt-on）を前の組（rt-main）と同じ版で流す守り（exam-worktree-sync.decidePairPin・EXAM_PAIR_PIN）の前提。値はここ1か所
 */
export const REALMISS_TABLE_PRIORITY = 0;
/** 2組を積む exam-conductor --add の priority の引数（realmiss-table-run.tableAddArgv が2組とも同じ物を使う） */
export const tablePriorityArg = (p: number = REALMISS_TABLE_PRIORITY): string => `--priority=${p}`;
/** --add の関所は依頼を1本ずつ足して比べる（足す順が違うと小数の誤差で $0.000…1 越えて断られる）＝半セント未満しか余らない時は入らないとみなし、縮める時は1セント残す */
const FIT_SLACK_USD = 0.005, FIT_HEADROOM_USD = 0.01;
/** セント未満を切り捨てる（0.15−0.01＝0.1399…9 を $0.13 にしない程度の小さな足し・残す1セントよりずっと小さい） */
const floorCents = (v: number) => Math.floor(v * 100 + 1e-9) / 100;
const usdOk = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const centsOf = (v: number) => Math.round(v * 100);

export type PairCapsFit = { go: true; main: number; on: number; scale: number; why: string } | { go: false; why: string };
/**
 * 表の2組の上限を晩の残りに合わせる（純関数）。leftUsd＝晩の残り（上限−その晩に数えた依頼・null＝数える上限なし）。
 *   入る＝そのまま（scale 1）・入らない＝2組とも同じ比で縮める（セント未満は切り捨て＝合計は残りより1セント以上小さい）・縮めて最小に届かない＝両方積まない
 */
export function realmissPairCapsOf(x: { mainUsd: number | null | undefined; onUsd: number | null | undefined; leftUsd: number | null; minUsd?: number }): PairCapsFit {
  if (!usdOk(x.mainUsd) || !usdOk(x.onUsd)) return { go: false, why: `2組の上限が読めない（main ${x.mainUsd ?? "なし"}・全部 on ${x.onUsd ?? "なし"}）＝両方積まない` };
  const sum = x.mainUsd + x.onUsd;
  const plan = `2組の上限 $${sum.toFixed(2)}（main $${x.mainUsd.toFixed(2)}・全部 on $${x.onUsd.toFixed(2)}）`;
  if (x.leftUsd == null) return { go: true, main: x.mainUsd, on: x.onUsd, scale: 1, why: `数える晩の上限なし・${plan}のまま` };
  const left = Math.max(0, Number(x.leftUsd) || 0);
  if (sum <= left - FIT_SLACK_USD) return { go: true, main: x.mainUsd, on: x.onUsd, scale: 1, why: `晩の残り $${left.toFixed(2)} に${plan}が入る` };
  const min = usdOk(x.minUsd) ? x.minUsd : REALMISS_PAIR_MIN_USD;
  const s = Math.max(0, left - FIT_HEADROOM_USD) / sum;
  const main = floorCents(x.mainUsd * s), on = floorCents(x.onUsd * s);
  if (main <= 0 || on <= 0 || centsOf(main) + centsOf(on) < centsOf(min)) return { go: false, why: `晩の残り $${left.toFixed(2)}＜${plan}・同じ比で縮めると2組で $${(main + on).toFixed(2)}＝最小 $${min.toFixed(2)} に届かない＝両方積まない` };
  return { go: true, main, on, scale: Math.round(s * 1000) / 1000, why: `晩の残り $${left.toFixed(2)}＜${plan}＝同じ比 ${s.toFixed(3)} で縮めて両方積む（main $${main.toFixed(2)}・全部 on $${on.toFixed(2)}）` };
}

export type AutoJobFit = { go: true; capUsd: number | null; shrunk: boolean; why: string } | { go: false; why: string };
/**
 * 係が自分で積む依頼（夜の基準）を晩の残りに収める（純関数）。countUsd＝--add の関所が数える額（cmd は見込みと上限の小さい方）・capUsd＝依頼の上限・
 *   leftUsd＝表の取り分を先に引いた上限−その晩に数えた依頼（null＝数える上限なし）。入る＝そのまま・入らない＝上限を残りに縮める（数える額も縮めた上限になる）・
 *   縮めても最小に届かない＝積まない。$0 の依頼はいつもそのまま
 */
export function autoJobFitOf(x: { countUsd: number; capUsd: number | null | undefined; leftUsd: number | null; minUsd?: number }): AutoJobFit {
  const count = Math.max(0, Number(x.countUsd) || 0);
  const cap = usdOk(x.capUsd) ? x.capUsd : null;
  if (count <= 0) return { go: true, capUsd: cap, shrunk: false, why: "この依頼は $0" };
  if (x.leftUsd == null) return { go: true, capUsd: cap, shrunk: false, why: "数える晩の上限なし" };
  const left = Math.max(0, Number(x.leftUsd) || 0);
  if (count <= left - FIT_SLACK_USD) return { go: true, capUsd: cap, shrunk: false, why: `晩の残り $${left.toFixed(2)} にこの依頼 $${count.toFixed(2)} が入る` };
  const min = usdOk(x.minUsd) ? x.minUsd : REALMISS_AUTO_JOB_MIN_USD;
  const cut = floorCents(Math.max(0, left - FIT_HEADROOM_USD));
  if (centsOf(cut) < centsOf(min)) return { go: false, why: `晩の残り $${left.toFixed(2)}＜この依頼 $${count.toFixed(2)}・縮めると $${cut.toFixed(2)}＝最小 $${min.toFixed(2)} に届かない＝積まない` };
  const capUsd = cap != null ? Math.min(cap, cut) : cut;
  return { go: true, capUsd, shrunk: true, why: `晩の残り $${left.toFixed(2)}＜この依頼 $${count.toFixed(2)}＝上限を $${capUsd.toFixed(2)} に縮めて積む` };
}

/** 関所が書いた --add の引数（exam-conductor.ts --add …）を、--add の晩の上限の関所が数える形にする（純関数・--env と --cmd は addJob と同じ読み方・--not-before は ISO の時だけ） */
export function tableJobLiteOfArgv(argv: readonly string[], createdAt: string): QueueJobLite {
  const get = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const env = Object.fromEntries((get("env") ?? "").split(",").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; }));
  const cap = Number(get("cap-usd") ?? "");
  const nb = get("not-before");
  return {
    label: get("label") ?? "", createdAt, runner: get("runner") ?? null,
    cmds: argv.filter((a) => a.startsWith("--cmd=")).map((a) => a.slice("--cmd=".length)),
    capUsd: Number.isFinite(cap) && cap > 0 ? cap : null, env, readOnly: argv.includes("--read-only"), nightOnly: argv.includes("--night"),
    notBefore: nb && Number.isFinite(Date.parse(nb)) ? nb : null,
  };
}
/** --add の引数の --cap-usd を書き換える（無ければ足す・--cmd の中の --plan-cap-usd 等は触らない）（純関数） */
export function withCapArgv(argv: readonly string[], usd: number): string[] {
  const v = `--cap-usd=${usd.toFixed(2)}`;
  return argv.some((a) => a.startsWith("--cap-usd=")) ? argv.map((a) => (a.startsWith("--cap-usd=") ? v : a)) : [...argv, v];
}
/** 列の名から、その名の依頼でまだ流れていないファイル（<作った時刻>-<名>.json・.claimed でない・新しい方）（純関数） */
export function queuedFileOfLabel(names: readonly string[], label: string): string | null {
  if (!label) return null;
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\d{4}-\\d{2}-\\d{2}T[\\d-]+Z-${esc}\\.json$`);
  const xs = names.filter((n) => re.test(n)).sort();
  return xs.length ? xs[xs.length - 1] : null;
}
/** 晩の残りを数える上限1つ（名・上限・その晩に数えた依頼）。係が数える上限の無い時は null */
export type RealmissLeftPart = { name: string; capUsd: number; usedUsd: number };
/**
 * 表の2組を積む前の晩の残り（純関数）: 数える上限ごとの「上限−その晩に数えた依頼」（負は 0）の小さい方・数える上限が1つも無ければ null（今まで通り）。
 *   2組は同じ --env で積まれる（realmiss-table-run.tableAddArgv）＝両方とも同じ上限で数えられる（OpenAI の組は試験の OpenAI の晩・そうでなければ晩の上限）
 */
export function pairLeftOf(parts: ReadonlyArray<RealmissLeftPart | null>): { usd: number | null; why: string } {
  let best: { usd: number | null; why: string } = { usd: null, why: "" };
  for (const p of parts) {
    if (!p || !Number.isFinite(p.capUsd)) continue;
    const used = Number.isFinite(p.usedUsd) ? p.usedUsd : 0;
    const usd = Math.max(0, p.capUsd - used);
    if (best.usd == null || usd < best.usd) best = { usd, why: `${p.name} $${p.capUsd.toFixed(2)}−この晩に数えた依頼 $${used.toFixed(2)}` };
  }
  return best;
}

/** その晩の札（無い時だけ作る・wx）。回ごとに別の札＝同じ係の2回目は取れる・2つの係の同じ回はどちらか一方。札が無い以外の失敗は true（止めない） */
export function claimRealmissAuto(lockDir: string, key: string, tryNo: number, who: string): boolean {
  try { mkdirSync(lockDir, { recursive: true }); } catch { /* 有る */ }
  try {
    const fd = openSync(join(lockDir, `realmiss-auto-${key}-${tryNo}.lock`), "wx");
    try { writeSync(fd, JSON.stringify({ key, tryNo, at: new Date().toISOString(), who })); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === "EEXIST" ? false : true;
  }
}

export const realmissMarkFile = (cacheRoot: string, key: string) => join(cacheRoot, REALMISS_AUTO_DIR, `${key}.json`);
export const realmissGateFile = (cacheRoot: string, key: string) => join(cacheRoot, REALMISS_AUTO_DIR, `${key}-gate.json`);
export const realmissSkipFile = (cacheRoot: string, key: string) => join(cacheRoot, REALMISS_AUTO_DIR, `skip-${key}`);
export function readRealmissMark(cacheRoot: string, key: string): RealmissAutoMark | null {
  try { const j = JSON.parse(readFileSync(realmissMarkFile(cacheRoot, key), "utf8")) as RealmissAutoMark; return j?.key === key ? j : null; } catch { return null; }
}
export function writeRealmissMark(cacheRoot: string, mark: RealmissAutoMark): void {
  mkdirSync(join(cacheRoot, REALMISS_AUTO_DIR), { recursive: true });
  writeFileSync(realmissMarkFile(cacheRoot, mark.key), JSON.stringify(mark, null, 1));
}

// ─── 晩ごとの結果（朝の報告・流れの点検が同じ物を読む） ──────────────────────────
export type GroupRun = { label: string; codes: number[]; verdict: string; at: string | null };
export type CompareFact = { main: string; on: string; total: number; compared: number; at: string | null };
export type NightRun = {
  key: string; mark: RealmissAutoMark | null; main: GroupRun | null; on: GroupRun | null;
  /** 列で待つ（.json）・流れている（.json.claimed）・列から外された（.json.held-*／.skipped-*）その晩の2組の名前 */
  queued: string[]; running: string[]; held: string[];
  /** その晩の main と比べた最後の比べ（晩の控えの組がこの晩の名の時はその数・無ければ realmiss-uncomparable.json の main がこの晩の名の時だけ） */
  compare: CompareFact | null;
  /** 2026-12-30 W2（#1918 (c)）: その晩の控え（exam-cache/realmiss-night/<晩>.json・無い晩は null） */
  night?: RealmissNightRecord | null;
};
export type RealmissNightsFact = { since: string; runs: NightRun[] };
/** 2026-12-30 W2（#1918 (c)）: partial＝一部落ち（両脚がそろわない問題がある・黄）・unreadable＝読めない（比べの行が out.log に無い晩）／
 *  2026-12-30 W2（#1649）: thin＝数える問題が少ない（竹内さんの基準で比べた問題が線 REALMISS_STD_MIN より少ない・黄・一部落ちの7晩の数えには入れない） */
export type NightState = "ok" | "not_stacked" | "broken" | "running" | "waiting" | "partial" | "thin" | "unreadable";

const groupKind = (label: string): "main" | "on" | null => (/^rt-main-\d{4}[a-z]?$/.test(label) ? "main" : /^rt-on-\d{4}[a-z]?$/.test(label) ? "on" : null);
const mmddOf = (label: string) => label.match(/^rt-(?:main|on)-(\d{4})/)?.[1] ?? null;
const later = (a: GroupRun | null, b: GroupRun): GroupRun => (!a ? b : (b.at ?? "") > (a.at ?? "") ? b : a);

/** 晩ごとに束ねる（純関数）。keys は新しい順でも古い順でもよい（返すのは同じ順） */
export function nightRunsOf(i: { keys: readonly string[]; marks: ReadonlyMap<string, RealmissAutoMark>; results: ReadonlyArray<GroupRun>; queueNames: readonly string[]; compare: CompareFact | null; nights?: ReadonlyMap<string, RealmissNightRecord> }): NightRun[] {
  return i.keys.map((key) => {
    const { mmdd } = nightLabelsOf(key);
    let main: GroupRun | null = null, on: GroupRun | null = null;
    for (const r of i.results) {
      if (mmddOf(r.label) !== mmdd) continue;
      const k = groupKind(r.label);
      if (k === "main") main = later(main, r); else if (k === "on") on = later(on, r);
    }
    const queued: string[] = [], running: string[] = [], held: string[] = [];
    const re = new RegExp(`(?:^|-)(rt-(?:main|on)-${mmdd}[a-z]?)\\.json(\\.claimed|\\.(?:held|skipped)-[A-Za-z0-9-]+)?$`);
    for (const n of i.queueNames) {
      const m = n.match(re); if (!m) continue;
      if (!m[2]) queued.push(m[1]); else if (m[2] === ".claimed") running.push(m[1]); else held.push(`${m[1]}（${m[2].slice(1)}）`);
    }
    // 2026-12-30 W2（#1918 (c)）: 晩の控えの組がこの晩の main の名なら、比べの数は控えから（realmiss-uncomparable.json は一番新しい晩の1つだけ）
    const rec = i.nights?.get(key) ?? null;
    const recCmp: CompareFact | null = rec && main && rec.labels.main === main.label ? { main: rec.labels.main, on: rec.labels.on, total: rec.total, compared: rec.compared, at: rec.at } : null;
    const cmp = recCmp ?? (i.compare && main && i.compare.main === main.label ? i.compare : null);
    return { key, mark: i.marks.get(key) ?? null, main, on, queued: queued.sort(), running: running.sort(), held: held.sort(), compare: cmp, night: rec };
  });
}

/** 1晩の状態（純関数）。over＝朝の報告の窓（翌朝 JST 9時）を過ぎた */
export function nightRunState(r: NightRun, nowMs: number): { state: NightState; why: string } {
  const over = nowMs >= nightEndMs(r.key);
  // 窓（既定 22時〜翌2時）を過ぎた＝もう積まない（窓を変えた係でも、ここは既定の4時間で見る＝朝の報告と流れの点検の読みは env に依らない）
  const pastWindow = nowMs >= nightStartMs(r.key) + 4 * H;
  const st = r.mark?.status ?? null;
  const bad = (g: GroupRun) => g.codes.some((c) => c !== 0);
  const codes = (g: GroupRun) => g.codes.join(",") || "なし";
  if (r.running.length) return { state: "running", why: `流れている（${r.running.join("・")}）` };
  if (!r.main && !r.on) {
    if (r.queued.length) return over ? { state: "broken", why: `朝を過ぎても列で待ったまま（${r.queued.join("・")}）` } : { state: "running", why: `列で待つ（${r.queued.join("・")}）` };
    if (r.held.length) return { state: "not_stacked", why: `列から外された（${r.held.join("・")}）` };
    if (st === "held") return { state: "not_stacked", why: `積む前の関所で止めた（${r.mark!.why ?? "訳なし"}）` };
    if (st === "shadow") return { state: "not_stacked", why: "EXAM_REALMISS_AUTO=shadow（数えて印だけ・積むはずだった）" };
    if (st === "failed") return over || pastWindow || (r.mark!.tries ?? 1) >= REALMISS_AUTO_MAX_TRIES
      ? { state: "not_stacked", why: `積めなかった（${r.mark!.why ?? "訳なし"}・${r.mark!.tries ?? 1}回）` }
      : { state: "waiting", why: `積めなかった・もう一度試す（${r.mark!.why ?? "訳なし"}）` };
    if (st === "human") return { state: "not_stacked", why: "人が積んだ印はあるが結果が無い（取り下げ・流れなかった）" };
    if (st === "stacked") return over ? { state: "broken", why: "積んだが結果が無い（係が落ちた・取り下げ）" } : { state: "running", why: "積んだ・まだ流れていない" };
    // 印も結果も無い: 晩の始まりの前はまだ・窓を過ぎたら積まれなかった
    if (nowMs < nightStartMs(r.key)) return { state: "waiting", why: "まだ晩の前" };
    if (over || pastWindow) return { state: "not_stacked", why: "係の印も結果も無い（係が止まっていた・窓の間に回らなかった・#1707 の前の晩）" };
    return { state: "waiting", why: "まだ積む時刻の前（窓 22時〜翌2時）" };
  }
  if (!r.main) return { state: "broken", why: `main の組の結果が無い（全部 on だけ ${r.on!.label}）` };
  // 2026-12-30 W2（#1918 (c)・統括役 12/30 13時台）: 2組の結果があり、その2組の晩の控えがあれば控えの3つの状態で見る（終わりの番号 1 だけでは壊れたにしない）。
  //   比べた 0＝壊れた（赤）・一部落ち＝partial（黄・7晩で3回以上は流れの点検で赤）・流れた＝ok（歯止めだけの終わりの番号 1 を含む）・比べの行が無い晩＝読めない。
  //   控えの組の名が今の2組と違う（後で別の組を流した）・控えが無い晩は今まで通り終わりの番号と比べの数で見る
  const rec = r.on && r.night && r.night.labels.main === r.main.label && r.night.labels.on === r.on.label ? r.night : null;
  if (r.on && rec) {
    const s = realmissNightStateOf(rec);
    const lb = `main ${r.main.label}・全部 on ${r.on.label}`;
    if (s.state === "zero") return { state: "broken", why: `${lb}・${s.why}` };
    // 2027-01-02 統括役（#2296・KB a8d62af4）: 比べられた割合が赤の線より下＝消えた問題が多い＝壊れた（赤）・黄の線より下＝一部落ちと同じ黄（7晩の3回に入る）
    if (s.state === "lost") return { state: "broken", why: `${lb}・${s.why}` };
    if (s.state === "short") return { state: "partial", why: `${lb}・${s.why}` };
    if (s.state === "partial") return { state: "partial", why: `${lb}・${s.why}` };
    if (s.state === "thin") return { state: "thin", why: `${lb}・${s.why}` };
    if (s.state === "unreadable") return { state: "unreadable", why: `${lb}・${s.why}` };
    return { state: "ok", why: `${lb}・${s.why}` };
  }
  if (bad(r.main)) return { state: "broken", why: `main の組 ${r.main.label} が終わりの番号 ${codes(r.main)}（${r.main.verdict}）` };
  if (!r.on) {
    if (r.queued.length) return over ? { state: "broken", why: `全部 on が朝を過ぎても列で待ったまま（${r.queued.join("・")}）` } : { state: "running", why: `main ${r.main.label} は終わった・全部 on は列で待つ` };
    if (r.held.length) return { state: "broken", why: `全部 on が列から外された（${r.held.join("・")}）` };
    return over ? { state: "broken", why: `全部 on の組が流れていない（main ${r.main.label} だけ）` } : { state: "running", why: `main ${r.main.label} は終わった・全部 on はまだ` };
  }
  if (bad(r.on)) return { state: "broken", why: `全部 on の組 ${r.on.label} が終わりの番号 ${codes(r.on)}（${r.on.verdict}）` };
  if (r.compare && r.compare.compared === 0) return { state: "broken", why: `比べが空（比べられない ${r.compare.total - r.compare.compared}/${r.compare.total}）` };
  return { state: "ok", why: `main ${r.main.label}・全部 on ${r.on.label}${r.compare ? `・比べた ${r.compare.compared}/${r.compare.total}` : ""}` };
}

export type RealmissTally = { nights: number; ok: number; notStacked: number; broken: number; open: number; /** 2026-12-30 W2（#1918 (c)） */ partial: number; unreadable: number; /** 2026-12-30 W2（#1649） */ thin: number };
/** 数える晩（since 以後・新しい方から n 晩）の状態の数（純関数） */
export function realmissTally(f: RealmissNightsFact, nowMs: number, n = REALMISS_TALLY_NIGHTS): RealmissTally {
  const t: RealmissTally = { nights: 0, ok: 0, notStacked: 0, broken: 0, open: 0, partial: 0, unreadable: 0, thin: 0 };
  for (const r of [...f.runs].filter((x) => x.key >= f.since).sort((a, b) => b.key.localeCompare(a.key)).slice(0, n)) {
    const s = nightRunState(r, nowMs).state;
    if (s === "waiting" && nowMs < nightStartMs(r.key)) continue; // まだ始まっていない晩は数えない
    t.nights++;
    if (s === "ok") t.ok++; else if (s === "partial") t.partial++; else if (s === "thin") t.thin++; else if (s === "unreadable") t.unreadable++; else if (s === "not_stacked") t.notStacked++; else if (s === "broken") t.broken++; else t.open++;
  }
  return t;
}
/** 2026-12-30 W2（#1918 (c)）: 一部落ちの晩の数（key とその前の n 晩のうち・since 以後・純関数） */
export function partialNightsOf(f: RealmissNightsFact, nowMs: number, key: string, n = REALMISS_PARTIAL_WINDOW): number {
  return [...f.runs].filter((x) => x.key >= f.since && x.key <= key).sort((a, b) => b.key.localeCompare(a.key)).slice(0, n).filter((r) => nightRunState(r, nowMs).state === "partial").length;
}
// 一部落ち・読めないは数がある時だけ（前の字の形のまま）
const tallyText = (t: RealmissTally) => `直近${t.nights}晩: 流れた ${t.ok}${t.partial ? `・一部落ち ${t.partial}` : ""}${t.thin ? `・数える問題が少ない ${t.thin}` : ""}・積まれなかった ${t.notStacked}・壊れた ${t.broken}${t.unreadable ? `・読めない ${t.unreadable}` : ""}${t.open ? `・途中 ${t.open}` : ""}`;
/** 2026-12-30 W2（#1918 (c)・統括役「見込みと実の額のずれを晩ごとに並べる」）: 晩の控えの main の外れの1問の額（控えのある晩だけ・無ければ空） */
/** 朝の1行に並べる main の外れの1問の額の晩の数（毎朝の1行を長くしない・流れの点検は7晩） */
const MORNING_COST_NIGHTS = 3;
const costTail = (f: RealmissNightsFact, key: string, n?: number) => { const c = missCostText(f.runs.filter((r) => r.key <= key).map((r) => r.night), n); return c ? `・${c}` : ""; };
/** 2027-01-01 W2（#2225・統括役 01/01 18時台「一回りの晩数を流れの点検か朝の1行に」）: 判定した晩の外れの一回り（控えに missRot がある晩だけ） */
const rotTail = (r: NightRun) => { const t = nightMissRotText(r.night?.missRot); return t ? `・${t}` : ""; };
const mmddJa = (key: string) => `${key.slice(5, 7)}/${key.slice(8, 10)}`;

/** 判定する晩（純関数）: 一番新しい晩が途中（流れている・まだ）ならその前の晩。since より前は無し */
export function judgedNight(f: RealmissNightsFact, nowMs: number): { run: NightRun; state: NightState; why: string; newest: { run: NightRun; state: NightState; why: string } | null } | null {
  const runs = [...f.runs].filter((x) => x.key >= f.since).sort((a, b) => b.key.localeCompare(a.key));
  let newest: { run: NightRun; state: NightState; why: string } | null = null;
  for (const r of runs) {
    const s = nightRunState(r, nowMs);
    if (s.state === "running" || s.state === "waiting") { if (!newest) newest = { run: r, ...s }; continue; }
    return { run: r, ...s, newest };
  }
  return null;
}

/**
 * 朝の報告の一番上の段の1行（純関数）: 昨晩（nightKeyOf(now)）が積まれなかった・壊れた・朝になっても終わっていない時だけ。流れた晩は出さない（比べの数は realmiss-uncomparable の行）
 */
export function realmissMorningLine(f: RealmissNightsFact | null | undefined, nowMs: number): string | null {
  if (!f) return null;
  const key = nightKeyOf(nowMs);
  if (key < f.since) return null;
  const r = f.runs.find((x) => x.key === key);
  if (!r) return null;
  const s = nightRunState(r, nowMs);
  const t = tallyText(realmissTally(f, nowMs));
  if (s.state === "not_stacked") return `- ⚠ 昨晩（${mmddJa(key)}）の本物の外れの表は積まれなかった（${s.why}）・${t}（#1707）`;
  if (s.state === "broken") return `- ⚠ 昨晩（${mmddJa(key)}）の本物の外れの表が壊れた（${s.why}）・${t}${costTail(f, key, MORNING_COST_NIGHTS)}（#1707）`;
  // 2026-12-30 W2（#1918 (c)・統括役「一部落ちの晩に、落ちた問題の場面ごとの数を朝の1行の隣に出す」）: 一部落ちは黄（7晩で3回以上は ⚠）・場面ごとの数は why の中
  if (s.state === "partial") { const k = partialNightsOf(f, nowMs, key); return `- ${k >= REALMISS_PARTIAL_RED ? "⚠ " : ""}昨晩（${mmddJa(key)}）の本物の外れの表は一部落ち（${s.why}）・7晩で一部落ち ${k}回（${REALMISS_PARTIAL_RED}回で赤）・${t}${costTail(f, key, MORNING_COST_NIGHTS)}（#1918）`; }
  // 2026-12-30 W2（#1649・統括役 12/30 16時台「数える問題が10問未満の晩は黄にする」）: 竹内さんの基準で比べた問題が少ない晩は黄の1行（一部落ちの7晩の数えには入れない）
  if (s.state === "thin") return `- 昨晩（${mmddJa(key)}）の本物の外れの表は黄・数える問題が少ない（${s.why}）・${t}（#1649）`;
  if (s.state === "unreadable") return `- 昨晩（${mmddJa(key)}）の本物の外れの表は読めない（${s.why}）・${t}（#1918）`;
  if (s.state === "running" && jstHour(nowMs) >= 5 && jstHour(nowMs) < 12) return `- 昨晩（${mmddJa(key)}）の本物の外れの表はまだ終わっていない（${s.why}）・${t}（#1707）`;
  return null;
}

/** 流れの点検の判定（純関数）。赤＝判定する晩が積まれなかった・壊れた */
export function realmissFlowVerdict(f: RealmissNightsFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "係の置き場（exam-cache/exam-queue）を読めない" };
  const j = judgedNight(f, nowMs);
  const t = tallyText(realmissTally(f, nowMs));
  const nw = (x: NonNullable<ReturnType<typeof judgedNight>>) => (x.newest ? `・${mmddJa(x.newest.run.key)} は${x.newest.state === "running" ? "途中" : "まだ"}（${x.newest.why}）` : "");
  if (!j) return { state: "unknown", why: `判定できる晩がまだ無い（${f.since} から数える）・${t}` };
  const head = `${mmddJa(j.run.key)} の晩: `;
  const cost = costTail(f, j.run.key);
  if (j.state === "ok") return { state: "ok", why: `${head}流れた（${j.why}）${nw(j)}・${t}${cost}${rotTail(j.run)}` };
  // 2026-12-30 W2（#1918 (c)・統括役 12/30 13時台「一部落ち＝黄・7晩で3回以上は赤」「読めない（流れたに数えない）」）
  if (j.state === "partial") {
    const k = partialNightsOf(f, nowMs, j.run.key);
    return k >= REALMISS_PARTIAL_RED
      ? { state: "bad", why: `${head}一部落ちが7晩で ${k}回（${REALMISS_PARTIAL_RED}回で赤・${j.why}）${nw(j)}・${t}${cost}${rotTail(j.run)}` }
      : { state: "ok", why: `${head}黄・一部落ち（${j.why}）・7晩で ${k}回（${REALMISS_PARTIAL_RED}回で赤）${nw(j)}・${t}${cost}${rotTail(j.run)}` };
  }
  // 2026-12-30 W2（#1649）: 数える問題が少ない晩は黄（流れてはいる＝赤にしない・数を出す）
  if (j.state === "thin") return { state: "ok", why: `${head}黄・数える問題が少ない（${j.why}）${nw(j)}・${t}${cost}${rotTail(j.run)}` };
  if (j.state === "unreadable") return { state: "unknown", why: `${head}読めない（${j.why}）${nw(j)}・${t}` };
  return { state: "bad", why: `${head}${j.state === "broken" ? "壊れた" : "積まれなかった"}（${j.why}）${nw(j)}・${t}${j.state === "broken" ? cost : ""}` };
}

/**
 * 置き場から晩ごとの結果を集める（小さな読み口・DB なし）。exam-queue が無ければ null。
 *   結果のファイルは名前を先に絞ってから読む（rt-main|on-MMDD[a-z].json だけ＝数本）・列は置き場の一番上だけ（数十）
 */
export function realmissNightFacts(cacheRoot: string, nowMs: number, n = REALMISS_TALLY_NIGHTS): RealmissNightsFact | null {
  const q = join(cacheRoot, "exam-queue");
  if (!existsSync(q)) return null;
  const names = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
  const keys: string[] = [];
  for (let k = nightKeyOf(nowMs), i = 0; i < n; i++, k = prevKey(k)) keys.push(k);
  const results: GroupRun[] = [];
  for (const f of names(join(q, "results"))) {
    const m = f.match(/^(rt-(?:main|on)-\d{4}[a-z]?)\.json$/);
    if (!m) continue;
    try {
      const j = JSON.parse(readFileSync(join(q, "results", f), "utf8")) as { label?: string; codes?: unknown[]; verdict?: string; at?: string };
      results.push({ label: m[1], codes: (j.codes ?? []).map((c) => Number(c)), verdict: String(j.verdict ?? ""), at: typeof j.at === "string" ? j.at : null });
    } catch { /* 書きかけ */ }
  }
  const marks = new Map<string, RealmissAutoMark>();
  for (const k of keys) { const m = readRealmissMark(cacheRoot, k); if (m) marks.set(k, m); }
  let compare: CompareFact | null = null;
  try {
    const u = JSON.parse(readFileSync(join(cacheRoot, "realmiss-uncomparable.json"), "utf8")) as { main?: string; on?: string; total?: number; compared?: number; at?: string };
    if (u.main && u.on) compare = { main: u.main, on: u.on, total: Number(u.total ?? 0), compared: Number(u.compared ?? 0), at: u.at ?? null };
  } catch { /* 無い */ }
  // 2026-12-30 W2（#1918 (c)）: 晩ごとの控え（exam-cache/realmiss-night/<晩>.json・晩の数だけ・無い晩は今まで通り）
  const nights = new Map<string, RealmissNightRecord>();
  for (const k of keys) { const rec = readRealmissNight(cacheRoot, k); if (rec) nights.set(k, rec); }
  // 2026-12-31 W2（#1918 ①）: 係が列から戻した main（PAIR_UNDO_SUFFIX）は取り下げに数えない＝その晩の状態は印（積めなかった・もう一度）で見る
  const withdrawn = names(join(q, "withdrawn")).filter((x) => !x.endsWith(PAIR_UNDO_SUFFIX));
  return { since: REALMISS_SINCE_NIGHT, runs: nightRunsOf({ keys, marks, results, queueNames: [...names(q), ...withdrawn.map((x) => `${x.replace(/\.json.*$/, ".json")}.skipped-withdrawn`)], compare, nights }) };
}
