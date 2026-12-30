// app/lib/entry-order.ts — 入口の手の配列（ENTRY_ORDER）とその型だけの小さな部品（ほかのファイルを1つも読まない・DB/LLM なし）
//
// 2026-12-29 作業員W1（台帳 #2064・統括役 12/29 17時台の頼み「ENTRY_ORDER だけを小さな部品に分けてください。…ブレインの道の部品は entry-order.ts だけを読み、
//   linkage-map.ts に届かないこと」）: ブレインの道の部品（brain-read-first.ts・BRAIN_READ_FIRST）が配列を読むようになり、連携の地図の全部（linkage-map.ts とその先）が
//   ブレインの入口から届く所（本番の関数・試験の取り込みの線 exam-scope.reach の BRAIN_ENTRIES）に入った。配列と型だけをここに分けた。
//   連携の地図（linkage-map.ts）はここから同じ名前で出し直す＝今の読み手（試験・scripts/lib/flow-placement.ts・棚卸し scripts/audit-flow-canon.ts）はそのまま。
//   決まり: このファイルはほかのファイルを読まない（型だけの取り込みも置かない＝試験の取り込みの線は型だけの取り込みも辿る）。
//     試験 app/lib/__tests__/brain-read-first.test.ts が「ブレインの入口から entry-order.ts に届き linkage-map.ts に届かない・このファイルの取り込みは0」を止める。
//   段（EntryStageId）は連携の地図の STAGES の id のうち入口の手が使う物だけ。STAGES にあるかは連携の地図の側が型で確かめる（EntryStageInStages・無い段を足すと tsc が止める）。
//   点検（entryOrderProblems）と人が読む md（formatEntryOrderMd）は LINKAGE_MAP・STAGES を読むので連携の地図に残した。
//
// ─────────────────────────────────────────────────────────────────────────────
// 入口の手の配列（ENTRY_ORDER）
// 2026-12-29 統括役（竹内さん 12/29 14時台「これちゃんとした配列にして」・KB P1 804474b2／5a831ec0「入口の並びの一番先は AIX-META からの RAG・一番早く」／
//   09dad6db「地図・木も AIX-META をフル活用」／498e7800「①状況の読み→②地図の位置→③木の枝→④その先とゴール→⑤統括の確かめの順→一手」／b3d3abd6 DB の1本化）。
//   形（決まり8 ①）: 順に行う手の列＋番をまたぐ繰り返し（書き戻し（今は ⑦）が次の番の ⓪ の鍵になる）。分かれ道は ⓪ の例外（最初の番・引けない・時間切れ）だけ。
//   決まり: ⓪ より後の手は全部 ⓪ の答えを読む（統括とブレインを別々に読ませない）。読むのは前の手だけ（⓪ だけは前の番の書き戻し（今は ⑦）を読む＝輪）。
//   files は今の本番の所・gap は今の本番が配列に届いていない所（null＝届いている）。形の案（⓪ の鍵・駅の決め方・入口の前後）は夜の試験の対で選ぶ（2bd2b56a）。
//   この配列の写しを他の表やコメントに作らない（人が読む形は formatEntryOrderMd）。試験: app/lib/__tests__/linkage-entry-order.test.ts
// 2026-12-29 16時台 統括役（竹内さん「AIX-METAとブレインの方が地図やツリーよりもさきやで／そうじゃないとちゃんとした判断できないので／そこからまたブレインにわたすなど」・
//   KB P1 253a706b・前の順の 804474b2・498e7800 は退役）: 統括役の前の配列はブレインを最後の一手にしか置かず、12時台の「統括やブレインを入り口にして地図やツリーいれる」を取りこぼしていた。
//   直し: ② ブレインの読み（今の番の AIX-META）を地図・木より前に入れる。③〜⑤ の地図・木・ゴールは指標（8fb3a5e7）＝ブレインの読みを鍵に引いた数だけを出し、
//   出す数・当たりの物差し・渡さない門（素朴な基準を超えない時は数を渡さない）を欄に持つ。一手は「ブレインに戻す」＝② の読みと ③〜⑤ の数と ⑥ の順でブレインが決める。
//   形（決まり8 ①）: 順に行う手の列のまま。ブレインは ② と一手の2回出る（読む→数を見て決める）。② の例外（最初の番・読みが間に合わない）は作る時に夜の試験の対で決める（推測で書かない）。
//   点検（entryOrderProblems）が止める: ② が無い・地図／木／ゴールが ② より前・② を読まない・指標の欄が無い・一手が ② と3つの数を読まない
export type EntryStepId = "aixmeta_rag" | "situation" | "brain_read" | "map_pos" | "tree" | "goal" | "check_order" | "act" | "aixmeta_writeback";
/** 指標の手（数だけを出す・どの一手もブレインが決める・8fb3a5e7）: 地図の位置・木の枝・その先とゴール */
export const ENTRY_INDICATORS: readonly EntryStepId[] = ["map_pos", "tree", "goal"];
/** 指標の欄（竹内さん 12/29「地図の部分は指標として使う」への統括役の約束: 出す数・当たりの物差し・基準を超えない時は渡さない門） */
export type EntryIndicator = {
  /** 出す数（数だけ・一手を勧めない） */
  serves: string;
  /** 当たりの物差し（毎朝測る所） */
  ruler: string;
  /** 渡さない門（素朴な基準を超えない時は数を渡さない・まだ無い時は「まだ無い」と書く） */
  gate: string;
};
/** 手の段（連携の地図の STAGES の id のうち入口の手が使う物だけ・足す時は STAGES にある id にする＝連携の地図の EntryStageInStages が型で止める） */
export type EntryStageId = "rag" | "conductor" | "read" | "combo" | "next";
export type EntryStep = {
  id: EntryStepId;
  /** 表示の番号（⓪〜⑦・一手） */
  no: string;
  label: string;
  stage: EntryStageId;
  /** どの手の答えを読むか（前の手だけ・⓪ は前の番の aixmeta_writeback だけ） */
  reads: readonly EntryStepId[];
  /** 鍵・置き場 */
  key: string;
  /** 今の本番の所（リポジトリの中のファイル・試験が実在を見る） */
  files: readonly string[];
  /** 連携の地図の行（LINKAGE_MAP の id・試験が実在を見る・無ければ空＝連携の地図に行が無い） */
  rows: readonly string[];
  /** 今の本番が配列に届いていない所（null＝届いている） */
  gap: string | null;
  /** 例外の時（⓪ は必須） */
  fallback?: string;
  /** 指標の欄（ENTRY_INDICATORS の手は必須・ほかの手は持たない） */
  indicator?: EntryIndicator;
};
export const ENTRY_ORDER: readonly EntryStep[] = [
  {
    id: "aixmeta_rag", no: "⓪", label: "AIX-META の RAG（番の頭・一番早く）", stage: "rag", reads: ["aixmeta_writeback"],
    key: "前の番の AIX-META（conversations.last_brain_meta の段階・お客様の型・気持ち・求めている事・温度感・押し引き）＋今のお客様の文 → 近い番の表 conductor_turn_vectors（竹内さんの過去の番）",
    files: ["app/lib/conductor-near-opinion-server.ts", "app/lib/brain-meta-load.ts"], rows: ["conductor.near", "rag.near_focus"],
    gap: "鍵は状況の文 v2 で AIX-META の把握が入っていない（#1890 built_off）・表の把握の埋まり 46%（9月より前は0・12/29）・番の頭でなく材料の途中で引く・同じ鍵の引きが1つの番で2回（入口の意見と入口の中の liveNearTurns）・鍵の時点が表（その番を読んだ後の読み）と番の頭（前の番の読み）でずれる（作業員W1 12/29）",
    fallback: "会話の最初の番（前の番の AIX-META が無い）は今の文と統括メタ（conductor-meta）を鍵にする／引けない・時間切れはブレインが ⓪ なしで今まで通り進む",
  },
  {
    id: "situation", no: "①", label: "状況の読み（統括の入口）", stage: "conductor", reads: ["aixmeta_rag"],
    key: "統括の入口の読み（conductor-intake）と統括メタ（conductor-meta）が ⓪ の近い番（その時竹内さんがどうしたか）を見て、今の状況・ステータス・お客様の型を読む",
    // 2026-12-30 統括役（#1770・#2066「今ある部品を全部どこかの手に置き」）: ブレインの材料の部品（part-reach の PART_ROWS）が読む地図の行で、どの手の rows にも無かった物を置いた
    //   （時系列の窓・前に送った文の照らし合わせ・話題の済み開き・今果たせる約束＝① の時間・約束・関係）。部品の手は scripts/lib/part-place.ts がこの rows から引く
    files: ["app/lib/conductor-intake.ts", "app/lib/conductor-meta.ts"], rows: ["conductor.intake", "read.timeline_wide", "read.exchange", "read.topic_state", "read.now_fulfillable"],
    gap: "入口は ⓪ の答えを読まない・入口の答えは材料を組み終えた所より中央 3.6秒遅れ（#2064 本番 785番）・入口の答えが締めに間に合った番 0/189（作業員W1 12/29）",
  },
  {
    id: "brain_read", no: "②", label: "ブレインの読み（今の番の AIX-META・地図と木より先）", stage: "read", reads: ["aixmeta_rag", "situation"],
    key: "ブレインがまず今の番を読む（今の番の AIX-META＝段階・お客様が求めている事・気持ち・温度感・押し引き・人物の型）・⓪ の近い番と ① の状況を読む・ここではまだ一手を決めない（253a706b）",
    files: ["app/lib/brain-core.ts", "app/lib/brain-layers.ts"], rows: ["read.brain", "read.seven"], // 2026-12-30 統括役（#1770）: 竹内さんの7つの欄と潜在の4欄（read.seven）は今の番の読み
    gap: "今の本番ではブレインは1回の呼び出しで、前の番の AIX-META と地図・木の行を同時に材料として読む＝地図の駅は決まり（apply-route-map）でブレインの読みより前に決まり、ブレインの読みを地図と木の鍵にする口が無い・地図の次の AIX が探す約束の返信を物件を送るへ引っぱった（#2055・当てはめの輪 12/28 探す約束の30番で道 P0 28→P1 13）",
  },
  {
    id: "map_pos", no: "③", label: "地図の位置（駅・分かれ道・細かい状態）", stage: "conductor", reads: ["aixmeta_rag", "situation", "brain_read"],
    key: "① の状況と ② のブレインの読み（今の番の AIX-META）を鍵に今の駅を決める・⓪ の近い番の駅も並べる（食い違えば両方を見せる）",
    // 2026-12-30 作業員W2（#2108・統括役の答え 12/30 9時台）: 判断の前に網を読む道の3行（連鎖・事実・近い番）も ③。⓪ は前の番の書き戻しだけを読む手で、
    //   今の番の駅と細かい状態（③ でできる物）で ⓪ の近い番を並べ直す NEAR_MAP_KEY を ⓪ に置くと「前の手だけを読む」が崩れる。read.route_substate は凍結（11/12）・off のまま残す
    files: ["app/lib/apply-route-map.ts", "app/lib/near-map-key.ts"], rows: ["read.route_map", "read.route_substate", "read.substate_chain", "read.substate_fact", "read.substate_near"],
    gap: "今の駅は決まり（apply-route-map）で決まり、ブレインの読みを鍵にしない・近い番の駅は並べ替えにだけ使う（NEAR_MAP_KEY 試験中）・駅の想定の1行は本番 off（STATION_EXPECT_LINE）",
    indicator: {
      serves: "今の駅・次の駅の割合（竹内さん本人の記録・数だけ・どの一手もブレインが決める）",
      ruler: "毎朝の地図の先読みの当たり（駅×場面の1手先・quality_daily・#1966）",
      gate: "素朴な基準（その駅で一番多い次の駅）を超えない段は次の駅の割合を渡さない（STATION_EXPECT_LINE の門・#1964・既定 off）",
    },
  },
  {
    id: "tree", no: "④", label: "木の枝", stage: "conductor", reads: ["aixmeta_rag", "brain_read", "map_pos"],
    key: "③ の駅と ② のブレインの読みから木の枝（map_tree_nodes）・⓪ の近い番がどの枝に進んだか",
    files: ["app/lib/map-tree-key.ts"], rows: [],
    gap: "連携の地図に行が無い・近い番の表に木の欄が無い・ブレインに届く口が無い（#2013）・渡さない門が無い",
    indicator: {
      serves: "枝ごとの割合・逆算の道 k=3 通りの割合（数だけ）",
      ruler: "同じ番でブレインの組と組の表を竹内さんの一手と並べる当たり（map-tree-both-hit@2・#2030）",
      gate: "まだ無い（当たりが素朴な基準を超えない時は数を渡さない門を作る）",
    },
  },
  {
    id: "goal", no: "⑤", label: "その先とゴール", stage: "conductor", reads: ["aixmeta_rag", "brain_read", "map_pos", "tree"],
    key: "⓪ の近い番の次に起きた事（next_act）と結末（outcome）・地図の次の一手（route-next-stone）",
    files: ["app/lib/route-next-stone.ts"], rows: [],
    gap: "連携の地図に行が無い・ブレインが読む次の一手は label の文1本（#2055・backplan_next_stone は本番3日で 0/77）・渡さない門が無い",
    indicator: {
      serves: "申込に届く割合と日数・手数（30日の内 X%）",
      ruler: "申込の見込みの当たり（申込30日の Brier で駅の段と全部の段を比べる・作業員W1 12/29）",
      gate: "まだ無い（駅の段の当たりが全部の段を上回らない時は数を渡さない門を作る）",
    },
  },
  {
    id: "check_order", no: "⑥", label: "統括の確かめの順", stage: "conductor", reads: ["aixmeta_rag", "situation", "brain_read", "map_pos", "tree", "goal"],
    key: "⓪〜⑤ を読んで、この番でブレインが確かめる順を選ぶ（P0 7d6fe3eb）",
    files: ["app/lib/check-order-wire.ts"], rows: ["conductor.check_order"],
    gap: "確かめの順は場面×状態の表から選ぶ・⓪〜⑤ の答えを読む口は無い",
  },
  {
    id: "act", no: "一手", label: "一手（ブレインに戻す・返信か AIX か・組と順番）", stage: "combo", reads: ["aixmeta_rag", "situation", "brain_read", "map_pos", "tree", "goal", "check_order"],
    key: "ブレインに戻す: ② の読みと ③〜⑤ の数（指標）と ⑥ の順で、ブレインが返信か AIX か・AIX の種類とピッカー・返信と AIX の組と順番を決める（P0 9eb6aa9c）",
    files: ["app/lib/brain-core.ts"], rows: ["read.brain", "conductor.combo", "read.ack_confirm", "conductor.aix_desk"], // 2026-12-30 統括役（#1770）: 了承の番の約束を果たす AIX の道・AIX の統括（どのボタン×ピッカー・差し戻し）は一手
    gap: "今の本番は ② の読みと一手が同じ1回の呼び出し（読んでから数を見て決める形になっていない）・⓪ の近い番の竹内さんの一手が届く口は入口の意見の1行（conductor.near）だけ・表と match_conductor_focus は組の型（actual.shape・1,563/1,578行）を持つが、読む側の NearTurnRow（conductor-near-opinion.ts）が route・aix・picker だけを取る＝⓪ から返信と AIX の組は届かない（作業員W1・W2 12/29）",
  },
  {
    id: "aixmeta_writeback", no: "⑦", label: "AIX-META の書き戻し（次の番の ⓪ の鍵）", stage: "next", reads: ["aixmeta_rag", "act"],
    key: "番の終わりにブレインが今の番の AIX-META を書く（conversations.last_brain_meta＝次の番の ⓪ の鍵）・竹内さんの番は把握・駅・一手つきで近い番の表へ（⓪ が引く元）",
    files: ["app/lib/brain-core.ts", "app/lib/conductor-turn-vectors-server.ts"], rows: [],
    gap: "近い番の表の元は竹内さん本人の送信だけ（夜の係は毎晩回る・12/28 から本人の送信は0通＝今の状況の番が増えない・12月の返信の番のうち本人は 8%・作業員W1 12/29）",
  },
];
