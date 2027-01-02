// scripts/lib/stall-types.ts — 流れの点検の赤を「止まりの型」に分けて数える・直し済みの繰り返す仕事を「次の回待ち」と分ける（台帳 #1888）
// 2026-12-26 統括役（竹内さん 12/26 19時台「またボトルネックも深く見つけ出すようにするようにお願い」・KB ec2da13e。
//   同じ日 20時前「ループや質上げる部分は最重要なのでp0」で輪の P0 79dca53b の子。20時台「最優先で整える／かんりょうするまでちゃんとおこなう」）:
//   赤の数（12/26 20:05 の本番で 26/81）だけでは何を直すかが決まらない。赤ごとに止まりの型を付けて型ごとに数え、一番多い型から直す。
//   型を決められない赤は「型なし」で出す（型の表に1行足して 0 にする）。12/26 20:05 の本番の赤 26本は全部この表で型が付く（試験が止める）。
//   直し済みの繰り返す仕事（cron）は台帳の next_step の1行「直し済み: <名前> <sha> MM/DD HH:MM（MM/DD HH:MM の回で見る）」で知らせる
//   （コミットの文を grep で探すと外れる＝12/26 に cdbbd7903・a4d1e0820 を誤って拾い、775979450 を拾わなかった）。
//   直した後の回が落ちたら「直しが効かなかった」・見る回の時刻を6時間過ぎても回が無ければ「直した後の回が来ない」で赤に戻す（待ちで隠さない）。

import type { CronRun } from "./stall-detectors";

const H = 3_600_000;

export type StallType = "not_built" | "not_shipped" | "not_on" | "wait_next_run" | "owner_stalled" | "main_failing" | "below_line" | "untyped";
/** 同じ数の時に先に出す順（作る→出す→on→次の回→持ち主→main の試験→中身） */
export const STALL_TYPE_ORDER: ReadonlyArray<StallType> = ["not_built", "not_shipped", "not_on", "wait_next_run", "owner_stalled", "main_failing", "below_line", "untyped"];
export const STALL_TYPE_NAME: Record<StallType, string> = {
  not_built: "作っていない",
  not_shipped: "作ったが出せていない（main に入っていない・つないでいない）",
  not_on: "出したが on にしていない",
  wait_next_run: "直したが次の回待ち",
  owner_stalled: "書き手・持ち主が止まっている",
  main_failing: "main で落ちている試験",
  below_line: "中身の数が線に届かない",
  untyped: "型なし（stall-types.ts の型の表に1行足す）",
};
/** 型ごとに何をすれば動くか */
export const STALL_TYPE_NEXT: Record<StallType, string> = {
  not_built: "作る人と日を台帳の柱の子に（作っていない物を緑にしない）",
  not_shipped: "合流して push（型の点検の上限・関所の試験）・つなぐ口を足す",
  not_on: "試験の結果で on（自動の段上げ #1640）・悪化で戻す",
  wait_next_run: "見る回の時刻に結果を見る（落ちたら「直しが効かなかった」で赤）",
  owner_stalled: "持ち主に「どこまで済んだ・何で止まっている・いつ終わる」を聞き、止まりの理由を台帳に",
  main_failing: "落ちた試験の出力を読み、試験が古いのかコードが壊れたのかを分けて直す",
  below_line: "中身を深く掘る（深掘りの書面 158e9ef0）・一番低い因子から直す（6e48a0d8）",
  untyped: "この行の型を stall-types.ts の表に足す",
};

/** 行の id で型が決まる物（理由の文では決めにくい物・12/26 20:05 の本番の赤で確かめた） */
export const STALL_TYPE_BY_ID: Readonly<Record<string, StallType>> = {
  tsc_cap_left: "not_shipped", // 型の点検の上限＝作った物が出せない
  all_tests_main_green: "main_failing",
  off_backlog_shrinking: "not_on",
  owner_pointers_flow: "owner_stalled", // 受けたままの指摘
  owner_question_kb_mark: "owner_stalled", // 2027-01-01 統括役（#2005 (5'')）: 聞く前に決めを引いていない確認事項
  abandoned_work_items: "owner_stalled",
  work_log_unclosed: "owner_stalled",
  owner_request_managed: "owner_stalled",
  // 2027-01-01 統括役（#2190 ②・KB 0145d1dc）: 作業員が統括役の OK・答えを待って12時間を越えた＝答える側（統括役）の手が止まっている
  conductor_ok_wait: "owner_stalled",
  // 12/26: 自動の段上げは束の組で判定する所（#1640 ②）がまだ無い・試験の外れを第2の竹内に戻す書き手（predicted_by が exam: の行）がまだ無い
  exam_pdca_auto_stage: "not_built",
  exam_pdca_st2_misses_back: "not_built",
  // 12/26 20:40 の本番で「型なし」に出た3つ（朝の1行の「型の表に足す」から足した）
  closed_without_measure: "owner_stalled", // 数の無い閉じ＝持ち主に戻して数を付ける
  found_gap_four_points: "owner_stalled", // 4点の無い閉じ＝持ち主に戻して4点を書く（#1601 ②）
  ledger_flow_balance: "owner_stalled", // 2027-01-01 統括役（#2233 S1）: 作る速さ > 閉じる速さ＝閉じる側の手が止まっている
  untouched_todo: "owner_stalled", // 2027-01-01 統括役（#2233 S1）: 一度も進まない未着手＝持ち主の手が止まっている
  loop_autonomy: "owner_stalled", // 2027-01-01 統括役（#2236）: 作った係の門が閉じたまま・人の手のつなぎ目が進まない
  backlog_map: "owner_stalled", // 2027-01-01 統括役（#2234）: 待ち行列の閉じる側の手が止まっている・やめる道が無い
  close_line_gate: "owner_stalled", // 線なし・線に届かない閉じ＝持ち主が線を足す／段を戻す（#2093）
  brain_clock_timeout: "below_line", // 時間切れ 10% 超え（近い番の意見 88.9%）
  // 12/26 20:55: 柱の今の行に作業の前に読む決まりが付いていない＝決まりが行につながっていない（--ledger の3時間ごとにも付けるようにした）
  pillar_head_rules: "not_shipped",
  // 12/27 W2（#1698 頼み5・統括役「赤の型は stall-types.ts の表にも1行」）: 片方の脚だけ鍵が要る読みが欠けた＝作った下ごしらえ（#1698 頼み2）が先に流れた脚に届いていない
  //   （係の版が古い・起動し直していない・上限で切れた・EXAM_NEAR_PREP_JOBS=off）。理由の文の「途中」「線 0」で別の型に当てない
  exam_matmiss_one_leg: "not_shipped",
  // 12/28 W2（#1966 ⓪-0）: 地図の枝とステータスの物差しが線を越えた＝中身の数が線に届かない（⓪-1〜⓪-5 で直す・赤は #1966 に結ぶ）。
  //   理由の文（「線 2%」「上回らない」）で当てると状態の無い駅（作っていない）・名前（出せていない）に割れる＝id で1つに決める
  map_branches: "below_line",
  // 12/28 W2（統括役 3時台「先読みの赤→#1964」）: 次の駅の当たりが素朴な基準を上回らない＝中身の数が線に届かない（#1964 の指標の作り手・⓪-2 の形の比べで直す）
  map_foresight: "below_line",
  // 12/27 統括役（#1939）: 試験の最中に exam-night が動いた＝止める守り（run.cmd の1行・係の早送りの守り）がまだ無い（直し方は竹内さんの選び待ち）
  exam_worktree_still: "not_built",
  // 12/27 21:38 の流れの点検で「型なし」に出た2つ（統括役 #1888・#1952）
  //   絶対リストの今が本当の今と違う・今が24時間動かない・1人1つを越えた＝並べる持ち主（統括役）と作業員の手が止まっている（理由の文の「止まり」で別の型に当てない）
  must_do_pillar_stall: "owner_stalled",
  //   当てはめの輪が毎晩回らない＝毎晩の仕事に入っていない（12/25 の晩に手で1回回しただけ・係の晩の仕事に無い・#1721）
  fit_loop_nightly: "not_built",
  //   夜の基準と2つ目の目が1晩に2本積まれた・流れた＝作った札（EXAM_NIGHT_BASE_CLAIM）を記録だけの既定のまま on にしていなかった（#1951）
  night_base_once: "not_on",
  // 12/27 06:57 の本番（朝の1枚）で「型なし」に出た3つ（朝の1行の「型の表に足す」から足した・統括役 #1888）
  //   結果のファイルはあるのに exam_runs に無い＝作った結果が DB につながっていない（係の鍵・起動し直し・入れ直し exam-runs-sync）。
  //   12/27 の spco-on-1227 は DB には 06:57:09 に入っていた＝係が依頼の終わりの書き込みを待たずに朝の1枚（同期 22分）に入った偽の赤（scripts/lib/pending-writes.ts で直した）
  exam_results_in_db: "not_shipped",
  //   続けて書かれていた物差しの族が黙って止まった＝書き手が止まっている（繰り返す仕事の止まり・落ち続けを owner_stalled にするのと同じ型）
  metric_families_flowing: "owner_stalled",
  //   毎晩の外れの表が積まれなかった・壊れた＝晩の仕事（係の自動の積み・#1707）の持ち主が止まっている（繰り返す仕事の落ち続けと同じ型）
  realmiss_nightly: "owner_stalled",
  // 2027-01-02 作業員W1（#2293・01/02 11時台の流れの点検で「型なし」に出た物）: 外れから学ぶ輪の手が前の晩に動かない＝その手の書き手（晩の audit-miss-layer・
  //   持ち主を付ける統括役・影の対の係）が止まっている。night_zero_cost_jobs は晩の表の断り（writeRefused・#2282）の文を足して理由の文で決まらなくなった
  miss_learn_layer_written: "owner_stalled",
  miss_learn_top_owned: "owner_stalled",
  miss_learn_oa_pair: "owner_stalled",
  miss_learn_loop: "owner_stalled",
  exit_chain: "not_on", // 2027-01-02 統括役（#2253・KB 180ef0ef）: 作ったまま off が出口を通らない（切れた手は理由の文の先頭）
  night_zero_cost_jobs: "owner_stalled",
  // 12/27 09:38 の流れの点検で「型なし」に出た3つ（統括役 #1888・朝の1行の「型の表に足す」から）
  //   本番に入っていない竹内さんの決めに台帳の行が無い（146本）＝作る物のある決めに作る人と日が無い（柱3 の束 #1912 で古い順に行を作る）
  decision_floating: "not_built",
  //   重い行が手で決めた軽い行の後ろに残る＝並べる持ち主（統括役・pillar-intake --rank）の手が止まっている
  pillar_next_ranked: "owner_stalled",
  important_sunk: "owner_stalled",
  brain_decisions_reach: "not_on", // 2027-01-01 統括役（#2243）: 作った道（状況の表）が off で決めがブレインに届かない // 2027-01-01 統括役（#2242・KB 47a264e1）: 竹内さんが答えた行の列が進まない・柱へつながっていない
  // 12/30 統括役（#2079 の線）: 試験が終わったのに振り返りの1枚が無い＝作った係の手（exam-conductor の reviewAfterExam）が係に届いていない
  //   （束が main に入っていない・exam-night を早送りしていない・係を起動し直していない・EXAM_REVIEW_AUTO=off）。理由の文の「動いていない」で持ち主の止まりに当てない
  exam_review_every_pair: "not_shipped",
  // 12/31 09:55 の流れの点検で「型なし」に出た3つ（統括役 #1888・朝の1行の「型の表に足す」から）
  //   週の整理（/api/cron/design-knowledge）の回が切れて分野の今の決まりのまとめが古い＝繰り返す仕事の書き手が止まっている（metric_families_flowing と同じ型）。
  //   直した後は台帳の「直し済み:」の1行で次の回待ちに分ける（12/28 は 300秒で切れた見立て・c6c0ec2e6 で 800 に・#2161）
  kb_digest_fresh: "owner_stalled",
  //   12/31 統括役（#2165）: cron が上限の秒の手前で走る・止められた回がある＝数（一番長い回の秒）が線（上限の 85%）を越えた。直しは上限か時間の枠
  cron_near_limit: "below_line",
  //   段が on なのに印が本番に2日続けて0＝スイッチの道が本番でつながっていない（前提が下限に届かない休みは 047766071 で緑に分けた・#1677）。
  //   理由の文の「0」「材料の印も無い」で別の型に当てない＝id で1つに決める
  switch_mark_place: "not_shipped",
  //   柱4 の子が7日動かない＝子の持ち主の手が止まっている（abandoned_work_items と同じ型・#2006 ④ で束ねるか動かす）
  map_children_stale: "owner_stalled",
  // 01/01 03:48 の流れの点検で「型なし」に出た1つ（統括役 #2195・朝の1行の「型の表に足す」から）
  //   竹内さんの決めを設計知見に入れて12時間を超えても台帳の行（kb_ids）にも札「決まりだけ」にも無い＝決めを記録した持ち主（統括役）の手が止まっている。
  //   作る物の無い決めは札「決まりだけ」・作る物のある決めは行の kb_ids に id を足す（作った行があるのに欄に id が無いだけの時も同じ赤になる）
  decision_ledger_row: "owner_stalled",
  // 01/01 作業員W2（#2196・統括役 01/01 5時台の「列の頭の追い越し」の型）: 対の後ろが追い越された・版を失った・時刻の関所が開いて6時間 tries 0＝取りの輪と早送りの守り
  //   （exam-queue-flow の pickJob・exam-worktree-sync の queuePairPin）が係に届いていない（束が main に入っていない・exam-night を早送りしていない・係を起動し直していない・スイッチが off）
  queue_head_order: "not_shipped",
  // 2027-01-01 作業員W2（#2199）: DeepSeek の残高が線の下＝入金（持ち主＝竹内さん）の手で止まっている（費用の見張りがその日に確認事項へ1行）
  deepseek_balance: "owner_stalled",
  // 2027-01-01 10時台 統括役（流れの点検 10:33 の「型なし 2」）: 理由の文に型の言葉が無く型なしに落ちていた2本を id で決める。
  //   shadow_lost_but_on＝on のまま本番の影で負け（本番の provider の行・全部 on で測り直しの道が無い物だけ赤）＝負けの番の中身を本番の DB で掘る（#2183）
  //   exam_thinking_3_gold_current＝試験の正解が今の決めと合うかの見える範囲（問題の割合）が線に届かない＝足りない問題の正解の訳を読み直す（#2061）
  shadow_lost_but_on: "below_line",
  exam_thinking_3_gold_current: "below_line",
  //   owner_window_ahead は id の表に入れない＝理由の文で決める（12/26 20:40 は「夜の回がまだ一度も回っていない」＝次の回待ち・
  //   12/27 09:38 は「文の番が 30 に足りない」＝番の数が線に届かない（下の below_line の「数 に足りない」）。id で1つに決めると前の型を上書きする）
};

/** 理由の文で決める物（上から順に当てる） */
export const STALL_TYPE_RULES: ReadonlyArray<readonly [RegExp, StallType]> = [
  [/点検の元がまだ無い|まだ作っていない|作っていない/, "not_built"],
  // 「夜の回（#1835 ①）がまだ一度も回っていない」＝今夜の回で初めて回る（12/26 の owner_window_ahead）。次の日もこのままなら持ち主に聞く
  [/次の回待ち|次の回で消える|直す前の route のまま|まだ一度も回っていない/, "wait_next_run"],
  [/つないでいない|main に入っていない|push していない|出せていない|上限に.{0,20}当たった/, "not_shipped"],
  // 「切り替え ROUTE_PROGRESS_FULL_TURNS off（記録だけ」の形（スイッチの名前の後の off）も on にしていない（12/26 の full_record_turns）
  [/off のまま|on にしていない|作ったまま off|[A-Z][A-Z0-9_]{3,} off[（(]/, "not_on"],
  // 2026-12-29 統括役（#1888・15:42 の流れの点検で「型なし 2」）: 「合流の後に回していない」（changed_tests_main_head の記録なし・記録の後に変わった）と
  //   「--summarize が回っていない」「一度回した物差しが止まった」（owner_window_ahead の替わりの物差しの書き手）＝持ち主の手が止まっている。
  //   「まだ一度も回っていない」は上の wait_next_run が先に当たる（今夜初めて回る＝次の回待ちのまま）
  [/受けたまま|投げ出し|動いていない|閉じていない|止まっている|書き手がどこからも流れない|直しが効かなかった|直した後の回が来ない|回していない|が回っていない|一度回した物差しが止まった/, "owner_stalled"],
  // 2026-12-29 統括役（#1888）: main の頭の changed-tests で NG・時間切れ＝main で落ちている試験（changed_tests_main_head は理由の文で2つに分ける）
  [/main で落ちている|changed-tests で NG/, "main_failing"],
  // 「文の番が 30 に足りない」（数の後の「に足りない」＝数が線に届かない・12/27 09:38 の owner_window_ahead）
  [/線 ?[≧≦＞＜]|[＞>] ?線|% 以上|% ?超え|印なし|届かない|\d ?に足りない/, "below_line"],
];

export type StallInput = { id: string; state: string; why: string; stall?: StallType };

/** 1つの赤の型: 判定が付けた型 → id の表 → 理由の文 → 型なし */
export function stallTypeOf(r: StallInput): StallType {
  if (r.stall) return r.stall;
  const byId = STALL_TYPE_BY_ID[r.id];
  if (byId) return byId;
  for (const [re, t] of STALL_TYPE_RULES) if (re.test(r.why)) return t;
  return "untyped";
}

/** 赤を型ごとに束ねる（数の多い順・同じ数は STALL_TYPE_ORDER の順） */
export function stallTally(results: ReadonlyArray<StallInput>): Array<{ type: StallType; ids: string[] }> {
  const by = new Map<StallType, string[]>();
  for (const r of results) {
    if (r.state !== "bad") continue;
    const t = stallTypeOf(r);
    by.set(t, [...(by.get(t) ?? []), r.id]);
  }
  return [...by.entries()]
    .map(([type, ids]) => ({ type, ids }))
    .sort((a, b) => b.ids.length - a.ids.length || STALL_TYPE_ORDER.indexOf(a.type) - STALL_TYPE_ORDER.indexOf(b.type));
}

const SHORT: Record<StallType, string> = {
  not_built: "作っていない", not_shipped: "出せていない", not_on: "on にしていない", wait_next_run: "次の回待ち",
  owner_stalled: "持ち主が止まっている", main_failing: "main で落ちている試験", below_line: "数が線に届かない", untyped: "型なし",
};

/** 朝の1枚の行（8つの部品の下に出す）。赤が無ければ出さない */
export function stallTypeLines(results: ReadonlyArray<StallInput>): string[] {
  const t = stallTally(results);
  if (!t.length) return [];
  const untyped = t.find((x) => x.type === "untyped");
  return [
    `- 赤の止まりの型（KB ec2da13e・一番多い型から直す）: ${t.map((x) => `${SHORT[x.type]} ${x.ids.length}`).join("・")}${untyped ? `（型なし ${untyped.ids.length}＝型の表に足す）` : ""}`,
    ...t.map((x) => `  - ${STALL_TYPE_NAME[x.type]} ${x.ids.length}: ${x.ids.slice(0, 8).join("・")}${x.ids.length > 8 ? ` ほか${x.ids.length - 8}` : ""}｜→ ${STALL_TYPE_NEXT[x.type]}`),
  ];
}

// ── 直し済みの繰り返す仕事（cron）の「次の回待ち」 ──

export type CronFixNote = { name: string; sha: string; fixAt: number; dueAt: number; itemId: number | null };
export type CronFixState = "waiting" | "fixed" | "failed_after_fix" | "overdue";
/** 見る回の時刻を過ぎてから「来ない」とするまでの猶予 */
export const CRON_FIX_GRACE_H = 6;
export const CRON_FIX_NOTE_RE = /直し済み[:：]\s*([A-Za-z0-9_\-/.]+)\s+([0-9a-f]{7,40})\s+(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})（(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*の回で見る）/g;

/** JST の 月/日 時:分 を UTC の ms に（年は nowMs の年・60日より先になる時は前の年＝12月の印を1月に読む） */
function jstMs(mo: number, d: number, h: number, mi: number, nowMs: number): number {
  const y = new Date(nowMs + 9 * H).getUTCFullYear();
  const at = Date.UTC(y, mo - 1, d, h - 9, mi);
  return at - nowMs > 60 * 24 * H ? Date.UTC(y - 1, mo - 1, d, h - 9, mi) : at;
}

/** 台帳の next_step の文から「直し済み」の印を読む。書式が違う行は読まない（日付を前に置いた物・sha の無い物） */
export function parseCronFixNotes(text: string, nowMs: number, itemId: number | null = null): CronFixNote[] {
  const out: CronFixNote[] = [];
  for (const m of String(text ?? "").matchAll(CRON_FIX_NOTE_RE)) {
    const n = m.slice(3).map(Number);
    const fixAt = jstMs(n[0], n[1], n[2], n[3], nowMs);
    let dueAt = jstMs(n[4], n[5], n[6], n[7], nowMs);
    if (dueAt < fixAt) dueAt = jstMs(n[4], n[5], n[6], n[7], fixAt + 300 * 24 * H); // 12/31 に直して 1/02 の回で見る
    out.push({ name: m[1], sha: m[2], fixAt, dueAt, itemId });
  }
  return out;
}

/** その名前の一番新しい直しの印 */
export function latestFixNote(notes: ReadonlyArray<CronFixNote>, name: string): CronFixNote | null {
  return notes.filter((n) => n.name === name).sort((a, b) => b.fixAt - a.fixAt)[0] ?? null;
}

/** 直しの後の回で決める: 後の回が無い＝見る回の時刻＋猶予までは待ち・過ぎたら来ない／後の一番新しい回が成功＝直った・落ちた＝効かなかった */
export function cronFixState(runs: ReadonlyArray<CronRun>, note: CronFixNote, nowMs: number): CronFixState {
  const after = runs.filter((r) => Date.parse(r.at) >= note.fixAt).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (after.length) return after[0].ok ? "fixed" : "failed_after_fix";
  return nowMs > note.dueAt + CRON_FIX_GRACE_H * H ? "overdue" : "waiting";
}

/** 印の時刻の書き方（JST の 月/日 時:分） */
export function jstMd(ms: number): string {
  return new Date(ms + 9 * H).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
}
