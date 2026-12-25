// scripts/lib/takeuchi-style-diff.ts — 竹内さんの実送信と AI の下書きの「細かい部分」の違いを決定論で分ける（LLM なし・本文は返さない）
//
// 2026-12-24 作業員W1（竹内さん 12/24 13時台「竹内の返信のやり方見て、細かい部分ちゃんと理解して、分からへん部分あったら全部細かいところまで俺に質問」・統括役の頼み・KB 246945a7）。
//   ① styleOf: 1通（まとまりの送信は改行でつなぐ）から書き方の部品を取る（呼び名・改行・開口・了承・お礼・締め・何卒・全力・新着・絵文字・敬語の字・長さ・改行・約束・問い返し・順）
//   ② diffKeysOf: 竹内さんの部品と下書きの部品を比べ、違う所を「部品:竹内さん vs 下書き」の札にする。中身の違いは見張りの missing_acts・extra_acts・fact_diff から
//   ③ tallyStyle: 札ごとに番の数・竹内さん自身の割合（全部の番）・下書きの割合・場面ごとの竹内さんの割合・例の id（見張りの id と会話の頭8字だけ）
//   ④ candidateOf: 竹内さん自身が割れている部品（多い方が 7割未満）＝「いつどちらか」の問いの候補／竹内さんが 7割以上で下書きが外れる部品＝決めの確かめか直す対象
//   お客様の文・名前は返さない（部品の値と id だけ）。問いの文は人が書く（台本は候補と数を出す・--insert で入れる）
export type Writer = "takeuchi" | "employee" | string;

export const FEATURE_JA: Record<string, string> = {
  name_head: "書き出しの呼び名（〇〇さん）",
  name_break: "呼び名の後の改行",
  opener: "最初の一言",
  osewa: "「お世話になっております」",
  ack: "了承の一言（お世話の後）",
  thanks: "お礼の言い方",
  close: "締めの一文",
  nanitozo: "「何卒」",
  zenryoku: "「全力でサポート」",
  shinchaku: "「新着」の一言",
  okini: "「お気に召されましたら」",
  saidai: "「最大限割引」",
  emoji_smile: "絵文字😊",
  emoji_relief: "絵文字😌",
  emoji_bow: "絵文字🙇",
  bang: "「！！」",
  honor_itadaki: "頂き／いただき",
  honor_itashi: "致し／いたし",
  honor_kudasai: "下さい／ください",
  honor_deki: "出来／でき",
  honor_mitsumori: "御見積書／お見積書",
  length: "長さ",
  breaks: "空行（段落の区切り）",
  ask_back: "問い返し（？で聞く）",
  promise_check: "確認の約束",
  promise_contact: "「確認出来次第ご連絡」",
  promise_send: "「お送りさせて頂きます」",
  room_no: "号室の書き方",
  order: "書く順",
  role_miss: "役目: 竹内さんの文にあって下書きに無い役目",
  role_extra: "役目: 下書きにあって竹内さんの文に無い役目",
  act_miss: "中身: 竹内さんが書いて下書きに無い一手",
  act_extra: "中身: 下書きが足して竹内さんが書かない一手",
  fact: "中身: 事実の違い",
};

export type StyleOf = {
  name_head: boolean;
  name_break: boolean | null;
  opener: string;
  osewa: boolean;
  ack: string;
  thanks: string;
  close: string;
  nanitozo: boolean; zenryoku: boolean; shinchaku: boolean; okini: boolean; saidai: boolean;
  emoji_smile: boolean; emoji_relief: boolean; emoji_bow: boolean; bang: boolean;
  honor_itadaki: string | null; honor_itashi: string | null; honor_kudasai: string | null; honor_deki: string | null; honor_mitsumori: string | null;
  chars: number; length: string;
  breaks: boolean;
  ask_back: boolean;
  promise_check: boolean; promise_contact: boolean; promise_send: boolean;
  room_no: boolean;
  order: string;
};

const NAME_HEAD_RE = /^[\s　]*([^\s\n　！!。、？?😊😌🙇]{1,20}?)(?:さん|様)(?=[\s\n　！!、]|お世話|はじめまして|$)/u;
const SENT_SPLIT_RE = /(?<=[！!。？?])(?![！!。？?])|\n+/u;
const strip = (s: string) => s.replace(/[\s　]+/g, "").replace(/[😊😌🙇‍♀️♂️🙏✨🌟]/gu, "");

function openerKindOf(s: string): string {
  const x = strip(s);
  if (!x) return "無し";
  if (/^お世話になっております/.test(x)) return "お世話になっております";
  if (/^はじめまして/.test(x)) return "はじめまして";
  if (/^かしこまりました/.test(x)) return "かしこまりました";
  if (/^はい/.test(x)) return "はい";
  if (/^承知/.test(x)) return "承知";
  if (/^もちろん/.test(x)) return "もちろん";
  if (/^(?:全然)?大丈夫/.test(x)) return "大丈夫";
  if (/ありがとうございます/.test(x)) return "お礼";
  if (/^(?:お忙しい|夜分|朝早く|ご連絡が遅く|お返事が遅く|大変お待たせ)/.test(x)) return "詫び・気遣い";
  return "その他";
}

function closeKindOf(s: string): string {
  const x = strip(s);
  if (!x) return "無し";
  if (/何卒/.test(x)) return "何卒よろしく";
  if (/全力で/.test(x)) return "全力でサポート";
  if (/新着/.test(x)) return "新着";
  if (/お気軽に/.test(x)) return "お気軽に";
  if (/よろしくお願い/.test(x)) return "よろしくお願い";
  if (/ご査収/.test(x)) return "ご査収";
  if (/[？?]$|でしょうか|いかがですか|如何ですか/.test(x)) return "問い";
  if (/ご案内|ご内覧|ご内見/.test(x)) return "内覧・案内";
  if (/ご連絡させて|ご連絡致し|ご連絡いたし|ご連絡します/.test(x)) return "連絡の約束";
  if (/お送りさせて|お送り致し|お送りいたし|お送りします/.test(x)) return "送る約束";
  return "その他";
}

function thanksKindOf(x: string): string {
  if (!/ありがとうございます|ありがとうございました/.test(x)) return "無し";
  if (/ご査収(?:いただき|頂き)(?:誠に)?ありがとう/.test(x)) return "ご査収いただき";
  if (/(?:お送り|ご送付)(?:いただき|頂き)(?:誠に)?ありがとう/.test(x)) return "お送り頂き";
  if (/ご連絡(?:いただき|頂き)(?:誠に)?ありがとう/.test(x)) return "ご連絡頂き";
  if (/ご確認(?:いただき|頂き)(?:誠に)?ありがとう/.test(x)) return "ご確認頂き";
  if (/(?:お伝え|お教え|教えて)(?:いただき|頂き)(?:誠に)?ありがとう/.test(x)) return "お伝え頂き";
  return "その他のお礼";
}

/** 字の書き分け: 漢字だけ・かなだけ・混ざり・無し(null) */
function honorOf(x: string, kanji: RegExp, kana: RegExp): string | null {
  const a = (x.match(kanji) ?? []).length, b = (x.match(kana) ?? []).length;
  if (!a && !b) return null;
  return a && b ? "混ざり" : a ? "漢字" : "かな";
}

const ORDER_MARKS: Array<[string, RegExp]> = [
  ["お礼", /ありがとうございま/],
  ["了承", /かしこまりました|承知(?:いた|致)しました|^はい|もちろんです/m],
  // 12/24 W1（試験 takeuchi-style-diff.test.ts で見つけた）: 「ありがとうございます！！確認…」の「ございます」を答えに数えていた＝お礼のある通はみな「お礼>答え」になり、
  //   順の比べ（sameSharedOrder）に偽の違いが出た（問いの候補に順の部品は使っていない＝出した問い7つは影響なし）→ お礼・朝の挨拶の「ございます」は答えにしない
  ["答え", /となります|でございます|可能です|ございません|(?<!ありがとう|おはよう)ございます(?!！！\s*$)/],
  ["約束", /(?:確認|お送り|ピックアップ|ご連絡|作成)(?:させて頂きます|させていただきます|致します|いたします)/],
  ["誘い", /ご案内させて|ご内覧|ご内見|ご都合(?:の|よろしい)|お日にち/],
  ["締め", /何卒|全力で|お気軽に|よろしくお願い/],
];

/** 部品の現れる順（最初に現れた位置の順・同じ位置は表の順） */
export function orderOf(text: string): string {
  const pos: Array<[string, number]> = [];
  for (const [k, re] of ORDER_MARKS) { const m = re.exec(text); if (m) pos.push([k, m.index]); }
  return pos.sort((a, b) => a[1] - b[1]).map((p) => p[0]).join(">");
}

/** 2つの順で、両方にある部品だけを並べた順が同じか */
export function sameSharedOrder(a: string, b: string): boolean {
  const A = a ? a.split(">") : [], B = b ? b.split(">") : [];
  const shared = A.filter((k) => B.includes(k));
  const bb = B.filter((k) => shared.includes(k));
  return shared.join(">") === bb.join(">");
}

export function lengthBandOf(chars: number): string {
  return chars < 60 ? "短い（60字未満）" : chars < 140 ? "中（60〜139字）" : chars < 260 ? "長い（140〜259字）" : "とても長い（260字〜）";
}

/** 1通（まとまりの送信は改行でつないで渡す）の書き方の部品 */
export function styleOf(text: string): StyleOf {
  const t = (text ?? "").replace(/\r\n/g, "\n").trim();
  const nm = NAME_HEAD_RE.exec(t);
  const rest = nm ? t.slice(nm[0].length) : t;
  const nameBreak = nm ? /^[ 　]*\n/.test(rest) : null;
  const sents = rest.split(SENT_SPLIT_RE).map((s) => s.trim()).filter((s) => strip(s).length > 0);
  const first = sents[0] ?? "";
  const opener = openerKindOf(first);
  const osewa = /お世話になっております/.test(t);
  const ackSrc = opener === "お世話になっております" ? (sents[1] ?? "") : first;
  const ackRaw = ackSrc.replace(/[\s　]+/g, "");
  const ack = !ackRaw ? "無し"
    : /^かしこまりました/.test(ackRaw) ? "かしこまりました"
    : /^はい😊/u.test(ackRaw) ? "はい😊"
    : /^はい/.test(ackRaw) ? "はい"
    : /^承知/.test(ackRaw) ? "承知"
    : /^もちろん/.test(ackRaw) ? "もちろん"
    : /ありがとうございま/.test(ackRaw) ? "お礼"
    : "無し";
  const lastLine = rest.split("\n").map((s) => s.trim()).filter((s) => strip(s).length > 0).pop() ?? "";
  const lastSents = lastLine.split(SENT_SPLIT_RE).map((s) => s.trim()).filter((s) => strip(s).length > 0);
  const chars = t.replace(/[\s　]/g, "").length;
  return {
    name_head: !!nm,
    name_break: nameBreak,
    opener,
    osewa,
    ack,
    thanks: thanksKindOf(t),
    close: closeKindOf(lastSents[lastSents.length - 1] ?? ""),
    nanitozo: /何卒/.test(t),
    zenryoku: /全力で(?:サポート|お探し|お手伝い)/.test(t),
    shinchaku: /新着/.test(t),
    okini: /お気に召(?:され|し)ましたら/.test(t),
    saidai: /最大限/.test(t),
    emoji_smile: /😊/u.test(t),
    emoji_relief: /😌/u.test(t),
    emoji_bow: /🙇/u.test(t),
    bang: /！！/.test(t),
    honor_itadaki: honorOf(t, /頂(?:き|け|く)/g, /いただ(?:き|け|く)/g),
    honor_itashi: honorOf(t, /致(?:し|します)/g, /いたし/g),
    honor_kudasai: honorOf(t, /下さい/g, /ください/g),
    honor_deki: honorOf(t, /出来(?:次第|ます|ません|る|れば)/g, /でき(?:次第|ます|ません|る|れば)/g),
    honor_mitsumori: honorOf(t, /御見積/g, /お見積/g),
    chars,
    length: lengthBandOf(chars),
    breaks: /\n[ 　]*\n/.test(t),
    ask_back: /[？?]/.test(rest) || /でしょうか/.test(rest),
    promise_check: /確認(?:させて頂きます|させていただきます|致します|いたします)/.test(t),
    promise_contact: /(?:確認|分かり|わかり)(?:出来|でき)?次第(?:、)?(?:ご連絡|ご報告|お送り)/.test(t),
    promise_send: /お送り(?:させて頂きます|させていただきます)/.test(t),
    room_no: /\d{2,4}号室/.test(t),
    order: orderOf(rest),
  };
}

// ─── 1文ずつの役目（KB e94d6d27「竹内さんの1通は役目の違う部品の組み合わせ」・56c23502 の①読み解き）──────────────
// 決定論の目印で1文に役目を1つ付ける（上から先に当たった物）。LLM の解剖（takeuchi-anatomy・takeuchi_exemplars）より粗いが、竹内さんの番すべてと下書きに同じ物差しで当てられる。
export const ROLE_JA: Record<string, string> = {
  close: "締め（何卒・よろしく）", greet: "挨拶（お世話・はじめまして・担当の名乗り）", trust: "信頼を得る（全力でサポート・最大限割引）",
  barrier: "障壁を下げる（キャンセル料・不要・通りやすい・ご安心）", apply: "申込へ（お申込・押さえる）", viewing: "内覧へ（ご案内・ご内覧・ご都合）",
  keep: "新着で続ける（新着・募集に出次第・随時）", promise: "約束（確認・お送り・ピックアップ・ご連絡）", door: "扉（お気軽に・いつでも・ごゆっくり）",
  ask: "問いかけ（？・如何でしょうか）", thanks: "お礼", uke: "受け（かしこまりました・はい・もちろん）", answer: "答え・事実",
};
const ROLE_RES: Array<[string, RegExp]> = [
  ["close", /何卒|よろしくお願い/],
  ["greet", /お世話になっております|はじめまして|担当させて(?:頂き|いただき)ます|と申します/],
  ["trust", /全力で(?:サポート|お探し|お手伝い)|ご満足頂(?:け|く)(?:る)?お部屋が見つかるまで|最大限(?:割引|抑え)|出来る限り抑え|できる限り抑え/],
  ["barrier", /キャンセル料|かかりません|かからない|通りやす|通過しやす|ご安心|安心して|不要(?:です|となります|で)/],
  ["apply", /お申込|お申し込み|抑えさせて|押さえさせて|抑えられ|押さえられ|審査(?:を)?かけ|仮抑え/],
  ["viewing", /ご案内させて|ご内覧|ご内見|内覧|内見|ご都合(?:の)?よろしい|お日にち/],
  ["keep", /新着|募集に出次第|募集にで次第|随時/],
  ["promise", /(?:確認|お送り|ピックアップ|ご連絡|作成|交渉|お探し|ご用意)(?:させて頂きます|させていただきます|致します|いたします)|(?:確認|ピックアップ)(?:出来|でき)次第/],
  ["door", /お気軽に|いつでも|何時でも|お待ちしております|ごゆっくり|ご検討(?:頂|いただ)/],
  ["ask", /[？?]|でしょうか/],
  ["thanks", /ありがとうございま/],
  ["uke", /^(?:[^\s]{1,12}さん)?(?:かしこまりました|承知(?:いた|致)しました|はい|もちろんです|全然大丈夫|大丈夫です)/],
];
export function roleOfSentence(sent: string): string {
  const x = strip(sent);
  for (const [k, re] of ROLE_RES) if (re.test(x)) return k;
  return "answer";
}
/** 1通の文ごとの役目（呼び名だけの文は数えない・同じ役目が続いたら1つにまとめる） */
export function rolesOf(text: string): string[] {
  const t = (text ?? "").replace(/\r\n/g, "\n").trim();
  const nm = NAME_HEAD_RE.exec(t);
  const rest = nm ? t.slice(nm[0].length) : t;
  const out: string[] = [];
  for (const s of rest.split(SENT_SPLIT_RE).map((y) => y.trim()).filter((y) => strip(y).length > 0)) {
    if (/^\[画像\]$/.test(strip(s))) continue;
    const r = roleOfSentence(s);
    if (out[out.length - 1] !== r) out.push(r);
  }
  return out;
}

const B = (v: boolean | null) => (v === null ? "無し" : v ? "有" : "無");
const BOOL_KEYS = ["name_head", "osewa", "nanitozo", "zenryoku", "shinchaku", "okini", "saidai", "emoji_smile", "emoji_relief", "emoji_bow", "bang", "breaks", "ask_back", "promise_check", "promise_contact", "promise_send", "room_no"] as const;
const CAT_KEYS = ["opener", "ack", "thanks", "close", "length"] as const;
const HONOR_KEYS = ["honor_itadaki", "honor_itashi", "honor_kudasai", "honor_deki", "honor_mitsumori"] as const;

/** 部品の値（数える時の文字） */
export function valueOf(s: StyleOf, key: string): string | null {
  if ((BOOL_KEYS as readonly string[]).includes(key)) return B((s as unknown as Record<string, boolean>)[key]);
  if ((CAT_KEYS as readonly string[]).includes(key)) return String((s as unknown as Record<string, string>)[key]);
  if ((HONOR_KEYS as readonly string[]).includes(key)) return (s as unknown as Record<string, string | null>)[key];
  if (key === "name_break") return s.name_break === null ? null : B(s.name_break);
  if (key === "order") return s.order || null;
  return null;
}

export const STYLE_KEYS: string[] = [...BOOL_KEYS, ...CAT_KEYS, ...HONOR_KEYS, "name_break", "order"];

export type TurnPair = {
  id: number; conv: string; scene: string | null; writer: Writer; verdict: string | null;
  staff: string; draft: string | null;
  missingActs?: string[]; extraActs?: string[]; factDiff?: boolean;
};

/** 竹内さんと下書きの違いの札（部品:竹内さん vs 下書き）。下書きが無い番は空 */
export function diffKeysOf(p: TurnPair): string[] {
  if (!p.draft || !p.draft.trim() || !p.staff.trim()) return [];
  const a = styleOf(p.staff), b = styleOf(p.draft);
  const out: string[] = [];
  for (const k of STYLE_KEYS) {
    const va = valueOf(a, k), vb = valueOf(b, k);
    if (k === "name_break" && (va === null || vb === null)) continue;
    if (HONOR_KEYS.includes(k as typeof HONOR_KEYS[number]) && (va === null || vb === null)) continue;
    if (k === "order") { if (va && vb && !sameSharedOrder(va, vb)) out.push(`order:${va} vs ${vb}`); continue; }
    if (k === "length") { const r = b.chars ? a.chars / b.chars : 1; if (r < 0.6 || r > 1.6) out.push(`length:${r < 0.6 ? "竹内さんが短い" : "竹内さんが長い"}`); continue; }
    if (va !== vb) out.push(`${k}:${va ?? "無し"} vs ${vb ?? "無し"}`);
  }
  const ra = new Set(rolesOf(p.staff)), rb = new Set(rolesOf(p.draft));
  for (const r of ra) if (!rb.has(r)) out.push(`role_miss:${r}`);
  for (const r of rb) if (!ra.has(r)) out.push(`role_extra:${r}`);
  for (const x of p.missingActs ?? []) out.push(`act_miss:${x}`);
  for (const x of p.extraActs ?? []) out.push(`act_extra:${x}`);
  if (p.factDiff) out.push("fact:違う");
  return out;
}

export type FeatureTally = {
  feature: string; ja: string;
  diffTurns: number;                       // 竹内さんと下書きが違った番
  byDir: Array<{ dir: string; n: number; ex: string[] }>;
  takeuchi: Array<{ v: string; n: number }>; takeuchiN: number;   // 竹内さんの全部の番での値の分かれ
  draft: Array<{ v: string; n: number }>; draftN: number;         // 下書きの値の分かれ
  byScene: Array<{ scene: string; n: number; top: string; share: number }>; // 竹内さんの場面ごとの多い値
  topShare: number;                        // 竹内さんの一番多い値の割合
};

const countMap = (xs: string[]) => { const m = new Map<string, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([v, n]) => ({ v, n })); };

export function tallyStyle(pairs: TurnPair[], opts: { exPer?: number } = {}): FeatureTally[] {
  const exPer = opts.exPer ?? 3;
  const tk = pairs.filter((p) => p.writer === "takeuchi" && p.staff.trim());
  const withDraft = tk.filter((p) => p.draft && p.draft.trim());
  const styles = new Map(tk.map((p) => [p.id, styleOf(p.staff)]));
  const dstyles = new Map(withDraft.map((p) => [p.id, styleOf(p.draft as string)]));
  const diffs = new Map(withDraft.map((p) => [p.id, diffKeysOf(p)]));
  const features = [...STYLE_KEYS, "role_miss", "role_extra", "act_miss", "act_extra", "fact"];
  const out: FeatureTally[] = [];
  for (const f of features) {
    const dirMap = new Map<string, { n: number; ex: string[] }>();
    let diffTurns = 0;
    for (const p of withDraft) {
      const ks = (diffs.get(p.id) ?? []).filter((k) => k.startsWith(`${f}:`));
      if (ks.length) diffTurns++;
      for (const k of ks) {
        const d = k.slice(f.length + 1);
        const cur = dirMap.get(d) ?? { n: 0, ex: [] };
        cur.n++; if (cur.ex.length < exPer) cur.ex.push(`#${p.id} ${p.conv.slice(0, 8)}`);
        dirMap.set(d, cur);
      }
    }
    const isStyle = STYLE_KEYS.includes(f);
    const tv = isStyle ? tk.map((p) => valueOf(styles.get(p.id) as StyleOf, f)).filter((v): v is string => v !== null) : [];
    const dv = isStyle ? withDraft.map((p) => valueOf(dstyles.get(p.id) as StyleOf, f)).filter((v): v is string => v !== null) : [];
    const takeuchi = countMap(f === "length" ? tk.map((p) => (styles.get(p.id) as StyleOf).length) : tv);
    const draft = countMap(f === "length" ? withDraft.map((p) => (dstyles.get(p.id) as StyleOf).length) : dv);
    const takeuchiN = takeuchi.reduce((a, b) => a + b.n, 0), draftN = draft.reduce((a, b) => a + b.n, 0);
    const scenes = new Map<string, string[]>();
    if (isStyle) for (const p of tk) { const v = valueOf(styles.get(p.id) as StyleOf, f); if (v === null) continue; const s = p.scene ?? "場面なし"; scenes.set(s, [...(scenes.get(s) ?? []), v]); }
    const byScene = [...scenes.entries()].filter(([, vs]) => vs.length >= 4).map(([scene, vs]) => { const c = countMap(vs); return { scene, n: vs.length, top: c[0].v, share: c[0].n / vs.length }; }).sort((a, b) => b.n - a.n);
    out.push({
      feature: f, ja: FEATURE_JA[f] ?? f, diffTurns,
      byDir: [...dirMap.entries()].map(([dir, v]) => ({ dir, n: v.n, ex: v.ex })).sort((a, b) => b.n - a.n),
      takeuchi, takeuchiN, draft, draftN, byScene,
      topShare: takeuchiN ? takeuchi[0].n / takeuchiN : 0,
    });
  }
  return out.sort((a, b) => b.diffTurns - a.diffTurns);
}

export type CandidateKind = "split" | "gap" | "content" | "small";
/** 問いの候補の種類: split＝竹内さん自身が割れている（多い方が 7割未満）・gap＝竹内さんは 7割以上で決まっているのに下書きが外れる・content＝中身の違い・small＝番が少ない */
export function candidateOf(t: FeatureTally, min = 5): CandidateKind {
  if (t.diffTurns < min) return "small";
  if (t.feature.startsWith("act_") || t.feature.startsWith("role_") || t.feature === "fact") return "content";
  return t.topShare < 0.7 ? "split" : "gap";
}

/** 例の要点（本文を出さない）: 札の向きを日本語に */
export function gistOf(feature: string, dir: string): string {
  const [st, dr] = dir.split(" vs ");
  if (feature === "length") return dir;
  if (feature === "order") return `竹内さん ${st}／下書き ${dr}`;
  if (feature.startsWith("role_")) return ROLE_JA[dir] ?? dir;
  if (feature.startsWith("act_") || feature === "fact") return dir;
  return `竹内さん ${st}／下書き ${dr ?? "無し"}`;
}

/** 場面ごとの竹内さんと下書きの役目の並び（多い順・本文なし） */
export function roleSeqByScene(pairs: TurnPair[], top = 3): Array<{ scene: string; n: number; takeuchi: Array<{ v: string; n: number }>; draft: Array<{ v: string; n: number }>; roleShare: Array<{ role: string; takeuchi: number; draft: number }> }> {
  const by = new Map<string, TurnPair[]>();
  for (const p of pairs) { if (p.writer !== "takeuchi" || !p.staff.trim()) continue; const k = p.scene ?? "場面なし"; by.set(k, [...(by.get(k) ?? []), p]); }
  return [...by.entries()].filter(([, ps]) => ps.length >= 4).map(([scene, ps]) => {
    const ts = ps.map((p) => rolesOf(p.staff)), ds = ps.filter((p) => p.draft && p.draft.trim()).map((p) => rolesOf(p.draft as string));
    const share = Object.keys(ROLE_JA).map((role) => ({ role, takeuchi: ts.filter((r) => r.includes(role)).length / (ts.length || 1), draft: ds.filter((r) => r.includes(role)).length / (ds.length || 1) }));
    return { scene, n: ps.length, takeuchi: countMap(ts.map((r) => r.join(">"))).slice(0, top), draft: countMap(ds.map((r) => r.join(">"))).slice(0, top), roleShare: share };
  }).sort((a, b) => b.n - a.n);
}
