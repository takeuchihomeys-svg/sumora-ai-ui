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
//   - 2026-12-15 作業員W2（統括役・(a) 群の目読み 30人中12人の誤り）: お客様の文に核の語が見つからない（no_root）だけでは落とさない（grounded=null＝効かせる）。
//     NG の多くはヒアリングの用紙・電話・スタッフの書き取りから来ていてお客様の文に出ない（「収納が少ない物件」「面積が狭い物件」「1K（狭いため）」「築年数が古い物件はNG」
//     「バス利用不可」・保証会社の滞納歴）。落とすのは向きが逆（wish_polarity）・できれば（soft）・重なり（同じ核の節の2つ目）だけ。
//     向きが逆の読みを足した: 節の札 [不要]／[希望]・「〜OK」「〜でも可」「〜見たい」「〜での入居」で終わる節・「ペット無／飼育なし」・
//     お客様がその語を受け入れた（でもいい・なくても）／望んだ（希望・欲しい・指定）文・木造NG にお客様の「アパート」（cr029）。
//     言っていないだけの「ワンルーム」（cr037）は今後は効かせる（見分ける材料が無い＝落とすと本当の NG も落ちる）

import { strengthOf } from "./condition-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";

export type NgClauseGrounding = {
  clause: string;
  core: string;
  /** true＝芯あり（効かせる）／false＝芯なし（効かせない）／null＝文が無く判断しない */
  grounded: boolean | null;
  via: "customer_ng" | "floor_min" | "floor_max" | "bath_separate" | "soft" | "wish_polarity" | "no_root" | "no_text";
  /** 芯にしたお客様の節 */
  evidence?: string;
};

const nf = (s: string) => String(s ?? "").normalize("NFKC");
// 2026-12-12 作業員N（夜の当て直し・統括役）: 「和室が必要なくて」「西成区ってのが引っかかって」も NG の言い方（「なくても」は和らげ＝入れない）
const NG_MARK_RE = /NG|不可(?!能)|嫌|いや|避け|以外|ダメ|だめ|無理|除外|×|❌|(?:は|が)?(?:なし|無し|ない)|なく(?!て?も)|不要|いらない|要らない|引っかか|抵抗|不便/;
/** 「じゃなくて壁式のカウンターでもいい」は受け入れ（NG ではない） */
const ACCEPT_RE = /でも(?:いい|良い|大丈夫|可|OK|構わ)/i;
/** 階の芯の和らげ（「希望」は和らげにしない＝1階NG ⇔ 2階以上 と同じ） */
const FLOOR_SOFT_RE = /できれば|出来れば|なるべく|できたら|出来たら/;
/** 漢数字の階（「二階以上」）を数字に */
const KANJI_NUM: Record<string, string> = { 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9" };
const digitsOf = (s: string) => s.replace(/[一二三四五六七八九](?=\s*(?:階|F))/g, (c) => KANJI_NUM[c] ?? c);
/** お客様の節の「N階以上」「N階から上」「最低N階」の N（無ければ null） */
export function floorMinOf(c: string): number | null {
  const t = digitsOf(nf(c));
  const m = t.match(/(\d{1,2})\s*(?:階|F)\s*(?:以上|から上|より上)/i) ?? t.match(/最低\s*(\d{1,2})\s*(?:階|F)/i);
  return m ? Number(m[1]) : null;
}
/** バス・トイレ同室（ユニットバス・3点ユニット）の NG ⇔ お客様の「バストイレ別」「ユニットバスではなく」 */
const BATH_SAME_CORE_RE = /(?:バス|風呂)・?トイレ(?:同室|一緒)|ユニットバス|[3三]点ユニット/;
const BATH_SEPARATE_RE = /(?:バス|お?風呂)・?(?:と)?トイレ(?:が)?(?:別|セパレート)|トイレ(?:と)?(?:お?風呂|バス)(?:が)?別|ユニットバス(?:では|じゃ)?(?:なく|ない|NG|嫌|不可|❌)/;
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
    // 2026-12-12 作業員N: 「堺エリアNG」→「堺」（お客様は「堺はなしですね」）
    .replace(/(?:エリア|方面|地域|周辺|沿線|沿い)$/, "")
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
    if (/^ペット/.test(core) && cc.some((c) => /^ペット(?:は)?(?:なし|無し|無|不要|いない|飼わない)$/.test(c))) {
      return { clause, core, grounded: false, via: "wish_polarity", evidence: cc.find((c) => /^ペット/.test(c)) };
    }
    // 1階NG ⇔ 2階以上（竹内さんの決め 12/02）
    if (/^1\s*階/.test(core) || /^一階/.test(core)) {
      const f1 = cc.find((c) => /(?:1|１|一)\s*階/.test(c) && NG_MARK_RE.test(c.replace(/(?:1|１|一)\s*階/, "")));
      if (f1) return SOFT_RE.test(f1) ? { clause, core, grounded: false, via: "soft", evidence: f1 } : { clause, core, grounded: true, via: "customer_ng", evidence: f1 };
      const f2 = cc.find((c) => (floorMinOf(c) ?? 0) >= 2); // 2026-12-12 作業員N: 「3階以上」「2階から上」「最低5階」も 1階NG の芯
      if (f2) return { clause, core, grounded: true, via: "floor_min", evidence: f2 };
      return { clause, core, grounded: null, via: "no_root" };
    }
    // 「4階以上NG」⇔「3階以下」
    const up = core.match(/^(\d)\s*階以上$/);
    if (up) {
      const n = Number(up[1]) - 1;
      const lo = cc.find((c) => new RegExp(`${n}\\s*階(?:以下|まで)`).test(c));
      if (lo) return { clause, core, grounded: true, via: "floor_max", evidence: lo };
    }
    // 2026-12-12 作業員N: 「3階未満NG」「5階未満」⇔「3階以上」「最低5階」・「4階以下NG」⇔「5階以上」
    const below = digitsOf(core).match(/^(\d{1,2})\s*階(未満|以下)$/);
    if (below) {
      const need = Number(below[1]) + (below[2] === "以下" ? 1 : 0);
      const fms = cc.filter((c) => (floorMinOf(c) ?? 0) >= need);
      const hard = fms.find((c) => !FLOOR_SOFT_RE.test(c));
      if (hard) return { clause, core, grounded: true, via: "floor_min", evidence: hard };
      if (fms.length) return { clause, core, grounded: false, via: "soft", evidence: fms[0] };
    }
    // 2026-12-12 作業員N: バス・トイレ同室の NG ⇔ バストイレ別（1階NG ⇔ 2階以上 と同じ言い換え）
    if (BATH_SAME_CORE_RE.test(core)) {
      const bs = cc.find((c) => BATH_SEPARATE_RE.test(c));
      if (bs) return { clause, core, grounded: true, via: "bath_separate", evidence: bs };
    }
    // 2026-12-12 作業員N: 「エレベーターなし」の NG ⇔「エレベーターないのできつい」（核の「なし」と文の「ない」）
    const baseNashi = core.match(/^(.{2,})(?:なし|無し)$/)?.[1];
    if (baseNashi && !/^(?:敷|礼|保証人|初期費用|仲介|手数料|ペット)/.test(baseNashi)) {
      const bn = cc.find((c) => c.includes(baseNashi) && /ない|無い|なし|無し|NG|嫌|きつ|❌|×/.test(c.replace(baseNashi, "")) && !/なくても|無くても/.test(c));
      if (bn) return SOFT_RE.test(bn) && !/絶対|必須|必ず/.test(bn) ? { clause, core, grounded: false, via: "soft", evidence: bn } : { clause, core, grounded: true, via: "customer_ng", evidence: bn };
    }
    // 2026-12-12 作業員N: 和室NG ⇔「和室のないお部屋希望」「和室が必要なくて」（「希望」は和らげにしない）
    if (/^和室/.test(core)) {
      const was = cc.filter((c) => /和室/.test(c) && /(?:なし|無し|ない|なく(?!て?も)|不要|いらな|要らな|NG|❌|×|嫌|避け)/.test(c.replace(/和室/, "")) && !ACCEPT_RE.test(c));
      const wa = was.find((c) => !FLOOR_SOFT_RE.test(c));
      if (wa) return { clause, core, grounded: true, via: "customer_ng", evidence: wa };
      if (was.length) return { clause, core, grounded: false, via: "soft", evidence: was[0] };
    }
    // 2026-12-12 作業員N: 1字の地名（「堺エリアNG」→「堺」・お客様「堺はなしですね」）は漢字1字だけ通す
    if (core.length < 2 && !/^[一-龯]$/.test(core)) return { clause, core, grounded: null, via: "no_root" };
    const isNg = (c: string) => !ACCEPT_RE.test(c) && (strengthOf(c)?.strength === "ng" || NG_MARK_RE.test(c.replace(core, "")));
    // 2026-12-12 作業員N:「西天満より北」⇔「西天満より上」（地図の北＝上・南＝下の言い方）
    const cores = [core, ...(/より[北南]/.test(core) ? [core.replace(/より北/, "より上").replace(/より南/, "より下")] : [])].map((x) => x.replace(/の$/, ""));
    const has = (c: string) => cores.some((k) => hasAll(c, k));
    const isNgAny = (c: string) => !ACCEPT_RE.test(c) && (strengthOf(c)?.strength === "ng" || cores.some((k) => c.includes(k) && NG_MARK_RE.test(c.replace(k, ""))) || isNg(c));
    // 2026-12-12 作業員N: 改行で切れた続き（「神崎川はすんでましたが\n不便だったので」）は、1通の中の隣り合う2行を1つにして見る
    const linePairs = texts.flatMap((x) => { const ls = nf(x).split(/\n/).map((l) => stripLabel(l.trim()).trim()).filter(Boolean); return ls.slice(1).map((l, i) => `${ls[i]} ${l}`); });
    const hit = cc.find((c) => has(c) && isNgAny(c)) ?? customerSentences(texts).find((c) => has(c) && isNgAny(c)) ?? linePairs.find((c) => has(c) && isNgAny(c));
    if (!hit) {
      // 2026-12-15 作業員W2: 芯が無いだけでは落とさない。向きが逆と読める時だけ落とす（上の決まり）
      const bare = nf(clause).replace(/[([][^)\]]*[)\]]/g, "").trim();
      if (/\[(?:不要|希望)\]/.test(nf(clause)) || /(?:OK|(?:でも|なら)可|でもいい|見たい|での入居)$/i.test(bare)) return { clause, core, grounded: false, via: "wish_polarity" };
      if (/^ペット(?:の)?(?:飼育)?(?:は)?(?:なし|無し|無|不要|いない|飼わない)$/.test(core)) return { clause, core, grounded: false, via: "wish_polarity" };
      const all = [...cc, ...customerSentences(texts)];
      const acc = all.find((c) => (has(c) || (!!baseNashi && c.includes(baseNashi))) && (ACCEPT_RE.test(c) || /(?:なく|無く|じゃなく|でなく)ても/.test(c)));
      if (acc) return { clause, core, grounded: false, via: "wish_polarity", evidence: acc };
      const want = all.find((c) => has(c) && /希望|欲しい|ほしい|がいい|が良い|指定/.test(c) && !cores.some((k) => NG_MARK_RE.test(c.replace(k, ""))));
      // 「スライドドアではない方が良い」（615be271）は打ち消しの望み＝向きは合っていて和らげ（soft）。「〜が希望」だけが向きが逆
      if (want) return /(?:では|じゃ)?ない方が|(?:では|じゃ)ない(?:のが|ほうが)/.test(want) ? { clause, core, grounded: false, via: "soft", evidence: want } : { clause, core, grounded: false, via: "wish_polarity", evidence: want };
      const apt = core === "木造" ? cc.find((c) => /アパート/.test(c) && !NG_MARK_RE.test(c.replace(/アパート/g, ""))) : undefined;
      if (apt) return { clause, core, grounded: false, via: "wish_polarity", evidence: apt };
      return { clause, core, grounded: null, via: "no_root" };
    }
    if (SOFT_RE.test(hit) && !/絶対|必須|必ず/.test(hit)) return { clause, core, grounded: false, via: "soft", evidence: hit };
    return { clause, core, grounded: true, via: "customer_ng", evidence: hit };
  });
}

/** 重なりの鍵（かっこを外した核から助詞・「物件」「部屋」を除く）: 「築年数が古い物件はNG」と「築年数が古い物件」・「〜駅に通いやすい場所」と「〜駅通いやすい場所」 */
export function dupKeyOf(clause: string): string {
  return ngCore(clause).replace(/(?:の)?(?:物件|部屋)$/, "").replace(/[にはがのをで\s]/g, "");
}

/** 効かせてよい NG の欄（芯ありだけ・判断しない時は元のまま）。スイッチ NG_POINTS_GROUNDED（既定 off）で呼ぶ側が使う */
export function groundedNgPoints(ngPoints: string | null | undefined, customerTexts: ReadonlyArray<string | null | undefined>): string | null {
  if (!ngPoints) return null;
  const g = groundNgPoints(ngPoints, customerTexts);
  if (g.every((x) => x.via === "no_text")) return ngPoints;
  // 2026-12-15 作業員W2: 判断しない節（no_root）も残す・同じ核の節の2つ目（重なり）は落とす。何も落ちない時は元の書き方のまま返す
  const seen = new Set<string>();
  const kept = g.filter((x) => x.grounded !== false).filter((x) => { const k = dupKeyOf(x.clause); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; }).map((x) => x.clause);
  if (kept.length === g.length) return ngPoints;
  return kept.length ? kept.join("、") : null;
}

export function ngPointsGroundedOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("NG_POINTS_GROUNDED", env, STAGE_OFF);
}
