// app/lib/daily-greeting.ts
// 「お世話になっております」は1日1回（その日こちらがはじめて送る LINE にだけ付ける）。純関数・DB 依存なし。
//
// 2026-09-22 竹内「お世話になっておりますの部分も今日お客さんとやりとりしているのに AIX で出てしまうことがある。
//   今日初めてのLINEだったらお世話になっておりますをつける／今日初めてじゃないときはお世話になっておりますはつかわない」
//
// ■ 実測（scripts/audit-aix-osewa-sameday.ts・直近60日・文のある送信）
//   手打ち: 今日はじめて 58.0% ／ お客様からだけ届いている日のこちらの1通目 43.2% ／ **こちらが今日すでに送った後 9.5%**
//   AIX  : 今日はじめて 26.0% ／ お客様からだけ届いている日のこちらの1通目 33.3% ／ **こちらが今日すでに送った後 2.7%（31通）**
// ■ 付いてしまう経路（実物を読んで見つけた）
//   ① 画面の判定が AIX の送信を数えていなかった（page.tsx `!m.isAix`）→ 今日のやり取りが AIX だけだと「今日まだ送っていない」
//   ② AIX テンプレートは「お世話になっております」固定（TemplateModal が AIX カテゴリだけ staffMessagedToday=false を強制）
//   ③ AIX 本体は画面から渡された一覧だけで判定 → 1分前に手打ちで送った通が一覧にまだ無い（08:35 手打ち → 08:36 AIX で付いた）
//   ④ 物件確認した（物件なかった）の固定文に「〇〇さんお世話になっております！！」が直書き
// ■ 直した形（四者同名）: 「今日こちらが送ったか」を sentByStaffToday（＋サーバーでは DB）で1回決め、
//   AIX の仕上げ（finalize）で applyDailyGreeting を全経路に通す。
//   - 今日すでに送った → 冒頭の挨拶（お世話になっております／夜分遅くに失礼致します）を消す
//   - 今日はじめて → 挨拶が無ければ決まった挨拶（buildGreeting の値）を付ける
//     （初回は「ご連絡頂きありがとうございます」・夜にこちらから届ける連絡は「夜分遅くに失礼致します」＝以前の竹内さん方針のまま）
//   - 物件カード・御見積書の金額の通（【】・🌟 で始まる）には付けない

const JST_MS = 9 * 3600_000;
const jstDay = (t: number) => new Date(t + JST_MS).toISOString().slice(0, 10);

export type DayMsg = { sender?: string | null; createdAt?: string | null; rawCreatedAt?: string | null };

/** 今日（日本時間）こちらが1通でも送っているか（手打ち・AIX・画像すべて。時刻の無い通は数えない） */
export function sentByStaffToday(messages: ReadonlyArray<DayMsg>, now: number = Date.now()): boolean {
  const today = jstDay(now);
  return messages.some((m) => {
    if (m.sender !== "staff") return false;
    const iso = m.rawCreatedAt ?? m.createdAt;
    const t = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(t) && jstDay(t) === today;
  });
}

/** 冒頭の挨拶（先頭2行までを見る。「〇〇さん」だけの行の次の行に挨拶がある形も拾う） */
const HEAD_OSEWA_RE = /^([ \t　]*(?:[^\n！!。]{0,15}(?:さん|様)[、,]?[ \t　]*)?)(?:いつも)?お世話になっております[😊😌🙇]*[！!。]*[ \t　]*/;
const HEAD_NIGHT_RE = /^([ \t　]*(?:[^\n！!。]{0,15}(?:さん|様)[、,]?[ \t　]*)?)夜分(?:遅く)?に?(?:大変)?失礼(?:致|いた)?します[😊😌🙇]*[！!。]*[ \t　]*/;
/** 既に冒頭にある挨拶・書き出し（これがあれば足さない） */
const ANY_OPENING_RE = /お世話になっております|夜分|お待たせ(?:致|いた)しました|ご連絡(?:頂|いただ)きありがとう|はじめまして|初めまして|(?:本日|先日|昨日)(?:は)?[^\n]{0,10}(?:ありがとう|失礼)|お時間(?:頂|いただ)き/;
/** 条件を受け取ったお礼の書き出し（これも挨拶として数える・AIX_GREETING_COND_THANKS） */
export const COND_THANKS_OPENING_RE = /ご条件(?:を)?お送り(?:頂|いただ)き(?:まして)?(?:誠に)?ありがとう/;
// 画面（AixModal・page.tsx）からも読まれる部品なので switch-stage（node:async_hooks）は使わず env だけで読む（画面では常に off＝今と同じ）
// 2026-12-03 作業員L 2代目（merge-1203c・stage-coverage の試験）: 段階の名簿で読む。このファイルは画面からも読まれる＝switch-stage を import せず、
//   サーバーで置かれる globalThis.__switchStagedOn の口を使う（aix-boundary・company-facts と同じ）。口が無い所は今までの env の =on だけ（既定 off）
export const condThanksOpeningOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("AIX_GREETING_COND_THANKS", env, { kind: "off" }) : String(env.AIX_GREETING_COND_THANKS ?? "").trim().toLowerCase() === "on";
};
/** 付けない通（物件カード・御見積書の金額・画像や URL だけ） */
const NO_GREETING_HEAD_RE = /^\s*(?:【|🌟|\[画像\]|https?:\/\/|（室内イメージ）)/u;

export type DailyGreetingResult = { text: string; action: "removed" | "added" | "none" };

/**
 * その日の挨拶を決定論でそろえる（AIX の仕上げで全経路に通す）。
 * @param staffSentToday 今日こちらが既に送っているか（sentByStaffToday ＋ サーバーの DB 確認）
 * @param greetingPhrase 今日はじめての時に使う挨拶（buildGreeting の値。"" なら付けない）
 * @param name 「〇〇さん」（分からなければ ""）
 */
/**
 * 2026-10-08 竹内「AIX テンプレート竹内の方に寄せる」: 挨拶を外して「〇〇さん」だけの行が残る時、次の行の本文を同じ行につなぐ（joinNameLine）。
 *   竹内さんの手打ち（8/1〜）: 「〇〇さん」で始まる通 353 のうち名前だけの行 7（2%）・名前＋本文 162・名前＋挨拶 184（書き手 A＝呼び名の後で改行しない）。
 *   つなぐのは次の行が普通の文の時だけ（🌟・【・・・※・（・①〜・名前で始まる行・空行はつながない）。消す文字は無い（改行1つだけ）。AIX の出口だけで使う
 */
export function joinNameOnlyLine(text: string): string {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => l.trim());
  // 「〇〇さん」だけ（「お客様」「〇〇様」の行は呼び方の出口 okyaku-address が直す物なので触らない）
  if (i < 0 || !/^[ \t　]*[^\n！!。、\s]{1,15}さん[ \t　]*$/.test(lines[i])) return text;
  // 名前の行の後の空行1つは飛ばす（「〇〇さん⏎⏎本文」も竹内さんの形では1行）
  const j = lines[i + 1] !== undefined && !lines[i + 1].trim() ? i + 2 : i + 1;
  const next = lines[j];
  if (next === undefined || !next.trim() || /^[\s　]*(?:🌟|【|・|※|（|\(|[①-⑳]|[^\n！!。]{1,15}(?:さん|様))/u.test(next)) return text;
  return [...lines.slice(0, i), `${lines[i].trim()}${next.trim()}`, ...lines.slice(j + 1)].join("\n");
}

export function applyDailyGreeting(text: string, opts: { staffSentToday: boolean; greetingPhrase: string; name: string; joinNameLine?: boolean }): DailyGreetingResult {
  if (!text?.trim()) return { text, action: "none" };
  const lines = text.split("\n");
  const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0).slice(0, 2);
  if (opts.staffSentToday) {
    for (const i of idx) {
      const m = HEAD_OSEWA_RE.exec(lines[i]) ?? HEAD_NIGHT_RE.exec(lines[i]);
      if (!m) continue;
      const keepName = m[1].trim();
      const rest = lines[i].slice(m[0].length).trim();
      // 「〇〇さんお世話になっております！！」→「〇〇さん」＋本文（名前の行は残す＝実送信の2通目以降は名前行か本題から）
      //   挨拶の直後にまた名前が続く1行（「〇〇さんお世話になっております！！〇〇さんにオススメ…」・全件監査の実物）は名前を重ねない
      const replaced = /^[^\n！!。]{0,15}(?:さん|様)/.test(rest) ? rest : [keepName, rest].filter(Boolean).join("");
      const out = replaced ? [...lines.slice(0, i), replaced, ...lines.slice(i + 1)] : [...lines.slice(0, i), ...lines.slice(i + 1)];
      const removedText = out.join("\n").replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n");
      return { text: opts.joinNameLine ? joinNameOnlyLine(removedText) : removedText, action: "removed" };
    }
    return { text, action: "none" };
  }
  if (!opts.greetingPhrase) return { text, action: "none" };
  const head = idx.map((i) => lines[i]).join("\n");
  if (ANY_OPENING_RE.test(head)) return { text, action: "none" };
  // 2026-12-03 作業員D（YUMA の場面1・統括役の頼み）: AIX【物件ピックアップした】は条件を受け取った直後の番に「〇〇さんご条件お送り頂きありがとう御座います」で
  //   始めるよう指示している（aix/action の psGreetingPhrase）。この書き出しを挨拶と数えず「ご連絡頂きありがとうございます」等をもう1行足していた（挨拶が2行重なる）。
  //   竹内さん・スタッフの実送信（30日・17通）: 「ご条件お送り頂きありがとうございます」で始まる通に別の挨拶の行は無い 8/8（はじめましての自己紹介の通は別の型）。
  //   足さない方向だけ（文字は消さない）。スイッチ AIX_GREETING_COND_THANKS（既定 off）
  if (condThanksOpeningOn() && COND_THANKS_OPENING_RE.test(head)) return { text, action: "none" };
  const first = idx[0];
  if (first === undefined || NO_GREETING_HEAD_RE.test(lines[first])) return { text, action: "none" };
  // 1行目が「〇〇さん」だけ → その行に挨拶をつなぐ（名前と挨拶は同じ行＝実送信の形）
  const nameOnly = /^[ \t　]*[^\n！!。]{1,15}(?:さん|様)[、,]?[ \t　]*$/.test(lines[first]);
  if (nameOnly) {
    const out = [...lines];
    out[first] = `${lines[first].trim().replace(/[、,]$/, "")}${opts.greetingPhrase}`;
    return { text: out.join("\n"), action: "added" };
  }
  // 1行目が「〇〇さん」で始まる本文 → 名前の後ろに挨拶の行を挟む
  // 名前の直後が助詞（「〇〇さんにオススメ」）の時は文の一部なので切り離さない（下の「先頭に挨拶の行を足す」に回す）
  const afterName = opts.name ? lines[first].trim().slice(opts.name.length) : "";
  const nameHead = opts.name && lines[first].trim().startsWith(opts.name) && !/^[にのがはへもとを]/.test(afterName) ? opts.name : "";
  if (nameHead) {
    const out = [...lines];
    const body = lines[first].trim().slice(nameHead.length).replace(/^[、,\s　]+/, "");
    out[first] = `${nameHead}${opts.greetingPhrase}`;
    if (body) out.splice(first + 1, 0, body);
    return { text: out.join("\n"), action: "added" };
  }
  return { text: `${opts.name}${opts.greetingPhrase}\n${text.replace(/^\n+/, "")}`, action: "added" };
}

// ─────────────────────────────────────────────────────────────────────────────
// 「今日こちらが会話文を送ったか」（資料文・画像は数えない）— テンプレート最適化（AIX→テンプレ）の挨拶で使う
//
// 2026-09-26 竹内「こちらが言ったことの関係性…たとえば AIX からテンプレートの場合は挨拶入れない等」
// ■ 実測（scripts/audit-staff-relation.ts・template_selection_logs 180日 420件の「最適化した文 × スタッフが送った文」）
//   - 今日こちらが会話文を送っている時に、最適化した文の冒頭に挨拶が残った → 9/22 の方針以降 9件、送った6件は **6件ともスタッフが消した**（残した0件）
//     出所: テンプレの挨拶は入口（applyGreetingSwap）で消えるが、LLM が【AIX物件情報】（AIX の本文の冒頭「〇〇さんお世話になっております！！」）を写して足していた
//   - 今日こちらが送ったのが**資料文だけ**（🌟物件カード・【】見積の本体・室内イメージの URL・画像）の時は、
//     最適化した文の挨拶をスタッフが残した 37/38（97%）・無い時に足した 13/61 → 資料文は「その日の会話文」に数えないのがスタッフの形
//     （姉妹の測定 R2a: 資料だけの日の添え文は挨拶か呼びかけ 67%／会話文がある日は 13%）
// ■ AIX 本体の仕上げ（applyDailyGreeting に sentByStaffToday＝画像も数える）は今回は変えない（測っていないため）。
//   テンプレート最適化の入口（applyGreetingSwap）・プロンプト・出口だけ、スタッフの形に合わせてこちらを使う。
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 資料文（その日の会話文に数えない通）: 物件カード・御見積書の本体・画像・動画・URL だけの通
 * 2026-09-26 反証レビューで追加: 「①【物件名】初期費用さらに🌟〇円割引」（複数物件の見積の本体・30日で12通）・[スタンプ]・[ファイル]・[通話リクエスト]
 *   （generate-reply の hasAnyStaffTextMsg もスタンプ・ファイルを会話文に数えない＝同じ扱いにそろえる）。
 *   template_selection_logs 180日 421件ではこの追加で判定が変わる行は0件。資料側に倒すと出口（挨拶を消す）が通らなくなる方向＝誤削除は増えない。
 */
const MATERIAL_HEAD_RE = /^\s*(?:【|🌟|[①-⑳]\s*【|\[(?:画像|動画|スタンプ|ファイル|通話リクエスト)\]|https?:\/\/|（室内イメージ）)/u;
export function isMaterialOnlyText(text: string | null | undefined): boolean {
  const t = (text ?? "").trim();
  return !t || MATERIAL_HEAD_RE.test(t);
}

export type TalkMsg = DayMsg & { text?: string | null };

// ─────────────────────────────────────────────────────────────────────────────
// 2026-10-13 竹内さん（ゆーた 969f0162・10/09 の画面）「今日お世話になっておりますの挨拶は入っているのに、なぜ2回目の挨拶が生成されているのか。
//   挨拶はお客さん1人につき1日一度で、2度目からは挨拶抜きで LINE を入れること」
// ■ 実物: 12:31 こちら「お世話になっております！！⏎1件新着で…」→ 13:48 お客様「ありがとうございます。拝見させていただきます！」→
//   サーバーの下書き（ai_draft_shown）は「はい😊！！⏎お手隙の際に…」＝挨拶なし（generate-reply の判定 alreadyGreetedToday=true で正しい）。
//   画面が入力欄に出す時（page.tsx refreshDraftGreeting → refreshDraftGreetingForNow ensureDaily）に、会話を開いた瞬間の一覧
//   （conv.messages。開いた直後はまだ読み込み前で空のことがある）で「今日まだ会話文を送っていない」と決め、「ゆーたさんお世話になっております！！」を足していた。
//   ＝事実（今日すでに挨拶した）が DB にあるのに、画面の手元の一覧だけで決めていた（足す向きの材料が届いていない）。
// ■ 直した形: その日の挨拶の事実は「こちらの送信（手打ち・AIX・予約送信・グループ経由すべて＝messages の staff）の本文に今日（JST）
//   挨拶があるか、会話文があるか」で決める。挨拶の語を含む通は資料文の形（🌟・【）でも「挨拶済み」に数える（hasGreetingPhrase）。
//   画面は足す向きを DB の今日の送信で決め直す（page.tsx）。戻す: GREETING_ONCE_PER_DAY=off（数え方）／NEXT_PUBLIC_DRAFT_GREETING_DB=off（画面）
// ─────────────────────────────────────────────────────────────────────────────

/** その日の挨拶を済ませた印の語（先頭3行で見る。結びの「今後ともお世話になります」等を拾わないため） */
const GREETING_PHRASE_RE = /お世話になっております|お世話になります|はじめまして|初めまして|夜分(?:遅く)?に?(?:大変)?失礼(?:致|いた)?します/;
export function hasGreetingPhrase(text: string | null | undefined): boolean {
  const head = (text ?? "").split("\n").filter((l) => l.trim()).slice(0, 3).join("\n");
  return GREETING_PHRASE_RE.test(head);
}

export function greetingOncePerDayEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.GREETING_ONCE_PER_DAY ?? "").trim().toLowerCase() !== "off";
}

/** この通は「その日の挨拶・会話」に数えるか（会話文、または挨拶の語を含む通） */
export function countsAsTalkOrGreeting(text: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  if (!isMaterialOnlyText(text)) return true;
  return greetingOncePerDayEnabled(env) && hasGreetingPhrase(text);
}

/** 今日（日本時間）こちらが会話文（資料文・画像・動画ではない通）か挨拶の入った通を1通でも送っているか。時刻の無い通は数えない */
export function staffTalkedToday(messages: ReadonlyArray<TalkMsg>, now: number = Date.now()): boolean {
  const today = jstDay(now);
  return messages.some((m) => {
    if (m.sender !== "staff" || !countsAsTalkOrGreeting(m.text)) return false;
    const iso = m.rawCreatedAt ?? m.createdAt;
    const t = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(t) && jstDay(t) === today;
  });
}

/**
 * 2026-10-08 竹内さんの決定8: AIX の挨拶の「今日もう送ったか」を返信と同じ数え方（会話文だけ＝staffTalkedToday・🌟物件カード・【】見積の本体・
 *   室内イメージ・画像は数えない＝greeting.computeAlreadyGreetedToday の GREETING_TALK_ONLY_R8）にそろえる。
 *   aix/action の staffMessagedToday（挨拶の行の決定 buildGreeting・見積書の2通目の形・内覧の前の挨拶）と aix-template-generate の staffSentToday に効く。
 *   実測（scripts/audit-aix-greeting-day.ts・8/8〜の押下 1,521）: 判定が変わるのは 11件（0.7%・見積書6・オススメ2 等＝その日に資料の文だけを送っていた日）。
 *   戻す: AIX_GREETING_TALK_ONLY=off（旧＝画像も含めて1通でも送っていれば「送った」）。返信側を戻す GREETING_TALK_ONLY_R8=off でも一緒に戻る
 */
export function aixGreetingTalkOnly(env: Record<string, string | undefined> = process.env): boolean {
  const off = (v: string | undefined) => (v ?? "").trim().toLowerCase() === "off";
  return !off(env.AIX_GREETING_TALK_ONLY) && !off(env.GREETING_TALK_ONLY_R8);
}
