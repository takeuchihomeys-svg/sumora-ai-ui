// scripts/lib/improve-flow-bottlenecks.ts — 改善を回す流れの詰まりの正本（1行＝守られているべき事・壊れている時の見え方・直す人）と判定（純関数・LLM なし）
//
// 2026-12-23 統括役（竹内さんの決め KB 9e0ef8e5【決定】P1）:
//   竹内さん「今改善する中で、ボトルネックとか問題があれば、それちゃんと見つけて自己改善するように土台も作っといてほしい。組んで。
//     …そこでボトルネックになるような部分は、まずそのボトルネックを自己改善を埋めたりせえへんと、そこで止まってしまうから、ちゃんとずっと改善できていくようにやって」
//   返信の外れの中身（self-improve の芯①〜⑤）とは別に、改善を回す流れそのもの（見張り・試験の記録・段・係・作ったまま off）の詰まりを毎朝決定論で見る。
//   最初の行は 12/23 に見つかった4つ（見張りが env 無しで空回り＋表の pct を見ていなかった／試験の結果が 12/14〜22 DB に残らなかった／
//   YUMA の段が会話0で進まない／止まった係の古い鍵でレーン2が1週間起動できない）。
//   ★ 抜けが見つかったら、ここに1行足す（足さないと次の朝から見ない）。赤は台帳に priority 0 で足し、その日の作業員の仕事の一番上に置く（質の直しより先）。
//   事実を集めるのは scripts/check-improve-flow.ts（DB と手元の係のファイル）。ここは集めた事実を受け取って判定するだけ。
//   12/23 昼に足した2行（同じ日の点検の続きで見つけた実物）:
//     record_only_off_long … 記録だけ（試験の要らない物）なのに既定 off・段の表に行なしのスイッチが4本（竹内さんの頼みで作った朝の1行 COND_UNREAD_DAILY 12/11・
//       ROUTE_WEAK_LOOP_MORNING 12/16 を含む）。作ったのに誰も on にせず、台帳 #687 も todo のまま＝決めたのに届いていない形
//     morning_report_daily … 毎朝の自己改善（芯の点検・朝の1枚）が 12/14〜12/22 の9日1回も走っていなかった（朝の cron はセッションの中だけで生きる）
//   12/23 昼 W2 が足した1行（竹内さん 12/23「駅とかを拡張ツール側が押せへんかったところ…自己学習できる方法にしたい」・KB 1c8fe0f8）:
//     station_learn_closing … 押せなかった駅・直せなかった言葉の原因の行（search_audit_causes）162種が全部 open のまま・閉じた行0（学びの輪が回っていない）。
//       しかも配る口（GET /api/station-map）が否定の控え・町・誤字の 113行を「学んだ駅」として配り、拡張が「入居時期」「急ぎ」を駅として押しに行っていた

export type FlowState = "ok" | "bad" | "unknown";
export type FlowRunner = { name: string; exists: boolean; beatAgeMin: number | null };
export type FlowFacts = {
  nowMs: number;
  /** 見張り（rollout-watch）が quality_daily に残した最後の1行（watch:rollout）。無ければ day は null */
  watch: { day: string | null; mode: string | null; names: number | null; judged: number | null };
  /** 段の表で pct の行の数（見張るべき数） */
  tablePct: number;
  /** 試験の結果: 手元の results の名前（48時間）・exam_runs の名前（48時間）・係の記録の「DBには残せません」の行（24時間） */
  exam: { fileLabels: string[]; dbLabels: string[]; noKeyLines: number };
  /** 段 yuma の名前と、YUMA の会話の直近7日の番の数 */
  yuma: { names: string[]; turns7d: number };
  /** pct:10 に10日を超えて置いたままの名前・pct:50 に7日を超えて置いたままの名前 */
  pctLong: { pct10: string[]; pct50: string[] };
  runners: FlowRunner[];
  /** quality_daily core:off_backlog の今と7日前（作ったまま off の山） */
  offBacklog: { now: number | null; weekAgo: number | null };
  /** exam_runs で tsc でない最後の試験の時刻（ISO） */
  lastBrainExamAt: string | null;
  /** 記録だけ（試験の要らない物）なのに既定 off で、段の表に行も無いスイッチ（since はコメントの日付・無ければ null）。名簿を読めなければ null */
  recordOnlyOff: Array<{ name: string; since: string | null }> | null;
  /** 毎朝の自己改善の報告（memory/self_improve_daily/*.md）を書いた日（JST・書いた時刻で数える）。置き場を読めなければ null */
  morningRuns: string[] | null;
  /** 拡張が押せなかった駅・言葉の学び（KB 1c8fe0f8）: servedBad＝本番の配る口（GET /api/station-map）が今配っている駅でない行の数（読めなければ null）・
   *  openRecent＝7日以内に出て open のままの原因の行（station_missing・route_missing・area_unresolved）の種類・closed14d＝14日以内に閉じた行。原因の表を読めなければ null */
  stationLearn?: { servedBad: number | null; openRecent: number; closed14d: number } | null;
};
export type FlowRow = { id: string; label: string; must: string; owner: string; next: string; judge: (f: FlowFacts) => { state: FlowState; why: string } };
export type FlowResult = { id: string; label: string; state: FlowState; why: string; owner: string; next: string };

const H = 3_600_000;
const jstDayOf = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / (24 * H));
const head = (xs: string[], n = 6) => (xs.length > n ? `${xs.slice(0, n).join("・")} ほか${xs.length - n}本` : xs.join("・"));

/** 名簿（app/lib/switch-stage.ts の STAGED_SWITCHES の1行ずつ）から「記録だけ・既定 off・段の表に行なし」の名前とコメントの日付を拾う。
 *  「off は記録だけ」（off の時だけ記録する物＝記録だけの物ではない）と「記録だけでなく」は外す。表に行がある物（off の行も）は、わざと決めた物として外す */
export function recordOnlyOffFromSource(src: string, tableNames: ReadonlySet<string>): Array<{ name: string; since: string | null }> {
  const out: Array<{ name: string; since: string | null }> = [];
  // Windows の作業ツリーは CRLF（行の末の \r を残すと (.*)$ が当たらず全部0本に見える・12/23 本番の1回目で実際に0本だった）
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/\{\s*name:\s*"([A-Z0-9_]+)",\s*defaultStage:\s*\{\s*kind:\s*"off"\s*\}\s*\},?\s*\/\/(.*)$/);
    if (!m) continue;
    const [, name, comment] = m;
    if (!comment.includes("記録だけ") || /off\s*(?:は|の時は|＝|=)\s*記録だけ|記録だけ(?:でなく|ではなく|では無く)/.test(comment)) continue;
    if (tableNames.has(name)) continue;
    out.push({ name, since: comment.match(/20\d{2}-\d{2}-\d{2}/)?.[0] ?? null });
  }
  return out;
}

/** 押せなかった駅・言葉の原因の行（search_audit_causes の station_missing・route_missing・area_unresolved）から、7日以内に出て open の種類と14日以内に閉じた行を数える */
export function stationLearnFromCauses(rows: ReadonlyArray<{ cause_key: string; status: string | null; last_seen: string | null; fixed_at: string | null }>, nowMs: number): { openRecent: number; closed14d: number } {
  const mine = rows.filter((r) => /^(station_missing|route_missing|area_unresolved):/.test(String(r.cause_key ?? "")));
  const within = (iso: string | null, ms: number) => !!iso && Number.isFinite(Date.parse(iso)) && nowMs - Date.parse(iso) <= ms;
  return {
    openRecent: mine.filter((r) => (r.status ?? "open") === "open" && within(r.last_seen, 7 * 24 * H)).length,
    closed14d: mine.filter((r) => (r.status ?? "open") !== "open" && within(r.fixed_at, 14 * 24 * H)).length,
  };
}

/** 正本の表（足す時は1行。id は朝の1枚と台帳の題の鍵になるので変えない） */
export const IMPROVE_FLOW_BOTTLENECKS: ReadonlyArray<FlowRow> = [
  {
    id: "watch_running",
    label: "見張り（rollout-watch）が毎晩判断している",
    must: "ROLLOUT_WATCH が dry か on で、毎晩 quality_daily に watch:rollout が1行あり、表の pct の物を見ている",
    owner: "統括役",
    next: "Vercel の env ROLLOUT_WATCH（dry→on）と cron の記録を見る。見た本数が0なら watchedSwitches が表を読んでいるか確かめる（12/23 の直し）",
    judge: (f) => {
      if (!f.watch.day) return f.tablePct > 0 ? { state: "bad", why: `見張りの記録が一度も無い（表の pct ${f.tablePct}本が誰にも見られていない）` } : { state: "unknown", why: "表に pct の物が無く、見張りの記録も無い" };
      const age = daysBetween(f.watch.day, jstDayOf(f.nowMs));
      if (age > 1) return { state: "bad", why: `見張りの最後の記録が ${f.watch.day}（${age}日前）＝止まっている` };
      if (f.watch.mode !== "dry" && f.watch.mode !== "on") return { state: "bad", why: `見張りの形が ${f.watch.mode ?? "不明"}（dry か on でない）` };
      if (f.tablePct > 0 && !f.watch.names) return { state: "bad", why: `表に pct が ${f.tablePct}本あるのに見張った本数が0` };
      return { state: "ok", why: `${f.watch.day}・${f.watch.mode}・見た ${f.watch.names ?? 0}本・判断できた ${f.watch.judged ?? 0}本` };
    },
  },
  {
    id: "exam_results_in_db",
    label: "試験の結果が DB（exam_runs）に残っている",
    must: "48時間の手元の結果（results/*.json）が全部 exam_runs にあり、係の記録に「DBには残せません」が無い",
    owner: "統括役",
    next: "係の鍵（SUPABASE_SERVICE_ROLE_KEY）を読み直せているか・係を起動し直したか。残らなかった分は scripts/exam-runs-sync.ts で入れ直す",
    judge: (f) => {
      const db = new Set(f.exam.dbLabels);
      const miss = f.exam.fileLabels.filter((l) => !db.has(l));
      if (f.exam.noKeyLines > 0 || miss.length) return { state: "bad", why: `${miss.length ? `DB に無い結果 ${miss.length}本（${head(miss, 4)}）` : ""}${miss.length && f.exam.noKeyLines ? "・" : ""}${f.exam.noKeyLines ? `係の記録に「DBには残せません」${f.exam.noKeyLines}行` : ""}` };
      return { state: "ok", why: `48時間の結果 ${f.exam.fileLabels.length}本が全部 DB にある` };
    },
  },
  {
    id: "yuma_gate_dead",
    label: "段 yuma の物が、YUMA の会話0のまま止まっていない（KB 4704e294）",
    must: "YUMA の会話が7日0番の時は、段 yuma の物が無い（pct:10 で本番に入れて見張りで確かめる）",
    owner: "統括役",
    next: "4704e294 の通り pct:10 へ。画面の置き場所を全員で変える物（会話なしの段を読む）は pct にせず、竹内さんに all か聞く",
    judge: (f) => {
      if (!f.yuma.names.length) return { state: "ok", why: "段 yuma の物は無い" };
      if (f.yuma.turns7d > 0) return { state: "ok", why: `YUMA の会話は7日で ${f.yuma.turns7d}番（段 yuma ${f.yuma.names.length}本は確かめが進む）` };
      return { state: "bad", why: `YUMA の会話が7日0番なのに段 yuma が ${f.yuma.names.length}本（${head(f.yuma.names)}）＝誰にも効かず確かめも進まない` };
    },
  },
  {
    id: "pct10_long",
    label: "pct:10 に10日を超えて置いたままの物が無い",
    must: "pct:10 の物は10日以内に、外れの表で悪化0なら pct:50 へ、悪化なら戻す",
    owner: "統括役",
    next: "毎晩の外れの表（a42e7458）で悪化0を確かめ、毎朝の段上げで pct:50 へ（pct:10 は見張りの数が足りない事が多い）",
    judge: (f) => (f.pctLong.pct10.length ? { state: "bad", why: `pct:10 のまま10日超え ${f.pctLong.pct10.length}本（${head(f.pctLong.pct10)}）` } : { state: "ok", why: "pct:10 の長居なし" }),
  },
  {
    id: "pct50_long",
    label: "pct:50 に7日を超えて置いたままの物が無い",
    must: "pct:50 の物は7日以内に、見張りで戻しが無く外れの表で悪化0なら all へ",
    owner: "統括役",
    next: "見張りの判断（watch:rollout）で down が無い物を、毎朝の段上げで all へ",
    judge: (f) => (f.pctLong.pct50.length ? { state: "bad", why: `pct:50 のまま7日超え ${f.pctLong.pct50.length}本（${head(f.pctLong.pct50)}）` } : { state: "ok", why: "pct:50 の長居なし" }),
  },
  {
    id: "runners_alive",
    label: "試験の係3つ（本線・レーン1・レーン2）が動いている",
    must: "run.lock・run-remote-1.lock・run-remote-2.lock があり、鼓動が10分以内",
    owner: "統括役",
    next: "止まった係を起動し直す（npx tsx --env-file=.env.local scripts/exam-conductor.ts --run [--remote --lane=1|2]）。鼓動が24時間より古い鍵は 12/23 から自動で引き継ぐ",
    judge: (f) => {
      const bad = f.runners.filter((r) => !r.exists || r.beatAgeMin === null || r.beatAgeMin > 10);
      if (!f.runners.length) return { state: "unknown", why: "係の鍵を読めなかった（このPCでない？）" };
      if (bad.length) return { state: "bad", why: bad.map((r) => (!r.exists ? `${r.name} が無い` : `${r.name} の鼓動が ${r.beatAgeMin ?? "?"}分前`)).join("・") };
      return { state: "ok", why: f.runners.map((r) => `${r.name} ${r.beatAgeMin}分前`).join("・") };
    },
  },
  {
    id: "off_backlog_shrinking",
    label: "作ったまま off の山が1週間で減っている",
    must: "quality_daily core:off_backlog が7日前より少ない",
    owner: "統括役",
    next: "外れの表の『全部 on』に山の物を入れて毎晩比べ、悪化0の物を段で上げる（a42e7458）",
    judge: (f) => {
      if (f.offBacklog.now === null || f.offBacklog.weekAgo === null) return { state: "unknown", why: `山の数が足りない（今 ${f.offBacklog.now ?? "—"}・7日前 ${f.offBacklog.weekAgo ?? "—"}）` };
      if (f.offBacklog.now >= f.offBacklog.weekAgo) return { state: "bad", why: `作ったまま off が減っていない（7日前 ${f.offBacklog.weekAgo} → 今 ${f.offBacklog.now}）` };
      return { state: "ok", why: `7日前 ${f.offBacklog.weekAgo} → 今 ${f.offBacklog.now}` };
    },
  },
  {
    id: "brain_exam_nightly",
    label: "ブレインの試験（外れの表）が毎晩回っている（a42e7458）",
    must: "tsc でない試験の結果が36時間以内に exam_runs にある",
    owner: "統括役",
    next: "夜の積み（21:45 までの係の起動し直し・費用の関所・積む前の関所）を確かめる",
    judge: (f) => {
      if (!f.lastBrainExamAt) return { state: "bad", why: "ブレインの試験の記録が無い" };
      const age = Math.round((f.nowMs - Date.parse(f.lastBrainExamAt)) / H);
      return age > 36 ? { state: "bad", why: `最後のブレインの試験が ${age}時間前` } : { state: "ok", why: `最後のブレインの試験 ${age}時間前` };
    },
  },
  {
    id: "record_only_off_long",
    label: "記録だけのスイッチが、作ってから3日を超えて off のままになっていない",
    must: "記録だけ（ブレインの判断・文を変えない・試験の要らない物）は、作ってから3日以内に段の表で all にする（記録だけは試験しない決まり）",
    owner: "統括役",
    next: "記録の中身を1回見て（数が出るか・9〜22時に重い読みをしないか）段の表で all に。物差しの数え方を変える物は、古い数と新しい数を並べて竹内さんに見せてから。わざと止める物は段の表に off の行と理由を置く",
    judge: (f) => {
      if (!f.recordOnlyOff) return { state: "unknown", why: "名簿（app/lib/switch-stage.ts）を読めなかった" };
      const today = jstDayOf(f.nowMs);
      const long = f.recordOnlyOff.filter((s) => !s.since || daysBetween(s.since, today) > 3);
      if (long.length) return { state: "bad", why: `記録だけなのに off のまま3日超え ${long.length}本（${head(long.map((s) => `${s.name}${s.since ? `（${s.since.slice(5)}〜）` : "（日付なし）"}`))}）` };
      return { state: "ok", why: f.recordOnlyOff.length ? `記録だけの off は作って3日以内の ${f.recordOnlyOff.length}本だけ` : "記録だけの off は無い" };
    },
  },
  {
    id: "morning_report_daily",
    label: "毎朝の自己改善（芯の点検と朝の1枚）が毎日走っている",
    must: "memory/self_improve_daily に毎朝の報告を書いている（9時を過ぎたら今日の分があり、直近7日で6日以上）",
    owner: "統括役",
    next: "9〜22時は重い読みをしないので、昼に気づいたら芯の点検だけ先に回し（self-improve.ts --only=core）、残りは22時以降に回す。続けて抜けるなら、朝の cron（1d74ef91・セッションの中だけで生きる）とセッションが止まっていないかを確かめる",
    judge: (f) => {
      if (!f.morningRuns) return { state: "unknown", why: "朝の報告の置き場を読めなかった（このPCでない？）" };
      const runs = new Set(f.morningRuns);
      const today = jstDayOf(f.nowMs);
      const afterNine = new Date(f.nowMs + 9 * H).getUTCHours() >= 9;
      // 9時より前は今朝の分をまだ数えない（昨日までの7日で見る）
      const window = Array.from({ length: 7 }, (_, i) => jstDayOf(f.nowMs - (i + (afterNine ? 0 : 1)) * 24 * H));
      const missing = window.filter((d) => !runs.has(d));
      const ran = window.length - missing.length;
      const missedToday = afterNine && !runs.has(today);
      if (missedToday || ran < 6) return { state: "bad", why: `直近7日で走ったのは ${ran}日（抜け ${head(missing.map((d) => d.slice(5)), 7)}）${missedToday ? "・今日の分がまだ無い" : ""}` };
      return { state: "ok", why: `直近7日で ${ran}日走った（今日は${runs.has(today) ? "済み" : "9時前"}）` };
    },
  },
  {
    id: "station_learn_closing",
    label: "拡張が押せなかった駅・直せなかった言葉が学ばれて閉じている（KB 1c8fe0f8）",
    must: "配る口（GET /api/station-map）が駅でない行（否定の控え unknown・町 town:・誤字 typo:・not_station）を配らず、7日以内に出た押せなかった駅・言葉があるなら14日以内に1行以上閉じている",
    owner: "統括役",
    next: "配っている時は STATION_MAP_SERVE_STATIONS_ONLY を all に（サーバーの口だけ・拡張は変えない）。閉じていない時は scripts/station-miss-learn.ts で根の分け・後で押せた行・学ぶ物の案を見て、--apply-close で閉じる（初めは竹内さんの OK）",
    judge: (f) => {
      const s = f.stationLearn;
      if (!s) return { state: "unknown", why: "原因の表（search_audit_causes）を読めなかった" };
      const bad: string[] = [];
      if (s.servedBad !== null && s.servedBad > 0) bad.push(`配る口が駅でない行を ${s.servedBad}行配っている（拡張が「入居時期」「急ぎ」や町の名前を駅として押しに行く）`);
      if (s.openRecent > 0 && s.closed14d === 0) bad.push(`7日以内に押せなかった駅・言葉が ${s.openRecent}種あるのに14日で1行も閉じていない（学びの輪が回っていない）`);
      if (bad.length) return { state: "bad", why: bad.join("・") };
      if (s.servedBad === null) return { state: "unknown", why: `配る口を読めなかった（7日の開いた行 ${s.openRecent}種・14日で閉じた ${s.closed14d}行）` };
      return { state: "ok", why: `配る口の駅でない行 0・7日の開いた行 ${s.openRecent}種・14日で閉じた ${s.closed14d}行` };
    },
  },
];

export function judgeFlow(f: FlowFacts, rows: ReadonlyArray<FlowRow> = IMPROVE_FLOW_BOTTLENECKS): FlowResult[] {
  return rows.map((r) => {
    let j: { state: FlowState; why: string };
    try { j = r.judge(f); } catch (e) { j = { state: "unknown", why: `判定できない（${e instanceof Error ? e.message : String(e)}）` }; }
    return { id: r.id, label: r.label, state: j.state, why: j.why, owner: r.owner, next: r.next };
  });
}

/** 台帳の題（題の頭で重ねない＝毎朝同じ題なら next_step だけ更新される） */
export const flowLedgerTitle = (r: FlowResult) => `改善の流れの詰まり: ${r.label}`;

/** 朝の1枚の行 */
export function flowMorningLines(results: ReadonlyArray<FlowResult>): string[] {
  const bad = results.filter((r) => r.state === "bad");
  return [
    `### 芯: 改善の流れの詰まり（赤 ${bad.length}/${results.length}・KB 9e0ef8e5・赤は質の直しより先に埋める）`,
    ...results.map((r) => `- ${r.state === "bad" ? "赤" : r.state === "ok" ? "緑" : "？"}｜${r.label}｜${r.why}${r.state === "bad" ? `｜→ ${r.next}` : ""}`),
  ];
}
