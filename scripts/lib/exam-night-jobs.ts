// scripts/lib/exam-night-jobs.ts — 試験の係（exam-conductor --run）が晩の初めに1回流す費用0の仕事（LLM なし・重い読み可の時間だけ）
// 2026-11-25 作業員A（統括役の決め: 新しい Vercel の cron は足さない・毎晩手で流すと抜ける）
//   ① 駅ごとの元の数: audit-route-progress-takeuchi --days=60 --json → audit-route-station-daily --from --write（台帳 #687）
//   ② AIX の外れの組ごとの数: audit-aix-miss-causes --days=30 --write（台帳 #688・毎朝の self-improve も数えるが、晩にも書いておく）
//   ③ 前の on の回から覚えた表: build-learned-reach --days=60（exam-cache/learned-reach.json・台帳 #683）
//   晩＝JST 22時〜翌6時。晩の鍵は「JST の日付を12時で切った日」（22時と翌2時は同じ晩）。止める: EXAM_NIGHT_ZERO_COST=off
import { dirname, join } from "node:path";
import { QUALITY_CHAIN_LEDGER_MAX, QUALITY_CHAIN_LEDGER_OWNER } from "./quality-chain-health";
export function nightKeyOf(nowMs: number): string { return new Date(nowMs + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10); }
/** 2026-12-28 統括役（台帳 #2005 (4)・竹内さん 12/28「足りていない部分は徹底的に確認」「細分化して深く強化」）: 細分化の点検3つの晩の置き場。
 *  12/01 に作業員A が手で流した <exam-cache>/night-a-1201 から先が無く、問いの口（owner-question-intake）と穴の集め口（gap-intake）が 12/01 の数を27日読み続けていた
 *  （12/28 の点検で 30番→数え直し 15番 等の古い数の問いを閉じた）。置き場は今の読み手と同じ形 <exam-cache>/night-a-<晩の日>
 *  （読み手は名の並びで一番新しい night-a-* を読む・"night-a-2026-12-28" は "night-a-1201" より後に並ぶ）。
 *  exam-cache は照らしの json（<exam-cache>/conductor-marks/route-progress-60d-<晩の日>.json）の2つ上＝git も時計も呼ばない純関数。晩の日は json の名から（無ければ nowMs の晩） */
export function nightSubdivideDirOf(jsonPath: string, nowMs: number): string {
  const m = /route-progress-60d-(\d{4}-\d{2}-\d{2})\.json$/.exec(jsonPath.replace(/\\/g, "/"));
  return join(dirname(dirname(jsonPath)), `night-a-${m ? m[1] : nightKeyOf(nowMs)}`);
}
/** 細分化の点検3つ（決めに行く時 #658・分かれ道 #752・隣り合う AIX の境目 #688）。ファイルだけ読む（同じ晩の照らしの json・DB も LLM も使わない）。
 *  --device-only は 12/02 の決め（端末で竹内さん本人と分かる番だけ・12/27 の照らしは 583行のうち 4行が外れる）。
 *  照らしが落ちた晩（json が無い・番が0）は書かない＝置き場を作らない（空の置き場で前の晩の数を消さない・問いの口が古さを出す） */
export function subdivideNightSteps(jsonPath: string, nowMs: number): Array<{ name: string; args: string[]; timeoutMin: number }> {
  const d = nightSubdivideDirOf(jsonPath, nowMs), at = (f: string) => join(d, f);
  return [
    { name: "決めに行く時の細分化（night-a-<晩>/audit-closing-when.json・#658）", args: ["scripts/audit-closing-when.ts", `--from=${jsonPath}`, "--device-only", `--json=${at("audit-closing-when.json")}`, `--questions=${at("audit-closing-when.questions.md")}`], timeoutMin: 5 },
    { name: "分かれ道の細分化（night-a-<晩>/audit-branch-wide.json・#752）", args: ["scripts/audit-branch-wide.ts", `--fromWide=${jsonPath}`, "--device-only", `--json=${at("audit-branch-wide.json")}`, `--questions=${at("audit-branch-wide.questions.md")}`], timeoutMin: 5 },
    { name: "隣り合う AIX の境目の細分化（night-a-<晩>/audit-aix-pair-boundary.json・#688）", args: ["scripts/audit-aix-pair-boundary.ts", `--from=${jsonPath}`, "--device-only", `--json=${at("audit-aix-pair-boundary.json")}`, `--questions=${at("audit-aix-pair-boundary.questions.md")}`], timeoutMin: 5 },
  ];
}
export function nightZeroCostDue(lastKey: string | null | undefined, nowMs: number, env: Record<string, string | undefined> = {}): { due: boolean; key: string } {
  const key = nightKeyOf(nowMs);
  if ((env.EXAM_NIGHT_ZERO_COST ?? "").trim().toLowerCase() === "off") return { due: false, key };
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  const night = h >= 22 || h < 6;
  return { due: night && lastKey !== key, key };
}
/** 2026-12-24 作業員W2（台帳 #1599 ②・統括役 12/24 20時「結果を次の晩 22:05 でなく、回が終わった朝に読む」）: 前の晩の結果の読み（audit-night-results・自動で on の候補・--apply）を、
 *  晩の組が全部終わった朝にも1回流す（今までは次の晩の初め 22:05 だけ＝結果から段上げの判断まで 14〜21時間）。窓と回し方は not-on-subdivide の notOnMorningDue と同じ:
 *  JST 4:00〜8:59 の間で ①係の列が空 ②7時台 ③self-improve を流す直前 のどれか・同じ晩は1回・列が空でない時に流した回（complete=false）は後で列が空になったらもう1回。
 *  止める: EXAM_NIGHT_RESULTS_MORNING=off。純関数
 *  2027-01-02 統括役（台帳 #2253・KB 180ef0ef）: 「そろった」（complete）＝列が空か、JST 8時を過ぎた（係は 8〜22時に DeepSeek の試験を流さない＝列に残っていてもその晩の結果はもう増えない）。
 *   今までは列が空の時だけだったので、夜だけの依頼が列に残る朝（12/27〜01/01 の6晩のうち5晩）は 6時半の1回で終わり、その後に終わった組（1本だけ on の組は並びの後ろ）を読むのが
 *   次の晩の 23時台になっていた（半日遅れ）。6〜7時台に流した回は、8時を過ぎたらもう1回だけ流す */
export function nightResultsMorningDue(last: { key?: string | null; complete?: boolean } | null | undefined, nowMs: number, o: { queueEmpty: boolean; selfImproveDue: boolean }, env: Record<string, string | undefined> = {}): { due: boolean; key: string; complete: boolean } {
  const key = nightKeyOf(nowMs), h = new Date(nowMs + 9 * 3_600_000).getUTCHours(), complete = o.queueEmpty || h >= 8;
  if ((env.EXAM_NIGHT_RESULTS_MORNING ?? "").trim().toLowerCase() === "off") return { due: false, key, complete };
  if (h < 4 || h >= 9) return { due: false, key, complete };
  if (last?.key === key && (last.complete || !complete)) return { due: false, key, complete };
  return { due: o.queueEmpty || h >= 7 || o.selfImproveDue, key, complete };
}
/** 朝の回の引数（晩の初めの回と同じ読みと --apply）。原因を分ける組の md への足し（--write-candidates）と学びの入口（--lessons-out）は晩の初めの回だけ（同じ組を2回足さない）。
 *  表は晩の初めの物と別の名にする（呼ぶ側が -night-results-morning.json を渡す＝晩の初めの表を上書きしない） */
export function nightResultsMorningArgs(jsonPath: string): string[] {
  // 2027-01-02 作業員W2（出口の鎖③・統括役 01/02 OK）: 回の枠（係が朝の回を打ち切る 10分）を渡す＝最後の確かめの --add の待ちを枠の残りから決める
  return ["scripts/audit-night-results.ts", "--hours=24", "--apply", `--json=${jsonPath}`, `--frame-sec=${NIGHT_RESULTS_MORNING_FRAME_MIN * 60}`];
}
/** 係が朝の回（前の晩の結果の読み）を打ち切る分（exam-conductor の spawnSyncBeat の timeout と同じ数・ここ1か所） */
export const NIGHT_RESULTS_MORNING_FRAME_MIN = 10;
/** 2026-12-26 作業員W1（台帳 #1786・#1770・統括役 12/26「exam-conductor の朝の鎖（nightResultsMorningArgs の並び）に同じ1行を足すのも OK（LLM 0・約3秒）」）:
 *  実際の外れの晩の組の新しい対で連携の4つを数える1行。晩の初め（22:05）と朝の回（前の晩の結果の読みの後）で同じ物を使う＝引数がずれない（試験が止める）。
 *  晩の初めの回は前の晩の対を、朝の回はその晩の対を読む（朝の報告が1晩早くなる）。読むのは結果とカセットだけ（LLM 0・DB 0） */
export const EXAM_PART_REACH_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "試験の連携の4つ（exam-part-reach/latest.json・#1786）", args: ["scripts/audit-exam-part-reach.ts", "--realmiss=latest", "--write=auto"], timeoutMin: 5 };
/** 2026-12-26 作業員W1（台帳 #1786・統括役 12/26 の OK ①）: 試験の輪（計画の json だけ・--write と --ledger=on は統括役が2晩の計画を読んで OK を出すまで付けない＝試験が止める） */
export const EXAM_FIX_LOOP_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "試験の輪（exam-fix-loop/<日>.json・#1786・計画だけ）", args: ["scripts/exam-fix-loop.ts", "--days=7", "--db", "--prod-delay"], timeoutMin: 5 };
/** 2026-12-26 作業員W2（台帳 #1445・竹内さん 12/26「はい、聞かずに入れる（おすすめ）」KB b7a0c71e・統括役 12/26「毎朝の鎖に1行入れる」）:
 *  拡張が押せなかった駅・言葉の学びのうち確かな物だけ当てる1行（① 路線図と合う路線の直し・② コードの表の誤字の印・③ 後で押せた行を閉じる・竹内さんが決めた町→所在地）。
 *  LLM 0・DB は軽い読み（原因の行 約260・station_map 約820・30日の回 約200）と確かな物の書き込みだけ（1回 20 を超える案は1つも当てない・当てる前に控え・戻す道 --revert）。
 *  止める: STATION_LEARN_APPLY=off（案だけ）。点検は流れの点検 station_learn_closing（要約 exam-cache/station-learn/summary.json の新しさ・戻した数） */
export const STATION_LEARN_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "駅の学び（確かな物だけ当てる・#1445・KB b7a0c71e）", args: ["scripts/station-miss-learn.ts", "--apply-sure"], timeoutMin: 3 };
/** 朝の鎖の段の形（2026-12-31 作業員W2・#1961）: env は、その段の子にだけ足す env（無い段は係の env のまま＝今まで通り）。鍵・秘密の名は入れない（試験が止める） */
export type MorningStep = { name: string; args: string[]; timeoutMin: number; env?: Readonly<Record<string, string>> };
/** 2026-12-31 作業員W2（台帳 #1961・#1966・統括役 12/31 07時台「fill-turn-backdata --apply を朝の鎖の4本目（バックデータの点検）の前に足す: OK です」・置き場は「案A（3本目の AIX の表の前）で OK」）:
 *  表の新しい番（Vercel の cron 01:50 が作る行・バックデータの列は空）と、結末の決まっていない番の20時間の埋め直しを、表を読む段（AIX の表・バックデータの点検・grasp）より前に埋める
 *  （scripts/fill-turn-backdata.ts --apply）。12/31 の朝は 01:50 の4行が空のまま数えられた（駅なし 7行のうち4行・map_version 99.7）＝埋める台本がどの鎖にも無かった（手の --apply だけ）。
 *  AIX の表（aix-registry-build）も act_kind・aix_pickers・route_node などの埋めた列を読む＝その前に置く（バックデータの点検の直前だと AIX の表が1日遅れ）。
 *  env は 12/30 06:49 の手の --apply と同じ BACKDATA_SUBSTATE_KEEP=on（12/27 の決めのまま: 台本の既定は off・on で llm の札を残し、ほかは網 v2）。
 *  決まり（同じ版は飛ばす・結末の決まっていない番は20時間で埋め直す・上限 1500・夜だけ JST 22〜9時）は台本のまま＝引数は --apply だけ。
 *  止める所（llm の札の行があるのに off・on なのに列が無い・写しが無い・9時の後）は台本が投げて終わりの番号 1＝朝の鎖の落ち（係の記録と night-out の -morning）に出る。
 *  上限の分: 12/31 07:05 に数えるだけ（--apply なし）で 36秒・埋める行 382（版が違う・まだ 95＝新しい番 4・今の記録の版が替わった 91／20時間の埋め直し 287）。
 *  DB の要求（統括役 12/31「読みの本数も」・台帳 #2158）: 07:33 に db-throttle で包んだ数えるだけの1回で 34秒・読み 124本・書き 0。--apply は書き 382本が足されて約 506本、
 *  版が替わる朝は約 1,800本（読み 約290＋書き 1,500）＝06時台の係の朝の回（15,261本）に足しても線 20,000本の下。
 *  書く分（4行ずつ）を足して約70秒、写しの版が替わる朝（表の全部が版違い＝上限 1500行）は約4分の見込み＝10分。LLM 0・DB は夜の読み（表・会話の通・台帳）と表の列の書き込みだけ */
export const BACKDATA_FILL_MORNING_STEP: MorningStep = { name: "バックデータを埋める（表の新しい番と結末の埋め直し・fill-turn-backdata --apply・#1961）", args: ["scripts/fill-turn-backdata.ts", "--apply"], timeoutMin: 10, env: { BACKDATA_SUBSTATE_KEEP: "on" } };
/** 2026-12-27 作業員W1（台帳 #1771・柱6・竹内さん d9c1b1f7・統括役 12/27 6時台「鎖の段は枝に用意しておいて OK です（合流は答えの後）」）:
 *  AIX をデータベースで管理する表（aix_registry＝ボタン×ピッカーに1行・aix_press_whys＝竹内さんの押した番に1行）を作り直し、quality_daily aix_registry:red に1日1行（上書き）。
 *  朝に回す＝竹内さんの番の表（conductor_turn_vectors・Vercel の cron 01:50）の後。LLM 0・DB は軽い読み（.range の頁・本番 12/27 で約7秒）と2つの表の上書き
 *  （古い行は is_current=false・消さない）。台本の中の門で JST 9〜22時は回さない（終わりの番号 1）。止まったら quality-chain-health の NIGHT_JOBS が赤 */
export const AIX_REGISTRY_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "AIX をデータベースで管理する表（aix_registry・quality_daily aix_registry:red・#1771）", args: ["scripts/aix-registry-build.ts", "--write"], timeoutMin: 5 };
/** 2026-12-28 作業員W2（台帳 #1960・#1957 ⑥ A1・統括役 12/28 1時台の OK・竹内さん 12/28 0時台「データベースも細部にこだわって強化」KB 11b7fb41）:
 *  バックデータの毎朝の点検（scripts/audit-backdata-daily.ts --write・quality_daily backdata:*・#1764 ②・#1941 ⑧）。12/26 に手で3回書いただけで、どの鎖にも
 *  入っていなかった（晩の nightZeroCostSteps・朝のこの並び・self-improve・Vercel の cron のどれにも無い）＝12/27・12/28 の朝は古い 12/26 の数（表 1,226行・表の後の番 0）を
 *  今の数として読んで緑（backdata-red の線が「2日より前」だけだった・NIGHT_JOBS にも無い・self-improve の「落ち 0」は流した手の落ちしか数えない）。
 *  朝に回す＝竹内さんの番の表（conductor_turn_vectors・Vercel の cron 01:50）と晩の全部の記録の表（nightZeroCostSteps の full-record-turns）の後・self-improve の前
 *  （晩に回すと 01:50 の cron より前に数え、昼に竹内さんが送った番が「表の後の番」の誤った赤になる）。LLM 0・DB は軽い読み（表 約1,450行・台帳の結末）と
 *  quality_daily backdata:* の上書き（day・metric・scope）だけ。止まったら quality-chain-health の NIGHT_JOBS（backdata:rows）が次の朝に赤 */
export const BACKDATA_DAILY_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "バックデータの毎朝の点検（quality_daily backdata:*・#1764 ②・#1941 ⑧・#1960）", args: ["scripts/audit-backdata-daily.ts", "--write"], timeoutMin: 5 };
/** 2026-12-29 作業員W2（台帳 #2037・統括役 12/29 17時台「案（毎朝の『残高の減り ÷ 記録の額』・0.9〜1.1 の外を赤）は OK です。#2037 の閉じる時の見張りの1行として」）:
 *  費用の記録の見張り（scripts/cost-record-watch.ts）。12/29 15:32〜16:27 に DeepSeek の残高が $1.24 減ったのに記録は $0.14（記録に無い減り 約 $1.1・出所は分からない）＝
 *  上限の関所も試験の道具の数えも llm_usage_logs だけを見ていて、記録に残らない使い方を誰も見ていなかった。DeepSeek の残高の口（GET /user/balance・トークンを使わない）を
 *  晩の初めと朝の回の2回読み（昼の窓と晩の窓）、窓の残高の減り ÷ DeepSeek の記録（試験の判定も route の exam_judge の行で記録の中）と、回ごとの道具の数え ÷ 記録（0.95〜1.05）・上限で早く止まった回・
 *  試験の OpenAI の止める線（試験と同じ毎時の控えの1行・null が2回続けば赤）・関所の数え（provider-auto.jsonl の数えた額・回の上限を記録と並べ、残りの内なのに止めた行を赤）を
 *  <exam-cache>/cost-watch/summary.json の1行に（朝の頁 self-improve が読む）。LLM 0・DB は窓の読み（created_at と route の索引）と quality_daily の1行だけ・書くのは cost-watch/ の2つのファイルだけ */
export const COST_RECORD_WATCH_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "費用の記録の見張り（exam-cache/cost-watch/summary.json・朝の1行・#2037）", args: ["scripts/cost-record-watch.ts"], timeoutMin: 3 };
/** 2026-12-29 作業員W2（台帳 #2002 の土台・#2081 (a)・統括役 12/29 22時台「判断書 digest.ar の substate が入る率を、駅ごとに朝の数え（#2081 の (a)）に足してください」）:
 *  AIX-META の朝の数え（scripts/grasp-hit-daily.ts・v1＝判断書の細かい状態が入る率と駅か分かれ道と合う率・駅ごと・書き手ごと）。<exam-cache>/grasp-hit/summary.json に1行。
 *  12/29 夜の下見: 14日の判断 584・入る 27.2%・合う 8.7%（従業員 23/238）。
 *  quality_daily の grasp:substate（scope all・employee・takeuchi・1日1行の上書き）は統括役 12/29 23時台の OK「枝に --write を足してください（行を足すだけで DDL は無し・
 *  scope の CHECK と照らす試験・本番で書き始めるのは束が入った後の朝の回から）」＝ --write 付き。書く前に quality-daily-scope.qualityDailyRowProblems で照らす。
 *  LLM 0・DB は窓の読み（判断の id・会話 id・digest->>ar 約600行・見張りの番の decision_id と書き手 約700行・本番のスイッチの組 1行と段の表）と quality_daily の4行だけ。台本の中の門で JST 9〜22時は回さない（終わりの番号 1）
 *  v2（12/29 23時台・作業員W2・統括役の決め ①）: 申込の後（地図の外）は分母から外し別の行 grasp:substate:out_of_map（all）に書く・隣の駅は本番の段（ROUTE_SUBSTATE_ALSO_AT を本番と同じ stageOn で）で合う側に数える（スイッチの組か段の表が読めない時は止める）
 *  v4（12/30・作業員W2・#2081 ③・統括役 OK）: 葉に無い合うの置き場の数の行 grasp:substate:places_not_in_leaves（all・値は件数・0 が線）を足した＝quality_daily に書くのは5行
 *  v5（12/30・作業員W2・#2108 案3・統括役 OK）: 家が分かれ道の状態の合わない割合の行 grasp:substate:home_branch_miss（all・値は %・強い分かれ道が先は detail.stronger と朝の1行）を足した＝6行
 *  v6（12/31・作業員W2・#1965 ①・統括役 12/31 06時台「朝の鎖の --hit は頼みます」）: --hit を足した＝把握の欄ごとの当たり quality_daily grasp:hit:<欄>（scope takeuchi・
 *  段 sg・cp（語の集まり route-record.CP_NODES_OF・駅ぴったりは detail.exact）・買う合図 sig と迷い hes・ar は参考＝detail.independent false）も毎朝書く。
 *  当たりの数えが落ちても grasp:substate は書く（落ちた朝は書いた後に終わりの番号 1）。読むのは表の札と駅と時刻と結末の列だけ（本文は読まない） */
export const GRASP_HIT_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "AIX-META の朝の数え（判断書の細かい状態が入る率・quality_daily grasp:substate・#2081 (a)・#2002）", args: ["scripts/grasp-hit-daily.ts", "--write", "--hit"], timeoutMin: 3 };
/** 2026-12-31 作業員W2（台帳 #2068・統括役 12/29 13:38「新しい物差しを別に作らず、地図の2段の一手で分けた行を足す」・12/31 の答え (a)）:
 *  地図の2段の一手（判断書の sg.mt）の後の2段目の AIX の朝の数え（scripts/map-two-step-daily.ts --write・数え方は scripts/lib/map-two-step.ts）。
 *  quality_daily map:promise:kept_true:two_step（scope takeuchi＝物差し・all＝参考・1日2行の上書き・根 promise:kept_true は動かさない）と <exam-cache>/map-two-step/summary.json の1行。
 *  朝に回す＝見張りの判定（line-watch-eval・JST 20:40）の後。晩の初めには入れない（同じ日に2回書かない）。LLM 0・DB は軽い読み（見張りの番は 12/28 からの累計＝12/31 に 36行・1日に十数行ずつ増える・その会話の後の番・
 *  判断書は id の行だけ）と quality_daily の2行だけ。台本の中の門で JST 9〜22時は回さない（終わりの番号 1）。値は n が 20 を超えてから読む（統括役 12/31） */
export const MAP_TWO_STEP_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "地図の2段の一手の後の2段目の AIX（quality_daily map:promise:kept_true:two_step・#2068）", args: ["scripts/map-two-step-daily.ts", "--write"], timeoutMin: 3 };
/** 2027-01-01 作業員W2（台帳 #2184・柱3 #1778 の子・統括役 01/01 0時台「③ 毎朝 quality_daily に1行（名前の案 exam_shadow_agree・detail に食い違うスイッチの名簿）。
 *  どこで毎朝回すかは今の朝の鎖を読んで決める」・竹内さん 01/01 0時台 KB ef2faeff）:
 *  試験の判定と本番の影の向きが合う率（scripts/exam-shadow-agree.ts --write・数え方は scripts/lib/exam-shadow-agree.ts）。quality_daily exam_shadow_agree（scope all の1行・上書き）。
 *  朝に回す＝前の晩の結果の読みの朝の回（audit-night-results・その朝の晩の結果の表と全部 on の組の判定の控え switch-effect-verdict.json を書く）の後＝その朝の試験の判定を読む。
 *  晩の初めには入れない（同じ日に2回書かない）。LLM 0・DB は軽い読み（影の行 30日＝12/31 に 256行・その会話の見張りの番の時刻と verdict だけ）と quality_daily の1行だけ。
 *  台本の中の門で JST 9〜22時は回さない（終わりの番号 1）。線の数は出た数を見てから統括役と決める（ここでは決めない） */
export const EXAM_SHADOW_AGREE_MORNING_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "試験の判定と本番の影の向きが合う率（quality_daily exam_shadow_agree・#2184）", args: ["scripts/exam-shadow-agree.ts", "--write"], timeoutMin: 3 };
/** 2027-01-01 作業員W2（台帳 #2225・柱1・竹内さん 01/01「今までの竹内のやつとかもちゃんと把握してるんかな」・KB 4ef50198「本番に反映までやり切る」）:
 *  竹内さんの全部の番（7/11〜）を試験の正解に分けたかの数え（scripts/audit-exam-takeuchi.ts --write・数え方は scripts/lib/exam-takeuchi-coverage.ts）。
 *  quality_daily exam_takeuchi:coverage（scope all と場面ごと）・exam_takeuchi:fresh_days・exam_takeuchi:record_reach（1日の上書き）。台帳 #2225 の【線】が読む物差し。
 *  今までは手の1回（--out）だけで、どの鎖にも無かった＝【線】の数が本番で1つも書かれず、線の門（close-line）が閉じられなかった。
 *  読む表は係の作業ツリーの scripts/brain-exam/realmiss-table.json（git の表＝月ごとの --writer=takeuchi --apply と毎朝の --roll で足した窓）と見張りの番の今の札。
 *  朝の並びの一番後（前の段の表を読まない・ほかの段に読まれない・見張りの判定 line-watch-eval JST 20:40 の後）。
 *  晩の初めには入れない（同じ日に2回書かない）。LLM 0・DB は見張りの番の全部（id・会話・時刻・場面・札の書き手だけ）と竹内さんの記録（会話と時刻だけ）の頁の読みと
 *  quality_daily の上書きだけ。台本の中の門（nightOkJst＝JST 22時〜翌9時）の外は書かずに終わる（朝の鎖の窓 4〜8:59 と同じ）。止まったら quality-chain-health の NIGHT_JOBS が赤 */
export const EXAM_TAKEUCHI_MORNING_STEP: MorningStep = { name: "竹内さんの番を試験の正解に分けたか（quality_daily exam_takeuchi:*・#2225）", args: ["scripts/audit-exam-takeuchi.ts", "--write"], timeoutMin: 5 };
/** 2027-01-02 統括役（台帳 #2253・KB 180ef0ef・竹内さん 01/02「見つかったんやったら全部反映するまでせえへんとあかへん」）: 出口の数＝作ったまま off の全部に次の手を付けた計画の数
 *  （scripts/exit-plan.ts --write・quality_daily exit_chain:off／passable／stacked／results／code:<分かれ道>＋試験のブレインの brain_used／brain_hit／brain_build・scope は all・1日の上書き）。積まない（--queue を付けない＝積むのは係の夜の手配だけ）。
 *  朝に回す＝朝の判定（audit-night-results --apply）が控えを読み、段の表を動かした後の数。晩の初めには入れない（同じ日に2回書かない）。LLM 0・DB は台帳と段の表と影の行の軽い読みと
 *  quality_daily の十数行だけ。止まったら quality-chain-health の NIGHT_JOBS が次の朝に赤 */
export const EXIT_PLAN_MORNING_STEP: MorningStep = { name: "出口の数（作ったまま off の次の手・quality_daily exit_chain・#2253）", args: ["scripts/exit-plan.ts", "--write"], timeoutMin: 4 };
/** 朝の回（前の晩の結果の読みの後）に続けて流す費用0の仕事（順に・前が落ちても次は流す）。
 *  #1961（12/31）: 3本目はバックデータを埋める段＝表（conductor_turn_vectors）を読む段（AIX の表・バックデータの点検・grasp）より前（順の形は試験が止める） */
export function nightResultsMorningSteps(): MorningStep[] {
  return [EXAM_PART_REACH_STEP, STATION_LEARN_MORNING_STEP, BACKDATA_FILL_MORNING_STEP, AIX_REGISTRY_MORNING_STEP, BACKDATA_DAILY_MORNING_STEP, COST_RECORD_WATCH_STEP, GRASP_HIT_MORNING_STEP, MAP_TWO_STEP_MORNING_STEP, EXAM_SHADOW_AGREE_MORNING_STEP, EXAM_TAKEUCHI_MORNING_STEP, EXIT_PLAN_MORNING_STEP];
}
/** 流す台本（順に・前が落ちても次は流す）。json は係の置き場の印のフォルダに置く */
/** 2026-12-24 W2（#1623）: 試験の問題の目録とつなぎ・近さの選びの記録の2本（埋め込みの費用がわずかにかかる・止める EXAM_NIGHT_RAG_INDEX=off）。つなぎは毎晩付け直す（01/02〜・前は日曜だけ） */
export function examRagNightSteps(o: { nowMs?: number; env?: Record<string, string | undefined> } = {}): Array<{ name: string; args: string[]; timeoutMin: number }> {
  if ((o.env?.EXAM_NIGHT_RAG_INDEX ?? "").trim().toLowerCase() === "off") return [];
  return [
    // 2027-01-02 統括役: つなぎは毎晩付け直す（前は日曜だけのつもりが、1,000行切れで毎晩 約460問を付け直していた。切れを直すと新しい決めが最大6日つながらない＝試験のブレインの「近い決め」が古くなる）・費用0（埋め込みは文の変わった問題だけ）
    { name: "試験の問題の目録とつなぎの作り直し（exam_problem_index・exam_problem_kb_links・毎晩付け直す）", args: ["scripts/exam-rag.ts", "--index", "--relink", "--need-db"], timeoutMin: 20 },
    { name: "試験の問題を近さで選ぶ記録（exam-problem-rag.json・EXAM_PROBLEM_RAG は記録だけ）", args: ["scripts/exam-problem-rag.ts", "--all-marked", "--wait-min=10"], timeoutMin: 25 },
  ];
}
/** 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「作ったまま止まる形」KB b8320f9a）: 作業員D の 12/10 の晩の台本5本は晩の予定に無く、12/10 から quality_daily に1行も無い
 *  （朝の quality-chain-health が「書いていない」の赤を出し続け・AIX の文が弱いボタンの朝の行は「まだ夜の数えが無い」・台帳の口「AIX の根本」は1行も無い）。
 *  どれも LLM 0（import をたどって LLM の呼び出し 0）・DB は読む＋quality_daily と台帳の足し。台本の中の 22〜8時の門はそのまま（晩の初め 22:05 の鎖の中で流れる）。
 *  遡りの印（brain_dir_loss:cursor・aix_root:progress）は毎晩 --backfill で前へと後ろへ30日ずつ続ける。台帳の口は1晩 QUALITY_CHAIN_LEDGER_MAX 行まで（止まっていた間の分を一度に足さない・
 *  朝の点検の③が見る上位5は必ずその晩に入る数）・持ち主は統括役（作業員D はもういない）。読みが途中で落ちた台本は書かずに終わりの番号 1（印を進めない）。止める QUALITY_CHAIN_NIGHT=off */
export function qualityChainNightSteps(env: Record<string, string | undefined> = {}): Array<{ name: string; args: string[]; timeoutMin: number }> {
  if ((env.QUALITY_CHAIN_NIGHT ?? "").trim().toLowerCase() === "off") return [];
  const led = [`--ledger-max=${QUALITY_CHAIN_LEDGER_MAX}`, `--ledger-owner=${QUALITY_CHAIN_LEDGER_OWNER}`];
  return [
    { name: "ブレインの手が文で消える型（quality_daily brain_dir_loss:*・竹内さんの番と分けて・遡り・台帳「材料に下げる」・#1719）", args: ["scripts/audit-brain-direction-loss.ts", "--days=30", "--write", "--backfill", "--ledger", ...led], timeoutMin: 25 },
    { name: "AIX のボタン・ピッカー 竹内さん vs ブレイン（quality_daily aix_match:all・aix_root:*・遡り・台帳「AIX の根本」・#1719）", args: ["scripts/audit-aix-takeuchi-root.ts", "--days=30", "--write", "--backfill", "--ledger", ...led], timeoutMin: 25 },
    { name: "最終チェックの健康（quality_daily fc_health:*・#1719）", args: ["scripts/audit-final-check-health.ts", "--days=7", "--write"], timeoutMin: 10 },
    { name: "AIX の文が弱いボタン（quality_daily aix_text_weak:*・#1719）", args: ["scripts/audit-aix-text-weak.ts", "--days=30", "--write"], timeoutMin: 10 },
    { name: "下書きの頭のかしこまりの足し（quality_daily opener:*・#1719）", args: ["scripts/audit-opener-adders.ts", "--days=30", "--write"], timeoutMin: 10 },
    // 2026-12-25 作業員W1（#1729 A・統括役 12/25「flipLine（行き過ぎの見張りの1行）は朝の頁に入れてよい。記録だけ」）: 見張りの AIX の外れの全部から、
    //   組ごと・月ごとの先へ（skip の形）／遅れ（behind）を書く（scripts/lib/aix-flip-watch.ts・朝は aix-root-block・昨夜書いたかは quality-chain-health の NIGHT_JOBS）
    { name: "AIX の順番の行き過ぎの見張り（quality_daily aix_flip:*・#1729 A・記録だけ）", args: ["scripts/aix-miss-layers.ts", "--write"], timeoutMin: 10 },
  ];
}
/** 2026-12-30 作業員W1（台帳 #1889・柱2・統括役 12/30 の決め）: RAG の効きの数（ナレッジ・返信の手本・AIX の文の手本が、竹内さんが実際に使った材料を本番の問いで
 *  上位に引けたか）を quality_daily rag:* に毎晩1回書く（scripts/audit-rag-quality.ts --write）。費用あり＝問いと正解の文の埋め込み（12/30 の手の1回で 278回・$0.0375・
 *  上限 --cap-usd=0.1）・1回ごとに llm_usage_logs へ1行（route script:audit-rag-quality）。約47分・DB の要求 約7,100本（db-throttle の待ち込み）＝置き場は鎖の終わり
 *  （費用の記録の見張りと全部の試験の前）＝ほかの段の出力を遅らせない・朝の1枚（06:3x）までに終わる。空きメモリの線は同じ埋め込みの段（exam-problem-rag）と同じ
 *  500MB・待ち10分（案A・今夜の最大の RSS が 400MB を超えたら 1,000MB に上げる案を朝に返す）・飛ばした晩は終わりの1行が「飛ばした: メモリ…」（終わりの番号 3）。
 *  段の時間の上限＝手の1回（47分）＋待ち10分＋余り。止める RAG_QUALITY_NIGHT=off */
export const RAG_QUALITY_NIGHT_STEP: { name: string; args: string[]; timeoutMin: number } = { name: "RAG の効きの数（quality_daily rag:*・#1889・費用あり: 埋め込み 約 $0.04／晩・上限 $0.1）", args: ["scripts/audit-rag-quality.ts", "--write", "--cap-usd=0.1", "--wait-min=10"], timeoutMin: 75 };
export function ragQualityNightSteps(env: Record<string, string | undefined> = {}): Array<{ name: string; args: string[]; timeoutMin: number }> {
  return (env.RAG_QUALITY_NIGHT ?? "").trim().toLowerCase() === "off" ? [] : [RAG_QUALITY_NIGHT_STEP];
}
/** 2026-12-31 統括役（台帳 #2045＝流れの点検の赤「root_chain 12-25 は1〜2日だけ書かれて止まり書き手がどこからも流れない」・#1722 ②・12/29 13:05 の統括役の決め
 *  「晩の鎖に入れてよい（記録だけ）」・竹内さん 12/23「ボトルネックは見つけ次第埋める」KB 9e0ef8e5）: 返信の外れの「最初に切れたつなぎ」の晩の段。
 *  作業員W1 の scripts/reply-miss-chain.ts --write（quality_daily root_chain:*・scope takeuchi・20行）は 12/25 に手で1回書いただけで、朝の1枚の切れ目の物差し
 *  ③ 統括→ブレイン（root_chain:focus:28d）が 12/25 の数を読み続けていた（12/31 の本番の DB: root_chain の行は 12-25 の20行だけ）。回す配線が無かった訳＝材料が2つ要る:
 *    --rc＝差の層の写し（scripts/root-cause-diff.ts を --to と --cache で 30日ずつ今の物差しで読み直した置き場・本番の写し exam-cache/root-cause は触らない）
 *    --miss＝AIX の外れの軸（scripts/aix-miss-layers.ts --json・書かない）
 *  置き場は晩ごとの <exam-cache>/reply-miss-chain/<晩の日>（照らしの json の2つ上・晩の日は json の名から＝nightSubdivideDirOf と同じ決め方）。晩ごとに分ける訳:
 *  窓の終わりは晩ごとに動き、写しの名（recent-<窓の終わりの日>.json）も変わる＝1つの置き場に重ねると、reply-miss-chain が名の新しい順に番を取る時に前の晩の古い物差しの写しが混ざる。
 *  順: 窓の読み直し（置き場の mkdir もここ）→ 軸の書き出し（置き場が出来てから・writeFileSync は親の置き場を作らない）→ 数えて書く。
 *  窓は今から30日ずつ、窓の終わりが 2026-07-01（JST・竹内さんの外れの判定の最初 7/05 より前）より後の間・多くて24窓（12/31 の晩は7窓）。
 *  1窓 約10秒（12/28〜12/30 の晩の直近30日の段が 6〜10秒）・軸 約14秒・数え 1分以内＝全部で数分。全部 LLM 0（root-cause-diff は --llm-budget=0）・DB は読むだけ＋
 *  quality_daily の upsert だけ（台本の中の門で昼は書かない・点検に問題があれば「書かない:」と出す＝流れの点検の族の止まりが赤のまま見える）。
 *  既にある段（差の根本の層の直近と遡り・質の仕組みの6本）とは別の段＝それらの数え・並び・止め方の試験は名の頭 REPLY_MISS_CHAIN_STEP_HEAD で外して数える。
 *  止まりに気づく所: 朝の quality-chain-health の NIGHT_JOBS（昨夜書いたか）・流れの点検の族の止まり（#2045）。止める: REPLY_MISS_CHAIN_NIGHT=off */
export const REPLY_MISS_CHAIN_STEP_HEAD = "返信の外れの最初に切れたつなぎ";
export const REPLY_MISS_CHAIN_FLOOR_DAY = "2026-07-01";
export const REPLY_MISS_CHAIN_WINDOW_DAYS = 30;
export const REPLY_MISS_CHAIN_MAX_WINDOWS = 24;
export function nightReplyMissChainDirOf(jsonPath: string, nowMs: number): string {
  const m = /route-progress-60d-(\d{4}-\d{2}-\d{2})\.json$/.exec(jsonPath.replace(/\\/g, "/"));
  return join(dirname(dirname(jsonPath)), "reply-miss-chain", m ? m[1] : nightKeyOf(nowMs));
}
/** 窓の終わり（ISO）: 今から30日ずつ前へ、窓の終わりが床の日（JST 0時）より後の間・多くて REPLY_MISS_CHAIN_MAX_WINDOWS。今が床より前なら空 */
export function replyMissChainWindowEnds(nowMs: number, floorDay = REPLY_MISS_CHAIN_FLOOR_DAY): string[] {
  const floorMs = Date.parse(`${floorDay}T00:00:00+09:00`), stepMs = REPLY_MISS_CHAIN_WINDOW_DAYS * 86_400_000, out: string[] = [];
  if (!Number.isFinite(floorMs) || !Number.isFinite(nowMs)) return out;
  for (let to = nowMs; to > floorMs && out.length < REPLY_MISS_CHAIN_MAX_WINDOWS; to -= stepMs) out.push(new Date(to).toISOString());
  return out;
}
export function replyMissChainNightSteps(jsonPath: string, nowMs: number, env: Record<string, string | undefined> = {}): Array<{ name: string; args: string[]; timeoutMin: number }> {
  if ((env.REPLY_MISS_CHAIN_NIGHT ?? "").trim().toLowerCase() === "off") return [];
  const ends = replyMissChainWindowEnds(nowMs);
  if (!ends.length) return [];
  const d = nightReplyMissChainDirOf(jsonPath, nowMs), rc = join(d, "rc"), miss = join(d, "aix-miss.jsonl"), H = REPLY_MISS_CHAIN_STEP_HEAD;
  return [
    ...ends.map((to, k) => ({ name: `${H} ①差の層の読み直し ${k + 1}/${ends.length}（〜${to.slice(0, 10)} の${REPLY_MISS_CHAIN_WINDOW_DAYS}日・今の物差し・読むだけ・#2045）`,
      args: ["scripts/root-cause-diff.ts", `--to=${to}`, `--days=${REPLY_MISS_CHAIN_WINDOW_DAYS}`, `--cache=${rc}`, "--llm-budget=0", "--examples=0"], timeoutMin: 10 })),
    { name: `${H} ②AIX の外れの軸（reply-miss-chain/<晩>/aix-miss.jsonl・書かない・#2045）`, args: ["scripts/aix-miss-layers.ts", `--json=${miss}`], timeoutMin: 10 },
    { name: `${H} ③数えて書く（quality_daily root_chain:*・朝の切れ目の物差し ③ 統括→ブレイン・#1722 ②・#2045）`, args: ["scripts/reply-miss-chain.ts", `--rc=${rc}`, `--miss=${miss}`, "--write"], timeoutMin: 10 },
  ];
}
/** 2026-12-25 作業員W1（#1709 ②）: 全部の試験の晩の回しの上限（分）。段の時間の上限はこれ＋8分（回しきれない分は次の晩・state は20本ごとと終わりに書く） */
export const ALL_TESTS_NIGHT_BUDGET_MIN = 40;
export function nightZeroCostSteps(jsonPath: string, o: { nowMs?: number; env?: Record<string, string | undefined> } = {}): Array<{ name: string; args: string[]; timeoutMin: number }> {
  const env = o.env ?? process.env;
  return [
    // 2026-12-25 作業員W1（統括役 12/25 03:43 の流れの点検「全部の記録の表も作戦の表の読み出しも毎晩の鎖に入っていない」・台帳 #1682／#1681）:
    //   全部の記録の表（W2 の scripts/full-record-turns.ts・読むだけ・LLM 0・手で流して約4分・係の子は db-throttle の待ちで延びる）→ 作戦の表の読み出し（W1・手元の表だけ・DB も LLM も使わない）。
    //   地図の監査（下の 60日の照らし）より前＝同じ晩の表で作戦の表の朝の1行（exam-cache/strategy-table/summary.json の morningLine）が出る。
    //   表が落ちても読み出しは流れる（前の表を読み直す）→ 流れの点検 strategy_readout_fresh が材料の表の古さ（source.mtime）で赤にする
    { name: "全部の記録の表（exam-cache/full-record/turns.jsonl・#1682）", args: ["scripts/full-record-turns.ts"], timeoutMin: 25 },
    { name: "作戦の表の読み出し（exam-cache/strategy-table/summary.json・朝の1行・#1681）", args: ["scripts/strategy-table-readout.ts"], timeoutMin: 3 },
    { name: "駅ごとの元の数（9/1〜の照らし・竹内さん本人の番は過去の LINE を見る・11/29）", args: ["scripts/audit-route-progress-takeuchi.ts", "--since=2026-09-01", "--max-conv=400", "--first-move", `--json=${jsonPath}`], timeoutMin: 40 },
    // 2026-12-28 作業員W2（台帳 #2002 (a)・統括役 12/28 13時台「晩の json と quality_daily route:map_followup の1行」・W1 と合わせた形「あなたの段を私の map-tree-build の前に」）:
    //   地図の木の追客の枝（お客様が黙った時・全部の記録の表の追客の番から 駅:（黙った時） → 黙った段 → 一手 → 次の駅・LLM 0・DB は読まない・書くのは JST 22〜8時と
    //   同じ晩の記録の時だけ）。全部の記録の表の後（同じ晩の表で作る）・W1 の地図の木（同じ晩に exam-cache/map-tree/followup.json を読んで表 map_tree_nodes に入れる）の前。
    //   駅の想定の表と地図の木の並び（設計知見を葉に結ぶ → 駅の想定の表 → 地図の木）を崩さないよう、その前の 60日の照らしのすぐ後に置く
    { name: "地図の木の追客の枝（exam-cache/map-tree/followup.json・quality_daily route:map_followup・#2002 (a)）", args: ["scripts/map-followup-build.ts", "--write"], timeoutMin: 5 },
    // 2026-12-26 作業員W1（統括役の OK 12/26「strategy-kb-link を晩の鎖に入れる → OK。DB は軽い読みだけ・LLM 0 の時に限ります」・#1763 の候補）:
    //   設計知見（現行 P0〜P2 の題・札・段＋当たった行の本文）と第2の竹内の考えの id を作戦の表の葉に結ぶ（LLM 0・費用0）。kb-links.json は7日で古くなり、
    //   試験の輪（exam-fix-loop の束の考えの id・map_hole）が古い結びを読んでいた。作戦の表の読み出しと地図の監査（60日の照らし）の後・試験の輪の前＝同じ晩の葉で結んだ物を輪が読む
    { name: "設計知見と考えを作戦の表の葉に結ぶ（exam-cache/strategy-table/kb-links.json・#1681 ④・#1763）", args: ["scripts/strategy-kb-link.ts"], timeoutMin: 5 },
    // 2026-12-28 作業員W1（台帳 #1964・統括役 12/28「#1964 は今のまま進めてください」）: 駅の想定の表（竹内さん本人の最新の記録＝同じ晩の全部の記録の表から・
    //   駅ごとの次の駅・一手ごとの次の駅・申込の見込み）を quality_daily route:station_expect の1行に上書き（LLM 0・DB は W2 の朝の数 backdata:map:next1 を1行読むだけ・
    //   書くのは JST 22〜8時だけ＝台本の nightWriteOk）。全部の記録の表の後（同じ晩の表で作る）。ブレインは STATION_EXPECT_LINE が on の時だけ読む（既定 off）
    { name: "駅の想定の表（quality_daily route:station_expect・#1964）", args: ["scripts/station-expect-build.ts", "--write"], timeoutMin: 5 },
    // 2026-12-28 作業員W1（台帳 #2004・統括役 12/28 12時台「晩の json と quality_daily の route:map_tree の1行で進めてください。書き手は1か所に」）: 地図の木
    //   （竹内さん本人の番の表から 駅 → 駅:場面 → お客様の通 → 一手 → 次の駅・LLM 0・表 conductor_turn_vectors の要る列だけを読む・読むのも書くのも JST 22〜8時だけ＝台本の nightWriteOk）。
    //   全部の記録の表の後（一手を同じ晩の記録の番に結ぶ）・駅の想定の表のすぐ後。exam-cache/map-tree/tree.json と quality_daily route:map_tree の1行と表 map_tree_nodes（竹内さん 12/28 13時台 OK・当てるのは統括役・表が無い晩は json と1行だけ。W2 の追客の枝の晩の json exam-cache/map-tree/followup.json が同じ晩・同じ地図ならその節も同じ組に入れる＝表の書き手は1か所）。
    //   2026-12-28 #2012 ②: 同じ段で、枝ごとの判断の当たり（本番の見張り line_watch_turns の竹内さん本人の番を木と同じ行に結ぶ・LLM 0）を quality_daily route:map_tree_branch_hit に1日1行
    { name: "地図の木（exam-cache/map-tree/tree.json・quality_daily route:map_tree と route:map_tree_branch_hit・表 map_tree_nodes・#2004・#2012）", args: ["scripts/map-tree-build.ts", "--write"], timeoutMin: 5 },
    // 2026-12-28 作業員W1（台帳 #2003・統括役 12/28 16時台「quality_daily の名 route:map_tree_routes で良いです。晩の鎖（NIGHT_JOBS）にも入れてください。置く順は地図の木の後です」）:
    //   逆算の道の物差し（会話を1つずつ外して木を作り直し、竹内さん本人の番ごとに道を k=1〜5 通り出して、実際の1手先・2手先が道に入るかを数える・駅の段だけの道と並べる・LLM 0・
    //   表 conductor_turn_vectors の要る列だけを読む・読むのも書くのも JST 22〜8時だけ＝台本の nightWriteOk）。quality_daily route:map_tree_routes に1日1行（value＝k=3 の1手先の入る割合）。
    //   地図の木のすぐ後（同じ晩の表の行で数える）。12/28 の手元の写し 1578行で約22秒
    { name: "逆算の道の物差し（quality_daily route:map_tree_routes・#2003）", args: ["scripts/map-tree-routes-cover.ts", "--write"], timeoutMin: 5 },
    // 2026-12-28 統括役（#2005 (4)）: 細分化の点検3つ（上の照らしの json を読む・束 12/28 晩: 駅の想定の表と地図の木の後に並べた＝「設計知見を葉に結ぶ → 駅の想定の表 → 地図の木」を崩さない・穴の集め口 gap-intake と問いの口 owner-question-intake より前＝同じ晩の数で問いを作る）
    ...subdivideNightSteps(jsonPath, o.nowMs ?? Date.now()),
    { name: "駅ごとの物差し（quality_daily）", args: ["scripts/audit-route-station-daily.ts", `--from=${jsonPath}`, "--since=2026-09-01", "--write"], timeoutMin: 15 },
    // 2026-12-07 作業員A（朝の自己改善・作ったのに回っていない）: 土台 route.now の物差し route:substate_mismatch_v2（同じ照らしの json・DB は書くだけ）
    { name: "駅の中の状態の食い違い（quality_daily route:substate_mismatch_v2）", args: ["scripts/audit-substate-stations.ts", jsonPath, "--write"], timeoutMin: 5 },
    // 2026-11-30 作業員A（#657・統括役の頼み）: 試験の問題で「今どこ」の読み違いの多い組（手元の写しだけ・DB を読まない・ファイルだけ）
    { name: "試験の問題の今どこの読み違い（exam-route-misread.json）", args: ["scripts/audit-exam-route-misread.ts", "--days=14", `--json=${jsonPath}.exam-route-misread.json`], timeoutMin: 5 },
    // 2026-12-24 夜 作業員W1（#1649・竹内さんの決め be7569b1・統括役 12/24 夜「札を付ける台本は毎晩、係の予定で回す」）: 問題ごとの書き手の札と作り直しの印（scripts/brain-exam/writer-labels.json だけ・
    //   材料で決まらない問題だけ messages を1問1回読む・2回目からは変わった問題と7日たった分からないだけ）。流れの点検 exam_writer_labels が見る
    // 2026-12-26 作業員W2（台帳 #1835・統括役 12/26 18時台「夜の作り直しでこの欄を写す所が一度も動いていません」・KB 70417c22 の (3)）: 問題に結んだ第2の竹内の考えの id を
    //   problems.json の thoughts 欄に写す（表 takeuchi_thought_problems の status=in_exam を1回軽く読む・LLM 0・会話は読まない・表が読めない晩は考えの欄に触らない＝#1887 から spec の欄は写す）。W1 の採点（#1832 ②）が読む欄
    // 2026-12-26 作業員W2（#1887）: 考えの欄（#1835）と spec の問題の中身でない欄（試す決め・作戦の欄）を1本で写す＝50MB の問題集を1回だけ読み書き・欄ごとの数を problems.json の隣の problem-fields.json に（流れの点検 problem_fields_reach）
    { name: "問題集の欄（spec の試す決め・作戦の欄と表の考えの欄を problems.json に写す・#1835 #1887）", args: ["scripts/exam-problem-fields.ts"], timeoutMin: 5 },
    { name: "試験の問題の書き手の札（writer-labels.json）", args: ["scripts/exam-writer-labels.ts", "--write"], timeoutMin: 10 },
    // 2026-12-31 作業員W2（台帳 #2076・統括役 12/31 01:4x「#2076 の書面4点を受け取りました。その順で作ってください」）: 訴求の段（appeal-timing の must・suggest・avoid を
    //   問題の会話で回し直す・APPEAL_POSITIVE_VIEWING_OPTIONAL の off と on）×竹内さん本人のその番の一手（spec の nextMoves）の食い違いを作戦の表の葉ごとに数えて晩の初めの1行
    //   （問題集を1問ずつ流して読む・LLM 0・DB 0・本番に書かない・係の置き場の appeal-move-gap/summary.json に問題の番号と数だけ・試験 scripts/lib/__tests__/appeal-move-gap.test.ts）
    { name: "訴求の段×竹内さんの一手の食い違い（葉ごと・off と on・#2076・LLM 0）", args: ["scripts/appeal-move-gap.ts"], timeoutMin: 3 },
    // 2026-11-25 作業員A（#745 ③）: 逆算の計画の この先 の当たり（同じ照らしの json・DB は書くだけ）
    { name: "地図の先読みの当たり（quality_daily）", args: ["scripts/audit-route-backplan-hit.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 5 },
    // 2026-11-26 作業員A（#745 の直し④）: 竹内さんの先読みとの一致（主の物差し・竹内さん本人の文を軽く読む）
    { name: "竹内さんの先読みとの一致（quality_daily）", args: ["scripts/audit-route-backplan-miss.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 10 },
    // 2026-11-26 作業員A（竹内さん 11/26 昼）: 次の石に向かった割合（同じ照らしの json・ブレインの判断は会話ごとに日付で読む）
    { name: "次の石（quality_daily）", args: ["scripts/audit-route-next-stone.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 10 },
    // 2026-11-26 作業員A（竹内さん 11/26「仕組化」）: 連鎖の型を竹内さん本人の新しい番から数え直す（同じ照らしの json・型の n・一手・ブレインとの一致）
    // 2026-11-26 作業員A: 連携の一覧の升を本番の記録（digest.mtk）から数え直す
    { name: "連携の升の数え直し（quality_daily）", args: ["scripts/audit-linkage-gap-recount.ts", "--days=1", "--write"], timeoutMin: 5 },
    { name: "連鎖の型（quality_daily）", args: ["scripts/audit-chain-patterns.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 10 },
    // 2026-11-26 作業員A（#662）: 統括の受け持ち表（持つ／使う／反映する・7日・DB は書くだけ）
    { name: "統括の受け持ち表（quality_daily）", args: ["scripts/audit-conductor-ownership.ts", "--days=7", "--write"], timeoutMin: 5 },
    // 2026-12-27 統括役（台帳 #1879・竹内さん 12/26 17時台「届いたと本番の数で確かめられるまで直し切る輪」・12/27「仕組み作っていって」）: 上の4つの数で同じ段
    //   （持つのに届かない／使うが数えられない／届くのに使われない／一致から遠のいた（揺れの幅の外））が2晩続いた部品を段ごとに1行の台帳へ・2晩 0 で数つきで閉じる
    //   （DB は quality_daily own:* と work_items の軽い読み＋台帳の行だけ書く・LLM 0）。流れの点検 reach_gaps_linked が写し漏れを赤にする
    { name: "連携の切れを台帳へ（reach-gap-ledger・#1879）", args: ["scripts/reach-gap-ledger.ts", "--apply"], timeoutMin: 5 },
    // 2026-11-30 作業員L（輪の表の「手」の段を自動に・統括役の頼み・どれも LLM 0・読むだけ）: 統括の3つを先に、ブレイン・書き手・関係の地図の見つけ口も
    { name: "統括の判断の外れ（check-conductor・gap-intake の口）", args: ["scripts/check-conductor.ts", "--days=7", `--out=${jsonPath}.check-conductor.json`], timeoutMin: 10 },
    { name: "統括の受け持ち表の段（audit-conductor-duty）", args: ["scripts/audit-conductor-duty.ts"], timeoutMin: 5 },
    { name: "統括の入口がブレインに届く（audit-conductor-intake-reach）", args: ["scripts/audit-conductor-intake-reach.ts", "--days=14", "--write"], timeoutMin: 10 },
    // 2026-12-26 作業員W1（台帳 #1832 ①・統括役「NEAR_OPINION_WAIT（pct:10・今朝 09:05 から）の本番の届きも、同じ物差しで毎朝出す」）: 近い番の意見の届き
    //   （時計で切れた・空で返した・読み終えた・意見が届いた・一手の一致）を全体と段の組（NEAR_OPINION_WAIT・NEAR_OPINION_TOP2・BRAIN_MATERIAL_PARALLEL の on／外）で
    //   前の日の 0時から今までを数え、前の日（1日分）と今日（22時台まで）を日ごとに quality_daily brain:near_opinion_reach に書く（読むだけ・LLM 0・今日の行は次の晩に1日分で書き直す）
    { name: "近い番の意見の届き（段の組ごと・quality_daily brain:near_opinion_reach・#1832）", args: ["scripts/audit-near-opinion-daily.ts", "--write"], timeoutMin: 5 },
    // 2026-12-27 作業員W1（台帳 #1762・柱4・統括役 12/27 4時台の OK「夜の鎖に audit-map-axis --write を足すのは OK」・条件5つ）: 地図を軸の点検の1枚の表
    //   （駅・分かれ道ごとの 土台・連携・統括・把握・穴の型・連携の訳）。全部の記録の表と駅ごとの物差しの後＝同じ晩の表と route:station を読む。
    //   quality_daily map_axis:holes に1日1行の上書き・表は <exam-cache>/map-axis/latest.md（作業ツリーを汚さない）・LLM 0・DB は軽い読み（.range の頁）。
    //   台本の中の門で JST 22〜8時の外は書かない。止まったら quality-chain-health の NIGHT_JOBS が赤（流れの点検が読む）
    { name: "地図を軸の点検の1枚の表（quality_daily map_axis:holes・#1762）", args: ["scripts/audit-map-axis.ts", "--write", "--out=auto"], timeoutMin: 5 },
    // 2026-12-27 統括役（台帳 #1880・柱8・竹内さん「抜けないようにちゃんと実行と反映していく／これループで強化」）: 改善の輪の8つのつなぎ目
    //   （見つける→台帳の持ち主→深く調べる→直す→試験→本番反映→本番で測る→強化の判定）を台帳の行ごとに本当の数の元（コミット・work_log・試験のスイッチの数・段の表）で数え、
    //   一番漏れている手を quality_daily loop:joints に1日1行の上書き（LLM 0・読みは .range の頁・台本の中の門で JST 22〜8時の外は書かない）。止まったら NIGHT_JOBS が赤
    { name: "改善の輪のつなぎ目の表（quality_daily loop:joints・#1880）", args: ["scripts/audit-loop-joints.ts", "--write"], timeoutMin: 5 },
    // 2026-12-27 作業員W1（台帳 #598・柱6・統括役 12/27 7時台「台本に --write を足し、quality_daily に1行書く…晩の費用0の段に1行足す（timeoutMin 5）」）:
    //   同じ env の名前をファイルごとに逆の既定（=== "on" と !== "off"）で読む所を app/lib 全体で数える（根本の点検③）。quality_daily env_default:mismatch に
    //   1日1行の上書き（値＝別々のファイルで逆の名前の数・detail.live＝うち本番の値で食い違う・名前と数だけで env の値は入れない）。LLM 0・DB は段の表の軽い読みと1行の書きだけ。
    //   台本の中の門で JST 22〜8時の外は書かない。止まったら quality-chain-health の NIGHT_JOBS が赤
    { name: "同じ env を逆の既定で読む所の数え（quality_daily env_default:mismatch・#598）", args: ["scripts/audit-env-default-reads.ts", "--overrides", "--write"], timeoutMin: 5 },
    // 2026-12-29 作業員W1（台帳 #1677 ③・統括役 12/29 9時台「両方にしてください」）: 段が pct/all なのに印の置き場（app/lib/switch-mark-places.ts）の印が
    //   2日続けて0のスイッチの数を quality_daily switch_mark_place_red に1日1行の上書き（LLM 0・DB は段の表の読みと count（head）の数えと1行の書きだけ・お客様の文は読まない）。
    //   読むのは流れの点検の switch_mark_place の行（scripts/lib/switch-mark-place-facts.ts）。台本の中の門で JST 8〜22時は書かない。止まったら quality-chain-health の NIGHT_JOBS が赤
    { name: "印の置き場の見張り（quality_daily switch_mark_place_red・#1677 ③）", args: ["scripts/audit-switch-mark-places.ts", "--write"], timeoutMin: 5 },
    { name: "ブレインの穴の候補（find-brain-gaps）", args: ["scripts/find-brain-gaps.ts", "--days=30"], timeoutMin: 10 },
    // 2026-12-08 作業員L2（竹内さん KB 379f3ca0 の③・統括役の OK）: 合う AIX が無い場面→提案タブの pending（AIX_GAP_SUGGEST が all の時だけ書く）・朝の1行は aix-gaps.json
    { name: "合う AIX が無い場面（find-aix-gaps）", args: ["scripts/find-aix-gaps.ts", "--days=30", "--write"], timeoutMin: 10 },
    // 2026-12-23 作業員W1（台帳 #1473・竹内さん 12/23 16時 KB 7c013cf3）: 連携の地図（統括の役・P1 の決め・材料のスイッチ・後ろの決め打ちの 段／届き／使われた／決め直し／読む量）
    //   DB は読むだけ・LLM 0・他の仕事の json を読まない。朝の1行は exam-cache/brain-link-map.json（self-improve が読む）
    { name: "連携の地図（brain-link-map）", args: ["scripts/brain-link-map.ts", "--days=7"], timeoutMin: 10 },
    // 2026-12-09 作業員D: AI 提案タブの整理（書かない・上位3つと件数を aix-suggest-top3.json へ・find-aix-gaps の後）
    { name: "AI 提案タブの上位3つ（aix-suggestion-triage）", args: ["scripts/aix-suggestion-triage.ts"], timeoutMin: 5 },
    // 2027-01-01 作業員W1（#2221 ②）: 同じ組の事実の違いに根を付けて quality_daily fact_root:*（scope exam）へ（--fact-roots・--write は台本の中の門で 22〜9時だけ・LLM 0）
    { name: "試験の下書きと竹内さんの実送信（audit-exam-writer-match・前の24時間の組）", args: ["scripts/audit-exam-writer-match.ts", "--recent-hours=24", `--json=${jsonPath}.writer-match.json`, "--fact-roots", "--write"], timeoutMin: 5 },
    { name: "書き手の欄と竹内さんの番（audit-writer-field-takeuchi）", args: ["scripts/audit-writer-field-takeuchi.ts", "--days=30"], timeoutMin: 15 },
    { name: "関係のメーターの見本（audit-relation-meters）", args: ["scripts/audit-relation-meters.ts", "--n=8"], timeoutMin: 5 },
    // 2026-12-01 作業員D（#878・統括役の頼み・輪の表の関係の地図 ②細分化の案・④つなぎ を自動に・どれも LLM 0・読むだけ）:
    //   ② 駅ごとに関係の合図で一手が分かれるか（手元の写しだけ・A の台本）・② 関係の数 × 申込に進んだか（#878 ③ の下準備・本文は出さない）・④ 関係の欄の届きと効き（quality_daily relation:*）
    { name: "関係の地図の細分化の案（relation-subdivide）", args: ["scripts/relation-subdivide.ts", "--days=30", `--json=${jsonPath}.relation-subdivide.json`], timeoutMin: 5 },
    { name: "関係の数 × 申込（audit-relation-weight）", args: ["scripts/audit-relation-weight.ts", "--since=2026-06-01", "--n=300", `--out=${jsonPath}.relation-weight.md`, `--json=${jsonPath}.relation-weight.json`], timeoutMin: 20 },
    { name: "関係の欄の届きと効き（quality_daily relation:*）", args: ["scripts/audit-relation-link.ts", "--days=7", "--write"], timeoutMin: 10 },
    // 2026-12-01 作業員D（統括役の頼み・輪の表の 費用④つなぎ を自動に）: 作業員A の cost-link-plan（11/30・3bbf171cc・中身は変えない・コードを読むだけ・DB/LLM なし）
    { name: "費用の見張りの届け先（cost-link-plan）", args: ["scripts/cost-link-plan.ts", `--json=${jsonPath}.cost-link-plan.json`], timeoutMin: 5 },
    { name: "AIX の外れの組ごとの数（quality_daily）", args: ["scripts/audit-aix-miss-causes.ts", "--days=30", "--write"], timeoutMin: 15 },
    // 2026-12-08 作業員L 2代目（竹内さん 12/08 条件→物件検索→AIX ツールの地図）: 作業員C の aix の段の json を作ってから、欄×段の一致を quality_daily condition:match:* に書く（弱い葉は detail.weak）
    { name: "条件の欄の AIX の採点への届き（condition-aix-stage.json）", args: ["scripts/audit-condition-aix-stage.ts", "--days=30", "--write"], timeoutMin: 5 },
    { name: "条件の地図の一致（quality_daily condition:match:*）", args: ["scripts/audit-condition-map.ts", "--days=1", "--write"], timeoutMin: 5 },
    // 2026-11-25 作業員A（#683・L と表を1本に）: 前の on の回から覚えた表（exam-cache/learned-reach.json・L の reachRowOf が読む）
    { name: "覚えた表（learned-reach.json）", args: ["scripts/build-learned-reach.ts", "--days=60"], timeoutMin: 10 },
    // 2026-11-26 作業員L（#799 ③）: 本番（Claude）と試験（DeepSeek）の割れの型の表（claude-split-learned.json・Claude の確かめの関所が手の表と重ねて読む・ファイルだけ）
    { name: "割れの型の表（claude-split-learned.json）", args: ["scripts/build-claude-split.ts"], timeoutMin: 5 },
    // 2026-11-26 作業員L（#799 ④）: on にした直しの試験での差と本番の一致の動き（7日・14日・quality_daily on_after:*・#610 の突き合わせ）
    { name: "on の後の本番の動き（quality_daily）", args: ["scripts/audit-on-after.ts", "--write"], timeoutMin: 5 },
    // 2026-11-26 作業員L（竹内さん「統括の連携と優先度・かなり重要」）: MATERIAL_PRIORITY の shadow の当たり（前の24時間・quality_daily mp:shadow_hit・11/30 の組の効く問題の元）
    // 2026-11-28 作業員L（#747）: 前の24時間だと竹内さん本人の番が0で決められた番が0（11/27 の晩 n=0）＝11/30 の組の材料にならない→前の7日で数える（晩の仕事なので読みは夜だけ）
    { name: "MATERIAL_PRIORITY の shadow の当たり（quality_daily）", args: ["scripts/audit-material-priority-hit.ts", "--hours=168", "--write"], timeoutMin: 15 },
    // 2026-12-15 作業員W1（#747・統括役の頼み）: 竹内さん本人の番だけでは n が足りないので、スタッフ全体の一手でも当てる（scope all_staff に分けて書く・上の scope all は変えない）
    { name: "MATERIAL_PRIORITY の shadow の当たり・スタッフ全体（quality_daily all_staff）", args: ["scripts/audit-material-priority-hit.ts", "--hours=168", "--write", "--writer=all"], timeoutMin: 15 },
    // 2026-11-27 作業員L（#803 試験の辞書）: 問題の定義・要る材料・前の on の覚え・揺れを1つの表に（exam-cache/exam-dictionary.json・ファイルだけ）と前の7晩の物差し
    { name: "試験の辞書（exam-dictionary.json）", args: ["scripts/build-exam-dictionary.ts", "--eval"], timeoutMin: 5 },
    // 2026-11-29 作業員L（竹内さん 11/29「試験の弱い部分強化する・土台もつくって」）: 試験の土台の表（exam-foundation.json・ファイルだけ）と、基準の無い問題の基準の依頼（EXAM_AUTO_BASELINE=on の時だけ積む）
    // 2026-11-29 作業員L（統括役の頼み・毎晩の点検）: 作ってあるのに todo の候補（台帳の読み1回＋git）と、1,000行の上限で切れうる読みの数（ファイルだけ）
    { name: "作ってあるのに todo の候補（quality_daily ledger:stale:*）", args: ["scripts/audit-ledger-stale.ts", "--write"], timeoutMin: 5 },
    { name: "1,000行の上限で切れうる読み（quality_daily code:limit_over_1000:*）", args: ["scripts/audit-limit-over-1000.ts", "--write"], timeoutMin: 5 },
    // 2026-11-29 作業員L（竹内さん「試験のブレインとブレインはちゃんと連携できているのか」）: 試験の確かな悪化→統括の学びの下書き（exam-lessons-shadow.json・CONDUCTOR_LESSONS_FROM_EXAM=on の時だけ shadow で書く）
    // 2026-11-29 作業員L: スイッチのつながりの表（費用0・DB なし）を試験の土台の前に作る（SWITCH_LINK_COMBO=on の時に組の相手を読む）
    // 2026-11-29 作業員L（built_off の仕分け 2A）: 竹内さんの決定 No.15/17/19/20 の場面の問題の候補（9/1〜・竹内さん本人の番・費用0）
    { name: "決定の場面の問題の候補", args: ["scripts/find-decision-turns.ts", "--since=2026-09-01"], timeoutMin: 15 },
    { name: "スイッチのつながりの表", args: ["scripts/build-switch-links.ts"], timeoutMin: 3 },
    // 2026-12-24 作業員W2（#1587・竹内さん 12/24 の決め KB e6103ed5）: 試験の問題ごとの本番のその番の印・場面（DB は軽く読むだけ・LLM 0・会話の id と文は書かない）。
    //   試験の土台が効く問題（本番で部品の印が立った番）と守り（同じ場面で印が立たなかった番）に使う。置き場が8日より古いと土台は読まない＝毎晩作る
    { name: "本番の印と場面（problem-prod-marks.json）", args: ["scripts/build-problem-prod-marks.ts", "--days=30"], timeoutMin: 5 },
    { name: "試験の土台（exam-foundation.json）", args: ["scripts/build-exam-foundation.ts", "--auto-baseline", "--auto-queue"], timeoutMin: 5 },
    // 2026-11-27 作業員L（#816 スイッチの一生の台帳）: 既定 off の部品ごとの1行と「試す／退役／印が先」の候補（exam-cache/switch-life.json・朝の1枚の1行・DB は台帳と設計知見の軽い読み・積まない）
    { name: "スイッチの一生（switch-life.json）", args: ["scripts/switch-life.ts", "--write"], timeoutMin: 30 },
    // 2026-11-30 作業員L（統括役の頼み・#407 の型）: 台帳で on の行を本番の実際（env・段階・コードの既定）と照らす（スイッチの一生の後・LLM 0・DB 0）
    { name: "台帳の on と本番の照らし（ledger-on-prod.json）", args: ["scripts/audit-ledger-on-prod.ts", "--write"], timeoutMin: 3 },
    // 2026-11-29 作業員L（竹内さん「道具の道筋の地図は特に細分化して作りこむ」）: スイッチの一生の後に道具の道筋の地図（費用0・quality_daily の toolmap:*）
    { name: "道具の道筋の地図（tool-route-map.json）", args: ["scripts/build-tool-route-map.ts", "--write"], timeoutMin: 5 },
    // 2026-11-30 作業員L（#670・統括役の決め）: 場面ごとの切り替えの表（影の比べ・上げるのは案だけ・戻すのだけ rollout_overrides へ・LLM 0）
    // 2026-11-30 作業員L（#684・統括役の決め）: 余地の関所を前の7晩の組になぞる（EXAM_ROOM_GATE はまだ off・止める組が出始めたら統括役へ・朝の1枚の1行）
    { name: "余地の関所のなぞり（room-rule.json）", args: ["scripts/audit-room-rule.ts", "--days=7", "--write-json"], timeoutMin: 10 },
    { name: "場面ごとの切り替えの表（provider-scene-table.json）", args: ["scripts/build-provider-scene-table.ts", "--days=14", "--apply-back"], timeoutMin: 5 },
    // 2026-11-28 作業員L（#806 お客様のカルテ）: 前の7日の会話にカルテの計算を当てて、出る割合・欄ごとの埋まり・審査の事情で落とした欄を数える（quality_daily karte:*・本番の会話を軽く読む・LLM 0）
    // 2026-12-01 作業員L（#903・統括役の頼み・作業場所 w21-night の 799f42582 から写した・数える側だけ＝本体 COMPANY_FACT_PROACTIVE は作業員A）: 竹内さんの手打ちで聞かれていない会社の事実を先回りで書いた番を種類×場面で（読むだけ・LLM なし・会話 id は頭8字だけ）
    { name: "会社の事実の先回りの数え（company-fact-proactive.json）", args: ["scripts/count-company-fact-proactive.ts", "--days=60", "--limit=300", `--json=${jsonPath}.company-fact-proactive.json`], timeoutMin: 15 },
    // 2026-12-01 作業員L（統括役の頼み・竹内さん「土台として強化されていく仕組み」）: 試験の外れを層（連携・統括・ブレイン・書き手）で数える（ファイルだけ読む・exam-miss-layer.json＝gap-intake が層つきの穴として読む）
    { name: "試験の外れの層（exam-miss-layer.json）", args: ["scripts/audit-exam-miss-layer.ts", "--days=7", "--write"], timeoutMin: 5 },
    // 2026-12-26 作業員W1（台帳 #1786・#1770・統括役 12/26「試験の鎖から audit-exam-part-reach を呼ぶ件: 置き場は exam-night-jobs・手元のファイルだけ・LLM 0・DB 0 なら OK は要らない」）:
    //   実際の外れの晩の組の新しい対（rt-on-<晩>-<組>／rt-main-<晩>-<組>）で連携の4つ（持つ→届く→使う→反映）を部品ごとに数える（読むのは結果とカセットだけ・約3秒）。
    //   書く物は数だけの <exam-cache>/exam-part-reach/rt-<晩>.json と latest.json（試験の輪 scripts/exam-fix-loop.ts の済みの関所が読む）。対が無い晩は何もせず 0
    EXAM_PART_REACH_STEP,
    // 2026-12-02 作業員A（L2 の地図の型の表・統括役の頼み）: 返信の組み立ての地図と AIX の連携の地図（ファイルだけ読む・LLM なし・DB に書かない）。--write で exam-cache の直下に { gaps }（gap-intake が readLayerGapFiles で読む）
    { name: "返信の組み立ての地図（reply-assembly.json・答案だけ）", args: ["scripts/audit-reply-assembly.ts", "--src=exam", "--days=14", "--write"], timeoutMin: 5 },
    { name: "AIX の連携の地図（aix-linkage.json・答案だけ）", args: ["scripts/audit-aix-linkage.ts", "--days=30", "--write", `--intake-draft=${jsonPath}.aix-link-intake.md`], timeoutMin: 5 },
    { name: "お客様のカルテの物差し（quality_daily karte:*）", args: ["scripts/audit-customer-karte.ts", "--days=7", "--max-conv=150", "--write", "--wait-min=20"], timeoutMin: 15 },
    // 2026-11-28 作業員L（統括役の決め・試験の費用は llm_usage_logs の名札で数えるのが正）: 前の3晩の 係の試験・手元の試験・ほか（DB の関数 exam_cost_by_night の集計1本・LLM 0）
    { name: "試験の費用の名札ごとの数え（quality_daily exam_cost:*）", args: ["scripts/audit-exam-cost-daily.ts", "--nights=3", "--write"], timeoutMin: 5 },
    // 2026-11-29 作業員L（朝の1枚 11/27 の next.situation_grasp「本番の直近の記録に1行も無い」）: 現状把握の物差しを係の答案の新しい3本に当てて cron_run_logs に1行（ファイルだけ読む・LLM 0・DB は書くだけ）
    { name: "現状把握の物差し（cron_run_logs situation-grasp）", args: ["scripts/audit-situation-grasp.ts", "--latest=3", "--write"], timeoutMin: 10 },
    // 2026-11-28 作業員L（#811 任せられる度）: 番の行（個人情報あり＝係の置き場の json の隣・リポジトリに置かない）→ 場面ごとの表を quality_daily deleg:* に（LLM 0）
    { name: "任せられる度の番の行（#811 の元）", args: ["scripts/audit-split-reply-aix.ts", "--days=30", `--out=${jsonPath}.deleg-turns.jsonl`], timeoutMin: 20 },
    { name: "任せられる度（quality_daily deleg:*）", args: ["scripts/audit-delegation-index.ts", `--from=${jsonPath}.deleg-turns.jsonl`, "--write", "--wait-min=10"], timeoutMin: 15 },
    // 2026-11-29 作業員A（#880 自動返信の地図・統括役の頼み③）: 任せられる度の後に、見張りの同じ意味の列と並べて場面ごとの駅を quality_daily automap:* に（LLM 0・記録だけ・自動送信は off のまま）
    { name: "自動返信の地図（quality_daily automap:*）", args: ["scripts/audit-auto-reply-map.ts", "--days=30", "--write"], timeoutMin: 15 },
    // 2026-11-29 作業員A（#883・竹内さんの決め 11/29・統括役「まず shadow で数日」）: 内覧の記録を会話にそろえる計画の数（書かない・quality_daily viewing_sync:*・朝の1枚）
    // 2026-12-28 統括役（#1997）: 空きの memory を最長10分待つ（12/27 の晩 825MB で待たずに落ちた・ふだん 17〜19秒なので 15分の枠に収まる）
    { name: "内覧の記録の shadow（quality_daily viewing_sync:*）", args: ["scripts/audit-viewing-sync.ts", "--days=21", "--write", "--wait-min=10"], timeoutMin: 15 },
    // 2026-11-28 作業員L（#803 ①・#686）: 試験の効率の物差し（test:efficiency:*）は 11/25 に1回書いたきりで、朝の1枚の「試験の効率」が古い数を出していた。
    //   晩の初め（22時）に流すので、数えるのは前の晩（--night＝JST の日付の前の晩・既定のままだと始まったばかりの今夜で空になる）。台帳への自動の積み（--write-items）は統括役の決めの後
    { name: "試験の効率の物差し（quality_daily test:efficiency:*）", args: ["scripts/audit-night-cost.ts", `--night=${new Date(Date.now() + 9 * 3_600_000 - 34 * 3_600_000).toISOString().slice(0, 10)}`, "--days=7", "--write"], timeoutMin: 10 },
    // 2026-11-28 作業員L（#664 約束の一生）: 段ごとの数（promise_life:*）は 11/25 に1回書いたきりで、朝の1枚が古い数を出し続けていた＝毎晩数え直す。
    //   元の3本（種類の網は本番と同じ＝PROMISE_KIND_WIDE2 だけ on・B1・閉じた時刻）を係の置き場の json に書き、最後の1本が quality_daily に書く（LLM 0）
    { name: "約束の種類の数え（約束の一生の元）", args: ["scripts/audit-promise-kinds.ts", "--days=14", "--wide2", `--out=${jsonPath}.promise-kinds.json`], timeoutMin: 15 },
    { name: "約束を期限内に果たした割合 B1（約束の一生の元）", args: ["scripts/audit-promise-kept.ts", "--days=30", "--max-convs=400", `--out=${jsonPath}.promise-b1.json`], timeoutMin: 30 },
    { name: "約束の閉じた時刻（約束の一生の元）", args: ["scripts/list-done-at-backfill.ts", "--days=60", `--out=${jsonPath}.promise-done.json`], timeoutMin: 10 },
    // 2026-11-30 作業員L（#664 ⑤・統括役の決め）: 約束の知らせ2つ（期限の前・週明け・既定 off）の shadow＝出していたら何件出たか（B1 の後・LLM 0・DB 0）
    { name: "約束の知らせの shadow（promise-reminders）", args: ["scripts/audit-promise-reminders.ts", `--b1=${jsonPath}.promise-b1.json`, `--json=${jsonPath}.promise-reminders.json`, "--write-json"], timeoutMin: 3 },
    // 2026-11-30 作業員L（#664 ④）: 期限を過ぎた約束がブレインの番に渡ったかの元（判断の記録の時刻と digest.odp・会話は頭8字）
    { name: "判断の記録の odp（約束の一生の④の元）", args: ["scripts/dump-decision-odp.ts", "--days=35", `--out=${jsonPath}.decision-odp.json`], timeoutMin: 10 },
    { name: "約束の一生の段ごとの数（quality_daily promise_life:*）", args: ["scripts/audit-promise-lifecycle.ts", `--kinds=${jsonPath}.promise-kinds.json`, `--b1=${jsonPath}.promise-b1.json`, `--done=${jsonPath}.promise-done.json`, `--odp=${jsonPath}.decision-odp.json`, "--write"], timeoutMin: 5 },
    // 2026-11-26 作業員L（#799 ⑤）: 週の全部 on の組の候補（土曜の晩だけ作る・係の置き場の md に足すだけ・積まない）
    //   統括役 11/26 の決め: 土曜に作って係の候補（memory/night_bundle_candidates.md・係の作業ツリーから ../../../memory）に足し、日曜の晩に流す
    { name: "週の全部 on の組の候補（土曜だけ）", args: ["scripts/plan-week-combo.ts", "--weekly", "--write=../../../memory/night_bundle_candidates.md"], timeoutMin: 5 },
    // 2026-11-27 作業員A（統括役の頼み）: #812 影の自動返信の2週間の数え（14日・候補の場面が出たら統括役から竹内さんへ）と、
    //   #687 地図の木の毎晩の数え直し（同じ照らしの json から木を作り、前の晩と比べて一番弱い節）。どれも費用0・LLM なし
    { name: "影の自動返信（quality_daily の shadow:*・14日）", args: ["scripts/audit-shadow-auto.ts", "--days=14", "--write", `--out=${jsonPath.replace(/\.json$/, "")}-shadow-aix-as-reply.json`], timeoutMin: 5 },
    { name: "地図の木（#804・木の json）", args: ["scripts/audit-scene-branches.ts", `--from=${jsonPath}`, `--tree-out=${jsonPath.replace(/\.json$/, "")}-tree.json`], timeoutMin: 10 },
    { name: "試験を寄せる場面の順位（#823 ③・quality_daily の exam_focus:top）", args: ["scripts/audit-exam-focus-scenes.ts", "--days=14", "--write"], timeoutMin: 5 },
    // 2026-11-28 作業員A（#857）: 条件の書き込みの取り合いの数（関所の記録が番の外で捨てられていた分を履歴から数える・費用0・LLM なし）
    { name: "条件の取り合いの数（#857・quality_daily の arbiter:*）", args: ["scripts/audit-condition-write-arbiter.ts", "--days=30", "--write"], timeoutMin: 5 },
    { name: "地図の木の毎晩の数え直し（#687・quality_daily の tree:*）", args: ["scripts/nightly-scene-tree.ts", `--tree=${jsonPath.replace(/\.json$/, "")}-tree.json`, "--write"], timeoutMin: 5 },
    // 2026-11-28 作業員A（#755・統括役の決め）: 訴求を場面で分けて数える（同じ照らしの json・材料やブレインには入れず物差しとして毎晩ためる・quality_daily の appeal:scene:*）
    { name: "訴求を場面で分けて（#755・quality_daily の appeal:scene:*）", args: ["scripts/audit-appeal-by-scene.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 5 },
    // 2026-11-28 作業員A（#675・統括役の決め）: 地図の外の off の行は linkage-map.ts に手で写さず、毎晩 --offparts で作り直す（ファイルだけ・DB は読むだけ）
    //   -offparts.json＝地図の外の行（読む所から・auto.<スイッチ>）・-offreasons.json＝built_off の全行の off の理由と鎖の場所
    { name: "地図の外の off の行（#675・offparts の json）", args: ["scripts/audit-off-reasons.ts", "--offparts", `--gen=${jsonPath.replace(/\.json$/, "")}-offparts.json`, `--json=${jsonPath.replace(/\.json$/, "")}-offreasons.json`], timeoutMin: 5 },
    // 2026-11-29 作業員A（#753）: 土台「気持ち」の物差しを場面で分けて（下書きを出した同じ番・7日・quality_daily の writer_link:latent_kind:in_draft:scene:*）
    { name: "気持ちを場面で分けて（#753・quality_daily の writer_link:latent_kind:in_draft:scene:*）", args: ["scripts/audit-feeling-by-scene.ts", "--hours=168", "--write"], timeoutMin: 5 },
    // 2026-11-29 作業員A（#766）: 土台「決めに行く」の物差しを場面で分けて（決めに行った番の60日の json → 同じ照らしの json の駅で分ける・quality_daily の route:closing:scene:*）
    { name: "決めに行った番（#766・closing の json・60日）", args: ["scripts/audit-closing-takeuchi.ts", "--days=60", `--json=${jsonPath.replace(/\.json$/, "")}-closing.json`], timeoutMin: 30 },
    { name: "決めに行くを場面で分けて（#766・quality_daily の route:closing:scene:*）", args: ["scripts/audit-closing-by-scene.ts", `--closing=${jsonPath.replace(/\.json$/, "")}-closing.json`, `--from=${jsonPath}`, "--write"], timeoutMin: 5 },
    // 2026-11-29 作業員A（竹内さん 11/29「試験の弱い部分強化」）: 試験の問題を地図の場面で数え、本番の竹内さん本人の番と比べる（spec.json×同じ照らしの json・quality_daily の exam:scene_problems:*・朝の1枚の弱い駅の行が読む）
    // 2026-11-30 作業員A（統括役の決め B1）: 現状把握の物差しの毎晩1行は L の --latest=3 の手（上）にまとめた（合わせ・同じ手が2つ並ぶため A の --since-hours=36 の行を外した）
    { name: "試験の問題の場面（exam:scene_problems:*）", args: ["scripts/audit-exam-scene-coverage.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 5 },
    // 2026-11-29 作業員A（竹内さんの決め 11/29「自動で on にしてよい」）: 前の晩の結果を組ごとに読む（ファイルだけ）・悪化した組の原因を分ける組を候補の md に・
    //   3つがそろったスイッチを最初の段で on（--apply は AUTO_STAGE_ON_FROM_EXAM=on の時だけ書く・既定 off）
    { name: "前の晩の結果の読み（自動で on の候補・原因を分ける組）", args: ["scripts/audit-night-results.ts", "--hours=24", "--write-candidates", "--apply", `--json=${jsonPath.replace(/\.json$/, "")}-night-results.json`, `--lessons-out=${jsonPath.replace(/\.json$/, "")}-exam-lessons.json`, "--frame-sec=300"], timeoutMin: 5 }, // 2027-01-02 W2: 回の枠（5分）を渡す
    // 2026-12-09 作業員D（竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」）: 前の晩の回を判断に使えなかった訳ごとに数え、直しの候補と翌晩の積み直しの案（exam-unusable.json・DB は EXAM_UNUSABLE_LOOP の時だけ）
    { name: "判断に使えなかった試験の訳（audit-exam-unusable）", args: ["scripts/audit-exam-unusable.ts"], timeoutMin: 3 },
    // 2026-12-09 作業員D（竹内さん 12/09「試験の質も上げていくように仕組み化する」）: 試験の質の物差し7つ（exam-quality.json・DB は EXAM_QUALITY_METRICS の時だけ quality_daily exam:* と台帳）
    { name: "試験の質の物差し（audit-exam-quality）", args: ["scripts/audit-exam-quality.ts"], timeoutMin: 3 },
    // 2026-11-30 作業員L（竹内さん 11/30「ここの部分徹底的に強化する」・統括役の最優先）: 穴の集め口（今ある見つけ口のファイルを同じ形に・重ねない・閉じる・試験の問題の候補・記録だけ・台帳には書かない）
    // 2026-11-30 作業員L（竹内さん 11/30「仕組化して強化できるところは仕組化する」）: 輪の表（分野×輪の段の 自動／手／無い・LLM 0・DB 0）＝集め口の前に
    // 2026-11-30 作業員L（統括役の頼み）: 分野ごとの ⑤閉じる（直しの on の前後で分野の物差しが上がったか・LLM 0・読むだけ）
    { name: "分野ごとの閉じる（domain-close.json）", args: ["scripts/audit-domain-close.ts", "--write"], timeoutMin: 5 },
    { name: "輪の表（loop-table.json）", args: ["scripts/audit-loop-table.ts", "--write"], timeoutMin: 2 },
    // 2026-12-02 作業員L 2代目（統括役の頼み・地図の型をそろえる）: 時間の地図（写しだけ・LLM 0・DB は物差しの値 time_map:* だけ quality_daily に＝統括役の決め 12/02）と地図の型の表（コードを読むだけ）＝集め口の前に
    { name: "時間の地図（time-map.json・物差し time_map:* は quality_daily へ）", args: ["scripts/audit-time-map.ts", "--write", "--qd"], timeoutMin: 3 },
    // 2026-12-02 作業員L 2代目（竹内さん 12/02 午後「ここの連携の部分かなり重要」）: 物件出しの条件の連携の地図（段と段の間の届き・DB は読むだけ・quality_daily は condition_link:* だけ）
    { name: "条件の連携の地図（condition-link.json・quality_daily condition_link:*）", args: ["scripts/audit-condition-link.ts", "--db", "--write"], timeoutMin: 5 },
    { name: "地図の型の表（map-types.json）", args: ["scripts/audit-map-types.ts", "--write"], timeoutMin: 2 },
    // 2026-12-03 作業員L 2代目（竹内さん 12/03「つくる」・CLAUDE.md「返信は100%一致が目標」）: 竹内さん本人の返信の番の一致（見張りの判定を数えるだけ・LLM 0・
    //   読むのは竹内さんの番の行 約700行/90日）＝毎朝の1枚の一番上の1行（reply-match.json）・quality_daily reply_turn:*_30d／_90d（scope=all）
    { name: "返信の一致（reply-match.json・quality_daily reply_turn:*）", args: ["scripts/audit-reply-match-daily.ts", "--write", "--qd"], timeoutMin: 5 },
    // 2026-12-01 作業員C（統括役の頼み）: 物件の地図（写しと手元の答案だけ・LLM 0・DB 0）＝集め口の前に（出し直し・見送りの出し直し・取り違えの穴）
    { name: "物件の地図（property-map.json）", args: ["scripts/audit-property-map.ts", "--prod", "--write"], timeoutMin: 15 }, // 2026-12-02 作業員D（統括役の決め）: --prod（見積書の照らし＝見積の閉じる estimate:property_match の元・DB を読むだけ・書くのは exam-cache だけ）。12/02 C の段の数え（prodByStage→pickup:chosen_rate）も同じ --prod --write で書く・--skip-mixups は付けない（取り違えの照らしも要る）
    // 2026-12-01 作業員D（統括役の頼み・竹内さん「ブレインと連携して細かく」）: 竹内さんの決め × 試験の正解 × ブレインへの届き（decision-exam-align.json・gap-intake の前）
    // 2026-12-24 作業員W2（#1623・試験の考え方の正本 scripts/lib/exam-thinking-canon.ts の原則2・3・4 の数の元・KB e6d3fb79・2e17981f）:
    //   問題の目録とつなぎ（exam_problem_index・exam_problem_kb_links）は 11/18、近さの選びの記録（exam-problem-rag.json）は 11/27 から止まっていた＝書き手が晩の仕事に無かった。
    //   埋め込みは文の変わった問題だけ（1問 約$0.000006・伏せてから）。退役の見張りは決めと正解の点検の前（同じ晩の数が朝に並ぶ・台帳の見直し待ちは夜だけ書く）
    ...examRagNightSteps({ nowMs: o.nowMs, env }),
    { name: "試験の正解の見直し待ち（退役した決めを持つ問題・problem-decisions-retired.json・台帳）", args: ["scripts/exam-problem-decisions.ts", "--retired-watch", "--write-ledger"], timeoutMin: 10 },
    { name: "竹内さんの決めと試験の正解・届き（decision-exam-align.json）", args: ["scripts/audit-decision-exam-align.ts", "--days=7", "--write"], timeoutMin: 10 },
    // 2026-12-26 作業員W1（台帳 #1786・統括役 12/26 の OK「① 輪の台本を同じ鎖の decision-exam-align の後に置く（--db --prod-delay の軽い読み）」）:
    //   試験の外れの型を 4つ（質・土台・整理・連携）と柱に分け、束ねる先と済みの関所を計画の json に（読むのは上の decision-exam-align.json と連携の4つ・台帳の開いた行・本番の段ごとの遅れ）
    EXAM_FIX_LOOP_STEP,
    { name: "効いた直しの型を広げる案（fix-pattern-spread.json・KB 0f38f47f）", args: ["scripts/audit-fix-pattern-spread.ts", "--days=30", "--write"], timeoutMin: 5 },
    // 2026-12-01 作業員D（統括役の頼み）: ストレージの見張り（毎晩は C の空きだけ・日曜の晩と空きが 15GB を切った晩は全部・何も消さない）
    { name: "ストレージの見張り（storage-watch.json）", args: ["scripts/audit-storage-watch.ts", "--write", /* 2026-12-20 統括役（竹内さん「毎週自動でよい」）: 毎週の全部数えの晩だけ、main に入りきった写しを片付ける（台帳を読めない晩は消さない） */ "--apply-when-full"], timeoutMin: 40 },
    // 2026-12-01 作業員D（統括役の頼み・土台 n.asks）: お客様の頼み事の地図（本番の会話 30日・200件・葉ごとに答えた／約束を果たした／答え漏れ／約束の抜け／聞き返し）。gap-intake より前に並べる必要は無い（次の晩に読む）
    { name: "お客様の頼み事の地図（asks-map.json）", args: ["scripts/audit-asks-map.ts", "--db", "--days=30", "--n=200", "--write", /* 2026-12-09 作業員L2（統括役の OK）: 費用の問いを葉に分けて数える（ASKS_COST_LEAF・費用0・12/16 まで見る） */ "--cost-leaf"], timeoutMin: 15 },
    // 2026-12-01 作業員L（#670・竹内さん 12/01「ブレインのところをオープンAIにスイッチできるように」「月 $200 で」）: ブレインを全部 OpenAI にした時の月の見込み（LLM 0・本番の使用量を読むだけ）
    { name: "ブレインを OpenAI にした時の月の見込み（brain-openai-forecast.json）", args: ["scripts/audit-brain-openai-forecast.ts", "--days=7", "--write"], timeoutMin: 10 },
    // 2026-12-02 作業員L（統括役の頼み・本番の出しが 11/28〜12/01 に3日止まっていた）: 出しの見張り（READY・main の先頭か・遅れの時間。LLM 0・DB 0）
    { name: "出しの見張り（deploy-watch.json）", args: ["scripts/audit-deploy-watch.ts", "--write"], timeoutMin: 3 },
    { name: "頼み事の漏れの細分化（asks-gap-subdivide.json・gap-intake の前）", args: ["scripts/audit-asks-gap-subdivide.ts", "--days=30", "--n=200", "--write"], timeoutMin: 10 }, // 2026-12-02 作業員D
    // 2026-12-02 作業員D（統括役の決め＝新しい仕組みの候補 #11・#32）: 竹内さんへの質問の閉じるの物差し（quality_daily owner_q:*）・連携の地図の見張り（読むだけ・--write なし＝cron_run_logs に書かない）
    { name: "竹内さんへの質問の物差し（quality_daily owner_q:*）", args: ["scripts/audit-owner-questions-metrics.ts", "--write"], timeoutMin: 2 },
    { name: "連携の地図の見張り（読むだけ）", args: ["scripts/linkage-watch.ts"], timeoutMin: 5 },
    { name: "分野の閉じるの物差し（health:failures・kb:eval_miss・auto_reply_map:auto_scenes・owner_q:answered_to_kb）", args: ["scripts/audit-domain-close-metrics.ts", "--write"], timeoutMin: 3 }, // 2026-12-02 作業員D（L から引き取り・自動返信の地図・内覧の記録・物件の地図の行の後）
    { name: "物件出しの条件の読み取り（condition_read:*・C の束 condition-read-set.json）", args: ["scripts/audit-condition-read.ts", "--write"], timeoutMin: 3 }, // 2026-12-02 作業員D（竹内さん「これ優先で細かく把握」・LLM なし・束が無ければ何もしない）
    // 2026-12-02 作業員D（L から引き取り・統括役の決め＝新しい仕組みの候補 #19〜#30・#41）: 輪の表の「手」の段の台本を晩に（どれも LLM なし・DB に書かない・出力は画面か exam-cache だけ）
    ...[
      "audit-estimate-unsent-cause --days=30", "audit-estimate-reactions", "audit-estimate-body", "audit-estimate-handoff", // 見積 ①〜④
      "audit-viewing-flow", "audit-viewing-stage", "audit-viewing-detail-promise --days=30", // 内覧 ①②④
      "audit-pickup-understanding --days=30", "audit-pickup-condition", "audit-pickup-scores", // 物件出し ①〜③
      "audit-learn-garbage", "audit-learn-material", // 学び ①②
      "auto-send-line", // 自動返信の地図 ④（exam-cache/auto-send-line に日ごとの json・md）
    ].map((c) => { const [s, ...a] = c.split(" "); return { name: `輪の表の手の段（${s}）`, args: [`scripts/${s}.ts`, ...a], timeoutMin: 15 }; }),
    // 2026-12-02 作業員L 2代目（竹内さん 12/02「on にならなかったのも細分化して強化する仕組み」・統括役の頼み）: 前の晩の試験の組の結果を理由ごとに（LLM 0・台帳は読むだけ・集め口の前）
    { name: "on にならなかったスイッチの細分化（not-on-subdivide.json）", args: ["scripts/audit-not-on-subdivide.ts", "--db", "--write"], timeoutMin: 3 },
    // 2026-12-07 作業員L 2代目（竹内さん 12/06「細かくしていく仕組化」・統括役の頼み）: 細かくできる葉（本番の外れ×一手の割れ・影の遠のき・LLM 0・読むだけ）→ gap-intake と朝の1枚が読む
    { name: "細かくできる葉（subdivide-leaves.json）", args: ["scripts/audit-subdivide-leaves.ts", `--from=${jsonPath}`, "--write"], timeoutMin: 5 },
    { name: "穴の集め口（gap-intake.json）", args: ["scripts/gap-intake.ts", "--db", "--write"], timeoutMin: 5 },
    // 2026-12-01 作業員D（統括役の頼み・L から回した）: 新しい仕組みの候補の貯め口（横展開・輪の表・新しい土台／地図・外の調べの md・上位3を朝の1枚へ・決め済みは二度出さない）
    { name: "新しい仕組みの候補（mechanism-candidates.json）", args: ["scripts/audit-mechanism-candidates.ts", "--write"], timeoutMin: 2 },
    // 2026-11-30 作業員L（統括役の頼み）: 完成度の1行（輪の表・gap-intake の後・朝の1枚の一番上・止まった段は次の晩の gap-intake が穴として読む）
    { name: "完成度の1行（completeness.json）", args: ["scripts/audit-completeness.ts", "--db", "--write"], timeoutMin: 3 },
    // 2026-11-30 作業員L（竹内さん 11/30「貯めればよい」・統括役の頼み）: 竹内さんの決めが要る物を owner_questions に貯める口。初めの数晩は --write なし＝書くはずの行を owner-questions-pending.json に（統括役が読む）・答えから設計知見の下書き
    { name: "竹内さんへの質問の貯め口（記録だけ）", args: ["scripts/owner-question-intake.ts", "--db", "--kb-drafts"], timeoutMin: 3 },
    // 2026-12-10 作業員F（竹内さん 12/10 17:25・17:35「優先度あげて・過去30日よりもさかのぼって・仕組みも整える」・統括役の頼み）: スタッフが下書きを直して送った番の差を
    //   部分（受け入れ・答え・次の一手・提案・内覧・事実）に分け、根本の層（読み違い／材料／上書き／生成／最終チェック／言い回し）ごとに quality_daily root_layer:*・brain_staff_match:* へ。
    //   続けて遡り（印 exam-cache/root-cause/state.json・quality_daily root_layer:progress）で30日ずつ過去へ。どちらも決定論（LLM 0）。作業員D の self-improve が読む
    { name: "差の根本の層（直近30日・root_layer:*）", args: ["scripts/root-cause-diff.ts", "--days=30", "--write", "--llm-budget=0", "--examples=5"], timeoutMin: 20 },
    { name: "差の根本の層の遡り（30日ずつ過去へ・root_layer_past:*）", args: ["scripts/root-cause-diff.ts", "--backfill", "--write", "--llm-budget=0", "--examples=0"], timeoutMin: 20 },
    // 2026-12-24 作業員W2（#1644・統括役の頼み「古い決め打ちと今のブレインを毎晩並べ、ブレインの方が実際に合う家族は下げの候補（台帳＋試験）」）: 判断の段（digest.la と最後の一手が違う番）と
    //   最終の点検（消した文が送った文に残ったか）を30日で実際の一手と比べる（LLM 0・読むだけ＋quality_daily rule_vs_brain・候補は台帳 origin=found_gap・RULE_VS_BRAIN_LEDGER=off で台帳だけ止まる）
    { name: "古い決め打ちとブレイン（rule-vs-brain・quality_daily rule_vs_brain・下げの候補）", args: ["scripts/audit-rule-vs-brain.ts", "--days=30", "--write"], timeoutMin: 20 },
    // 2026-12-25 作業員W1（台帳 #1719）: 作業員D の質の仕組みの晩の数え5本（差の根本の層の後・朝の quality-chain-health と切れ目の物差しが読む・他の仕事の json を読まない）
    ...qualityChainNightSteps(env),
    // 2026-12-29 作業員W1（台帳 #1833・統括役 12/29 10時台「phrase-source-count は晩の鎖に入れてください（LLM 0・費用0なら決めは「入れる」）。毎晩の竹内さんの送信で
    //   出所ごとの数が出れば、#2058 の効きを測る物差しになります」）: 竹内さんの全部の送信（7/11〜）と AI の下書きの対で、句の出所（決め・出口・書き手・ナレッジ）・何卒の比べ・
    //   指示の食い違い・手の直しを数えて quality_daily phrase_*（scope takeuchi・day＝晩の鍵・1晩 約620行の上書き）。12/26 の晩の手の2回（59秒）だけで止まっていた。
    //   LLM 0・DB は読むだけ＋quality_daily の upsert だけ。台本の中の門で --write は JST 22〜8時の外は書かない。質の仕組みの数え（同じ晩の層）の後
    { name: "句の出所の数え（quality_daily phrase_*・#1833）", args: ["scripts/phrase-source-count.ts", "--write"], timeoutMin: 10 },
    // 2026-12-29 統括役（13時の見回り・流れの点検の赤「compound 12-25・road 12-25 は1〜2日だけ書かれて止まり書き手がどこからも流れない」）: 作業員W1 が 12/25 に作った
    //   本番までの道の地図（#1641）と複利の線の6つ（#1666）。台本の頭「晩の鎖に入れるのは了承の後」＝統括役が入れる。記録だけ・LLM 0・費用 0・小さい表だけ読む。
    //   --ledger（台帳の行を足す）は入れない（自動で見つけた穴が既に 618＝整理の赤・足すのは別の決め）
    { name: "本番までの道の地図と複利の線の6つ（quality_daily compound:*・road:*・#1641・#1666）", args: ["scripts/compound-road-daily.ts", "--write"], timeoutMin: 5 },
    // 2026-12-31 統括役（#2045・同じ形の2本目＝12/25 に手で1回書いて止まった族 root_chain）: 返信の外れの「最初に切れたつなぎ」の3段（材料2つを同じ晩に作って渡す・
    //   差の根本の層の直近と遡り・質の仕組みの6本より後＝同じ晩の層と AIX の外れの後に数える・置き場は晩ごと・全部 LLM 0）。中身は replyMissChainNightSteps の注
    ...replyMissChainNightSteps(jsonPath, o.nowMs ?? Date.now(), env),
    // 2027-01-01 作業員W1（台帳 #2217・#2221 問3・統括役 01/01 の答え 4＝ア「事実の根の前」）: 外れた判断の番ごとの層と連携の切れ目（本番 reply_match_28d の番・試験の答案）
    //   （scripts/audit-miss-layer.ts・quality_daily miss_layer:*・土台の穴の型 foundation_gap:miss_layer＝下の土台の穴を台帳へが同じ晩に読む）。LLM 0・本番は60行ほどの軽い読み・
    //   --write は台本の中の門で夜だけ・json は exam-cache/miss-layer/<主の日>.json。返信の外れの連鎖のすぐ後・事実の根のすぐ前
    // 2027-01-02 作業員W1（#2282・#2217 の子）: --exam-table を足す。01/01 の晩は試験の答案の表の行と木を読まず（table_not_read が 77番全部）、
    //   試験の外れ 39番のうち「分からない」20番（見ていない層 木 20・駅 17）になっていた。表の行（conductor_turn_vectors）は問題の会話だけ・夜だけ（台本の中の門）
    { name: "外れの層と連携の切れ目（quality_daily miss_layer:*・#2217・LLM 0）", args: ["scripts/audit-miss-layer.ts", "--json", "--write", "--exam-table"], timeoutMin: 10 },
    // 2027-01-02 作業員W2（台帳 #2233・#2253・統括役 01/02 17時の頼み・竹内さん 01/02 17時台の決め KB 56470b45・cb9a0410「試験用のブレインをちゃんと使うっていうのがもう絶対」）:
    //   試験のブレインの読み（scripts/exam-pick.ts・統括役）＝竹内さんとの一致の外れを1番ずつ読み、作ったまま off のどれを on にすれば直るかを予想して控え
    //   exam-cache/exam-brain/pick-<晩の鍵>.json に置く → 今夜の main の組の後の出口の計画（scripts/exit-plan.ts --queue の applyPicks）がその並びで1本だけの組を積む →
    //   朝の答え合わせ（scripts/lib/exam-pick-score.ts・exit-plan --write）が次の晩の先頭に戻る。費用あり（DeepSeek・1晩 $0.6 と 8分まで・段の上限 12分）。
    //   置き場: 外れの層のすぐ後（同じ晩の外れの層の控えを読む）。並べる道（night-side-lane）には置かない＝並べる道は試験の入力を作らない段だけ・これは出口の計画の入力で、
    //   係は 22時から晩の鎖を試験より先に流す（01/01 は鎖 22:12〜01:24・試験の1本目 01:45）・出口の計画は同じ係だけが main の組の後に呼ぶ＝鎖の中なら必ず先に済む。
    //   外れの層→事実の根の隣り合わせ（#2221 の試験）は、この1段だけを間に許す。止まったら流れの点検 exam_brain_used と出口の数の行（must-see）が次の朝に赤
    { name: "試験のブレインの読み（外れ1番ずつ→どの off を on にすれば直るかの予想・控え exam-brain/pick-<晩>.json・出口の計画が並べに使う・#2233・費用あり 1晩 $0.6 まで）", args: ["scripts/exam-pick.ts", "--llm", "--write", "--max-usd=0.6", "--budget-min=8"], timeoutMin: 12 },
    // 2027-01-01 作業員W1（台帳 #2221・竹内さん 01/01 13時台「事実が違うところは、なんで事実が違うんか」）: 本番 30日の文の外れのうち事実が違う1つごとの根
    //   （scripts/audit-fact-root.ts・quality_daily fact_root:*（scope takeuchi／all）・一番多い根の台帳の行 fact_root:top_owned_days・原因の分けの off/on の並べ）。
    //   LLM 0・DB は読むだけ＋quality_daily の upsert だけ（--write は台本の中の門で 22〜9時だけ）・json は exam-cache/fact-root/<日>.json。返信の外れの連鎖のすぐ後
    { name: "事実の違いの根（quality_daily fact_root:*・#2221・LLM 0）", args: ["scripts/audit-fact-root.ts", "--days=30", "--json", "--write"], timeoutMin: 10 },
    // 2027-01-01 作業員W1（#2221・竹内さん 01/01「足りていない土台みつかればいれるようにする」・KB 99b8b6b5・統括役 問3＝ア）: 事実の根が書いた同じ晩の土台の穴の型
    //   （quality_daily foundation_gap:*）を型ごとに1行の台帳へ（#1879 と同じ作り方と閉じ方・lib は reach-gap-run）。書くのは既定で on（統括役 01/01 答え 5＝ア・KB 99b8b6b5・止める時は REACH_GAP_FOUNDATION=off＝計画を出すだけ）。LLM 0
    { name: "土台の穴を台帳へ（foundation-gap-ledger・#2221・LLM 0）", args: ["scripts/foundation-gap-ledger.ts", "--apply"], timeoutMin: 5 },
    // 2027-01-02 作業員W1（台帳 #1667 ①②・#1882 ④・#2227・統括役 01/02 14時台「第2の竹内が外れから育つ輪をつなぐ・晩か朝に自分で回る所まで」）:
    //   第2の竹内の輪（scripts/st2-loop.ts）＝問いの予想を全部の記録で取り込み直して印で採点 → 外れを考えに結ぶ → 竹内さん本人の番（本番の見張り・外れの層）を
    //   takeuchi_predictions（send・watch.brain）へ → quality_daily st2_loop:*（ア〜エ・エが 0 の日も 0）→ 毎日の4問と直す・足す案の一覧（exam-cache/st2-loop/<晩の日>.json）。
    //   LLM 0・費用 0・--write は台本の中の門で夜だけ・予想の行は SECOND_TAKEUCHI_PREDICT が off なら書かない。層は台本が本番の番から自分で読む（外れの層の段の json は読まない）。
    //   外れの層→事実の根→土台の穴の3段（#2221 の試験が隣り合わせを見る）の後ろ。初めての晩だけ 7/01 からの全部の番で埋める（--all-if-empty）。
    //   止まったら quality-chain-health の NIGHT_JOBS（st2_loop:scored_new）が次の朝に赤
    { name: "第2の竹内の輪（採点→外れ→考え・本番の番の予想・毎日の4問・quality_daily st2_loop:*・#1667・LLM 0）", args: ["scripts/st2-loop.ts", "--json", "--write", "--all-if-empty"], timeoutMin: 10 },
    // 2027-01-02 作業員W1（台帳 #2235・統括役 01/02「影（一覧だけ）で毎朝動く所まで」「影だけを晩に・書くのは exam-cache と quality_daily の数だけ」）:
    //   第2の竹内の見立て係の影（scripts/backlog-st2.ts --shadow）＝止まった台帳の行の古い順 30本を 残す／まとめる／やめる／聞く に分けて一覧だけ
    //   （exam-cache/backlog-st2/<晩>.json）・残すには効き目（外れの番か柱）を1つ・分けのファイルがあれば採点・新しい行の蛇口の数え。台帳には書かない。
    //   輪のすぐ後（輪がその晩に書いた竹内さん本人の番の外れ＝takeuchi_predictions watch.brain を効き目に読む）。LLM 0・費用 0・--write は台本の中の門で夜だけ。
    //   止まったら quality-chain-health の NIGHT_JOBS（backlog_st2:shadow）が次の朝に赤
    { name: "第2の竹内の見立て係の影（止まった行の古い順 30本を4つに分ける・採点・蛇口・quality_daily backlog_st2:shadow・#2235・LLM 0）", args: ["scripts/backlog-st2.ts", "--queue=ledger", "--shadow", "--write", "--rows=30"], timeoutMin: 10 },
    // 2027-01-02 統括役（台帳 #2304・竹内さん 01/02「できる限り自動で自立してできるように」）: 竹内さんの決めがブレインの番に届く道の1つ（状況の表）に、札の無い決めを毎晩足す
    //   （scripts/kb-sit-tag.ts）。札付けは DeepSeek（1晩 $0.5 と 4分まで・初めの晩 約555行で約$0.2・後は新しい決めの数本）＝費用あり。関所（試験の番で向きが合わない札は外す）の後に
    //   貯め（exam-cache/kb-sit/overlay.json）、昼の束で --fold して表に入れる。quality_daily kb_sit:reach・fit・untagged は LLM が止まった晩も書く。止める: KB_SIT_TAG=off（札付けだけ）。
    //   止まったら quality-chain-health の NIGHT_JOBS（kb_sit:reach）と流れの点検 brain_decisions_reach（札待ち 3日）が次の朝に赤
    { name: "決めの札（札の無い竹内さんの決めに状況の札・決めが番に届く数・quality_daily kb_sit:*・#2304・費用あり 1晩 $0.5 まで）", args: ["scripts/kb-sit-tag.ts", "--llm", "--write", "--max-usd=0.5", "--budget-min=4"], timeoutMin: 10 },
    // 2026-12-01 作業員C（統括役の頼み・竹内さん「質上げていくための仕組があれば取り入れて強化」）: 前の日の本番の外れ（竹内さん本人の番でブレインと合わなかった番）→
    //   試験の問題の候補（problem-candidates-<日>.json・id8 と時刻と正解の一手の案だけ・LLM 0・読むだけ）。足すのは作業員C が朝に読んでから
    { name: "本番の外れ→試験の問題の候補（problem-candidates）", args: ["scripts/exam-problem-candidates.ts", "--days=1"], timeoutMin: 5 },
    // 2026-12-31 統括役（台帳 #1922）: 影の比べで割れた番→試験の問題の取り込みを見るだけで回す（DB にも spec.json にも書かない・LLM 0・影の行と見張りの番だけ読む）。
    //   書くのは回の記録（exam-cache/shadow-intake/runs.jsonl・数だけ）と迷う物の一覧だけ。足す（--apply＝spec.json と question_id）のは朝の段上げの手順5
    //   （正解は人が決める・exam-night の作業ツリーを晩に汚さない）。12/10 の手の .sh だけで 12/11〜12/26 の割れた番 113 が問題にならなかった。
    //   流れの点検の行 shadow_split_to_exam が回の記録を読む（記録が無い・古い・失敗・足す番が残ったまま、で赤）
    { name: "影の比べで割れた番→試験の問題（見るだけ・shadow-intake/runs.jsonl・#1922）", args: ["scripts/shadow-exam-intake.ts", "--days=7"], timeoutMin: 5 },
    // 2026-11-29 作業員L: 最後に置く（作業員A の audit-night-results --lessons-out の後＝その晩の json を読む）
    // 2026-11-29 作業員L: 作業員A の audit-night-results --lessons-out（同じ印の頭の -exam-lessons.json）も読む（無ければ今まで通り・A の仕事はこの前に置く）
    { name: "試験の外れ→統括の学びの下書き", args: ["scripts/exam-lessons-shadow.ts", "--days=7", "--write", `--from=${jsonPath.replace(/\.json$/, "-exam-lessons.json")}`], timeoutMin: 5 },
    // 2026-12-30 作業員W1（台帳 #1889・統括役 12/30「置き場は鎖の終わり（費用の記録の見張りと全部の試験の前）」）: RAG の効きの数（ragQualityNightSteps の注・費用あり・約47分）
    ...ragQualityNightSteps(env),
    // 2026-12-29 作業員W2（台帳 #2037）: 費用の記録の見張り（朝の回と同じ1行 COST_RECORD_WATCH_STEP・晩の初めの控え＝昼の窓を閉じる・朝の回＝晩の窓を閉じる）。全部の試験の晩の回しの前（一番後はそちら）
    COST_RECORD_WATCH_STEP,
    // 2026-12-25 作業員W1（台帳 #1709 ②・統括役 12/25 05:05「晩の費用0の仕事で全部の試験を1回（LLM 0・1本ずつ・メモリを食わない順に・時間の上限つき）」）:
    //   全部の試験（約2,400本）のうち外す名簿（scripts/lib/all-tests-excluded.json）の外を1本ずつ。鍵は子に渡さず・DB は偽の宛先・網と本物の env は門で止める（LLM 0・DB 0）。
    //   上限 40分で回しきれない分は次の晩に続ける（前に回したのが古い順）。一番後＝ほかの段の出力を遅らせない。朝の1行は exam-cache/all-tests-night.json。止める ALL_TESTS_NIGHT=off
    //   段の上限は回しの上限＋8分: 最後の1本は上限の直前に始まりうる・偽の DB ありで落ちたら なしで2回目（1本 120秒×2＝240秒）・その後に写しの変更の確かめとまとめを書く
    ...((env.ALL_TESTS_NIGHT ?? "").trim().toLowerCase() === "off" ? [] : [{ name: "全部の試験を1回（all-tests-night.json・朝の1行・#1709）", args: ["scripts/all-tests-night.ts", `--budget-min=${ALL_TESTS_NIGHT_BUDGET_MIN}`], timeoutMin: ALL_TESTS_NIGHT_BUDGET_MIN + 8 }]),
  ];
}
