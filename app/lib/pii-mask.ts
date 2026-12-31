/**
 * pii-mask.ts
 *
 * Anthropic API に送信する前に、日本語の顧客PII（個人を特定できる情報）を
 * テキストからマスクするユーティリティ。
 *
 * マスク対象:
 * - 顧客名（knownNames の完全一致 + 敬称パターン 〇〇様/さん）→「お客様」
 * - 申込情報（氏名/年収/住所/保証人/緊急連絡先/勤務先 等のラベル付き値）
 *   → ラベルは残し、値を「[回答済み・非表示]」に置換
 * - 入居希望日 → 月精度に丸める（例: 9月15日 → 9月中）
 * - 電話番号 / 郵便番号 / メールアドレス
 *
 * マスクしないもの（分析に必要）:
 * - 会話フロー情報・フェーズラベル・AIXアクション名・物件名・家賃・間取り
 */

/** 敬称パターンにマッチしても置換してはいけない安全な語 */
const SAFE_HONORIFIC_WORDS: string[] = [
  'お客様',
  '皆様',
  '皆さん',
  '様々',
  '奥様',
  '神様',
  '大家さん',
  '業者さん',
  '管理会社さん',
  'オーナー様',
  'お疲れ様',
  // 2026-11-28 作業員L（統括役の決め・申込の書類の伏せの穴）: 申込フォームの見出し「【お申込者様記入欄】」を「おお客様記入欄」に変えると、
  //   出口の門（alt-pii-gate の APPLICATION_FORM_RE＝申込者様記入欄）が当たらなくなっていた＝見出しは伏せない（人の名前ではない）
  '申込者様',
  '申込者さま',
];

/** 申込情報のラベル（値をマスクする対象） */
const APP_LABELS: string[] = [
  '氏名',
  'お名前',
  '名前',
  'フリガナ',
  'ふりがな',
  '年収',
  '収入',
  '月収',
  '給与',
  '現住所',
  '住所',
  '連帯保証人',
  '保証人',
  '緊急連絡先',
  '勤務先',
  '勤め先',
  '会社名',
  '職場',
  '生年月日',
  '誕生日',
  '年齢',
  '電話番号',
  'メールアドレス',
];

/**
 * ラベル + コロン + 値 のパターン。
 * 値は改行・読点・句点・区切り記号の手前まで。
 */
/** ラベル + 空白 + 値（申込フォームの実物。コロンが無い形） */
export const APP_LABEL_SPACE_REGEX = new RegExp(
  `(${APP_LABELS.join('|')})((?:[、,][^\\n：:]{0,8})?[ 　]+)(?![（(])([^\\s、。｜|】\\]\\n][^\\n、。｜|】\\]]*)`,
  'g'
);

const APP_LABEL_REGEX = new RegExp(
  `(${APP_LABELS.join('|')})([:：]\\s*)([^\\n、。｜|】\\]]+)`,
  'g'
);

/** 敬称パターン: (漢字1〜4字 または カナ2〜6字) + (様|さま|さん) */
const HONORIFIC_REGEX = /(?:[一-龯々]{1,4}|[ァ-ヶー]{2,6})(?:様|さま|さん)/g;

/** 電話番号（ハイフン区切り: 03-1234-5678, 090-1234-5678 など） */
const PHONE_HYPHEN_REGEX = /0\d{1,4}[-‐−ー]\d{1,4}[-‐−ー]\d{3,4}(?!\d)/g;

/** 電話番号（ハイフンなし10〜11桁） */
const PHONE_PLAIN_REGEX = /(?<!\d)0\d{9,10}(?!\d)/g;

/**
 * 電話番号（空白区切り・空白と記号の混ざり: 080 1234 5678 / 06　1234　5678 / 090-1234 5678）。2026-10-18 弱い所A-3①
 *   ハイフンの網・ハイフンなしの網に当たらず素通りしていた。数字の合計が10〜11桁・3つの塊・少なくとも1つの空白の時だけ（金額「1 500」等は当たらない）。
 *   戻す PII_MASK_PHONE_SPACE=off
 */
const PHONE_SPACE_REGEX = /(?<![\d０-９])0\d{1,4}[-‐−ー 　]\d{1,4}[-‐−ー 　]\d{3,4}(?![\d０-９])/g;
function maskSpacedPhones(text: string): string {
  if (typeof process !== 'undefined' && (process.env?.PII_MASK_PHONE_SPACE ?? '').toLowerCase() === 'off') return text;
  return text.replace(PHONE_SPACE_REGEX, (m) => {
    if (!/[ 　]/.test(m)) return m;
    const digits = m.replace(/\D/g, '').length;
    return digits === 10 || digits === 11 ? '[電話番号非表示]' : m;
  });
}

/** 郵便番号（〒123-4567 / 123-4567） */
const POSTAL_REGEX = /〒\s*\d{3}[-‐−ー]?\d{4}(?!\d)|(?<![\d-‐−ー])\d{3}[-‐−ー]\d{4}(?![\d-‐−ー])/g;

/** メールアドレス */
const EMAIL_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** 日付を月精度に丸める（9月15日 → 9月中） */
const DAY_DATE_REGEX = /([1-9]|1[0-2])月\s*([1-9]|[12]\d|3[01])日/g;

/**
 * 敬称マッチが SAFE ワードの一部かどうかを判定する。
 * 例: "客様" にマッチしても直前が "お" なら "お客様" なので置換しない。
 */
/**
 * 2026-10-16 根本の穴（ブレインの材料の主語の入れ替わり）: 材料の文は「竹内さんの決定」「竹内さんの実送信」「竹内さんはこの番を…で締め」と書くが、
 *   敬称の網（〇〇さん→お客様）で「お客様の決定」「お客様はこの番を…で締め」に変わってブレイン（Claude も DeepSeek も）に渡っていた
 *   （試験の録音で確かめた・材料の行の主語がお客様とスタッフで入れ替わる）。オーナーの名前（竹内さん）は伏せない。戻す PII_MASK_KEEP_OWNER=off
 */
const OWNER_HONORIFIC_WORDS: string[] = ['竹内さん', '竹内様'];
function ownerKeepEnabled(): boolean {
  return typeof process === 'undefined' || (process.env?.PII_MASK_KEEP_OWNER ?? '').toLowerCase() !== 'off';
}
function isSafeHonorific(match: string, offset: number, fullText: string): boolean {
  // 2026-10-16 確かめる人: 同じ姓のお客様への呼びかけ（「竹内さん\nお世話に」「竹内さん、」）は伏せたまま＝オーナーとして残すのは
  //   語そのもの（前に漢字が付かない）で、後ろが呼びかけの区切り（改行・読点・！・空白・終わり）でない時だけ（材料の「竹内さんの決定」「竹内さんは」「竹内さん「」は残る）
  if (ownerKeepEnabled() && OWNER_HONORIFIC_WORDS.includes(match) && !/^(?:$|[\s、，,！!。😊😌])/.test(fullText.slice(offset + match.length, offset + match.length + 1))) return true;
  for (const safe of SAFE_HONORIFIC_WORDS) {
    // マッチ自体が安全語、または安全語で終わる（例: 管理会社さん）
    if (match === safe || match.endsWith(safe)) {
      return true;
    }
    // 安全語の末尾部分にマッチしている（例: "お客様" の "客様" 部分）
    if (safe.endsWith(match)) {
      const start = offset - (safe.length - match.length);
      if (start >= 0 && fullText.slice(start, offset + match.length) === safe) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 「お客様様」「お客様さん」「お客様お客様」等の重複を正規化する。
 */
function normalizeMaskedHonorifics(text: string): string {
  let result = text;
  // 連続置換で生まれた重複を収束するまで畳む（例: お客様お客様様）
  let prev: string;
  do {
    prev = result;
    result = result.replace(/お客様(?:様|さま|さん)/g, 'お客様');
    result = result.replace(/お客様(?:お客様)+/g, 'お客様');
  } while (result !== prev);
  return result;
}

/**
 * 2026-11-28 作業員L（統括役の決め・申込の書類の伏せの穴・どこにも渡していない時の調べで見つけた）: 欄の値の伏せ（APP_LABEL_*）の後ろに残る値を伏せる（純関数）。
 *   ① 「氏名、フリガナ [伏せ]、ムネテンセイ」＝読点で続く2つ目以降の値（読み仮名）が残っていた → 伏せ字の後ろの読点つきの値も伏せる
 *   ② 「現住所 [伏せ] 5200023 滋賀県…」＝住所の欄の後ろの7桁の郵便番号と住所が残っていた → 住所の欄の伏せ字の後ろは次の「・」か改行まで伏せる
 *   ③ 7桁の郵便番号（ハイフン無し）が府県の前にある時だけ伏せる（物件番号・金額の7桁は府県が続かない）
 *   ④ 欄の名前の無い値の並び（緊急連絡先の「名前 カナ 1970.6.29 住所 …」）＝生年月日の形（年.月.日）と、住所か「漢字の名前＋カナの名前」がある行は行ごと伏せる
 *   伏せすぎない: 物件名・駅名・物件の所在地・会社の住所・スタッフの名前は、生年月日の形が無ければ④に当たらない（試験 pii-mask-form-leftovers）
 */
const PREF_RE_SRC = '(?:北海道|東京都|京都府|大阪府|[一-龥]{2,3}県)';
const MASKED = '[回答済み・非表示]';
export function maskApplicationFormLeftovers(text: string): string {
  let r = text;
  // ① 伏せ字の後ろの読点つきの値（2つ目以降）
  r = r.replace(/(\[回答済み・非表示\])(?:[、,，][ 　]*[^\s・、,，【】\[\]\n]{1,24})+/g, '$1');
  // ② 住所の欄の伏せ字の後ろ（次の「・」か改行まで）
  r = r.replace(/((?:現住所|住所)(?:（[^）\n]{0,12}）)?[^\n・]{0,6}?\[回答済み・非表示\])[^\n・【]*/g, '$1');
  // ②' 「現住所（住民票記載〒）5770000 大阪府…」＝欄の名前の直後が（…）の時は APP_LABEL_SPACE が当たらない（物件の欄の「（」を守るため）→ 値が郵便番号か府県で始まる時だけ伏せる
  r = r.replace(new RegExp(`((?:現住所|住所)（[^）\\n]{0,12}）)[ 　]*(?:〒?[ 　]*\\d{3}[-‐−ー]?\\d{4}|\\[郵便番号非表示\\]|${PREF_RE_SRC})[^\\n・【]*`, 'g'), `$1${MASKED}`);
  // ③ 府県の前の7桁の郵便番号
  r = r.replace(new RegExp(`(?<![\\d])\\d{7}(?=[ 　]*${PREF_RE_SRC})`, 'g'), '[郵便番号非表示]');
  // ④ 欄の名前の無い値の並び（行ごと）
  const BIRTH = /(?<!\d)(?:19|20)\d{2}[./／年][ 　]*\d{1,2}[./／月][ 　]*\d{1,2}日?(?!\d)/;
  const ADDR = new RegExp(`${PREF_RE_SRC}[一-龥ぁ-んァ-ヶー]{1,10}[市区町村郡][^\\n]{0,20}\\d+[-‐−ー丁]\\d*`);
  const NAME_KANA = /[一-龥]{2,4}[ 　]+[ァ-ヶー]{4,}/;
  r = r.split('\n').map((line) => (BIRTH.test(line) && (ADDR.test(line) || NAME_KANA.test(line)) ? MASKED : line)).join('\n');
  return r;
}

/**
 * 日本語の顧客PIIをマスクする。
 *
 * @param text マスク対象のテキスト
 * @param knownNames 既知の顧客名リスト（null/undefined 混入可）。
 *                   2文字以上の名前を完全一致で「お客様」に置換する。
 *                   スペース区切りの姓・名も個別に置換する。
 * @returns マスク済みテキスト
 */
export function maskPII(text: string, knownNames?: (string | null | undefined)[], opts?: { keepDates?: boolean }): string {
  if (!text) return text;

  let result = text;

  // --- 1. 既知の顧客名を完全一致で置換 ---
  if (knownNames && knownNames.length > 0) {
    const nameParts = new Set<string>();
    for (const name of knownNames) {
      if (!name) continue;
      const trimmed = name.trim();
      if (trimmed.length >= 2) {
        nameParts.add(trimmed);
      }
      // 半角・全角スペースで分割した各パーツも対象（姓のみ・名のみの言及に対応）
      for (const part of trimmed.split(/[\s　]+/)) {
        if (part.length >= 2) {
          nameParts.add(part);
        }
      }
    }
    // 長い名前から先に置換（部分文字列の先食い防止）
    const sorted = Array.from(nameParts).sort((a, b) => b.length - a.length);
    for (const part of sorted) {
      result = result.split(part).join('お客様');
    }
    // 姓・名の連続置換や既存敬称との組み合わせで生まれた重複を正規化
    // （例: 田中太郎様 → お客様お客様様 → お客様）
    result = normalizeMaskedHonorifics(result);
  }

  // --- 2. 申込情報ラベルの値をマスク（ラベルは残す） ---
  result = result.replace(APP_LABEL_REGEX, '$1$2[回答済み・非表示]');
  // 2026-09-23 竹内「個人情報を deepseek 側が読み取ること」: 申込フォームの実物はコロンが無い（「・氏名、フリガナ 中村七海」「生年月日 2001.07.23」）。
  //   ラベルの後ろが空白区切りの時も値を伏せる（ラベルだけの行＝空欄のフォーマットは触らない）
  result = result.replace(APP_LABEL_SPACE_REGEX, '$1$2[回答済み・非表示]');
  // 2026-11-28 作業員L（統括役の決め・申込の書類の伏せの穴）: 伏せた値の後ろに残る値を続けて伏せる
  result = maskApplicationFormLeftovers(result);

  // --- 3. メールアドレス ---
  result = result.replace(EMAIL_REGEX, '[メールアドレス非表示]');

  // --- 4. 電話番号（郵便番号より先に処理：03-1234-5678 の誤検知防止） ---
  result = result.replace(PHONE_HYPHEN_REGEX, '[電話番号非表示]');
  result = result.replace(PHONE_PLAIN_REGEX, '[電話番号非表示]');
  result = maskSpacedPhones(result);

  // --- 5. 郵便番号 ---
  result = result.replace(POSTAL_REGEX, '[郵便番号非表示]');

  // --- 6. 入居希望日を月精度に丸める（9月15日 → 9月中） ---
  //   2026-11-05 竹内さん（KB 95f492fc ③）: 最終チェックの FLASH（DeepSeek）に渡す文は日付を丸めずに残す（opts.keepDates・照らす日付が消えると確かめられない）。名前・電話・申込の中身は今まで通り伏せる
  if (!opts?.keepDates) result = result.replace(DAY_DATE_REGEX, '$1月中');

  // --- 7. 敬称パターン（〇〇様/さま/さん → お客様、ただしSAFEワードは除外） ---
  result = result.replace(HONORIFIC_REGEX, (match, offset: number, full: string) => {
    if (isSafeHonorific(match, offset, full)) {
      return match;
    }
    return 'お客様';
  });

  // --- 8. 後始末: 「お客様様」「お客様さん」等の重複敬称を正規化 ---
  result = normalizeMaskedHonorifics(result);

  return result;
}

/**
 * 2026-10-20 確かめる人（竹内さん「質の影響でなければ、できる限り個人情報に近い物も DeepSeek に渡さない」）:
 *   当事者の短い名前（固定の呼び名「ゆき」「あ」「R」・2字の姓「日野」）は maskPII の既知の名前（2字以上を裸で置換）や敬称の網（漢字・カタカナだけ）では
 *   伏せられない／裸で置換すると駅名・物件名（日野・石川町）を壊す。→ 敬称（さん・様・さま・ちゃん・くん）が続く時だけ「お客様」に伏せる。
 *   名前の字（かな・カナ・漢字・英字）が無い物（絵文字の表示名）は個人情報でないので触らない
 */
export function maskHonorificNames(text: string, names: ReadonlyArray<string | null | undefined>): string {
  if (!text || !names.length) return text;
  let result = text;
  const list = [...new Set(names.map((n) => String(n ?? '').trim().replace(/(?:さん|様|さま)$/, '').trim()))]
    .filter((n) => n && /[ぁ-んァ-ヴ一-龯々A-Za-z]/.test(n.normalize('NFKC')))
    .sort((a, b) => b.length - a.length);
  for (const n of list) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`(?<![ぁ-んァ-ヴ一-龯々A-Za-z])${esc}(?=\\s*(?:さん|様|さま|ちゃん|くん))`, 'g'), 'お客様');
  }
  return normalizeMaskedHonorifics(result);
}

/**
 * 2026-10-20 DeepSeek に回る経路の名前の束（決定 209b9a92「質に影響しない限り、個人情報に近い物もできる限り渡さない」）。
 *   brain-core の今回の層（3b4efe99）と同じ線:
 *   - base（今まで渡していた表示名など）… maskPII の既知の名前のまま（2字以上を裸で置換・今までと同じ）
 *   - others（他のお客様の固定の呼び名）… 3字以上で名前の字がある物だけ裸で置換（短い物は駅名・物件名を壊すので使わない）
 *   - party（当事者の別名＝固定の呼び名 call_name・顧客管理の登録名・会話の表示名）… 3字以上は裸で、短い物は敬称が続く時だけ（maskHonorificNames）
 *   Claude に回る経路では使わない（呼ぶ側が「DeepSeek に回る時だけ」で切り替える）
 */
export type AltNameMask = { names: string[]; shortNames: string[]; base?: string[] };
export function buildAltNameMask(
  base: ReadonlyArray<string | null | undefined>,
  party: ReadonlyArray<string | null | undefined>,
  others: ReadonlyArray<string | null | undefined> = [],
): AltNameMask {
  const clean = (xs: ReadonlyArray<string | null | undefined>) => xs.map((s) => String(s ?? '').trim()).filter(Boolean);
  const b = clean(base), p = clean(party);
  const o = clean(others).filter((s) => s.length >= 3 && /[一-龯ぁ-んァ-ヶA-Za-z]/.test(s));
  // 2026-10-20 確かめる人: 登録名「山田 太郎」の姓・名（2字）も当事者の別名（境目つきで当てる＝maskPIIForAlt）
  const pLong = p.filter((s) => s.length >= 3);
  //   姓名を続けて書いた形（「中谷智也」）も足す（境目つきでは姓・名の片方ずつが隣の字に続いて当たらないため）
  const pParts = pLong.flatMap((s) => [...s.split(/[\s　]+/), s.replace(/[\s　]+/g, '')]).filter((s) => s.length >= 2);
  return {
    names: [...new Set([...b, ...o, ...pLong, ...pParts])],
    shortNames: [...new Set([...b, ...p])],
    base: [...new Set(b)],
  };
}
/**
 * 2026-10-20 確かめる人（本番の DB で抜き取り）: 足した名前（当事者の別名・他のお客様の呼び名）を maskPII で裸に置換すると、
 *   英字・かなの登録名や呼び名が物件名の中に当たっていた（送った物件名 6,739件のうち 7種・最大14件: 「C〇〇 CALMA」「プレジオ〇〇夙川」「〇〇荘」等）。
 *   → 足した名前は前後がカタカナ・漢字・英数字に続いていない時だけ（境目つき）裸で伏せる。敬称つきは前のとおり全部伏せる。
 *   base（今まで渡していた表示名）は今までどおり maskPII の裸の置換（変えない）
 */
const ALT_NAME_EDGE = '[ァ-ヶー一-龯々A-Za-z0-9Ａ-Ｚａ-ｚ０-９]';
function maskBoundedNames(text: string, names: ReadonlyArray<string>): string {
  let result = text;
  for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`(?<!${ALT_NAME_EDGE})${esc}(?!${ALT_NAME_EDGE})`, 'g'), 'お客様');
  }
  return normalizeMaskedHonorifics(result);
}
/** buildAltNameMask の束で伏せる（敬称つきは全部・足した名前は境目つきで裸・base は maskPII のまま）
 *   2026-12-24 作業員W1（統括役の頼み・影の比べの日付の丸め SHADOW_MASK_KEEP_DATES）: opts は maskPII にそのまま渡す（keepDates＝日付の日を残す）。
 *   opts を渡さない呼び出し（今の全部）は1字も変わらない */
export function maskPIIForAlt(text: string, m: AltNameMask, opts?: { keepDates?: boolean }): string {
  if (!text) return text;
  const bare = m.base ?? m.names;
  const bounded = m.names.filter((n) => !bare.includes(n));
  const honored = maskHonorificNames(text, [...m.shortNames, ...bounded]);
  return maskPII(maskBoundedNames(honored, bounded), bare, opts);
}

// 2026-09-13 RAG 監査: 検索の問い（直近の顧客発言を含む）が平文のまま OpenAI に送られ、同じ平文が embedding_cache に期限なしで残っていた
//   （電話番号・郵便番号・生年月日・個人番号らしい行が251行。マイナンバーカード画像の文字起こし・申込フォームの記入内容も入っていた）。
//   埋め込み（knowledge-utils generateEmbedding）の共通入口で使う: maskPII＋生年月日（西暦年つき）・12桁の番号。検索の意味（場面・物件・金額）は残る
const BIRTHDATE_RE = /(?:19|20)\d{2}\s*[年/.\-]\s*\d{1,2}\s*[月/.\-]\s*\d{1,2}\s*日?/g;
const LONG_ID_RE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g; // マイナンバー（12桁）・免許証番号等
export function maskForEmbedding(text: string): string {
  if (!text) return text;
  // 生年月日は maskPII の「月日を月に丸める」より先に伏せる（丸めると「2006年10月中」のように年と月が残る）
  const masked = maskPII(text.replace(BIRTHDATE_RE, "[日付非表示]").replace(LONG_ID_RE, "[番号非表示]"));
  // 2026-10-18 弱い所A-3②: 物件名に付いた素の部屋番号も（建物＋部屋＝住所になる）。maskPII（ブレイン・返信の生成に渡す文）は部屋を見分けるのに要るので触らない
  return bareRoomMaskEnabled() ? maskBareRoomNo(masked) : masked;
}

/**
 * 物件名に付いた素の部屋番号（「Mv.fm大阪大正405」「レジデンス 303（」「大正405の」）を ◯ に（「号室」の付く形は maskRoomNo）。
 *   2026-10-18 確かめる人（brain-self-review）と同じ線: 直前が漢字・カタカナ（または英字2字）・3〜4桁・直後が終わりか区切りの記号の時だけ
 *   （「1500 トークン」「365日」「131回」「築2005年」「家賃119,000円」は触らない）。
 *   弱い所A-3②: 直前が金額の語（費・料・金・賃・額・代・込・税・価・計）の時も触らない（「管理費8000の」「敷金1000、」）。
 *   戻す PII_MASK_BARE_ROOM=off（maskForEmbedding で使わない）
 */
const MONEY_WORD_BEFORE = /[費料金賃額代込税価計]$/;
export function maskBareRoomNo(s: string): string {
  return String(s ?? "").replace(/(?<=[一-龯々ァ-ヴー]|[A-Za-z]{2})(\s?)[0-9０-９]{3,4}(?=$|[のをがにはでとやもへ（()）・、。'"」』:：\]】/／]|[,，](?![0-9０-９]))/gm,
    (m, sp: string, offset: number, full: string) => (MONEY_WORD_BEFORE.test(full.slice(Math.max(0, offset - 1), offset)) ? m : `${sp}◯`));
}
function bareRoomMaskEnabled(): boolean {
  return typeof process === 'undefined' || (process.env?.PII_MASK_BARE_ROOM ?? '').toLowerCase() !== 'off';
}

// ─── 2026-12-24 作業員W1（統括役の頼み・個人情報を DeepSeek に渡さない決まり 414dc9d4 の線）: 年つきの生年月日を伏せる ─────────────
// 穴: maskPII の「月日を月に丸める」（DAY_DATE_REGEX）は年を残すので、見出しのすぐ後でない生年月日（「1996年5月14日生まれ」「生年月日は…」「誕生日は…」）は
//   「1996年5月中」になって出口の網（alt-pii-gate の LABELED_BIRTH_RE＝見出しのすぐ後だけ）をすり抜け、斜線・点（1996/5/14・1996.05.14）は丸めもされずに渡っていた。
//   直の口（vision-alt-provider.callDeepSeek）は出口の網も通らない（入口の伏せだけ）。作り物の値11通の点検（scripts/audit-alt-birthdate.ts）で道ごとに 3〜11/11 が年月を残して渡る。
//   → 別クラウドの出口（llm-request-sanitize の fetch の包み・DeepSeek／Qwen／Azure の chat/completions）で全部の道に1回だけ当てる。Claude・OpenAI には当てない（渡してよい・竹内さん）
// 伏せる形: ①見出しの後（生年月日・誕生日＋は／が／：／改行…）の日付（年は問わない・月日だけも）②日付の後に「生まれ・生・が生年月日・の誕生日」
//   ③見出しの無い古い年の日付（1920〜2009年・昭和／平成＝年月日か、丸めた「月中」まで・斜線と点は年月日）。③は前後に築・竣工・建築・リフォーム・入居・契約…
//   がある時は触らない（物件の資料の日付）。「2026年12月14日」「令和8年12月14日」「12月14日」（今の日付）・「1998年3月築」（日の無い年月）・「1996年」は触らない。全角の数字も同じ
export const BIRTHDATE_TOKEN = '[生年月日非表示]';
const BD_D = '[0-9０-９]';
const BD_SEP = '[/.\\-／．－]';
const BD_Y4 = `(?:[1１][9９]|[2２][0０])${BD_D}{2}`;
const BD_OLD_Y4 = `(?:[1１][9９][2-9２-９]${BD_D}|[2２][0０][0０]${BD_D})`;
const BD_MD_K = `${BD_D}{1,2}\\s*月\\s*(?:${BD_D}{1,2}\\s*日|中)`;
const BD_DATE = `(?<![0-9０-９A-Za-z])(?:${[
  `${BD_Y4}\\s*年\\s*${BD_D}{1,2}\\s*月(?:\\s*${BD_D}{1,2}\\s*日|中)?`,
  `(?:昭和|平成|令和)\\s*(?:${BD_D}{1,2}|元)\\s*年\\s*${BD_D}{1,2}\\s*月(?:\\s*${BD_D}{1,2}\\s*日|中)?`,
  `[SHRＳＨＲ]\\s*\\.?\\s*${BD_D}{1,2}\\s*${BD_SEP}\\s*${BD_D}{1,2}\\s*${BD_SEP}\\s*${BD_D}{1,2}`,
  `${BD_Y4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])`,
  `${BD_Y4}\\s*${BD_SEP}\\s*${BD_D}{1,2}(?:\\s*${BD_SEP}\\s*${BD_D}{1,2})?`,
  BD_MD_K,
].join('|')})(?![0-9０-９])`;
/** ① 見出しが先（「生年月日：」「生年月日は」「誕生日は」「生年月日（西暦）」「生年月日⏎」） */
const BD_CUE_BEFORE = new RegExp(`(生年月日|お?誕生日|生年月)((?:[はがのもを：:＝=、・（()）\\s]|西暦|和暦){0,8})(${BD_DATE})`, 'g');
/** ② 日付が先（「…生まれ」「…生」「…が生年月日」「…の誕生日」） */
const BD_CUE_AFTER = new RegExp(`(${BD_DATE})(\\s*(?:が|は|の)?\\s*)(生年月日|お?誕生日|生まれ|生(?![活産徒命きじ涯協]))`, 'g');
/** ③ 見出しの無い古い年の日付（年月日か丸めた「月中」まで） */
const BD_BARE_OLD = new RegExp([
  `(?<![0-9０-９])${BD_OLD_Y4}\\s*年\\s*${BD_MD_K}`,
  `(?:昭和|平成)\\s*(?:${BD_D}{1,2}|元)\\s*年\\s*${BD_MD_K}`,
  `(?<![0-9０-９A-Za-z/／.．\\-－])${BD_OLD_Y4}\\s*${BD_SEP}\\s*${BD_D}{1,2}\\s*${BD_SEP}\\s*${BD_D}{1,2}(?![0-9０-９])`,
].join('|'), 'g');
/** ③ を触らない前後の語（物件の資料・書類の日付）。入居者・契約者は人なので触る */
const BD_NOT_BIRTH_NEAR = /築|竣工|竣功|建築|新築|完成|建物|リフォーム|改装|改修|リノベ|設立|創業|登記|検査|入居(?!者)|契約(?!者)|更新|退去|解約|発行|交付|有効/;
/** 生年月日らしい物があるかの速い判定（無ければ何もしない＝送る文を1字も変えない） */
const BD_QUICK = /生年月|誕生日|生まれ|昭和|平成|[1１][9９][2-9２-９][0-9０-９]|[2２][0０][0０][0-9０-９]|[SHRＳＨＲ]\s*\.?\s*[0-9０-９]{1,2}\s*[/.\-／．－]|[0-9０-９]\s*月\s*[0-9０-９]{1,2}\s*日\s*(?:が|は|の)?\s*生/;
export function mightHaveBirthdate(text: string): boolean {
  return !!text && BD_QUICK.test(text);
}
/** 年つきの生年月日を BIRTHDATE_TOKEN に（純関数・見出しの語は残す）。生年月日らしい物が無い文は同じ文字列を返す */
export function maskBirthdates(text: string): string {
  if (!mightHaveBirthdate(text)) return text;
  const s = text
    .replace(BD_CUE_BEFORE, `$1$2${BIRTHDATE_TOKEN}`)
    .replace(BD_CUE_AFTER, `${BIRTHDATE_TOKEN}$2$3`);
  return s.replace(BD_BARE_OLD, (m: string, offset: number, full: string) => {
    const before = full.slice(Math.max(0, offset - 10), offset);
    const after = full.slice(offset + m.length, offset + m.length + 7);
    return BD_NOT_BIRTH_NEAR.test(before) || BD_NOT_BIRTH_NEAR.test(after) ? m : BIRTHDATE_TOKEN;
  });
}
