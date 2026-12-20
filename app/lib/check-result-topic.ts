// app/lib/check-result-topic.ts — スタッフが確かめた「結果の文」そのものから AIX【物件確認した】のピッカーを読む（純関数・画面から import してよい・import なし）
//
// 2026-12-12 作業員R2（統括役の型0＝judge:aix_not_reply・竹内さん KB 207387d6「管理会社に確認した結果は AIX から送る」・9c749549・408cf7bb）。
//   なぜ: 型0 の誘い（check-result-offer.ts・CHECK_RESULT_AIX_OFFER／STAFF_RESULT_TYPED_NUDGE）は、話題をお客様の問いの語彙
//   （action-ledger.confirmObjectFromCustomerTurn）で読んでいた。結果の文はお客様の問いと話題がずれる事が多く、30日の手打ちの結果38通で
//   正 17・誤 14・無し 7（「鍵交換を外せるか交渉→設備について」「害虫防除の施工費を省く交渉→退去予定日について」「床の色→設備について」
//   「募集に出ていない→確認した→募集状況について（スタッフは 物件確認した→物件なかった を使う・60日の AIX 送信で mgmt_availability は0通）」）。
//   ここは結果の文だけを1文ずつ見て決める。読めない時は null（呼び出し側が次の読みに落とす）。見積書の定型の文は話題に数えない。
// 採る順（60日の AIX【物件確認した】の送信 229通でスタッフが選んだピッカーに合わせた）:
//   1文の中: ①交渉・駐車場（初期費用の項目を外す・家賃・敷礼・駐車場の空き）→②募集状況→③その他の管理会社の項目
//   文と文の間: 駐車場 → 募集状況（物件あった／物件なかった／部屋の数）→ 交渉 → その他
//     （物件あった の決め＝AIX_PICKERS「入居日・設備の質問もこの報告に添える」・募集中の報告に鍵交換の交渉を添えた送信もスタッフは 物件あった）
// 当て: scripts/audit-check-result-topic.ts（30日の手打ちの結果を目読みの正解と比べる・60日の AIX の送信の実際のピッカーと比べる）。

export type ResultTopicPick = { topic: string; checkPattern: string | null };

/** 見積書・割引の定型（AIX の見積書の文・同封の案内）。この文の「割引」「初期費用」は交渉の結果ではない */
const ESTIMATE_BOILERPLATE_RE = /御?見積書|お見積|節約出来|割引しました|割引させて頂いた|割引させていただいた|初期費用さらに|初期費用[:：]|日割|スモ割|酢もわり|仲介手数料[0-9,０-９]+円のみ/;
/** 文の中の「募集」の結果（物件確認した の 物件あった／物件なかった／部屋の数） */
const VACANCY_RE = /募集(?:中|して|に出て|に出てい|が?終了|サイト|に?出ておりません|状況)|掲載(?:され|がござ|消え|して)|空き(?:部屋|状況|が?ござ|あり|なし)|空室|満室|お申し?込み?(?:が)?(?:入って|はいって)おりまして?(?:募集)?/;
const VACANCY_NONE_RE = /出ていない|出ておりません|終了|ございません|ございませんでした|ありません|おりません|満室|消えて|掲載されていない|掲載(?:が)?ない|空きなし|空きがない/;
/** 「1Kのお部屋のみ募集中」「4階のみ」「105号室の1部屋のみ」（「小型犬1匹のみ」は数えない） */
const ONLY_ROOM_RE = /(?:お部屋|部屋|号室|階|タイプ)(?:の)?(?:[0-9０-９一二三]部屋)?のみ|のみ募集/;

type Rule = { re: RegExp; topic: string; cp: string; skipEstimate?: boolean };
/** ① 交渉・駐車場（1文の中では募集状況より先: 「申込が入っており家賃の減額は考えていない」は家賃の交渉・「駐車場の空き状況」は駐車場） */
const FIRST_RULES: ReadonlyArray<Rule> = [
  // 初期費用の項目を外す交渉（鍵交換・消毒・害虫防除・24時間コールセンター・パッケージ）＝確認した→初期費用について（管理会社交渉）
  { re: /(?:鍵交換|消毒|抗菌|害虫|防除|消臭|コールセンター|サポート(?:費|料|サービス|プラン)?|安心入居|パッケージ|付帯|ハウスクリーニング)[^。]*?(?:外|省|抜|ぬけ|ぬか|はず|取り外|必須|加入|不要|カット|なし|無し|なく)|(?:外せる|省く|抜ける|ぬける|はずせる|取り外)[^。]*?(?:鍵交換|消毒|害虫|コールセンター|パッケージ)/, topic: "初期費用の交渉", cp: "mgmt_initial_cost" },
  { re: /家賃[^。]{0,12}(?:減額|値下げ|値引|下げ|交渉)|(?:減額|値下げ)[^。]{0,6}家賃/, topic: "家賃の交渉", cp: "mgmt_rent_negotiation" },
  { re: /(?:敷金|礼金|敷礼|初期費用|仲介手数料)[^。]{0,12}(?:減額|値下げ|割引|なし|無し|0円|交渉|免除)|(?:減額|割引)[^。]{0,8}(?:敷金|礼金)/, topic: "初期費用", cp: "mgmt_initial_cost", skipEstimate: true },
  // 代表・管理会社の割引の許可（見積書を改めて送る文でも結果そのもの）
  { re: /割引(?:の)?許可|(?:代表|オーナー|管理会社)[^。]{0,8}(?:交渉|確認)[^。]{0,24}割引/, topic: "初期費用", cp: "mgmt_initial_cost" },
  { re: /駐車場|駐輪場|バイク置|コインパーキング|月極/, topic: "駐車場", cp: "mgmt_parking" },
];
/** ③ その他の管理会社の項目（募集状況の後） */
const OTHER_RULES: ReadonlyArray<Rule> = [
  { re: /審査(?:継続|否決|落|に落|結果|が?通|不可|NG)/, topic: "審査", cp: "mgmt_screening" },
  { re: /[0-9０-９一二三]番手|審査承認|お?申し?込み?(?:の)?キャンセル|キャンセルの?(?:ご)?連絡|お?申し?込み?(?:が)?(?:入って|はいって)いる(?:か|状況)/, topic: "申込状況", cp: "mgmt_application_status" },
  { re: /(?:入居|ご入居)(?:可能)?(?:日|時期)|(?:入居|ご入居)[^。]{0,10}(?:可能|難しい|出来|でき)|清掃[^。]{0,8}(?:要|かか)/, topic: "入居日", cp: "mgmt_move_in" },
  { re: /床(?:色|の色|材)|(?:ホワイト|ダーク|ブラウン|白|茶|木目)[^。]{0,4}(?:調)?の?床|フローリング(?:の)?色|カラーバリエーション/, topic: "床の色", cp: "mgmt_floor_color" },
  { re: /(?:ペット|犬|猫)[^。]{0,14}(?:飼育|飼え|可|不可|相談)|(?:飼育)[^。]{0,8}(?:ペット|犬|猫)/, topic: "ペット", cp: "mgmt_pet" },
  { re: /保証会社/, topic: "保証会社", cp: "mgmt_guarantor" },
  { re: /違約金|退去時の?クリーニング|フリーレント|短期解約|法人契約/, topic: "契約の条件", cp: "mgmt_contract_terms" },
  { re: /エレベーター|エアコン|洗濯機|照明|インターネット|ネット回線|宅配(?:ボックス|BOX)|オートロック|独立洗面|追い焚き|浴室乾燥|コンロ/, topic: "設備", cp: "mgmt_equipment" },
];

/** 文に分ける（改行・句点・！？） */
function sentencesOf(text: string): string[] {
  return String(text ?? "").normalize("NFKC").split(/\n|(?<=[。！!？?])(?![。！!？?])/).map((x) => x.trim()).filter(Boolean);
}

/** 1文の募集状況（物件あった／物件なかった／募集中の部屋の数）。募集の語が無ければ null。決まらない時は checkPattern null */
export function vacancyPickOfSentence(s: string): ResultTopicPick | null {
  if (!VACANCY_RE.test(s)) return null;
  if (ONLY_ROOM_RE.test(s) && !VACANCY_NONE_RE.test(s)) return { topic: "募集中の部屋", checkPattern: "room_vacancies" };
  if (VACANCY_NONE_RE.test(s)) return { topic: "募集状況", checkPattern: "unavailable" };
  if (/募集中|空きあり|募集して(?:おり|い)/.test(s)) return { topic: "募集状況", checkPattern: "available" };
  return { topic: "募集状況", checkPattern: null };
}

function firstRule(rules: ReadonlyArray<Rule>, t: string, est: boolean): ResultTopicPick | null {
  const r = rules.find((x) => !(x.skipEstimate && est) && x.re.test(t));
  return r ? { topic: r.topic, checkPattern: r.cp } : null;
}

/** 1文の話題（①交渉・駐車場 → ②募集状況 → ③その他）。読めなければ null */
export function resultTopicOfSentence(s: string): ResultTopicPick | null {
  const t = String(s ?? "").normalize("NFKC");
  if (!t.trim()) return null;
  const est = ESTIMATE_BOILERPLATE_RE.test(t);
  return firstRule(FIRST_RULES, t, est) ?? vacancyPickOfSentence(t) ?? firstRule(OTHER_RULES, t, est);
}

const VACANCY_PATTERNS: ReadonlySet<string> = new Set(["available", "unavailable", "room_vacancies"]);
const NEGOTIATION_PATTERNS: ReadonlySet<string> = new Set(["mgmt_initial_cost", "mgmt_rent_negotiation"]);

/**
 * 結果の文（スタッフが打った文・AIX の文）から話題とピッカーを読む。挨拶・受け止め・見積書の案内の文は読めずに飛ぶ。
 * 文と文の間の順: 駐車場 → 募集状況（ピッカーが決まった物）→ 交渉 → その他の項目 → 募集状況（ピッカーが決まらない物）。
 */
export function resultTopicPickOf(text: string | null | undefined): ResultTopicPick | null {
  const picks = sentencesOf(String(text ?? "")).map(resultTopicOfSentence).filter((p): p is ResultTopicPick => !!p);
  const by = (f: (cp: string | null) => boolean) => picks.find((p) => f(p.checkPattern)) ?? null;
  return by((cp) => cp === "mgmt_parking")
    ?? by((cp) => !!cp && VACANCY_PATTERNS.has(cp))
    ?? by((cp) => !!cp && NEGOTIATION_PATTERNS.has(cp))
    ?? by((cp) => !!cp)
    ?? picks[0] ?? null;
}
