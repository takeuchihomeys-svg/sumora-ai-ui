// scripts/lib/exam-thinking-canon.ts — 試験のブレインの考え方の正本（7つの原則・原則ごとに点検の数を1つ・線・数の元と書き手・判定）（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（竹内さんの決め KB e6d3fb79 P1・統括役の案 fb274b38・台帳 #1628）:
//   竹内さん「試験のブレインのところは試験の考え方っていうのをちゃんと最善の方にできない、やらなあかんから、それはちゃんと土台も整っていくっていう形で」
//     「そこで見つかった試験のことをまた応用して…そこでも見つかったらまた応用してっていうのを繰り返していってたら、より深く、より改善されていけるから、深く、広くできていくから」
//   原則を文だけで持つと作ったまま止まる（12/24 に試験の中だけで6つ・KB b8320f9a）。だから原則ごとに「点検の数・線・数の元（書き手）・鮮度」を持たせ、
//   今ある流れの点検（scripts/check-improve-flow.ts・scripts/lib/improve-flow-bottlenecks.ts）の行にする＝新しい見張りは作らない。
//   赤は check-improve-flow.ts --ledger で台帳へ（題「改善の流れの詰まり: 試験の考え方 ①…」）・緑に戻れば閉じる（scripts/lib/flow-ledger-sync.ts）。
//   事実を集めるのは check-improve-flow.ts の examThinkingFacts（軽い読みだけ）。ここは原則・線・数の作り方（純）・判定だけ。
//   #1622（試す決めの欄）・#1623（夜の作り直しと退役の見張り）・#1625（費用の物差し）は、原則 2・3・5 の点検の中身（parts）として作る＝ばらばらの部品にしない。
//   「今」（now）は 12/24 の統括役の数え（KB 2e17981f・b8320f9a・fb274b38）。数え直さない。
//   線（line）は 12/24 作業員W2 の案＝今の土台の直し（#1587・#1588・#1589・#1622〜#1625）が入れば届く1段目。統括役が決める・変えた時は日付とわけをここの注に残す。
//   ★ 原則を足す・数の元を変える時は、ここを先に直す（流れの点検の行・朝の1行・台帳の題はここから作られる）。
//     構造の試験 scripts/lib/__tests__/exam-thinking-canon.test.ts が、原則ごとに 行がある・数が出る・線をまたぐと赤と緑が変わる・
//     数の元が止まると赤・書き手が晩の費用0の仕事に入っている、を止める（壊した正本を止める自己点検 canonProblems も）。
//
// 2026-12-24 19時 作業員W2（竹内さんの決め KB d746ec63 P1「試験のところもちゃんと PDC でちゃんとできるように」・統括役の頼み・台帳 #1628）:
//   7つの原則の点検を P・D・C・A の4段の順に並べて朝の報告に出す（PDCA_STAGES が段と並びの正本）。統括役の割り当て:
//     P＝原則2（決めと第2の竹内から問題を作る）／D＝原則5（使える回の割合）と夜の DB の読み（#1631 の night_db_reads の行）／
//     C＝原則1（本番の答え合わせ）と原則6（台帳につながった割合）／A＝自動の段上げと戻しの数・型の帳面（原則7・#1601）・外れから作った問題（#1624）。
//     原則3（正解を今の決めに）と原則4（境目を選ぶ）は統括役の割り当てに無い＝私の判断で P（問題を作る側の準備）に置いた。
//   「止まった段は流れの点検で赤」: 段ごとに1行（exam_pdca_P〜A）。段の点検が1つも動いていない（数の元が止まった・直近の出力が0）時だけ赤。
//     点検の行の赤（線を切った）とは別の数＝同じ数を2回赤にしない。段の行は judgeFlow の2回目に、点検の行の判定（stopped）から決める（members）。
//   A の段の2つ（自動の段上げと戻し・外れから作った問題）は原則でないので EXAM_PDCA_CHECKS に置く（7つの原則の数は変えない）。
//   原則1 は「判定できた／細い（n が MIN_N 未満）／待ち」を分けて出す（統括役の頼み）。W1 の新しい見張りの行 forecast_judgeable
//     （窓を過ぎた pending が半分超で赤・#1591・w1-offbacklog-1224 の 008926b85）と同じ数を2回赤にしないよう、原則1 の sameAs に W1 の行の id を書いた（19時半）:
//     W1 の行が正本にあれば原則1 の行は結果に出さず（deferTo）、段 C はその行で見て、原則1 の3つの数は段 C の行に添える。W1 の行がまだ無い枝（合流の前）では原則1 の行が自分で判定する。
//     細いの見分けも W1 の印にそろえた（forecast_verdict が NULL で forecast_gap_note の頭が「細い（n<MIN_N）」＝W1 の isThinForecast と同じ）。
//
// 2026-12-26 統括役（竹内さんの決め KB 70417c22「試験のとき第二の竹内との連携もしっかりできるようになると更に自己改善のしつあがっていく やればやるほど質が上がるようになる この考えかなり重要に」・台帳 #1882）:
//   試験と第2の竹内の輪のつなぎ目を、新しい見張りを作らずこの正本の点検に足した（C と A に1つずつ・7つの原則の数は変えない）:
//     C st2_thoughts_scored＝直近7日に試験で採点した第2の竹内の考え（takeuchi_thoughts.last_scored_at・お客様の番の考え）
//     A st2_misses_back＝直近7日に試験の結果から第2の竹内に戻した数（takeuchi_predictions の predicted_by が exam: の行・target_kind send・made_before false）
//   12/26 18時の数え: 考え 45本は全部仮説・当たり外れ 0・問題に結んだ考え 13本（77行・全部 backfill）・問題集の thoughts 欄 0・第2の竹内の予想は竹内さんへの問いの 144本だけ。
//   書き手はまだ無い（採点＝#1832 ②・#1624 の作業員W1／戻す＝#1882 ④）＝作るまで赤で見える。赤の時は新しい台帳の行を作らず #1882 に結ぶ（ledgerItem）。
import type { FlowFacts, FlowResult, FlowRow, FlowState } from "./improve-flow-bottlenecks";
import { QUALITY_LIMITS } from "./exam-quality";
import { thoughtSure } from "./thought-score";

export type ExamPrincipleKey = "purpose_production" | "problems_from_decisions" | "gold_current" | "boundary_deep" | "usable_only" | "connect_all" | "doubt_spread";
/** A の段の点検（原則でない物・EXAM_PDCA_CHECKS） */
export type ExamPdcaCheckKey = "auto_stage" | "misses_to_problems" | "st2_thoughts_scored" | "st2_misses_back";
export type ExamCanonKey = ExamPrincipleKey | ExamPdcaCheckKey;
export type PdcaStage = "P" | "D" | "C" | "A";

/** 数の元。file＝<exam-cache>/<name>（書き手 writer は晩の費用0の仕事の台本・JSON の at か書いた時刻で鮮度を見る）／
 *  night＝DB に書く晩の台本（<exam-cache>/night-out/<晩>/<台本>.txt の終わりの番号と時刻で動いたかを見る）／
 *  db＝本番 DB の軽い読み（その場で数える）／local＝倉庫のファイル（その場で数える）／none＝まだ無い（作る作業）＝点検が動いていない＝赤 */
export type SourceSpec =
  | { kind: "file"; name: string; writer: string; staleHours: number }
  | { kind: "night"; writer: string; staleHours: number }
  | { kind: "db"; table: string }
  | { kind: "local"; path: string }
  | { kind: "none"; plan: string };

export type PrincipleCheck = {
  /** 数の名 */
  ja: string;
  unit: "%" | "件";
  /** up＝多いほど良い（線を下回ると赤）／down＝少ないほど良い（線を上回ると赤） */
  dir: "up" | "down";
  /** 線（割合は 0〜1）。12/24 作業員W2 の案・統括役が決める */
  line: number;
  /** 目標（線の次の段・朝の1行に出すだけ）。無ければ null */
  goal: number | null;
  /** 12/24 の今（統括役の数え・数え直さない）。value は割合なら 0〜1 */
  now: { text: string; value: number | null; kb: string[] };
};

export type ExamPrinciple = {
  no: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  key: ExamPrincipleKey;
  /** 原則の名（流れの点検の行の名＝台帳の題になる＝数を入れない・変えない） */
  title: string;
  /** 原則の中身（fb274b38 の1行） */
  body: string;
  check: PrincipleCheck;
  /** 数の元（先頭が主の元）。どれか1つでも止まっていれば赤 */
  sources: SourceSpec[];
  /** 線が 0 の数で、見えた問題がこの割合未満なら赤（見せかけの 0 を信じない・原則7 の「見える範囲を確かめる」） */
  scopeMin?: number;
  /** この原則の点検の中身を作る台帳の作業（#番号と短い名） */
  parts: string[];
  owner: string;
  /** 赤の時の次の一手 */
  next: string;
  /** 同じ数を判定する流れの点検の行の id（あればこの原則の行は出さず、PDCA の段はその行で見る＝同じ数を2回赤にしない）。
   *  その行が正本に無い間（合流の前）はこの原則の行が自分で判定する（deferTo）。原則1＝W1 の forecast_judgeable（#1591・12/24 19時半） */
  sameAs?: string;
};

/** A の段の点検（原則でない物）。形は原則と同じ（番号の代わりに鍵だけ） */
export type ExamPdcaCheck = Omit<ExamPrinciple, "no" | "key" | "sameAs"> & { key: ExamPdcaCheckKey; /** 赤の時に結ぶ台帳の行（開いていれば流れの点検の行を新しく作らない・12/26 統括役） */ ledgerItem?: number };
/** 判定に使う所だけ（原則と A の段の点検の両方） */
export type CheckSpec = Pick<ExamPrinciple, "sources" | "check" | "scopeMin">;

export const STALE_HOURS = 36;

export const EXAM_THINKING_PRINCIPLES: ReadonlyArray<ExamPrinciple> = [
  {
    no: 1, key: "purpose_production",
    title: "目的は本番（見込みを本番の数で答え合わせする）",
    body: "良い試験とは、本番の竹内さんの番の一致の伸びを当てる試験。見込みを付けた直しが、本番の数で判定され、当たっているか",
    check: { ja: "見込みの答え合わせの判定率（見込みのある台帳の行のうち、幅の中・下・上が出た割合）", unit: "%", dir: "up", line: 0.2, goal: 0.5, now: { text: "208行のうち判定 16＝8%・当たり 14", value: 0.08, kb: ["fb274b38"] } },
    sources: [{ kind: "db", table: "work_items（forecast_metric のある行の forecast_verdict）" }],
    parts: ["#1628 この正本（判定の無い行の訳を分ける）", "#1591 見込みの物差しを見張りの番に・細い pending を外して別に数える（W1・008926b85・流れの点検 forecast_judgeable）"],
    owner: "統括役",
    sameAs: "forecast_judgeable",
    next: "判定の無い行（pending）の訳を分ける（7日たっていない・n が足りない・前の値が無い・夜の突き合わせが回っていない）→一番多い訳を直す（scripts/lib/metric-map-server.ts の forecastCheck・毎朝の self-improve）",
  },
  {
    no: 2, key: "problems_from_decisions",
    title: "問題は決めと第2の竹内から（試す決めの印を持つ）",
    body: "どの問題も、試す決めと考え（軸・原則）の印を持つ。竹内さんの新しい決めには、それを試す問題がある",
    check: { ja: "直近30日の竹内さんの決めのうち、試験の問題（spec.json）に id が出てくる割合", unit: "%", dir: "up", line: 0.2, goal: 0.5, now: { text: "398本のうち 41本＝10%・決めの id を持つ問題 61/595", value: 0.1, kb: ["2e17981f", "fb274b38"] } },
    sources: [
      { kind: "db", table: "system_design_thinking（直近30日の現行の決め・id だけ）" },
      { kind: "local", path: "scripts/brain-exam/spec.json" },
      // 問題の目録とつなぎ（exam_problem_index・exam_problem_kb_links）は 11/18 から止まっていた（KB 2e17981f）＝晩の作り直しが動いているか
      { kind: "night", writer: "scripts/exam-rag.ts", staleHours: STALE_HOURS },
    ],
    parts: ["#1622 試す決めの欄（bd7f9bf3c・7eca6a5d7）", "#1623 問題の目録とつなぎの晩の作り直し", "#1624 第2の竹内と試験（W1・考えの印）"],
    owner: "作業員W2",
    next: "問題の無い決めのうち一手（返信・AIX・なし・2段）を名指す物から、竹内さんの番の多い場面順に問題の種を作る（#1624）・欄の無い問題の迷う 184問を安い時間に DeepSeek で付ける（#1622 の続き）",
  },
  {
    no: 3, key: "gold_current",
    title: "正解は今の決めと合う（退役した決めの問題は見直し待ちへ）",
    body: "決めが退役・変わったら、その決めを持つ問題の正解を見直し待ちに出す。毎晩の点検の「食い違い 0」は、見える範囲を確かめてから信じる",
    check: { ja: "退役した決めを持つ問題の数（問題の文の id・試す決めの欄・結んだつなぎ）", unit: "件", dir: "down", line: 0, goal: 0, now: { text: "4＋11問（問題の文の id 4・DB のつなぎ 11）・見える決め 3/1553", value: 15, kb: ["2e17981f", "fb274b38"] } },
    sources: [
      { kind: "file", name: "problem-decisions-retired.json", writer: "scripts/exam-problem-decisions.ts", staleHours: STALE_HOURS },
      { kind: "file", name: "decision-exam-align.json", writer: "scripts/audit-decision-exam-align.ts", staleHours: STALE_HOURS },
    ],
    scopeMin: 0.95,
    parts: ["#1622 試す決めの欄", "#1623 退役の見張り（晩・台帳の見直し待ち・朝の1行）"],
    owner: "作業員W2",
    next: "台帳の「試験の正解の見直し待ち」の行ごとに、問題の正解を新しい決めで読み直し、id を新しい行に付け替える（正解が変わる問題は brain-exam の前後で悪くなった問題を確かめる）",
  },
  {
    no: 4, key: "boundary_deep",
    title: "境目を少なく深く（効く問題と守りがそろう）",
    body: "決めの境目・第2の竹内の予想が外れた番・本番の外れの多い型から選ぶ。どの直しにも効く問題が2問以上と守りがある",
    check: { ja: "効く問題が2問以上あるスイッチの割合（試験で測るスイッチのうち）", unit: "%", dir: "up", line: 0.3, goal: 0.6, now: { text: "18%（69/391）・守りのある割合 0/69", value: 0.18, kb: ["4579727a", "fb274b38"] } },
    sources: [
      { kind: "file", name: "exam-foundation.json", writer: "scripts/build-exam-foundation.ts", staleHours: STALE_HOURS },
      // 問題を近さで選ぶ記録（EXAM_PROBLEM_RAG は記録だけ）は 11/27 から止まっていた（KB 2e17981f）
      { kind: "file", name: "exam-problem-rag.json", writer: "scripts/exam-problem-rag.ts", staleHours: STALE_HOURS },
    ],
    parts: ["#1587 守りを同じ場面から・効く問題を本番の印で広げる（6e6f61512・EXAM_FOUNDATION_WIDE 既定 off）", "#1623 近さの選びの記録を晩に"],
    owner: "統括役",
    next: "#1587（6e6f61512）を合流し、EXAM_FOUNDATION_WIDE を on にするか決める（--dry の見込み 2問未満 322→182）。それでも足りないスイッチは本番の外れの多い場面から問題を足す",
  },
  {
    no: 5, key: "usable_only",
    title: "使えない試験は積まない（判断に使えた回と1回あたりの費用）",
    body: "積む前に判断に使える形に揃える。判断に使えた割合と、使えた1回あたりの費用を毎晩見る",
    check: { ja: "判断に使えた試験の回の割合（直近14晩・exam-quality と同じ見分け）", unit: "%", dir: "up", line: QUALITY_LIMITS.usable?.limit ?? 0.6, goal: 0.8, now: { text: "38%（30日 324回のうち 123回・使えなかった額 $43.26）", value: 0.38, kb: ["b8320f9a", "fb274b38"] } },
    sources: [{ kind: "file", name: "exam-quality.json", writer: "scripts/audit-exam-quality.ts", staleHours: STALE_HOURS }],
    parts: ["#1588 積む前の傘 EXAM_QUEUE_USABLE（7070faa47・4ccbd1fdb）", "#1625 費用の物差しを1つに（正は llm_usage_logs・照らしは exam_runs）"],
    owner: "作業員W2",
    next: "判断に使えなかった訳の一番多い物を直す（audit-exam-unusable の直しの候補・#1588 の傘を on）。費用は #1625 の正の数え（llm_usage_logs）で使えた1回あたりを出す",
  },
  {
    no: 6, key: "connect_all",
    title: "結果は全部つなぐ（台帳・段・見張り・第2の竹内・ブレイン）",
    body: "試験の結果を台帳・段・見張り・本番の答え合わせ・第2の竹内（外れた軸と原則→分からない所は竹内さんに聞く）・ブレインへの届きにつなぐ",
    check: { ja: "スイッチのある台帳の行のうち、試験の結果（exam_labels）が付いた割合", unit: "%", dir: "up", line: 0.3, goal: 0.8, now: { text: "14%（89/625）", value: 0.14, kb: ["4579727a", "fb274b38"] } },
    sources: [{ kind: "db", table: "work_items（switch_name のある行の exam_labels）" }],
    parts: ["#1589 exam_runs にスイッチ名（統括役の DDL の後）", "#1624 第2の竹内と試験（W1）"],
    owner: "作業員W2",
    next: "#1589: 係が exam_runs を書く所でスイッチ名を埋め、スイッチ→試験の回→台帳の exam_labels を自動で結ぶ（DDL は統括役）",
  },
  {
    no: 7, key: "doubt_spread",
    title: "自分を疑い、見つけたら型にして広げる（型の帳面）",
    body: "見張りの「0」は動いているか・見える範囲を確かめてから信じる。1件の漏れ→なぜ3段→型→全体で数える→直す→他の分野に当てる→そこで見つかった物をまた型にする",
    check: { ja: "型の帳面の型ごとの「当てた分野の数」の合計（週）", unit: "件", dir: "up", line: 1, goal: null, now: { text: "型の帳面がまだ無い（12/24 の当てはめ3回は手で: 試験の問題→本番のスイッチ→コード）", value: null, kb: ["fb274b38", "e6d3fb79"] } },
    // 2026-12-28 統括役（#1601 ①・KB c172733e）: 数の元を「まだ無い」から型の帳面に。正本 scripts/lib/pattern-book.ts（型→分野→今ある物差し）・
    //   数＝当てた（型・分野）の組のうち物差しが7日に書かれた（試験はファイルがある）組・直近の動き＝7日に新しく当てた分野
    sources: [{ kind: "db", table: "quality_daily（型の帳面 scripts/lib/pattern-book.ts の物差し・8日）・関所の試験のファイル" }],
    parts: ["#1601 ① 型の帳面 scripts/lib/pattern-book.ts（12/28・統括役・型 13・当てた組 19・T5 × 返信は #1970）", "#1601 ② found_gap を閉じる時の4点・型ごとの再発の線と赤・同じ型が3回で土台の行を柱へ（c172733e ③④）"],
    owner: "統括役",
    next: "0 や止まりの時は、帳面の物差しが7日書かれているか（内訳の「書かれていない組」）と、7日に新しく当てた分野があるかを見る。#1601 ②: 型ごとの再発の線と赤・found_gap を閉じる時の4点（なぜ3段・なぜ見つからなかったか・同じ型を全体で数えた数・見張りの1行）",
  },
];

/** A の段の点検（統括役 12/24 17時「A＝自動の段上げと戻しの数、型の帳面（#1601）、外れから作った問題（#1624）」の、原則でない2つ）。
 *  「今」は 12/24 19時 作業員W2 の数え（DB の軽い読みと spec.json）。線は「7日に1回は動く」＝ A が回っているかの1段目 */
export const EXAM_PDCA_CHECKS: ReadonlyArray<ExamPdcaCheck> = [
  {
    key: "auto_stage",
    title: "自動の段上げと戻し（試験で決めがそろった段上げ・本番の見張りの戻し）",
    body: "試験で悪化0・効いた問題・Claude の確かめの3つがそろった直しを自動で最初の段に上げ（11/29 竹内さんの決め）、本番で悪化したら見張りが1段戻す",
    check: { ja: "直近7日に自動で段を上げた数と、本番の見張りが戻した数の合計", unit: "件", dir: "up", line: 1, goal: null, now: { text: "段上げ 0（quality_daily の auto_stage_on:* は30日で0行・晩の audit-night-results は 12/21〜23 とも AUTO_STAGE_ON_FROM_EXAM が off＝12/24 14時に exam-night の env で on）・戻し 0（watch:rollout は dry・戻す見込み 3）・段の変更は14日で統括役の手だけ 160本", value: 0, kb: ["d746ec63"] } },
    sources: [
      { kind: "night", writer: "scripts/audit-night-results.ts", staleHours: STALE_HOURS },
      { kind: "db", table: "quality_daily（auto_stage_on:*・watch:rollout）・ops_anomalies（rollout_down）・rollout_overrides（人の手の段の変更）" },
    ],
    parts: ["11/29 竹内さんの決め（試験で3つがそろえば自動で on・AUTO_STAGE_ON_FROM_EXAM）", "#1591 本番の見張り rollout-watch を on（W1・統括役の判断待ち）"],
    owner: "統括役",
    next: "段上げ 0 が続く時は、晩の audit-night-results の「自動で on にしてよいか」の ◎ の数と、AUTO_STAGE_ON_FROM_EXAM が晩の env で on かを見る。戻し 0 のままなのは ROLLOUT_WATCH が dry の間（#1591 で on を決める）",
  },
  {
    key: "misses_to_problems",
    title: "外れから作った問題（本物の外れの表・第2の竹内の予想の外れ）",
    body: "本番で竹内さんの番を外した型と、第2の竹内の予想が外れた番から、試験の問題を作り続ける（外れ→問題→直し→本番の答え合わせの輪を閉じる）",
    check: { ja: "直近7日に足した問題のうち、本番の外れ（本物の外れの表）か、第2の竹内の予想の外れ（#1624 の考えの印）から作った数", unit: "件", dir: "up", line: 1, goal: null, now: { text: "7日に足した 139問のうち 本物の外れの表から 119問（12/23 に入れた束）・#1624 の考えの印 0（W1 の DDL の後）", value: 119, kb: ["d746ec63"] } },
    sources: [{ kind: "local", path: "scripts/brain-exam/spec.json" }],
    parts: ["本物の外れの表（作る scripts/realmiss-table-build.ts --roll＝窓を毎朝ずらす・比べる scripts/realmiss-table-run.ts・#1428）", "#1624 第2の竹内と試験（W1・takeuchi_thought_problems）", "#1639 従業員の番の正解を第2の竹内で作り直す（W2・be7569b1＝作り直すまで判定に入らない）"],
    owner: "統括役",
    // 2027-01-01 統括役（#1428 ②・#2160）: 表を作る台本は窓を手で決める1回の作り（12/02〜12/19 の1窓）で、12/20〜12/31 の外れ 63番が0問のまま 12/30 から 0 だった＝作る側を先に見る
    next: "0 が続く時は、朝の束で表の窓をずらしたか（realmiss-table-build.ts --roll --apply＝前の窓の翌日〜今日の3日前・3日に足りなければ足さない）を先に見る。次に #1624 の DDL の後に予想の外れから問題の種が出ているか。足した外れのうち判定に入る竹内さん本人の番の数も見る（従業員の番は #1639 の作り直しまで参考）",
  },
  // 2026-12-26 統括役（KB 70417c22・#1882）: 試験と第2の竹内の輪のつなぎ目（C＝採点・A＝戻す）。線は「7日に1回は動く」＝輪が回っているかの1段目
  {
    key: "st2_thoughts_scored",
    title: "第2の竹内の考えを試験で採点する（考えを渡す回と渡さない回の比べ）",
    body: "試験の時だけ、問題に結んだ第2の竹内の考えを1本ずつブレインに渡し、渡さない回と比べて当たり・外れ・当てすぎを考えの表に書く。確か（5回以上・7割・当てすぎ0）になった考えだけを本番と試験のブレインへ渡す（回すほど第2の竹内が正確になり、試験も正確になる）",
    check: { ja: "直近7日に試験で採点した第2の竹内の考えの数（takeuchi_thoughts の last_scored_at・お客様の番の考え）", unit: "件", dir: "up", line: 1, goal: null, now: { text: "0（12/26 18時: 考え 45本は全部仮説・当たり外れ 0・問題に結んだ考え 13本＝77行・問題集の thoughts 欄 0/623・採点の部品 thought-score.ts はつないでいない）", value: 0, kb: ["70417c22", "4d192a1b"] } },
    sources: [{ kind: "db", table: "takeuchi_thoughts（last_scored_at・hit_n・miss_n・outside_n）・takeuchi_thought_problems（in_exam）" }],
    parts: ["#1832 ②＝#1624 考えを試験の時だけ1本ずつ渡す口と採点の書き込み（作業員W1）", "#1882 ③ 確かな考えだけを本番と試験のブレインへ（統括役）"],
    owner: "作業員W1",
    next: "0 が続く時は、#1832 ② の考えを渡す回と渡さない回の組が晩に積まれたか・thought-score の書き込みが晩の鎖に入ったか・問題に結んだ考え（takeuchi_thought_problems）が試験の問題に写ったかを見る",
    ledgerItem: 1882,
  },
  {
    key: "st2_misses_back",
    title: "試験の結果を第2の竹内に戻す（竹内さんの番の外れを第2の竹内の予想の外れとして）",
    body: "竹内さん本人の番から作った問題の試験の結果を、第2の竹内の予想（実際の送信の予想・後から作った印 made_before＝false）として、外れの層と外れた考えを付けて戻す。外れは次の考えと次の問題の種になる（輪を閉じる）",
    check: { ja: "直近7日に試験の結果から第2の竹内に戻した数（takeuchi_predictions の predicted_by が exam: の行）", unit: "件", dir: "up", line: 1, goal: null, now: { text: "0（12/26 18時: 第2の竹内の予想は竹内さんへの問いの 144本だけ・実際の送信の予想 0・外れの層が付いた 4・外れた考えが付いた 1）", value: 0, kb: ["70417c22"] } },
    sources: [{ kind: "db", table: "takeuchi_predictions（predicted_by が exam: の行）" }],
    parts: ["#1882 ④ 試験の結果を第2の竹内の予想として書く（target_kind は send・made_before は false＝前に作った予想の当たりに数えない・統括役）", "#1667 ① 答え合わせの輪（作業員W1）"],
    owner: "統括役",
    next: "0 が続く時は、晩の試験の結果（竹内さん本人の番）を takeuchi_predictions に書く所が作られて晩の鎖に入ったかを見る（#1882 ④）",
    ledgerItem: 1882,
  },
];

/** PDCA の4段（段と並びの正本）。items は朝の報告に出す順（原則の鍵か A の段の点検の鍵）・external は正本の外の流れの点検の行（id・段の行の後ろに名だけ並べる）。
 *  short は段の行の名（台帳の題）に入る短い名＝変えると台帳の行が変わる */
export type PdcaStageSpec = { stage: PdcaStage; short: string; ja: string; items: ReadonlyArray<ExamCanonKey>; external: ReadonlyArray<string> };
export const PDCA_STAGES: ReadonlyArray<PdcaStageSpec> = [
  { stage: "P", short: "計画", ja: "計画＝決めと第2の竹内から問題を作り、正解を今の決めに保ち、境目を選ぶ", items: ["problems_from_decisions", "gold_current", "boundary_deep"], external: [] },
  { stage: "D", short: "実行", ja: "実行＝判断に使える回だけ回し、夜の DB の読みを抑える", items: ["usable_only"], external: ["night_db_reads"] },
  { stage: "C", short: "確かめ", ja: "確かめ＝本番の数で見込みを答え合わせし、試験の結果を台帳につなぐ", items: ["purpose_production", "connect_all", "st2_thoughts_scored"], external: [] },
  { stage: "A", short: "当てる", ja: "当てる＝自動の段上げと戻し、型を広げ、外れを問題にする", items: ["auto_stage", "doubt_spread", "misses_to_problems", "st2_misses_back"], external: [] },
];

// ── 事実（check-improve-flow.ts の examThinkingFacts が集める）────────────────────────────────
export type PrincipleSub = { ja: string; value: number | null; n?: number | null; unit: "%" | "件" | "$"; note?: string };
/** 2026-12-25 作業員W2（#1688 の見張り）: 晩の出力が無い・古い数の元の書き手が、今の晩の鎖のどこにいて、最後の晩にどこまで流れたか（check-improve-flow の sourceRawOf が作る）。
 *  12/25 の赤「exam-rag.ts の晩の出力が無い」は、台本を晩の鎖に足した合流（12/25 00:19）が最後の晩の初め（12/24 22:00）より後だった＝その晩の鎖にまだ無かっただけ。
 *  その見分けを人が night-out と係の印と git で調べた（約20分）→ 点検の文そのものが 入っていない／後から足した（次の晩が初回）／鎖が途中で止まった／晩の鎖が流れていない を言う。
 *  inChain＝今の鎖（nightZeroCostSteps）にある・ranLast＝最後の晩にこの書き手の出力がある・laterRan＝鎖でこの後の台本の出力がある・finalRan＝鎖の最後の台本の出力がある・
 *  current＝最後の晩が今の晩（流れている途中かもしれない）・behind＝最後の晩が、もう流れているはずの晩より前（晩の鎖そのものが止まっている） */
export type ChainRaw = { inChain: boolean; ranLast: boolean; laterRan: boolean; finalRan: boolean; lastNight: string | null; current: boolean; behind: boolean };
/** 数の元1つの読み（principle.sources と同じ順）。file＝書いた時刻 at・無ければ missing／night＝晩の鍵・終わりの番号・時刻／db・local＝読めなければ missing／
 *  chain＝書き手の鎖の読み（無い・古い時だけ・読めなければ null＝今までの文のまま） */
export type SourceRaw = { at?: string | null; code?: number | null; night?: string | null; missing?: string | null; chain?: ChainRaw | null };
/** 書き手の鎖の読みを1文に（純）。読めない時は空＝呼ぶ側の今までの文のまま。赤と緑は変えない（訳を細かくするだけ） */
export function chainNoteOf(writer: string, c: ChainRaw | null | undefined): string {
  if (!c) return "";
  const w = (writer.split(/[\\/]/).pop() ?? writer) || writer;
  const n = c.lastNight ? c.lastNight.slice(5) : "？";
  if (!c.inChain) return `（書き手 ${w} は今の晩の費用0の仕事に入っていない）`;
  if (c.behind) return `（最後の晩の出力は ${n}＝それより後の晩の鎖が流れていない → 係と晩の印を先に）`;
  if (c.ranLast) return `（書き手 ${w} は最後の晩 ${n} に流れた＝流れたのに新しくしていない）`;
  if (c.laterRan) return `（書き手 ${w} は今の鎖に入っている・最後の晩 ${n} の鎖はこの後の台本まで流れた＝その晩の鎖にまだ無かった（晩の初めより後に足した）かその晩だけ止めた → 次の晩が初回・次の晩も無ければ落ちている）`;
  if (c.current && !c.finalRan) return `（今の晩 ${n} の鎖が流れている途中＝まだ ${w} まで来ていない）`;
  return `（最後の晩 ${n} の鎖は ${w} まで届かなかった＝途中で止まった・落ちた → 晩の鎖の止まりを先に）`;
}
export type PrincipleFact = {
  /** 主の数（割合は 0〜1）。分母 0 は null */
  value: number | null;
  n?: number | null;
  sources?: SourceRaw[];
  sub?: PrincipleSub[];
  /** 見えた問題と全体（見える範囲） */
  scope?: { seen: number; total: number } | null;
  missing?: string | null;
  /** この点検の直近の出力の数（PDCA の段が止まったかを見る・段の行だけが使う＝点検の行の赤緑は変えない）。無ければ数の元の鮮度だけで見る */
  activity?: { n: number; days: number; ja: string } | null;
};
export type ExamThinkingFacts = Partial<Record<ExamCanonKey, PrincipleFact | null>>;

const H = 3_600_000;
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const pct = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`);
const ID8_RE = /\b[0-9a-f]{8}\b/g;

/** app/lib/metric-map.ts の MIN_N（突き合わせの n がこれ未満は pending）と同じ数。試験が本文の数と比べる（重い import を正本に入れない） */
export const FORECAST_THIN_N = 5;
const JUDGED_VERDICTS = new Set(["in", "below", "above"]);
type ForecastRow = { forecast_verdict: string | null; forecast_gap_note?: string | null; forecast_checks?: ReadonlyArray<{ n?: number | null; value?: number | null; verdict?: string | null; at?: string | null }> | null };
/** W1 の細いの印（scripts/lib/forecast-watch-turns.ts の isThinForecast と同じ＝verdict が NULL で注の頭がこれ・CHECK が 'thin' を許さないため）。合流の後は W1 の関数を引いてよい */
export const FORECAST_THIN_NOTE_HEAD = "細い（n<MIN_N）";
/**
 * 原則1: 見込みのある行を「判定できた／細い／待ち」に分ける（12/24 統括役の頼み・PDCA の C の数）。
 *   判定できた＝forecast_verdict が in・below・above。細い＝突き合わせはしたが最後の n が MIN_N 未満（数が出なかった n なしも含む）か、
 *   W1 の印（forecast_verdict が NULL で forecast_gap_note の頭が FORECAST_THIN_NOTE_HEAD＝#1591 で pending から外した物）。待ち＝それ以外（窓の前・窓の後で幅が無い）。
 *   主の数（線を見る数）は今まで通り 判定できた／全部（統括役が決めた線 20% の数を変えない）。
 *   activity＝直近7日に判定が出た（突き合わせの at が7日以内で verdict が in・below・above）行の数＝段 C が止まったかを見る
 */
export function forecastFact(rows: ReadonlyArray<ForecastRow>, nowMs?: number): PrincipleFact {
  let judged = 0, hits = 0, below = 0, above = 0, thin = 0, thinNoValue = 0, waitBefore = 0, waitAfter = 0, recent = 0;
  for (const r of rows) {
    const checks = Array.isArray(r.forecast_checks) ? r.forecast_checks : [];
    const last = checks.length ? checks[checks.length - 1] : null;
    if (nowMs != null && checks.some((c) => JUDGED_VERDICTS.has(String(c?.verdict ?? "")) && c?.at && Number.isFinite(Date.parse(c.at)) && nowMs - Date.parse(c.at) <= 7 * 24 * H)) recent++;
    const v = String(r.forecast_verdict ?? "");
    if (JUDGED_VERDICTS.has(v)) { judged++; if (v === "in") hits++; else if (v === "below") below++; else above++; continue; }
    const thinMarked = !v && String(r.forecast_gap_note ?? "").startsWith(FORECAST_THIN_NOTE_HEAD);
    if (thinMarked || (last && (Number(last.n) || 0) < FORECAST_THIN_N)) { thin++; if (last && last.value == null) thinNoValue++; continue; }
    if (last) waitAfter++; else waitBefore++;
  }
  return {
    value: ratio(judged, rows.length), n: rows.length,
    sub: [
      { ja: "判定できた", value: judged, n: rows.length, unit: "件", note: `当たり ${hits}・下に外れ ${below}・上に外れ ${above}` },
      { ja: `細い（n が ${FORECAST_THIN_N} 未満）`, value: thin, n: rows.length, unit: "件", note: thinNoValue ? `うち数が出なかった ${thinNoValue}` : undefined },
      { ja: "待ち", value: waitBefore + waitAfter, n: rows.length, unit: "件", note: `窓の前 ${waitBefore}・窓の後 ${waitAfter}` },
    ],
    activity: nowMs != null ? { n: recent, days: 7, ja: "判定が出た行" } : null,
  };
}

/** 問題1つの文から、id を探してよい欄の文（会話の id・時刻・付けた日は外す＝会話の uuid の頭8字を決めと取り違えない） */
export function problemIdText(p: Record<string, unknown>): string {
  const { conv: _c, watch: _w, at: _a, addedAt: _d, id: _i, ...rest } = p;
  void _c; void _w; void _a; void _d; void _i;
  return JSON.stringify(rest).toLowerCase();
}
/** 問題を足した時刻（addedAt）が nowMs から days 日以内か */
const addedWithin = (p: Record<string, unknown>, nowMs: number, days: number) => { const t = Date.parse(String(p.addedAt ?? "")); return Number.isFinite(t) && nowMs - t <= days * 24 * H && t <= nowMs + H; };
/** 原則2: 直近30日の決めの頭8字と spec.json の問題から、問題に id が出てくる決めの割合・欄のある問題・考えの印のある問題。
 *  activity（nowMs がある時）＝直近7日に足した問題のうち、決め（直近30日の id か試す決めの欄）を持つ数＝段 P が止まったかを見る */
export function decisionProblemFact(recentDecisionIds: ReadonlyArray<string>, problems: ReadonlyArray<Record<string, unknown>>, nowMs?: number): PrincipleFact {
  const recent = new Set(recentDecisionIds.map((x) => String(x).slice(0, 8).toLowerCase()));
  const seen = new Set<string>();
  let recentWithDecision = 0;
  for (const p of problems) {
    let has = false;
    for (const m of problemIdText(p).matchAll(ID8_RE)) if (recent.has(m[0])) { seen.add(m[0]); has = true; }
    if (nowMs != null && addedWithin(p, nowMs, 7) && (has || (Array.isArray(p.decisions) && (p.decisions as unknown[]).length > 0))) recentWithDecision++;
  }
  const withField = problems.filter((p) => Array.isArray(p.decisions) && (p.decisions as unknown[]).length > 0).length;
  const withThought = problems.filter((p) => Array.isArray(p.thoughtIds) && (p.thoughtIds as unknown[]).length > 0).length;
  return {
    value: ratio(seen.size, recent.size), n: recent.size,
    sub: [
      { ja: "試す決めの欄のある問題", value: withField, n: problems.length, unit: "件" },
      { ja: "考え（軸・原則）の印のある問題", value: withThought, n: problems.length, unit: "件", note: withThought ? undefined : "#1624 の後" },
    ],
    activity: nowMs != null ? { n: recentWithDecision, days: 7, ja: "決めを持つ問題を足した" } : null,
  };
}

/** 原則3: 退役の見張り（problem-decisions-retired.json）と決めと正解の点検（decision-exam-align.json）から */
export type RetiredWatchJson = { at?: string; counts?: { problems?: number; holding?: number; retiredKb?: number; retiredRead?: number; autoLinks?: number } };
export type AlignJson = { at?: string; decisions?: number; linked?: Record<string, unknown> | unknown[]; field?: { linked?: number } };
/** specTotal＝今の spec.json の問題の数（見張りが見た問題 counts.problems と比べる＝古い spec で数えた 0 を信じない）。退役の行を1本も読めていない回（retiredRead 0）も信じない */
export function retiredFact(w: RetiredWatchJson | null | undefined, a: AlignJson | null | undefined, specTotal?: number | null): PrincipleFact {
  if (!w?.counts) return { value: null, missing: "退役の見張りの記録（problem-decisions-retired.json）が無い・形が違う（#1623 の晩の仕事が動いていない）" };
  if (w.counts.retiredRead === 0) return { value: null, missing: "退役の見張りが設計知見の退役の行を1本も読めていない（鍵・表の読みの失敗）＝0 を信じない" };
  const linked = a?.linked ? (Array.isArray(a.linked) ? a.linked.length : Object.keys(a.linked).length) : null;
  return {
    value: w.counts.holding ?? null, n: w.counts.problems ?? null,
    scope: specTotal ? { seen: w.counts.problems ?? 0, total: specTotal } : null,
    sub: [
      { ja: "退役した決め", value: w.counts.retiredKb ?? null, unit: "件" },
      { ja: "近さのつなぎの退役（作り直しで消える）", value: w.counts.autoLinks ?? null, unit: "件" },
      { ja: "毎晩の点検が見える決め", value: linked, n: a?.decisions ?? null, unit: "件" },
    ],
  };
}

/** 原則4: 試験の土台（exam-foundation.json の rows）から、試験で測るスイッチ（notExam が空）のうち効く問題2問以上の割合と守りの割合 */
export type FoundationJson = { at?: string; rows?: Array<{ sw?: string; effN?: number | null; guardN?: number | null; notExam?: unknown }> };
export function foundationFact(j: FoundationJson | null | undefined): PrincipleFact {
  if (!Array.isArray(j?.rows)) return { value: null, missing: "試験の土台（exam-foundation.json）の rows が無い" };
  const exam = j.rows.filter((r) => !r.notExam);
  const eff2 = exam.filter((r) => (r.effN ?? 0) >= 2);
  const guarded = eff2.filter((r) => (r.guardN ?? 0) >= 1);
  return {
    value: ratio(eff2.length, exam.length), n: exam.length,
    sub: [{ ja: "効く問題2問以上", value: eff2.length, n: exam.length, unit: "件" }, { ja: "そのうち守りのある", value: guarded.length, n: eff2.length, unit: "件" }],
  };
}

/** 原則5: 試験の質の物差し（exam-quality.json の nights）の直近 nights 晩から、判断に使えた回の割合・使えた1回あたりの費用・使えなかった額 */
export type QualityJson = { at?: string; nights?: Record<string, { runs?: number; usableRatio?: number | null; usdAll?: number; wastedUsd?: number }> };
/**
 * 2026-12-24 作業員W2（#1625・統括役「正は llm_usage_logs、照らしは exam_runs」）: spend＝毎時の控え（budget:month_sums）の日の差の試験の分（直近の締まった日）。
 *   あれば「使えた1回あたり」はその額で割る（照らしの回の記録の額も並べる）。無い時は今まで通り回の記録の額（照らし）
 */
export function qualityFact(j: QualityJson | null | undefined, nights = 14, spend?: { examUsd: number; days: number } | null, nowMs?: number): PrincipleFact {
  if (!j?.nights || typeof j.nights !== "object") return { value: null, missing: "試験の質の物差し（exam-quality.json）の nights が無い" };
  const keys = Object.keys(j.nights).sort().slice(-nights);
  // 2026-12-24 19時 W2（#1628 PDCA）: activity＝直近3晩（晩の鍵が JST で nowMs の3日前の日から）の試験の回の数＝段 D が止まったかを見る
  const cut = nowMs != null ? new Date(nowMs + 9 * H - 3 * 24 * H).toISOString().slice(0, 10) : null;
  let runs = 0, usable = 0, usd = 0, wasted = 0, recentRuns = 0;
  for (const k of keys) {
    const q = j.nights[k];
    const r = Number(q?.runs) || 0;
    runs += r;
    if (cut != null && k >= cut) recentRuns += r;
    usable += q?.usableRatio == null ? 0 : Math.round(r * q.usableRatio);
    usd += Number(q?.usdAll) || 0;
    wasted += Number(q?.wastedUsd) || 0;
  }
  return {
    activity: cut != null ? { n: recentRuns, days: 3, ja: "試験の回" } : null,
    value: ratio(usable, runs), n: runs,
    sub: [
      ...(spend
        ? [{ ja: `使えた1回あたりの費用（正: llm_usage_logs の控えの差・試験の ${spend.days}日 $${spend.examUsd.toFixed(2)}）`, value: usable ? Math.round((spend.examUsd / usable) * 100) / 100 : null, unit: "$" as const },
          { ja: "使えた1回あたりの費用（照らし: 回の記録の額）", value: usable ? Math.round((usd / usable) * 100) / 100 : null, unit: "$" as const }]
        : [{ ja: "使えた1回あたりの費用（照らし: 回の記録の額・正の控えの差が読めない）", value: usable ? Math.round((usd / usable) * 100) / 100 : null, unit: "$" as const }]),
      { ja: `使えなかった額（${keys.length}晩）`, value: Math.round(wasted * 100) / 100, unit: "$" as const },
    ],
  };
}

/** 原則6: スイッチのある台帳の行の exam_labels から、試験の結果が付いた割合。
 *  activity（recentLabels がある時・12/24 19時 W2 #1628 PDCA）＝直近7日に回った試験の回の名（exam_runs の label）が exam_labels にある行の数＝段 C が止まったかを見る */
export function ledgerAttachFact(rows: ReadonlyArray<{ exam_labels: string[] | null }>, recentLabels?: ReadonlySet<string> | null): PrincipleFact {
  const withL = rows.filter((r) => Array.isArray(r.exam_labels) && r.exam_labels.length > 0).length;
  const recent = recentLabels ? rows.filter((r) => Array.isArray(r.exam_labels) && r.exam_labels.some((l) => recentLabels.has(l))).length : null;
  return {
    value: ratio(withL, rows.length), n: rows.length, sub: [{ ja: "結果の付いた行", value: withL, n: rows.length, unit: "件" }],
    activity: recent == null ? null : { n: recent, days: 7, ja: "回の結果が付いた台帳の行" },
  };
}

/** A の段: 自動の段上げと戻し（12/24 19時 W2 #1628 PDCA）。ups＝quality_daily の auto_stage_on:*（audit-night-results が段上げ1本ごとに1行）・
 *  downs＝ops_anomalies の rollout_down（rollout-watch が戻し1本ごとに1行）・manual＝人の手の段の変更（rollout_overrides の set_by が自動の2つでない・照らし）・
 *  watchMode＝本番の見張りの形（quality_daily の watch:rollout の detail.mode）。主の数＝activity＝ups＋downs */
/** 毎晩の段上げの判定で断った訳の1行（quality_daily auto_stage_refusals・scripts/audit-night-results.ts --apply が書く・#1640 ③） */
export type RefusalRowLite = { day?: unknown; value?: unknown; n?: unknown; detail?: unknown };
export function refusalSub(rows: ReadonlyArray<RefusalRowLite> | null | undefined): PrincipleSub {
  const ja = "段上げの判定で断った（一番新しい晩）";
  if (rows == null) return { ja, value: null, unit: "件", note: "読めない" };
  const last = [...rows].sort((a, b) => String(b.day ?? "").localeCompare(String(a.day ?? "")))[0];
  if (!last) return { ja, value: null, unit: "件", note: "記録がまだ無い（晩の audit-night-results --apply の1行・#1640 ③）" };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const top = String((last.detail as { top?: unknown } | null | undefined)?.top ?? "").slice(0, 160);
  return { ja: `段上げの判定で断った（${String(last.day ?? "?")} の晩）`, value: num(last.value), n: num(last.n), unit: "件", note: top || undefined };
}
export function autoStageFact(x: { ups: number; downs: number; manual: number | null; watchMode: string | null; days?: number; refusals?: ReadonlyArray<RefusalRowLite> | null }): PrincipleFact {
  const days = x.days ?? 7;
  const n = x.ups + x.downs;
  return {
    value: n, n: null,
    sub: [
      { ja: "自動で段を上げた", value: x.ups, unit: "件" },
      { ja: "本番の見張りが戻した", value: x.downs, unit: "件", note: x.watchMode && x.watchMode !== "on" ? `見張りは ${x.watchMode}＝戻さない` : x.watchMode ? undefined : "見張りの形が読めない" },
      { ja: "人の手の段の変更（照らし）", value: x.manual, unit: "件" },
      // 2026-12-24 作業員W2（#1640 ③）: 段上げ 0 が続く時に、どこで止まっているか（束だけ・効いた問題0 …）を同じ行で見る。渡さない時は今まで通り
      ...(x.refusals !== undefined ? [refusalSub(x.refusals)] : []),
    ],
    activity: { n, days, ja: "自動の段の変更" },
  };
}

/** A の段: 外れから作った問題（12/24 19時 W2 #1628 PDCA）。直近 days 日に足した問題（addedAt）のうち、本物の外れの表（source に「本物の外れ」）か、
 *  第2の竹内の予想の外れ（考えの印 thoughtIds・#1624）から作った数。主の数＝activity */
export function missesToProblemsFact(problems: ReadonlyArray<Record<string, unknown>>, nowMs: number, days = 7): PrincipleFact {
  let added = 0, real = 0, thought = 0, either = 0;
  for (const p of problems) {
    if (!addedWithin(p, nowMs, days)) continue;
    added++;
    const r = String(p.source ?? "").includes("本物の外れ");
    const th = Array.isArray(p.thoughtIds) && (p.thoughtIds as unknown[]).length > 0;
    if (r) real++;
    if (th) thought++;
    if (r || th) either++;
  }
  return {
    value: either, n: added,
    sub: [
      { ja: "本物の外れの表から", value: real, n: added, unit: "件" },
      { ja: "第2の竹内の予想の外れ（考えの印）から", value: thought, n: added, unit: "件", note: thought ? undefined : "#1624 の後" },
    ],
    activity: { n: either, days, ja: "外れから作った問題" },
  };
}

/** C の段: 試験で採点した第2の竹内の考え（12/26 統括役・KB 70417c22・#1882）。お客様の番の考え（場面 work を除く・退役していない）のうち、
 *  直近 days 日に試験の採点（last_scored_at）が入った数＝主の数＝activity。添える数: 問題に結んだ考え・採点が1回でも入った考え・確か（thought-score の thoughtSure） */
export type St2ThoughtRow = { id: string; scenes?: ReadonlyArray<string> | null; hit_n?: number | null; miss_n?: number | null; outside_n?: number | null; last_scored_at?: string | null; retired_by?: string | null };
export function st2ThoughtsScoredFact(thoughts: ReadonlyArray<St2ThoughtRow>, linkedIds: ReadonlySet<string>, nowMs: number, days = 7): PrincipleFact {
  const live = thoughts.filter((t) => !!t && !!t.id && !t.retired_by && !(t.scenes ?? []).includes("work"));
  let scored = 0, ever = 0, sure = 0, linked = 0;
  for (const t of live) {
    if (linkedIds.has(t.id)) linked++;
    const hit = t.hit_n ?? 0, miss = t.miss_n ?? 0, harm = t.outside_n ?? 0;
    if (hit + miss + harm > 0 || t.last_scored_at) ever++;
    const at = t.last_scored_at ? Date.parse(t.last_scored_at) : NaN;
    if (Number.isFinite(at) && nowMs - at <= days * 24 * H && at <= nowMs + H) scored++;
    if (thoughtSure({ hit, miss, harm })) sure++;
  }
  return {
    value: scored, n: live.length,
    sub: [
      { ja: "問題に結んだ考え", value: linked, n: live.length, unit: "件" },
      { ja: "採点が1回でも入った考え", value: ever, n: live.length, unit: "件" },
      { ja: "確かな考え（5回以上・7割・当てすぎ0）", value: sure, n: live.length, unit: "件", note: sure ? undefined : "確かな物だけを本番と試験のブレインへ（#1882 ③）" },
    ],
    activity: { n: scored, days, ja: "試験で採点した考え" },
  };
}

/** A の段: 試験の結果を第2の竹内に戻した数（12/26 統括役・KB 70417c22 ④・#1882）。takeuchi_predictions の試験の印（predicted_by が exam: で始まる）のうち
 *  直近 days 日の行＝主の数＝activity。添える数: そのうち外れ・外れの層が付いた・外れた考えが付いた（次の考えと次の問題の種になる物） */
export type St2ExamPredRow = { predicted_by?: string | null; predicted_at?: string | null; verdict?: string | null; miss_layer?: string | null; miss_thought_id?: string | null };
export function st2MissesBackFact(rows: ReadonlyArray<St2ExamPredRow>, nowMs: number, days = 7): PrincipleFact {
  let back = 0, miss = 0, layer = 0, thought = 0;
  for (const r of rows) {
    if (!r || !String(r.predicted_by ?? "").startsWith("exam:")) continue;
    const at = r.predicted_at ? Date.parse(r.predicted_at) : NaN;
    if (!Number.isFinite(at) || nowMs - at > days * 24 * H || at > nowMs + H) continue;
    back++;
    if (r.verdict === "外れ") miss++;
    if (r.miss_layer) layer++;
    if (r.miss_thought_id) thought++;
  }
  return {
    value: back, n: null,
    sub: [
      { ja: "そのうち外れ", value: miss, n: back, unit: "件" },
      { ja: "外れの層（軸・原則・順番・重点・書き方・材料）が付いた", value: layer, n: back, unit: "件" },
      { ja: "外れた考えが付いた", value: thought, n: back, unit: "件" },
    ],
    activity: { n: back, days, ja: "試験の結果を第2の竹内に戻した" },
  };
}

// ── 判定（純）───────────────────────────────────────────────────────────────
const ageH = (iso: string | null | undefined, nowMs: number) => (iso && Number.isFinite(Date.parse(iso)) ? (nowMs - Date.parse(iso)) / H : null);
/** 数の元1つが止まっているか（止まっていれば訳・動いていれば null） */
export function sourceStale(s: SourceSpec, r: SourceRaw | null | undefined, nowMs: number): string | null {
  if (s.kind === "none") return `まだ無い: ${s.plan}`;
  // 12/25 W2（#1688 の見張り）: file の書き手の鎖の読み（無い・古い時だけ付く）。night は出力が無い時だけ（出力がある晩の古さは鎖の読みでなく晩の鎖そのもの）
  const fileNote = s.kind === "file" ? chainNoteOf(s.writer, r?.chain) : "";
  if (r?.missing) return `${r.missing}${fileNote}`;
  if (s.kind === "db" || s.kind === "local") return null;
  const name = s.kind === "file" ? s.name : `${s.writer} の晩の出力`;
  if (s.kind === "night") {
    if (!r || !r.night) return `${name}が無い${r?.chain ? chainNoteOf(s.writer, r.chain) : "（晩の費用0の仕事に入っていない・まだ流れていない）"}`;
    if (r.code !== 0) return `${s.writer} が晩に落ちた（終わりの番号 ${r.code ?? "？"}・${r.night.slice(5)} の晩）`;
  }
  const h = ageH(r?.at, nowMs);
  if (h == null) return `${name}に書いた時刻が無い${fileNote}`;
  if (h > s.staleHours) return `${name}は ${Math.round(h)}時間前（線 ${s.staleHours}時間）${fileNote}`;
  return null;
}
const unitText = (p: CheckSpec, v: number | null) => (v == null ? "—" : p.check.unit === "%" ? pct(v) : `${v}件`);
const subText = (xs: ReadonlyArray<PrincipleSub> | undefined) =>
  (xs ?? []).map((x) => `・${x.ja} ${x.value == null ? "—" : x.unit === "%" ? pct(x.value) : x.unit === "$" ? `$${x.value}` : x.n != null ? `${x.value}/${x.n}` : `${x.value}`}${x.note ? `（${x.note}）` : ""}`).join("");
const activityText = (a: PrincipleFact["activity"]) => (a ? `・直近${a.days}日の${a.ja} ${a.n}${a.n === 0 ? "（止まっている）" : ""}` : "");

/** 判定（点検の行の state と why）＋ stopped（PDCA の段の行が使う: 点検が動いていない＝数の元が無い・止まった・数が出ない・直近の出力が0）。
 *  stopped は点検の行の赤緑を変えない（線を切った赤とは別の数）。activity の無い点検は数の元の鮮度だけで見る */
export type PrincipleVerdict = { state: FlowState; why: string; stopped?: boolean };
/** 1つの原則（か A の段の点検）の判定。事実が無い（集めていない・読めない）は ？、数の元が無い・止まった・見える範囲が狭い・線を切った は赤 */
export function principleVerdict(p: CheckSpec, fact: PrincipleFact | null | undefined, nowMs: number): PrincipleVerdict {
  const none = p.sources.find((s): s is Extract<SourceSpec, { kind: "none" }> => s.kind === "none");
  if (none) return { state: "bad", why: `点検の元がまだ無い＝この原則は見られていない: ${none.plan}`, stopped: true };
  if (fact === undefined) return { state: "unknown", why: "この原則の事実を集めていない（check-improve-flow の examThinkingFacts）" };
  if (fact === null) return { state: "unknown", why: "数の元を読めなかった" };
  if (fact.missing) return { state: "bad", why: fact.missing, stopped: true };
  const lineT = p.check.unit === "%" ? pct(p.check.line) : `${p.check.line}件`;
  const goalT = p.check.goal != null && p.check.goal !== p.check.line ? `・目標 ${p.check.unit === "%" ? pct(p.check.goal) : `${p.check.goal}件`}` : "";
  const nT = fact.n != null && p.check.unit === "%" ? `（分母 ${fact.n}）` : "";
  const actT = activityText(fact.activity);
  const valueWhy = fact.value == null ? null : `${unitText(p, fact.value)}${nT}・線 ${p.check.dir === "up" ? "≧" : "≦"}${lineT}${goalT}・12/24 の今 ${p.check.now.text}${subText(fact.sub)}${actT}`;
  // 数の元が止まっている時は、出た数も添える（止まった元の上の数＝信じない・直すのは元の方が先）
  const stale = p.sources.map((s, i) => sourceStale(s, fact.sources?.[i], nowMs)).filter((x): x is string => !!x);
  if (stale.length) return { state: "bad", why: `数の元が止まっている: ${stale.join("・")}（作ったまま止まる形・KB b8320f9a）${valueWhy ? `｜止まった元の上の数: ${valueWhy}` : ""}`, stopped: true };
  if (fact.value == null || valueWhy == null) return { state: "unknown", why: `数が出なかった（分母 0）${subText(fact.sub)}${actT}`, stopped: true };
  const stopped = fact.activity ? { stopped: fact.activity.n === 0 } : {};
  if (p.scopeMin != null && fact.scope && fact.scope.total > 0 && fact.scope.seen / fact.scope.total < p.scopeMin) {
    return { state: "bad", why: `見える範囲が狭い: 問題 ${fact.scope.seen}/${fact.scope.total}（${Math.round(p.scopeMin * 100)}% 未満の中の ${unitText(p, fact.value)} は信じない）${actT}`, ...stopped };
  }
  const ok = p.check.dir === "up" ? fact.value >= p.check.line : fact.value <= p.check.line;
  return { state: ok ? "ok" : "bad", why: valueWhy, ...stopped };
}

const CIRCLED = ["", "①", "②", "③", "④", "⑤", "⑥", "⑦"];
export const examThinkingFlowId = (p: ExamPrinciple) => `exam_thinking_${p.no}_${p.key}`;
export const examPdcaCheckFlowId = (c: ExamPdcaCheck) => `exam_pdca_${c.key}`;
export const examPdcaStageFlowId = (s: PdcaStage) => `exam_pdca_${s}`;
const sourcesText = (p: CheckSpec) => p.sources.map((s) => (s.kind === "file" ? s.name : s.kind === "night" ? `${s.writer} の晩` : s.kind === "db" ? s.table : s.kind === "local" ? s.path : "（まだ無い）")).join("・");
const lineText = (p: CheckSpec) => `${p.check.dir === "up" ? "≧" : "≦"}${p.check.unit === "%" ? pct(p.check.line) : `${p.check.line}件`}`;
/** 段の行の why に並べる短い名（行の名の「（」の前・頭の「試験の考え方 」「試験の PDCA A 」を外す） */
export const flowShortName = (label: string) => label.replace(/^試験の考え方 /, "").replace(/^試験の PDCA [PDCA] /, "").split("（")[0].trim();

/** 段の行の判定（純・judgeFlow の2回目）。点検ごとに 動く（判定が出て stopped でない）／止まった（stopped）／？（読めない・行が無い）に分け、
 *  1つでも動けば緑・動く物が無く ？ が残れば ？・全部止まった時だけ赤（＝段が止まった）。点検の行の線の赤とは別の数（同じ数を2回赤にしない） */
export function pdcaStageVerdict(s: Pick<PdcaStageSpec, "stage" | "ja">, ids: ReadonlyArray<string>, rs: ReadonlyArray<Pick<FlowResult, "id" | "label" | "state" | "stopped"> | undefined>): { state: FlowState; why: string } {
  if (!ids.length) return { state: "unknown", why: "段に点検が無い（PDCA_STAGES の items と external が空）" };
  const parts = ids.map((id, i) => {
    const r = rs[i];
    const kind = !r ? "none" : r.stopped === true ? "stopped" : r.state === "unknown" ? "unknown" : "moving";
    const word = kind === "none" ? "行が無い" : kind === "stopped" ? "止まった" : kind === "unknown" ? "？" : r!.state === "ok" ? "動く・緑" : "動く・赤";
    return { kind, text: `${r ? flowShortName(r.label) : id} ${word}` };
  });
  const moving = parts.filter((x) => x.kind === "moving").length;
  const list = parts.map((x) => x.text).join("・");
  if (moving) return { state: "ok", why: `動いている点検 ${moving}/${ids.length}（${list}）` };
  if (parts.some((x) => x.kind === "unknown" || x.kind === "none")) return { state: "unknown", why: `動いていると確かめられた点検が無いが、読めない点検がある（${list}）` };
  return { state: "bad", why: `段の点検が全部止まっている（${list}）＝${s.ja}が回っていない（KB d746ec63）` };
}

/**
 * 流れの点検の行（IMPROVE_FLOW_BOTTLENECKS に足す）。12/24 19時 W2（#1628・KB d746ec63）から PDCA の4段の順:
 *   段ごとに 段の行（exam_pdca_P〜A・judgeFlow の2回目に点検の行から決める）→ その段の点検の行（原則か A の段の点検・PDCA_STAGES の items の順）。
 *   external（正本の外の行・D の night_db_reads）は段の行の members に入れるだけ（行は元の場所のまま）。sameAs のある原則は行に deferTo を付け
 *   （sameAs の行が正本にあれば結果に出さない）、段は sameAs の行を見る（無ければ原則の行）。任せた時は原則の数（sub）を段の行の why に添える。
 * 行の名は名だけ（数を入れない＝台帳の題が毎回同じ）。原則の行の id と名は 12/24 の7行のまま（台帳の行を変えない）
 */
export function examThinkingFlowRows(
  principles: ReadonlyArray<ExamPrinciple> = EXAM_THINKING_PRINCIPLES,
  o: { checks?: ReadonlyArray<ExamPdcaCheck>; stages?: ReadonlyArray<PdcaStageSpec> } = {},
): FlowRow[] {
  const checks = o.checks ?? EXAM_PDCA_CHECKS;
  const stages = o.stages ?? PDCA_STAGES;
  const principleRow = (p: ExamPrinciple): FlowRow => ({
    id: examThinkingFlowId(p),
    label: `試験の考え方 ${CIRCLED[p.no]} ${p.title}`,
    must: `${p.check.ja}が線（${lineText(p)}）を保ち、数の元（${sourcesText(p)}）が止まっていない（KB e6d3fb79・fb274b38）`,
    owner: p.owner,
    next: `${p.next}（中身の作業: ${p.parts.join("・")}）`,
    kb: ["e6d3fb79", "fb274b38", ...p.check.now.kb.filter((k) => k !== "fb274b38")],
    judge: (f: FlowFacts) => principleVerdict(p, f.examThinking?.[p.key], f.nowMs),
  });
  const checkRow = (c: ExamPdcaCheck, stage: PdcaStage): FlowRow => ({
    id: examPdcaCheckFlowId(c),
    label: `試験の PDCA ${stage} ${c.title}`,
    must: `${c.check.ja}が線（${lineText(c)}）を保ち、数の元（${sourcesText(c)}）が止まっていない（KB d746ec63）`,
    owner: c.owner,
    next: `${c.next}（中身の作業: ${c.parts.join("・")}）`,
    kb: ["d746ec63", "e6d3fb79", "fb274b38", ...c.check.now.kb.filter((k) => !["d746ec63", "e6d3fb79", "fb274b38"].includes(k))],
    judge: (f: FlowFacts) => principleVerdict(c, f.examThinking?.[c.key], f.nowMs),
    ...(c.ledgerItem != null ? { ledgerItem: c.ledgerItem } : {}),
  });
  const out: FlowRow[] = [];
  for (const s of stages) {
    const rows: FlowRow[] = [];
    const members: string[] = [];
    // sameAs の原則: 段は sameAs の行を先に見て、無ければ原則の行（alt）。任せた時は原則の数を why に添える
    const alt = new Map<string, { id: string; p: ExamPrinciple }>();
    for (const k of s.items) {
      const p = principles.find((x) => x.key === k);
      const c = p ? undefined : checks.find((x) => x.key === k);
      const r = p ? principleRow(p) : c ? checkRow(c, s.stage) : null;
      if (!r) continue; // 鍵が正本に無い（canonProblems が止める）
      if (p?.sameAs) { rows.push({ ...r, deferTo: p.sameAs }); members.push(p.sameAs); alt.set(p.sameAs, { id: r.id, p }); continue; }
      rows.push(r); members.push(r.id);
    }
    members.push(...s.external);
    const judgeStage = (get: (id: string) => FlowResult | undefined, f: FlowFacts) => {
      const v = pdcaStageVerdict(s, members, members.map((id) => get(id) ?? (alt.has(id) ? get(alt.get(id)!.id) : undefined)));
      const deferred = [...alt.entries()].filter(([id]) => get(id)).map(([id, a]) => {
        const nums = subText(f.examThinking?.[a.p.key]?.sub).replace(/^・/, "");
        return `${CIRCLED[a.p.no]} は ${id} の行で判定（同じ数を2回赤にしない）${nums ? `：${nums}` : ""}`;
      });
      return deferred.length ? { ...v, why: `${v.why}｜${deferred.join("｜")}` } : v;
    };
    out.push({
      id: examPdcaStageFlowId(s.stage),
      label: `試験の PDCA ${s.stage}（${s.short}）の段が止まっていない`,
      must: `${s.ja}。段の点検（${members.length}つ）のうち1つは、数の元が動き、直近の出力がある（全部止まったら赤・点検の行の線の赤とは別の数＝同じ数を2回赤にしない・竹内さんの決め KB d746ec63「試験のところもちゃんと PDC でちゃんとできるように」）`,
      owner: "統括役",
      next: `止まった点検の行の次の一手から埋める（この段の点検: ${members.join("・")}）。段の割り当ては scripts/lib/exam-thinking-canon.ts の PDCA_STAGES`,
      kb: ["d746ec63", "e6d3fb79", "fb274b38"],
      members,
      judge: () => ({ state: "unknown", why: "段の行は点検の行の判定から決める（judgeFlow の2回目）" }),
      judgeMembers: judgeStage,
    }, ...rows);
  }
  return out;
}

/** 正本の自己点検（壊した正本を止める）: 7つ・番号の順・鍵の重なり・線と今・数の元・書き手。night と file の書き手は nightScripts（晩の費用0の仕事の台本）に入っていること。
 *  12/24 19時 W2（#1628 PDCA）: A の段の点検（checks）も同じ形で見て、PDCA の段（stages）は P・D・C・A の順・原則と点検はどれか1つの段にちょうど1回・
 *  段に点検が1つ以上・external は空でない id・sameAs は自分の行の id でない、を見る（external の id が流れの点検に実在するかは試験が見る＝ここは循環の import をしない） */
export function canonProblems(
  principles: ReadonlyArray<ExamPrinciple>,
  nightScripts: ReadonlySet<string>,
  o: { checks?: ReadonlyArray<ExamPdcaCheck>; stages?: ReadonlyArray<PdcaStageSpec> } = {},
): string[] {
  const checks = o.checks ?? EXAM_PDCA_CHECKS;
  const stages = o.stages ?? PDCA_STAGES;
  const out: string[] = [];
  if (principles.length !== 7) out.push(`原則は7つ（今 ${principles.length}）`);
  principles.forEach((p, i) => { if (p.no !== i + 1) out.push(`原則の番号の順が違う（${i + 1}番目が ${p.no}）`); });
  if (new Set([...principles.map((p) => p.key), ...checks.map((c) => c.key)]).size !== principles.length + checks.length) out.push("原則と点検の鍵が重なる");
  const one = (tag: string, p: CheckSpec & Pick<ExamPrinciple, "title" | "parts" | "next">) => {
    if (!p.title.trim() || /\d\s*(?:%|％|件|本|問|\/)/.test(p.title)) out.push(`${tag}: 名が空か数を含む（台帳の題が毎回変わる）`);
    if (!p.sources.length) out.push(`${tag}: 数の元が無い`);
    if (!Number.isFinite(p.check.line)) out.push(`${tag}: 線が無い`);
    if (p.check.unit === "%" && (p.check.line < 0 || p.check.line > 1)) out.push(`${tag}: 割合の線は 0〜1`);
    if (!p.check.now.text.trim() || !p.check.now.kb.length || p.check.now.kb.some((k) => !/^[0-9a-f]{8}$/.test(k))) out.push(`${tag}: 12/24 の今と数えた KB（頭8字）が要る`);
    if (!p.parts.length || !p.next.trim()) out.push(`${tag}: 中身の作業と次の一手が要る`);
    for (const s of p.sources) {
      if ((s.kind === "file" || s.kind === "night") && !nightScripts.has(s.writer)) out.push(`${tag}: 書き手 ${s.writer} が晩の費用0の仕事に無い（作ったまま止まる）`);
      if ((s.kind === "file" || s.kind === "night") && !(s.staleHours > 0)) out.push(`${tag}: ${s.kind === "file" ? s.name : s.writer} の鮮度の線が無い`);
    }
  };
  for (const p of principles) {
    one(`原則${p.no}`, p);
    if (p.sameAs != null && (!p.sameAs.trim() || p.sameAs === examThinkingFlowId(p))) out.push(`原則${p.no}: sameAs は別の流れの点検の行の id`);
  }
  for (const c of checks) one(`点検 ${c.key}`, c);
  // PDCA の段
  const order: PdcaStage[] = ["P", "D", "C", "A"];
  if (stages.map((s) => s.stage).join("") !== order.join("")) out.push(`PDCA の段は P・D・C・A の順（今 ${stages.map((s) => s.stage).join("・")}）`);
  const placed = new Map<string, number>();
  for (const s of stages) {
    if (!s.short.trim() || /\d/.test(s.short) || !s.ja.trim()) out.push(`段 ${s.stage}: 短い名と中身が要る（短い名に数を入れない）`);
    if (!s.items.length && !s.external.length) out.push(`段 ${s.stage}: 点検が無い`);
    for (const k of s.items) placed.set(k, (placed.get(k) ?? 0) + 1);
    for (const e of s.external) if (!/^[a-z0-9_]+$/.test(e)) out.push(`段 ${s.stage}: 正本の外の行の id が形でない（${e}）`);
  }
  for (const k of [...principles.map((p) => p.key), ...checks.map((c) => c.key)]) {
    const n = placed.get(k) ?? 0;
    if (n !== 1) out.push(`${k}: PDCA の段にちょうど1回（今 ${n}回）`);
  }
  for (const k of placed.keys()) if (!principles.some((p) => p.key === k) && !checks.some((c) => c.key === k)) out.push(`段の鍵 ${k} が正本に無い`);
  return out;
}
