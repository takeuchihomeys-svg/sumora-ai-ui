// app/lib/await-customer-promise.ts — お客様の材料待ちの確認の約束（純関数・DB/LLM なし）
//
// 2026-12-06 作業員C（台帳 #976・統括役の頼み）: 「物件名ご教授いただけましたら室内イメージ等お調べさせて頂きます」のような
//   お客様の材料（物件名・URL 等）が先に要る確認の約束は、行動台帳の CONDITIONAL_PROMISE_RE が「約束ではない」として外していた。
//   そのためお客様が「はい！お願いいたします」と了承した番に、ブレインには開いている約束が届かなかった
//   （試験 q550＝見張り 12785。BRAIN_RULE6_OPEN_PROMISE を on にしても約束を果たす AIX にならない元）。
//   案: この形だけ「お客様の材料待ちの約束」（confirmation_promised・detail.awaitingCustomer）として開く。
//       期日はお客様が材料を送った時（detail.materialAt）から始まる＝材料が届くまでは遅れにしない。
//   「ご不明点ございましたら」「お気に召されましたら」等の材料でない条件は今まで通り約束にしない（材料の語が要る）。
//   既定 off（LEDGER_AWAIT_CUSTOMER_PROMISE=on で入る）。テスト: app/lib/__tests__/await-customer-promise.test.ts
type Env = Record<string, string | undefined>;

export function ledgerAwaitCustomerPromiseOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  // 画面からも読まれ得る（action-ledger）ので switch-stage を import せず、サーバーで置かれる globalThis.__switchStagedOn の口を使う
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("LEDGER_AWAIT_CUSTOMER_PROMISE", env, { kind: "off" }) : (env.LEDGER_AWAIT_CUSTOMER_PROMISE ?? "").trim().toLowerCase() === "on";
}

/** お客様に頼む材料の語（物件を指す物だけ） */
const MATERIAL_WORD = "物件名|物件のURL|物件URL|URL|リンク|お部屋の情報|物件情報|お部屋名|建物名|マンション名|住所|号室|スクショ|スクリーンショット|画像|お写真|写真";
/** 材料をお客様が送る条件（「物件名ご教授いただけましたら」「URLお送り頂き次第」） */
export const CUSTOMER_MATERIAL_COND_RE = new RegExp(
  `(?:${MATERIAL_WORD})[^。！!？?\\n]{0,8}?(?:ご教授|ご教示|お送り|教えて|お知らせ|ご共有|共有|送って|ご連絡)(?:頂|いただ)(?:け(?:ましたら|たら|れば)|き次第)`,
);
/** 確認の約束の言い方（action-ledger の BARE_CONFIRM_DECL_RE と同じ・ここでは材料の条件と同じ文の中だけ見る） */
const CONFIRM_DECL_RE = /(?:確認|お調べ|問い合わせ|お問い合わせ)(?:させて(?:頂|いただ)き|いたし|致し)ます/;
/** 材料の語の名前（detail.awaitingCustomer に入れる） */
const WHAT_RE = new RegExp(MATERIAL_WORD);

/** 文の並びから、材料待ちの確認の約束の文を探す（無ければ null） */
export function findAwaitCustomerConfirm(sentences: ReadonlyArray<string>): { sentence: string; evidence: string; what: string } | null {
  for (const s of sentences) {
    const n = s.normalize("NFKC");
    const c = n.match(CUSTOMER_MATERIAL_COND_RE);
    if (!c) continue;
    const d = n.slice((c.index ?? 0) + c[0].length).match(CONFIRM_DECL_RE);
    if (!d) continue;
    return { sentence: s, evidence: d[0], what: c[0].match(WHAT_RE)?.[0] ?? "物件名" };
  }
  return null;
}

/** お客様の通が材料（URL・画像・号室・建物の名前）を含むか */
const MATERIAL_ARRIVED_RE = /https?:\/\/|^\s*\[画像\]|号室|マンション|ハイツ|レジデンス|コーポ|ハイム|メゾン|ヴィラ|パレス|カーサ|シャトー|プラザ|コート|テラス|ハウス|ガーデン|グラン|ロイヤル|アーバン|ドエル|プレサンス|エステムコート|荘|棟/;
export function customerMaterialArrived(text: string | null | undefined): boolean {
  return MATERIAL_ARRIVED_RE.test(String(text ?? "").normalize("NFKC"));
}

/** 約束の後の最初のお客様の材料の時刻（期日はここから・無ければ null＝まだ始まらない） */
export function materialArrivedAt(promiseAt: string | null | undefined, msgs: ReadonlyArray<{ sender: string; text?: string | null; createdAt?: string | null }>): string | null {
  const t0 = Date.parse(promiseAt ?? "");
  if (!Number.isFinite(t0)) return null;
  for (const m of msgs) {
    if (m.sender !== "customer") continue;
    const t = Date.parse(m.createdAt ?? "");
    if (!Number.isFinite(t) || t <= t0) continue;
    if (customerMaterialArrived(m.text)) return m.createdAt ?? null;
  }
  return null;
}

/** ブレインの台帳の行に添える言葉 */
export function awaitCustomerNote(what: string, materialAt: string | null | undefined, fmt: (iso: string) => string): string {
  return materialAt
    ? `お客様の材料（${what}）待ちの約束・${fmt(materialAt)} に届いた＝期日はここから`
    : `お客様の材料（${what}）待ちの約束・まだ届いていない（期日はまだ始まらない）`;
}
