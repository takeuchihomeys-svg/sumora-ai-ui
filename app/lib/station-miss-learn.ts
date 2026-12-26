// app/lib/station-miss-learn.ts — 拡張が押せなかった駅・直せなかった言葉を「根」で分け、学ぶ物を決める（純関数・LLM なし・2026-12-23 W2）
//
// 竹内さん（12/23・KB 1c8fe0f8）「駅とかを拡張ツール側が押せへんかったところってこっちに記憶されてるんかな。理解できてなかったところ。
//   もしそれあるんやったら、そこもちゃんと理解できるように、自己学習できる方法にしたい。」
//
// 記録はある（search_audit_causes の station_missing／route_missing／area_unresolved・12/23 で 162種・全部 open・閉じた行 0）。
// 学んでいなかった所（12/23 に本番の DB で確かめた）:
//   ① 原因の行を閉じる仕組みが無い（後で押せても open のまま＝数が「今の問題」に見えない）
//   ② 読み替えの表が拡張のコードの手書き（リアプロ 6組・ITANDI 2組）で、学んだ物を置く DB の場所が無い
//   ③ 学習の表 station_map に、否定の控え（source=unknown・106行）・町（town:〇〇）・誤字（typo:〇〇）・駅でない語（not_station）の行があり、
//      GET /api/station-map がそれを全部「学んだ駅」として配る。拡張の resolveStation は学んだ駅に完全一致した言葉を駅にするので、
//      「特に決めてません」「入居時期」「急ぎ」「ら1」や町の名前（柏里・本庄西・堀江）まで駅として押しに行き、押せずに STATION_MISSING になる
//      （12/08 に印を付けたが、印を読む所が拡張にもサーバーの配る口にも無かった＝決めたのに届いていない形）
//
// 根（MissRoot）— 直す場所が違うので、学ぶ物も違う:
//   reads_now    (a1) 表記違い。今の読み替え（JR の有無・ヶ/ケ・丁目の数字・別名）で読める＝直っているのに行が閉じていない
//   alias_needed (a2) 表記違い。サイトの札の字に読み替えが要る（学ぶ: サイトごとの読み替えの表）
//   line_master  (b1) 自分の駅の表（station_map／拡張の STATION_LINE_MAP）の路線が違う・空（公園東口・小路・東寝屋川）。読み替えでは直らない
//   route_open   (b2) 駅も路線も合っているのに、その路線の駅並びが開いていない／別の路線の並び／3分の予算で押し切れなかった（拡張の押し方）
//   not_place    (c)  そもそも場所でない言葉（「特に決めてません」「入居時期」「急ぎ」・文の切れ端・物件名）。サーバーの条件の読みで止める
//   place_word   (c2) 場所の言葉だが場所の表に無い（町・あだ名・略称・路線名・市区）。町の表（area-town-words）か読みの側で直す
//   off_area     (d)  サイトに無い駅・対象外の地域（名古屋・京都の駅など）。大阪の外（特徴 outsideOsaka）は竹内さんの決め 12/26（KB a56c86d6）で ignored＝外れに数えない・学ばない
//   our_typo     (e)  自分の表の誤字（鴨野→鴫野・香花園→香櫨園）。自分の表を直す
//   no_place     (f)  場所が1つも入っていない（area_unresolved:all）。押せた駅があるのに出た回は点検の読み違い
//
// 使う所: scripts/station-miss-learn.ts（既定は読むだけ・学ぶ物の案を出す／--apply-sure で確かな3つだけ当てる＝app/lib/station-learn-apply.ts）・
//   app/api/station-map（配る口の守り stationMapServable）・scripts/lib/improve-flow-bottlenecks.ts（点検の1行 station_learn_closing）

export type MissKind = "station_missing" | "route_missing" | "area_unresolved";
export type MissRoot =
  | "reads_now" | "alias_needed" | "line_master" | "route_open"
  | "not_place" | "place_word" | "off_area" | "our_typo" | "no_place";

export const MISS_ROOT_LABEL: Readonly<Record<MissRoot, string>> = {
  reads_now: "(a1) 表記違い・今の読み替えで読める（閉じ忘れ）",
  alias_needed: "(a2) 表記違い・サイトの札への読み替えが要る",
  line_master: "(b1) 自分の駅の表の路線が違う・空",
  route_open: "(b2) 路線の開き方・別の路線の駅並び・時間切れ",
  not_place: "(c) そもそも場所でない言葉",
  place_word: "(c2) 場所の言葉だが場所の表に無い（町・略称・路線名・市区）",
  off_area: "(d) サイトに無い駅・対象外の地域",
  our_typo: "(e) 自分の表の誤字",
  no_place: "(f) 場所が1つも入っていない",
};

/** 根ごとに直す所（学ぶ先） */
export const MISS_ROOT_FIX: Readonly<Record<MissRoot, string>> = {
  reads_now: "原因の行を閉じる（後で押せた回の版を fixed_in_version に）。押せた記録が無ければ note に「今の読み替えで読める・押せた記録待ち」",
  alias_needed: "サイトごとの読み替えの表（site_station_aliases・竹内さんの OK 待ちの新しい表）→ GET /api/station-map の aliases で拡張へ",
  line_master: "station_map の路線を直す（路線図 osaka-transit とサイトの画面の札が合う物だけ・確かな物は毎朝 --apply-sure が当てる KB b7a0c71e・迷う物は竹内さんへ）。拡張の組み込みの表が違う駅は頼み書き（カーソルへ）",
  route_open: "拡張の押し方（路線を開く順・予算）→ カーソルへの頼み書き。学ぶ物は無い（数えて見張る）",
  not_place: "サーバーの条件の読みで止める（unknown_tokens に not_place）・配る口で否定の控えを駅として配らない",
  place_word: "町の表（area-town-words の AREA_TOWN_STATIONS）か読みの側（路線名・略称）。どの駅にするかは竹内さんの決め（12/08 の町の決めの続き）",
  off_area: "status=ignored（対象外の地域）。大阪の外は竹内さんの決め 12/26（KB a56c86d6・問い 461b7e11）で外れに数えない・学ばない＝毎朝 --apply-sure が外す（三ノ宮・尼崎は内覧できるので外さない）",
  our_typo: "station_map の誤字の行を配らない（印 typo:〇〇）・正しい駅の行を確かめる",
  no_place: "押せた駅がある回は点検の読み違い（intended の写しの時点）。押せていない回は場所の言葉の根へ",
};

/**
 * 根ごとに、直す時に守る竹内さんの決め（設計知見の id 頭8字・指摘の帳面 owner_pointers の id）。
 *   出どころ: W1 が渡した指摘の帳面の検索・地図の分野の行（.claude/exam-cache/pointer-route-to-w2-1223.json・111行のうち駅・場所の言葉に触れる 27行）を
 *   12/23 に根の型と突き合わせた物（私の当て）。学ぶ物の案は、この決めと食い違わない物だけにする。帳面に無い根は空（決めが無い＝迷えば竹内さんへ）
 */
export const MISS_ROOT_DECISIONS: Readonly<Record<MissRoot, ReadonlyArray<{ kb: string; pointer: number; rule: string }>>> = {
  reads_now: [],
  alias_needed: [],
  line_master: [
    { kb: "a65ea80d", pointer: 578, rule: "路線の名前はリアプロの沿線一覧の実画面の字に揃える（南海電鉄南海本線）" },
    { kb: "74b495f6", pointer: 579, rule: "東海道・山陽新幹線は大阪府では新大阪だけ" },
  ],
  route_open: [
    { kb: "5e63195d", pointer: 610, rule: "「〇〇線（A〜B）」はその線の A から B まで全部（端も含む）・沿線を押したら駅まで選ぶ" },
    { kb: "385fe891", pointer: 254, rule: "同じ名前の駅は沿線ごとにすべて押す（十三 等）" },
  ],
  not_place: [
    { kb: "86b931a5", pointer: 408, rule: "一括では地域・駅が無いお客さん（入居時期などの非地名だけ）は飛ばして次へ" },
  ],
  place_word: [
    { kb: "99663293", pointer: 415, rule: "区が端の範囲は駅に直さず地域（区）で探す・駅か地域かを言葉から読み分ける" },
    { kb: "1af8f915", pointer: 414, rule: "「A と B の間」は両端を含む間の駅" },
    { kb: "5e63195d", pointer: 610, rule: "「御堂筋」は線の名前（駅として送らない）" },
  ],
  off_area: [],
  our_typo: [],
  no_place: [
    { kb: "8f9ced5b", pointer: 172, rule: "（P0）地域または駅を入れてから検索する（場所→条件→検索）" },
  ],
};

export type ParsedCause = { kind: MissKind | null; site: string; line: string | null; name: string };

/** cause_key（station_missing:itandi:JR京都線:東三国・area_unresolved:realpro:急ぎ）を分ける。路線名に「:」は来ない前提で、最後の段を名前にする */
export function parseCauseKey(key: string): ParsedCause {
  const parts = String(key ?? "").split(":");
  const k = parts[0];
  const kind: MissKind | null = k === "station_missing" || k === "route_missing" || k === "area_unresolved" ? k : null;
  const site = parts[1] ?? "";
  if (kind === "station_missing") {
    const line = parts.length >= 4 ? parts.slice(2, -1).join(":") : null;
    return { kind, site, line: line && line !== "-" ? line : null, name: parts[parts.length - 1] ?? "" };
  }
  return { kind, site, line: null, name: parts.slice(2).join(":") };
}

// ── 言葉の形 ───────────────────────────────────────────────────────────
// 場所でない言葉（本番で落ちた実物: 特に決めてません・入居時期・急ぎ・商店街・チカであれば問わない・Googleマップで示した地図の左側・
//   梅田まで電車でで行ける距離・本町から3以内・なんば自転車で・ら近い方・ら1・すい所・すい）。文の切れ端は「ら」「から」の後ろが切れた物が多い
const NOT_PLACE_RE = /(特に|決めて|決まって|未定|入居|時期|急ぎ|いつでも|どこでも|このまま|問わない|こだわらない|地図|Google|グーグル|マップ|商店街|近い方|距離|自転車|徒歩で|車で|タクシー|乗り?換え|行ける|出やすい|(に|へ)出$|以内|まで|電車|ぐらい|くらい|希望|おすすめ|オススメ|提案)/;
// 場所の言葉＋向き・あたり（難波より・本町辺り・御堂筋線沿い）。場所の言葉なので読みの側で直す（place_word）
export const PLACE_PHRASE_RE = /(寄り|より|辺り|あたり|周辺|付近|近辺|方面|エリア|沿い|沿線)$/;
/**
 * 対象の地域の外（本番で落ちた実物: 名古屋市天白区・守山区・名東区・長久手市・昭和区＝名古屋のお客様）。
 *   大阪の区と同じ名前（北区・西区・中区・港区・南区・東区）は入れない。神戸・京都は検索する事があるので入れない（迷う物として聞く）
 *   2026-12-26 W2（#1445・竹内さんの決め 12/26 KB a56c86d6・問い 461b7e11「はい、学ばない」）: 京都・神戸を含む大阪の外は station-learn-apply.outsideOsakaOf
 *     （会社の事実の府県の表 company-facts＋神戸・京都だけの区＋問いの駅）で読み、特徴 outsideOsaka で渡す。この表は今まで通り名古屋の区（outsideOsakaOf も使う）
 */
export const OUT_OF_AREA_RE = /(名古屋|愛知|長久手|東京|横浜|千種区|中村区|昭和区|瑞穂区|熱田区|中川区|守山区|名東区|天白区)/;
// 市区の名前（表に無い＝対象外の地域か表の抜け・どちらかは竹内さんの決め）
const ADMIN_RE = /(区|市|市内|市内も可|郡|府内|県内)$/;
// 「〇〇から近い方」が「から」の後ろで切れた物（本番の実物は「ら」で始まる: ら近い方・ら1・ら車で…）。ひらがなの地名（もず・なんば）は当てない
const FRAGMENT_RE = /^(ら|から)/;
// 物件名（建物の言い方）。言葉の中身は報告に出さない
const BUILDING_RE = /(メゾン|カシータ|ハイツ|マンション|レジデンス|コーポ|ハイム|ヴィラ|パレス|コート|ガーデン|アパート|荘$|ビル$)/;

/** そもそも場所でない言葉（文の切れ端・時期・急ぎ・物件名）。場所の言葉を含んでいても、文の形なら場所でない */
export function isNotPlaceWord(raw: string): boolean {
  const s = String(raw ?? "").normalize("NFKC").trim();
  if (!s) return true;
  if (PLACE_NICKNAMES.has(s)) return false;
  if (BUILDING_RE.test(s)) return true;
  if (NOT_PLACE_RE.test(s)) return true;
  if (FRAGMENT_RE.test(s) && s.length <= 24) return true;
  // ひらがなだけの2字以下（すい・もず は略称の事もあるので3字目の有無で分ける: すい＝切れ端・もず＝略称は place_word 側で拾う）
  if (/^[ぁ-ん]{1,2}$/.test(s) && !PLACE_NICKNAMES.has(s)) return true;
  // 数字だけ・記号まじりの切れ端（ら1）
  if (/^[ぁ-んa-zA-Z]?\d+$/.test(s)) return true;
  // 「所」で終わるひらがな＋漢字の崩れ（すい所）
  if (/^[ぁ-ん]+所$/.test(s)) return true;
  return false;
}

/** 路線の名前（〜線・〜線沿い・〜線の・会社名＋線）。ITANDI の古い読みは路線名を場所に直せなかった */
export function isLineWord(raw: string): boolean {
  const s = String(raw ?? "").normalize("NFKC").trim();
  return /(線|線沿い|線沿線|線の|ライン)$/.test(s) || /^(大阪メトロ|地下鉄|JR|阪急|阪神|京阪|近鉄|南海).*線/.test(s);
}

/** あだ名・略称（場所の言葉だが表に無い・読み替えで直す側）。ミナミ・キタ・谷町・谷九・天六・もず */
export const PLACE_NICKNAMES: ReadonlySet<string> = new Set(["ミナミ", "みなみ", "キタ", "きた", "谷町", "谷九", "谷六", "谷四", "天六", "もず", "本町辺り", "本町通", "堺筋", "御堂筋"]);

// ── 路線の名前の言い換え（路線図 osaka-transit とリアプロの名前） ────────────────
//   路線図は JR を愛称で持つ（JR神戸線・JR京都線・JR宝塚線）。リアプロは正式名（東海道本線・福知山線）
export const LINE_EQUIV: Readonly<Record<string, string>> = {
  "JR神戸線": "東海道本線", "JR京都線": "東海道本線", "JR宝塚線": "福知山線", "JRゆめ咲線": "桜島線", "JR学研都市線": "片町線",
  "大和路線": "関西本線", "JR大和路線": "関西本線",
};
const eqLine = (l: string) => LINE_EQUIV[l] ?? l;

/** 路線がその並びに入っているか（JR の愛称は正式名に寄せて比べる） */
export const lineIn = (line: string, lines: readonly string[]) => lines.map(eqLine).includes(eqLine(line));

/** 自分の表の路線と路線図の路線が1本も重ならない（空も含む）。路線図に無い駅（graph 空）は判断しない＝false */
export function linesDisjoint(our: readonly string[], graph: readonly string[]): boolean {
  if (!graph.length) return false;
  if (!our.length) return true;
  const g = new Set(graph.map(eqLine));
  return !our.some((l) => g.has(eqLine(l)));
}

/** 同じ長さで1字だけ違う（鴨野⇔鴫野・香花園⇔香櫨園・祟禅寺⇔崇禅寺）＝字の打ち間違いの形。略称（天六）・ひらがな（あびこ）は当たらない */
export function oneCharSwap(a: string, b: string): boolean {
  if (!a || !b || a === b || a.length !== b.length || a.length < 2) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 1) return false;
  return d === 1;
}

/** 旧字・異体字の組（同じ字の別の形＝誤字にしない・四條畷⇔四条畷 など） */
export const ITAIJI_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["條", "条"], ["﨑", "崎"], ["嵜", "崎"], ["髙", "高"], ["櫻", "桜"], ["龍", "竜"], ["澤", "沢"], ["濱", "浜"], ["邊", "辺"], ["邉", "辺"], ["齋", "斎"], ["齊", "斉"],
  ["舘", "館"], ["冨", "富"], ["嶋", "島"], ["嶌", "島"], ["檜", "桧"], ["關", "関"], ["國", "国"], ["寶", "宝"], ["德", "徳"], ["惠", "恵"], ["廣", "広"], ["曾", "曽"],
  ["塚", "塚"], ["埜", "野"], ["峯", "峰"], ["渕", "淵"], ["籠", "篭"], ["槇", "槙"], ["藪", "薮"], ["蘆", "芦"], ["淺", "浅"], ["瀧", "滝"], ["眞", "真"], ["靜", "静"],
  ["圓", "円"], ["萬", "万"], ["鐵", "鉄"], ["驛", "駅"], ["彌", "弥"], ["與", "与"], ["應", "応"], ["澁", "渋"], ["縣", "県"], ["莊", "荘"], ["藏", "蔵"], ["豐", "豊"],
];
const HAN_RE = /^\p{Script=Han}$/u;
/**
 * 2026-12-26 W2（#1445）: 誤字の形＝1字違いで、違う字が両方とも漢字・旧字や異体字の組でない（鴨野⇔鴫野・香花園⇔香櫨園・祟禅寺⇔崇禅寺）。
 *   12/26 の dry で別名の表の 中埠頭→中ふ頭（漢字⇔かな）・八戸の里→八戸ノ里（の⇔ノ）が oneCharSwap だけでは誤字に見えた＝言い方の違いは誤字にしない
 */
export function kanjiTypoSwap(a: string, b: string): boolean {
  if (!oneCharSwap(a, b)) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  const x = a[i], y = b[i];
  if (!HAN_RE.test(x) || !HAN_RE.test(y)) return false;
  return !ITAIJI_PAIRS.some(([p, q]) => (p === x && q === y) || (p === y && q === x));
}

// ── 根を決める ──────────────────────────────────────────────────────────
/** 1つの原因の行について、台本（scripts/station-miss-learn.ts）が集めた事実 */
export type MissFeatures = {
  kind: MissKind;
  site: string;
  name: string;
  /** ITANDI の station_missing の、押そうとした路線（リアプロは無い） */
  line: string | null;
  /** 路線図（osaka-transit isKnownStation）にある本当の駅 */
  isStation: boolean;
  /** 路線図の正式名（normStation） */
  canonical: string;
  /** 自分の表（station_map の配る行・無ければ拡張の STATION_LINE_MAP）の路線 */
  ourLines: string[];
  /** 路線図の路線 */
  graphLines: string[];
  /** 町・あだ名の表（area-town-words・NEIGHBORHOOD_WARD_MAP）にある */
  townWord: boolean;
  /** 今の読み替え（サイトの stationKey・別名・JR の有無）で、名前と違う字の駅に当たる＝表記違いは今は直っている */
  readsNow: boolean;
  /** readsNow のうち字の形の違い（JR の有無・ヶ/ケ・丁目の数字・全角）。別名の表だけで当たる物より確か */
  notation?: boolean;
  /** area_unresolved: 今の拡張の決まった表（学んだ表なし）で場所に直せる */
  resolvesNow?: boolean;
  /** route_missing: 今の拡張の表はこの路線名をもう出さない（古い名前） */
  lineNameGone?: boolean;
  /** 自分の表（station_map）にこの名前の誤字の印（typo:〇〇）がある、または路線図が別の名前に直す誤字 */
  typo: boolean;
  /** 対象の地域の外（名古屋・京都など・市区の表に無い市区） */
  outOfArea: boolean;
  /**
   * 2026-12-26 W2（#1445・竹内さんの決め 12/26 KB a56c86d6・問い 461b7e11）: 大阪の外と読んだ理由（station-learn-apply.outsideOsakaOf・読めなければ無し）。
   *   ある時は根 off_area・確か（毎朝 --apply-sure が ignored にする）。三ノ宮・尼崎・路線の名前・向きの言葉は読む側で外す
   */
  outsideOsaka?: string;
  /** 読みの側の別名の表（osaka-geo ALIASES・リアプロの STATION_NAME_ALIASES）にある言い方（恵比須町・天六・阪神尼崎） */
  readingAlias?: boolean;
  /** 区の名前の略（生野→大阪市生野区）。拡張の市区の表に「大阪市〇〇区」がある */
  wardShort?: boolean;
  /** 同じ駅の別の字（osaka-geo の別名の表を逆に引いた物・あびこ⇔我孫子）。サイトの札がそちらの字の事がある */
  altNames?: string[];
  /** 同じサイト・同じ路線（リアプロは路線なし）・同じ時刻に押せなかった駅の数。3つ以上は「その路線の駅並びが開いていない」 */
  batchMiss?: number;
  /** 画面の駅並びの見本（sample）が、この駅の路線と別の路線の駅だった（ラベル780個が関ケ原・柏原） */
  otherListShown?: boolean;
  /**
   * 2026-12-26 W2（#1445）: 拡張の組み込みの表（resolution-core STATION_LINE_MAP）の路線。拡張の路線の引き方は「area_plan → 組み込みの表 → 学んだ表」
   *   （_stationLines・site は渡されない）なので、ここが路線図と重ならない駅は DB（ourLines）が合っていても area_plan の無い回に違う路線を開く
   */
  codeLines?: string[];
};

export type MissVerdict = { root: MissRoot; why: string; sure: boolean };

/** 根を決める（上から順に当てる・迷う物は sure=false＝竹内さんに聞く候補） */
export function rootOf(f: MissFeatures): MissVerdict {
  const name = String(f.name ?? "").trim();
  if (f.kind === "area_unresolved" && name === "all") return { root: "no_place", why: "場所の条件が1つも入っていない回", sure: true };
  if (isNotPlaceWord(name)) return { root: "not_place", why: "場所でない言葉（時期・急ぎ・文の切れ端・物件名）", sure: true };
  if (f.kind === "route_missing") {
    if (f.lineNameGone) return { root: "reads_now", why: "今の表はこの路線名をもう出さない（古い名前の行）", sure: true };
    return { root: "route_open", why: "今も出す路線名がサイトの一覧に無かった（開き方か札の字・ITANDI）", sure: false };
  }
  if (PLACE_NICKNAMES.has(name)) {
    // 今の表で直せても、どの駅に直すかは推測の事がある（谷町→谷町四丁目）ので迷う物にする
    if (f.kind === "area_unresolved" && f.resolvesNow) return { root: "reads_now", why: "あだ名・略称を今の決まった表で直せる（どの駅に直すかは推測の事がある）", sure: false };
    return { root: "place_word", why: "あだ名・略称", sure: true };
  }
  if (f.typo) return { root: "our_typo", why: `自分の表の誤字（正しくは ${f.canonical || "?"}）`, sure: true };
  if (isLineWord(name)) return { root: "place_word", why: "路線の名前（読みの側で路線に直す）", sure: true };
  // 2026-12-26 W2（#1445・竹内さんの決め KB a56c86d6）: 大阪の外の駅・区は外れに数えない・学ばない（路線の名前は上で place_word のまま）
  if (f.outsideOsaka) return { root: "off_area", why: `大阪の外（${f.outsideOsaka}・竹内さんの決め 12/26 KB a56c86d6）`, sure: true };
  if (f.townWord) return { root: "place_word", why: "町の名前（駅ではない・近くの駅か所在地に）", sure: true };
  if (f.wardShort) return { root: f.kind === "area_unresolved" && f.resolvesNow ? "reads_now" : "place_word", why: "区の名前の略", sure: true };
  if (!f.isStation && PLACE_PHRASE_RE.test(name)) return { root: "place_word", why: "場所の言葉＋向き・あたり（読みの側で直す）", sure: true };
  if (!f.isStation && ADMIN_RE.test(name)) {
    if (f.outOfArea) return { root: "off_area", why: "対象の地域の外の市区", sure: true };
    if (f.kind === "area_unresolved" && f.resolvesNow) return { root: "reads_now", why: "今の決まった表で市区に直せる", sure: true };
    return { root: f.outOfArea ? "off_area" : "place_word", why: f.outOfArea ? "対象の地域の外の市区" : "市区の名前が表に無い（対象外の地域か表の抜け）", sure: !!f.outOfArea };
  }
  if (!f.isStation) {
    if (f.outOfArea) return { root: "off_area", why: "対象の地域の外", sure: true };
    if (f.kind === "area_unresolved" && f.resolvesNow) return { root: "reads_now", why: "今の決まった表で場所に直せる", sure: true };
    if (f.readingAlias) return { root: f.kind === "area_unresolved" ? "alias_needed" : "reads_now", why: "駅の別の言い方（読みの側の別名の表にある）", sure: true };
    // 駅らしい字（〜駅・路線図に無い）は対象外の駅の事が多い・町かもしれないので迷う
    return { root: "off_area", why: "路線図に無い名前（対象外の駅か、表に無い町）", sure: false };
  }
  // ここから本当の駅
  if (f.kind === "area_unresolved") {
    if (f.resolvesNow) return { root: "reads_now", why: "今の決まった表で駅に直せる", sure: true };
    if (!f.ourLines.length) return { root: "line_master", why: "駅だが自分の表に路線が無い（場所に直せない）", sure: true };
    return { root: "alias_needed", why: "駅だが言い方（数字・会社名の前置き）を読めなかった（読みの側の読み替え）", sure: !!f.readingAlias };
  }
  // 2026-12-26 W2（#1445・12/26 に本番の表とコードで確かめた）: 拡張は組み込みの表を学んだ表より先に見る。組み込みの表が路線図と重ならない駅は、
  //   DB を直しても（12/23 の line_stations:1223）area_plan の無い回は違う路線の駅並びを開く＝「開き方」でなく自分の表の路線の根（直す所は拡張の表＝カーソルへ）。
  //   路線図の正式名がこの字のままの駅だけ（能勢電平野は normStation で平野に寄る＝路線図の読みが確かでない）
  if (f.codeLines && f.codeLines.length && f.canonical === name && linesDisjoint(f.codeLines, f.graphLines)) {
    return { root: "line_master", why: `拡張の組み込みの表の路線（${f.codeLines.join("・")}）が路線図（${f.graphLines.join("・")}）と重ならない（拡張は組み込みの表を学んだ表より先に見る）`, sure: true };
  }
  if (f.line) {
    // ITANDI は押そうとした路線が分かる。今の自分の表の路線に無く、今の表が路線図と合っている＝古い版の選び方（今は直っている）
    const ourOk = f.ourLines.length > 0 && !linesDisjoint(f.ourLines, f.graphLines);
    if (!lineIn(f.line, f.ourLines) && ourOk) {
      return { root: "reads_now", why: `押そうとした路線「${f.line}」は違ったが、今の表の路線は合っている（古い版の選び方）`, sure: true };
    }
    if (!lineIn(f.line, f.ourLines) && f.graphLines.length && !lineIn(f.line, f.graphLines)) {
      return { root: "line_master", why: `押そうとした路線「${f.line}」にこの駅は無い（自分の表の路線が違う）`, sure: true };
    }
  }
  if (linesDisjoint(f.ourLines, f.graphLines)) {
    return { root: "line_master", why: f.ourLines.length ? `自分の表の路線（${f.ourLines.join("・")}）と路線図（${f.graphLines.join("・")}）が重ならない` : "自分の表に路線が無い", sure: true };
  }
  if (f.notation) return { root: "reads_now", why: "今の読み替えで読める（JR の有無・ヶ/ケ・丁目の数字）", sure: true };
  // 同じ回に3駅以上まとめて押せなかった＝その路線の駅並びが開いていない（字の形が同じ駅は読み替えの根ではない）
  if ((f.batchMiss ?? 0) >= 3) return { root: "route_open", why: `同じ回に${f.batchMiss}駅まとめて押せなかった（その路線の駅並びが開いていない・時間切れ）`, sure: true };
  if (f.readsNow) return { root: "reads_now", why: "今の読み替えで読める（別名の表）", sure: true };
  if (f.altNames && f.altNames.length) return { root: "alias_needed", why: `同じ駅の別の字（${f.altNames.slice(0, 3).join("・")}）がサイトの札の事がある`, sure: false };
  if (f.otherListShown) return { root: "route_open", why: "画面の駅並びが別の路線だった（路線を開いていない）", sure: true };
  return { root: "route_open", why: "駅も路線も合っているのに押せなかった（開き方・予算・札の字は要確認）", sure: false };
}

// ── 配る口の守り（GET /api/station-map） ─────────────────────────────────
/**
 * station_map の行を「学んだ駅」として拡張に配ってよいか。
 *   否定の控え（unknown）・町（town:）・誤字（typo:）・駅でない語（not_station）は配らない（12/08 の印・station-map-fill-1208 の skipSource と同じ）。
 *   配ると拡張の resolveStation が完全一致で駅にして押しに行く（12/23 に本番の表で確かめた: 特に決めてません・入居時期・急ぎ・ら1・柏里）
 */
export function stationMapServable(row: { source?: string | null }): boolean {
  const s = String(row?.source ?? "");
  if (s === "unknown" || s === "not_station") return false;
  if (s.startsWith("town:") || s.startsWith("typo:")) return false;
  return true;
}

/**
 * GET /api/station-map が配る行（スイッチ STATION_MAP_SERVE_STATIONS_ONLY・既定 off＝今まで通り全部）。
 *   on の時だけ配らない行を外し、外した数を held_back に出す（拡張は知らない鍵を読まない＝後ろ向きに合う）。
 *   外す行はコードの駅の表（popup-maps / resolution-core の STATION_LINE_MAP 657駅）に1つも無い（12/23 に本番の 113行で確かめた）
 *   → popup の seedMapsIfEmpty が「DB に無い駅」として書き直しに行く事は無い。
 *   否定の控えの7日（resolve-search-conditions）はサーバーが表を直接読むので変わらない（拡張がその語を API に聞き直すだけ）
 */
export function stationMapRowsToServe<T extends { source?: string | null }>(rows: T[], on: boolean): { stations: T[]; held_back?: number } {
  if (!on) return { stations: rows };
  const stations = rows.filter(stationMapServable);
  return { stations, held_back: rows.length - stations.length };
}

// ── 後で押せたら閉じる ───────────────────────────────────────────────────
export type CauseLite = { cause_key: string; site?: string | null; count_total?: number | null; count_7d?: number | null; first_seen?: string | null; last_seen?: string | null; status?: string | null };
export type LaterPress = { at: string; site: string; ext_version: string | null; run_id: string; pressed: string[] };

/** 版の大小（2.8.380 > 2.8.99・数字の段ごと） */
export function versionCmp(a: string | null | undefined, b: string | null | undefined): number {
  const pa = String(a ?? "").split(".").map((x) => Number(x) || 0), pb = String(b ?? "").split(".").map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d; }
  return 0;
}

/**
 * 原因の行（station_missing）の駅が、最後に出た後に同じサイトで押せた回があれば閉じる案を返す。
 *   keyOf はサイトの駅の鍵（リアプロ stationKey・ITANDI stationKeyIt）。altsOf は今の読み替え（同じ駅の別の字）
 *   押せた回が無い時は null（行は開けたまま）
 */
export function closeByLaterPress(
  cause: CauseLite, presses: readonly LaterPress[], keyOf: (n: string) => string, altsOf: (n: string) => string[] = () => [],
): { cause_key: string; fixed_in_version: string | null; run_id: string; at: string } | null {
  const p = parseCauseKey(cause.cause_key);
  if (p.kind !== "station_missing" || cause.status === "fixed" || cause.status === "ignored") return null;
  const want = new Set([keyOf(p.name), ...altsOf(p.name).map(keyOf)].filter(Boolean));
  const since = cause.last_seen ? Date.parse(cause.last_seen) : 0;
  const hits = presses
    .filter((r) => r.site === p.site && Date.parse(r.at) > since && r.pressed.some((s) => want.has(keyOf(s))))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!hits.length) return null;
  const h = hits[0];
  return { cause_key: cause.cause_key, fixed_in_version: h.ext_version, run_id: h.run_id, at: h.at };
}

// ── 読み替えの候補（サイトの画面の札から） ──────────────────────────────────
function lev1(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

/**
 * 押せなかった名前に近い、サイトの札の字（JR の有無・含む・1字違い）。
 *   canon（路線図の正式名）が同じ札が1つだけなら sure（そのまま学んでよい）。2つ以上・正式名が違う物しか無ければ迷う（竹内さんへ）
 */
export function aliasCandidatesOf(name: string, labels: readonly string[], keyOf: (n: string) => string, canon: (n: string) => string): { candidates: string[]; sure: string | null } {
  const k = keyOf(name), kj = k.replace(/^JR/, "");
  const seen = new Set<string>();
  const candidates = labels.filter((l) => {
    const lk = keyOf(l), lj = lk.replace(/^JR/, "");
    if (!lk || lk === k || seen.has(lk)) return false;
    const near = lj === kj || (kj.length >= 2 && lj.length >= 2 && (lj.includes(kj) || kj.includes(lj))) || lev1(lj, kj);
    if (near) seen.add(lk);
    return near;
  });
  const c0 = canon(name);
  const same = candidates.filter((l) => c0 && canon(l) === c0);
  return { candidates: candidates.slice(0, 6), sure: same.length === 1 ? same[0] : null };
}

// ── まとめ ─────────────────────────────────────────────────────────────
export type ClassifiedCause = CauseLite & { parsed: ParsedCause; verdict: MissVerdict };
export type RootRow = { root: MissRoot; site: string; kinds: number; times: number; times7d: number; unsure: number; examples: string[] };

/** 根×サイトの数（種類・回数・7日の回数・迷う数・見本の名前）。並びは回数の多い順 */
export function summarizeRoots(rows: readonly ClassifiedCause[], exampleN = 5): RootRow[] {
  const m = new Map<string, RootRow>();
  for (const r of rows) {
    const key = `${r.verdict.root}|${r.parsed.site}`;
    const cur = m.get(key) ?? { root: r.verdict.root, site: r.parsed.site, kinds: 0, times: 0, times7d: 0, unsure: 0, examples: [] };
    cur.kinds++; cur.times += Number(r.count_total ?? 0); cur.times7d += Number(r.count_7d ?? 0);
    if (!r.verdict.sure) cur.unsure++;
    if (cur.examples.length < exampleN) cur.examples.push(r.parsed.name);
    m.set(key, cur);
  }
  return [...m.values()].sort((a, b) => b.times - a.times || b.kinds - a.kinds);
}
