// scripts/lib/takeuchi-model.ts — 竹内さんの考えの模型 v1（分ける軸と守る原則の表・台帳 #1600・#1583 の芯）
//
// 2026-12-24 作業員W1（竹内さんの言葉 KB d54361f0「俺の考えっていうのをより深く理解するってことがかなり重要」・ad2e9dd9・統括役の診断 7d583c20）:
//   P0/P1 の竹内さんの決め（現行・tags 竹内さんの決定）792行のうち、運用の決め（場面の札・返信/AIX/内覧/見積…）559行、
//   その中で場合分けの形（状況による・〜なら／〜なら・①②）の143行の題を W1 が1行ずつ読んで、分ける軸と守る原則に束ねた（API 費用0）。
//   例の KB id は8字。表は「私の読みの1版」＝竹内さんの答えで当たり外れを数えて直していく（owner_questions の ai_verdict と owner_verdict）。
//
// 読み方（私の仮説・統括役の読み「そのお客様が今いる段の、次の一歩」を2つに分けた）:
//   竹内さんは2つの問いで分けている。①「本当に頼まれている事は何で、こちらは何を確かに言えるか」（軸 ask・certainty）→ 返信か AIX か・答えか確認か。
//   ②「このお客様は今どこにいて、次の一歩は何か」（軸 stage・temperature・property_state・timing・volume）→ 誘いの先・締め。
//   原則はその上の守り（ぶつかったら原則が先）。こちらが1つの決まりを出すと外れるのは、軸の値で分けずに1つの答えにした時（診断 7d583c20 の型①）。
//
// テスト: npx tsx scripts/lib/__tests__/takeuchi-model.test.ts

export type AxisId = "ask" | "certainty" | "stage" | "temperature" | "property_state" | "timing" | "volume" | "role_size" | "circumstance";
export type PrincipleId = "aix_people_only" | "no_assert_without_basis" | "move_next_step" | "no_unasked" | "no_push" | "actual_sends" | "simple" | "privacy" | "no_fixed_rule" | "company_fact";

/** examples＝その軸・原則で竹内さんが決めた KB id（8字）／questions＝その軸で竹内さんが答えた owner_questions の id（8字・KB ではない） */
export type Axis = { id: AxisId; name: string; question: string; values: string[]; examples: string[]; questions?: string[] };
export type Principle = { id: PrincipleId; name: string; rank: number; examples: string[]; questions?: string[] };

/** 分ける軸（examples＝その軸で竹内さんが分けた決めの KB id） */
export const AXES: Axis[] = [
  { id: "ask", name: "本当に頼まれている事", question: "お客様は何を頼んでいるか（問いの中身・依頼の種類・後の文で決まる時は待つ）",
    values: ["値引きの依頼", "理由の問い", "物件を指さない費用の問い", "審査の打ち明け／一般の問い", "依頼が複数", "後の文で決まる"],
    examples: ["938a9094", "973824ce", "1a1cc443", "adc4d260", "598eeb5c", "a71c2481"], questions: ["da561019", "13718b0c"] },
  { id: "certainty", name: "こちらが確かに言えるか", question: "資料に書いてあるか・物件の出どころ・確かめた結果が出たか・空きが今も分かるか",
    values: ["資料に有る→即答", "資料に無い→AIX【確認した】", "お客様が送った未確認の部屋→物件確認した", "こちらが送った空室→そのまま", "結果が出た→AIX／まだ→お詫び＋期限"],
    examples: ["c51dda3e", "e1c8efb2", "fd38ad9a", "2331d3a4", "0b9f1931"], questions: ["b176af14", "45da8f7a", "a59f42c7"] },
  { id: "stage", name: "お客様の段", question: "初回・条件の前・送付後・内覧が決まった・内覧済み・申込の経験・申込中・戻り のどこか",
    values: ["初回（条件の有無）", "送付後", "内覧が決まった", "内覧済み", "申込の経験あり", "申込中・審査中", "申込から戻った"],
    examples: ["2dec460d", "decd2a84", "2302ca81", "5cb26143", "d23150a0", "c2909936", "e851e601"], questions: ["6246ebbf"] },
  { id: "temperature", name: "お客様の温度", question: "気に入っているか・迷っているか・はっきり見たいか・前向きに検討か",
    values: ["気に入り→交渉・内覧", "迷い→代わりを探す", "前向きに検討→答え＋誘いの一文", "はっきり見たい→内覧の AIX も可", "迷いが解けた→最後に内覧へ"],
    examples: ["365e5ccd", "6bb6195c", "d9fa213d", "c2f49d5c", "bf8986eb", "cf7f0c86"], questions: ["f822ddda"] },
  { id: "property_state", name: "物件の状態", question: "空室・退去予定（まだ見られない）・募集終了・専任・申込あり のどれか",
    values: ["空室で今見られる→内覧へ", "退去予定・遠方→申込で抑える", "募集終了・専任・申込あり→代わりの物件", "退去日が分からない→入居日を書かない"],
    examples: ["a92b6655", "21845b12", "abc56308", "032c5382", "afd42bea", "49e67f6b", "5cb4bd2f"] },
  { id: "timing", name: "時期と時刻", question: "入居までの日数・会話の続き・一晩空いたか・夜か",
    values: ["入居まで110日以内→今から探す", "より先→時期を約束", "続きの番→挨拶を省く", "一晩空いた→挨拶を付ける", "夜の約束の言い方"],
    examples: ["442426b2", "b6f03ca3", "900059a6", "e0e83baa", "c6b63c7d", "5fe999f8", "dd3730ed"], questions: ["15e1cd2a"] },
  { id: "volume", name: "送った量", question: "1件か複数か・たくさん送ったか",
    values: ["良い1件→物件オススメ", "複数→物件ピックアップ", "たくさん送ってお礼→一言を付ける", "1通に詰めず分けて送る"],
    examples: ["5cb4bd2f", "adc4d260", "aa21438c"], questions: ["8bd5c2e4"] },
  { id: "role_size", name: "文の役目と大きさ", question: "通の終わり方（誘い・約束・姿勢・答え・了承）と長さ",
    values: ["誘いで終える→何卒なし", "了承だけ・新着で続ける→何卒", "確認の約束→何卒なし", "140字以上→段ごとに空行", "文の役目は状況で（すぐ埋まる）"],
    examples: ["8a8f4004", "ad98546a", "c44d2b50", "52f0121d", "9e11ed47"], questions: ["69caad37"] },
  { id: "circumstance", name: "お客様の事情と関係", question: "他社と比べている・他社で内覧予定・遠方・書き方の癖",
    values: ["他社と比べている→割引の強み", "他社で内覧予定→否定せず弊社でも", "書き方に合わせる"],
    examples: ["1c4dddf7", "d6b6edc1", "5192922a", "87ff68e1", "bf2c0517"] },
];

/** 守る原則（rank が小さいほど上・ぶつかったら上が先） */
export const PRINCIPLES: Principle[] = [
  { id: "aix_people_only", name: "人だけが知る情報は AIX", rank: 0, examples: ["ca55d42b", "56b662a4", "b834d9f0"], questions: ["f340c047", "45da8f7a", "92f602c4"] },
  { id: "no_assert_without_basis", name: "確かめずに言い切らない", rank: 1, examples: ["212e2945", "abc56308", "032c5382", "e1c8efb2"] },
  { id: "privacy", name: "個人情報を守る", rank: 1, examples: ["f7ddd71b", "9c26a5b8"], questions: ["da28bde5"] },
  { id: "company_fact", name: "会社の事実は正しく", rank: 1, examples: ["b79c055e", "75120859", "70d0e66a"] },
  { id: "move_next_step", name: "次の一歩へ動かす（内覧・申込へ）", rank: 2, examples: ["b5043827", "a8af7479", "21845b12", "5cb4bd2f"] },
  { id: "no_unasked", name: "頼まれていない事を足さない", rank: 2, examples: ["1ce03414", "a8a116e1"] },
  { id: "no_push", name: "急かさない・押し付けない", rank: 2, examples: ["c44d2b50", "d6b6edc1"] },
  { id: "actual_sends", name: "竹内さんの実際の送り方に合わせる", rank: 3, examples: ["2e164f41", "e7be4f09"], questions: ["e2202fca"] },
  { id: "simple", name: "単純に・今のまま", rank: 3, examples: ["d78fdf69", "b6f03ca3", "e0e83baa"], questions: ["c943364e"] },
  { id: "no_fixed_rule", name: "固定の規則にせず状況でブレインが決める", rank: 3, examples: ["64572c06", "a8af7479"], questions: ["13718b0c"] },
];

/** 診断 7d583c20 の15問（外れ11・おすすめ無しの答え4）を表のどこで説明するか（無い物＝表の穴） */
export const DIAG_7D583C20: Array<{ q: string; axis?: AxisId; principle?: PrincipleId; note: string }> = [
  { q: "b176af14", axis: "certainty", note: "物件の出どころ（お客様が送った未確認／こちらが送った空室）" },
  { q: "15e1cd2a", axis: "timing", note: "入居まで110日" },
  { q: "f822ddda", axis: "temperature", note: "気に入り→交渉・迷い→代わり" },
  { q: "a59f42c7", axis: "certainty", note: "結果が出たか" },
  { q: "da561019", axis: "ask", note: "問いの中身（値引き／なぜ安い）" },
  { q: "13718b0c", axis: "ask", principle: "no_fixed_rule", note: "後に来るお客様の文で決まる＝決め打ちしない" },
  { q: "8bd5c2e4", axis: "volume", note: "たくさん送ってお礼の時だけ" },
  { q: "69caad37", axis: "role_size", note: "文の役目（締め・約束・サポートの姿勢）" },
  { q: "6246ebbf", axis: "stage", note: "申込と内覧の経験" },
  { q: "f340c047", principle: "aix_people_only", note: "管理会社の答え→AIX【物件確認した】" },
  { q: "45da8f7a", principle: "aix_people_only", note: "資料に無い事→すぐ AIX【確認した】" },
  { q: "92f602c4", principle: "aix_people_only", note: "アリバイ会社の問い→AIX【確認した】" },
  { q: "e2202fca", principle: "actual_sends", note: "内覧前の挨拶は実際の送り方で" },
  { q: "da28bde5", principle: "privacy", note: "お客様の書類は読まない" },
  { q: "c943364e", principle: "simple", note: "約束の期限は今のまま72時間" },
];

/** ai_verdict の決まった形「予想: <選択肢>｜軸: <軸>｜原則: <原則>｜自信: 高/中/低」を読む（形が違えば null） */
export type AiVerdict = { predicted: string; axis: string; principle: string; confidence: "高" | "中" | "低" };
export function parseAiVerdict(s: string | null | undefined): AiVerdict | null {
  const m = /^予想:\s*(.+?)｜軸:\s*(.+?)｜原則:\s*(.+?)｜自信:\s*(高|中|低)\s*$/.exec(String(s ?? "").trim());
  return m ? { predicted: m[1].trim(), axis: m[2].trim(), principle: m[3].trim(), confidence: m[4] as AiVerdict["confidence"] } : null;
}
/** 統括役が owner_verdict に書く4つ */
export type OwnerVerdict = "当たり" | "外れ:軸" | "外れ:原則" | "はみ出し";
export const OWNER_VERDICTS: OwnerVerdict[] = ["当たり", "外れ:軸", "外れ:原則", "はみ出し"];

/** 物差し①: 問いの当たり率（予想を聞く前に書いた問いだけ・owner_verdict のある物だけ数える）。自信ごとにも出す */
export function questionHitRate(rows: ReadonlyArray<{ ai_verdict?: string | null; owner_verdict?: string | null }>): {
  n: number; hit: number; byVerdict: Record<string, number>; byConfidence: Record<string, { n: number; hit: number }>; unparsed: number;
} {
  const byVerdict: Record<string, number> = {}, byConfidence: Record<string, { n: number; hit: number }> = {};
  let n = 0, hit = 0, unparsed = 0;
  for (const r of rows) {
    const v = parseAiVerdict(r.ai_verdict);
    if (!v) { if (r.ai_verdict) unparsed++; continue; }
    const ov = String(r.owner_verdict ?? "").trim();
    if (!OWNER_VERDICTS.includes(ov as OwnerVerdict)) continue;
    n++;
    byVerdict[ov] = (byVerdict[ov] ?? 0) + 1;
    const c = (byConfidence[v.confidence] ??= { n: 0, hit: 0 });
    c.n++;
    if (ov === "当たり") { hit++; c.hit++; }
  }
  return { n, hit, byVerdict, byConfidence, unparsed };
}
