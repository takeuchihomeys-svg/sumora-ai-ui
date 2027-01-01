// app/lib/linkage-gap-matrix.ts — 連携の切れ目の全体の一覧（出す側 × 受け取る側・値打ちの順）（竹内さん 11/26「ほかのも連携したらより質上がる部分を連携させていくようにする」・純関数・DB/LLM なし）
// 2026-11-26 作業員A（統括役の頼み・台帳 p0）: linkage-map（連携の地図）と受け持ち表（conductor-duty・conductor-ownership）を土台に、
//   出す側ごとに 受け取る側（統括の入口・ブレインの判断・書き手・AIX の2通目・最後の確かめ）へ つながっている(on)／作ったが off／つないでいない(none)／未確認 を書く。
//   値打ち＝その中身がスタッフの手打ちの通（60日・2240通・AIX を除く・10字超）に入っていた割合（語の網の粗い数・11/26 昼）。AIX の2通目の欄は竹内さん本人の AIX の文（194通）を分母にした割合。
//   毎朝の1枚に 値打ちの高い切れ目 上位3つ（off か none の升だけ・未確認は持ち主が確かめるまで並べない）→ 上から1つずつ 既定 off でつなぐ → 試験 → on
// 2026-11-26: 作業員L の頼みで書き手を「文の設計図（compose）」と「下書き（writer＝書き手の注記）」に分けた・ブレインの土台どうしの組み合わせ（combo＝連鎖の見立て）を足した
// 2026-12-25 作業員W2（台帳 #1695 ①・統括役 12/25 02:06 の名前「今の7つ＋足す6つ（aix_button・aix_picker・handoff・shadow・exam・second_takeuchi）＋strategy」）:
//   受け取る側を14に。新しい7つの升と正本の印は linkage-reader-cells.ts（読み手のコードの場所と印の点検は linkage-readers.ts・試験 linkage-readers.test.ts）。
//   毎朝の1枚・自動の台帳（rankGaps・gapTopLines・gapLedgerItems）は今までの7つ（LEGACY_SINKS）だけを並べる＝新しい読み手の抜けは #1695 ③ の台帳の口（check-improve-flow --ledger）から入れる
export const LEGACY_SINKS = ["intake", "brain", "compose", "writer", "aix2", "final", "combo"] as const;
export type Sink = (typeof LEGACY_SINKS)[number] | NewSink;
export const SINKS: readonly Sink[] = [...LEGACY_SINKS, ...NEW_SINKS];
export const SINK_JA: Record<Sink, string> = { intake: "統括の入口", brain: "ブレインの判断", compose: "文の設計図", writer: "下書き（書き手の注記）", aix2: "AIX の2通目", final: "最後の確かめ", combo: "土台どうしの組み合わせ（連鎖の見立て）",
  aix_button: "AIX のボタンの選び", aix_picker: "ピッカー", handoff: "スタッフへの引き継ぎ・やること", shadow: "影の比べ", exam: "試験", second_takeuchi: "第2の竹内", strategy: "作戦の表の葉" };
const isLegacySink = (k: string): boolean => (LEGACY_SINKS as readonly string[]).includes(k);
import { LINKAGE_GAP_REPLY_ROWS } from "./linkage-gap-reply-rows";
import { NEW_SINKS, KB_RULES_SOURCE, withReaderCells, type NewSink } from "./linkage-reader-cells";
export type CellState = "on" | "off" | "none" | "unknown";
/** via＝読むコードの場所（ファイル・db:表）・viaMark＝そのファイルで当たった正本の印（#1695 ①・試験が実在を確かめる） */
export type GapCell = { state: CellState; switch?: string; item?: number; note?: string; via?: string; viaMark?: string };
export type GapSource = { id: string; name: string; owner: string; value: number | null; valueBase: string; cells: Partial<Record<Sink, GapCell>> };
const HAND = "手打ちの通 2240（60日）";
/** 2026-11-26 作業員A（竹内さん「AIX だけではなく返信の土台やブレインの部分で連携させていく」）: ブレインの土台は今ばらばらの1行ずつ＝組み合わせ（combo）はつないでいない。
 *   組み合わせのつなぎは連鎖の見立て（chain-patterns・CHAIN_INSIGHT_LINE・既定 off）。値打ち＝型が当てはまった番でブレインが竹内さんと合う割合の差（+7.7pt・111番）は束ねた1行で並べる */
const FOUNDATION = (id: string, name: string, sw: string): GapSource => ({ id, name, owner: "作業員A", value: null, valueBase: "ブレインの中の土台（値打ちは束ねた行 brain_combo で）", cells: { brain: { state: "on", switch: sw }, combo: { state: "none" } } });
const BRAIN_FOUNDATIONS: readonly GapSource[] = [
  FOUNDATION("f_check_order", "確認の順（check-order）", "CHECK_ORDER_TABLE"), { ...FOUNDATION("f_mindset", "気持ち（customer-mindset）", "CUSTOMER_MINDSET"), cells: { brain: { state: "on", switch: "CUSTOMER_MINDSET" }, combo: { state: "off", switch: "ROUTE_MINDSET_LINE", item: 795, note: "気持ち×駅 → 竹内さんの次の一手（作業員L・9470597e9）" } } }, FOUNDATION("f_station", "地図の駅（apply-route-map）", "ROUTE_DIGEST"),
  FOUNDATION("f_next_stone", "次の石（route-next-stone）", "ROUTE_NEXT_STONE_LINE"), FOUNDATION("f_backplan", "逆算の計画（route-backplan）", "APPLY_ROUTE_BACKPLAN"), FOUNDATION("f_promise_flow", "約束の流れ（確認・探す）", "BRAIN_CHECK_PROMISE_FLOW"),
  FOUNDATION("f_card", "AIX の札", "AIX_STATE_CARD"), FOUNDATION("f_aims_after", "判断の後の欄（turn-aims-after）", "TURN_AIMS_AFTER"), FOUNDATION("f_focus", "入口の重点（conductor focus）", "CONDUCTOR_FOCUS"),
  { id: "brain_combo", name: "ブレインの土台どうしの組み合わせ（駅＋状態＋送った物 → 竹内さんの一手）", owner: "作業員A", value: 7.7, valueBase: "連鎖の型が当てはまった番のブレインの一致の差 +7.7pt（111番）", cells: { combo: { state: "off", switch: "CHAIN_INSIGHT_LINE", note: "12型・見立ての1行（控えの行 chain_insight）" } } },
];
const BASE_SOURCES: readonly GapSource[] = [
  ...BRAIN_FOUNDATIONS,
  ...LINKAGE_GAP_REPLY_ROWS,
  { id: "pickup_select", name: "物件検索・選定のブレイン（選んだ理由・合う点・合わない点）", owner: "作業員A", value: 12.4, valueBase: HAND,
    cells: { intake: { state: "none" }, brain: { state: "off", switch: "PICKUP_WHY_TO_BRAIN", item: 511, note: "本番で 0%・pending の 28% は PICKUP_WHY_PENDING_MATCH（#791）" }, writer: { state: "none", item: 790 }, aix2: { state: "on", note: "1件のオススメの2通目だけ" }, final: { state: "none" } } },
  { id: "aix_state_card", name: "AIX の札（束・内覧・見積・確認・候補の状態）", owner: "作業員A", value: 19.8, valueBase: HAND,
    cells: { intake: { state: "off", note: "指示書の extra に記録だけ（shadow）" }, brain: { state: "off", switch: "AIX_STATE_CARD", note: "本番は shadow・控えの行 aix_state_card" }, writer: { state: "none" }, aix2: { state: "unknown" }, final: { state: "none" } } },
  { id: "brain_decided", name: "ブレインの決め（目的と中期・こちら側の状態ほか10欄）", owner: "作業員A", value: 49.5, valueBase: "竹内さん本人の AIX の文 194（目的と中期 96）",
    cells: { writer: { state: "on", note: "決めた事の欄は書き手の注記に届く（欄ごとに違う）" }, aix2: { state: "off", switch: "AIX_BRAIN_READ_CARD", item: 796, note: "目的・中期は #827 の札（AIX_BRAIN_READ_CARD）・こちら側は AIX_SECOND_DECIDED（下の行）・AIX の番の目的は AIMS_AFTER_AIX_TOO・どれも既定 off＝新しいコードは要らない・試験の組で on を決める（12/06 棚卸し）・提案タブ 87e7dba6" } } },
  // 2026-12-06 作業員A（統括役の頼み「重なる既存の部品が無いかを先に確かめて」）: 1位の切れ目は none ではなく作ったが off だった。
  //   本番の直近2日の会話のブレインの判断 22 で turn_aims_after は 4（返信の番だけ作る）・our_side_note は 20＝目的・中期は AIX の番で meta に無く、札の側（turnAimsForAixCard）で作る形が要る
  // 2026-11-26 作業員A（#796 の2番目）: こちら側の状態（もう送った・約束した・確かめ済み）の2通目は、作業員L の AIX_SECOND_DECIDED（既定 off）で配線済み＝新しいコードは要らない・試験の組で on を決める
  { id: "brain_decided_our_side", name: "ブレインの決め（こちら側の状態＝もう送った・約束した・確かめ済み）", owner: "作業員L", value: 9.8, valueBase: "竹内さん本人の AIX の文 194（こちら側の状態 19）",
    cells: { writer: { state: "on", switch: "OUR_SIDE_TO_COMPOSE" }, aix2: { state: "off", switch: "AIX_SECOND_DECIDED", item: 796, note: "事実の出所・刺さった所も同じスイッチ・SITUATION_WRITER_NOTE_AIX と重なる時は外す" } } },
  // 2026-11-27 作業員A（竹内さん「他の部分にも逆算組み合わせて連携させていけば」）: 逆算（APPLY_ROUTE_BACKPLAN・11/27 の晩に届いた7問で on を決める）の受け取り先
  //   書き手: 竹内さんが先を仕込んだ番 57 のうち下書きも同じ向き 31（54.4%）＝つなげば変わる 26番（BACKPLAN_TO_WRITER・作ったが off）
  //   AIX の2通目: 内覧の誘い・集合場所の日にちは 98/100・68/68 がスタッフの空きの実際の日時＝逆算の目安の日にちとは別物（AIX は人だけが知る事）＝つながない
  //   統括の材料の優先: 試験で逆算の1行が届いた 7/11・並べ替えで落ちた番は数えられない（MATERIAL_PRIORITY の shadow の当たりの数の後）
  //   連鎖の型・次の石: 逆算の この先 の1手目と次の石は 9駅中 9駅で同じ向き・連鎖の型 12 のうち 3型も同じ向き＝別の行にすると重なる → 逆算の1行に次の石を束ねる BACKPLAN_NEXT_STONE（作ったが off）
  { id: "route_backplan_out", name: "逆算の計画（この先・仕込む一言・日にちの目安）", owner: "作業員A", value: 45.6, valueBase: "竹内さんが先を仕込んだ番 57 のうち下書きが同じ向きでなかった 26（45.6%）",
    cells: { brain: { state: "off", switch: "APPLY_ROUTE_BACKPLAN", note: "11/27 の晩に届いた7問で on を決める" }, writer: { state: "off", switch: "BACKPLAN_TO_WRITER" }, aix2: { state: "none", note: "日にちはスタッフの空き＝つながない" }, combo: { state: "off", switch: "BACKPLAN_NEXT_STONE", note: "次の石と1行に束ねる" } } },
  { id: "estimate_tool", name: "見積書ツール（金額・割引・内訳）", owner: "作業員L", value: 21.7, valueBase: HAND,
    // 2026-11-26 作業員L の確かめ（A が写した）
    cells: { intake: { state: "off", switch: "CONDUCTOR_INTAKE_ESTIMATE", note: "作業員L が入口の見積の1行を作った（既定 off・11/26）" }, brain: { state: "on", switch: "BRAIN_ESTIMATE_RECORDS", item: 580, note: "物件・号室・初期費用・送った日。割引 BRAIN_ESTIMATE_DISCOUNT・見積の後の反応 BRAIN_ESTIMATE_REACTION は off" }, writer: { state: "on", switch: "COMPOSE_ASKS_FACTS", note: "初期費用と割引・新しい3件" }, aix2: { state: "unknown" }, final: { state: "on", note: "draft-fact-grounding が estimate_records の物件名を読む" } } },
  { id: "reaction_predict", name: "気持ちの読み・反応の予想", owner: "作業員L", value: 0.9, valueBase: HAND,
    cells: { brain: { state: "off", switch: "BRAIN_REACTION_PREDICT", item: 795, note: "作業員L が #795 で段ごとに数える" }, intake: { state: "unknown" }, writer: { state: "unknown" }, aix2: { state: "unknown" }, final: { state: "unknown" } } },
  { id: "quote_interest", name: "引用の問いの関心（費用・内覧・審査・空き＝刺さりの候補・sent_properties.customer_interest_points）", owner: "作業員A", value: null, valueBase: "60日の引用 71通（問いが多い・刺さりの言葉は1）",
    cells: { brain: { state: "none", note: "記録だけ・ブレインには渡さない（統括役の決め 11/26）" }, combo: { state: "none", note: "連鎖の型の部品の候補（関心:<種類>）" } } },
  { id: "property_check", name: "物件確認（募集中・終了・空き・交渉の結果）", owner: "作業員A", value: 2.5, valueBase: HAND,
    cells: { brain: { state: "on", note: "行動台帳・やる事の結果" }, writer: { state: "unknown" }, aix2: { state: "unknown" } } },
  { id: "viewing_calendar", name: "内覧の予定・カレンダー", owner: "作業員A", value: 19.8, valueBase: HAND,
    cells: { brain: { state: "on", note: "viewings・viewing_history" }, writer: { state: "unknown" }, aix2: { state: "unknown" } } },
  { id: "image_read", name: "画像の読み（送った・送られた物件の画像）", owner: "作業員A", value: 7.6, valueBase: HAND,
    cells: { brain: { state: "off", switch: "SIP_WHY_TO_BRAIN", note: "ツールの外で送った物件（送った資料の読み）を拾う側・2027-01-02 #2266 で SIP_JUDGE から段階の名前へ" }, writer: { state: "unknown" } } },
  { id: "doc_read", name: "送った資料の読み", owner: "作業員A", value: 1.0, valueBase: HAND, cells: { brain: { state: "unknown" }, writer: { state: "unknown" } } },
  { id: "promise_ledger", name: "約束の台帳", owner: "作業員L", value: 21.8, valueBase: HAND, cells: { intake: { state: "on", switch: "CONDUCTOR_OVERDUE_PROMISES" }, brain: { state: "on", note: "期日超えの約束が統括の材料からブレインへ" }, writer: { state: "on", switch: "SITUATION_WRITER_NOTE", note: "開いている約束" }, aix2: { state: "off", switch: "SITUATION_WRITER_NOTE_AIX" }, final: { state: "unknown" } } },
  { id: "customer_memo", name: "顧客メモ", owner: "作業員A", value: null, valueBase: "語の網で数えられない", cells: { brain: { state: "unknown" } } },
  { id: "deal_data", name: "成約データ（太い道・申込の直前の一手）", owner: "作業員L", value: null, valueBase: "会社の中の数（文に出ない）", cells: { intake: { state: "off", switch: "CONDUCTOR_DEAL_FLOW_LINE", item: 728 }, brain: { state: "off", switch: "DEAL_FLOW_PRE_APPLY_LINE", item: 728 }, writer: { state: "none" }, aix2: { state: "none" }, final: { state: "none" } } },
  { id: "lessons", name: "統括の学び", owner: "作業員L", value: null, valueBase: "会社の中の数", cells: { intake: { state: "off", switch: "CONDUCTOR_LESSONS", note: "shadow＝読んで記録だけ" }, brain: { state: "none" }, writer: { state: "none" }, aix2: { state: "none" }, final: { state: "none" } } },
];
/** 正本ごとの読み手の表（今までの升＋新しい7つの読み手の升・#1695 ①）。12/25 に正本「設計知見の決まり」（kb_rules）を足した */
export const LINKAGE_GAP_SOURCES: readonly GapSource[] = [...BASE_SOURCES, KB_RULES_SOURCE].map(withReaderCells);
export type GapRank = { source: string; name: string; owner: string; sink: Sink; state: CellState; value: number; valueBase: string; switch?: string; item?: number; note?: string };
/** 値打ちの高い切れ目（off か none の升だけ・値打ちの無い出す側は外す・純関数） */
export function rankGaps(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES, sinks: readonly Sink[] = LEGACY_SINKS): GapRank[] {
  return srcs.flatMap((s) => (Object.entries(s.cells) as Array<[Sink, GapCell]>).filter(([k, c]) => sinks.includes(k) && (c.state === "off" || c.state === "none")).filter(() => s.value != null)
    .map(([sink, c]) => ({ source: s.id, name: s.name, owner: s.owner, sink, state: c.state, value: s.value as number, valueBase: s.valueBase, switch: c.switch, item: c.item, note: c.note })))
    .sort((a, b) => b.value - a.value || (a.state === "off" ? -1 : 1));
}
/** 自動で台帳に足す切れ目（値打ちの線以上・台帳の番号が無い・同じ題が開いていない・純関数） */
export const GAP_LEDGER_MIN = 15;
export const gapLedgerTitle = (g: GapRank) => `連携の切れ目: ${g.name} → ${SINK_JA[g.sink]}`;
export function gapLedgerItems(openTitles: readonly string[], srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES, min = GAP_LEDGER_MIN): Array<{ title: string; owner: string; next: string }> {
  return rankGaps(srcs).filter((g) => g.value >= min && !g.item && !openTitles.some((t) => t.startsWith(gapLedgerTitle(g))))
    .map((g) => ({ title: gapLedgerTitle(g), owner: g.owner, next: `値打ち ${g.value}%（${g.valueBase}）・${g.state === "off" ? `作ったが off（${g.switch ?? "-"}）＝試験の組にする` : "つないでいない＝既定 off でつなぐ"}（linkage-gap-matrix・竹内さん 11/26「仕組化」）` }));
}
/** 次の晩の試験の候補（作ったが off でスイッチのある切れ目・値打ちの順） */
export function gapBundleCandidates(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES, k = 3): string[] {
  return rankGaps(srcs).filter((g) => g.state === "off" && g.switch).slice(0, k).map((g) => `${g.switch}（${g.name} → ${SINK_JA[g.sink]}・値打ち ${g.value}%・${g.owner}）`);
}
/** 毎朝の1枚の行 */
export function gapTopLines(srcs: readonly GapSource[] = LINKAGE_GAP_SOURCES, k = 3): string[] {
  const r = rankGaps(srcs);
  const unk = srcs.reduce((a, s) => a + (Object.entries(s.cells) as Array<[string, GapCell | undefined]>).filter(([k, c]) => isLegacySink(k) && c?.state === "unknown").length, 0);
  return [`- 連携の切れ目（値打ちの高い順・上位${k}・作業員A の一覧 linkage-gap-matrix）: 切れ目 ${r.length}・未確認の升 ${unk}`,
    ...r.slice(0, k).map((g, i) => `  ${i + 1}. ${g.name} → ${SINK_JA[g.sink]}（${g.state === "off" ? `作ったが off${g.switch ? `・${g.switch}` : ""}` : "つないでいない"}・値打ち ${g.value}%＝${g.valueBase}${g.item ? `・#${g.item}` : ""}・${g.owner}）`)];
}
