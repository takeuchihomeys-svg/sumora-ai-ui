// scripts/lib/second-takeuchi-thoughts.ts — 第2の竹内 ②考え（takeuchi_thoughts）の最初の種（純関数・DB なし・LLM なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea「第2の竹内」・6241d4b1「表は4つ」・台帳 #1613／#1624）:
//   軸9本と原則10本は scripts/lib/takeuchi-model.ts（#1600 の表）の写し。足した11本（書き方4・順番7）は竹内さんの決め（P1）から（12/24 に7本・12/25 #1667 に順番3本・12/26 #1763 に順番1本）。
//   根拠＝①記録（takeuchi_records）の id。竹内さんの決めの記録（kb:<uuid>）と答えの記録（oq:<uuid>）だけ（表の CHECK＝根拠の記録が1つも無い考えは入れない）。
//   全部 hypothesis（仮説）。confirmed にするのは統括役の採点・竹内さんの答えの後（ここでは付けない）。一度入った考えは書き換えない（台本は ignoreDuplicates）
//   id の形は ST2_THOUGHT_ID_RE（ax|pr|or|em|st ＋英小文字）＝試験の問題の thoughts 欄と同じ形（W2 に渡した形）
import { AXES, PRINCIPLES } from "./takeuchi-model";
import { ST2_THOUGHT_ID_RE } from "../../app/lib/second-takeuchi-records";

export type ThoughtKind = "axis" | "principle" | "order" | "emphasis" | "style";
export type ThoughtSeed = {
  id: string; kind: ThoughtKind; name: string; statement: string; when_yes: string | null; when_no: string | null;
  axis_values: Record<string, unknown> | null; rank: number | null; scenes: string[];
  /** 根拠の決め（設計知見の id の先頭8字）と竹内さんへの問い（owner_questions の id の先頭8字） */
  kb8: string[]; q8: string[];
  /** 読む所（無ければ ST2_THOUGHT_READERS＝お客様の番の4つ）。仕事の進め方の考えは ST2_WORK_READERS */
  readers?: readonly string[];
};
/** 読む所（問いの予想・毎朝の自己改善・試験・報告） */
export const ST2_THOUGHT_READERS: readonly string[] = ["question", "self_improve", "exam", "report"];
export const ST2_THOUGHT_CREATED_BY = "second-takeuchi-import --thoughts";

// 2026-12-26 統括役（台帳 #1827・柱7・竹内さん 12/26 11時「設計知見と第二の竹内協力してさ、指示とかあったらそこ最善の方法を考えて俺に言ってもらったら一番いい」・KB f0245bdf）:
//   上の29本は全部「お客様の番の考え」（返信か AIX か・書き方・順番）。竹内さんが仕事を頼む時の考え方（根本から・土台から細かく・全部の記録で・つなぐ）の入れ物が無かった。
//   同じ表（takeuchi_thoughts）に場面 work・読む所 ST2_WORK_READERS で入れる（DDL なし・種類は emphasis＝重み・id は em:）。
//   ★ お客様の番を読む所（試験の種 thought-problem-seeds・試験の考え thought-problems-exam・作戦の表 strategy-kb-link）は work を読まない
//     （読むと、働き方の決めからお客様の試験の問題の種ができ、作戦の表に「結ばない考え」の穴が出る）。表から読む時は .not("scenes", "cs", ST2_NOT_WORK_CS) を付ける
//     （試験 second-takeuchi-thoughts.test が、表を読む台本の全部に「絞りがあるか・全部を読んでよい所か」を見張る）。
//   seedThoughts() は今まで通りお客様の番の29本だけ（試験・作戦の表の写しが読む）。仕事の進め方は workThoughts()。取り込み（second-takeuchi-import --thoughts）が両方を入れる。
//   （12/26 #1763 作業員W1: お客様の番は30本・仕事の進め方は15本になった）
//   rank＝根拠の決めの段（P0 を1つでも持てば 0・P1 だけなら 1）＝ぶつかったら小さい方が先。言い回しは私の要約・正本は kb8 の決め（竹内さんの言葉は決めの context）
/** 仕事の進め方の考えの場面（お客様の場面の名前と重ならない） */
export const ST2_WORK_SCENE = "work";
/** 仕事の進め方の考えを読む所（統括役が竹内さんの指示を受けた時・竹内さんへの問いの予想・報告）。試験と毎朝の自己改善（お客様の番）は読まない */
export const ST2_WORK_READERS: readonly string[] = ["conductor", "question", "report"];
/** お客様の番の考えだけを表から読む時の絞りの値（supabase-js: .not("scenes", "cs", ST2_NOT_WORK_CS)＝場面に work を持つ行を外す） */
export const ST2_NOT_WORK_CS = `{${ST2_WORK_SCENE}}`;
/** 仕事の進め方の考えか（場面に work を持つ） */
export function isWorkThought(t: { scenes?: ReadonlyArray<string> | null }): boolean {
  return (t.scenes ?? []).includes(ST2_WORK_SCENE);
}
/** 考えの埋め込みに使う文（名前・言い分・当たる時・当たらない時）。取り込みと ask-second-takeuchi が同じ文で測る */
export function thoughtEmbedText(t: { name: string; statement: string; when_yes?: string | null; when_no?: string | null }): string {
  return [t.name, t.statement, t.when_yes ? `当たる時: ${t.when_yes}` : "", t.when_no ? `当たらない時: ${t.when_no}` : ""].filter(Boolean).join("\n");
}

/** 足した11本（竹内さんの決め・言い回しは私の要約・正本は kb8 の決め）。12/26 #1763 で順番の考えを1本（or:situation_then_next）足した */
const EXTRA_THOUGHTS: ThoughtSeed[] = [
  { id: "st:nanitozo_by_end_role", kind: "style", name: "2回目以降の「何卒」は通の終わり方で決める",
    statement: "2回目以降の「何卒よろしくお願い致します」は場面でなく、その通が何で終わるか（誘い・確認の約束・了承・新着で続ける・締め・サポートの姿勢）で付けるかを決める",
    when_yes: "了承だけ・「新着で募集に出次第お送り」で続ける・締める・約束する・サポートの姿勢を表す通", when_no: "誘いで終える通・確認の約束で終える通",
    axis_values: null, rank: null, scenes: [], kb8: ["8ab7558d", "8a8f4004"], q8: [] },
  { id: "st:blank_after_greeting", kind: "style", name: "140字以上の通は挨拶の行の後を1行あける",
    statement: "140字以上の通は挨拶の行の後を必ず1行あけ、答え・約束・締めの間は話が変わる所だけあける",
    when_yes: "140字以上の通の挨拶の行の後・話が変わる所", when_no: "話の続く行の間",
    axis_values: null, rank: null, scenes: [], kb8: ["238d40e8"], q8: ["674d88cc"] },
  { id: "st:greeting_overnight", kind: "style", name: "一晩空いた続きの返事は挨拶を付ける",
    statement: "前の日に続いていた会話へ一晩空いて返す時は「〇〇さんお世話になっております」を付ける",
    when_yes: "翌朝以降（前の会話から8時間以上）", when_no: "0時を回ってすぐの続き",
    axis_values: null, rank: null, scenes: [], kb8: ["c6b63c7d"], q8: [] },
  { id: "st:returning_opening", kind: "style", name: "久しぶりの元のお客様の最初の返事の書き出し",
    statement: "以前お部屋を決めたお客様が久しぶりに LINE してきた最初の返事は「〇〇さんお久しぶりです！！ お世話になっております！！」で始める（名乗りは付けない）",
    when_yes: "以前お部屋を決めたお客様の久しぶりの最初の LINE", when_no: null,
    axis_values: null, rank: null, scenes: [], kb8: ["ed425c2f"], q8: [] },
  { id: "or:estimate_next_by_stage", kind: "order", name: "見積書の後のお礼だけの番の次の一手は段で",
    statement: "見積書を送った後のお礼だけの番は、お客様の段で次の扉を選ぶ（内覧まだ→内覧へ・内覧は済んだが申込はまだ→申込へ・申込の経験あり→申込へ）",
    when_yes: "内覧まだ→内覧の扉／内覧済み・申込の経験あり→申込の扉", when_no: null,
    axis_values: null, rank: null, scenes: ["cost", "ack"], kb8: ["14b7d9af", "2302ca81", "337c7690"], q8: ["e9af6c50"] },
  { id: "or:invite_after_resolved", kind: "order", name: "迷いが解けた質問の番は最後の1行で内覧へ",
    statement: "空室の部屋や確認の結果を送った後の質問だけの番は、答えでその部屋に問題が無いと分かれば最後の1行で内覧へ誘う",
    when_yes: "入居日・費用・設備などの確かめに答えて、その部屋で問題が無いと分かった時", when_no: "答えで問題が残る時",
    axis_values: null, rank: null, scenes: ["question", "viewing"], kb8: ["cf7f0c86", "c24c84f8"], q8: ["0fc1e6ec"] },
  { id: "or:confirm_before_add_viewing", kind: "order", name: "決まった内覧に足す部屋は空きが分かる物だけそのまま",
    statement: "決まった内覧に前に送った部屋を足したいと言われた時は、その日に空きが分かる部屋（当日に送った・その日に確かめた）だけそのまま一緒に案内し、それ以外は確かめてから",
    when_yes: "その日に空きが分かる部屋", when_no: "それ以外の部屋（確かめてから）",
    axis_values: null, rank: null, scenes: ["viewing"], kb8: ["ba80c252"], q8: ["38de9ae9"] },
  // 2026-12-25 作業員W1（台帳 #1667 ③・当てはめの輪 #1721 (e)「なぜ（基準）が同じか」の正解＝第2の竹内の考えの id・統括役 12/25）:
  //   試験の問題の正解を決めた竹内さんの決め（spec.json の decisions 欄・119問）のうち、考えの表に当たるのは 23問だけだった。当たらない決めの多くは
  //   順番の決め（約束の返信が先か AIX で果たすか・見積の前に確認を挟むか）で、順番の考えが3本しか無かった。決めの記録を根拠に順番の考えを3本足す（当たる問題 23 → 76）。
  //   どれも「分かれ道」の形（when_yes／when_no の2つの側）。言い回しは私の要約・正本は kb8 の決め
  { id: "or:promise_then_aix", kind: "order", name: "まだ無い結果は約束の返信が先→後で AIX",
    statement: "手元にまだ無い結果（募集状況・御見積書・管理会社の答え）は、先に約束の返信（確認出来次第ご連絡・御見積書を作成しお送りします）をして、確かめた後に AIX で送る。お客様が持ち込んだ部屋・初めての連絡の物件の画像の約束は「募集状況の確認＋最大限割引した御見積書」の両方。約束が開いている時のお礼・了承だけの番は返信を挟まず AIX で約束を果たす。管理会社に聞く条件（ライフライン・二人入居・入居者の条件）と見積書の2通目は約束を挟まず AIX",
    when_yes: "こちらが送った物件の初期費用の問い・持ち込みの部屋の見積・同じ日の2件目の確認（約束の返信が先）", when_no: "開いた約束へのお礼・了承だけ（AIX で果たす）・見積書の2通目・ライフライン／二人入居／入居者の条件（すぐ AIX）",
    axis_values: null, rank: null, scenes: [], kb8: ["a55046e1", "0f475703", "7b18f795", "cf241dbd", "2d0f33cf", "8f2f88aa", "7e13c776", "44fd05d5", "64e49bc9"], q8: [] },
  { id: "or:check_before_estimate", kind: "order", name: "見積の前に最新の募集状況の確認を挟むか",
    statement: "見積を頼まれた部屋が、こちらが送ってから7日以上たった物件・古い資料・お客様が自分で見つけた（持ち込んだ）部屋・「確認＋見積」を約束した部屋なら、先に最新の募集状況を確かめて AIX【物件確認した】→その後に見積書。見積だけを約束した7日以内の部屋と、こちらが送った資料をそのまま送り返された部屋は確認を挟まない",
    when_yes: "送って7日以上・古い資料・持ち込み・物件オススメの後に自分で見つけた部屋・確認＋見積の約束の後の催促", when_no: "見積だけの約束の後の催促（7日以内）・こちらが送った資料の送り返し（確認しない）",
    axis_values: null, rank: null, scenes: ["cost"], kb8: ["72696e93", "3504ca83", "a092eb66", "a95995dd", "aa2c50ef", "7b18f795"], q8: [] },
  { id: "or:place_after_date_fixed", kind: "order", name: "内覧の日にちが決まった番は待ち合わせが先",
    statement: "内覧の日にちが決まった番は AIX【待ち合わせ】で場所と時間を先に送り、同じ番の別の用（ほかの物件の見積の依頼 等）は後の返信で伝える（どちらか1つに寄せない）",
    when_yes: "お客様が内覧の日にちを決めた番", when_no: null,
    axis_values: null, rank: null, scenes: ["viewing"], kb8: ["5cb26143"], q8: [] },
  // 2026-12-26 作業員W1（台帳 #1763・柱7・竹内さん 12/25 夜「今の状況とかがこれやから、だから、今回はこういったところを返信する必要あるから、まあ、次の予想では…これやろうなっていうのを予想できる部分っていうのを、ちゃんとつける必要がある」・KB a033d71a・be51dbe5）:
  //   お客様の番を読む順の考え。形は分かれ道でなく「順に行う手」（今の状況 → 今回返す事 → 次の予想）＝when_no は無い。
  //   作戦の表では葉の next（次の予想）が2つ以上に分かれる葉に結ぶ（app/lib/strategy-table.ts の STRATEGY_THOUGHT_LINKS）。予想が当たったかは #1761・#1721 (c) で数える
  { id: "or:situation_then_next", kind: "order", name: "今の状況→今回返す事→次の予想の順に読む",
    statement: "お客様の番は、地図の位置（駅・分かれ道・場面）で今の状況を決め、だから今回はここを返す必要がある（今回の一手）、次はこれが来やすい・次に要る知識はこれ（次の予想）の3つをこの順に付けて読む。RAG は地図の位置で仕切り、何の知識があるかを聞くために引く",
    when_yes: "お客様の番を読んで今回の一手を決める時・RAG で事例や決まりを引く時", when_no: null,
    axis_values: null, rank: null, scenes: [], kb8: ["a033d71a", "be51dbe5"], q8: [] },
];
/** 軸の根拠に足す決め（ax:stage ＝「申込したことある人」の定義・12/24） */
const AXIS_EXTRA_KB: Readonly<Record<string, readonly string[]>> = { stage: ["337c7690"] };

const uniq = (xs: ReadonlyArray<string>) => [...new Set(xs.map((x) => x.trim().toLowerCase().slice(0, 8)).filter((x) => /^[0-9a-f]{8}$/.test(x)))];

/** 最初の種（軸9・原則10・足した11＝書き方4・順番7。12/26 #1763 で順番に or:situation_then_next を足して30本） */
export function seedThoughts(): ThoughtSeed[] {
  const axes: ThoughtSeed[] = AXES.map((a) => ({
    id: `ax:${a.id}`, kind: "axis", name: a.name, statement: a.question, when_yes: null, when_no: null,
    axis_values: { values: [...a.values] }, rank: null, scenes: [], kb8: uniq([...a.examples, ...(AXIS_EXTRA_KB[a.id] ?? [])]), q8: uniq(a.questions ?? []),
  }));
  const prs: ThoughtSeed[] = PRINCIPLES.map((p) => ({
    id: `pr:${p.id}`, kind: "principle", name: p.name, statement: `${p.name}（ぶつかったら rank の小さい方が先・この原則は rank ${p.rank}）`, when_yes: null, when_no: null,
    axis_values: null, rank: p.rank, scenes: [], kb8: uniq(p.examples), q8: uniq(p.questions ?? []),
  }));
  return [...axes, ...prs, ...EXTRA_THOUGHTS.map((t) => ({ ...t, kb8: uniq(t.kb8), q8: uniq(t.q8) }))];
}

/** 竹内さんが仕事を頼む時の考え方（16本＝12/26 #1827 に12本・#1763 に3本・12/27 原因の見つけ方 1本・場面 work・重み em:）。根拠は竹内さんの決め（P0・P1）。言い回しは私の要約 */
const work = (id: string, name: string, statement: string, when_yes: string, when_no: string | null, rank: number, kb8: string[]): ThoughtSeed =>
  ({ id, kind: "emphasis", name, statement, when_yes, when_no, axis_values: null, rank, scenes: [ST2_WORK_SCENE], kb8, q8: [], readers: ST2_WORK_READERS });
const WORK_THOUGHTS: ThoughtSeed[] = [
  work("em:root_first", "根本から直す（上辺を1つずつ直さない）",
    "質が上がらない時は上辺を1つずつ直さず、届いていない・連携していない・土台が整っていない根本を見つけて強化する。本質から直し、連鎖の影響を確かめて全部を連動させる",
    "1件・1通の外れや悪い数を見た時／直す案が「指示を1つ足す」「その場の言い換え」になっている時", "根本を直した後に残った1行の言い違いだけの時（それも同じ型を全件で数えてから）",
    0, ["75e7121d", "2d4821d3", "18fdbece"]),
  work("em:foundation_subdivide", "土台→細分化→状況ごとの重要",
    "質が上がらない基本の要因は、考え方の土台が足りないか、細かく細分化されていないかの2つ。足りない所は実際に何が必要かまで細かく分け、状況ごとに何が重要かを決める。同じ型（土台→細分化→物差し→弱い所を自動で見つける→統括につなぐ）を他の分野にも当てる",
    "新しい分野・地図・物差しを作る時／外れの原因が場面の読み違いの時", "土台も細分化もあって、届いていないだけの時（→ 足すより先につなぐ）",
    0, ["d16cfe1b", "0f38f47f", "b0eb9d27"]),
  work("em:connect_first", "足すより先につなぐ（連携）",
    "新しく足す前に、作った部品が本番に届いているか（持つ→届く→使う→反映）と、設計知見・統括・ブレインとの連携に抜けが無いかを細かく確かめてつなぐ",
    "作ったのに効かない・off のまま・材料が届いていない時／新しい部品を足す前", "つなぐ先がそもそも無い時（→ 土台から）",
    0, ["3041baaa", "c645508d", "8b0ff31f"]),
  work("em:db_first", "本番の DB を読んでから決める",
    "原因を決める前・直す前に本番 DB の実データ（件数・間隔・列の有無）を読む。画面の文や記憶で決めない。連続で保存できていた等の事実は、設計の正しさの証拠として先に確かめる",
    "原因の判断・見込み・報告の数を出す時", null,
    0, ["d923859f"]),
  work("em:record_same_day", "決めはその日に DB と台帳へ",
    "打ち合わせの決めはその場で設計知見に1本ずつ残し（会話の記憶で読み取らない）、決めたその日に最上位のやることに入れて、担当と始める日まで決める",
    "竹内さんが何かを決めた・頼んだ時", "決めでなく事実を1つ答えただけの時（答えは問いの記録へ）",
    0, ["80b32481", "5b0ed51c"]),
  work("em:finish_through", "やり切る（途中で放棄しない）",
    "根本・土台・バックデータ・連携の仕事は絶対リスト（柱）に入れ、1人1つずつ本番の数まで終える。新しい頼みは柱の子に入れ、途中で別の事に移らない。改善の流れの詰まりは新しい事より先に直す",
    "新しい頼みが来た時・作業員の割り振りを変える時・流れの詰まりが出た時", null,
    1, ["8a553342", "9e0ef8e5"]),
  work("em:fix_on_the_spot", "見つけた弱い所はその場で強化の順に入れる",
    "作業の途中で強化できる所・弱い部分が見つかったら、待たずにその場で強化の順に入れ、統括がそこを細部まで改善する。学習の後は、どう強化するか・何が足りないかの仕組みを作って反映する",
    "作業の途中で別の弱い所・抜けを見つけた時", "今の柱の仕事を放り出して乗り換える事ではない（柱の子に入れる＝やり切る）",
    0, ["8805bd74", "415c8259", "57dc5b01"]),
  work("em:volume_first", "質の上がる件数の多い型から",
    "質を上げるのが最優先。作業は竹内さんとの一致の外れの件数の多い型から選び、1件だけの狭い直しは後回しにする",
    "作業の順を決める時・作業員に仕事を渡す時", "竹内さんが名指しした1件・お客様に害が出る1件",
    1, ["0b82e4b1"]),
  work("em:all_history", "竹内さんの全部の記録で作る",
    "質の物差し・地図・見込み・第2の竹内は、直近4週間に縛らず竹内さんの全部の記録（LINE の文・押した AIX・直した下書き・答え・決め・打ち合わせ）で作る。窓は本番の見張りだけに使う",
    "物差し・地図・正解・見込みを作る時", "本番の今の動き（見張り）を見る時",
    1, ["b8746c44", "9a492be5"]),
  work("em:near_takeuchi", "竹内さんならどうするか",
    "直す時・悪化や外れを掘る時は、限りなく竹内さんに近づけるために「竹内さんならこの番でどうするか」で考える。従業員の番と書き手が分からない番の正解は、第2の竹内の「竹内さんならこの一手」に作り直す",
    "試験の正解・外れの見方・直す向きを決める時", "竹内さんの一手が記録に無い場面（推測で埋めず竹内さんに聞く）",
    0, ["2e164f41", "be7569b1"]),
  work("em:prod_cycle", "本番に反映して循環させる",
    "直しは試験と影の比べの結果で毎朝スイッチを上げて本番に反映し、改善の循環を速く回す（off のまま残さない・影の比べは安いモデルで大量に）。悪化が出たら戻す",
    "直しを on にする時・効き目を測る時・off のままの物を見つけた時", "試験か本番で悪化が出た物（戻す）",
    1, ["8b3214af", "151ad410"]),
  work("em:best_way_first", "言われた形のまま作らず最善の方法を先に伝える",
    "竹内さんの指示が来たら、言われた形のまま作る前に、設計知見と第2の竹内を一緒に引いて最善の方法を考え、先に伝える。直す案は過去の決定・似た外れと協力して出す。確認事項は作業員・統括役で決めず竹内さんに確かめる",
    "竹内さんの指示・頼みが来た時", "事実を1つ答えるだけの問い",
    1, ["f0245bdf", "82a2a3e9", "e5927f92"]),
  // 2026-12-26 作業員W1（台帳 #1763・柱7・竹内さん 12/25 夜「第二の竹内にもこういう考えを与えてさ、他にもなんか整ってない部分とか根本的にできない部分を見つけていくっていうのが一番いいと思う」・
  //   12/26 0時「この考え方はほんまに第二の竹内と大切にしてさ」）: 根本・地図・連携の考え方の3本。根拠の決めは全部 P1＝rank 1（根本の P0 75e7121d は em:root_first が持つ）。
  //   見つけた物を台帳に入れるのは統括役（柱の子）＝作業員と第2の竹内は候補まで（KB 8a553342 1人1つ）
  work("em:map_axis_check", "地図を軸に土台・連携・統括・把握を点検する",
    "地図さえちゃんと作れば質は大きく上がるが、今の地図は曖昧で整っていない可能性が高い。地図（駅・分かれ道）を軸に、足りない土台・連携の弱い所・統括（ブレインの統括がその駅で候補を絞れているか）・把握（駅の読みの当たり）の4つを点検し、見つけた物は1本ずつ台帳に入れて（統括役が柱の子に）根本から直す。地図は地図のブレインとして細部・いろんなパターンまで強化し、ばらばらの地図を1つにつないでブレインに届ける",
    "地図・作戦の表・駅の読みを作る／直す時／外れを地図の場所で分ける時／作戦の表に竹内さんの番が当てはまらない・決まりの無い葉が出た時", null,
    1, ["632f50ea", "be51dbe5"]),
  work("em:exam_linkage", "試験は連携（持つ→届く→使う→反映）を数える",
    "試験の報告は正解の数だけにしない。直した物・足したバックデータごとに、持った（材料に入った）・届いた（ブレインの入力に載った）・使った（判断の根拠に出た）・反映した（一手と文が変わった）の4つを数える。届いていない直しは off/on で比べても差が出ないので、比べる前に届かせる。弱い所はどの段で切れたかを先に決め、その段の根本を直す。本番も同じ4つを毎朝数える",
    "試験の結果を読む時／効き目を判断する時／off/on の比べを積む前／直しを on にする前", null,
    1, ["bbf36ee2"]),
  work("em:self_find", "整っていない所・根本的にできない所を自分で見つける",
    "第2の竹内は、竹内さんの考え方（根本から・地図を軸に土台／連携／統括／把握・RAG に次の予想・試験は連携を数える）で、言われる前に整っていない所・根本的にできない所を見つけていく。竹内さんの判断を予想する時は「届いていない・つながっていない・反映されていないからでは」を先に考える。見つけた物は統括役が台帳（柱の子）に入れて直す",
    "試験・見張り・地図・作戦の表の結果を読む時／竹内さんの判断を予想する時／作業の区切り", "見つけた物を作業員や第2の竹内が自分で台帳の新しい行にする事ではない（統括役が柱の子に入れる）",
    1, ["454664c1", "bbf36ee2"]),
  // 2026-12-27 統括役（台帳 柱7・竹内さん 12/27 17時台「このように原因見つけていく考え　第二の竹内も持つように」・KB ecfbebff・6b7250db 流れで整備・b3c18415 駅の中のパターン）:
  //   仮説を連鎖のつなぎ目に割り、つなぎ目ごとに本番の数で確かめ、型を細かく割り、先読みを確かめ、試算してから作る。根拠の決めは全部 P1＝rank 1
  work("em:cause_by_numbers", "原因は流れの土台→届き→判断の順に数で確かめて見つける",
    "外れや伸び悩みの原因は、仮説（例: 地図や DB が弱い→RAG がずれる→判断がずれる）を連鎖のつなぎ目に割り、①流れの土台（初回から申込までの番が表にあるか・駅・細かい状態）②届き（近い事例があるか・時間切れでブレインに届いていないか）③判断（ブレインの読み・決め打ちの上書き）の順に、つなぎ目ごとに本番 DB の数で確かめる。確かめた事とまだの事を分けて言い、型を細かく割って当たりを比べ（駅→細かい状態）、札が答えを見て付けた物でないか（先読み）を確かめ、直す前に案を試算してから作る（硬く絞らず柔らかく使う案も同じ物差しで比べる）",
    "外れ・伸び悩みの原因を探す時／竹内さんの仮説（地図や DB が弱いのでは等）を確かめる時／RAG・地図・材料の直し方を決める時／竹内さんの判断を予想する時",
    "原因がもう数で確かめられていて直すだけの時（それでも直した後に同じ物差しで効きを測る）",
    1, ["ecfbebff", "6b7250db", "b3c18415"]),
];
/** 仕事の進め方の考え（場面 work・読む所 ST2_WORK_READERS）。seedThoughts() には入れない（お客様の番の写しが読むため） */
export function workThoughts(): ThoughtSeed[] {
  return WORK_THOUGHTS.map((t) => ({ ...t, kb8: uniq(t.kb8), q8: uniq(t.q8), readers: [...(t.readers ?? ST2_WORK_READERS)] }));
}

export type ThoughtRow = {
  id: string; kind: ThoughtKind; name: string; statement: string; when_yes: string | null; when_no: string | null;
  axis_values: Record<string, unknown> | null; rank: number | null; scenes: string[]; readers: string[];
  status: "hypothesis"; evidence_record_ids: number[]; kb_ids: string[]; created_by: string;
};
/**
 * 種 → 表の行。kbFull／qFull は8字→uuid、recId は記録の origin_ref（kb:<uuid>・oq:<uuid>）→ 記録の id。
 *   根拠の記録が無い考え（決めの記録も答えの記録も表に無い）は入れず noEvidence に（表の CHECK と同じ線）。id の形の合わない物も入れない
 */
export function thoughtRows(seeds: ReadonlyArray<ThoughtSeed>, o: { kbFull: ReadonlyMap<string, string>; qFull: ReadonlyMap<string, string>; recId: ReadonlyMap<string, number>; createdBy?: string }): { rows: ThoughtRow[]; noEvidence: string[]; badId: string[] } {
  const rows: ThoughtRow[] = [], noEvidence: string[] = [], badId: string[] = [];
  const seen = new Set<string>();
  for (const s of seeds) {
    if (!ST2_THOUGHT_ID_RE.test(s.id) || seen.has(s.id)) { badId.push(s.id); continue; }
    seen.add(s.id);
    const kbIds = s.kb8.map((x) => o.kbFull.get(x)).filter((x): x is string => !!x);
    const qIds = s.q8.map((x) => o.qFull.get(x)).filter((x): x is string => !!x);
    const ev = [...new Set([...kbIds.map((u) => o.recId.get(`kb:${u}`)), ...qIds.map((u) => o.recId.get(`oq:${u}`))].filter((x): x is number => typeof x === "number"))];
    if (!ev.length) { noEvidence.push(s.id); continue; }
    rows.push({
      id: s.id, kind: s.kind, name: s.name, statement: s.statement, when_yes: s.when_yes, when_no: s.when_no, axis_values: s.axis_values, rank: s.rank,
      scenes: [...s.scenes], readers: [...(s.readers ?? ST2_THOUGHT_READERS)], status: "hypothesis", evidence_record_ids: ev, kb_ids: [...new Set(kbIds)], created_by: o.createdBy ?? ST2_THOUGHT_CREATED_BY,
    });
  }
  return { rows, noEvidence, badId };
}
