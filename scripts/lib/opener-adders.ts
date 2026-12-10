// scripts/lib/opener-adders.ts — 書き出し・開口語（かしこまりました／はい 等）を「足す・決める」決まりの台帳＋番ごとの当て（純関数・DB なし・LLM なし）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 19:00「変な部分でかしこまりました等入るばあいもある そこも恐らく古いルールが原因となる」・KB【決定】記録済み）。
//   形は scripts/lib/brain-direction-weakeners.ts の W 行と同じ（id・層・どこ・何を足す・ぶつかる形・当て方）。
//   既存の決定との食い違いの印（conflicts）:
//     bb5c8797 … 要望の無い番に「かしこまりました」を使わない（受け止めは「はい」）
//     155566ff … 了承だけの番（わかりました！よろしくお願いします）を「かしこまりました」で受けない
//     18c6ef71 … 「かしこまりました」は挨拶の段に付けず、受けている中身の段の頭に置く
//     7c3a63fa … 出口は はい⇔かしこまりました を入れ替えない（竹内さんが名指しした場面だけ）
//   元の事例 はたけ 54f412ce 12/10 17:27（送った例・お客様「内覧なくて大丈夫ですよ。」）:
//     substance が「大丈夫ですよ」を request（依頼）と読み → resolveOpener の既定の枝「行動要求あり」で opener=かしこまりました →
//     生成の素の文が「かしこまりました！！／内覧なしでのお進めも問題ございません😊！！」。スタッフはかしこまりましたを使っていない＝O01（読みの誤り×既定の枝）。
//   行番号は 12/10 の main（dbfd3e946）。

export type OLayer = "decide" | "dir" | "pair" | "prompt" | "brain" | "exit" | "guard";
export type ORow = {
  id: string; layer: OLayer; name: string; where: string;
  /** 何を足す・決めるか */
  adds: string;
  /** ぶつかる形（スタッフが使わない番に入る形） */
  clash: string;
  /** 既存の決定との食い違い（印） */
  conflicts: string[];
  /** 番ごとの当て方: reason＝greeting.openerReason の正規表現／dir＝effectiveReplyDirection の頭／pair＝往復の型の ruleId／exit＝素の文と下書きの差／prompt＝番ごとに当てられない（近似なし） */
  trace: "reason" | "dir" | "pair" | "exit" | "prompt";
  sig?: RegExp;
  sw?: string;
  /** 足すのでなく減らす・整える（数えの鍵にしない） */
  guard?: true;
};

export const OPENER_RULES: readonly ORow[] = [
  // ── 開口語の決定（app/lib/greeting.ts resolveOpener:309-377・snapshot.greeting.openerReason で番ごとに当たる）──
  { id: "O01", layer: "decide", name: "resolveOpener 既定の枝「行動要求あり」", where: "greeting.ts:373-375", adds: "substance に request/condition/schedule/decision があれば opener=かしこまりました（allowed かしこまりました・なし・はい）", clash: "substance の読み違い（「内覧なくて大丈夫ですよ」を request）で、要望の無い番に かしこまりました（54f412ce 17:27）", conflicts: ["bb5c8797"], trace: "reason", sig: /^行動要求あり/ },
  { id: "O02", layer: "decide", name: "依頼・条件・断りの引き受け（decline・condition_change）", where: "greeting.ts:344-346", adds: "opener=かしこまりました（allowed かしこまりました・なし）", clash: "断り・条件変更でもスタッフは開口語なしが半分（opener-rates: 断り 開口語なし47.6%）", conflicts: [], trace: "reason", sig: /^依頼・条件・断りの引き受け/ },
  { id: "O03", layer: "decide", name: "依頼形の質問（question×asksAction）", where: "greeting.ts:360-361", adds: "opener=かしこまりました・openerBodyRule（中身で決め直す）", clash: "答える中身なら はい、どちらとも取れない時は かしこまりました のまま残る", conflicts: [], trace: "reason", sig: /^依頼形の質問/ },
  { id: "O04", layer: "decide", name: "了承＋行動要求（ack_only/positive/thinking × asksAction）", where: "greeting.ts:366-368", adds: "opener=かしこまりました（allowed かしこまりました・はい・なし）", clash: "了承の文の「お願いします」「大丈夫です」が request に読まれると、了承だけの番が かしこまりました に", conflicts: ["155566ff", "bb5c8797"], trace: "reason", sig: /^了承＋行動要求/ },
  { id: "O05", layer: "decide", name: "申込の案内の後の検討・迷い（applyGuideThinking・strict）", where: "greeting.ts:329-330", adds: "opener=かしこまりました（竹内 みく事例・名指し）", clash: "名指しの場面（食い違いなし・数えだけ）", conflicts: [], trace: "reason", sig: /^申込の案内の後の検討/ },
  { id: "O06", layer: "decide", name: "分類不能: LLM の開口語を尊重（allowed に かしこまりました）", where: "greeting.ts:375", adds: "opener=なし だが allowed にかしこまりました・はい＝LLM が決める（下の prompt の行が誘う）", clash: "要望の無い番でも LLM が かしこまりました を書き、出口は入れ替えない（7c3a63fa）", conflicts: ["bb5c8797"], trace: "reason", sig: /^分類不能/ },
  { id: "O07", layer: "decide", name: "情報質問は回答文から（allowed に かしこまりました）", where: "greeting.ts:362", adds: "opener=なし・allowed なし/かしこまりました/はい・bodyRule", clash: "答える中身なら出口で はい に直るが、どちらとも取れない中身は残る", conflicts: ["bb5c8797"], trace: "reason", sig: /^情報質問は回答文から/ },
  { id: "O08", layer: "decide", name: "懸念は受け止め文から（allowed に かしこまりました）", where: "greeting.ts:373", adds: "opener=なし・allowed なし/かしこまりました", clash: "懸念への受け止めが かしこまりました（依頼の受諾）になる", conflicts: ["bb5c8797"], trace: "reason", sig: /^懸念は受け止め文から/ },
  { id: "O09", layer: "decide", name: "我々の質問への回答は本題から（allowed に かしこまりました）", where: "greeting.ts:375", adds: "opener=なし・allowed なし/はい/かしこまりました", clash: "回答を受けた番で かしこまりました（要望の無い番）", conflicts: ["bb5c8797"], trace: "reason", sig: /^我々の質問への回答/ },
  { id: "O10", layer: "brain", name: "ブレインの書き出し（reply_opener・BRAIN_OPENER_USE）", where: "generate-reply/route.ts:6192-6202・1571-1580・brain-core.ts:876（BRAIN_OPENER_FREE）", adds: "ブレインが選んだ書き出しを opener に・【最後に確認：書き出し】", clash: "ブレインが かしこまりました を選ぶと allowed に足されて出口も通す", conflicts: [], trace: "reason", sig: /^ブレインの書き出し/, sw: "BRAIN_OPENER_USE" },
  { id: "O11", layer: "decide", name: "了承・感想・保留の受け止め（opener=はい）なのに かしこまりました", where: "greeting.ts:369 → 出口 enforceOpener:600-611", adds: "（決定は はい）。LLM が かしこまりました を書き、中身が undertake なら出口は残す", clash: "了承だけの番に かしこまりました が残る", conflicts: ["155566ff"], trace: "reason", sig: /^了承・感想・保留の受け止め/ },
  // ── 方向の選び（generate-reply/route.ts の早い者勝ち・W 行と同じ所）で開口語を名指し ──
  { id: "O12", layer: "dir", name: "条件提示の3行（conditionDirection・W02）", where: "generate-reply/route.ts:5159・5291・1293", adds: "1行目「かしこまりました！！」（単独行）", clash: "条件フォーム・条件の追加の番でも開口語なしが27%", conflicts: [], trace: "dir", sig: /1行目「かしこまりました！！」|^条件提示/ },
  { id: "O13", layer: "dir", name: "内覧キャンセルの型（W03）", where: "generate-reply/route.ts:5169", adds: "開口語は「かしこまりました！！」（単独行）", clash: "キャンセルの連絡だけ（依頼なし）でも かしこまりました", conflicts: [], trace: "dir", sig: /^内覧キャンセルの受け止め/ },
  { id: "O14", layer: "dir", name: "顧客自身の断り・キャンセルの型（W04）", where: "generate-reply/route.ts:5170・5299", adds: "開口語「かしこまりました！！」（単独行）", clash: "断りは開口語なし47.6%（opener-rates）", conflicts: [], trace: "dir", sig: /^(?:顧客自身の断り|ネガ文脈（顧客自身の断り)/ },
  { id: "O15", layer: "dir", name: "入居時期情報の型（W06）", where: "generate-reply/route.ts:5174", adds: "開口語「かしこまりました！！」（単独行）", clash: "時期の報告（依頼なし）でも かしこまりました", conflicts: ["bb5c8797"], trace: "dir", sig: /^入居時期情報/ },
  { id: "O16", layer: "dir", name: "懸念→条件変換", where: "generate-reply/route.ts:5342", adds: "「かしこまりました！！〇〇（変換後条件）のお部屋を中心に…」", clash: "感想・懸念だけの番を依頼として受ける", conflicts: ["bb5c8797"], trace: "dir", sig: /^懸念→条件変換/ },
  { id: "O17", layer: "dir", name: "AIX の方向の WE DO（bridge「かしこまりました！！」）", where: "generate-reply/route.ts:822-829・AIX_ACTION_REPLY_DIRECTION", adds: "AIX の方向の例文が「かしこまりました！！」で始まる", clash: "AIX の後の了承の番も依頼の受諾の形", conflicts: [], trace: "dir", sig: /WE DO例:「かしこまりました/ },
  // ── 往復の型（app/lib/reply-context.ts PAIR_MATRIX）の手本・必須要素 ──
  { id: "O18", layer: "pair", name: "往復の型の必須要素「受付語／受領語」（VI_POSITIVE・QC_ANSWER）", where: "reply-context.ts:1609（VI_POSITIVE）・1885（QC_ANSWER）", adds: "必須要素（欠けたら不合格）に かしこまりました", clash: "内覧の誘いへの返事（内覧不要・了承）でも受付語＝かしこまりました を必須にする", conflicts: ["155566ff"], trace: "pair", sig: /^(?:VI_POSITIVE|QC_ANSWER)$/ },
  { id: "O19", layer: "pair", name: "前向き・了承のセルの手本が「かしこまりました」で始まる（PS_POSITIVE・CR_POSITIVE・CR_ANY・ANY_POSITIVE・APPLY_THINKING）", where: "reply-context.ts:1627・1665・1903・2040 ほか", adds: "例文（example）の1行目が かしこまりました（😊）！！", clash: "前向きな評価・了承・お礼だけ（要望なし）の番の手本が依頼の受諾の形＝LLM がまねる", conflicts: ["155566ff", "bb5c8797"], trace: "pair", sig: /^(?:PS_POSITIVE|CR_POSITIVE|CR_ANY|ANY_POSITIVE|APPLY_THINKING)$/ },
  { id: "O20", layer: "pair", name: "条件・断り・懸念・見送りのセルの手本（CA_CONDITION・PD/ANY/PS_CONDITION_CHANGE・ANY_DECLINE・ANY_CONCERN・ANY_PROPERTY_PASS・PS_WILL_SEND・ANY_WILL_SEND・DR_ANY）", where: "reply-context.ts PAIR_MATRIX", adds: "方向・例文に「かしこまりました」", clash: "依頼がある番が多い（食い違いは少ない・数えだけ）", conflicts: [], trace: "pair", sig: /^(?:CA_CONDITION|PD_CONDITION_CHANGE|ANY_CONDITION_CHANGE|PS_CONDITION_CHANGE|ANY_DECLINE|ANY_CONCERN|ANY_PROPERTY_PASS|PS_WILL_SEND|ANY_WILL_SEND|DR_ANY)$/ },
  // ── プロンプトの決まり（番ごとには当てられない＝数えの鍵にしない・台帳に載せるだけ）──
  { id: "O21", layer: "prompt", name: "挨拶済みの既定の注記「「はい！！」「かしこまりました！！」など短い言葉で直接本文から」", where: "generate-reply/route.ts:1136（gd が無い時だけ）", adds: "開口語を置く前提で書かせる", clash: "要望の無い番でも かしこまりました を誘う", conflicts: ["bb5c8797", "155566ff"], trace: "prompt" },
  { id: "O22", layer: "prompt", name: "書き方の決まり「受け止めは「かしこまりました！！」か「〇〇の件かしこまりました！！」」", where: "generate-reply/route.ts:495・513-519（承知の禁止の行）", adds: "受け止め＝かしこまりました と教える", clash: "受け止め（はい）と受諾（かしこまりました）の区別を消す", conflicts: ["bb5c8797"], trace: "prompt" },
  { id: "O23", layer: "prompt", name: "【⏰ 挨拶ルール】の開口語の行（buildGreetingNote）", where: "greeting.ts:682-720", adds: "allowed にある開口語を「置いてよい」と書く（R7 で絞り済み）", clash: "allowed に かしこまりました がある枝（O06〜O09）で LLM が置く", conflicts: [], trace: "prompt", sw: "GREETING_OPENER_R7" },
  { id: "O24", layer: "prompt", name: "【最後に確認：書き出し】の実測の率（opener-rates）", where: "generate-reply/route.ts:1581・opener-rates.ts", adds: "場面ごとの書き出しの率を渡す（かしこまりました 22〜52%）", clash: "率が高い場面では依頼の無い番でも かしこまりました を選ぶ", conflicts: [], trace: "prompt" },
  { id: "O25", layer: "prompt", name: "文の設計図の「受け」の段（writing-blueprint）", where: "writing-blueprint.ts:28・133・157・219", adds: "段: 受け（かしこまりました／はい😊／大丈夫です）", clash: "受けの段がある＝何か置く圧", conflicts: [], trace: "prompt" },
  { id: "O26", layer: "prompt", name: "2段の方向の例文（two-stage）", where: "two-stage.ts:487・651", adds: "「かしこまりました！！室内の…」等の実送信の例", clash: "写真・時期の番で受諾の形", conflicts: [], trace: "prompt" },
  { id: "O27", layer: "prompt", name: "手本（ai_reply_examples・言い回し）の書き出し", where: "generate-reply/route.ts（examples・phrases の注入）", adds: "似た番の実送信の1行目（他のスタッフの かしこまりました を含む）", clash: "書き手を分けない手本＝竹内さんの はい の番に他のスタッフの かしこまりました", conflicts: ["155566ff"], trace: "prompt" },
  { id: "O28", layer: "prompt", name: "駅の中の状態の語（route-substate-phrasing の words）", where: "route-substate-phrasing.ts（ROUTE_TO_BRIEF・既定 off）", adds: "語の表に かしこまりました", clash: "off（数えない）", conflicts: [], trace: "prompt", sw: "ROUTE_TO_BRIEF" },
  // ── 出口（生成の後）──
  { id: "O29", layer: "exit", name: "承知→かしこまりました の置き換え（normalizeShochi・banned-phrasing）", where: "banned-phrasing.ts:41-50・polish-draft/route.ts:156・enhance-reply/route.ts:268", adds: "承知しました→かしこまりました", clash: "LLM が書いた「承知しました」（了承の受け）も受諾の形に", conflicts: [], trace: "exit" },
  { id: "O30", layer: "exit", name: "開口語の出口 enforceOpener（正規化・入れ替え）", where: "greeting.ts:558-617", adds: "allowed の中なら形を正規化・decision の開口語に差し替え", clash: "名指しでない場面の入れ替えは 7c3a63fa で止めた（残りは正規化と decision の差し替え）", conflicts: ["7c3a63fa"], trace: "exit" },
  { id: "O31", layer: "exit", name: "最終チェックの書き直し・その他の出口", where: "generate-reply/route.ts（final-check revision・exitEdits）", adds: "書き直しで開口語が足される", clash: "素の文に無い かしこまりました が下書きで足される", conflicts: [], trace: "exit" },
  // ── 減らす・整える側（数えの鍵にしない）──
  { id: "O32", layer: "guard", name: "謝罪の番の受け止め（ensureApologyOpener）", where: "apology-ack.ts・generate-reply/route.ts:6889", adds: "謝罪だけの番の かしこまりました→とんでもございません等", clash: "-", conflicts: [], trace: "exit", guard: true },
  { id: "O33", layer: "guard", name: "重なり・置き場所（collapseRepeatedOpener・dedupeKashikomarimashita・placeAckInContentBlock）", where: "opener-repeat.ts:10-99", adds: "重なりを1つに・挨拶の段の直後の受けを中身の段の頭へ（18c6ef71）", clash: "-", conflicts: [], trace: "exit", guard: true, sw: "ACK_DEDUPE・ACK_BLOCK_PLACE" },
  { id: "O34", layer: "guard", name: "確かめの質問・物件だけ・内覧当日の連絡は かしこまりました で始めない", where: "greeting.ts:566-570・buildGreetingNote（confirmQ・propertyShareNoAsk・viewingDayNotice）", adds: "外す・注記", clash: "-", conflicts: [], trace: "exit", guard: true },
];

// ─── 番ごとの当て（純関数）──────────────────────────────
const KASHIKO_HEAD_RE = /^(?:かしこまりました|承知(?:いた|致)?しました|承りました)/;
const GREET_LINE_RE = /^(?:[^\n]{0,16}さん)?[、,]?\s*(?:お世話になっております|いつもありがとうございます|はじめまして)[^\n]*$/;
const NAME_ONLY_RE = /^[^\n]{1,16}(?:さん|様)[！!、,。😊]*$/;

/** 挨拶の行・名前だけの行を飛ばした最初の行 */
export function headLine(text: string): { head: string; afterGreeting: boolean } {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  let afterGreeting = false;
  for (const l of lines) {
    if (!l) continue;
    if (GREET_LINE_RE.test(l) || NAME_ONLY_RE.test(l)) { afterGreeting = true; continue; }
    return { head: l, afterGreeting };
  }
  return { head: "", afterGreeting };
}
export function startsKashiko(text: string): boolean { return KASHIKO_HEAD_RE.test(headLine(text).head); }
/** 挨拶の行のすぐ後（空行なし）に かしこまりました（18c6ef71 の形） */
export function kashikoOnGreeting(text: string): boolean {
  const lines = String(text ?? "").split("\n").map((l) => l.trim());
  for (let i = 0; i + 1 < lines.length; i++) if (GREET_LINE_RE.test(lines[i]) && KASHIKO_HEAD_RE.test(lines[i + 1])) return true;
  return false;
}

export type Snap = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type OpenerHit = { keys: string[]; conflicts: string[]; stage: "gen" | "exit" | "unknown" };

/** 1つの送った例（下書きは かしこまりました で始まり・送った文は使っていない）→ 当たった決まりの鍵（重なりあり）と食い違いの印 */
export function openerHitOf(draft: string, sent: string, s: Snap): OpenerHit | null {
  if (!startsKashiko(draft) || startsKashiko(sent) || /かしこまりました|承知(?:いた|致)?しました/.test(String(sent ?? "").split("\n").slice(0, 3).join("\n"))) return null;
  const keys: string[] = []; const conflicts = new Set<string>();
  const g = s.greeting ?? {};
  const reason = String(g.openerReason ?? "");
  const eff = String(s.effectiveReplyDirection ?? "");
  const rule = String(s.turnPair?.ruleId ?? "");
  const raw = String((Array.isArray(s.postprocess?.rawGen) ? s.postprocess.rawGen[0] : "") ?? "");
  let stage: OpenerHit["stage"] = "unknown";
  if (raw) {
    if (/^(?:かしこまりました|承りました)/.test(headLine(raw).head)) stage = "gen";
    else {
      stage = "exit";
      keys.push(/^承知/.test(headLine(raw).head) ? "O29" : (Array.isArray(s.postprocess?.exitEdits) && s.postprocess.exitEdits.some((e: Snap) => /Opener|Opening|greeting/i.test(String(e.exit ?? ""))) ? "O30" : "O31"));
    }
  }
  if (stage !== "exit") {
    for (const r of OPENER_RULES) {
      if (r.guard || !r.sig) continue;
      if (r.trace === "reason" && r.sig.test(reason)) keys.push(r.id);
      else if (r.trace === "dir" && r.sig.test(eff)) keys.push(r.id);
      else if (r.trace === "pair" && rule && r.sig.test(rule)) keys.push(`${r.id}:${rule}`);
    }
    if (!keys.length) keys.push(reason ? "reason:other" : "no_greeting_snap");
  }
  // 食い違いの印（番の形から）
  const sub = s.substance ?? {};
  const kinds = new Set<string>(Array.isArray(sub.kinds) ? sub.kinds : []);
  const ck = String(g.audit?.customerKind ?? s.turnPair?.customer ?? "");
  if (sub.isAckOnly || ck === "ack_only") conflicts.add("155566ff");
  if (!(kinds.has("request") || kinds.has("condition") || kinds.has("schedule") || kinds.has("decision"))) conflicts.add("bb5c8797");
  if (kashikoOnGreeting(draft)) conflicts.add("18c6ef71");
  if (stage === "exit" && keys.includes("O30")) conflicts.add("7c3a63fa");
  return { keys, conflicts: [...conflicts], stage };
}

/** かしこまりました の次の1文が「その場で答える」形（〜問題ございません／〜大丈夫です／〜可能です／〜となります）か。
 *  54f412ce 17:27: 「かしこまりました！！／内覧なしでのお進めも問題ございません😊！！」は、送った文も かしこまりました だが中身は引き受け（お申込みし審査かけさせて頂きます）。
 *  greeting.classifyReplyBody は後ろの「お聞かせください」で undertake と読み、出口の はい への直し（O30）が効かなかった＝1文目だけで見る */
const ANSWER_FIRST_RE = /(?:問題(?:ございません|ありません|ないです)|大丈夫です|可能です|可能となります|となります|でございます|ございません)[😊😌✨]*[！!。]*$/;
export function kashikoThenAnswer(draft: string): boolean {
  if (!/^(?:かしこまりました)/.test(headLine(draft).head)) return false;
  const lines = String(draft ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => /^かしこまりました/.test(l));
  const first = (lines[i] ?? "").replace(/^かしこまりました[😊😌✨]*[！!。]*/, "").trim() || (lines[i + 1] ?? "");
  const sentence = first.split(/(?<=[！!。])(?=[^！!。😊😌✨])/)[0] ?? "";
  return ANSWER_FIRST_RE.test(sentence.trim());
}
