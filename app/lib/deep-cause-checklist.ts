/**
 * 改善前の「深く考える」正本（2026-12-07 竹内さん）。
 *   「なんで改善した際にここまできづかなかったのか／本質の部分みつけれるように深く考える／
 *    1つ改善する際に影響をちゃんとわかる／ちゃんと改善される／原因見つけられるように仕組み化」
 *
 * 使いどころ: scripts/change-premise.ts が毎回出す。直す前にこの7問を埋めてからコードを書く。
 * ⑤「本質と連鎖」（秒・文の連動）の**前**に、症状の層と原因の門を洗う（今日の取りこぼし防止）。
 */

/** 画面の「いま」がどの層か（層を外すと別の段を直してしまう） */
export const DEEP_CAUSE_LAYERS = [
  { id: "before_press", label: "押す前", ask: "空とみなす／押さない／前面化／建物・物件ページのまま、で止まっていないか" },
  { id: "during_press", label: "押す最中", ask: "人の動きの列・見える時間／壁時計・soft/hard タイムアウト・キュー取り消し" },
  { id: "after_press", label: "押したあと", ask: "返事消え・遅れて把握・読み直し印・late_check" },
  { id: "settle_empty", label: "落ち着く／空確認", ask: "settle・empty_check の秒と印・『待つ＝空』の誤用" },
  { id: "handoff_next", label: "次客／読み直し", ask: "reset_done_gap・api_reload・入れる前リセットの見送り" },
] as const;

/** 直す前に必ず埋める7問（書面。曖昧なら竹内さんに1つだけ聞く） */
export const DEEP_CAUSE_QUESTIONS: ReadonlyArray<{ n: number; title: string; hint: string }> = [
  {
    n: 1,
    title: "症状の層",
    hint: "画面の「いま／つぎ」と経過秒は、上のどの層か。層を1つ決めてから直す（別層の秒だけ直さない）。",
  },
  {
    n: 2,
    title: "本番DBの印",
    hint: "原因を決める前に search_audits 等を読む。その層の印があるか／無い印／見送り文言／秒。画面のエラー文だけで決めない。",
  },
  {
    n: 3,
    title: "時計を全部列挙",
    hint: "壁時計・見える時間・soft/hard・settle・empty_check・insure・gap・枠の⏳。タイムアウトを決めるのはどれか。裏タブで間引かれないか。",
  },
  {
    n: 4,
    title: "見送り・誤読の門",
    hint: "空とみなす／押さない／URL・hidden・検索フォーム無し。手順書が『押す』なのに門でスキップしていないか。",
  },
  {
    n: 5,
    title: "枠と手順書の対照",
    hint: "「いま」の文言 ＝ WAIT_WORDS の id ＝ 地図の panel／待ち。待ち id が無いのに経過だけ伸びていないか（把握と手順書のずれ）。",
  },
  {
    n: 6,
    title: "タイムアウト後の把握",
    hint: "cancel→遅れて押す／late_check／保険。『押せず』と『押した』が手順書と矛盾しないか。矛盾はそのまま見せる。",
  },
  {
    n: 7,
    title: "本質→連鎖→全部連動",
    hint: "層と門が決まったあと、正本（地図／LOOP_WAITS／facts）を直し、コード・決まり・手順書・枠・点検・試験まで連動。表面1か所禁止。",
  },
  {
    n: 8,
    title: "いまの書き手・潰し手",
    hint: "枠の「いま」を書く経路（wait／press／empty／軟保険／grasp）と、潰す経路（playbookAction／actionFromMove／grasp上書き）を全部列挙したか。本線1本だけ直して潰し手を残すな。関所: checkPanelNowClosure（panel-now-closure.ts）",
  },
  {
    n: 9,
    title: "ボトルネックとなる前までの層",
    hint: "症状の層だけ直さず、その前までの層（押す前→…→症状層）の bn／待ち／症状ウォッチャーを全部洗う（layersUpTo）。下流連鎖（Q7）の前に上流ウォーク。関所: planUpstreamSweep／checkUpstreamBottlenecksInCode（layer-upstream-sweep.ts）。bn を足したら BOTTLENECK_LAYER にも層を書く",
  },
];

/** 今日取りこぼした型（同じ型を再発させない） */
export const DEEP_CAUSE_MISS_PATTERNS = [
  "連鎖（⑤）だけやって、症状の層（押す最中／見送り門）を洗わずに『押したあと』の秒だけ直した",
  "壁時計でタイムアウトし、裏タブで間引かれた待ちを『押せず』と取り消したあと遅れて押した",
  "建物ページ・hidden を『すでに空』と誤読して押さず、枠は『リセットを押す』のまま",
  "枠に押す待ち（WAIT id）が無く、経過だけ伸びて手順書の⏳とずれた",
  "押した行／待ち id／lastDone は進んだのに「いま」が押す最中のまま（把握と行動の時間差・2.8.335）",
  "本線1か所（待ち同期など）だけ直して、いまを潰す経路（playbookAction／actionFromMove）を列挙しなかった（2.8.335）",
  "症状層だけ直して、ボトルネックとなる前までの層（押す前〜前段）を洗わなかった（2.8.335）",
  "検索後〜物件取得中なのに、遅れたリセット把握（押せなかった）が枠に載り手順がリセットに見えた（2.8.346）",
  "物件取得タイムアウトを『物件なし』と把握せず、件数ありでも0件→リセットへ寄せた／把握だけリセット失敗になった（2.8.347）",
  "止めてリセットで把握だけ消し、待ち／一覧件数が残ったまま入力が進み、1人目を把握していない（2.8.348）",
  "直しは入れたが LATEST_IMPROVE_GATES／bn must／DEEP_CAUSE_MISS に足さず、次から仕組みが見ない（試験置き去り）",
  "結果ページが残ったまま「いま＝API」にして、リセット未押しを把握できなかった（2.8.368）",
  "0件・最終頁のあと「いま＝リセット」を物件取得・次客切替・照合残で潰し、running の kick で次客へ飛ばした（2.8.369）",
  "件数少ないタイムアウトのあと、wait_batch_done を済み扱いで次客へ飛ばし、リセットを押した把握が残らなかった（2.8.370）",
  "タイムアウトでリセットしたあと、押した把握が空確認のいまへ渡らず『リセット後に空になったか確かめる』で止まった（2.8.371）",
  "駅などを入れている途中でタイムアウトし、確定門で止まって検索ボタンまで行かなかった（2.8.371）",
  "検索のあと次が同じ客なのに、直前が第1希望か第2希望か・何の検索だったかが枠に出なかった（2.8.372）",
  "送付後リセットのあと、同じ客を第1希望からやり直していた（2.8.373）",
  "第2希望まで進んだのに、第2希望の検索を繰り返して次のお客さんへ進まなかった（2.8.374）",
  "検索のあと送付の途中で、同じ客を第1希望から入れ直していた（2.8.375）",
  "結果ページが残ったまま次客のAPI読み直しで止まり、入れる所まで進まなかった（2.8.376）",
  "最後の客の第2希望の途中で裏が落ち、第1希望の古い完了印で第2希望を何度も入れ直していた（2.8.376）",
  "止めてリセットのあと古いループが続き、消した記録を書き戻していた（2.8.376）",
  "止めてリセットがページを読み直すだけで、入れていたお客さんと条件の控えが残り、止めた入力の続きが検索を押していた（2.8.381）",
  "止めてリセットを押しても、回が開いていない時と個別検索の回は記録が残らず、押したのか止まらなかったのか分からなかった（2.8.383）",
  "個別検索の第1希望が足りないのに第2希望へ進まず、古い一括が同じ客を第1希望からやり直していた（2.8.382）",
  "一括の第1希望のあと第2希望へ進まず、同じ客を第1希望から繰り返していた（2.8.384）",
  "送付の途中で裏が落ちたあと、入れる前のリセットを繰り返し、第2希望の検索が始まらなかった（2.8.385）",
  "客完了のつぎが次のお客さん固定で、第2希望があるのに第2希望がつぎに入らなかった（2.8.386）",
  "第2希望の送付のあと、送れた件数だけで第1希望として見直し、つぎがまた第2希望に戻った（2.8.387）",
  "第1希望・第2希望が完了したことを枠が把握せず、つぎの行動と切れ、同じ希望やリセットを繰り返した（2.8.388）",
  "個別の完了と見て枠へ第2希望を渡さず、いまは第1希望・つぎは次のお客さんのまま、行動だけ第2希望に入った（2.8.389）",
  "送付完了の合図が来ず件数も無い待ち切れを0件とみなし、件数不明なのに第2希望へ進んだ（2026-12-26）",
  "原因の報告で止め、同じ回で直さず試験もしなかった（2026-12-23）",
  "連携の欄の名前だけ出して、個別・一括の誤認・次の客の第2希望を模擬しなかった（2026-12-23）",
  "空フォームを URL だけで結果ページと見てまたリセットし、空を確かめられず止めた（2.8.392）",
  "リセットして次のお客さんへ移る時、完了の書き込みが完了客の名前に巻き戻し、次客の「いま」が出ず条件が入らなかった（2.8.396）",
  "api_reload_gap の20秒待ちで裏（service worker）が死に、次客の投入が数分止まった（2.8.396）",
  "前客のリセット済みだけを見て見送り、自分が入れた条件を前客の残りと誤認して止まった（2.8.397）",
] as const;

/** change-premise や報告用のテキスト塊 */
export function renderDeepCauseChecklist(opts?: { area?: string }): string {
  const area = opts?.area ? `（area=${opts.area}）` : "";
  const lines: string[] = [];
  lines.push(`■ ⑥ 深く考える・原因発見（直す前・2026-12-07）${area}`);
  lines.push("  ⚠ ⑤の連鎖は『直す層が決まったあと』。先に症状の層・時計・見送り門を洗わないと、別層の表面修正になる。");
  lines.push("");
  lines.push("  【層】画面の「いま」はどれか（1つ選ぶ）");
  for (const L of DEEP_CAUSE_LAYERS) {
    lines.push(`    ・${L.id}（${L.label}）: ${L.ask}`);
  }
  lines.push("");
  lines.push("  【9問】埋めてから書く（曖昧なら竹内さんに1つだけ）");
  for (const q of DEEP_CAUSE_QUESTIONS) {
    lines.push(`    ${q.n}. ${q.title}: ${q.hint}`);
  }
  lines.push("");
  lines.push("  【取りこぼし型・再発防止】");
  for (const m of DEEP_CAUSE_MISS_PATTERNS) lines.push(`    ・${m}`);
  lines.push("");
  lines.push("  点検の入口: 本番 search_audits（reset_before_fill／page:reset_press_*／reset_press_late_check／reset_empty_check／dl:now_wait_sync／dl:now_press_soft_sync）");
  lines.push("  道具: npx tsx --env-file=.env.local scripts/change-premise.ts --area=reset|list|all");
  lines.push("  枠のいま閉じ: app/lib/panel-now-closure.ts（書き手・潰し手・待ち表。⑧）");
  lines.push("  前段ウォーク: app/lib/layer-upstream-sweep.ts（症状層の前までの bn／待ち／症状。⑨）");
  lines.push("  最新改善の試験: npx tsx --env-file=.env.local scripts/ext-verify-latest-improve.ts");
  lines.push("    （正本 app/lib/ext-latest-improve-verify.ts の LATEST_IMPROVE_GATES／evaluateLatestVerify。軟保険契約 now-wait-sync-rules。改善後は必ずここを緑）");
  lines.push("  抜けを見つける（最善）: npx tsx --env-file=.env.local scripts/ext-improve-best.ts --hours=48");
  lines.push("    （正本 app/lib/ext-gap-discover.ts。当たったら層を上で1つ決め、前段も洗い、直して bottlenecks に1行＋BOTTLENECK_LAYER）");
  lines.push('  知見: npx tsx --env-file=.env.local scripts/kb.ts --q="深く考える 前段 ボトルネック 層" --max-p=1');
  lines.push("  【改善完了→拡張反映の鎖】");
  lines.push("    1. npx tsx --env-file=.env.local scripts/ext-release.ts（①〜⑥）");
  lines.push("    2. ⑥ NG なら git merge origin/main → 衝突を直す → 再点検");
  lines.push("    3. 竹内さん OK の後 --all（push＋手順書 DB）");
  lines.push("    4. chrome 再読込→自動2客→ check-playbook-sync ＋ ext-reflect-ready.ts --fix=<版>");
  lines.push("    5. ext-verify-latest-improve → ext-improve-best.ts → 新しい抜け／再発が無いか。無ければ完了。あれば⑥へ戻る");
  lines.push("  原因のあと改善まで: npx tsx --env-file=.env.local scripts/improve-until-done.ts（原因の報告で止めない）");
  lines.push("    ※ 再読込＝このPCのディスク版だけ。Vercelでは拡張は届かない。他PC・本番手順書は push/attach 必須。");
  lines.push("    ※ 反映済みと言う前に: 監査の ext_version＝版／昔のボトルネック（ext-reflect-ready C）が残っていないこと。");
  return lines.join("\n");
}
