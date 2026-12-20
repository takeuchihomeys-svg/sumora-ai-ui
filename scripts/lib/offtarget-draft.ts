// scripts/lib/offtarget-draft.ts — 的外れな下書きを拾う決まり（純関数・DB なし・LLM なし）
// 台本 scripts/find-offtarget-drafts.ts（2026-12-08 作業員C・写し c-offtarget-1208 の 2364ff745）から、判定だけをここへ分けた（2026-12-20 W1・台帳 #1418）。
//   竹内さん 12/08「的外れの文を生成している場合がたまにある。原因を見つけて根本を直す」
//   元: 会話 3bc32fb5 12/08 18:40「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」→ ブレインは「送った7件の資料で確かめる」、
//     下書きは「温水洗浄便座付きのご条件で〜周辺全域から新たにピックアップ」＝条件変更の型（往復の型 PS_CONDITION_CHANGE が先に立つ）。
// main の近い台本との分け:
//   audit-brain-direction-loss.ts … ブレインの方向にある手が下書きで「消えた」番（W 台帳）
//   audit-brain-interference.ts … 経路ごとの食い違い（10/09）
//   ここ … ブレインの方向と「逆の方向が足された」番（確かめる⇔探す）・材料に無い駅の語・分類と方向の食い違い・最終チェックの直しが効かない、を1通1原因（A〜H）に分ける

/** 下書きが「新たに探す・ピックアップ」の方向か */
export const SEARCH_RE = /新たに[^。！!]{0,30}(?:ピックアップ|お探し|探)|ピックアップ(?:して|し|させて頂き|させていただき)[^。！!]{0,12}お送り|(?:お部屋|物件)を?(?:お探し|探)(?:させて|して|し)|周辺全域から|新着(?:状況)?を?随時/;
/** 「確かめる・答える」の方向か */
export const CHECK_RE = /確認(?:させて|して|し|致し|いたし|します|する)|お調べ|確かめ|資料で|資料を見|答える|回答|お答え|ある(?:か|物)を/;

export type DirKind = "search" | "check" | "other";

/** 方向の種類（語で決める・探すが先） */
/**
 * 2026-12-21 W1（本番30日で流した結果）: 初めての挨拶の自己紹介「お部屋探しを担当させて頂きます〇〇と申します」は方向ではない。
 *   SEARCH_RE の「お部屋…探し」に当たり、①方向の食い違い13件のうち7件がこれだった（7d5c6008・4132bbcc・6896bd32 等）→ 方向を読む前に外す
 */
export const SELF_INTRO_RE = /お部屋探しを(?:担当|お手伝い)(?:させて|して)?(?:頂|いただ)きます[^。！!\n]*(?:と申します)?[。！!]*/g;
export function stripSelfIntro(s: string): string {
  return s.replace(SELF_INTRO_RE, "");
}

export function dirKind(s: string): DirKind {
  const x = stripSelfIntro(s);
  return SEARCH_RE.test(x) ? "search" : CHECK_RE.test(x) ? "check" : "other";
}

/** ① 方向の食い違い: ブレインは確かめるのに下書きは探す（とその逆） */
export function isDirectionMismatch(brainDir: string, draft: string): boolean {
  const bk = dirKind(brainDir), dk = dirKind(draft);
  return (bk === "check" && dk === "search") || (bk === "search" && dk === "check" && !SEARCH_RE.test(stripSelfIntro(draft)));
}

/** ② 下書きの「〇〇駅」「〇〇周辺全域」のうち、材料（お客様の発言・条件・方向・直前のスタッフの文）のどこにも無い語 */
export function unanchoredStations(draft: string, anchorText: string): string[] {
  const words = [...draft.matchAll(/([一-龥ぁ-んァ-ヶー]{1,8})(?:駅|周辺全域)/g)].map((m) => m[1].replace(/駅$/, "")).filter((x) => x.length >= 2); // 「西梅田駅周辺全域」は字の並びで「西梅田駅」まで取るので末尾の駅を外す（12/08 の台本の取りこぼし）
  return words.filter((x) => !anchorText.includes(x));
}

const head = (s: string, n: number) => s.replace(/\s+/g, "").slice(0, n);

/** 書き手に渡った方向（effective）の先頭がブレインの方向でない＝型が上書きした */
export function isOverridden(brainDir: string, effectiveDir: string): boolean {
  if (!brainDir || !effectiveDir) return false;
  const edTop = head(effectiveDir, 24), bdTop = head(brainDir, 24);
  return !(bdTop && edTop.startsWith(bdTop.slice(0, 16)));
}

/** ④ 最終チェックの直しが効かない: 作り直しを使い切った・作り直しの前の warning/block が後にも残った（warn だけの番は数えない） */
export function isFixFail(revisionOutcome: string, preRevisionCodes: ReadonlyArray<string>, finalCheckCodes: ReadonlyArray<string>): boolean {
  const pre = new Set(preRevisionCodes.filter((c) => /:(warning|block)$/.test(c)));
  const fin = finalCheckCodes.filter((c) => /:(warning|block)$/.test(c));
  return /exhaust|fail/i.test(revisionOutcome) || fin.some((c) => pre.has(c));
}

export type OfftargetInput = {
  brainDir: string;
  effectiveDir: string;
  draft: string;
  anchorText: string;
  /** 往復の型（reply_context_snapshot.turnPair） */
  turnPair?: { ruleId?: string | null; precedence?: string | null; customer?: string | null } | null;
  brainQuestionCount?: number;
  unanchoredEchoCount?: number;
  revisionOutcome?: string;
  preRevisionCodes?: ReadonlyArray<string>;
  finalCheckCodes?: ReadonlyArray<string>;
  /** AIX の番の候補（rawAction があり effectiveAction が無い） */
  aixTurn?: boolean;
  rewrote?: boolean;
};

export type OfftargetVerdict = { flags: string[]; cause: string | null; mismatch: boolean; overridden: boolean; overrideWait: boolean; unanchored: string[] };

/** 1通を判定する。どの型にも当たらなければ cause=null。原因は上から先に当たった1つ */
export function judgeOfftarget(i: OfftargetInput): OfftargetVerdict {
  const tp = i.turnPair ?? {};
  const bk = dirKind(i.brainDir);
  const mismatch = isDirectionMismatch(i.brainDir, i.draft);
  const overridden = isOverridden(i.brainDir, i.effectiveDir);
  const overrideWait = overridden && tp.precedence === "override_wait";
  const unanchored = unanchoredStations(i.draft, i.anchorText);
  const flags: string[] = [];
  if (mismatch) flags.push("①方向の食い違い");
  if (unanchored.length || (i.unanchoredEchoCount ?? 0) > 0) flags.push("②材料に無い語");
  const classClash = tp.customer === "condition_change" && (bk === "check" || (i.brainQuestionCount ?? 0) > 0) && bk !== "search";
  if (classClash) flags.push("③分類と方向の食い違い");
  const fixFail = isFixFail(i.revisionOutcome ?? "", i.preRevisionCodes ?? [], i.finalCheckCodes ?? []);
  if (fixFail) flags.push("④直しが効かない");
  if (!flags.length) return { flags, cause: null, mismatch, overridden, overrideWait, unanchored };
  if (i.rewrote) flags.push("⑤スタッフが書き直し");
  const cause = overrideWait && (mismatch || classClash) ? "A 往復の型が上書き"
    : overridden && (mismatch || classClash) ? "B 場面の型が上書き"
    : fixFail ? "C 最終チェックの直しが効かない"
    : classClash ? "D 分類の読み違え"
    : flags.includes("②材料に無い語") ? "E 材料に無い語"
    : i.aixTurn ? "F AIX の番を返信に（候補）"
    : mismatch ? "G ブレインの方向どおりでない（型の上書きなし）" : "H その他";
  return { flags, cause, mismatch, overridden, overrideWait, unanchored };
}
