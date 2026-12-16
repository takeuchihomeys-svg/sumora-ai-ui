// 物件オススメ【シンプル】の形を竹内さんの実送信にそろえる（2026-12-16 W2・竹内さん「AIX物件オススメのシンプルの部分の質も
//   ちゃんと更に質上げれるなら上げる 実際竹内が送っているように」「これ最優先で」・KB 2b64e02e）。
//
// 実物（120日・竹内さんが送ったシンプル 123通）で数えた多数の形:
//   （オススメポイント）の見出し 98%／全部の行が「・」始まり 92%／最初の点が家賃 89%・「家賃N円・管理費N円（合計N円）」 96/112
//   （家賃管理費込は 2%）／「間取り：」 91%／駅は 路線「駅」徒歩N分 99/111／点は中央値 7（0〜13）／😊 0%／「！！」 79%
//   物件名の行と見出しの間の1文は 26/123 で、ほぼ全部が新着の「1件新着で〇〇さんにかなりオススメ出来るお部屋が募集に出ました！！」
//   締め文は無し（見積書同封の時だけ決定論で足す1行 75/75）。
//
// 根（直す前に点検した3つ）:
//   ③ 古い指示の上書き: 通常の1通目の system が「箇条書き（・始まりの行）は使わない」「家賃管理費込○○円」と言い、
//      シンプルの注記は「（オススメポイント）の箇条書き」とだけ言う（「・」も家賃の形も言わない）。実際の直しの対で
//      「・」が無い下書きに竹内さんが「・」を足した（eb72d9fe 12/16 の対）。
//      さらにシンプルの注記は「冒頭一行を出さない」と言い、後ろの新着の注記は「冒頭の1文は〜」と言う（食い違い）。
//   ② 手本が届いていない: シンプルの時も手本は通常の形（文章・締め文あり）だけで、最後に置かれる（最後の言葉が勝つ）。
//   → 入口だけ直す: この形の注記をシンプルの時の利用者の文の**最後**に置く（出口で本文は書き換えない）。
//
// スイッチ SIMPLE_REC_TAKEUCHI_FORM（既定 off）。off の時は今まで通り（呼ぶ側で何も足さない）。

import { stagedOn } from "./switch-stage";

export function simpleRecTakeuchiFormOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("SIMPLE_REC_TAKEUCHI_FORM", env);
}

/** AIX ツールの物件ごとの事実（W4 の app/lib/aix-tool-facts.ts AixPropertyFacts と同じ形の部分・構造でそのまま渡せる）。KB 1a4792c2 */
export type SimpleRecFacts = {
  equipment?: string[];
  matched?: string[];
  gaps?: Array<{ field: string; text: string }>;
  onlyOne?: string | null;
  newArrival?: boolean | null;
  sizeWords?: string[];
};

export type SimpleRecFormInput = {
  /** お客様名（すでに「さん」付き） */
  name: string;
  /** 新着の物件として送るか（ピッカーの is_new_arrival） */
  isNewArrival: boolean;
  /** 新着の1文（first-message-scene の newArrivalOpening と同じ文を渡す） */
  newArrivalLine?: string;
  /** AIX ツールの物件の事実（無ければ今まで通り） */
  facts?: SimpleRecFacts | null;
};

const clean = (xs: ReadonlyArray<string> | undefined, max: number): string[] =>
  [...new Set((xs ?? []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter((x) => x.length > 0 && x.length <= 60))].slice(0, max);

/** 事実から推しどころの並びの行を作る（純関数）。空なら [] */
export function simpleRecFactsLines(f: SimpleRecFacts | null | undefined): string[] {
  if (!f) return [];
  const out: string[] = [];
  const matched = clean(f.matched, 6);
  const only = f.onlyOne ? clean([f.onlyOne], 1) : [];
  const equip = clean(f.equipment, 10);
  const gaps = clean((f.gaps ?? []).map((g) => g.text), 5);
  const size = clean(f.sizeWords, 4);
  if (matched.length) out.push(`・お客様の条件に合う所（家賃・間取り・駅の次に、ここから先に点にする）: ${matched.join("／")}`);
  if (only.length) out.push(`・この物件だけの事実（点に1つ入れる）: ${only[0]}`);
  if (equip.length) out.push(`・資料の設備（この中から選ぶ・似た物は1つの点にまとめる・ここに無い設備は書かない）: ${equip.join("／")}`);
  if (size.length) out.push(`・広さの字（「間取り：」の広さはこの字のまま・帖や㎡を計算や推測で足さない）: ${size.join("／")}`);
  if (gaps.length) out.push(`・希望とずれる所（強みの点にしない・満たすと書かない）: ${gaps.join("／")}`);
  if (!out.length) return [];
  return ["AIX ツールの物件の事実（推しどころはここから選ぶ）:", ...out];
}

/** 竹内さんのシンプルの形の注記（シンプルの時だけ・利用者の文の最後に置く）。純関数。 */
export function simpleRecFormNote(input: SimpleRecFormInput): string {
  const isNew = input.isNewArrival || input.facts?.newArrival === true;
  const factLines = simpleRecFactsLines(input.facts);
  const opening = isNew && input.newArrivalLine
    ? `・物件名の行の次（空行の前）に新着の1文だけ書く: 「${input.newArrivalLine}」。これ以外の冒頭の文は書かない（上のシンプルモードの「冒頭一行を出さない」は、新着の時だけこの1文を例外にする）`
    : "・物件名の行の次に冒頭の文は書かない（物件名の行の次は空行・その次が（オススメポイント））";
  return [
    "",
    "",
    "【シンプルモードの形 — 竹内さんの実送信の形・最後に読むこと・上の決まりや実例と食い違う時はこちらを優先】",
    "※上の「箇条書き（・始まりの行）は使わない」「家賃管理費込○○円」「締め文」の決まりと、上の実例（文章の形）は通常の形のもの。シンプルモードでは使わず、この形で書く。",
    "形:",
    "🌟物件名 部屋番号",
    "",
    "（オススメポイント）",
    "・家賃〈金額〉円・管理費〈金額〉円（合計〈金額〉円）",
    "・間取り：〈間取り〉（〈資料に書かれた広さ〉）・専有面積〈〉㎡",
    "・〈路線〉「〈駅〉」徒歩〈〉分",
    "・〈ここから下はお客様の希望に響く順: 敷金礼金なし（敷金も礼金も0円の時だけ）・築年・ネット無料・独立洗面台・オートロック等の設備・角部屋・リノベーション等〉",
    "決まり:",
    "・「（オススメポイント）」の見出しを1行で書き、その下の行は全部「・」で始める（「・」の無い行を作らない）",
    "・最初の点は家賃で「家賃〈金額〉円・管理費〈金額〉円（合計〈金額〉円）」の形（管理費が無い物件は家賃だけ・共益費は共益費と書く）",
    "・2つ目は「間取り：」で始めて間取りと広さ、3つ目は駅（路線「駅」徒歩〈〉分）。その後は資料に書かれた推しどころ（リノベーション・角部屋・設備・築年など）",
    "・点は7個前後（5〜8個）。1つの点は短く（1行）。設備は似た物を1つの点にまとめてよい（竹内さんの中央値 7個・226字）",
    "・資料に書かれていない事は書かない（推測の設備・広さを足さない）",
    opening,
    "・😊 などの絵文字は使わない（🌟は物件名の頭だけ）",
    "・最後は（オススメポイント）の最後の点で終える（締め文・内覧や申込の誘い・「お手隙の際に」は書かない）",
    ...factLines,
  ].join("\n");
}

export type SimpleFormShape = {
  starFirst: boolean;      // 1行目が🌟
  heading: boolean;        // （オススメポイント）の見出しがある
  allBullets: boolean;     // 見出しの下の行が全部「・」始まり
  rentFirst: boolean;      // 最初の点が家賃
  rentTotal: boolean;      // 家賃の点が（合計N円）の形
  layoutLabel: boolean;    // 「間取り：」の点がある
  stationKagi: boolean;    // 駅の点が「駅」徒歩N分
  points: number;          // 点の数
  openingLines: string[];  // 物件名の行と見出しの間の文
  closingAfter: string[];  // 最後の点の後の文（見積書の1行は除く）
  emoji: boolean;          // 😊 などの絵文字（🌟以外）
};

const ESTIMATE_LINE = "🌟最大限割引しました初期費用の御見積書同封させて頂きました！";

/** シンプルの文が竹内さんの形にどれだけ合うかを測る（夜の試験・監査で下書きと実送信を比べる物差し）。純関数。 */
export function simpleFormShape(text: string): SimpleFormShape {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const nonEmpty = lines.filter(Boolean);
  const hi = lines.findIndex((l) => l.includes("（オススメポイント）"));
  const after = hi >= 0 ? lines.slice(hi + 1).filter(Boolean).filter((l) => l !== ESTIMATE_LINE) : [];
  let lastBullet = -1;
  after.forEach((l, i) => { if (l.startsWith("・")) lastBullet = i; });
  const body = lastBullet >= 0 ? after.slice(0, lastBullet + 1) : after;
  const points = body.filter((l) => l.startsWith("・"));
  const rentLine = points.find((l) => /家賃/.test(l)) ?? "";
  const station = points.find((l) => /徒歩/.test(l)) ?? "";
  return {
    starFirst: (nonEmpty[0] ?? "").startsWith("🌟"),
    heading: hi >= 0,
    allBullets: body.length > 0 && body.every((l) => l.startsWith("・")),
    rentFirst: /家賃/.test(points[0] ?? ""),
    rentTotal: /（合計[0-9,]+円）/.test(rentLine),
    layoutLabel: points.some((l) => l.startsWith("・間取り：")),
    stationKagi: /「[^」]+」(駅)?徒歩/.test(station),
    points: points.length,
    openingLines: hi > 0 ? lines.slice(1, hi).filter(Boolean) : [],
    closingAfter: lastBullet >= 0 ? after.slice(lastBullet + 1) : [],
    emoji: /[\u{1F600}-\u{1F64F}]/u.test(text),
  };
}

/** 箇条書きの「・」の付け直し（出口・SIMPLE_REC_BULLET_FIX 既定 off）。2026-12-16 W2 の YUMA の比べ（DeepSeek）で 22通中 4通が
 *  見出しの下の全部の行に「・」が無かった（off/on とも eb72 の資料で2通ずつ・本番 eb72d9fe 12/16 の下書きと同じ形＝竹内さんが手で足した）。
 *  線: 見出しの下に「・」の行が**1つも無い**時だけ、※・🌟・http で始まる行を除く行の頭に「・」を足す（足すだけ・消さない）。
 *  竹内さんの実送信 123通に当てると変わるのは「・」を1つも付けなかった1通（effba46a）だけで、その1通も多数の形（92%）に寄る。 */
export function simpleRecBulletFixOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("SIMPLE_REC_BULLET_FIX", env);
}

export function fixSimpleBullets(text: string): { text: string; added: number } {
  const lines = text.split("\n");
  const hi = lines.findIndex((l) => l.includes("（オススメポイント）"));
  if (hi < 0) return { text, added: 0 };
  const body = lines.slice(hi + 1);
  if (body.some((l) => l.trim().startsWith("・"))) return { text, added: 0 };
  let added = 0;
  const fixed = body.map((l) => {
    const t = l.trim();
    if (!t || /^(※|🌟|http)/.test(t)) return l;
    added++;
    return "・" + t;
  });
  return added ? { text: [...lines.slice(0, hi + 1), ...fixed].join("\n"), added } : { text, added: 0 };
}
