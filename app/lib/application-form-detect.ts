/**
 * 申込フォーム検知モジュール（サーバー・クライアント共通）
 *
 * お客さんが送ってきたテキストが「記入済みの入居申込フォーム」かどうかを判定する。
 * - line-webhook（サーバー）: 検知したら status を "applying"（申込・審査中）に自動昇格
 * - app/page.tsx（クライアント）: 確認バナー表示のフォールバック（画像フォーム等サーバーが拾えないケース用）
 *
 * キーワードリストをここに一元化することで、これまで page.tsx / generate-reply /
 * suggest-status-update に分散していた検知ロジックのドリフトを防ぐ。
 *
 * 注意: 「生年月日」は「代表者生年月日」の部分文字列なので、必ず法人判定を先に行う。
 */

export type ApplicationFormDetection = {
  detected: boolean;
  formType: "corporate" | "individual" | null;
  matchedKeywords: string[];
};

// ── 法人フォーム ──────────────────────────────────────────────
// A: 1ヒットで即確定（【法人御契約】ヘッダー等）
const CORPORATE_IMMEDIATE = /法人御契約|法人契約|法人名義/;
// B: 2つ以上ヒットで確定（フォームの項目ラベル）
const CORPORATE_FIELDS = [
  "法人名", "会社名", "代表者名", "代表者生年月日", "登記住所",
  "本社所在地", "設立", "資本金", "事業内容",
  "年商", "従業員数", "入居者名", "法人番号",
];
const CORPORATE_THRESHOLD = 2;

// ── 個人フォーム ──────────────────────────────────────────────
// 1ヒットで即確定（フォームそのものを指す語）
const INDIVIDUAL_IMMEDIATE = /入居申込書|入居申込|申込みフォーム|申込フォーム|申し込み書/;
// 3つ以上ヒットで確定（フォームの項目ラベル）
// ※「保証人」は「連帯保証人」を部分一致でカバーするため連帯保証人は別途入れない（二重カウント防止）
const INDIVIDUAL_FIELDS = [
  "氏名", "フリガナ", "生年月日", "現住所", "緊急連絡先",
  "勤務先", "続柄", "住居年数", "入居者", "申込書",
  "保証人", "年収", "職業",
];
const INDIVIDUAL_THRESHOLD = 3;

// ── 即時語だけの文は「フォームでない」（2026-09-23 課題②・fail-closed）──────────
// 実物（365日・お客様テキスト）: 個人／項目8+ の59会話は86.4%が申込に至った（至っていない8件は記録なし期）＝本物。
//   一方 法人の即時語（法人契約 等）1語だけ・項目0 の文は 3会話中 2会話が誤検知（「法人契約は可能ですか」型の普通の文・135〜243字）。
//   即時語は「フォームそのものを指す語」だが、質問文にも出る。項目ラベルが1つも無い文はフォームではない。
//   ※ 即時語そのもの（入居申込書 ⊃ 申込書）を項目に数えないため、即時語を消してから数える。
//   ※ 分割送信の結合フォールバック（hasApplyHintKeyword → 直近8件を結合）は変えない。結合後に項目が1つでも付けば通る。
const IMMEDIATE_MIN_FIELDS = 1;
function countFormFieldsExcludingImmediate(t: string, immediate: RegExp): number {
  const stripped = t.replace(new RegExp(immediate.source, "g"), "");
  const corp = CORPORATE_FIELDS.filter((kw) => stripped.includes(kw));
  const ind = INDIVIDUAL_FIELDS.filter((kw) => stripped.includes(kw) && !corp.some((ck) => ck.includes(kw)));
  return corp.length + ind.length;
}

// ── 分割送信フォールバック用（webhookで直近メッセージを結合して再判定するトリガー）──
const APPLY_HINT = /氏名|フリガナ|緊急連絡先|勤務先|法人名|代表者|登記住所|保証人/;

/**
 * テキストが記入済み申込フォームかどうかを判定する。
 * 法人 → 個人の順にチェック（代表者生年月日が個人側の生年月日に食われないように）。
 */
export function isApplicationFormMessage(text: string): ApplicationFormDetection {
  const t = text ?? "";
  if (!t.trim()) return { detected: false, formType: null, matchedKeywords: [] };

  // ① 法人フォーム
  if (CORPORATE_IMMEDIATE.test(t) && countFormFieldsExcludingImmediate(t, CORPORATE_IMMEDIATE) >= IMMEDIATE_MIN_FIELDS) {
    return { detected: true, formType: "corporate", matchedKeywords: [t.match(CORPORATE_IMMEDIATE)![0]] };
  }
  const corpMatched = CORPORATE_FIELDS.filter((kw) => t.includes(kw));
  if (corpMatched.length >= CORPORATE_THRESHOLD) {
    return { detected: true, formType: "corporate", matchedKeywords: corpMatched };
  }

  // ② 個人フォーム
  if (INDIVIDUAL_IMMEDIATE.test(t) && countFormFieldsExcludingImmediate(t, INDIVIDUAL_IMMEDIATE) >= IMMEDIATE_MIN_FIELDS) {
    return { detected: true, formType: "individual", matchedKeywords: [t.match(INDIVIDUAL_IMMEDIATE)![0]] };
  }
  const indMatched = INDIVIDUAL_FIELDS.filter((kw) => t.includes(kw) && !corpMatched.some((ck) => ck.includes(kw)));
  if (indMatched.length >= INDIVIDUAL_THRESHOLD) {
    return { detected: true, formType: "individual", matchedKeywords: indMatched };
  }

  return { detected: false, formType: null, matchedKeywords: [...corpMatched, ...indMatched] };
}

/**
 * 2026-12-10 竹内さん（KB 944f1baa→34c4e0e6「物件資料読み取ってへんになっているのでは」・effba46a）: 画面の帯は直近のお客様の通をつないで検知する。
 *   こちらが送った物件の資料をお客様が送り返すと、画像の書き起こし（"[画像] 【物件の資料】…"・image-label の見出し）の
 *   「保証会社利用必須（法人契約対象）」「保証会社名：」が法人の即時語・項目に当たり「申込フォームが届きました」と出た（1通ずつでは当たらない）。
 *   物件の資料の書き起こしはお客様の申込の情報ではない＝つなぐ前に外す（見出しの無い画像・他の見出しの画像はそのまま＝画像の申込書の拾いは変えない）
 */
export const PROPERTY_SHEET_OCR_RE = /^\s*\[画像\]\s*【物件の資料】/;
export function applyFormJoinText(texts: ReadonlyArray<string | null | undefined>): string {
  return texts.map((t) => t ?? "").filter((t) => !PROPERTY_SHEET_OCR_RE.test(t)).join("\n");
}

/**
 * 単発では閾値未満でも申込フォームの一部かもしれないテキストか？
 * （webhook側で直近の顧客メッセージを結合して再判定するトリガーに使う）
 */
export function hasApplyHintKeyword(text: string): boolean {
  return APPLY_HINT.test(text ?? "");
}

/**
 * 申込前ステータス一覧（これらのステータスからのみ applying へ自動昇格する）。
 * closed_won / closed_lost / applying系（application, screening, contract）を
 * 含めないことで、冪等かつダウングレード禁止を DB の .in() ガードで担保する。
 * app/lib/status-normalize.ts の STATUS_ALIAS の pre-applying 系と一致させること。
 */
export const PRE_APPLY_STATUSES = [
  "hearing",
  "first_reply",
  "condition_hearing",
  "property_search",
  "proposing",
  "property_recommendation",
  "viewing",
  "estimate_request",
  "availability_check",
];
