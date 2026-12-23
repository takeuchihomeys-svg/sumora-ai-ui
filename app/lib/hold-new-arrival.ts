// app/lib/hold-new-arrival.ts — 保留の番の「引き続き新着でお送りします」の一言は、送った部屋が刺さっていない時だけ付ける（竹内さんの決め 470df100・12/23）（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（統括役の頼み・一致の外れの型G「新着・探し続けるの一言」8番→本物7番の続き・件数の多い順）
//   決め: KB 470df100（P1）「保留の番の『引き続き新着で募集に出次第お送りします』は、送った部屋がまだ決め手になっていない時だけ付ける。
//         気に入った部屋を検討中の保留には付けない」。a7a7ae4c（10/15 刺さっていない保留は新着で締める）と同じ向き。
//         「全力でサポート」で締めるかは状況で決める（a92b6655③・hold-soft-next.holdZenryokuClause）。
//   本番 DB で読んだ道（12/02〜19 の外れ・30日の「返信:検討中・一時保留」30番）:
//     ① 書き手で古い型がブレインより先に勝つ（根本③）: 検討します（isThinkingMsg）・後で見ます（isTemporaryLeaveMsg）の番は、generate-reply の
//        effectiveReplyDirection が 10/08 の「誘わず閉じる 2文（物件の追加は書かない）」／「具体アクション宣言は不要」をブレインの方向より先に返す。
//        ＝10/15 の a7a7ae4c は検討の番の書き手に届いていなかった（19240・21836 は下書きが2文のまま・ブレインの方向は内覧の扉の1文だった）。
//     ② ブレインの保留の材料の網が狭い（根本②）: hold-soft-next.holdTurnKind（検討・相談・確認の語）が「彼女とも一緒に見てみて…気になるものがあれば随時連携」
//        （25635 竹内さん・新着を足した）・「即決できず申し訳ありませんでした」（25133 内覧の後・人は引き続きピックアップを足した）を拾わず、
//        【保留の番の柔らかい次の一手】（刺さっているかの材料）がブレインに入っていなかった（materials.brain.blocks の appealTiming が空）。
//     ③ 刺さっているのに新着を足す: 「お送り頂いた中だとこちらが1番ありです…の順で検討したいです」（26530）でブレインの方向が「新着も探し続ける旨を伝える」。
//   刺さっているかは今ある材料で決定論で読める（30日の保留の番を人の文と照らした・刺さっている 9番は人が新着を足した番 0）:
//     窓＝最後にお送りした新しいお部屋の束（ピックアップ・オススメ・新着の募集・同じ束の30分）か内覧の後から今の番まで（内覧で窓を切る＝内覧の後の反応だけを見る・25133/25676）。
//     窓のお客様の発言に お部屋への好意（気になります・いいですね・有力・1番あり・いい部屋でした）・内覧の希望・見積の依頼・ご自分で選んだ物件（URL・物件の画面）の共有がある＝刺さっている。
//     「気になるものがあれば」の条件の言い方・「すごくいいんですけど…引っかかって」の打ち消し・「騒音が気になります」の心配・「内覧できない」は好意に数えない。
//   入口だけ（ブレインの材料の1行 decided-turn-close ③＋書き手の方向の末尾・注記）。出口で本文を書き換えない（誤削除0の線が無い）。
//   直前2通（中身のあるこちらの文）にもう新着・ピックアップの約束がある番は足さない（noRepeatNote・turn-contract の「もう言った事」と食い違う指示を出さない）。
//   入れない番: 質問が主の番（許しを求める「〜してもよろしいでしょうか」は除く）・断り・探すのを止める・もっと探してと頼む・画像を送った番・申込以降・
//     窓に送った物（物件・見積書・確認の結果・内覧）が無い番・直前のこちらの文が全部募集なしの報告の番（unavailable-ack・CHECK_PARTIAL_ACK_CLOSE の番）。
// スイッチ HOLD_NEW_ARRIVAL_PIERCE（段階で読む・既定 off）。off は空＝今と1文字も変わらない。
// 印: ブレイン material_marks.hold_new_arrival（足した番だけ・字数）／書き手 writer mark hold_new_arrival
// テスト: npx tsx app/lib/__tests__/hold-new-arrival.test.ts
import { stagedOnGlobal } from "./staged-global";
import { holdTurnKind, holdZenryokuClause } from "./hold-soft-next";
import { CUST_VIEWING_INTENT_RE, CUST_POSITIVE_APPRAISAL_RE, CUST_WITHDRAWAL_RE, SEARCH_END_RE } from "./reply-context";
import { unavailableReportOf } from "./unavailable-ack";
import { splitSentencesJa, promiseTopics } from "./draft-repeat";

type Env = Record<string, string | undefined>;
const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");

export const holdNewArrivalOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("HOLD_NEW_ARRIVAL_PIERCE", env);

export type HoldMsg = { sender: string; text: string | null | undefined; created_at: string };

/** 中身の無い通（画像・スタンプ・動画・ファイルだけ・空） */
const NO_CONTENT = /^\s*(?:\[(?:画像|スタンプ|動画|ファイル)\]\s*)*$/;

// ═══ この番が保留か ══════════════════════════════════════════════════════════════════════
/** holdTurnKind の網で拾えなかった保留の言い方（本番の外れの番の実物から） */
const HOLD_EXTRA_RE = new RegExp([
  "即決(?:でき|出来)(?:ず|なく|なかった|ません)", // 25133 内覧の後「即決できず申し訳ありませんでした」
  "(?:家族|妻|嫁|夫|旦那|主人|彼氏|彼女|親|両親|母|父|同居人|パートナー|相方|友達|友人)(?:と|に)(?:も)?(?:一緒に|いっしょに)?(?:見て|見ます|見よう|確認|相談|話し)", // 25635「彼女とも一緒に見てみて」
  "随時(?:連携|ご?連絡)",
  "(?:また|改めて)相談|相談して(?:から|みます|決め|また)",
  "(?:また|改めて|後ほど|あとで|のちほど)(?:ご)?(?:連絡|連携|お伝え|ご報告|お返事|返信|確認)",
  "確認(?:致|いた)します",
  "(?:一旦|いったん)[^。]{0,24}(?:見て|みて|確認して)みます", // 24305「一旦Googleで周辺になにあるか⏎みてみます」（改行をまたぐ）
  "ゆっくり(?:見|確認|考え)",
].join("|"));
/** 許しを求める言い方（「相談してどうするか伝えさせて頂いてもよろしいでしょうか」は質問ではない・holdTurnKind の網に「伝え」を足した形） */
const PERMISSION_RE = /(?:連絡|返信|お返事|お伝え|伝え)[^。\n]{0,24}(?:よろしい|いい|大丈夫|宜しい)(?:でしょうか|ですか)[?？]?/g;
const QUESTION_RE = /[?？]|ですか|ますか|でしょうか|ありますか|頂けますか|いただけますか/;
/** お部屋探しを止める・引越せなくなった（18138「すぐ引っ越せない状況になった」）・引越しがずっと先（試験 q599「引っ越しは来年度以降で検討」＝今から新着を送る番ではない） */
const PAUSE_RE = /引っ?越せ(?:ない|なく|なさ)|引っ?越し(?:が)?(?:でき|出来)(?:ない|なく)|(?:お?部屋探し|探す(?:の)?)(?:を|は)?(?:一旦|いったん|少し|しばらく)?(?:止め|やめ|中断|ストップ|お休み)|延期|白紙|来年度|来春|来年の(?:春|夏|秋)|引っ?越し(?:は|を)?(?:考えて|予定して)(?:い)?(?:ない|おりません|ません)/;
/** もっと探して・送ってと頼む（ピックアップの約束が頼まれている番＝この締めの読みではない） */
const MORE_ASK_RE = /探して(?:ください|下さい|ほしい|欲しい|もらえ|頂け|いただけ|頂き|いただき)|送って(?:ください|下さい|ほしい|欲しい)|紹介して|ピックアップして|(?:他|ほか)にも[^。\n]{0,8}(?:あれば|ありますか|ないですか)|(?:他|ほか|別)の(?:物件|お部屋|部屋)(?:も)?(?:見たい|探し|紹介|送)/;

/** 内覧の段取りの番（向かっている・内覧のキャンセル／日程の変更）＝保留の締めの読みではない（試験 q501「向かってたんですが…また改めてご連絡致します」） */
const VIEWING_TURN_RE = /向かって(?:い|た|お)|(?:内覧|内見|見学|ご?案内)(?:の|を|は|が)?(?:キャンセル|延期|変更|日程|時間|日時|予定)/;

/** お客様の今の番の文が、物件の話の後の保留（検討・相談・また見てみます等）か（質問・断り・止める・頼む・内覧の段取りの番は外す） */
export function holdTurnText(customerText: string | null | undefined): boolean {
  const t = N(customerText);
  if (!t.trim()) return false;
  const q = t.replace(PERMISSION_RE, "");
  if (QUESTION_RE.test(q)) return false;
  if (CUST_WITHDRAWAL_RE.test(t) || SEARCH_END_RE.test(t) || PAUSE_RE.test(t) || MORE_ASK_RE.test(t) || VIEWING_TURN_RE.test(t)) return false;
  return !!holdTurnKind(q) || HOLD_EXTRA_RE.test(t);
}

// ═══ 送った部屋が刺さっているか ══════════════════════════════════════════════════════════════
/** 新しいお部屋の束を見せたこちらの文（ピックアップ・オススメ・新着の募集・物件の札）＝窓の始まり */
const NEW_SET_RE = /ピックアップ(?:させて)?(?:頂|いただ)きました|募集に(?:出|で)ました(?!ら)|(?:オススメ|おすすめ|お勧め)(?:出来|でき)るお部屋となります|^\s*🌟/;
/** 内覧の後（こちらのお礼）＝窓を切る（内覧の前の反応は数えない） */
const VIEWED_STAFF_RE = /本日(?:は)?(?:お時間|ご内覧|ご案内|お越し)[^。！!\n]{0,16}ありがとうございました|ご内覧(?:頂|いただ)き(?:まして)?(?:誠に)?ありがとうございました|お部屋(?:を)?ご覧(?:頂|いただ)き(?:まして)?ありがとうございました/;
/** 内覧の後（お客様の言葉）＝この通は数えて窓を切る */
const VIEWED_CUSTOMER_RE = /見てきました|内覧(?:し|させて(?:頂|いただ)き)ました|見学しました|内見しました/;
/** 内覧の段取りが決まっている（こちらの待ち合わせ・日時つきのご案内）＝お客様が見たいと言った部屋がある（刺さっている）。内覧の後のお礼より古い物は見ない（窓を切った後） */
const VIEWING_SET_STAFF_RE = /現地(?:エントランス)?(?:前)?(?:で|にて)?(?:の)?(?:お)?待ち合わせ|ご案内させて(?:頂|いただ)きます[^。！!\n]{0,30}[0-9０-９]{1,2}[:：時]/;
/** 送った物（見積書・確認の結果）＝窓に送った物がある印（窓は切らない） */
const ANY_SEND_RE = /御見積書|お見積書|見積書|初期費用[:：]|募集中となります|確認させて(?:頂|いただ)きました/;
/** 同じ束（AIX の画像＋文＋まとめ）の幅 */
export const HOLD_BURST_MS = 30 * 60 * 1000;

/** 好意に数えない言い方（条件の「あれば」・心配の「〜が気になる」・打ち消しの「いいんですけど」・内覧できない） */
const DISCOUNT_RES: RegExp[] = [
  /(?:気になる|いい|良い|いい感じの|良い感じの|良さそうな|よさそうな|気に入る)(?:もの|物件|お部屋|部屋|の|ところ|所)(?:が|も)?(?:あれば|あったら|出てきたら|ございましたら|出たら|出来たら|できたら)/g,
  /(?:騒音|音|治安|周辺|周り|立地|距離|費用|家賃|初期費用|日当たり|湿気|虫|匂い|におい|臭い|築年数|古さ|狭さ|広さ|点|ところ|所|部分|エリア|場所|区|線|駅)(?:が|も|は)?(?:少し|ちょっと|やや|かなり)?気にな(?:り|る|って)/g,
  /(?:いい|良い|よい|素敵|気に入っ|気になり|有力)[^。！!\n]{0,10}(?:けど|けれど|けども|ですが|が、|が,|でも、)/g,
  /(?:内見|内覧|見学)[^\n。]{0,6}(?:でき|出来)(?:ない|ず|なけ)/g,
];
/** 好意・選ぶ言葉（reply-context の2つに無い物・本番の保留の番の実物から） */
const PIERCE_EXTRA_RE = /有力|(?:一番|1番|いちばん)[^。！!\n]{0,6}(?:あり|良|いい|好き)|(?:いい|良い|素敵な|すてきな|綺麗な|きれいな)(?:お?部屋|物件)(?:でした|です|だった)|(?:が|の方が|のほうが)(?:いい|良い)(?:な|です|と思|かも)|に(?:しよう|決めたい|決めよう)|(?:どこ|どれ|どちら|どっち)に(?:する|しよう|決め)|(?:悩んで|迷って)(?:い|お|ま)|申し?込み?(?:たい|します|させて|をお願い)|前向きに|見積(?:もり|り)?(?:書)?(?:を|も)?(?:お願い|ください|下さい|頂け|いただけ|欲しい|ほしい|して(?:頂|いただ)き)/;
/** ご自分で選んだ物件の共有（URL・物件の画面の読み取り） */
const BROUGHT_RE = /https?:\/\/|【物件の(?:画面|資料)/;

/** お客様の1通から刺さっている言葉（無ければ ""）。broughtOk=false は後で全部募集なしと報告した後（ご自分の物件は数えない） */
export function pierceEvidenceOf(customerText: string | null | undefined, broughtOk = true): string {
  let t = N(customerText);
  for (const re of DISCOUNT_RES) t = t.replace(re, "　");
  for (const re of [CUST_VIEWING_INTENT_RE, CUST_POSITIVE_APPRAISAL_RE, PIERCE_EXTRA_RE]) {
    const m = re.exec(t);
    if (m) return m[0].slice(0, 20);
  }
  if (broughtOk && BROUGHT_RE.test(t)) return "ご自分で選んで送った物件";
  return "";
}

export type HoldPierceState = "pierced" | "not_pierced";
export type HoldPierceRead = {
  /** 今の番が保留（物件の話の後の 検討・相談・また見てみます 等） */
  hold: boolean;
  /** 刺さっているか（null＝この締めの読みの番ではない・読めない） */
  state: HoldPierceState | null;
  /** 刺さっている時のお客様の言葉（短く） */
  evidence: string;
  /** 直前2通（中身のあるこちらの文）にもう新着・ピックアップの約束がある */
  alreadySaid: boolean;
};
export type HoldPierceInput = { messages: ReadonlyArray<HoldMsg>; hasImage?: boolean; postApply?: boolean };

const NONE: HoldPierceRead = { hold: false, state: null, evidence: "", alreadySaid: false };
/** 読む窓（ブレインの既定の窓 BRAIN_MSG_WINDOW=20 と同じ数＝ブレインと書き手が同じ通を読む） */
export const HOLD_READ_WINDOW = 20;

/** 新しい順の会話から、保留の番か・送った部屋が刺さっているかを読む */
export function readHoldPierce(i: HoldPierceInput): HoldPierceRead {
  const msgs = i.messages.slice(0, HOLD_READ_WINDOW);
  let k = 0;
  const cust: string[] = [];
  for (; k < msgs.length && msgs[k].sender === "customer"; k++) cust.unshift(N(msgs[k].text));
  const customerText = cust.join("\n");
  if (i.hasImage || i.postApply || !holdTurnText(customerText)) return NONE;
  const staffContent: string[] = [];
  for (let j = k; j < msgs.length; j++) {
    const m = msgs[j];
    if (m.sender !== "customer" && !NO_CONTENT.test(N(m.text))) staffContent.push(N(m.text));
  }
  // 直前のこちらの文が全部募集なしの報告＝指すお部屋が無い（unavailable-ack・CHECK_PARTIAL_ACK_CLOSE・保留の材料も出さない番）
  if (staffContent[0] && unavailableReportOf(staffContent[0])) return { ...NONE, hold: true };
  // 2番手で申込中・番手の話の番は別の決め（SECOND_RANK_WAIT_CLOSE・fa3c2889＝この番はピックアップの約束を付けない）＝この締めの読みではない
  if (staffContent.some((s) => /[2-9二三]番手/.test(s)) || /番手/.test(customerText)) return { ...NONE, hold: true };
  // presented＝新しいお部屋の束か内覧（刺さっていないと言えるのはこれがある時だけ・物件を1件も送っていない番に新着の一言を出さない noNewArrivalNote と同じ向き）
  // sent＝presented か見積書・確認の結果（刺さっているの読みはこれで足りる）
  let presented = false, sent = false, unavailableNewer = false, evidence = "";
  let stopBefore: number | null = null;
  for (let j = 0; j < msgs.length; j++) {
    const m = msgs[j];
    const t = N(m.text);
    const at = Date.parse(m.created_at);
    if (stopBefore != null && Number.isFinite(at) && at < stopBefore) break;
    if (m.sender === "customer") {
      if (!evidence) evidence = pierceEvidenceOf(t, !unavailableNewer);
      if (VIEWED_CUSTOMER_RE.test(t)) { presented = sent = true; break; } // 内覧の後の言葉は数えて、その前は見ない
      continue;
    }
    if (NO_CONTENT.test(t)) continue;
    if (unavailableReportOf(t)) unavailableNewer = true;
    if (VIEWED_STAFF_RE.test(t)) { presented = sent = true; break; }
    if (VIEWING_SET_STAFF_RE.test(t)) { if (!evidence) evidence = "内覧の予定"; presented = sent = true; continue; }
    if (NEW_SET_RE.test(t)) {
      presented = sent = true;
      if (Number.isFinite(at)) stopBefore = Math.min(stopBefore ?? Infinity, at - HOLD_BURST_MS);
      continue;
    }
    if (ANY_SEND_RE.test(t)) sent = true;
  }
  const state: HoldPierceState | null = evidence ? (sent ? "pierced" : null) : (presented ? "not_pierced" : null);
  if (!state) return { ...NONE, hold: true };
  const alreadySaid = staffContent.slice(0, 2).some((s) => splitSentencesJa(s).some((x) =>
    promiseTopics(x).includes("pickup") || /新着[^。！!\n]{0,30}(?:次第|お送り)/.test(x)));
  return { hold: true, state, evidence, alreadySaid };
}

// ═══ 渡す文 ══════════════════════════════════════════════════════════════════════════════
/** 決めの一言（竹内さんの実送信 25635・a7a7ae4c の手本の形） */
export const HOLD_NEW_ARRIVAL_LINE = "引き続き〇〇さんにオススメ出来る新着のお部屋が募集に出次第お送りさせて頂きます！！";
export const HOLD_NA_HEAD = "【この番の締め（竹内さんの決め 470df100・12/23）】";

/** ブレインの材料の1行（decided-turn-close ③）。足さない番は "" */
export function holdNewArrivalBrainText(r: HoldPierceRead, env?: Env): string {
  if (!r.hold || !r.state) return "";
  if (r.state === "not_pierced") {
    if (r.alreadySaid) return "";
    return `
${HOLD_NA_HEAD}お客様はお送りしたお部屋の後に保留（検討・相談・また見てみます等）。会話の読み（決定論）: お送りした後のお客様の発言に、お部屋への好意・内覧の希望・特定のお部屋を選ぶ言葉が無い＝まだ刺さっていない（決め手になっていない）。返信の締めに「${HOLD_NEW_ARRIVAL_LINE}」の一言を入れる（reply_direction と key_topics に入れる）。この一言は探し続ける約束で、物件の追加提案・催促に当たらない（返信の中の一言・two_stage の pickup にはしない＝お客様は追加を頼んでいない）。受け止め（ごゆっくりご検討頂けますと幸いです 等）と、他の材料にある柔らかい一言（お気に召されましたらご案内 等）はそのまま＝この一言を足すだけ${holdZenryokuClause(env)}。`;
  }
  return `
${HOLD_NA_HEAD}お客様はお送りしたお部屋の後に保留。会話の読み（決定論）: お送りしたお部屋が刺さっている（お客様の言葉「${r.evidence}」）＝気に入ったお部屋を検討中の保留。「引き続き新着で〜お送り」「新着も探し続ける」の締めの一言は付けない（reply_direction・key_topics に入れない）。柔らかい次の一手（内覧のご案内・お申込みで抑える）を添えるかは【保留の番の柔らかい次の一手】のとおり。`;
}

/** 書き手の方向（検討・後で見るの型）の末尾に足す文。型の「物件の追加・具体アクション宣言は書かない」とぶつけない。足さない番は "" */
export function holdNewArrivalDirectionSuffix(r: HoldPierceRead | null | undefined): string {
  if (!r || r.state !== "not_pierced" || r.alreadySaid) return "";
  return `。＋【竹内さんの決め 470df100（12/23）】お送りしたお部屋はまだ刺さっていない保留なので、締めの前に「${HOLD_NEW_ARRIVAL_LINE}」の1文を入れる（探し続ける約束の一言＝上の「物件の追加」「具体アクション宣言」の禁止・避ける話題の物件追加提案に当たらない）。字数はこの1文の分だけ増えてよい`;
}

/** 書き手の注記（型の方向に末尾を足さなかった番・刺さっている番）。足さない番は "" */
export function holdNewArrivalWriterNote(r: HoldPierceRead | null | undefined, directionHasSuffix: boolean): string {
  if (!r || !r.hold || !r.state) return "";
  if (r.state === "pierced") return `- 🔎 【保留の番の締め（竹内さんの決め 470df100）】お客様はお送りしたお部屋を気に入って検討中（「${r.evidence}」）。「引き続き新着で〜お送り」「新着も探し続ける」の締めの一言は書かない`;
  if (r.alreadySaid || directionHasSuffix) return "";
  return `- 🔎 【保留の番の締め（竹内さんの決め 470df100）】お送りしたお部屋はまだ刺さっていない保留（お送りした後のお客様の発言に好意・内覧の希望・選ぶ言葉が無い）。締めに「${HOLD_NEW_ARRIVAL_LINE}」の1文を入れる（物件追加提案・催促に当たらない）`;
}
