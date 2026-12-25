// app/lib/aix-gap-topics.ts（純関数・DB/ネットに触れない）— 2026-12-09 作業員D: scripts/lib から移した（ブレインの AIX の欠けの見張り aix-missing-brain と同じ話題の表を使うため・scripts/lib/aix-gap-topics.ts は同じ物を出し直すだけ）
// 2026-12-08 作業員L2（竹内さん 12/08 20:30・KB 379f3ca0 の③）: 「合う AIX が無い場面」を実データから見つける道具の読み。
//   竹内さんの絶対的な考え方（P0）: スタッフだけが知る情報は AIX で送る。なのにスタッフが手打ちで「確かめた事実」を送っている番は、
//   (a) 合う AIX はあるのに使われていない か (b) 合う AIX がそもそも無い のどちらか。(b) が竹内さんに選んでもらう提案（new_picker／new_aix）。
//   型 A: スタッフの手打ち（AIX なし）に「スタッフだけが知る事実の印」がある番
//   型 B: 型 A のうち、AI の下書きは約束・推測の言葉（確認させて頂きます・かと思います）だった番（＝返信の番ではなかった証拠が強い）
//   話題ごとに束ね、今ある AIX の細目で覆われる話題は「AIX があるのに手打ち」（提案しない・数だけ）、覆われない話題だけ提案にする。
//   他の道具との重なり: find-brain-gaps（G1〜G6＝ブレインの判断の穴・押された AIX が基準）・analyze-diffs（下書きと実送信の差）・
//   corpus2skill（テンプレートの言い回し）とは見る物が違う（ここは「AIX が押されなかった手打ちの事実」だけ）。

/** スタッフだけが知る事実の印（確かめた結果を伝える言い方）。約束（確認させて頂きます）は含めない */
export const STAFF_FACT_RE = new RegExp([
  "(?:管理会社|オーナー|大家|元付|業者)(?:様|さん)?(?:に|へ)?(?:確認|問い合わせ|問合せ|お問い合わせ|聞い)(?:致し|いたし|させて(?:頂|いただ)き|し)?(?:まし)?た(?:ところ|結果|が|ら)",
  "確認(?:が)?取れ(?:まし)?た",
  "確認(?:致し|いたし|させて(?:頂|いただ)き|し)ましたところ",
  "交渉(?:致し|いたし|させて(?:頂|いただ)き|し)ましたところ",
  "(?:撮影|現地で確認)(?:致し|いたし|させて(?:頂|いただ)き|し)ました",
  // 2026-12-08 30日の手打ち 867通を読んで足した: 「管理会社に確認させていただき、…との事です」「確認させていただきましたが…ございませんでした」
  "(?:管理会社|オーナー|大家|元付|担当者)[^。！!\n]{0,20}(?:より|から|に確認|に問い合わせ|に交渉)[^\n]{0,80}との(?:こと|事|ご返答|ご返事|回答)",
  "(?:確認|交渉)させて(?:頂|いただ)き(?:まし)?た(?:が|ところ)",
  "(?:探|お探し)させて(?:頂|いただ)きましたが",
].join("|"));

/** 下書きが約束・推測だった印（型 B） */
export const DRAFT_PROMISE_GUESS_RE = /確認(?:させて(?:頂|いただ)きます|致します|いたします|して(?:参り|まいり)ます)|(?:か|の)と思(?:います|われます)|可能性が(?:ございます|あります)|はず(?:です|でございます)/;

export type GapTopic = { key: string; label: string; re: RegExp; coveredBy: string | null };

/**
 * 話題と、それを覆う今の AIX の細目（check_pattern 等）。null＝今ある AIX で覆えない話題（提案の候補）。
 * 並びは強い順（最初に当たった1つに束ねる）。
 */
export const GAP_TOPICS: GapTopic[] = [
  { key: "vacancy", label: "募集状況・空き", re: /募集(?:中|終了|が終わ|停止|再開)|募集に出て(?:い)?ない|(?:募集)?サイトに掲載(?:されて(?:い)?ない|がございません)|空(?:き|室)(?:が|は)?(?:ござい|あり|出)|申込(?:が)?(?:入|はい)って/, coveredBy: "availability" },
  { key: "room_vacancies", label: "募集中の号室", re: /号室(?:が|も)?(?:募集|空)/, coveredBy: "room_vacancies" },
  { key: "move_in", label: "入居可能日・退去日", re: /入居(?:可能|日|でき)|退去(?:予定|日)|クリーニング/, coveredBy: "mgmt_move_in" },
  { key: "initial_cost", label: "初期費用・見積", re: /初期費用|見積|敷金|礼金|仲介手数料/, coveredBy: "mgmt_initial_cost" },
  { key: "rent_negotiation", label: "家賃の交渉", re: /(?:家賃|賃料)[^。\n]{0,12}(?:交渉|下げ|値下)/, coveredBy: "mgmt_rent_negotiation" },
  { key: "screening", label: "審査", re: /審査/, coveredBy: "mgmt_screening" },
  { key: "guarantor", label: "保証会社・保証人", re: /保証(?:会社|人)/, coveredBy: "mgmt_guarantor" },
  { key: "pet", label: "ペット", re: /ペット|犬|猫/, coveredBy: "mgmt_pet" },
  { key: "parking", label: "駐車場・駐輪場", re: /駐車場|駐輪場|バイク置/, coveredBy: "mgmt_parking" },
  { key: "two_person", label: "二人入居", re: /二人入居|2人入居|ルームシェア|同居/, coveredBy: "mgmt_two_person" },
  { key: "occupant", label: "入居者の条件", re: /(?:学生|高齢|外国籍|生活保護|法人)[^。\n]{0,10}(?:可|不可|入居)/, coveredBy: "mgmt_occupant" },
  { key: "lifeline", label: "ライフライン", re: /(?:電気|ガス|水道)(?:の)?(?:開栓|開通|契約|会社)|プロパン|都市ガス/, coveredBy: "mgmt_lifeline" },
  { key: "interior_photo", label: "室内写真・動画", re: /室内(?:写真|動画|の写真)|写真(?:を)?撮/, coveredBy: "interior_photo" },
  { key: "equipment", label: "設備", re: /エアコン|コンロ|IH|独立洗面|洗浄便座|ウォシュレット|宅配ボックス|オートロック|浴室乾燥|追い焚き|追焚|インターネット|ネット無料|Wi-?Fi|室内洗濯機|エレベーター|モニター付/, coveredBy: "mgmt_equipment" },
  { key: "contract_terms", label: "契約の条件（更新・解約・短期）", re: /更新料|解約|短期解約|違約金|契約期間|定期借家/, coveredBy: "mgmt_contract_terms" },
  { key: "surroundings", label: "周辺環境", re: /周辺|近く(?:に|の)(?:スーパー|コンビニ|駅)|治安/, coveredBy: "mgmt_surroundings" },
  { key: "viewing", label: "内覧の日程・可否", re: /内覧|内見/, coveredBy: "viewing" },
  { key: "search_result", label: "探した結果（募集なし・これだけ）", re: /(?:探|お探し)させて(?:頂|いただ)きましたが|募集(?:は|が)?(?:ございません|御座いません)でした|(?:\d|[一二三])部屋のみ/, coveredBy: "property_send" },
  { key: "attached_service", label: "付帯の加入・費用（外せるか）", re: /害虫|消毒|24時間|コールセンター|安心(?:サポート|入居)|加入(?:が)?必須/, coveredBy: "mgmt_initial_cost" },
  // ↓ 今ある AIX の細目で覆えない話題（提案の候補）。足す時は実際の手打ちを読んでから
  { key: "interior_color", label: "内装の色・床材（カラーバリエーション）", re: /床(?:材|の色|色)|色味|カラーバリエーション|ホワイト調|建具/, coveredBy: null },
  { key: "room_position", label: "部屋の位置（何階・どちら側・角部屋）", re: /[0-9０-９]+階のお部屋|反対側のお部屋|大通り|角部屋|(?:道路|線路)側/, coveredBy: null },
  { key: "room_size", label: "部屋の広さ・帖数の確かめ", re: /[0-9０-９.]+\s*帖でお間違い|帖数|洋室の大きさ|広さ(?:を|に)?確認/, coveredBy: null },
  { key: "noise", label: "騒音・防音・上下階", re: /騒音|防音|音(?:が|は)(?:響|気にな)|上(?:の)?階の方|隣(?:の)?部屋の方/, coveredBy: null },
  { key: "sunlight", label: "日当たり・向き・眺望", re: /日当たり|南向き|北向き|東向き|西向き|眺望|採光/, coveredBy: null },
  { key: "furniture", label: "家具家電・残置物", re: /家具|家電|残置物|前の入居者の/, coveredBy: null },
  { key: "key_exchange", label: "鍵・鍵交換", re: /鍵(?:の)?交換|スマートロック|カードキー|合鍵/, coveredBy: null },
  { key: "insurance", label: "火災保険", re: /火災保険|家財保険/, coveredBy: null },
  { key: "garbage", label: "ゴミ出し・共用部", re: /ゴミ(?:出し|置き場|捨て)|共用部|管理人/, coveredBy: null },
  { key: "renovation", label: "リフォーム・工事・修繕", re: /リフォーム|リノベ|工事|修繕|張り替え|交換予定/, coveredBy: null },
];

export function gapTopicOf(text: string): GapTopic | null {
  const t = String(text ?? "").normalize("NFKC");
  // 文の中で先に出てくる話題を採る（「床材の色味…内覧時にご確認ください」は床材。同じ位置なら表の順）
  let best: GapTopic | null = null, at = Infinity;
  for (const g of GAP_TOPICS) { const m = g.re.exec(t); if (m && m.index < at) { best = g; at = m.index; } }
  return best;
}

export type GapTurn = { id: number | string; conversationId: string; at: string; staffTexts: string[]; staffAixCount: number; draft: string | null };
export type GapHit = { kind: "A" | "B"; topic: GapTopic | null; turn: GapTurn; factText: string };

/** 1番を読む: 手打ちの事実（型 A）か、さらに下書きが約束・推測だったか（型 B）。AIX が押された番・事実の印が無い番は null */
export function readGapTurn(turn: GapTurn): GapHit | null {
  if (turn.staffAixCount > 0) return null;
  const factText = turn.staffTexts.map((s) => String(s ?? "").normalize("NFKC")).find((s) => STAFF_FACT_RE.test(s));
  if (!factText) return null;
  const kind = turn.draft && DRAFT_PROMISE_GUESS_RE.test(turn.draft.normalize("NFKC")) ? "B" : "A";
  // 話題は事実の印がある文（とその次の文）で先に決める（同じ通の挨拶・別の話の文に引かれない・「床材の色味…内覧時にご確認ください」を内覧と読まない）
  const sents = factText.split(/(?<=[。！!？?\n])/);
  const i = sents.findIndex((x, k) => STAFF_FACT_RE.test(x) || STAFF_FACT_RE.test(x + (sents[k + 1] ?? "")));
  const near = i >= 0 ? sents.slice(Math.max(0, i), i + 2).join("") : factText;
  return { kind, topic: gapTopicOf(near) ?? gapTopicOf(factText), turn, factText };
}

/** 例に残す形: 物件名・号室・URL・電話・お名前を伏せて60字 */
export function maskGapExample(text: string): string {
  return String(text ?? "")
    .replace(/【[^】]{1,40}】/g, "【物件名】")
    .replace(/[0-9０-９]{1,5}\s*号室/g, "〇〇号室")
    .replace(/https?:\/\/[^\s　]+/g, "（URL）")
    .replace(/0\d{1,4}[-ー－]?\d{1,4}[-ー－]?\d{3,4}/g, "（電話番号）")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "（メール）")
    .replace(/[A-Za-z一-龠ぁ-んァ-ヶー]{1,10}(さん|様)/g, "〇〇$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export type GapBucket = { topicKey: string; label: string; coveredBy: string | null; a: number; b: number; conversations: number; examples: Array<{ c8: string; at: string; kind: "A" | "B"; staff: string; draft: string | null }> };

/** 話題ごとに束ねる（会話の数も数える・例は型 B を先に最大 maxEx 件） */
export function bucketGaps(hits: ReadonlyArray<GapHit>, maxEx = 5): GapBucket[] {
  const by = new Map<string, { b: GapBucket; convs: Set<string>; ex: GapHit[] }>();
  for (const h of hits) {
    const key = h.topic?.key ?? "other";
    const cur = by.get(key) ?? { b: { topicKey: key, label: h.topic?.label ?? "（話題の語が無い）", coveredBy: h.topic?.coveredBy ?? null, a: 0, b: 0, conversations: 0, examples: [] }, convs: new Set<string>(), ex: [] };
    if (h.kind === "B") cur.b.b++; else cur.b.a++;
    cur.convs.add(h.turn.conversationId);
    cur.ex.push(h);
    by.set(key, cur);
  }
  return [...by.values()].map(({ b, convs, ex }) => ({
    ...b,
    conversations: convs.size,
    examples: [...ex].sort((x, y) => (x.kind === y.kind ? 0 : x.kind === "B" ? -1 : 1)).slice(0, maxEx).map((h) => ({
      c8: h.turn.conversationId.slice(0, 8), at: h.turn.at.slice(0, 16), kind: h.kind, staff: maskGapExample(h.factText), draft: h.turn.draft ? maskGapExample(h.turn.draft) : null,
    })),
  })).sort((x, y) => (y.a + y.b) - (x.a + x.b));
}

/** 提案にする束: 今の AIX で覆えない話題で、30日に3番以上・2会話以上。（話題の語が無い）束は提案しない（目で読む表に出すだけ） */
export function proposableBuckets(buckets: ReadonlyArray<GapBucket>, minTurns = 3, minConvs = 2): GapBucket[] {
  return buckets.filter((b) => b.coveredBy === null && b.topicKey !== "other" && b.a + b.b >= minTurns && b.conversations >= minConvs);
}

/** aix_feature_suggestions の1行（竹内さんが選ぶ）。既に同じ題の提案が pending／dismissed にあれば呼ぶ側で足さない */
export function suggestionRowOf(b: GapBucket, days: number): Record<string, unknown> {
  return {
    suggestion_type: "new_picker",
    action_type: "property_check_result",
    suggested_title: `【物件確認した】に「${b.label}」のピッカー（合う AIX が無い場面）`.slice(0, 60),
    description: `過去${days}日、スタッフが確かめた「${b.label}」の事実を手打ちで送った番が ${b.a + b.b}番（${b.conversations}会話）。今の AIX に合う細目が無い。うち ${b.b}番は AI の下書きが約束・推測だった（返信の番ではなかった）。`,
    reason: "スタッフだけが知る情報は AIX で送る（竹内さんの絶対的な考え方）。合う AIX が無いと手打ちか返信の推測になる",
    evidence_count: b.a + b.b,
    example_diffs: b.examples,
    status: "pending",
    proposal_category: "aix_gap",
    implementation_notes: JSON.stringify({ from: "scripts/find-aix-gaps.ts", topic: b.topicKey, a: b.a, b: b.b, conversations: b.conversations }),
  };
}
