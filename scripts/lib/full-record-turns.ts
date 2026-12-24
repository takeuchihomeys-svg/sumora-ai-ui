// scripts/lib/full-record-turns.ts — 全部の記録の物差し 段1（台帳 #1682・KB b8746c44）の純な部品（LLM 0・本文は返さない＝種類の名前と数だけ）
// 2026-12-25 作業員W2（統括役 12/24 夜・竹内さん「返信の質って、ここの4週間とかじゃなくて、もっと前のやつも見たらわかるやん…なんでここ4週間っていう縛りが毎回出てくるんかな。ここがボトルネックやん」）:
//   竹内さんの全部の番（5/30〜12/20・送った文・押した AIX・直した下書き）を1番ずつ並べ、①お客様の発言の合図 ②その時の駅（apply-route-map）③竹内さんの一手
//   ④次の番までの間 ⑤結末 と、その時の材料を作り直せるか（穴）を出す。W1 の #1681（作戦の表）がこの出力を読む（読み出しを2回しない・統括役）
//   番の決め（guide-measure.guideTurnsOf と違う所）: お客様の束の後の竹内さんの最初の通が AIX でも番にする。guideTurnsOf は最初の通が AIX の番を飛ばす
//   （最初の通の is_aix_generated で外し、次の手打ちの通は「前の通がこちら」で外す）＝地図の監査（audit-route-progress-takeuchi）はその番を数えていない
//   2026-12-25 1時 W2（統括役の点検 7つ・DB で1つずつ確かめた）: ①押した AIX の二重を落とす（dedupePressedAix）②追客の番（こちらの通の後 24時間以上お客様の返事が無く続けた送信）を
//   前の番に混ぜずに番にする・吹き出し／番／会話の3つで数える ③番の場面は答え（押した AIX の種類）から作らずお客様の束の文から（turnSceneOf）
//   ④地図に当てる材料から今の値（会話の状態・ブレインの段階 等）を外す（preTurnStateInput）⑤主の物差し（Wilson の幅）と台帳の見込みの欄・前と後の番ごとの答え合わせ
//   2026-12-25 5時 W2（W1 の頼み3・作戦の表 #1681 が番の型と内覧までの日で引く）: 番ごとに2つ足す（どちらも地図に当てない番＝対象外・穴は null）
//   ・routeType＝その番のお客様の発言の型（app/lib/brain-route-type.routeTypeOf。locateAt が地図に当てる時と同じ入力＝束の文・前のこちらの通・受けだけか＝本番 brain-core と同じ形）。拾えない番は null
//   ・daysToViewing＝その番の時刻から見た、これからの内覧の日までの日数（今日=0・明日=1）。番の時刻＝地図に当てた時刻 T（お客様の最後の通の1秒後・追客の番はこちらの通の1秒前）の JST の日。
//     これからの内覧＝customer-state の upcomingViewing（済み・取りやめでない今日以降の一番早い予定）。過ぎた予定は null（upcomingViewing は今日より前の予定を持たない＝負の数は出ない・
//     daysToViewingOf も負なら null）。今日の予定は時刻が過ぎていても 0（日で見る）。内覧が無い・日が分からない（待ち合わせの文で日付が読めない）番も null
import { closeKindOf, handInviteOf, HAND_INVITE_AFTER_AIX_MS } from "./guide-measure";
// 2026-12-25 W2（統括役の決め1「guideTurnsOf を fullTurnsOf に揃える」）: 番の切り方は turn-segments（地図の監査 guideTurnsOf の fullTurns と同じ正本）
import { turnSegmentsOf, FOLLOWUP_GAP_MS } from "./turn-segments";
import { isAddonAfterAix } from "../../app/lib/closing-chance";
import { resolveReplyScene } from "../../app/lib/reply-scene";
import type { CustomerStateInput } from "../../app/lib/customer-state";
import { wilson } from "./prod-yardstick";

export type FMsg = { sender: string; text: string | null; created_at: string; staff_writer?: string | null; staff_writer_source?: string | null; is_aix_generated?: boolean | null; image_url?: string | null; image_expires_at?: string | null };
export type FAix = { aix_type: string | null; sent_at: string | null; created_at: string };
export type FTurn = {
  /** 番の最初のこちらの通の位置（古い順の messages の添字） */ i: number;
  at: string; endAt: string | null; firstIsAix: boolean; writerSrc: string | null;
  /** first＝お客様の束の直後の通から竹内さん／after_other＝ほかのスタッフが先に返し、同じ並びで竹内さんが続けた（竹内さんの通の所から番にする）
   *  ／followup＝こちらの通の後 FOLLOWUP_GAP_MS 以上お客様の返事が無く、竹内さんが続けて送った（追客の番・12/25 W2） */ joined: "first" | "after_other" | "followup";
  act: string; actKind: "aix" | "reply"; handInvite: "invite_viewing" | "invite_apply" | null;
  lastCustAt: string; firstCustAt: string;
  /** お客様の束の文（[画像] で始まる通は外す＝locateAt の turnText と同じ形）。出力には出さない（合図を作るだけ） */ burstText: string;
  /** お客様の束の通（[画像] の通も入れる・新しい6通まで・古い順）＝番の場面の読み（second-takeuchi-records.customerTurnBefore と同じ形）。出力には出さない */ burstRaw: string;
  /** 束の通が全部画像で、画像の期限が切れている（読みの文も無い） */ burstImageLost: boolean;
  /** 最後のお客様の通から番までの時間（時間）＝こちらの返しの遅れ（番の時に分かる） */ quietH: number;
  /** 追客の番だけ: こちらの前の通からの時間（お客様の返事が無い時間・時間）。ほかは null */ silentH: number | null;
  /** 追客の番だけ: こちらの前の通の時刻（locateAt の lastStaffAt＝本番 brain-core の lastStaffAtIfStaffLast と同じ形）。ほかは null */ prevOursAt: string | null;
};

const H = 3_600_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
/**
 * 2026-12-25 W2（統括役の点検 2「番の単位」）: こちらの並びの中で、前のこちらの通から FOLLOWUP_GAP_MS 以上空いた通は追客の番にする。
 *   12/25 本番: 竹内さんの送信で、前の通もこちら・24時間以上空いた物 167通（6時間以上 211・1時間以上 275）。段1 はこれを前の番に混ぜていた
 *   ＝「返事が止まった」（合図の8つの1つ・待つ作戦 KB f94d233b）の番が表に無く、地図の分かれ道「音信不通」（apply-route-map・SILENT_DAYS）も当てていなかった
 *   2026-12-25 2時（決め1）: 線の正本は turn-segments.ts（ここは読む側のために同じ名前で出す）
 */
export { FOLLOWUP_GAP_MS };

/**
 * 竹内さんの番（古い順の messages と AIX の記録から）。番＝お客様の束の後の、最初のこちらの通（手打ちでも AIX でも）から次のお客様の通まで。
 * こちらの並びは FOLLOWUP_GAP_MS 以上の間で切る（後ろの切れ＝追客の番）。
 * 書き手＝番のこちらの通の中で最初に分かった書き手（AIX の通は書き手が空の事がある）。writer の番だけ返す（既定 takeuchi）
 */
export function fullTurnsOf(msgs: ReadonlyArray<FMsg>, aix: ReadonlyArray<FAix>, o: { writer?: string | null; nowMs?: number; followupGapMs?: number } = {}): FTurn[] {
  // writer: null の時は書き手が1通も分からない番（AIX だけの番など）を返す（数えるため）
  const writer = o.writer === undefined ? "takeuchi" : o.writer;
  const now = o.nowMs ?? Date.now();
  const ms = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const out: FTurn[] = [];
  // 2026-12-25 2時 W2（決め1）: 番の切り方（束・こちらの並びの切れ・書き手・従業員の後に続けた番・追客の番）は turn-segments の正本（地図の監査と同じ）
  for (const sg of turnSegmentsOf(ms, { writer, gapMs: o.followupGapMs ?? FOLLOWUP_GAP_MS })) {
    const burst = ms.slice(sg.burstFrom, sg.burstTo);
    const lastCust = burst[burst.length - 1];
    const texts = burst.filter((x) => !/^\[画像\]/.test(String(x.text ?? "").trim())).map((x) => String(x.text ?? "").trim()).filter(Boolean);
    const rawTexts: string[] = [];
    for (let q = burst.length - 1; q >= 0 && rawTexts.length < 6; q--) { const tx = String(burst[q].text ?? "").trim(); if (tx) rawTexts.push(tx); }
    const imgOnly = burst.every((x) => { const t = String(x.text ?? "").trim(); return !t || t === "[画像]"; });
    const lost = imgOnly && burst.every((x) => !x.image_url || (x.image_expires_at != null && Date.parse(x.image_expires_at) < now));
    // 2026-12-25 W2: 従業員が先に一言返し、同じ並び（次のお客様の通の前）で竹内さんが AIX・文を続けた番も、竹内さんの通の所から竹内さんの番にする（22b2511e の試しで 30行中 29行がこの形）
    const ours = ms.slice(sg.start, sg.to);
    const joined: FTurn["joined"] = sg.joined;
    const endAt = sg.endAt;
    const m = ours[0];
    const inTurn = (a: FAix) => { const at = a.sent_at ?? a.created_at; return Date.parse(at) >= Date.parse(m.created_at) - 1000 && (!endAt || at < endAt); };
    const aixHere = [...aix].filter(inTurn).sort((a, b) => (a.sent_at ?? a.created_at).localeCompare(b.sent_at ?? b.created_at))[0];
    const typed = ours.filter((x) => !x.is_aix_generated);
    const anyAixMsg = ours.some((x) => x.is_aix_generated);
    const act = aixHere?.aix_type ? `aix:${aixHere.aix_type}` : anyAixMsg ? "aix:unknown" : `reply:${closeKindOf(typed.map((x) => String(x.text ?? "")).join("\n"))}`;
    let handInvite: FTurn["handInvite"] = null;
    if (act.startsWith("aix:")) {
      const a0 = aixHere ? Date.parse(aixHere.sent_at ?? aixHere.created_at) : Date.parse(m.created_at);
      const aixMsgs = ours.filter((x) => x.is_aix_generated).map((x) => ({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: true }));
      handInvite = handInviteOf(typed.filter((x) => Date.parse(x.created_at) >= a0 && Date.parse(x.created_at) - a0 <= HAND_INVITE_AFTER_AIX_MS)
        .map((x) => ({ text: String(x.text ?? ""), afterAix10: isAddonAfterAix({ at: Date.parse(x.created_at), writer: x.staff_writer ?? null, aix: false }, aixMsgs) }))) ?? null;
    }
    const prevOursAt = sg.prevOursAt;
    out.push({
      i: sg.start, at: m.created_at, endAt, firstIsAix: !!m.is_aix_generated, writerSrc: ours.find((x) => x.staff_writer_source)?.staff_writer_source ?? null, joined,
      act, actKind: act.startsWith("aix:") ? "aix" : "reply", handInvite, lastCustAt: lastCust.created_at, firstCustAt: burst[0].created_at,
      burstText: texts.join("\n"), burstRaw: rawTexts.reverse().join("\n"), burstImageLost: lost, quietH: r1((Date.parse(m.created_at) - Date.parse(lastCust.created_at)) / H),
      silentH: prevOursAt ? r1((Date.parse(ms[sg.from].created_at) - Date.parse(prevOursAt)) / H) : null, prevOursAt,
    });
  }
  return out;
}

/** ① お客様の発言の合図（統括役 12/25 の8つ・語の決まりで分ける・LLM 0）。並びは統括役の並び。当たらなければ ["その他"]
 *  2026-12-25 3時 W2（W1 の頼み・統括役 12/25 02:06「全部の記録のお客様の合図の8つに『決めたい・申込したい（申込の意思）』がありません。見積の駅の申込の誘い9番のうち5番が『合図なし』…
 *    customerSignalsOf に足してください（申込の意思を読む既存の表 SUBSTATES の apply_intent に揃える）」）: 「申込の意思」を「その他」の前に足した（前の7つの並びは変えない）。
 *    名前と中身は駅の中の状態 apply_intent（申込の意思・抑えたい）に揃える＝決める合図の表 customer-part-types.DECIDE_SIGNALS の apply_intent（申込の意思・許可を伺う）と hold（抑えたい）と
 *    named_property の「ここに決め」の形。DECIDE_SIGNALS の広い所（hold の「抑えたい」＝費用を抑えたい・named_property の「に(します|したい)」＝日程・連絡の日）はそのまま使うと
 *    違う番に付くので、費用・日程の語が前にある物と、ほかの申込（保険・電気・ネット等）は外す（試験 full-record-turns.test.ts の悪い例） */
export const SIGNALS = ["部屋を見たい", "費用を気にする", "遠方", "比べている", "入居が先", "家族と相談", "返事が止まった", "申込の意思", "その他"] as const;
export type Signal = (typeof SIGNALS)[number];
export const QUIET_SIGNAL_H = 48;
const PHOTO_VIEW_RE = /(?:写真|画像|図面|間取り図?|動画|資料|URL|リンク)(?:を|も|が|は)?(?:もう少し|もっと|全部)?見(?:たい|せ|れ|ら)/g;
const VIEW_RE = /内覧|内見|見学|見に行|見に来|見たい|見れ(?:ます|る|ません)|見られ(?:ます|る)|実際に見|お部屋を見|部屋を見/;
const COST_RE = /初期費用|費用|お金|安く|安い|お安|値下|値引|交渉|予算|見積|総額|いくら|何円|手数料|敷金|礼金|フリーレント|家賃.{0,6}(?:高|下が|下げ|安)/;
const FAR_RE = /遠方|県外|上京|来阪|地方から|(?:東京|関東|名古屋|愛知|福岡|九州|北海道|東北|四国|広島|岡山|沖縄|海外|実家)(?:から|に住|在住|に居)|現地に行け|行けない|伺えない|来られない|オンライン|ビデオ通話|テレビ電話|動画で(?:見|確認)/;
const COMPARE_RE = /比較|比べ|迷って|迷い|悩んで|悩み中|他の物件|ほかの物件|他にも|他社|別の(?:物件|不動産|会社)|検討中|検討して|どちらが|どっちが|候補/;
const FAMILY_RE = /家族|両親|親と|親に|親が|父|母|妻|夫|旦那|嫁|主人|彼氏|彼女|パートナー|婚約者|同居人|相談して|相談します|相談させ|相談中|話し合/;
const LATER_WORD_RE = /まだ先|再来月|来年|年明け|半年|(?:[2-9]|[二三四五六七八九])\s*[ヶかカケ]月(?:後|先|以上)/;
const MOVE_CTX_RE = /入居|引越|引っ越|住み始|契約|退去|転勤|異動|就職|入学|転職/;
/** 申込の意思（申込したい・申込しても良いか・契約したい・ここに決め・決めたい・抑えたい） */
const APPLY_WILL_RE = /申し?込(?:み)?(?:を)?(?:して|し)?(?:も(?:いい|良い|よい|大丈夫|よろし|宜し)|たい|します|させて|お願い)|お申し?込みさせて|申し込みます|申込みます|申請(?:したい|します|させて)|契約(?:したい|します|させて)|(?:ここ|こちら)(?:に決め|で決め)|(?:この(?:お)?部屋|この物件|[0-9０-９]+号室)(?:に決め|で(?:決め|お願い)|にします|にしたい)|に決めます|に決めました|決めたい/;
/** 押さえる（抑える）の頼み。2026-12-25 03時 W2: 本番の全部の記録で当たった 67番の語を数えると、漢字の「抑え」27 のうち「抑えたい」15 の多くは費用の話（安く・なるべく・できるだけ等が同じ文に 7）だった。
 *  そこで「抑え」は、物の語（部屋・物件・ここ・こちら・号室）が前にある形か、頼む形（抑えてもらえますか等）で費用の語が同じ文にも前の文にも無い時だけにする。
 *  「ここ・こちら」＋「でお願い／にします」も日時・場所の候補への返事に付くので外し、「この部屋・この物件・N号室」の時だけ残す */
const HOLD_ASK = "て(?:もら|頂|いただ|ほし|欲し|おいて|くだ|おけ)";
const APPLY_HOLD_STRONG_RE = new RegExp(`仮押さえ|仮抑え|部屋止め|キープ(?:して|でき|したい|お願い)|(?:部屋|物件|ここ|こちら|そちら|号室)(?:を|は|って|も)?(?:先に|一旦|いったん|とりあえず|すぐに?)?(?:抑え|押さえ)(?:${HOLD_ASK}|たい|られ(?:ます|る))`);
const APPLY_HOLD_BARE_RE = new RegExp(`押さえ(?:${HOLD_ASK}|たい|られ(?:ます|る))|抑え${HOLD_ASK}`);
const COST_CTX_RE = /費用|家賃|予算|金額|コスト|出費|料金|値段|支払|月額|初期|お金|安く|なるべく|できるだけ|出来るだけ|できる限り|出来る限り|少しでも|極力|低く|最低限|[0-9]+(?:万|円)/;
/** 申込の意思に見えて違う物: 費用を抑えたい・日程を決めたい・ほかの申込（保険・電気・ネット等）・申込が入っている（他の方の申込） */
const APPLY_NOT_COST_RE = /(?:費用|家賃|予算|金額|コスト|出費|料金|値段|支払|月額|初期|お金)[^。\n]{0,5}(?:を|は)?(?:抑え|押さえ)/;
const APPLY_NOT_DECIDE_RE = /(?:日程|日時|日にち|時間|場所|条件|エリア|予定|曜日|引っ?越し日|入居日|日付|時期|内覧|内見|見学)[^。\n]{0,4}(?:を|が|は)?決めたい/;
const APPLY_NOT_OTHER_RE = /(?:保険|講座|電気|ガス|水道|ネット|回線|Wi-?Fi|wifi)[^。？?\n]{0,8}申し?込|申し?込(?:み)?(?:が|は)?(?:入っ|入り|中)/;
/** 申込の意思があるか（1文ずつ見る＝外す語が別の文にあっても消さない） */
export function applyIntentOf(text: string): boolean {
  let prev = "";
  for (const seg of String(text ?? "").normalize("NFKC").split(/[。！!？?\n]/)) {
    if (!seg.trim()) continue;
    const before = prev; prev = seg;
    if (APPLY_NOT_OTHER_RE.test(seg)) continue;
    const will = APPLY_WILL_RE.test(seg) && !(APPLY_NOT_DECIDE_RE.test(seg) && !/申し?込|契約|申請|(?:ここ|こちら|この(?:お)?部屋|この物件|号室)/.test(seg));
    const hold = !APPLY_NOT_COST_RE.test(seg) && (APPLY_HOLD_STRONG_RE.test(seg) || (APPLY_HOLD_BARE_RE.test(seg) && !COST_CTX_RE.test(seg) && !COST_CTX_RE.test(before)));
    if (will || hold) return true;
  }
  return false;
}
/** 文の中の「N月」のうち、入居・引越の話の行で、通の月から2か月以上先の物があるか（JST の月で数える） */
export function monthsAheadOf(text: string, atMs: number): number | null {
  const base = new Date(atMs + 9 * H).getUTCMonth() + 1;
  let best: number | null = null;
  for (const line of text.split("\n")) {
    if (!MOVE_CTX_RE.test(line)) continue;
    for (const mm of line.matchAll(/(\d{1,2})\s*月/g)) {
      const n = Number(mm[1]); if (!(n >= 1 && n <= 12)) continue;
      const ahead = (n - base + 12) % 12;
      if (best == null || ahead > best) best = ahead;
    }
  }
  return best;
}
/** 2026-12-25 W2: 「返事が止まった」は追客の番の silentH（こちらの前の通からお客様の返事が無い時間）で見る。段1 は quietH（お客様の通からこちらの返しまで＝こちらの遅れ）で見ていて意味が逆だった */
export function customerSignalsOf(text: string, o: { atMs: number; silentH: number | null }): Signal[] {
  const t = String(text ?? "").normalize("NFKC");
  const tv = t.replace(PHOTO_VIEW_RE, "");
  const out = new Set<Signal>();
  if (VIEW_RE.test(tv)) out.add("部屋を見たい");
  if (COST_RE.test(t)) out.add("費用を気にする");
  if (FAR_RE.test(t)) out.add("遠方");
  if (COMPARE_RE.test(t)) out.add("比べている");
  const ahead = monthsAheadOf(t, o.atMs);
  if (LATER_WORD_RE.test(t) || (ahead != null && ahead >= 2)) out.add("入居が先");
  if (FAMILY_RE.test(t)) out.add("家族と相談");
  if (o.silentH != null && o.silentH >= QUIET_SIGNAL_H) out.add("返事が止まった");
  if (applyIntentOf(t)) out.add("申込の意思");
  if (!out.size) out.add("その他");
  return SIGNALS.filter((s) => out.has(s));
}

/** ③ 一手のめがけた所（統括役の誘いの5つ＝内覧・申込で押さえる・見積・条件を聞く・関係をつなぐ に寄せる。物件を送る・確かめた結果・約束・答えるだけは別に残す） */
const AIX_AIM: ReadonlyArray<[RegExp, string]> = [
  [/^(?:property_send|property_recommendation)/, "物件を送る"],
  [/^(?:property_check_result|acknowledge_check)/, "確かめた結果"],
  [/^(?:estimate_sheet|cost_explain|cost_breakdown)/, "見積"],
  [/^(?:viewing_invite|meeting_place|greeting_viewing)/, "内覧"],
  [/^(?:application_push|guarantor_info)/, "申込で押さえる"],
  [/^condition_hearing/, "条件を聞く"],
  [/^phone_call/, "電話"],
  [/^(?:zenryoku_support|followup_revive)/, "関係をつなぐ"],
  [/^mgmt_/, "確かめた結果"],
];
const REPLY_AIM: Record<string, string> = { invite_apply: "申込で押さえる", invite_viewing: "内覧", invite_estimate: "見積", ask_schedule: "内覧", promise: "確かめる・探す約束", ask: "条件を聞く", wait: "関係をつなぐ", answer: "答えるだけ" };
export function aimOfAct(act: string, handInvite?: string | null): string[] {
  const out: string[] = [];
  if (act.startsWith("aix:")) { const t = act.slice(4); out.push(AIX_AIM.find(([re]) => re.test(t))?.[1] ?? "その他の AIX"); }
  else out.push(REPLY_AIM[act.slice(6)] ?? "答えるだけ");
  if (handInvite === "invite_apply" && !out.includes("申込で押さえる")) out.push("申込で押さえる");
  if (handInvite === "invite_viewing" && !out.includes("内覧")) out.push("内覧");
  return out;
}

/** 番の時刻 atMs（JST の日）から内覧の日 ymd（YYYY-MM-DD）までの日数。今日=0・明日=1。ymd が無い・読めない・過ぎた（負）は null（頭の注の daysToViewing） */
export function daysToViewingOf(ymd: string | null | undefined, atMs: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd ?? ""));
  if (!m || !Number.isFinite(atMs)) return null;
  const v = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(v)) return null;
  const today = Math.floor((atMs + 9 * H) / 86_400_000) * 86_400_000;
  const d = Math.round((v - today) / 86_400_000);
  return d >= 0 ? d : null;
}
/** daysToViewing の数えの箱（summary 用） */
export function daysToViewingBucket(d: number | null): string { return d == null ? "（なし）" : d === 0 ? "当日" : d === 1 ? "翌日" : d <= 3 ? "2〜3日" : d <= 7 ? "4〜7日" : "8日以上"; }

/** その時の材料の欠け（表ごとの最初の行の時刻より前の番は、その材料が無い＝今のブレインで解かせても同じ材料にならない） */
export function materialGapsAt(atMs: number, firstAt: Readonly<Record<string, string | null>>): string[] {
  return Object.entries(firstAt).filter(([, iso]) => iso && Date.parse(iso) > atMs).map(([name]) => name);
}

/** ⑤ 結末（deal_outcomes のエピソードを合わせた一番先）。台帳に行が無い会話は「止まった（台帳なし）」 */
export type DealLite = { viewing_at?: string | null; viewing_held_at?: string | null; applied_at?: string | null; screening_at?: string | null; won_at?: string | null; lost_at?: string | null; result?: string | null; lost_type?: string | null };
export function convEndOf(deals: ReadonlyArray<DealLite>): { end: "成約" | "申込" | "内覧" | "止まった"; ledger: boolean; lostType: string | null; at: { viewing: string | null; applied: string | null; won: string | null; lost: string | null } } {
  const first = (k: (d: DealLite) => string | null | undefined) => deals.map(k).filter((x): x is string => !!x).sort()[0] ?? null;
  const viewing = first((d) => d.viewing_held_at ?? d.viewing_at), applied = first((d) => d.applied_at ?? d.screening_at), won = first((d) => d.won_at), lost = first((d) => d.lost_at);
  const end = won ? "成約" : applied ? "申込" : viewing ? "内覧" : "止まった";
  return { end, ledger: deals.length > 0, lostType: deals.map((d) => d.lost_type).find((x) => !!x) ?? null, at: { viewing, applied, won, lost } };
}
/** 番の後の最初の節目（内覧・申込・成約）と番からの時間 */
export function nextMilestoneOf(atMs: number, at: { viewing: string | null; applied: string | null; won: string | null }): { kind: "内覧" | "申込" | "成約"; h: number } | null {
  const xs = ([["内覧", at.viewing], ["申込", at.applied], ["成約", at.won]] as const).filter(([, iso]) => iso && Date.parse(iso) >= atMs).map(([k, iso]) => ({ kind: k, ms: Date.parse(iso!) }));
  xs.sort((a, b) => a.ms - b.ms);
  return xs[0] ? { kind: xs[0].kind, h: r1((xs[0].ms - atMs) / H) } : null;
}

/** 竹内さんの記録（takeuchi_records の1行）を番に入れる。窓＝番の最初の通の2分前から、次のお客様の通（無ければ次の番）まで。入らない行は -1 */
export const RECORD_SLACK_MS = 2 * 60_000;
export function assignRecords(turns: ReadonlyArray<Pick<FTurn, "at" | "endAt">>, saidAts: ReadonlyArray<string>): number[] {
  return saidAts.map((s) => {
    const t = Date.parse(s);
    for (let k = turns.length - 1; k >= 0; k--) {
      const a = Date.parse(turns[k].at) - RECORD_SLACK_MS;
      const e = turns[k].endAt ? Date.parse(turns[k].endAt!) : k + 1 < turns.length ? Date.parse(turns[k + 1].at) : Infinity;
      if (t >= a && t < e) return k;
    }
    return -1;
  });
}
/** 続けて同じ物を1つに（会話の一手の並びの1行用） */
export function compressSeq(xs: ReadonlyArray<string>): string[] { const out: string[] = []; for (const x of xs) if (out[out.length - 1] !== x) out.push(x); return out; }
/** 一番多い物（同じ数なら先に出た物） */
export function majorityOf(xs: ReadonlyArray<string | null>): string | null {
  const m = new Map<string, number>(); for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  let best: string | null = null, n = 0; for (const [k, v] of m) if (v > n) { best = k; n = v; }
  return best;
}

// ─── 2026-12-25 1時 作業員W2（#1682 段1・統括役の点検 7つ・使う前に DB で1つずつ確かめた）────────────────────────────────

/**
 * 点検 1: 押した AIX の二重を落とす。取り込み（app/lib/second-takeuchi-records.sendRecord）は AIX の送信の通ごとに1行を作り、AIX の記録（aix_usage_logs）は
 *   1通目にだけ当てる（取り込みの usedAix）＝2通目以降は messages 由来の aix_unknown の行になる。12/25 本番: messages 由来 2,151 のうち 2,150 が同じ会話の ±10分に
 *   種類つきの行（aix_usage_logs 由来 1,054）を持つ＝1回の押しが「1＋通の数」で数わっていた（番ごとの moves.pressed_aix・記録の数・場面の多数決）。
 *   同じ会話の ±PRESS_DUP_MS に種類つきの行がある aix_unknown を落とし、残った aix_unknown は BUBBLE_GAP_MS 以内の続きを1回にまとめる
 */
export const PRESS_DUP_MS = 10 * 60_000;
export const BUBBLE_GAP_MS = 3 * 60_000;
export type RecLite = { kind: string; said_at: string; conversation_id: string | null; source_table?: string | null; scene_raw?: string | null };
export function isUnknownPress(r: RecLite): boolean {
  return r.kind === "pressed_aix" && r.source_table === "messages" && String(r.scene_raw ?? "aix_unknown").startsWith("aix_unknown");
}
export function dedupePressedAix<T extends RecLite>(recs: ReadonlyArray<T>): { kept: T[]; dupTyped: number; sameRun: number } {
  const typedBy = new Map<string, number[]>();
  for (const r of recs) if (r.kind === "pressed_aix" && !isUnknownPress(r)) { const c = r.conversation_id ?? ""; (typedBy.get(c) ?? typedBy.set(c, []).get(c)!).push(Date.parse(r.said_at)); }
  const order = recs.map((r, idx) => ({ r, idx })).sort((a, b) => a.r.said_at.localeCompare(b.r.said_at) || a.idx - b.idx);
  const keep = new Set<number>(); const lastUnknown = new Map<string, number>();
  let dupTyped = 0, sameRun = 0;
  for (const { r, idx } of order) {
    if (!isUnknownPress(r)) { keep.add(idx); continue; }
    const t = Date.parse(r.said_at), c = r.conversation_id ?? "";
    if ((typedBy.get(c) ?? []).some((x) => Math.abs(x - t) <= PRESS_DUP_MS)) { dupTyped++; continue; }
    const last = lastUnknown.get(c); lastUnknown.set(c, t);
    if (last != null && t - last <= BUBBLE_GAP_MS) { sameRun++; continue; }
    keep.add(idx);
  }
  return { kept: recs.filter((_, idx) => keep.has(idx)), dupTyped, sameRun };
}

/**
 * 点検 3: 番の場面は答えから作らない。takeuchi_records.scene は押した AIX の種類から作る行がある（second-takeuchi-records.sendSceneOf の AIX_SCENE:
 *   estimate_sheet→cost 等・12/25 本番 aix_usage_logs 由来 1,054行のうち 896行）＝場面を合図や作戦の表の鍵に使うと答えを先に見る形になる。
 *   番の場面はお客様の束の文だけから読む（返信の場面の決まり resolveReplyScene・数えの purpose＝取り込みの AIX でない送信と同じ線）。other は null
 */
export function turnSceneOf(burstRaw: string): string | null {
  const t = String(burstRaw ?? "").trim();
  if (!t) return null;
  const sc = resolveReplyScene({ customerText: t, purpose: "count" }).scene;
  return sc === "other" ? null : sc;
}

/**
 * 点検 4: 地図に当てる材料は番の時点の物だけ。loadCustomerStateInput の今の値（会話の状態・手で戻した印・ブレインの段階と時刻・状況の文・ブレインの今の物件）は
 *   番の後に書き換わる。cutAt（route-locate-at）は申込以降の状態だけを外す（見送り lost は残る＝昔の番まで「離脱」の段になる）ので、全部の記録では今の値を外す
 *   （12/25 本番の竹内さんの会話は今の状態に lost が無い＝今の数は変わらない・後から入っても漏れない）。申込以降の番は呼ぶ側が deal_outcomes・申込の門で外す
 */
export function preTurnStateInput(input: CustomerStateInput): CustomerStateInput {
  return { ...input, status: null, isPostApply: null, statusManualBackAt: null, brainPhase: null, brainPhaseUpdatedAt: null, brainSituation: null, brainProperty: null };
}

/**
 * 点検 5: 主の物差し＝全部の記録の作り直しの一致（合う側は audit-route-progress-takeuchi と同じ4つ）。幅は Wilson の 95%（prod-yardstick.wilson）。穴の番（null）は n に入れない。
 *   60日の窓は竹内さんの送信が 12/20 で最後なので 2/18 ごろ空になる（12/21〜23 の reply_match takeuchi は n 0）＝窓つきの数は見張りだけにする案（統括役 12/25）
 */
export const AGREE_SIDE: ReadonlyArray<string> = ["aix_match", "promise_match", "reply_match", "reply_invite"];
export type Yard = { k: number; n: number; pct: number | null; lo: number | null; hi: number | null; halfPt: number | null };
export function yardOf(agrees: ReadonlyArray<string | null | undefined>): Yard {
  const xs = agrees.filter((a): a is string => a != null);
  const n = xs.length, k = xs.filter((a) => AGREE_SIDE.includes(a)).length;
  if (!n) return { k, n, pct: null, lo: null, hi: null, halfPt: null };
  const w = wilson(k, n);
  const p1 = (x: number) => Math.round(x * 1000) / 10;
  return { k, n, pct: p1(w.p), lo: p1(w.lo), hi: p1(w.hi), halfPt: Math.round(((w.hi - w.lo) / 2) * 1000) / 10 };
}
/** 台帳の見込みの欄（work_items.forecast_*）に入れる形（#1681・#1682 の forecast_* は 12/25 全部 null）。答え合わせは前と後の番ごとの比べ（pairedAgreeDiff） */
export const FULL_RECORD_METRIC = "full_record:route_agree";
export function forecastFieldsOf(y: Yard, o: { fromDay: string; toDay: string; metric?: string }): Record<string, string | number | null> {
  return {
    forecast_metric: o.metric ?? FULL_RECORD_METRIC, forecast_before: y.pct, forecast_before_n: y.n, forecast_low: y.lo, forecast_high: y.hi, forecast_window_days: null,
    forecast_basis: `全部の記録の作り直し（${o.fromDay}〜${o.toDay}・n ${y.n}・幅は Wilson の 95%）。答え合わせは同じ番の前と後（悪くなった番の数）。窓つきの数は見張りだけ`,
  };
}
/** 前と後の答え合わせ（同じ番＝会話の頭8字＋番の時刻で突き合わせる・試験の「悪くなった問題」と同じ考え）。穴の番は数えない */
export type PairRow = { conv: string; at: string; agree: string | null | undefined };
export function pairedAgreeDiff(before: ReadonlyArray<PairRow>, after: ReadonlyArray<PairRow>): { both: number; better: number; worse: number; onlyBefore: number; onlyAfter: number; worseKeys: string[] } {
  const key = (r: PairRow) => `${r.conv}|${r.at}`;
  const good = (a: string | null | undefined) => a != null && AGREE_SIDE.includes(a);
  const b = new Map(before.filter((r) => r.agree != null).map((r) => [key(r), r] as const));
  const seen = new Set<string>(); const worseKeys: string[] = [];
  let both = 0, better = 0, worse = 0, onlyAfter = 0;
  for (const r of after) {
    if (r.agree == null) continue;
    const k = key(r), p = b.get(k);
    if (!p) { onlyAfter++; continue; }
    seen.add(k); both++;
    if (good(p.agree) && !good(r.agree)) { worse++; worseKeys.push(k); } else if (!good(p.agree) && good(r.agree)) better++;
  }
  return { both, better, worse, onlyBefore: [...b.keys()].filter((k) => !seen.has(k)).length, onlyAfter, worseKeys };
}

/** 点検 2: 記録の種類ごとの 吹き出し（行）・番・会話 の3つの数。turnKeys は記録ごとの番の鍵（null＝番に入らない） */
export function unitCountsOf(recs: ReadonlyArray<{ kind: string; conversation_id: string | null }>, turnKeys: ReadonlyArray<string | null>): Record<string, { records: number; turns: number; convs: number; outside: number }> {
  const acc: Record<string, { records: number; turns: Set<string>; convs: Set<string>; outside: number }> = {};
  recs.forEach((r, i) => {
    const o = (acc[r.kind] ??= { records: 0, turns: new Set(), convs: new Set(), outside: 0 });
    o.records++; if (r.conversation_id) o.convs.add(r.conversation_id);
    const k = turnKeys[i]; if (k) o.turns.add(k); else o.outside++;
  });
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { records: v.records, turns: v.turns.size, convs: v.convs.size, outside: v.outside }]));
}
