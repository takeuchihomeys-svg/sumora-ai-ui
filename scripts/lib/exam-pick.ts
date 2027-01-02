// scripts/lib/exam-pick.ts — 試験のブレインの晩の選び: 外れを1番ずつ読み、off のスイッチのどれを on にすれば直るかを予想してから試験を選ぶ（純関数・LLM も DB もファイルも触らない）
//
// 2027-01-02 統括役（台帳 #2233・KB 56470b45・cb9a0410）。竹内さん 01/02「全部読もうと思ったら読み切られへん可能性もあるくない。それ絶対読まなあかんことと、あとは RAG を使って適切に最善の方法をする方がいい」
//   「絶対読むものもさ、プロンプトキャッシュにしたらさ、めっちゃ質良くなると思うね」「ラグも AIX メタや第二の竹内とか…と協力してやった方が絶対に良くて」「試験用のブレインをちゃんと使うっていうのがもう絶対」。
//   見つけた穴: 10/20・11/07 に RAG で重点を選ぶ試験のブレインを決めて部品も作ったのに、毎晩の道（係→scripts/exit-plan.ts）につながらず、12月の試験 265本のうち RAG で選んだ物は0本。
//   計画は前の晩の数だけで並べていて、今夜の候補 144本のうち 108本は手がかり（効く見込み）が無いまま名の順だった。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 順に行う手（外れを集める → 先頭＝絶対読む物を組む → 外れ1番ごとに RAG を足して聞く → 読みを照らして点にする → 控え）。1番の答えは分かれ道（off の1本で直る見込みがある／無い＝何を作るか）。
//        どちらも合流する: 前は出口の計画の並べ（applyPicks）、後ろは台帳の行（miss-cover.coverGapsOf の次の手）。翌朝の答え合わせ（exam-pick-score）が次の晩の先頭に戻る＝輪。
//   ② 前提: 入口＝外れの層の控え・晩ごとの main と全部 on の答え（miss-cover）・候補（前の計画の行）。出口＝控え exam-brain/pick-<晩>.json。例外＝控えが無い晩（計画は数の順で流す・見張りが赤）・
//        LLM が読めない番（failed に残す・次の晩にもう一度）・前の晩と何も変わっていない番（聞き直さず引き継ぐ）・昼（DeepSeek は夜だけ）。
//   ③ 入れ物: 守り（上限の額・守りの問題・親子・段上げの条件）は exit-plan の決まった計算のまま＝ここは「どれを先に・どの問題で」だけを決める。ブレインが選べるのは候補の名簿にある物だけ（無い名・無い根拠の id は捨てる）。
//   ④ 言い直し:「必ず読む物は先頭に全部・1晩同じ文で置いてキャッシュで安くたくさん読ませ、外れごとに近い決め・竹内さんの似た番・考え・AIX の境目・効きそうな部品を後ろに引き、直る見込みを先に書いてから流す」。
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { CoverState } from "./miss-cover";

export const PICK_DIR = "exam-brain";
export const pickFileOf = (cacheRoot: string, night: string): string => join(cacheRoot, PICK_DIR, `pick-${night}.json`);
/** 1番で選べるスイッチの数・点に入れる見込みの下・1晩に聞く番の上・同じ答えを引き継ぐ晩の数・数の順に残す割合（4本に1本） */
export const PICK_LIMITS = { perMiss: 3, minP: 0.05, maxAsk: 40, carryNights: 5, keepNumeric: 4, targets: 8, /** 並びを前に出す点の下（重さ3の番なら見込み 0.1・重さ1なら 0.3）。下の物は数の順のまま、予想した番だけ問題に入れる */ rankFloor: 0.3, /** これより低い見込みしか無い番は build を求める */ buildUnder: 0.3 } as const;
export type PickRefKind = "kb" | "thought" | "aix" | "turn" | "exam";
export type PickRef = { kind: PickRefKind; id: string };
export type PickOne = { sw: string; p: number; how: string };
export type MissPick = {
  id: string; turn: string | null; weight: number; state: CoverState; why: string; layer: string; think: string; picks: PickOne[]; refs: PickRef[]; build: { what: string; where: string } | null;
  /** 前の晩の答えを引き継いだ（聞いた晩） */ carried?: string; /** 引き継ぎの見分け（状態・升・正解の印） */ key?: string;
};
export type PickFile = {
  v: 1; night: string; at: string; /** 元にした main の組 */ basedOn: string; mode: "on" | "shadow"; head: { chars: number; hash: string; sections: Array<{ key: string; n: number; chars: number }> };
  misses: MissPick[]; failed: Array<{ id: string; why: string }>; rank: Array<{ sw: string; score: number; ids: string[] }>; usage: { calls: number; usd: number; hit: number };
};
export type PickMode = "on" | "shadow" | "off";
/** 止める: EXAM_PICK=off（選ばない＝計画は数の順・見張りが赤）・shadow（選んで控えるが並べには使わない） */
export function pickMode(env: Record<string, string | undefined>): PickMode {
  const v = String(env.EXAM_PICK ?? "").trim().toLowerCase();
  return /^(off|0|false|no)$/.test(v) ? "off" : v === "shadow" ? "shadow" : "on";
}

const clip = (s: string | null | undefined, n: number): string => { const t = String(s ?? "").replace(/\s*\r?\n\s*/g, " / ").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
export const sha12 = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 12);

// ─── 先頭＝絶対読む物（1晩の全部の問いで1字も変えない） ──────────────────────────
/** 絶対読む物の名簿（並びも決まり: 変わりにくい物から＝晩をまたいでもキャッシュに当たりやすい）。外すと構造の試験が落ちる */
export const HEAD_KEYS = ["rules", "p0", "thoughts", "aix_meta", "digest", "switches", "calib"] as const;
export type HeadKey = (typeof HEAD_KEYS)[number];
export const HEAD_JA: Record<HeadKey, string> = {
  rules: "あなたの仕事と答え方", p0: "竹内さんの一番上の決め（全部）", thoughts: "第2の竹内の考え（全部）", aix_meta: "AIX-META: ボタンとピッカーの意味・使う時・境目（全部）",
  digest: "今の決まりのまとめ", switches: "作ってあるがまだ本番で off のスイッチ（今夜の候補の全部と、これまでの試験の結果）", calib: "前の晩までのあなたの予想の当たり外れ",
};
/** 空では聞かない物（これが欠けた先頭で選ばせない） */
export const HEAD_MUST: readonly HeadKey[] = ["rules", "p0", "thoughts", "aix_meta", "switches"];

export const PICK_RULES = `あなたは「試験のブレイン」です。不動産会社スモラの LINE の AI が、お手本の竹内さんと違う一手を出した番を1つ読みます。
そして、作ってあるがまだ本番で off のスイッチのうち、どれを on にするとこの番が直るかを予想します。予想は翌朝、実際の試験の結果と照らして当たり外れを数えます。

【AI の動く順】材料を集める（会話・セーブデータ・AIX の記録・物件の資料・近い決めや手本を引く RAG）→ ブレインが1番を読んで一手を決める（返信か・どの AIX か・何を約束するか）→ 後ろの決まりが直す事がある（2段の約束・検討中の型・待ちの型・出してはいけない物）→ 書き手が文を書く → 最後の確かめが文を直す。スイッチはこのどこかの段を変える。
【言葉】返信＝AI の文で答える番。AIX＝スタッフだけが知る事（確認の結果・撮った写真・作った見積・決まった日程）をボタンで送る番。2段:◯＝まず約束の返信をして、後で AIX で果たす番（2段:check＝確かめる約束・2段:pickup＝探してお送りする約束・2段:estimate＝見積を作る約束）。2択＝AI が2つの道を並べて決め切れなかった番（正解が1つなら外れに数える）。
【順に考える】
1. 正解と AI の答えの差を1つに絞る（返信か AIX か／どの AIX か／約束の抜け／余計な約束／答えの中身）。
2. 差が生まれた段を決める:
   - 届いていない … 要る決め・事実が AI の材料に無かった
   - 読み違い … 材料はあったのに別の意味に取った
   - 決まりの上書き … AI の判断の言葉は正しいのに、後ろの決まりが別の一手に替えた（判断の言葉と最後の答えを比べる。ただし1番に2回呼ぶので、違う時は「2回目の読みが替えた」事もある）
   - 枝が無い … その場面の分かれ道が地図に無い
   - 書く文 … 一手は合っていて文だけが違う（約束を書き足した・書き落とした・事実の違い）
   - 数え方 … 意味は竹内さんと同じなのに、言葉の違いで外れに数えられている（この時 picks と build は書かない）
3. 竹内さんならどう考えるかを1行で書く（下の考えと決めを根拠に）。
4. 候補のスイッチの説明を読み、2 の段をじかに変える物だけを選ぶ（多くて3つ・無ければ選ばない）。「今夜は試せない」物でも、直るなら名を書く（止まっている訳を外す順が決まる）。
5. 見込み p（0〜1）は「この番が試験で当たりに変わる見込み」。付け方:
   - この番で印が立った・全部 on の晩に直った・説明がこの差をじかに変える … 0.5〜0.8
   - この番で印が立った・説明が近い … 0.2〜0.4
   - 説明だけが近い（この番に届くか分からない）… 0.05〜0.2
   - 全部 on でも外れ続けている番は、どの1本でも直りにくい … 0.1 まで。build を必ず書く
   題の言葉が似ているだけの物・関係の無い物は書かない。
6. 候補で直らない（一番の p が 0.3 より小さい）なら、何を作れば直るかを build に書く。その1番だけの指示を足すのでなく、同じ型の番が全部直る根（材料・読み・枝・決まりを外す・文の型）で書く。
【守る事】竹内さんの決めに反する直し方は書かない。分からない時は p を下げる（当てずっぽうの高い p は、試験のお金をむだにする）。根拠 refs は、この番の材料に出てくる id だけを書く。お客様の名前・電話・住所は書かない。
【答え】JSON だけを返す（前後に文を付けない）:
{"why":"外れた訳（60字まで）","layer":"届いていない|読み違い|決まりの上書き|枝が無い|書く文|数え方|正解が揺れる","think":"竹内さんならどう考えるか（80字まで）","picks":[{"sw":"スイッチの名","p":0.35,"how":"どの段がどう変わって直るか（60字まで）"}],"refs":[{"kind":"kb|thought|aix|turn|exam","id":"材料にある id"}],"build":{"what":"何を作れば直るか（100字まで）","where":"どの部品・どの段か（40字まで）"}}
build が要らない時は null。picks が無い時は []。`;

export type HeadInput = {
  p0: ReadonlyArray<{ id: string; title: string; insight: string }>;
  thoughts: ReadonlyArray<{ id: string; name: string; statement: string; when_yes?: string | null; when_no?: string | null; hit_n?: number | null; miss_n?: number | null }>;
  aix: ReadonlyArray<{ key: string; button: string | null; picker_label: string | null; meaning: string | null; when_use: string | null; boundary: string | null }>;
  /** 今の決まりのまとめ（長い版だけ。短い版は空） */ digest?: string;
  cards: readonly SwitchCard[]; calib?: readonly string[];
};
export type SwitchCard = { sw: string; ledgerId: number | null; desc: string; /** 長い説明（外れの後ろに引く時だけ） */ detail?: string; /** これまでの結果の1行 */ result: string; /** 今夜は試せない訳（無ければ今夜試せる） */ stop?: string | null };
/** 先頭の候補の1行（短い版）。今夜試せない物は短く（名・何をする物か・止まっている訳だけ） */
const cardLine = (x: SwitchCard): string => (x.stop ? `- ${x.sw}：${clip(x.desc, 110)}｜止まっている訳: ${clip(x.stop, 60)}` : `- ${x.sw}：${clip(x.desc, 230)}｜結果: ${clip(x.result, 90)}`);
const byId = <T,>(xs: readonly T[], k: (x: T) => string): T[] => [...xs].sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));

/** 「必ず読む物」の行（純関数・並びは id の順で固定＝プロンプトキャッシュが切れない）。試験のブレインと第2の竹内のブレインが同じ物を読む1か所（2027-01-02 竹内さん「第2の竹内にもブレインを…プロンプトキャッシュと RAG」） */
export const headLines = {
  p0: (rows: HeadInput["p0"]): string => byId(rows, (x) => x.id).map((x) => `- ${x.id.slice(0, 8)} ${clip(x.title, 200)}：${clip(x.insight, 420)}`).join("\n"),
  thoughts: (rows: HeadInput["thoughts"]): string => byId(rows, (x) => x.id).map((x) => `- ${x.id} ${x.name}：${clip(x.statement, 260)}${x.when_yes ? `（当てはまる時: ${clip(x.when_yes, 100)}）` : ""}${x.when_no ? `（当てはまらない時: ${clip(x.when_no, 100)}）` : ""}${(x.hit_n ?? 0) + (x.miss_n ?? 0) ? `［これまで 当たり${x.hit_n ?? 0}・外れ${x.miss_n ?? 0}］` : ""}`).join("\n"),
  aixMeta: (rows: HeadInput["aix"]): string => byId(rows, (x) => x.key).map((x) => `- ${x.key}（${x.button ?? ""}${x.picker_label ? `→${x.picker_label}` : ""}）${clip(x.meaning, 220)}｜使う時: ${clip(x.when_use, 160)}｜境目: ${clip(x.boundary, 260)}`).join("\n"),
};

/** 先頭を組む（純関数）。同じ材料なら1字も変わらない（並びは id の順・時刻を入れない）。欠けてはいけない物が空なら missing に出す＝呼ぶ側は聞かない */
export function buildHead(h: HeadInput): { text: string; hash: string; sections: Array<{ key: HeadKey; n: number; chars: number }>; missing: HeadKey[] } {
  const body: Record<HeadKey, { n: number; text: string }> = {
    rules: { n: 1, text: PICK_RULES },
    p0: { n: h.p0.length, text: headLines.p0(h.p0) },
    thoughts: { n: h.thoughts.length, text: headLines.thoughts(h.thoughts) },
    aix_meta: { n: h.aix.length, text: headLines.aixMeta(h.aix) },
    digest: { n: h.digest ? 1 : 0, text: h.digest ?? "" },
    switches: { n: h.cards.length, text: [`【今夜試せる】`, ...byId(h.cards.filter((x) => !x.stop), (x) => x.sw).map(cardLine), `【今夜は試せない（直るなら名を書く）】`, ...byId(h.cards.filter((x) => x.stop), (x) => x.sw).map(cardLine)].join("\n") },
    calib: { n: h.calib?.length ?? 0, text: (h.calib ?? []).map((x) => `- ${x}`).join("\n") || "- まだ無い（今夜が初めて。控えめに付ける）" },
  };
  const sections = HEAD_KEYS.map((key) => ({ key, n: body[key].n, chars: body[key].text.length }));
  const text = HEAD_KEYS.filter((k) => k !== "digest" || body.digest.text).map((k) => `■ ${HEAD_JA[k]}\n${body[k].text}`).join("\n\n");
  return { text, hash: sha12(text), sections, missing: HEAD_MUST.filter((k) => !body[k].n || !body[k].text.trim()) };
}

// ─── 後ろ＝外れ1番ごと（RAG） ──────────────────────────
export type PickProblem = { id: string; scene: string; customer: string; gold: string; accept: readonly string[]; mustNot?: readonly string[]; /** 正解の元の決め */ decisions?: readonly string[] };
/** first＝ブレインの判断の言葉・last＝決まりを通した後の一手と書いた文・code＝ブレインの道・judged＝毎晩の表の数え方の道（書いた文の約束まで見る） */
export type AiSide = { first: string; last: string; code: string; judged?: string; read?: string } | null;
export type TailInput = {
  problem: PickProblem; turn: string | null; state: string; cells: string; /** 外れの層の控えの字（本番の番だけ） */ layer?: string | null;
  ai: AiSide; /** 全部 on の時の答え */ onAi?: AiSide; /** この番で印が立ったスイッチ（候補だけ・ほかの問題で立った数の少ない順） */ fired: ReadonlyArray<{ sw: string; of: number }>;
  near: ReadonlyArray<{ card: SwitchCard; sim: number }>; kb: ReadonlyArray<{ id: string; title: string; insight: string; priority: number | null }>;
  st2?: { thoughts: ReadonlyArray<{ id: string; name: string; statement: string; sim: number }>; likeTurns: ReadonlyArray<{ ref: string; when: string; gist: string; did: string; after: string | null; sim: number }> } | null;
  aixKeys: readonly string[]; like: ReadonlyArray<{ id: string; scene: string; cells: string; accept: readonly string[] }>;
};
const aiLine = (a: AiSide): string => (a ? `最後の答え: ${clip(a.last, 420)}（ブレインの道 ${a.code}${a.judged && a.judged !== a.code ? `・文まで見た道 ${a.judged}` : ""}）／判断の言葉: ${clip(a.first, 240)}${a.read ? `／AI の読み: ${clip(a.read, 260)}` : ""}` : "記録なし");
/** 後ろを組む（純関数）。refs に書いてよい id の集まりも返す（ここに無い id は捨てる） */
export function buildTail(t: TailInput): { text: string; refs: Set<string> } {
  const refs = new Set<string>(), use = (kind: PickRefKind, id: string) => { refs.add(`${kind}:${id}`); return id; };
  const p = t.problem, L: string[] = [];
  L.push(`■ この番（${use("exam", p.id)}・場面 ${p.scene}${t.turn ? `・本番の番 ${t.turn}` : ""}）`, `お客様の文と直前のこちら: ${clip(p.customer, 700)}`, `竹内さん（お手本）の一手: ${p.accept.join("｜")}${p.mustNot?.length ? `（してはいけない: ${p.mustNot.join("｜")}）` : ""}`, `お手本の文: ${clip(p.gold, 420)}`);
  L.push(`今の状態: ${t.state}（${t.cells}）${t.layer ? `・外れの層: ${t.layer}` : ""}`, `今の本番の形の AI: ${aiLine(t.ai)}`);
  if (t.onAi) L.push(`候補を全部 on にした時の AI: ${aiLine(t.onAi)}`);
  if (p.decisions?.length) L.push(`この正解の元の決め: ${p.decisions.map((d) => use("kb", d.slice(0, 8))).join("・")}`);
  if (t.fired.length) L.push("", `■ この番で印が立ったスイッチ（全部 on の晩・かっこは印が立った問題の数＝少ないほどこの番に狙いが近い）`, t.fired.map((f) => `${f.sw}（${f.of}）`).join("・"));
  if (t.near.length) L.push("", "■ この番に効きそうなスイッチ（くわしく・印が立った珍しい物と、説明が近い物）", ...t.near.map((x) => `- ${x.card.sw}${x.card.stop ? `［今夜は試せない: ${clip(x.card.stop, 50)}］` : ""}：${clip(x.card.detail ?? x.card.desc, 520)}｜結果: ${clip(x.card.result, 120)}`));
  if (t.kb.length) L.push("", "■ この番に近い決めと知見", ...t.kb.map((k) => `- ${use("kb", k.id.slice(0, 8))}［P${k.priority ?? "?"}］${clip(k.title, 160)}：${clip(k.insight, 380)}`));
  if (t.st2?.likeTurns.length) L.push("", "■ 竹内さん本人の似た番", ...t.st2.likeTurns.map((x) => `- ${use("turn", x.ref)}（${x.when}）${clip(x.gist, 170)} → ${clip(x.did, 150)}${x.after ? `（その後: ${clip(x.after, 60)}）` : ""}`));
  if (t.st2?.thoughts.length) L.push("", "■ この番に近い第2の竹内の考え", ...t.st2.thoughts.map((x) => `- ${use("thought", x.id)} ${x.name}：${clip(x.statement, 200)}`));
  if (t.aixKeys.length) L.push("", `■ AIX-META の表で読む行: ${t.aixKeys.map((k) => use("aix", k)).join("・")}（先頭の表の意味・使う時・境目と、この番を照らす）`);
  if (t.like.length) L.push("", "■ 似た問題の今の状態（同じ型なら同じ直しで一緒に直る）", ...t.like.map((x) => `- ${use("exam", x.id)}（${x.scene}・正解 ${x.accept.join("｜")}）${x.cells}`));
  L.push("", "この1番について、上の順に考えて JSON だけを返してください。");
  return { text: L.join("\n"), refs };
}

// ─── 答えを読む ──────────────────────────
const num = (v: unknown): number => { const n = typeof v === "number" ? v : Number(v); return Number.isFinite(n) ? n : NaN; };
/** 答えの JSON を読む（純関数）。候補に無いスイッチ・材料に無い根拠は捨てる・p は 0〜1 に抑える。読めなければ null（呼ぶ側がもう1回だけ聞く） */
export function parsePick(text: string, o: { allowed: ReadonlySet<string>; refs: ReadonlySet<string>; stuck?: boolean }): Pick<MissPick, "why" | "layer" | "think" | "picks" | "refs" | "build"> | null {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(text.slice(a, b + 1)) as Record<string, unknown>; } catch { return null; }
  if (typeof j.why !== "string" || !j.why.trim()) return null;
  const seen = new Set<string>(), picks: PickOne[] = [];
  for (const x of Array.isArray(j.picks) ? (j.picks as Array<Record<string, unknown>>) : []) {
    const sw = String(x?.sw ?? "").trim(), p = num(x?.p);
    if (!o.allowed.has(sw) || seen.has(sw) || !(p > 0)) continue;
    seen.add(sw);
    // 全部 on でも直っていない番の高い見込みは信じない（全部 on の中にその1本も入っていた）
    picks.push({ sw, p: Math.round(Math.min(o.stuck ? 0.1 : 0.95, p) * 100) / 100, how: clip(String(x?.how ?? ""), 120) });
  }
  const refs: PickRef[] = [], rs = new Set<string>();
  for (const x of Array.isArray(j.refs) ? (j.refs as Array<Record<string, unknown>>) : []) {
    const kind = String(x?.kind ?? "").trim() as PickRefKind, id = String(x?.id ?? "").trim().replace(/^(kb|thought|aix|turn|exam):/, ""), k = `${kind}:${kind === "kb" ? id.slice(0, 8) : id}`;
    if (o.refs.has(k) && !rs.has(k)) { rs.add(k); refs.push({ kind, id: kind === "kb" ? id.slice(0, 8) : id }); }
  }
  const bd = j.build as Record<string, unknown> | null | undefined, what = clip(String(bd?.what ?? ""), 200);
  return { why: clip(j.why, 160), layer: clip(String(j.layer ?? ""), 20) || "分からない", think: clip(String(j.think ?? ""), 160), picks: picks.sort((x, y) => y.p - x.p).slice(0, PICK_LIMITS.perMiss), refs, build: what ? { what, where: clip(String(bd?.where ?? ""), 80) } : null };
}

// ─── 点と並べ ──────────────────────────
/** スイッチごとの点（純関数）: 重さ×見込みの足し算。竹内さん本人との一致の外れほど重い＝題の字でも件数だけでもない */
export function rankPicks(misses: readonly MissPick[]): PickFile["rank"] {
  const m = new Map<string, Array<{ id: string; v: number }>>();
  for (const x of misses) for (const p of x.picks) if (p.p >= PICK_LIMITS.minP) m.set(p.sw, [...(m.get(p.sw) ?? []), { id: x.id, v: x.weight * p.p }]);
  return [...m].map(([sw, xs]) => ({ sw, score: Math.round(xs.reduce((a, b) => a + b.v, 0) * 100) / 100, ids: xs.sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1)).map((x) => x.id) })).sort((a, b) => b.score - a.score || (a.sw < b.sw ? -1 : 1));
}
/** 前の晩と何も変わっていない番は聞き直さない（純関数）。変わったと見る物: 今の場所・今の本番の形の答えの道・正解・近い候補の顔ぶれ（新しく作った物が近くに来た時は聞き直す）。晩の升そのものは毎晩1つ増えるので入れない */
export const pickKeyOf = (x: { state: string; code: string; accept: readonly string[]; near: readonly string[] }): string => sha12([x.state, x.code, x.accept.join(","), [...x.near].sort().join(",")].join("｜"));
export function carryOf(prev: readonly PickFile[], id: string, key: string, allowed: ReadonlySet<string>): MissPick | null {
  for (const f of [...prev].sort((a, b) => b.night.localeCompare(a.night)).slice(0, PICK_LIMITS.carryNights)) {
    const m = f.misses.find((x) => x.id === id && x.key === key);
    // 候補から消えた（試した・on になった・やめた）物は外して引き継ぐ。1本も残らない番は聞き直す（作る案だけの番はそのまま）
    if (m) { const picks = m.picks.filter((p) => allowed.has(p.sw)); return m.picks.length && !picks.length ? null : { ...m, picks, carried: m.carried ?? f.night }; }
  }
  return null;
}

export type StackRow = { sw: string; ids: string[]; why: string };
/**
 * 計画の並べに当てる（純関数・exit-plan.ts が呼ぶ）。守りと上限は計画の側のまま:
 *   並び＝試験のブレインの点の順（点が rankFloor 以上の物）。4本に1本は今まで通り数の順から（ブレインの見落としを拾う）。点の低い物・付いていない物は後ろに数の順で残る。
 *   問題＝直ると予想した番を一番前に入れ（okTarget＝今夜の main で外れ・揺れない・まだ比べていない）、あふれた分は守り（keep）でない後ろの物から落とす（1本の問題の数は増やさない）。
 *   控えが無い・shadow の時は1字も変えない。
 */
export function applyPicks<T extends StackRow>(stack: readonly T[], pick: PickFile | null, o: { okTarget: (id: string, sw: string) => boolean; keep: (id: string) => boolean }): { stack: T[]; used: string[]; aimed: string[]; note: string } {
  if (!pick) return { stack: [...stack], used: [], aimed: [], note: "試験のブレインの控えが無い＝数の順" };
  if (pick.mode !== "on") return { stack: [...stack], used: [], aimed: [], note: `試験のブレイン（${pick.mode}）＝並べには使わない` };
  const rank = new Map(pick.rank.map((r) => [r.sw, r])), best = new Map<string, { id: string; p: number; how: string }>(), aimed: string[] = [];
  for (const m of pick.misses) for (const p of m.picks) if ((best.get(p.sw)?.p ?? -1) < p.p) best.set(p.sw, { id: m.id, p: p.p, how: p.how || m.why });
  const aim = (r: T): T => {
    const k = rank.get(r.sw);
    if (!k) return r;
    const head = k.ids.filter((id) => o.okTarget(id, r.sw)).slice(0, PICK_LIMITS.targets), rest = r.ids.filter((id) => !head.includes(id)), b = best.get(r.sw)!;
    let over = head.length + rest.length - Math.max(r.ids.length, head.length);
    const kept = [...rest].reverse().filter((id) => (over > 0 && !o.keep(id) ? (over--, false) : true)).reverse();
    if (head.length) aimed.push(r.sw);
    return { ...r, ids: [...head, ...kept], why: `試験のブレイン 点 ${k.score}（${b.id} が直る見込み ${b.p}: ${b.how}）｜${r.why}`.slice(0, 300) };
  };
  const front = (r: T) => (rank.get(r.sw)?.score ?? 0) >= PICK_LIMITS.rankFloor;
  const a = stack.filter(front).sort((x, y) => rank.get(y.sw)!.score - rank.get(x.sw)!.score || x.sw.localeCompare(y.sw)).map(aim), b = stack.filter((r) => !front(r)).map(aim), used = a.map((r) => r.sw), out: T[] = [];
  while (a.length || b.length) { const numeric = (out.length + 1) % PICK_LIMITS.keepNumeric === 0; out.push((numeric && b.length ? b.shift() : a.shift() ?? b.shift())!); }
  return { stack: out, used, aimed, note: `試験のブレインの控え（${pick.night}・読んだ外れ ${pick.misses.length}番）で並べた: 前に出した ${used.length}本・狙いの番を入れた ${aimed.length}本／候補 ${stack.length}本` };
}
/** 直ると読んだのに今夜は試せない物（純関数・点の順）＝止まっている訳を外す順。作る案（build）は外れの番ごと */
export const blockedPicksOf = (pick: PickFile, stopOf: (sw: string) => string | null | undefined): Array<{ sw: string; score: number; ids: string[]; stop: string }> => pick.rank.flatMap((r) => { const stop = stopOf(r.sw); return stop && r.score >= PICK_LIMITS.rankFloor ? [{ ...r, stop }] : []; });
export const buildsOf = (pick: PickFile): Array<{ id: string; turn: string | null; weight: number; what: string; where: string }> => pick.misses.filter((m) => m.build && !(m.picks[0]?.p >= PICK_LIMITS.buildUnder)).map((m) => ({ id: m.id, turn: m.turn, weight: m.weight, what: m.build!.what, where: m.build!.where })).sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1));

/** 聞く番を選ぶ（純関数）: 重い番から・直っている番と正解の揺れる番は聞かない・作ってある番（fixed_off）を先に */
const ASK_ORDER: readonly CoverState[] = ["fixed_off", "no_fix", "flaky", "need_on", "not_run"];
export function askOrderOf<T extends { id: string; weight: number; state: CoverState }>(xs: readonly T[], max: number = PICK_LIMITS.maxAsk): T[] {
  return xs.filter((x) => ASK_ORDER.includes(x.state)).sort((a, b) => b.weight - a.weight || ASK_ORDER.indexOf(a.state) - ASK_ORDER.indexOf(b.state) || (a.id < b.id ? -1 : 1)).slice(0, max);
}
/** 近さ（コサイン・長さの違う物は 0） */
/** 1番を聞く（考えあり high → 読めなければ low・どちらも読めなければ訳）。使った数は返事でなく「使った数の知らせ」から足す＝考えが上限まで伸びて本文が空の回も、払った分を額の上限に入れる
 *  （2027-01-02: callDeepSeek は本文が空だと null を返す＝前の形では払ったのに 0 と数え、晩の上限 $0.6 を越えても止まらなかった。作業員W1 が第2の竹内の口で見つけた穴と同じ形） */
export type PickUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number };
export type PickUse = { calls: number; usd: number; hit: number; miss: number; empty: number };
export async function askPick<T>(call: (effort: "high" | "low", onUsage: (u: PickUsage) => void) => Promise<string | null>, parse: (text: string) => T | null, o: { use: PickUse; maxUsd: number; endAt: number; usdOf: (u: PickUsage) => number; now?: () => number }): Promise<{ value: T } | { why: string }> {
  for (const effort of ["high", "low"] as const) {
    if (o.use.usd >= o.maxUsd) return { why: "額の上限" };
    if ((o.now ?? Date.now)() > o.endAt) return { why: "時間の上限" };
    const text = await call(effort, (u) => { o.use.calls++; o.use.hit += u.cache_read_input_tokens; o.use.miss += u.input_tokens; o.use.usd += o.usdOf(u); });
    if (!text) { o.use.empty++; continue; }
    const value = parse(text);
    if (value) return { value };
  }
  return { why: "答えが読めない（2回）" };
}
export function cosine(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): number {
  if (!a?.length || !b?.length || a.length !== b.length) return 0;
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}
/** DB の vector の字（"[0.1,…]"）を数の並びに */
export const vecOf = (v: unknown): number[] | null => { if (Array.isArray(v)) return v as number[]; if (typeof v !== "string") return null; try { const a = JSON.parse(v) as number[]; return Array.isArray(a) ? a : null; } catch { return null; } };
