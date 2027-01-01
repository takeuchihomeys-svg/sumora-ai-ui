// scripts/lib/pattern-book.ts — 型の帳面（正本1つ・純関数だけ・LLM 0・DB 0）
//
// 2026-12-28 統括役（#1601・柱8・KB c172733e・ad2e9dd9・aa81cdeb・fb274b38 の原則7・e6d3fb79）:
//   竹内さんの言葉（そのまま）:
//     12/24「見つかった事を応用し、そこで見つかった事もまた応用する繰り返し」
//     12/26 18時台「ちゃんと抜けやボトルネックになる部分が見つかればそこ改善するようにちゃんと記憶する土台もしっかり整える」
//     12/28 1時台「このような部分の強化や質上げていくために他にも見つかれば強化していくようにする」
//   見つけた漏れを「型」として1型1行に置く。型ごとに、当てた分野と、その分野でその型を数える今ある物差し
//   （quality_daily の実名・関所の試験のファイル）を持つ。新しい数え方は作らない（今ある物差しを使い回す）。
//   試験の考え方の正本の原則7（exam-thinking-canon の doubt_spread）の数＝当てた（型・分野）の組のうち、
//   物差しが7日のうちに書かれた（試験はファイルがある）組の数。流れの点検（check-improve-flow の examThinkingFacts）が毎朝読む。
//
// 理解の書面（4点・絶対ルール 8）:
//   ① 形＝繰り返し。1件を深く（なぜ3段）→型にする→全部の分野で数える→直す→ほかの分野に当てる→当てた先で見つけた物をまた型にする。
//      「当てた先で見つけた型」は from に親の型を持つ（応用の繰り返しの鎖）。
//   ② 前提。入口＝見つけた人（統括役・作業員）が型の行を足し、分野を足す。出口＝毎朝の流れの点検の原則7 の行。
//      例外: 7日書かれていない物差しの分野は数えない（作ったまま止まる T1 を自分で数えない）。
//      DB が読めない時は null（見せかけの0 T3 を出さない）。当てた分野がまだ無い型も行に残す（次に当てる分野だけを持つ）。
//   ③ 入れ物。型→分野→物差しの表を、原則の事実（PrincipleFact）の 主の数・内訳・見える範囲・直近の動き で表せる。
//      台帳の行（found_gap）とのつなぎ・分野ごとの再発の線と赤・同じ型が3回で土台を作る行を柱へ（c172733e ③④）は、次の切れ目（#1601 ②）。
//   ④ 言い直し（私の要約）: 見つけた型は1件で終わらせず、ほかの分野にも当てて数える。当てた先で見つかった物もまた型にして当てていく。
//      その当てた数と、当てた先の数が増えていないかを毎朝見る。
//
// 型を足す時: ここに1行（なぜ3段・なぜ今まで見つからなかったか・当てた分野か次に当てる分野）と、
//   分野は app/lib/ledger-area-dict.ts の正式の名前で書く。試験 scripts/lib/__tests__/pattern-book.test.ts の自己点検が形を止める。

import type { PrincipleFact, PrincipleSub } from "./exam-thinking-canon";
import { isPillarTitle, closedAtOf, type PillarLedgerRow } from "./pillar-intake"; // 2026-12-28 統括役（#1601 ②）: 見つけた穴の閉じの門（柱の行・閉じた時刻の正本）

export type PatternHow =
  /** quality_daily の今ある物差し。writer＝その物差しを書く台本（T8: 書き手の鎖が無い物差しを当てない）。scope の既定は all。dir＝良くなる向き。ratio＝value/n で比べる（数が分母と一緒に動く物） */
  | { kind: "metric"; metric: string; writer: string; scope?: string; dir: "up" | "down"; ratio?: boolean }
  /** 関所の試験・構造の試験（main への push ごとに流れる）。ファイルがあれば当てた扱い */
  | { kind: "test"; path: string };

export type PatternDomain = {
  /** 分野（app/lib/ledger-area-dict.ts の正式の名前） */
  area: string;
  how: PatternHow;
  /** この分野で何を数えるか（1行） */
  ja: string;
  /** この分野に当てた日（物差しの最初の日・試験を入れた日・JST の YYYY-MM-DD） */
  since: string;
};

export type PatternNext = { area: string; ja: string; item?: number };

export type PatternEntry = {
  /** 型の鍵（T1〜） */
  key: string;
  /** 型の名（数を入れない） */
  title: string;
  /** 見分け方（費用0の数え方） */
  sign: string;
  /** なぜ（3段・各段に事実） */
  why: readonly [string, string, string];
  /** なぜ今まで見つからなかったか（見張りの穴） */
  missedWhy: string;
  /** 見つけた所（最初の1件） */
  found: string;
  /** 見つけた日（JST の YYYY-MM-DD） */
  foundAt: string;
  /** どの型を当てていて見つかったか（応用の繰り返し） */
  from?: string;
  /** 設計知見の id8 */
  kb: readonly string[];
  /** 直す・防ぐ台帳の行 */
  items: readonly number[];
  /** この型を防ぐ土台（足した物・足す物） */
  guard: string;
  /** 当てた分野（その分野で数える物差し） */
  domains: readonly PatternDomain[];
  /** 次に当てる分野 */
  next: readonly PatternNext[];
};

export const PATTERN_BOOK: readonly PatternEntry[] = [
  {
    key: "T1", title: "作ったまま止まる（読み手・閉じる手順が無い）",
    sign: "作った物を、どの点検の一覧（段の名簿・台帳の built_off・流れの点検の行・朝の自己改善の行）も回っていない／最後に動いた日から日が経つ",
    why: [
      "①env だけのスイッチ 1,055本のうち本番で off のまま 159本・試験の治療 約57本が係の env で on になっていなかった（12/24 の数え）",
      "②on にするのは『統括役の決め』待ちで作られたが、待ちが台帳の行にならなかった",
      "③作業員の入れ替え（12/17 に4人→2人）とセッションの圧縮で、待ちを覚えている所が無くなった",
    ],
    missedWhy: "部品の一覧を回る見張りが無く、作った人の記憶が頼りだった（指摘の点検の left_off は台帳の built_off しか見ない）",
    found: "試験の中の治療・写し・env だけのスイッチ・AIX の意味の辞書（10/23 の1回きり）", foundAt: "2026-12-24",
    kb: ["4d5fc56f", "fb274b38"], items: [1601, 1629, 2162],
    guard: "流れの点検の行（作ったまま止まる形・KB b8320f9a）と毎朝の整理の点検 tidy:*（柱9 #1886）・点検が作った台帳の行を同じ点検が閉じる手（#2162）",
    domains: [
      { area: "改善の流れ", how: { kind: "metric", metric: "tidy:ledger_built_off_open", writer: "scripts/audit-db-tidy.ts", dir: "down" }, ja: "台帳の作ったまま off で閉じていない行", since: "2026-12-26" },
      { area: "物差し", how: { kind: "metric", metric: "tidy:metric_stale7", writer: "scripts/audit-db-tidy.ts", dir: "down" }, ja: "7日書かれていない物差しの名前", since: "2026-12-26" },
      { area: "DB", how: { kind: "metric", metric: "tidy:worklog_open14", writer: "scripts/audit-db-tidy.ts", dir: "down" }, ja: "途中経過の14日放っておかれた作業", since: "2026-12-26" },
      { area: "ブレイン", how: { kind: "metric", metric: "core:decision_built_off", writer: "scripts/self-improve.ts", dir: "down" }, ja: "竹内さんの決めを作ったまま止めている数（決めの数えが毎朝書く）", since: "2026-12-08" },
      // 2026-12-31 統括役（#2162・#1601 の当てる繰り返し）: 毎朝の点検（ブレインの健康・地図の穴・土台・連携・数え方）は台帳の行を作るだけで閉じる手が無く、
      //   今朝なら作らない行が開いたまま残っていた（12/31 に5つの作り手で 158本・閉じる手を足した＝1/1 の朝から閉じる見込み 88）
      { area: "DB", how: { kind: "metric", metric: "tidy:ledger_found_gap_open", writer: "scripts/audit-db-tidy.ts", dir: "down" }, ja: "台帳の自動で見つけた穴の開いた行（点検が作り、今朝の点検なら作らない行を同じ点検が閉じる）", since: "2026-12-31" },
    ],
    next: [
      { area: "AIX", ja: "AIX の意味の辞書が学び直されているか（10/23 の1回きりだった）", item: 1629 },
      { area: "試験", ja: "試験の治療のスイッチが係の env で on か（作ったまま off の数）" },
    ],
  },
  {
    key: "T2", title: "決めの写しに元の決めの印が無い",
    sign: "決めを写した物（試験の問題・スイッチ・手順書）に、元の決めの id（設計知見の id8）が無い",
    why: [
      "①試験の問題の正解が今の決めと合っているか確かめられなかった（決めの印のある問題 10%・on のスイッチ 24%）",
      "②写す時に元の決めの id を残す欄が無かった（問題集の decisions 欄は後から足した）",
      "③決めが退役・上書きされても、写しの側は気づけない（T4 につながる）",
    ],
    missedWhy: "写しの側だけを見る点検（正解の文・スイッチの on と off）しか無く、元の決めとのつなぎを数えていなかった",
    found: "試験の問題（決めの印 10%）", foundAt: "2026-12-24",
    kb: ["fb274b38"], items: [1604],
    guard: "試験の問題の decisions 欄（tidy:exam_gold_linked_share で毎朝数える）",
    domains: [
      { area: "試験", how: { kind: "metric", metric: "tidy:exam_gold_linked_share", writer: "scripts/audit-db-tidy.ts", dir: "up" }, ja: "試す決めの欄を持つ問題の割合", since: "2026-12-26" },
    ],
    next: [
      { area: "ブレイン", ja: "on のスイッチの決めの印（12/24 は 24%）を毎朝数える", item: 1604 },
    ],
  },
  {
    key: "T3", title: "見せかけの0（動いているか・見える範囲を確かめずに 0 を信じる）",
    sign: "0 や緑の数に、分母・見える範囲・書いた時刻が付いていない／書き手が動いていない",
    why: [
      "①決めと正解の点検は 1553 のうち 3 しか見えていないのに『0件』だった",
      "②数える側が、見えなかった物を 0 と同じ形で返した（分母も範囲も出さない）",
      "③0 は直さなくてよい印に見えるので、誰も中を見に行かない",
    ],
    missedWhy: "点検の数に分母・範囲・鮮度を付ける決まりが無かった（見張りの0を信じる前に動いているか確かめる・KB 9e0ef8e5）",
    found: "試験の決めと正解の点検（見える決め 3/1553）", foundAt: "2026-12-24",
    kb: ["fb274b38", "9e0ef8e5"], items: [1601],
    guard: "原則の判定は見える範囲が狭い 0 を信じない（exam-thinking-canon の scopeMin）・流れの点検の動いているかの行",
    domains: [
      { area: "改善の流れ", how: { kind: "metric", metric: "core:no_denominator", writer: "scripts/self-improve.ts", dir: "down" }, ja: "連携の地図で分母の無い行（数が出ないのに穴0に見える）", since: "2026-11-22" },
      { area: "物差し", how: { kind: "metric", metric: "core:count_unverified", writer: "scripts/self-improve.ts", dir: "down" }, ja: "数え方を実物で照らしていない数え", since: "2026-11-22" },
    ],
    next: [
      { area: "指摘", ja: "指摘の点検の13型のうち、探す中身の無い9型（いつも穴0）", item: 1601 },
    ],
  },
  {
    key: "T4", title: "元の決めが退役しても動いている",
    sign: "退役した決め（is_current が false）の id を、試験の正解・on のスイッチ・コードの注や文字列が指している",
    why: [
      "①on のスイッチ3本と、コードの42行（決め17本・24ファイル）が退役した決めを指していた",
      "②退役の手順（kb-retire）は設計知見の行だけを変え、写し（試験・スイッチ・コード）を見ない",
      "③写しに元の決めの印が無い所（T2）は、指していることさえ分からない",
    ],
    missedWhy: "退役の時に写しを探す見張りが無かった（試験の正解だけ 12/26 から tidy:exam_gold_retired で数え始めた）",
    found: "動きが逆の VIEWING_ADD_SENT_DIRECT（off に下げた）", foundAt: "2026-12-24", from: "T2",
    kb: ["fb274b38"], items: [1601],
    guard: "退役の見張り（試験の正解の見直し待ち）",
    domains: [
      { area: "試験", how: { kind: "metric", metric: "tidy:exam_gold_retired", writer: "scripts/audit-db-tidy.ts", dir: "down" }, ja: "退役した決めを持つ問題（見直し待ち）", since: "2026-12-26" },
    ],
    next: [
      { area: "ブレイン", ja: "on のスイッチの決めの印が退役した決めを指していないか" },
      { area: "改善の流れ", ja: "コードの注・文字列が退役した決めを指していないか（12/24 に 24ファイル 42行）" },
    ],
  },
  {
    key: "T5", title: "物差しの数え方が割れる",
    sign: "同じ量（費用・一致・届き）を、別々の台本が別の数え方で出している",
    why: [
      "①試験の費用が3通り（試験の回の記録・llm_usage_logs・毎時の控え）で出ていた",
      "②数える台本を足す時に、今ある数え方を探さずに作った",
      "③どれが正か決まっていないので、食い違っても誰も直さない",
    ],
    missedWhy: "物差しの正本（どの数が正か）を決める所が無かった",
    found: "試験の費用の3つの数え方（#1625）", foundAt: "2026-12-24",
    kb: ["fb274b38"], items: [1625, 1970],
    guard: "正は llm_usage_logs・試験の回の記録は照らし（#1625）／28日の一致は今の判定から数え、日ごとの行の足し算は差だけ見る（#1970）",
    domains: [
      // 2026-12-28 統括役（#1970）: 28日の一致が日ごとの古い行の足し算で 72.5%・今の判定では 68.5%（判定し直しと書き手の直しが入らない）
      { area: "返信", how: { kind: "metric", metric: "reply_match_28d:snapshot_gap", writer: "scripts/self-improve.ts", scope: "takeuchi", dir: "down" }, ja: "28日の一致の今の判定と日ごとの行の足し算の差（pt）", since: "2026-12-28" },
    ],
    next: [
      { area: "費用", ja: "試験の費用の3つの数え方の差を毎朝数える", item: 1625 },
      { area: "返信", ja: "返信の一致の数え方（reply_match と owner_model の文）の差" },
    ],
  },
  {
    key: "T6", title: "文字列を通して書いた正規表現の \\ 抜け",
    sign: "正規表現の字面に \\ の抜けた形（[s＋全角記号]・[記号＋s]・d+・p{..}・後退の字）がある",
    why: [
      "①了承・お礼だけの見分け（greeting.ts）の網が空白・改行・絵文字を落とさず、英字の s・p 等を落としていた（30日 690番で16番ずれ）",
      "②node -e やテンプレート文字列など JS の文字列を通してコードを書くと、未知のエスケープは字だけになり \\b は後退の字になる",
      "③正規表現として文法は正しいので tsc も試験も通り、否定の確かめは何を入れても通っていた",
    ],
    missedWhy: "正規表現の中身を読む見張りが無かった（tsc は文法だけ・関所の試験は名簿と印だけ）",
    found: "了承・お礼だけの見分け（greeting.ts の GREETING_SKIP_ACK_DAILY）", foundAt: "2026-12-24",
    kb: ["e4c1bcd0"], items: [],
    guard: "関所の試験 regex-lost-backslash（main への push ごと・gate-tests.yml の5本目）",
    domains: [
      { area: "改善の流れ", how: { kind: "test", path: "app/lib/__tests__/regex-lost-backslash.test.ts" }, ja: "コード全体（app・scripts・chrome-extension・components）の正規表現の字面", since: "2026-12-24" },
    ],
    next: [
      { area: "試験", ja: "試験の確かめ（否定の確かめ）が失敗できる形か（何を入れても通る確かめ）" },
    ],
  },
  {
    key: "T7", title: "見張りが見張る相手と同じ所に頼る",
    sign: "見張りが、見張る相手と同じ PC・DB の鍵・セッションで動くので、そこが壊れると見張りごと止まる",
    why: [
      "①12/14〜12/21 に .env.local の鍵が消えて8日、毎朝の数えが止まった（5b608bf0）",
      "②毎朝の点検も同じ .env.local の鍵で DB を読んでいた",
      "③止まったことを知らせる側も同じ所にいたので、誰にも届かなかった（12/21〜23 はセッションの止まり）",
    ],
    missedWhy: "見張りの外からの見張り（別の所で動く確かめ）が無かった",
    found: ".env.local の鍵が消えた8日（12/14〜12/21）", foundAt: "2026-12-24",
    kb: ["5b608bf0"], items: [1630],
    guard: "外からの見張り（#1630）",
    domains: [],
    next: [
      { area: "改善の流れ", ja: "外からの見張り（本番の cron の側で毎朝の点検が書かれたかを見る）", item: 1630 },
    ],
  },
  {
    key: "T8", title: "流れの点検が読む物差しに書き手の鎖が無い",
    sign: "流れの点検（check-improve-flow）が読む物差しの頭に、朝・晩の鎖（NIGHT_JOBS・朝の鎖・cron）の書き手がいない（手で1回書いただけ）",
    why: [
      "①毎朝の土台の物差し backdata:* は 12/26 に手で書いた1回だけで、どの鎖にも書き手が無かった",
      "②作った人が手で流して数を見て、鎖に入れる手が抜けた",
      "③流れの点検は書かれた数の線だけを見て、書き手が鎖にいるかは見なかった",
    ],
    missedWhy: "物差しの頭ごとに書き手を鎖から引く構造の試験が無かった",
    found: "作業員W2 #1957 ⑥ (a)（backdata:* の書き手）", foundAt: "2026-12-28", from: "T1",
    kb: ["aa81cdeb"], items: [1960],
    guard: "構造の試験 flow-read-writers（流れの点検が読む頭の書き手が鎖にいるか・#1960 A1）",
    domains: [
      { area: "物差し", how: { kind: "test", path: "scripts/lib/__tests__/flow-read-writers.test.ts" }, ja: "流れの点検が読む物差しの頭ごとの書き手", since: "2026-12-28" },
    ],
    next: [
      { area: "試験", ja: "晩の出力を読む行（数の元 night）の書き手が今の晩の鎖にいるか" },
    ],
  },
  {
    key: "T9", title: "送信に書き手の印が無いので竹内さんの番から落ちる",
    sign: "スタッフの送信のうち、だれが書いたか（竹内さんか）が確かでない通があり、全部の記録・表・バックデータの数えから外れる",
    why: [
      "①5/17〜7/9 の夜 22〜9時のスタッフの送信 254通が、竹内さんの番に数えられていなかった（#1961）",
      "②書き手が確かでない番は、決まりで全部の記録の表から外していた",
      "③夜の送信を竹内さんとする決まり（#1652・e6edb42f）が、表の作りに届いていなかった",
    ],
    missedWhy: "表に入らなかった番を訳ごとに数える物差しが無かった（12/26 の backdata:* から数え始めた）",
    found: "夜の送信 254通（#1957 ⑥ A2）", foundAt: "2026-12-28", from: "T10",
    kb: ["aa81cdeb"], items: [1961],
    guard: "夜の送信を竹内さん（確か・manual）にして表へ（#1961 A2）",
    domains: [],
    next: [
      { area: "DB", ja: "書き手が確かでない番の数を毎朝数える（表の作りで外した訳ごと）", item: 1961 },
      { area: "AIX", ja: "AIX に物件名の印が無く、物件ごとの段が分からない番（12/28 #657 の数えで 55番・駅の読み違いに混ぜない）", item: 657 },
    ],
  },
  {
    key: "T10", title: "記録にある竹内さんの番が表に入らない",
    sign: "竹内さんの全部の記録にある番のうち、バックデータの表に行が無い番",
    why: [
      "①竹内さんの番 2,184 のうち 745 が表に無かった（12/28 01:56 の数え）",
      "②表は作った時の窓の番から作り、全部の記録の番を後から足す手が無かった",
      "③表に無い番は、地図・指標・第2の竹内の材料から黙って落ちる",
    ],
    missedWhy: "表にある番と全部の記録の番を突き合わせる物差しが無かった（12/26 から backdata:missing_turns）",
    found: "表に無い竹内さんの番（#1957 ⑥）", foundAt: "2026-12-28",
    kb: ["aa81cdeb"], items: [1957, 1961],
    guard: "毎朝の点検 backdata:missing_turns と、夜の番を足す作り（#1961）",
    domains: [
      { area: "DB", how: { kind: "metric", metric: "backdata:missing_turns", writer: "scripts/lib/backdata-check.ts", dir: "down" }, ja: "表に無い竹内さんの番", since: "2026-12-26" },
    ],
    next: [
      { area: "地図", ja: "地図の監査が数えない番（最初の通が AIX・従業員の後・追客）を訳ごとに", item: 1957 },
    ],
  },
  {
    key: "T11", title: "持っているのに届かない",
    sign: "材料・記録・決めを持っている（DB にある・作った）のに、判断（ブレイン・書き手・統括）に届く前に、時間切れやつなぎの抜けで落ちる",
    why: [
      "①近い番の意見（竹内さんの似た番の RAG）の時間切れが 70%（12/26）・12/25 は 88.9% だった",
      "②材料の時計より RAG の読みが遅く、時計で切れた番は意見なしで判断した",
      "③物差し（brain:material_timeout:*）はあったのに、線と赤と台帳の行につながっていなかった",
    ],
    missedWhy: "物差しはあったが、線と赤と台帳につなぐ所が無かった（app/lib/brain-clocks.ts の注）",
    found: "近い番の意見の時間切れ（#1832）", foundAt: "2026-12-28",
    kb: ["aa81cdeb", "150fa259"], items: [1832, 1838],
    guard: "材料の時計の表（app/lib/brain-clocks.ts）と、持つ→届く→使う→反映 の4つの数（#1838）",
    domains: [
      { area: "ブレイン", how: { kind: "metric", metric: "brain:material_timeout:near_opinion", writer: "scripts/lib/ext-speed-daily.ts", dir: "down" }, ja: "近い番の意見の時間切れの割合", since: "2026-12-23" },
      { area: "改善の流れ", how: { kind: "metric", metric: "own:_reach:summary", writer: "scripts/audit-conductor-ownership.ts", dir: "up", ratio: true }, ja: "持つ部品のうち使われた部品（持つ→届く→使う→反映）", since: "2026-12-26" },
      { area: "物件検索", how: { kind: "metric", metric: "condition_link:holes", writer: "scripts/lib/condition-link-map.ts", dir: "down" }, ja: "条件の連携の地図の穴（持ち主・土台・印・物差しの抜け）", since: "2026-12-02" },
      { area: "把握", how: { kind: "metric", metric: "writer_link:timeline:words:to_brain", writer: "scripts/lib/timeline-delivery.ts", scope: "draft", dir: "up" }, ja: "時系列の言葉がブレインに届いた割合", since: "2026-11-25" },
      { area: "返信", how: { kind: "metric", metric: "growth:writer_link:delivered", writer: "scripts/self-improve.ts", dir: "up" }, ja: "決めた事の欄が書き手の注記に届いた割合", since: "2026-11-19" },
    ],
    next: [
      { area: "第2の竹内", ja: "第2の竹内の考えが試験と本番のブレインに届いた数", item: 1882 },
    ],
  },
  {
    key: "T12", title: "予測の物差しに素朴な基準が無い",
    sign: "先読み・予測の当たりを出す物差しに、素朴な基準（一番多い答えをいつも出す・同じ表・同じ番で時刻をそろえて数える）が並んでいない",
    why: [
      "①逆算の計画（#745）の2手先は 17.3% で、素朴な基準 32.5% より低かった（b7f033b5）",
      "②作った時に素朴な基準と比べず、決まった道筋の形だけで作った",
      // 2027-01-01 作業員W2（#2098 ⑧）: b10cab56（会話ごと除く）は b1092e9e（時刻そろえ）に置き換わる＝後から分かった答えと後の番を混ぜない形に
      "③後から分かった答え・後の番を混ぜて数えると、細かい段ほど当たりが膨らむ（会話ごと除くだけでは足りない・その番の時に本番が読めた表で数える・b1092e9e）",
    ],
    missedWhy: "予測の物差しに素朴な基準を並べる決まりが無かった",
    found: "逆算の計画の先読み（#745）", foundAt: "2026-12-28",
    kb: ["b7f033b5", "b1092e9e"], items: [745, 1964],
    guard: "地図の物差し backdata:map:next1・next2 は素朴な基準（naive）と beats_naive を detail に持つ（#1966 ⓪-0）",
    domains: [
      // 2026-12-29 統括役（作業員W2 の指摘・map-check@2）: 2手先は駅で読む決め（12/29 12時台）になり、駅で読む 2手先の値は素朴な基準そのもの（差 0・形の上で上がらない）。
      //   上がりで見る意味のある数は、素朴を上回る段で読む 1手先（駅×場面）に移す。@2 の初日は数え方が変わった段差（+0.8）なので since を 12/30 に（段差を効きと数えない）。
      //   素朴との差そのものを数にする物差しができたら、そちらへ移す（#2065）
      // 2027-01-01 作業員W2（#2098 ⑧・統括役 01/01 の答え「since は翌朝の日付 2027-01-02 に1行で・@2 の時と同じ形」）: @3（時刻そろえ）の初朝は数え方が変わった段差
      //   （古い数えより下がる側）なので since を @3 の初日に（段差を効きと数えない・今夜の束で合流する前提）
      { area: "地図", how: { kind: "metric", metric: "backdata:map:next1", writer: "scripts/lib/backdata-check.ts", dir: "up" }, ja: "1手先の次の駅の当たり（駅×場面・素朴な基準と並べ・時刻そろえ＝map-check@3・素朴との差は detail）", since: "2027-01-02" },
    ],
    next: [
      { area: "統括", ja: "逆算の計画の先読み（#745）を素朴な基準と並べて毎朝数える", item: 745 },
    ],
  },
  {
    key: "T13", title: "何の指標で判断し効きを測るかを決めずに作る",
    sign: "台帳の P0/P1 の行に、見込みの物差し（forecast_metric）が無い",
    why: [
      "①前の逆算の計画は、何の指標で効きを測るかを決めずに作り、素朴な基準より弱かった（b7f033b5）",
      "②作る前の書面（理解の書面）に指標の欄が無かった",
      "③作った後に測る物差しが無いので、効いていないことに気づけない",
    ],
    missedWhy: "作る前に指標を決める決まりが無かった（12/28 2時台の竹内さんの決め fb3df722 で入った）",
    found: "逆算の計画（#745）", foundAt: "2026-12-28", from: "T12",
    kb: ["fb3df722"], items: [1964],
    guard: "台帳の見込みの物差し（forecast:no_forecast_p01 を毎朝数える）",
    domains: [
      { area: "改善の流れ", how: { kind: "metric", metric: "forecast:no_forecast_p01", writer: "scripts/lib/metric-map-server.ts", dir: "down" }, ja: "P0/P1 の台帳の行で見込みの物差しが無い数", since: "2026-11-23" },
    ],
    next: [
      { area: "地図", ja: "#1964 の指標の作り手の指標ごとに、効きを測る物差しがあるか", item: 1964 },
    ],
  },
  // 2026-12-30 統括役（#1601・柱8）: 作業員W1 が #2003 L2 の候補を数え直していて見つけた型。T12 の直し（1つ抜き＝その会話だけ除く）を
  //   当てた数えの中で見つかった（from: T12）。当てた分野は #2098 で9か所を数え直してから物差しか試験で足す（今は次に当てる分野だけ）
  {
    key: "T14", title: "後から分かった答えが過去の数えに混ざる（行の時刻だけそろえる）",
    sign: "過去の記録で当たりを数える台本・SQL が、選ぶ行の時刻（turn_at 等）だけを数える番より前に絞り、札（次の駅・一手・direction_detail.later）が分かった時刻を絞っていない。または1つ抜き（その会話だけ除く）・その番だけ除くで数えている（コードと SQL を読んで数える・LLM 0）",
    why: [
      "①行が作られた時刻と、その行の答え（札）が分かった時刻は別の時計なのに、行の時刻だけをそろえた",
      "②1つ抜き・その番だけ除くは同じ会話の情報は除くが、ほかの会話の後の時刻の行（後から分かった答え）を残す",
      "③候補どうしが同じように甘く出るので差だけ見ていると気づかず、形の選びを誤る（69.0% の形を選んだが、正しい数では別の形が 11.8点広かった・b1092e9e）",
    ],
    missedWhy: "数える前提（どの時刻で切るか）を書面に書かず、行の時刻で切れば足りると思っていた。試験も行の時刻しか見ず、札が分かった時刻を見る試験が無かった",
    found: "#2003 L2 の候補の本数の数え直し（作業員W1）・同じ型 9か所（#2098）", foundAt: "2026-12-30", from: "T12",
    kb: ["b1092e9e"], items: [2098, 2003],
    guard: "数える番より前に作られた行で、札も数える番より前に分かった物だけで数える（夜の表の作り直しの遅れも入れる）。数える台本ごとに、後の時刻の札が入ったら落ちる試験を1本（#2098）",
    // 2026-12-31 統括役（#1601・柱8）: 試験に当てた。作業員W1 の #2003 L2 3段目（68b6d3940・12/31 昼の束で main へ）が、試験の時計（frozenSceneNow＝元の番の時刻を
    //   7日の倍数だけ進める）で札を切ると元の番より後に分かった札（direction_detail.later の駅）が試験の材料に混ざる穴を、控えの later を [{ n, d }] で残し
    //   元の番の時刻で切る形に直し、混ざったら落ちる試験を足した。次の「試験」は、その写し以外の試験の材料に同じ型が無いかの点検（応用の繰り返し）
    domains: [
      { area: "試験", how: { kind: "test", path: "scripts/lib/__tests__/exam-frozen-later.test.ts" }, ja: "試験の写しの日の表（direction_detail.later）に、元の番の時刻より後に分かった札が入らない（入れば落ちる）", since: "2026-12-31" },
    ],
    next: [
      { area: "地図", ja: "地図の物差し（route:map_tree_routes・route:map_tree の fit・駅の想定・map-check）を時刻をそろえて数え直し、旧との差を並べる", item: 2098 },
      { area: "試験", ja: "試験の材料の残り（direction_detail.later の写し以外の写しの日の表・鍵が要る読み）に、その番より後に分かった答えが入っていないかを同じ型で点検する" },
    ],
  },
];

/** 帳面が読む quality_daily の物差しの名前（重ねない） */
export function patternBookMetrics(book: readonly PatternEntry[] = PATTERN_BOOK): string[] {
  const out = new Set<string>();
  for (const p of book) for (const d of p.domains) if (d.how.kind === "metric") out.add(d.how.metric);
  return [...out].sort();
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID8_RE = /^[0-9a-f]{8}$/;
const HEAD_RE = /^[a-z][a-z0-9_]*:/;
/** 帳面の自己点検（空なら良い）。areas＝分野の正式の名前（app/lib/ledger-area-dict.ts の LEDGER_AREAS） */
export function patternBookProblems(book: readonly PatternEntry[], areas: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  for (const p of book) {
    if (!/^T\d+$/.test(p.key)) out.push(`${p.key}: 鍵は T と数`);
    if (keys.has(p.key)) out.push(`${p.key}: 鍵が重なる`);
    keys.add(p.key);
    if (!p.title.trim() || /\d\s*(?:%|件|通|番|本)/.test(p.title)) out.push(`${p.key}: 名が空か数を含む（台帳の題が毎回変わる）`);
    if (!p.sign.trim()) out.push(`${p.key}: 見分け方が空`);
    if (p.why.length !== 3 || p.why.some((w) => !w.trim())) out.push(`${p.key}: なぜが3段でない`);
    if (!p.missedWhy.trim()) out.push(`${p.key}: なぜ今まで見つからなかったかが空`);
    if (!p.found.trim() || !DAY_RE.test(p.foundAt)) out.push(`${p.key}: 見つけた所か日が無い`);
    if (!p.kb.length || p.kb.some((k) => !ID8_RE.test(k))) out.push(`${p.key}: 設計知見の id8 が無いか形が違う`);
    if (!p.guard.trim()) out.push(`${p.key}: 防ぐ土台が空`);
    if (!p.domains.length && !p.next.length) out.push(`${p.key}: 当てた分野も次に当てる分野も無い`);
    const seen = new Set<string>();
    for (const d of p.domains) {
      if (!areas.has(d.area)) out.push(`${p.key}: 分野「${d.area}」が辞書の正式の名前でない`);
      if (!DAY_RE.test(d.since)) out.push(`${p.key}: ${d.area} の当てた日の形が違う`);
      if (!d.ja.trim()) out.push(`${p.key}: ${d.area} の数える物が空`);
      const id = d.how.kind === "metric" ? `${d.how.metric}|${d.how.scope ?? "all"}` : d.how.path;
      if (seen.has(id)) out.push(`${p.key}: 同じ物差しを2回当てた（${id}）`);
      seen.add(id);
      if (d.how.kind === "metric" && !HEAD_RE.test(d.how.metric)) out.push(`${p.key}: 物差しの名前「${d.how.metric}」に頭が無い`);
      if (d.how.kind === "metric" && !/^(?:scripts|app)\/[^\s]+\.ts$/.test(d.how.writer)) out.push(`${p.key}: 物差し「${d.how.metric}」の書き手「${d.how.writer}」が台本のファイルでない（T8）`);
      if (d.how.kind === "test" && !/\.test\.ts$/.test(d.how.path)) out.push(`${p.key}: 試験のファイル「${d.how.path}」が .test.ts でない`);
    }
    for (const n of p.next) if (!areas.has(n.area)) out.push(`${p.key}: 次に当てる分野「${n.area}」が辞書の正式の名前でない`);
  }
  for (const p of book) if (p.from && (p.from === p.key || !keys.has(p.from))) out.push(`${p.key}: 親の型「${p.from}」が帳面に無い`);
  return out;
}

export type PatternMetricRow = { day: string; metric: string; scope?: string | null; value: number | string | null; n?: number | string | null };
export type PatternPairState = { key: string; area: string; what: string; live: boolean; worse: boolean; latest: number | null; base: number | null; lastDay: string | null };

const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const num = (v: unknown): number | null => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

/** 1つの組の今（純）。metric＝7日のうちに書かれたか・8日の窓の最初と最後で悪くなったか／test＝ファイルがあるか */
export function patternPairStates(rows: readonly PatternMetricRow[], o: { nowMs: number; testExists: (path: string) => boolean; book?: readonly PatternEntry[] }): PatternPairState[] {
  const book = o.book ?? PATTERN_BOOK;
  const day7 = jstDay(o.nowMs - 7 * D);
  const out: PatternPairState[] = [];
  for (const p of book) {
    for (const d of p.domains) {
      if (d.how.kind === "test") {
        out.push({ key: p.key, area: d.area, what: d.how.path, live: o.testExists(d.how.path), worse: false, latest: null, base: null, lastDay: null });
        continue;
      }
      const h = d.how;
      const scope = h.scope ?? "all";
      const rs = rows.filter((r) => r.metric === h.metric && (r.scope ?? "all") === scope && DAY_RE.test(String(r.day))).slice().sort((a, b) => String(a.day).localeCompare(String(b.day)));
      const valOf = (r: PatternMetricRow | undefined): number | null => {
        if (!r) return null;
        const v = num(r.value);
        if (v == null) return null;
        if (!h.ratio) return v;
        const n = num(r.n);
        return n && n > 0 ? v / n : null;
      };
      const last = rs[rs.length - 1];
      const first = rs[0];
      const latest = valOf(last), base = first && last && first.day < last.day ? valOf(first) : null;
      const live = !!last && String(last.day) >= day7;
      const worse = live && latest != null && base != null && (h.dir === "down" ? latest > base : latest < base);
      out.push({ key: p.key, area: d.area, what: h.metric, live, worse, latest, base, lastDay: last ? String(last.day) : null });
    }
  }
  return out;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
/**
 * 原則7（doubt_spread）の事実（純）。
 *   主の数＝当てた（型・分野）の組のうち、物差しが7日のうちに書かれた（試験はファイルがある）組の数。
 *   内訳＝型ごとの当てた分野・書かれていない組・8日の窓で悪くなった組・7日に新しく見つけた型。
 *   直近の動き＝7日に新しく当てた分野（帳面の since）。0 が続けば「応用の繰り返しが止まった」（PDCA の段 A の止まり）。
 */
export function patternBookFact(rows: readonly PatternMetricRow[], o: { nowMs: number; testExists: (path: string) => boolean; book?: readonly PatternEntry[] }): PrincipleFact {
  const book = o.book ?? PATTERN_BOOK;
  const st = patternPairStates(rows, { ...o, book });
  const live = st.filter((s) => s.live);
  const dead = st.filter((s) => !s.live);
  const worse = st.filter((s) => s.worse);
  const day7 = jstDay(o.nowMs - 7 * D);
  const freshPairs = book.flatMap((p) => p.domains.filter((d) => d.since >= day7));
  const newPatterns = book.filter((p) => p.foundAt >= day7);
  const sub: PrincipleSub[] = book.map((p) => {
    const mine = st.filter((s) => s.key === p.key);
    const on = mine.filter((s) => s.live).map((s) => s.area);
    const off = mine.filter((s) => !s.live).map((s) => s.area);
    const nextT = p.next.length ? `・次: ${p.next.map((n) => n.area).join("・")}` : "";
    // 当てたのに書かれていない分野は「当てた分野なし」と言わない（見せかけの言い方にしない・T3）
    const note = on.length ? `当てた分野: ${on.join("・")}${off.length ? `・書かれていない: ${off.join("・")}` : ""}` : off.length ? `当てた分野 ${off.length} は7日書かれていない（${off.join("・")}）${nextT}` : `当てた分野なし${nextT}`;
    return { ja: `${p.key} ${p.title}`, value: on.length, n: p.domains.length, unit: "件" as const, note };
  });
  sub.push({ ja: "物差しが7日書かれていない・試験のファイルが無い組", value: dead.length, n: st.length, unit: "件", note: dead.map((s) => `${s.key}×${s.area}（${s.what}${s.lastDay ? `・最後 ${s.lastDay}` : "・行なし"}）`).join("・") || undefined });
  sub.push({ ja: "8日の窓で悪くなった組（再発・増えた）", value: worse.length, n: live.length, unit: "件", note: worse.map((s) => `${s.key}×${s.area}（${s.what} ${s.base == null ? "—" : round(s.base)}→${s.latest == null ? "—" : round(s.latest)}）`).join("・") || undefined });
  sub.push({ ja: "7日に新しく見つけた型", value: newPatterns.length, n: book.length, unit: "件", note: newPatterns.map((p) => p.key).join("・") || undefined });
  return {
    value: live.length,
    n: st.length,
    sub,
    scope: { seen: live.length, total: st.length },
    missing: null,
    activity: { n: freshPairs.length, days: 7, ja: "新しく当てた分野" },
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 見つけた穴（found_gap）を閉じる時の4点の門（#1601 ②・KB c172733e ③・ad2e9dd9・158e9ef0）
// ═════════════════════════════════════════════════════════════════════════════
//
// 2026-12-28 統括役（#1601 ②・柱8）: 台帳の題「found_gap を閉じる時は なぜ3段・なぜ見つからなかったか・同じ型を全体で数えた数・見張りの1行 を必須にし」の門。
//   実物（12/28 11時・本番の台帳）: 7日に on／done にした見つけた穴 90本のうち、点検や見張りの台本が自分で閉じた物 45本・人が閉じた物 45本。
//   人が閉じた 45本に4点（または型の印）があった物は 0本、「なぜ」の語があった物も 2本だけ＝直した事と数だけで閉じ、型にならないまま同じ穴が別の所で繰り返す。
//
// 理解の書面（4点・絶対ルール 8）:
//   ① 形＝合流の前の門。見つけた穴の行は、どの道で閉じても（作業員の報告・統括役の手・竹内さんの答え）「閉じた」に合流する。その合流の前で4点を見る。
//      分かれ道: 型の帳面にある型の印（型: T<n>）がある行は、帳面の行が4点（why 3段・missedWhy・domains・guard）を持つので足りる／無ければ最後の「4点:」の行を読む。
//   ② 前提。入口＝持ち主が on／done にする前に next_step に1行書く。出口＝毎朝と3時間ごとの流れの点検の行 found_gap_four_points（赤なら持ち主に戻す）。
//      例外: 点検や見張りの台本が自分で閉じた行（AUTO_GAP_CLOSE_RE）は数えない（人が掘っていない・型は元の点検の側にある）。
//      線（FOUR_POINTS_LINE_SINCE）より前の閉じは before に数だけ出す（後から赤を積まない・#1838 の済みの線と同じ）。柱の行・dropped・見つけた穴でない行は見ない。
//   ③ 入れ物。next_step（文字の欄）は1行に4つの名と中身を持てる。型の帳面の行は4点を持つので、型の印で足りる。DDL は要らない。
//   ④ 言い直し（私の要約）: 見つけた穴を閉じる時は、なぜ起きたか（3段）・なぜ今まで見つからなかったか・同じ型が全体でいくつあるか・これから何が見張るか、
//      の4つを書いてから閉じる。型の帳面にある型なら、その型の印でよい。
//
// 書き方（next_step の1行・区切りは全角の「／」）:
//   4点: なぜ=①…②…③… ／ 見つからなかった訳=… ／ 同じ型の数=… ／ 見張り=…
//   型の帳面にある型なら: 型: T<n>

/** 4点の門の始まり（2026-12-28 12:00 JST）。これより前の4点の無い閉じは before に数だけ出す */
export const FOUR_POINTS_LINE_SINCE = Date.parse("2026-12-28T03:00:00Z");
export const FOUR_POINT_LABELS = ["なぜ", "見つからなかった訳", "同じ型の数", "見張り"] as const;
export type FourPointLabel = (typeof FOUR_POINT_LABELS)[number];
/** 点検・見張りの台本が自分で閉じた印（各台本が next_step に書く文。台本が文を変えたら試験 pattern-book.test が止める） */
export const AUTO_GAP_CLOSE_RE = /点検で(?:緑に戻った|線が届いた|線の下に戻った)（|の退役の見張りで|夜の数え・#1881|連携の切れの輪\]/;
/** 中身の無い印 */
const EMPTY_POINT_RE = /^(?:なし|無し|ない|無い|未|まだ|-|—|―|ー|？|\?|…)$/;
const TYPE_MARK_RE = /型[:：]\s*(T\d+)(?!\d)/g;
const FOUR_HEAD_RE = /4点[:：]/;

const filled = (s: string | undefined) => { const v = (s ?? "").trim(); return v.length >= 2 && !EMPTY_POINT_RE.test(v); };
const labelOf = (name: string): FourPointLabel | null => {
  const n = name.replace(/\s+/g, "");
  if (n.includes("見つから")) return "見つからなかった訳"; // 「なぜ見つからなかったか」も（「なぜ」より先に見る）
  if (n.startsWith("なぜ")) return "なぜ";
  if (n.startsWith("同じ型")) return "同じ型の数";
  if (n.startsWith("見張り")) return "見張り";
  return null;
};
/** なぜ3段: ①②③ が順にあり、各段に2字以上の中身 */
const whyFilled = (s: string) => {
  const i1 = s.indexOf("①"), i2 = s.indexOf("②"), i3 = s.indexOf("③");
  if (i1 < 0 || i2 < i1 || i3 < i2) return false;
  return [s.slice(i1 + 1, i2), s.slice(i2 + 1, i3), s.slice(i3 + 1)].every((x) => filled(x));
};

export type FourPointsRead = { ok: boolean; viaType: string | null; missing: FourPointLabel[] };

/** next_step から4点を読む（純）。型の帳面にある型の印があれば足りる／無ければ最後の「4点:」の行（書き直した時は後の行） */
export function fourPointsOf(nextStep: string | null | undefined, book: readonly PatternEntry[] = PATTERN_BOOK): FourPointsRead {
  const s = nextStep ?? "";
  const keys = new Set(book.map((p) => p.key));
  for (const m of s.matchAll(TYPE_MARK_RE)) if (keys.has(m[1])) return { ok: true, viaType: m[1], missing: [] };
  const lines = s.split(/\r?\n/).filter((l) => FOUR_HEAD_RE.test(l));
  const last = lines[lines.length - 1];
  if (last == null) return { ok: false, viaType: null, missing: [...FOUR_POINT_LABELS] };
  const body = last.slice(last.search(FOUR_HEAD_RE) + 3);
  const got = new Map<FourPointLabel, string>();
  for (const part of body.split("／")) {
    const m = part.match(/^\s*([^=＝]+?)\s*[=＝]([\s\S]*)$/);
    const label = m ? labelOf(m[1]) : null;
    if (m && label) got.set(label, m[2].trim());
  }
  const missing = FOUR_POINT_LABELS.filter((l) => {
    const v = got.get(l);
    if (v == null) return true;
    if (l === "なぜ") return !whyFilled(v);
    if (l === "同じ型の数") return !/\d/.test(v); // 0本も数（数えた事が分かる）
    return !filled(v);
  });
  return { ok: missing.length === 0, viaType: null, missing };
}

export type GapCloseRow = Pick<PillarLedgerRow, "id" | "stage" | "origin" | "title" | "owner" | "next_step" | "done_at" | "progress_at" | "updated_at">;
export type GapFourPointsFacts = {
  /** 線の後・days 日以内に人が閉じた見つけた穴で、4点の無い物（新しい順） */
  bad: Array<{ id: number; title: string; owner: string | null; missing: FourPointLabel[] }>;
  /** 4点のある閉じ（型の印で足りた物を含む） */
  ok: number;
  /** うち型の帳面の型の印で足りた数 */
  viaType: number;
  /** 点検・見張りの台本が自分で閉じた数（数えない） */
  auto: number;
  /** 線より前（days 日以内）に人が閉じた、4点の無い物の数（数だけ） */
  before: number;
};

/** days 日以内に on／done にした見つけた穴（found_gap・柱の行は除く）の4点の門（純・閉じた時刻は pillar-intake の closedAtOf と同じ） */
export function closedGapsWithoutFourPoints(rows: readonly GapCloseRow[], nowMs: number, o: { days?: number; sinceMs?: number; book?: readonly PatternEntry[] } = {}): GapFourPointsFacts {
  const from = nowMs - (o.days ?? 7) * D;
  const since = o.sinceMs ?? FOUR_POINTS_LINE_SINCE;
  const book = o.book ?? PATTERN_BOOK;
  const out: GapFourPointsFacts = { bad: [], ok: 0, viaType: 0, auto: 0, before: 0 };
  for (const r of rows) {
    if (r.origin !== "found_gap" || (r.stage !== "on" && r.stage !== "done") || isPillarTitle(r.title)) continue;
    const t = closedAtOf(r);
    if (!Number.isFinite(t) || t < from) continue;
    if (AUTO_GAP_CLOSE_RE.test(r.next_step ?? "")) { out.auto++; continue; }
    const fp = fourPointsOf(r.next_step, book);
    if (fp.ok) { out.ok++; if (fp.viaType) out.viaType++; continue; }
    if (t < since) { out.before++; continue; }
    out.bad.push({ id: r.id, title: r.title ?? "", owner: r.owner, missing: fp.missing });
  }
  out.bad.sort((a, b) => b.id - a.id);
  return out;
}
