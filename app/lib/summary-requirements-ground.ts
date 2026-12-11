// app/lib/summary-requirements-ground.ts — 要約（ai_summary_json.requirements）の条件を、お客様の発言に根があるかで分ける（純関数・2026-12-11 作業員D）
//
// 統括役（竹内さん「ちゃんとブレインによる把握ができているのか」の続き・F の目読みの②要約の層）:
//   型1: 特定の物件への質問（「〇〇の部屋にエアコンは付いておりますでしょうか？」「オートロックはないんですね…」）が、お客様の条件として要約に混ざる
//   型2: お客様が言っていない条件を作り足す（a3cc571e「2口ガスコンロ」＝お客様は「キッチンが今日の部屋くらい」、2口ガスコンロはスタッフの言い換え）
// 分け方（決定論・LLM なし）: 要望の1項目を「・」「、」「/」で区切った部分ごとに、下の語の組（設備・こだわり）の語を探す。
//   - 語の組が1つも無い部分（家賃・エリア・入居時期・広さ・数字）→ 判断しない（残す）
//   - お客様の発言に、その組の語が「希望の言い方」（希望・がいい・欲しい・必須・じゃないと・付きで 等）の文で出る → 条件（残す）
//   - 組の語が出るのは質問・反応の文だけ（？・でしょうか・ありますか・ないんですね 等）→ 物件への質問（property_questions へ移す）
//   - 組の語がお客様の発言に1度も出ない → 根の無い条件（落とす）
//   1項目の全部の部分が落ちる／移ると、その項目は requirements から消える。残る部分だけを「・」でつなぎ直す。
// スイッチ SUMMARY_REQ_GROUNDED（段・既定 off）。書く口（brain-only-summary-save・/api/customer-summary）が stagedOn で読んで当てる（ここは純関数だけ）。

/** 設備・こだわりの語の組（同じ組のどれかが発言にあれば根がある） */
export const REQ_TERM_GROUPS: ReadonlyArray<{ key: string; words: readonly string[] }> = [
  { key: "エアコン", words: ["エアコン", "冷房", "クーラー"] },
  { key: "オートロック", words: ["オートロック", "オートロック付"] },
  { key: "駐車場", words: ["駐車場", "駐車", "平置き", "平置", "機械式", "車庫", "ガレージ"] },
  { key: "駐輪場", words: ["駐輪場", "駐輪", "自転車置", "バイク置"] },
  { key: "コンロ", words: ["コンロ", "2口", "二口", "3口", "IH", "ガスキッチン"] },
  { key: "カウンターキッチン", words: ["カウンターキッチン", "対面キッチン", "対面式"] },
  { key: "独立洗面台", words: ["独立洗面", "洗面台", "洗面所"] },
  { key: "バストイレ別", words: ["バストイレ別", "バス・トイレ別", "風呂トイレ別", "トイレ別", "セパレート"] },
  { key: "浴室乾燥", words: ["浴室乾燥", "浴乾"] },
  { key: "追い焚き", words: ["追い焚き", "追焚", "追いだき"] },
  { key: "室内洗濯機", words: ["室内洗濯", "洗濯機置", "洗濯機"] },
  { key: "宅配ボックス", words: ["宅配ボックス", "宅配BOX", "宅配ロッカー"] },
  { key: "ペット", words: ["ペット", "犬", "猫", "小型犬"] },
  { key: "南向き", words: ["南向き", "南向", "日当たり", "陽当たり"] },
  { key: "角部屋", words: ["角部屋"] },
  { key: "エレベーター", words: ["エレベーター", "エレベータ", "EV"] },
  { key: "ロフト", words: ["ロフト"] },
  { key: "ウォークイン", words: ["ウォークイン", "WIC", "ウォークインクローゼット"] },
  { key: "インターネット無料", words: ["インターネット無料", "ネット無料", "Wi-Fi", "WiFi", "wifi", "ネット"] },
  { key: "フローリング", words: ["フローリング"] },
  { key: "モニター付きインターホン", words: ["モニター付", "TVモニター", "インターホン"] },
  { key: "防犯カメラ", words: ["防犯カメラ"] },
  { key: "システムキッチン", words: ["システムキッチン"] },
  { key: "ベランダ", words: ["ベランダ", "バルコニー"] },
  { key: "床暖房", words: ["床暖房", "床暖"] },
  { key: "家具家電", words: ["家具家電", "家具付", "家電付"] },
  { key: "デザイナーズ", words: ["デザイナーズ"] },
  { key: "分譲賃貸", words: ["分譲"] },
];

/** 希望の言い方（この文に語があれば条件） */
export const WISH_RE = /希望|がいい|が良い|がよい|いいです|欲しい|ほしい|必須|絶対|できれば|出来れば|探して|条件|じゃないと|でないと|じゃなきゃ|無いと|ないと|無いのは|ないのは|がある(?:と|方|ほう|物件|部屋)|付き(?:で|の|が)|付いて(?:いる|る)(?:方|ほう|物件|部屋)|譲れ|こだわ|重視|気にな(?:ります|る)ので|優先|がいる|飼って|飼う|飼い|住みたい|あれば|あると(?:嬉|うれ|助か|いい)|がほしい|が欲しい|は欲しい|はほしい|はいる|は要る|必要/;
/** 質問・反応の言い方（希望の言い方が無い文で語が出る時） */
export const QUESTION_RE = /[?？]|でしょうか|ますか|ですか|ありますか|付いて(?:い)?ますか|ないんですね|無いんですね|なんですね|かな|か確認|教えて/;

export type ReqPart = { text: string; terms: string[]; verdict: "keep" | "question" | "ungrounded" | "no_term" };
export type GroundedRequirements = { requirements: string[]; propertyQuestions: string[]; dropped: string[]; parts: ReqPart[]; changed: boolean };

const sentencesOf = (texts: readonly string[]) =>
  texts.flatMap((t) => String(t ?? "").replace(/\r/g, "").split(/\n|(?<=[。！!？?])/).map((s) => s.trim()).filter(Boolean));

/** 1つの部分に出る語の組（key の並び） */
export function termGroupsIn(part: string): Array<{ key: string; words: readonly string[] }> {
  return REQ_TERM_GROUPS.filter((g) => g.words.some((w) => part.includes(w)));
}

/** 1つの部分を、お客様の発言の文で判定する */
export function judgeReqPart(part: string, customerSentences: readonly string[]): ReqPart {
  const groups = termGroupsIn(part);
  if (!groups.length) return { text: part, terms: [], verdict: "no_term" };
  let seenQuestion = false;
  for (const g of groups) {
    const hits = customerSentences.filter((s) => g.words.some((w) => s.includes(w)));
    if (hits.some((s) => WISH_RE.test(s) || !QUESTION_RE.test(s))) return { text: part, terms: groups.map((x) => x.key), verdict: "keep" };
    if (hits.length) seenQuestion = true;
  }
  return { text: part, terms: groups.map((x) => x.key), verdict: seenQuestion ? "question" : "ungrounded" };
}

/**
 * 要約の requirements を分ける（純関数）。customerTexts はこの会話のお客様の発言（古い物も入れる・多いほど根を見つけやすい）。
 * お客様の発言が1通も無い時は何も変えない（根を確かめられない）
 */
export function groundSummaryRequirements(requirements: readonly unknown[] | null | undefined, customerTexts: readonly string[]): GroundedRequirements {
  const reqs = (requirements ?? []).filter((x): x is string => typeof x === "string" && x.trim().length > 0);
  const sents = sentencesOf(customerTexts);
  if (!reqs.length || !sents.length) return { requirements: [...reqs], propertyQuestions: [], dropped: [], parts: [], changed: false };
  const out: string[] = [], qs: string[] = [], dropped: string[] = [], parts: ReqPart[] = [];
  for (const item of reqs) {
    // 括弧の中は区切らない（「駐車場平置き（クライスラー300c）」「8畳以上希望（7畳は内覧可）・6畳不可」）
    const ps = item.split(/[・、/／](?![^（(]*[）)])/).map((s) => s.trim()).filter(Boolean);
    const keep: string[] = [];
    for (const p of ps) {
      const j = judgeReqPart(p, sents);
      parts.push(j);
      if (j.verdict === "keep" || j.verdict === "no_term") keep.push(p);
      else if (j.verdict === "question") qs.push(p);
      else dropped.push(p);
    }
    if (keep.length) out.push(keep.length === ps.length ? item : keep.join("・"));
  }
  return { requirements: out, propertyQuestions: [...new Set(qs)], dropped: [...new Set(dropped)], parts, changed: qs.length > 0 || dropped.length > 0 };
}

/**
 * 要約の JSON に当てる（requirements を置き換え、物件への質問は property_questions、落とした物は requirements_dropped に控える）。
 * 変わらない時は同じ物を返す
 */
export function applyGroundedRequirements<T extends Record<string, unknown>>(json: T, customerTexts: readonly string[]): { json: T; result: GroundedRequirements | null } {
  if (!json || !Array.isArray(json.requirements)) return { json, result: null };
  const r = groundSummaryRequirements(json.requirements as unknown[], customerTexts);
  if (!r.changed) return { json, result: r };
  return {
    json: {
      ...json,
      requirements: r.requirements,
      ...(r.propertyQuestions.length ? { property_questions: r.propertyQuestions } : {}),
      ...(r.dropped.length ? { requirements_dropped: r.dropped } : {}),
    },
    result: r,
  };
}

/** 要約の文（ai_summary）の末尾に付ける点検の行の頭（ブレインは文を材料に読むので、条件の扱いをここで伝える） */
export const SUMMARY_GROUND_NOTE_HEAD = "・要約の点検: ";

/**
 * 要約の文に点検の行を付ける（純関数）。文の中身は書き換えない（誤って消さないため・出口の書き換えはしない）。
 * 前に付けた点検の行は外してから付け直す。変わりが無い時は点検の行を外した文を返す
 */
export function annotateSummaryText(text: string | null, r: GroundedRequirements | null): string | null {
  if (text == null) return text;
  const base = text.split("\n").filter((l) => !l.startsWith(SUMMARY_GROUND_NOTE_HEAD)).join("\n").replace(/\n+$/, "");
  if (!r || !r.changed) return base;
  const bits: string[] = [];
  if (r.propertyQuestions.length) bits.push(`${r.propertyQuestions.join("・")}は物件への質問（お客様の条件として使わない）`);
  if (r.dropped.length) bits.push(`${r.dropped.join("・")}はお客様の発言に無い条件（使わない）`);
  return `${base}\n${SUMMARY_GROUND_NOTE_HEAD}${bits.join("／")}`;
}
