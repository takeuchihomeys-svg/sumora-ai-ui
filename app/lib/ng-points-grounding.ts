// app/lib/ng-points-grounding.ts（純関数・DB/LLM 依存なし）
// 登録の NG の欄（property_customers.ng_points・LLM の要約）を節ごとに「お客様の言葉に芯があるか」で照らす。
//
// 2026-12-02 夜 統括役（L2 のカルテの照らしで見つかった物）:
//   ng_points が強さを盛っている・言っていない物まで NG にしている。
//   実例: cr026「2階以上でエレベーター付き」→「1階不可」、cr029「アパートで2階以上」→「木造NG（アパート指定）」、
//   cr037 原文に無い「ワンルーム」、ch021「敷礼なし」（お客様の希望を NG の欄に入れた＝向きが逆）、
//   ch028「出来れば１階以外が希望」→「1階NG」（あれば良いを NG に）。
//   使っている所: 拡張 score-overlay.js（NG の語が物件の文に出たら −10 点）・手順の「NG条件（確認用）」の表示・
//   evaluate-property の「NG条件（絶対NG）」・条件の段の登録の欄の道（フォームが無い時）。
//
// 【決まり】
//   - ここは出口ではなく「効かせるかどうか」の判断だけ。欄の値は書き換えない（表示は今のまま・効かせる所だけ絞る）。
//   - 芯がある＝お客様の文（フォーム・最初の条件の原文・条件の発言）に、その節の核の語が NG の言い方で出ている。
//   - 「1階NG」は「2階以上」と同じ（竹内さんの決め 12/02 午後）＝ 2階以上と言っていれば芯あり（via floor_min）。
//   - 「できれば・出来れば・なるべく」の付いた NG は soft（あれば良い）＝点を引く NG にはしない。
//   - 「〜なし」（敷礼なし・保証人なし）で NG の印が無い物は、お客様の希望（向きが逆）＝NG にしない。
//   - 文が1つも無い時は判断しない（grounded=null・呼ぶ側は今のまま効かせる）。

import { strengthOf } from "./condition-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";

export type NgClauseGrounding = {
  clause: string;
  core: string;
  /** true＝芯あり（効かせる）／false＝芯なし（効かせない）／null＝文が無く判断しない */
  grounded: boolean | null;
  via: "customer_ng" | "floor_min" | "floor_max" | "soft" | "wish_polarity" | "no_root" | "no_text";
  /** 芯にしたお客様の節 */
  evidence?: string;
};

const nf = (s: string) => String(s ?? "").normalize("NFKC");
const NG_MARK_RE = /NG|不可(?!能)|嫌|いや|避け|以外|ダメ|だめ|無理|除外|×|❌|(?:は|が)?(?:なし|無し|ない)/;
const SOFT_RE = /できれば|出来れば|なるべく|あれば|なら(?:嬉しい|うれしい)|希望/;

/** NG の欄を節に分ける（かっこの中は添え書き＝節を切らない） */
export function splitNgClauses(ng: string): string[] {
  const t = nf(ng);
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of t) {
    if (ch === "(" || ch === "[") depth++;
    if ((ch === ")" || ch === "]") && depth > 0) depth--;
    if (depth === 0 && /[、,。・\n]/.test(ch)) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 節の核の語（「木造NG(木造以外希望)」→「木造」・「1階不可」→「1階」） */
export function ngCore(clause: string): string {
  return nf(clause)
    .replace(/[([][^)\]]*[)\]]/g, "")
    .replace(/(?:は|が)?(?:NG|不可|嫌|避けたい|以外|ダメ|無理|は除外|除外|が希望|希望)$/g, "")
    .replace(/(?:の物件|の部屋)$/, "")
    // 「堺東など治安面で避けたいエリアは除外」→「堺東」
    .replace(/など.*$/, "")
    .trim();
}

// フォームの見出し（「⑧【その他ご要望あれば】⇒」）は外す（見出しの「あれば」「希望」を soft と読まない）
const stripLabel = (x: string) => x.replace(/^[^⇒\n]*?(?:⇒|】)\s*/, "");
const customerClauses = (texts: ReadonlyArray<string>) =>
  texts.flatMap((x) => nf(x).split(/[、,，。\n・／/]|(?<=[^\d])\s+/)).map((x) => stripLabel(x.trim()).trim()).filter(Boolean);
/** 文（。と改行で切る）: 「西成区、玉出…など、治安面で避けたいエリアは除外」のように NG の言葉が並びの後ろにある時の芯 */
const customerSentences = (texts: ReadonlyArray<string>) =>
  texts.flatMap((x) => nf(x).split(/[。\n]/)).map((x) => stripLabel(x.trim()).trim()).filter(Boolean);
/** 核の語の切れ端（「洗濯機置き場がリビングにあるのは」→ 洗濯機置き場・リビングにある） */
const coreKeys = (core: string) => core.split(/[がのはを、\s]+/).filter((x) => x.length >= 2);
const hasAll = (c: string, core: string) => c.includes(core) || (coreKeys(core).length > 1 && coreKeys(core).every((k) => c.includes(k)));

/** 節ごとに芯を照らす */
export function groundNgPoints(ngPoints: string | null | undefined, customerTexts: ReadonlyArray<string | null | undefined>): NgClauseGrounding[] {
  const texts = customerTexts.filter((x): x is string => !!x && !!x.trim());
  const clauses = splitNgClauses(ngPoints ?? "");
  if (!texts.length) return clauses.map((clause) => ({ clause, core: ngCore(clause), grounded: null, via: "no_text" as const }));
  const cc = customerClauses(texts);
  return clauses.map((clause): NgClauseGrounding => {
    const core = ngCore(clause);
    // 「敷礼なし」「保証人なし」: NG の印が無く「〜なし」で終わる物はお客様の希望（向きが逆）
    if (/(?:敷|礼|保証人|初期費用|仲介|手数料).*(?:なし|無し|0円?)$/.test(core) && !/NG|不可|嫌|避け|以外|除外/.test(nf(clause).replace(/[([][^)\]]*[)\]]/g, ""))) {
      return { clause, core, grounded: false, via: "wish_polarity" };
    }
    // 「ペットなし」（飼っていない）を「ペット不可」の NG にした物は向きが逆（実物 ch006）
    if (/^ペット/.test(core) && cc.some((c) => /^ペット(?:は)?(?:なし|無し|不要|いない|飼わない)$/.test(c))) {
      return { clause, core, grounded: false, via: "wish_polarity", evidence: cc.find((c) => /^ペット/.test(c)) };
    }
    // 1階NG ⇔ 2階以上（竹内さんの決め 12/02）
    if (/^1\s*階/.test(core) || /^一階/.test(core)) {
      const f1 = cc.find((c) => /(?:1|１|一)\s*階/.test(c) && NG_MARK_RE.test(c.replace(/(?:1|１|一)\s*階/, "")));
      if (f1) return SOFT_RE.test(f1) ? { clause, core, grounded: false, via: "soft", evidence: f1 } : { clause, core, grounded: true, via: "customer_ng", evidence: f1 };
      const f2 = cc.find((c) => /(?:2|２|二)\s*(?:階|F)以上/i.test(c));
      if (f2) return { clause, core, grounded: true, via: "floor_min", evidence: f2 };
      return { clause, core, grounded: false, via: "no_root" };
    }
    // 「4階以上NG」⇔「3階以下」
    const up = core.match(/^(\d)\s*階以上$/);
    if (up) {
      const n = Number(up[1]) - 1;
      const lo = cc.find((c) => new RegExp(`${n}\\s*階(?:以下|まで)`).test(c));
      if (lo) return { clause, core, grounded: true, via: "floor_max", evidence: lo };
    }
    if (core.length < 2) return { clause, core, grounded: false, via: "no_root" };
    const isNg = (c: string) => strengthOf(c)?.strength === "ng" || NG_MARK_RE.test(c.replace(core, ""));
    const hit = cc.find((c) => hasAll(c, core) && isNg(c)) ?? customerSentences(texts).find((c) => hasAll(c, core) && isNg(c));
    if (!hit) return { clause, core, grounded: false, via: "no_root" };
    if (SOFT_RE.test(hit) && !/絶対|必須|必ず/.test(hit)) return { clause, core, grounded: false, via: "soft", evidence: hit };
    return { clause, core, grounded: true, via: "customer_ng", evidence: hit };
  });
}

/** 効かせてよい NG の欄（芯ありだけ・判断しない時は元のまま）。スイッチ NG_POINTS_GROUNDED（既定 off）で呼ぶ側が使う */
export function groundedNgPoints(ngPoints: string | null | undefined, customerTexts: ReadonlyArray<string | null | undefined>): string | null {
  if (!ngPoints) return null;
  const g = groundNgPoints(ngPoints, customerTexts);
  if (g.every((x) => x.grounded === null)) return ngPoints;
  const kept = g.filter((x) => x.grounded === true).map((x) => x.clause);
  return kept.length ? kept.join("、") : null;
}

export function ngPointsGroundedOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("NG_POINTS_GROUNDED", env, STAGE_OFF);
}
