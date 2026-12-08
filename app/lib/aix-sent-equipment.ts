// app/lib/aix-sent-equipment.ts（純関数・DB/ネットに触れない・画面とサーバーの両方から import）
// 2026-12-08 作業員L2（竹内さん 12/08 20:30 の決定 KB 379f3ca0・会話の実物は頭8字 3bc32fb5）:
//   お客様「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」＝送った物件の中の設備の有無を聞かれた番。
//   AIX【物件について】→「設備について」（property_check_result の check_pattern=sent_equipment・募集号室について room_vacancies と同じ入れ物）。
//   事実（どの物件に設備があるか）はスタッフが資料で確かめて選んだ物だけ。言い回しは決まった文（LLM 0回・KB ba576baf の①②）。
// 文の型は SENT_EQUIPMENT_TEXT の1か所だけ（竹内さんの答え待ちの①資料に記載が無い物件の扱い・②全部なしの時の続きの1文を、ここだけ差し替えれば済むように）。

export const SENT_EQUIPMENT_CHECK_PATTERN = "sent_equipment" as const;
export const SENT_EQUIPMENT_PICKER_LABEL = "設備について";

/** 物件ごとの答え（スタッフが資料で確かめて選ぶ） */
export type SentEquipmentAnswer = "has" | "none" | "unknown";
export const SENT_EQUIPMENT_ANSWER_LABEL: Record<SentEquipmentAnswer, string> = { has: "あり", none: "なし", unknown: "資料に無い" };
export type SentEquipmentItem = { name: string; answer: SentEquipmentAnswer };

/**
 * 文の型（1か所の定数）。{equip} は設備の名前。
 *   竹内さんの答え（12/08 夜）:
 *   ① 資料に設備の記載が無い物件は文に入れない（その物件は送った後に「確認した→設備について」mgmt_equipment へ進む案内を出す）
 *   ② 送った物件に1つも無かった時は「探し直してお送りします」の約束まで書く（約束の後は今ある探す約束の流れ＝行動台帳・物件ピックアップした）
 */
//   ⚠ 頭は「お送りさせて頂いた」（「お送りさせて頂きました」にすると行動台帳が物件を送った完了と読み、②の探す約束が台帳に乗らない・試験で確かめた）
export const SENT_EQUIPMENT_TEXT = {
  /** あり の物件がある時の頭（続けて物件名を1行ずつ） */
  hasHead: "お送りさせて頂いたお部屋の中ですと、{equip}付きのお部屋は",
  hasItemPrefix: "🌟",
  hasTail: "となります😊！！",
  /** あり が1件も無い時 */
  noneLine: "お送りさせて頂いたお部屋の中ですと、{equip}付きのお部屋はございませんでした🙇‍♂️",
  /** ② 全部なしの時の約束（探し直してお送りする） */
  noneFollow: "{equip}付きのお部屋で改めてお探しして、ピックアップでき次第お送りさせて頂きます😊！！",
  /** 締め（誘導の選択・あり がある時だけ） */
  closeViewing: "気になるお部屋ございましたらご内覧のご案内させて頂きます😊！！",
  closeApply: "気になるお部屋ございましたら先にお申込みでお部屋抑えて内覧もできます😊！！",
  closeNone: "",
} as const;

/**
 * 2026-12-09 作業員L2（統括役の頼み「竹内さんの実際の送り方に合わせる」・スイッチ SENT_EQUIPMENT_TEXT_V2・既定 off）:
 *   この場面（送った物件の中の設備を聞かれた番）の竹内さん（書き手A）の実送信は 30日で0通・200日でも0通（似た形は 09/17 の1通
 *   「お送りさせて頂いたお部屋の中で\n〇〇は白基調のお部屋となります😊！！」＝聞かれる前に足した1行）。場面の文では線が引けないので、
 *   型の部品ごとに、竹内さんの手書き（200日・AIX でない 2,501通）で過半数が使う言い方に揃えた（過半数でない部品は今のまま）:
 *   - 頭「お部屋の中で」15通／「中ですと」0通 → 「お送りさせて頂いたお部屋の中で、」
 *   - 結び「となります！！」582通／「となります😊！！」131通 → 絵文字なし
 *   - 探す約束「ピックアップ出来次第」73/73（「でき次第」0）・その後「お送りさせて頂きます！！」46/59（😌10・😊3）・
 *     「新たにピックアップ」34通／「改めてお探し・ピックアップ」8通 → 「{equip}付きのお部屋新たにピックアップ出来次第お送りさせて頂きます！！」
 *   - 内覧の締め「ご都合よろしいお日にちにご案内させて頂きます」98通／「ご内覧のご案内」0通・頭は「お気に召されましたら」44／「お気に召されたお部屋」33
 *     （頭は最多だが過半数に届かない＝最多の形）・「ご案内させて頂きます！！」226／339 → 絵文字なし
 *   - 申込の締め「お気に召されましたらお申込しお部屋抑えさせて頂きます」約47通（「お申込みし」約19・「先にお申込み」3）
 *   - 「ございませんでした🙇‍♂️」は竹内さんの手書きで3通だけ（御座2・ござ1）＝線が引けないので今のまま
 *   - 「記載無しは確認した」は文に入れない（今のまま・資料に無い物件は送った後に 確認した→設備について へ）。比べる実送信が0通
 *   ⚠ 頭は「お送りさせて頂いた」のまま（完了と読まれない形）。探す約束が行動台帳に乗るかはテストで確かめる
 */
export const SENT_EQUIPMENT_TEXT_V2: { [K in keyof typeof SENT_EQUIPMENT_TEXT]: string } = {
  hasHead: "お送りさせて頂いたお部屋の中で、{equip}付きのお部屋は",
  hasItemPrefix: "🌟",
  hasTail: "となります！！",
  noneLine: "お送りさせて頂いたお部屋の中で、{equip}付きのお部屋はございませんでした🙇‍♂️",
  noneFollow: "{equip}付きのお部屋新たにピックアップ出来次第お送りさせて頂きます！！",
  closeViewing: "お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！",
  closeApply: "お気に召されましたらお申込しお部屋抑えさせて頂きます！！",
  closeNone: "",
};

const fill = (tpl: string, v: { equip?: string; names?: string }): string =>
  tpl.replace(/\{equip\}/g, v.equip ?? "").replace(/\{names\}/g, v.names ?? "");

/** 設備の名前を整える（「付き」「付」「あり」「有り」「の部屋」等の尾を落とす） */
export function normalizeEquipmentName(raw: string | null | undefined): string {
  let s = String(raw ?? "").normalize("NFKC").replace(/[\s　]+/g, "").trim();
  s = s.replace(/[「」『』"'“”]/g, "");
  for (let i = 0; i < 3; i++) s = s.replace(/(?:の?お?部屋|物件)$/, "").replace(/(?:付き|付|つき|あり|有り|有|完備)$/, "");
  return s.slice(0, 30);
}

/**
 * お客様の問いから設備の名前を拾う（画面の先入れ用・スタッフが直せる）。拾えなければ空。
 *   実物: 「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」→ 温水洗浄便座
 */
const KNOWN_EQUIPMENT = [
  "温水洗浄便座", "ウォシュレット", "浴室乾燥機", "浴室乾燥", "追い焚き", "追焚き", "追い炊き", "独立洗面台", "洗面所独立", "宅配ボックス", "宅配BOX", "オートロック",
  "エアコン", "室内洗濯機置場", "洗濯機置場", "バストイレ別", "バス・トイレ別", "食洗機", "食器洗い乾燥機", "IHコンロ", "ガスコンロ", "2口コンロ", "3口コンロ", "システムキッチン",
  "カウンターキッチン", "インターネット無料", "ネット無料", "Wi-Fi", "WiFi", "床暖房", "モニター付きインターホン", "モニタ付きインターホン", "TVモニター付インターホン", "ディンプルキー",
  "ウォークインクローゼット", "シューズボックス", "ロフト", "バルコニー", "ベランダ", "駐輪場", "バイク置場", "エレベーター", "防犯カメラ", "浴室換気乾燥機", "ミストサウナ", "トランクルーム",
  "家具付き", "家電付き", "照明付き", "フローリング", "角部屋", "2階以上", "南向き", "ペット可",
] as const;
export function equipmentFromQuestion(text: string | null | undefined): string {
  const t = String(text ?? "").normalize("NFKC");
  const hits = KNOWN_EQUIPMENT.filter((w) => t.includes(w.normalize("NFKC")));
  if (hits.length) return normalizeEquipmentName(hits.sort((a, b) => b.length - a.length)[0]);
  // 「〇〇付き（の部屋）」「〇〇ある部屋」の〇〇（漢字・カナ・英字の並び）
  const m = /([一-龥ァ-ヶーA-Za-z0-9・]{2,16})(?:付き|付|つき)(?:の)?(?:お?部屋|物件)?/.exec(t);
  return m ? normalizeEquipmentName(m[1]) : "";
}

/** 物件名の並び（同じ名前は1回・名前の中の「・」は崩さない） */
function uniqNames(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of names) { const k = n.trim(); if (k && !seen.has(k)) { seen.add(k); out.push(k); } }
  return out;
}

/** 送る前の確かめ（足りない時は画面の言葉で返す・足りていれば null） */
export function sentEquipmentInputError(i: { equipment: string; items: ReadonlyArray<SentEquipmentItem> }): string | null {
  if (!normalizeEquipmentName(i.equipment)) return "設備の名前を入力してください（例：温水洗浄便座）";
  const items = i.items.filter((x) => x.name.trim());
  if (!items.length) return "送った物件から、設備が あり／なし／資料に無い を1件以上選んでください";
  // ① 資料に無い物件は文に入れない。あり も なし も無い（全部 資料に無い）時は、この文では何も答えられない
  if (!items.some((x) => x.answer !== "unknown")) return "全部「資料に無い」の時は、確認した→管理会社に確認した→設備について で確かめてから送ってください";
  // 「ございませんでした＋探し直す約束」は、資料に無い物件（まだ分からない物件）が残っている間は言い切れない
  if (!items.some((x) => x.answer === "has") && items.some((x) => x.answer === "unknown")) return "あり が無く「資料に無い」の物件がある時は、先に 確認した→設備について で確かめてから送ってください（まだ分からない物件があるので「ございませんでした」と言い切れません）";
  return null;
}

/**
 * 物件について→設備について の文（LLM なし）。
 *   あり がある → 頭＋🌟物件名（1行ずつ）＋となります
 *   あり が無い → ございませんでした＋探し直してお送りする約束（②）
 *   資料に無い の物件は文に入れない（①・送った後に sentEquipmentFollowups で mgmt_equipment へ）
 *   締め → 誘導（内覧／申込）。あり が無い時は締めを付けない（続きの1文で終える）
 */
export function composeSentEquipmentText(i: { equipment: string; items: ReadonlyArray<SentEquipmentItem>; guidance?: string | null; v2?: boolean }): string {
  const equip = normalizeEquipmentName(i.equipment);
  const items = i.items.filter((x) => x.name.trim());
  const has = uniqNames(items.filter((x) => x.answer === "has").map((x) => x.name));
  const T = i.v2 ? SENT_EQUIPMENT_TEXT_V2 : SENT_EQUIPMENT_TEXT; // v2＝SENT_EQUIPMENT_TEXT_V2 が on（呼ぶ側のサーバーが段で読む）
  const blocks: string[] = [];
  if (has.length) {
    blocks.push([fill(T.hasHead, { equip }), ...has.map((n) => `${T.hasItemPrefix}${n}`), T.hasTail].join("\n"));
  } else {
    blocks.push(fill(T.noneLine, { equip }));
  }
  if (!has.length && T.noneFollow) blocks.push(fill(T.noneFollow, { equip }));
  if (has.length) {
    const close = i.guidance === "内覧" || i.guidance === "viewing" ? T.closeViewing : i.guidance === "申込" || i.guidance === "apply" ? T.closeApply : T.closeNone;
    if (close) blocks.push(close);
  }
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** ① 送った後に「確認した→設備について」（mgmt_equipment）へ進む物件（資料に無い を選んだ物件） */
export function sentEquipmentFollowups(items: ReadonlyArray<SentEquipmentItem>): string[] {
  return uniqNames(items.filter((x) => x.answer === "unknown").map((x) => x.name));
}

/** 記録（picker_choices）に残す形: 設備の名前と、答えごとの物件名 */
export function sentEquipmentPickerChoices(i: { equipment: string; items: ReadonlyArray<SentEquipmentItem> }): Record<string, string | string[]> {
  const items = i.items.filter((x) => x.name.trim());
  return {
    equipment_name: normalizeEquipmentName(i.equipment),
    equipment_has: items.filter((x) => x.answer === "has").map((x) => x.name.trim()),
    equipment_none: items.filter((x) => x.answer === "none").map((x) => x.name.trim()),
    equipment_unknown: items.filter((x) => x.answer === "unknown").map((x) => x.name.trim()),
  };
}

/** 画面から送る items の文字列（JSON）を読む（サーバー側・壊れた値は捨てる） */
export function parseSentEquipmentItems(raw: unknown): SentEquipmentItem[] {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return []; } }
  if (!Array.isArray(v)) return [];
  const out: SentEquipmentItem[] = [];
  for (const x of v.slice(0, 30)) {
    const o = x as { name?: unknown; answer?: unknown };
    const name = typeof o?.name === "string" ? o.name.trim().slice(0, 80) : "";
    const answer = o?.answer === "has" || o?.answer === "none" || o?.answer === "unknown" ? o.answer : null;
    if (name && answer) out.push({ name, answer });
  }
  return out;
}
