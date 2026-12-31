// app/lib/viewing-add-sent.ts — 決まった内覧に、前に送った物件を足したいと言われた番（VIEWING_ADD_SENT_DIRECT・既定 off）。
//   その日に空きが分かる部屋（その日に送った・その日に確かめた）だけは確認の約束にせず「一緒にご案内」と即答し、
//   それ以外は決め打ちせず、ブレインの材料に部屋ごとの事実（送った日・確かめた日と結果・今日分かるか）を1行渡す。
//
// 竹内さんの決め（今の線）:
//   - ba80c252（2026-12-24 15時・P1）: その日に空きが分かる部屋（当日に送った・その日に管理会社に確かめた）だけ、そのまま
//     「一緒にご案内させて頂きます」と返信で答える。それ以外（送ってから日がたっている等・今空いているか分からない部屋）は、
//     先に管理会社に空きを確かめ、AIX【物件確認した】で送る。「送ってから何日」で分ける線は付けない（3日・7日は選ばれなかった）。
//   - c51dda3e（12/24 13時台・P1）: ①お客様が送ってきた・まだ確認できていない物件は AIX【物件確認した】から送る
//     ②こちらが送っていて空室の物件はそのまま一緒に内覧。ba80c252 は②の『空室』と e1c8efb2 の『今も空いているか分からない』の
//     境目を1つにした（どちらも退役しない）。
//   - b1aa3683（12/15・送った日に関係なく即答）は 12/24 に退役し c51dda3e の②へ移った。本番の段は 12/24 15時に統括役が pct:50 → off。
//
// 実物（2cc8695b 12/09・line_watch_turns #21697）: 翌日 16:00 の内覧の待ち合わせを送った後に「プレサンスと lidea の物件も見に行けたら行きたいです」。
//   実送信「かしこまりました！！ L-IDEA MINAMIHORIE／プレサンス南堀江 も一緒にご案内させていただきます！！」
//   下書き「…プレサンスのお部屋は、最新の募集状況と追加でご内覧頂けるかを確認し…lidea のお部屋も確認できるよう、物件名と号室をお送りください」
//   台帳ではプレサンスは 11/17 に確かめて結果を送った持ち込み（約22日前）＝ba80c252 では「今日の空きが分からない」側（先に確かめる）。
//
// 外れた道（コードと本番の記録で特定・12/15）:
//   ①ブレイン: LLM は viewing_invite（候補日）を選び、規則が「なし」に倒した（rule_override viewing_invite→なし）。決まった内覧への追加の材料は
//     viewing-flow の sameDayAddOn（VIEWING_SAME_DAY_ADD_ON）だけで、これは「内覧の当日」かつ「ここも・この物件も・追加で」の語だけ＝
//     前日の「〇〇と〇〇の物件も見に行けたら」は当たらない。
//   ②2段の固定の話題: two-stage の check_question「聞かれた事への答え（無ければその事の確認の約束）」と、ブレインの話題「追加内覧の調整」が
//     書き手に渡り、本質の安全の線（内覧の確定を本文で言い切らない）と合わさって確認の約束になった。
//   ③最終の点検: 送った物件は全部 ng_properties（再提案しない名簿）に入っていて、お客様が略して書いた名前（プレサンス・lidea）は
//     ng-mention-asked（FC_NG_EXCLUDE_ASKED）の「名前が今の文に出る」に当たらず、NG_PROPERTY_MENTION:block で物件名が消えた
//     （下書きが「物件名と号室をお送りください」と聞き返したのはこの結果）。
//
// 直し（入口・既定 off）:
//   - viewingAddSentTurn: 決まった内覧（台帳の viewingFlow.confirmed か date_agreed）＋見に行く語＋追加の語（〇〇も・一緒に・追加で）＋
//     お客様の文の語（カタカナ・英字3字以上）が送った物件の名前に入る → その物件の正式な名前を返す（あいまい＝1つの語が3件以上に当たる時は使わない）。
//     当たった部屋ごとに今日の空きが分かるか（rooms・direct）。今日＝お客様の番の時刻（refAt）の日本の暦日（試験は Date.now() を偽らない＝番の時刻で見る）。
//     部屋ごとに一番新しい出来事を見る: 今日送った／今日確かめて募集中 → 分かる。今日確かめて募集中でない・結果の記録なし・今日でない・
//     時刻が読めない（refAt や台帳の時刻が無い）→ 分からない（倒す側）。
//   - 書き手: direct（当たった部屋が全部今日分かる）の時だけ、確認の約束・内覧の調整の話題を外し「〇〇も一緒にご案内させて頂きます」の話題と
//     但し書きを入れ、turn_contract の確認の約束を返信の答えに戻す。1つでも分からない部屋がある時は話題・turn_contract を触らず、
//     部屋ごとの事実と「分からない部屋は言い切らない」の但し書きだけ（決め打ちしない）。
//     どちらの時も当たった部屋の名前を NG の名簿から外す（お客様が略して書いた名前＝聞かれた当の物件。外さないと③で名前が消える）。
//   - ブレイン: 番ごとの材料に1行（部屋ごとの送った日・確かめた日と結果・今日分かるか＋決め ba80c252）。
//   出口で本文は書き換えない。
// 守る線: 取りやめ・候補日を頼んだ（いつ・別日）・申込以降・内覧が決まっていない（候補日のやり取り中）・送っていない物件（持ち込み）は当てない。
//
// テスト: npx tsx app/lib/__tests__/viewing-add-sent.test.ts
import { stagedOnGlobal } from "./staged-global";
import { normBuildingName } from "./ng-mention-asked";
import { REPORT_STATUS_JA } from "./action-ledger";
import { jstMD, jstYmd } from "./jst-date";
import type { ContractAsk } from "./turn-contract";

type Env = Record<string, string | undefined>;
export const viewingAddSentOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("VIEWING_ADD_SENT_DIRECT", env);

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

/** 台帳（action-ledger の ActionLedger）のうち、ここで読む所だけ */
type LedgerLike = {
  facts: { propertiesSentNames?: string[] | null };
  entries?: ReadonlyArray<{
    kind: string;
    status?: string | null;
    at?: string | null;
    detail?: { propertyNames?: string[] | null; propStatuses?: string[] | null; checkPattern?: string | null } | null;
  }> | null;
};

/** こちらが送った物件・確かめて結果を送った物件（AIX【物件確認した】）の名前（台帳から）。実物 2cc8695b のプレサンスは確かめて送った物件 */
export function sentOrReportedNames(ledger: LedgerLike): string[] {
  const out = new Set<string>(ledger.facts.propertiesSentNames ?? []);
  for (const e of ledger.entries ?? []) if (e.kind === "confirmation_reported") for (const n of e.detail?.propertyNames ?? []) if (n) out.add(n);
  return [...out];
}

/** 部屋ごとの送った日・確かめた日と結果（台帳の entries から・ba80c252 の「その日に空きが分かる」を見るため） */
export type SentRoomInfo = {
  name: string;
  /** こちらが送った一番新しい時刻（properties_sent・done） */
  sentAt: string | null;
  /** 確かめて結果を送った一番新しい時刻（confirmation_reported・物件名つき＝AIX【物件確認した】） */
  confirmedAt: string | null;
  /** その確かめの結果（available＝募集中 等・台帳の propStatuses。物件が1つの時は check_pattern）。読めない時は null */
  confirmedStatus: string | null;
};
const msOf = (t: string | number | null | undefined): number => (typeof t === "number" ? t : t ? Date.parse(t) : NaN);
/** a が b より新しい（b が無い時は a が読めれば新しい） */
const isLater = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const x = msOf(a);
  if (!Number.isFinite(x)) return false;
  const y = msOf(b);
  return !Number.isFinite(y) || x > y;
};

/** 部屋の結果の鍵（action-ledger の REPORT_STATUS_JA のうち部屋の状態の物。mgmt_availability＝「募集状況」は確かめた事柄で結果ではない） */
const ROOM_STATUS_KEYS = new Set(["available", "unavailable", "vacating", "move_out_planned", "alternative", "taken", "second_position"]);

/** 部屋ごとの送った日・確かめた日と結果。並びと名前は sentOrReportedNames と同じ（送った物件の名前が先・確かめた物件が後） */
export function sentOrReportedInfo(ledger: LedgerLike): SentRoomInfo[] {
  const by = new Map<string, SentRoomInfo>();
  const get = (n: string): SentRoomInfo => {
    let x = by.get(n);
    if (!x) { x = { name: n, sentAt: null, confirmedAt: null, confirmedStatus: null }; by.set(n, x); }
    return x;
  };
  for (const n of ledger.facts.propertiesSentNames ?? []) if (n) get(n);
  for (const e of ledger.entries ?? []) {
    const names = e.detail?.propertyNames ?? [];
    if (e.kind === "properties_sent" && (e.status == null || e.status === "done")) {
      for (const n of names) { if (!n) continue; const x = get(n); if (isLater(e.at, x.sentAt)) x.sentAt = e.at ?? null; }
    } else if (e.kind === "confirmation_reported") {
      names.forEach((n, idx) => {
        if (!n) return;
        const x = get(n);
        if (!isLater(e.at, x.confirmedAt)) return;
        x.confirmedAt = e.at ?? null;
        const st = e.detail?.propStatuses?.[idx] ?? (names.length === 1 ? e.detail?.checkPattern ?? null : null);
        x.confirmedStatus = st && ROOM_STATUS_KEYS.has(st) ? st : null;
      });
    }
  }
  return [...by.values()];
}

/** 部屋の今日の空きの分かり方（ba80c252）。sent_today・confirmed_available_today だけが「分かる」 */
export type RoomToday = "sent_today" | "confirmed_available_today" | "confirmed_other_today" | "not_today" | "no_time";
export type RoomVerdict = SentRoomInfo & { today: RoomToday; known: boolean };

/**
 * 部屋の今日の空きが分かるか。一番新しい出来事（送った・確かめた）が、お客様の番の時刻（refAt）と同じ日本の暦日かで見る。
 * 送った日と確かめた日が同じ時刻なら確かめた方（結果がある）を採る。送ってからの日数では分けない（ba80c252）
 */
export function roomKnownToday(info: SentRoomInfo | null | undefined, refAt: string | number | null | undefined): RoomToday {
  if (!info) return "no_time";
  const ref = msOf(refAt);
  const s = msOf(info.sentAt), c = msOf(info.confirmedAt);
  if (!Number.isFinite(ref) || (!Number.isFinite(s) && !Number.isFinite(c))) return "no_time";
  const latestIsConfirm = Number.isFinite(c) && (!Number.isFinite(s) || c >= s);
  if (jstYmd(latestIsConfirm ? c : s) !== jstYmd(ref)) return "not_today";
  if (!latestIsConfirm) return "sent_today";
  return info.confirmedStatus === "available" ? "confirmed_available_today" : "confirmed_other_today";
}

/** 見に行く語 */
const VIEW_RE = /内見|内覧|見せ|見れ|見られ|見たい|見に|みに|見学|ご案内|案内/;
/** 足す語（〇〇も見る・一緒に・追加で・ついでに） */
const ADD_RE = /(?:物件|お部屋|部屋|とこ|ところ|所|[A-Za-z゠-ヿ一-鿿])も(?:見|み|一緒|内|案内|行)|一緒に|追加で|ついでに|もう1件|もう一件/;
/** 取りやめ・候補日を頼む（内覧調整の側） */
const CANCEL_RE = /キャンセル|やめ|取りやめ|なしで|無しで|行けなく|いけなく/;
const CANDIDATE_ASK_RE = /候補|いつ(?:なら|が|空|行け|頃)|別日|何日|何時/;
/** 物件の名前らしい語（カタカナ・英字・3字以上） */
const NAME_TOKEN_RE = /[A-Za-z][A-Za-z0-9\-・]{2,}|[゠-ヿ][゠-ヿ・ー]{2,}/g;
/** 名前でない語 */
const GENERIC = new Set(["マンション", "アパート", "ルーム", "ワンルーム", "リビング", "キッチン", "オートロック", "ペット", "エリア", "スモラ", "イエヤス", "ギガ", "サイト", "ライン", "line", "suumo", "homes", "url"]);

export type ViewingAddSentInput = {
  customerText: string | null | undefined;
  /** こちらが送った物件の名前（台帳 propertiesSentNames＋確かめて結果を送った物件＝sentOrReportedNames） */
  sentNames: ReadonlyArray<string>;
  /** 決まった内覧がある（台帳 viewingFlow.confirmed） */
  viewingConfirmed: boolean;
  /** 内覧の流れの段階（date_agreed も決まった扱い） */
  viewingStage?: string | null;
  postApply?: boolean;
  /** 部屋ごとの送った日・確かめた日と結果（sentOrReportedInfo）。無い部屋は「今日の空きが分からない」側 */
  sent?: ReadonlyArray<SentRoomInfo> | null;
  /** お客様の番の時刻（今日の基準）。無い時は全部「今日の空きが分からない」側 */
  refAt?: string | number | null;
};
export type ViewingAddSentVerdict = {
  hit: boolean; names: string[]; why: string;
  /** 当たった部屋ごとの今日の空きの分かり方（names と同じ順） */
  rooms: RoomVerdict[];
  /** 当たった部屋が全部「今日の空きが分かる」＝そのまま一緒にご案内と即答してよい（ba80c252） */
  direct: boolean;
};

export function viewingAddSentTurn(i: ViewingAddSentInput): ViewingAddSentVerdict {
  const t = nfkc(i.customerText).trim();
  const no = (why: string): ViewingAddSentVerdict => ({ hit: false, names: [], why, rooms: [], direct: false });
  if (!t) return no("no_text");
  if (i.postApply) return no("post_apply");
  if (!(i.viewingConfirmed || i.viewingStage === "date_agreed" || i.viewingStage === "confirmed")) return no("no_viewing");
  if (CANCEL_RE.test(t)) return no("cancel");
  if (CANDIDATE_ASK_RE.test(t)) return no("candidate_ask");
  if (!VIEW_RE.test(t) || !ADD_RE.test(t)) return no("not_add");
  const sent = [...new Set(i.sentNames.map((n) => String(n ?? "").trim()).filter(Boolean))];
  if (!sent.length) return no("no_sent");
  const normSent = sent.map((n) => ({ name: n, norm: normBuildingName(n) }));
  const hits = new Set<string>();
  for (const tok of t.match(NAME_TOKEN_RE) ?? []) {
    const nt = normBuildingName(tok);
    if (nt.length < 3 || GENERIC.has(nt) || GENERIC.has(tok)) continue;
    const m = normSent.filter((s) => s.norm.includes(nt));
    if (m.length === 0 || m.length >= 3) continue; // 当たらない・あいまい（3件以上）は使わない
    for (const x of m) hits.add(x.name);
  }
  if (!hits.size) return no("no_sent_match");
  const names = [...hits];
  const infos = i.sent ?? [];
  const infoOf = (n: string): SentRoomInfo | null =>
    infos.find((x) => x.name === n) ?? infos.find((x) => normBuildingName(x.name) === normBuildingName(n)) ?? null;
  const rooms: RoomVerdict[] = names.map((n) => {
    const info = infoOf(n);
    const today = roomKnownToday(info, i.refAt);
    return { name: n, sentAt: info?.sentAt ?? null, confirmedAt: info?.confirmedAt ?? null, confirmedStatus: info?.confirmedStatus ?? null, today, known: today === "sent_today" || today === "confirmed_available_today" };
  });
  return { hit: true, names, why: "add_sent_to_viewing", rooms, direct: rooms.every((r) => r.known) };
}

/** 部屋ごとの事実（送った日・確かめた日と結果・今日の空きが分かるか）。ブレインの材料と書き手の但し書きで同じ文 */
export function roomFactText(r: RoomVerdict): string {
  const st = r.confirmedStatus ? (REPORT_STATUS_JA[r.confirmedStatus] ?? r.confirmedStatus) : null;
  const parts = [
    r.sentAt ? `お送りしたのは ${jstMD(r.sentAt)}` : "",
    r.confirmedAt ? `確かめて結果をお送りしたのは ${jstMD(r.confirmedAt)}（${st ?? "結果の記録なし"}）` : "",
  ].filter(Boolean);
  const when = parts.length ? parts.join("・") : "お送りした日・確かめた日の記録なし";
  const today = r.today === "sent_today" ? "今日お送りした＝今日の空きが分かる"
    : r.today === "confirmed_available_today" ? "今日確かめて募集中＝今日の空きが分かる"
    : r.today === "confirmed_other_today" ? (st ? `今日確かめて${st}＝今日案内できる空きとは言えない` : "今日確かめたが結果の記録なし＝今の空きは分からない")
    : r.today === "not_today" ? "今日確かめた記録なし＝今の空きは分からない"
    : "日時が読めない＝今の空きは分からない";
  return `${r.name}＝${when}・${today}`;
}

const CHECK_TOPIC_RE = /確認(?:の|する|させ)?(?:約束)?|募集状況|(?:追加)?(?:内覧|内見)の?(?:調整|可否|日程)|ご内覧頂けるか/;

export function viewingAddSentTopic(names: ReadonlyArray<string>): string {
  return `${names.join("・")}も一緒にご案内させて頂きますと即答する（送った物件・今日の空きが分かる部屋・決まった内覧に足す・確認の約束にしない＝竹内さんの決め ba80c252・c51dda3e の②）`;
}
export function viewingAddSentNote(names: ReadonlyArray<string>): string {
  return `（この番は決まった内覧に、前にお送りした物件（${names.join("・")}）も一緒に見たいというご要望。今日お送りした・今日確かめて募集中の部屋なので、「かしこまりました！！${names.join("・")}も一緒にご案内させていただきます！！」と返信で即答する。管理会社への確認の約束・候補日の打診・物件名の聞き返しはしない＝竹内さんの決め ba80c252・c51dda3e の②。決まった内覧で今日の空きが分かる部屋なので「一緒にご案内」は言い切ってよい）`;
}
/** 今日の空きが分からない部屋がある時の但し書き（話題・turn_contract は触らない＝ブレインの判断のまま） */
export function viewingAddSentCheckNote(rooms: ReadonlyArray<RoomVerdict>): string {
  const anyKnown = rooms.some((r) => r.known);
  return `（この番は決まった内覧に、前にお送りした部屋も一緒に見たいというご要望。部屋ごと: ${rooms.map(roomFactText).join("／")}。今日の空きが分からない部屋は「一緒にご案内させて頂きます」と言い切らない（先に管理会社に空きを確かめ、AIX【物件確認した】でお送りする＝竹内さんの決め ba80c252）。${anyKnown ? "今日の空きが分かる部屋はそのまま一緒にご案内してよい。" : ""}物件名の聞き返しはしない）`;
}

/** 書き手の入口（on の時だけ）。direct の時は話題を差し替え・turn_contract の確認の約束を答えに戻す。どちらの時も NG の名簿から外す名前を返す */
export function viewingAddSentForWriter(o: {
  on: boolean;
  topics: ReadonlyArray<string>;
  turnContract: { asks: ContractAsk[] } | null;
  input: ViewingAddSentInput;
  conversationId?: string | null;
}): { topics: string[]; note: string | null; names: string[]; direct: boolean } {
  if (!o.on) return { topics: [...o.topics], note: null, names: [], direct: false };
  const v = viewingAddSentTurn(o.input);
  if (!v.hit) return { topics: [...o.topics], note: null, names: [], direct: false };
  if (!v.direct) {
    // ba80c252: 今日の空きが分からない部屋がある＝確かめが要る。話題・turn_contract は触らず（決め打ちしない）、事実と但し書きだけ。名前は NG から外す
    console.info("[viewing-add-sent]", JSON.stringify({ conversationId: o.conversationId ?? null, names: v.names, direct: false, rooms: v.rooms.map((r) => r.today) }));
    return { topics: [...o.topics], note: viewingAddSentCheckNote(v.rooms), names: v.names, direct: false };
  }
  const dropped = o.topics.filter((x) => CHECK_TOPIC_RE.test(x));
  const kept = o.topics.filter((x) => !CHECK_TOPIC_RE.test(x));
  let demoted = 0;
  if (o.turnContract) {
    // 内覧の追加の依頼（quote・answer・topic に見に行く語）の約束・AIX だけを返信の答えに戻す（同じ番の別の依頼は触らない）
    o.turnContract.asks = o.turnContract.asks.map((a) => {
      if (a.route !== "promise" && a.route !== "aix") return a;
      if (!VIEW_RE.test(nfkc(`${a.quote ?? ""} ${a.answer ?? ""} ${String(a.topic ?? "")}`))) return a;
      demoted++;
      return { ...a, route: "reply", answer: `${v.names.join("・")}も一緒にご案内させて頂きます`, aixKey: null } as ContractAsk;
    });
  }
  console.info("[viewing-add-sent]", JSON.stringify({ conversationId: o.conversationId ?? null, names: v.names, direct: true, rooms: v.rooms.map((r) => r.today), dropped, demoted }));
  return { topics: [viewingAddSentTopic(v.names), ...kept], note: viewingAddSentNote(v.names), names: v.names, direct: true };
}

/** NG の名簿（final-check の ngProperties・「名前 号室」の形も）から、当たった物件を外す */
export function dropAddedFromNg(ng: ReadonlyArray<string>, names: ReadonlyArray<string>): string[] {
  if (!names.length) return [...ng];
  const ns = names.map((n) => normBuildingName(n)).filter(Boolean);
  return ng.filter((x) => { const nx = normBuildingName(x); return !ns.some((n) => nx.startsWith(n) || n.startsWith(nx)); });
}

export const VIEWING_ADD_SENT_HEAD = "【決まった内覧に送った物件を足す番】";
/** ブレインの番ごとの材料の1行（off・当たらない番は空）。部屋ごとの事実と決め ba80c252 を渡す（分からない部屋は決め打ちしない） */
export function viewingAddSentBrainLine(i: ViewingAddSentInput, marks?: Record<string, number> | null, env?: Env): string {
  if (!viewingAddSentOn(env)) return "";
  const v = viewingAddSentTurn(i);
  if (!v.hit) return "";
  const nm = v.names.join("・");
  const facts = v.rooms.map(roomFactText).join("／");
  const s = v.direct
    ? `
${VIEWING_ADD_SENT_HEAD}お客様は決まった内覧に、前にこちらが送った物件（${nm}）も一緒に見たいと言っている。部屋ごと: ${facts}。今日の空きが分かる部屋なので、返信で「${nm}も一緒にご案内させていただきます」と即答する番として読む。viewing_invite（候補日）・確認の約束（管理会社に追加の内覧を確かめる）・物件名の聞き返しにしない（竹内さんの決め ba80c252・c51dda3e の②）。`
    : `
${VIEWING_ADD_SENT_HEAD}お客様は決まった内覧に、前にこちらが送った物件（${nm}）も一緒に見たいと言っている。部屋ごと: ${facts}。竹内さんの決め ba80c252: その日に空きが分かる部屋（その日に送った・その日に確かめた）だけそのまま「一緒にご案内させて頂きます」と返信で答え、それ以外は先に管理会社に空きを確かめてから AIX【物件確認した】で送る（送ってからの日数では分けない）。内覧の日は決まっているので候補日の打診（viewing_invite）にはしない。物件はお客様の言葉から分かっているので物件名を聞き返さない。`;
  if (marks) marks.viewing_add_sent = s.length;
  return s;
}
