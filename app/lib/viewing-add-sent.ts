// app/lib/viewing-add-sent.ts — 決まった内覧に、前に送った物件を足したいと言われた番は、確認の約束にせず「一緒にご案内」と即答する（VIEWING_ADD_SENT_DIRECT・既定 off）
//
// 竹内さんの決め（2026-12-15・KB P1 b1aa3683）: 内覧の予定がある会話で、お客様が前にこちらが送った物件も一緒に見たいと言った番は、
//   管理会社に確認する約束をせず、すぐ「一緒にご案内させていただきます」と返信で答える。
//
// 実物（2cc8695b 12/09・line_watch_turns #21697）: 翌日 16:00 の内覧の待ち合わせを送った後に「プレサンスと lidea の物件も見に行けたら行きたいです」。
//   実送信「かしこまりました！！ L-IDEA MINAMIHORIE／プレサンス南堀江 も一緒にご案内させていただきます！！」
//   下書き「…プレサンスのお部屋は、最新の募集状況と追加でご内覧頂けるかを確認し…lidea のお部屋も確認できるよう、物件名と号室をお送りください」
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
//     お客様の文の語（カタカナ・英字3字以上）が送った物件の名前に入る → その物件の正式な名前を返す（あいまい＝1つの語が3件以上に当たる時は使わない）
//   - 書き手: 確認の約束・内覧の調整の話題を外し「〇〇も一緒にご案内させて頂きます」の話題と但し書きを入れる・turn_contract の確認の約束を返信の答えに戻す・
//     当たった物件の名前を NG の名簿から外す（聞かれた当の物件）
//   - ブレイン: 番ごとの材料に1行（viewing_invite・確認の約束にしない）
//   出口で本文は書き換えない。
// 守る線: 取りやめ・候補日を頼んだ（いつ・別日）・申込以降・内覧が決まっていない（候補日のやり取り中）・送っていない物件（持ち込み）は当てない。
//
// テスト: npx tsx app/lib/__tests__/viewing-add-sent.test.ts
import { stagedOnGlobal } from "./staged-global";
import { normBuildingName } from "./ng-mention-asked";
import type { ContractAsk } from "./turn-contract";

type Env = Record<string, string | undefined>;
export const viewingAddSentOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("VIEWING_ADD_SENT_DIRECT", env);

const nfkc = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
/** こちらが送った物件・確かめて結果を送った物件（AIX【物件確認した】）の名前（台帳から）。実物 2cc8695b のプレサンスは確かめて送った物件 */
export function sentOrReportedNames(ledger: { facts: { propertiesSentNames?: string[] | null }; entries?: ReadonlyArray<{ kind: string; detail?: { propertyNames?: string[] | null } | null }> | null }): string[] {
  const out = new Set<string>(ledger.facts.propertiesSentNames ?? []);
  for (const e of ledger.entries ?? []) if (e.kind === "confirmation_reported") for (const n of e.detail?.propertyNames ?? []) if (n) out.add(n);
  return [...out];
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
  /** こちらが送った物件の名前（台帳 propertiesSentNames） */
  sentNames: ReadonlyArray<string>;
  /** 決まった内覧がある（台帳 viewingFlow.confirmed） */
  viewingConfirmed: boolean;
  /** 内覧の流れの段階（date_agreed も決まった扱い） */
  viewingStage?: string | null;
  postApply?: boolean;
};
export type ViewingAddSentVerdict = { hit: boolean; names: string[]; why: string };

export function viewingAddSentTurn(i: ViewingAddSentInput): ViewingAddSentVerdict {
  const t = nfkc(i.customerText).trim();
  const no = (why: string): ViewingAddSentVerdict => ({ hit: false, names: [], why });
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
  return { hit: true, names: [...hits], why: "add_sent_to_viewing" };
}

const CHECK_TOPIC_RE = /確認(?:の|する|させ)?(?:約束)?|募集状況|(?:追加)?(?:内覧|内見)の?(?:調整|可否|日程)|ご内覧頂けるか/;

export function viewingAddSentTopic(names: ReadonlyArray<string>): string {
  return `${names.join("・")}も一緒にご案内させて頂きますと即答する（送った物件・決まった内覧に足す・確認の約束にしない＝竹内さんの決め b1aa3683）`;
}
export function viewingAddSentNote(names: ReadonlyArray<string>): string {
  return `（この番は決まった内覧に、前にお送りした物件（${names.join("・")}）も一緒に見たいというご要望。「かしこまりました！！${names.join("・")}も一緒にご案内させていただきます！！」と返信で即答する。管理会社への確認の約束・候補日の打診・物件名の聞き返しはしない＝竹内さんの決め b1aa3683。決まった内覧なので「一緒にご案内」は言い切ってよい）`;
}

/** 書き手の入口（on の時だけ）。話題を差し替え・turn_contract の確認の約束を答えに戻し・NG の名簿から外す名前を返す */
export function viewingAddSentForWriter(o: {
  on: boolean;
  topics: ReadonlyArray<string>;
  turnContract: { asks: ContractAsk[] } | null;
  input: ViewingAddSentInput;
  conversationId?: string | null;
}): { topics: string[]; note: string | null; names: string[] } {
  if (!o.on) return { topics: [...o.topics], note: null, names: [] };
  const v = viewingAddSentTurn(o.input);
  if (!v.hit) return { topics: [...o.topics], note: null, names: [] };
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
  console.info("[viewing-add-sent]", JSON.stringify({ conversationId: o.conversationId ?? null, names: v.names, dropped, demoted }));
  return { topics: [viewingAddSentTopic(v.names), ...kept], note: viewingAddSentNote(v.names), names: v.names };
}

/** NG の名簿（final-check の ngProperties・「名前 号室」の形も）から、当たった物件を外す */
export function dropAddedFromNg(ng: ReadonlyArray<string>, names: ReadonlyArray<string>): string[] {
  if (!names.length) return [...ng];
  const ns = names.map((n) => normBuildingName(n)).filter(Boolean);
  return ng.filter((x) => { const nx = normBuildingName(x); return !ns.some((n) => nx.startsWith(n) || n.startsWith(nx)); });
}

export const VIEWING_ADD_SENT_HEAD = "【決まった内覧に送った物件を足す番】";
/** ブレインの番ごとの材料の1行（off・当たらない番は空） */
export function viewingAddSentBrainLine(i: ViewingAddSentInput, marks?: Record<string, number> | null, env?: Env): string {
  if (!viewingAddSentOn(env)) return "";
  const v = viewingAddSentTurn(i);
  if (!v.hit) return "";
  const s = `
${VIEWING_ADD_SENT_HEAD}お客様は決まった内覧に、前にこちらが送った物件（${v.names.join("・")}）も一緒に見たいと言っている。返信で「${v.names.join("・")}も一緒にご案内させていただきます」と即答する番として読む。viewing_invite（候補日）・確認の約束（管理会社に追加の内覧を確かめる）・物件名の聞き返しにしない（竹内さんの決め b1aa3683）。`;
  if (marks) marks.viewing_add_sent = s.length;
  return s;
}
