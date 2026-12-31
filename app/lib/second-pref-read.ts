// app/lib/second-pref-read.ts — お客様が自分で「第N希望」と書いた条件を読む（純関数・DB も重い部品も import しない＝画面からも読める）
//
// 2026-12-27 統括役（竹内さん 12/27 0時台「第二希望ある日つはちゃんと条件一覧のところにわけていれるように　いま拡張ツール側では第二希望ない人でも
//   第二希望探すようになってしまっているばぐがおきている　第二希望がない人は第二希望があると誤解させないようにする」・KB 8438b72d／577c3f0e／493462d9）。
//   本番（12/27 0時台・読むだけ）: 会話の全部で、お客様が条件の第2希望を書いたのは2人だけ。
//     ・後の発言「（間取り）が第1希望 どこも無ければ（間取り）が第2希望でお願いします」＝言葉が後ろに付く形
//     ・フォームのエリアの欄「第一希望 （駅）〜（駅） 第二希望 （駅）、（駅） 第三希望 （駅）周辺」＝言葉が前に付く形
//   その2人は、平らな列に第1と第2が1つに混ざり（間取りの列は逆の意味の「（第2の間取り）以外」）、段2は無いか家賃の+1万だけだった。
//
// ■ 決まり（推測で足さない）
//   1. 「第N希望」（N＝1〜3・全角・漢数字も）の言葉だけを見る。「第2候補」は物件の順位に使われる（本番の5件は全部物件の名前）ので見ない。
//   2. 「第一希望の物件」「第2希望のお部屋」の様に「の」が続く物は物件の話＝見ない。
//   3. 言葉が後ろ（「1DKが第1希望」）: 「が・は・を・も」の前の句が値。前の値の終わりから（最初の値は文の頭か句点・改行の後から）読み、
//      頭の「どこも無ければ」「なければ」等のつなぎは外す。
//      言葉が前（「第一希望 A」「第2希望は1K」）: 言葉の後から次の言葉・句点・改行・①〜⑳・【 まで。尻の「です」「でお願いします」等は外す。
//   4. 第2（か第3）の言葉が1つも無い時は読まない（「第1希望は1DK」だけでは第二希望を作らない）。
//   5. 「第二希望は特にない」「第2希望はなし」＝第二希望は無いとお客様が言った（secondNone）。読めなかった・時間切れは無いと決めない（呼ぶ側が unknown にする）。
//   6. 値の項目（間取り・家賃・広さ・徒歩・築年数・エリア）は字の形で分ける（1つの値に複数の項目があれば全部）。どれにも当たらない値は項目なし（呼ぶ側は使わない）。
//   7. rest＝言葉と値を外した残りの字（第一の読みに使う＝第二の値を第一に混ぜない）。

export type RankNo = 1 | 2 | 3;
export type RankSeg = { rank: RankNo; text: string; label: string; shape: "after" | "before" };
export type RankItem = "floor_plan" | "rent" | "floor_area" | "walk" | "building_age" | "area";
export type RankRead = {
  /** 第N希望の値（出てきた順） */
  segs: RankSeg[];
  /** 言葉と値を外した残りの字（第一の読みに使う） */
  rest: string;
  /** 「第二希望は特にない」等＝お客様が第二希望は無いと言った */
  secondNone: boolean;
};

const DIGIT: Record<string, RankNo> = { "1": 1, "１": 1, "一": 1, "2": 2, "２": 2, "二": 2, "3": 3, "３": 3, "三": 3 };
/** 「第N希望」の言葉（N＝1〜3） */
export const RANK_LABEL_RE = /第\s*([1１一2２二3３三])\s*希望/g;
/** 言葉が後ろに付く形の印（値と言葉の間の助詞） */
const AFTER_PARTICLE_RE = /(?:が|は|を|も)\s*$/;
/** 値の頭のつなぎ（「どこも無ければ1K」の「どこも無ければ」） */
const LEAD_CONNECTOR_RE = /^[\s、,。・]*(?:(?:どこも|どれも|それも|もし|万が一)?\s*(?:無ければ|なければ|無かったら|なかったら|無い場合(?:は)?|ない場合(?:は)?|難しければ|厳しければ|だめなら|ダメなら)|次に|その次(?:が|は)?|もしくは|または|それ以外(?:は|なら)?|あとは|後は|です(?=[、,\s　])|で(?=[、,\s　]))\s*[、,]?\s*/;
/** 値の尻の言い方（「です」「でお願いします」） */
const TAIL_RE = /\s*(?:で(?:お願い(?:いた)?(?:します|致します|したいです)?|探して(?:ください|下さい|ほしいです)?|大丈夫です|いいです|良いです)|をお願い(?:いた)?(?:します|致します)|が(?:いい|良い)(?:です)?|にしたいです|でしょうか|です(?:ね|よ)?|になります|と考えています|と思っています|希望です|希望)?[\s。、,.!！?？♪]*$/;
/** 値の終わり（句点・改行・丸数字・【） */
const HARD_STOP_RE = /[。\n\r]|[①-⑳]|【/;
/** 最初の「後ろの形」の値の頭（文の切れ目） */
const SENTENCE_CUT_RE = /[。\n\r！!？?]/g;
/** 「第二希望は特にない」 */
const NONE_RE = /^(?:は|が|も)?\s*(?:特に|とくに|今のところ|今は)?\s*(?:なし|無し|ない(?:です)?|無い(?:です)?|ありません|ございません|無しです|なしです)/;

/** 値の項目（字の形・1つの値に複数あれば全部） */
export function rankItemsOf(text: string): RankItem[] {
  const t = String(text ?? "").normalize("NFKC");
  const out: RankItem[] = [];
  if (/(?:^|[^0-9])[1-5]\s*(?:S?LDK|SDK|DK|K|R)(?![a-z])|ワンルーム/i.test(t)) out.push("floor_plan");
  if (/\d+(?:\.\d+)?\s*万(?:円)?|\d{2,3},\d{3}\s*円|\d{5,7}\s*円/.test(t)) out.push("rent");
  if (/\d+(?:\.\d+)?\s*(?:帖|畳|㎡|平米|m2|m²)/i.test(t)) out.push("floor_area");
  if (/徒歩|歩いて/.test(t)) out.push("walk");
  if (/築/.test(t)) out.push("building_age");
  // エリア: 駅・区・市・町・線・エリア・周辺の字（字の形だけ＝駅の表は呼ぶ側の読みで確かめる）
  if (/駅|[^\d]区|^区|市|町|線|沿い|エリア|周辺|付近|あたり|辺り|方面/.test(t.replace(/(?:徒歩|歩いて)\s*\d+\s*分/g, ""))) out.push("area");
  return out;
}

const cleanVal = (s: string) => s.replace(/[\s)）\]】」』]+$/, "").replace(TAIL_RE, "").replace(/^[\s、,:：=＝→⇒(（「『]+/, "").replace(/[\s、,・(（]+$/, "").trim();

/**
 * 「第N希望」を読む（純関数）。第2か第3の言葉（か「第二希望は無い」）が無ければ null（第一だけの言い方では第二希望を作らない）。
 */
export function readRankLabels(text: string | null | undefined): RankRead | null {
  const src = String(text ?? "");
  if (!src) return null;
  const hits: Array<{ rank: RankNo; start: number; end: number; label: string }> = [];
  for (const m of src.matchAll(RANK_LABEL_RE)) {
    const start = m.index ?? 0, end = start + m[0].length;
    if (/^\s*の/.test(src.slice(end))) continue; // 「第一希望の物件」＝物件の話
    hits.push({ rank: DIGIT[m[1]], start, end, label: m[0] });
  }
  if (!hits.some((h) => h.rank >= 2)) return null;
  const segs: RankSeg[] = [];
  const spans: Array<[number, number]> = [];
  let secondNone = false;
  let cursor = 0;
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    const before = src.slice(cursor, h.start);
    const beforeVal = before.replace(AFTER_PARTICLE_RE, "");
    if (AFTER_PARTICLE_RE.test(before) && cleanVal(beforeVal.replace(LEAD_CONNECTOR_RE, "")).length > 0) {
      // 言葉が後ろ: 「1DKが第1希望」。最初の値は文の切れ目の後から（前の文は第一の読みの字に残す）
      let vStart = cursor;
      if (i === 0 || cursor === 0) {
        let last = -1;
        for (const m of beforeVal.matchAll(SENTENCE_CUT_RE)) last = m.index ?? last;
        if (last >= 0) vStart = cursor + last + 1;
      }
      const val = cleanVal(src.slice(vStart, h.start).replace(AFTER_PARTICLE_RE, "").replace(LEAD_CONNECTOR_RE, ""));
      if (val) segs.push({ rank: h.rank, text: val, label: h.label, shape: "after" });
      spans.push([vStart, h.end]);
      cursor = h.end;
      continue;
    }
    // 言葉が前: 「第一希望 A」— 言葉の後から次の言葉・句点・改行・丸数字・【 まで
    const nextStart = i + 1 < hits.length ? hits[i + 1].start : src.length;
    let after = src.slice(h.end, nextStart);
    const stop = after.search(HARD_STOP_RE);
    if (stop >= 0) after = after.slice(0, stop);
    // 次の言葉が後ろの形（「第1希望は1DK、1Kが第2希望」）なら、次の値の句はこの値に入れない
    if (stop < 0 && i + 1 < hits.length && AFTER_PARTICLE_RE.test(after)) {
      const c = Math.max(after.lastIndexOf("、"), after.lastIndexOf(","), after.lastIndexOf("　"), after.lastIndexOf(" "));
      if (c > 0) after = after.slice(0, c);
    }
    const body = after.replace(/^\s*(?:は|が|を|：|:|=|＝|→|⇒)\s*/, "");
    if (h.rank >= 2 && NONE_RE.test(body.trim())) secondNone = true;
    else {
      const val = cleanVal(body);
      if (val) segs.push({ rank: h.rank, text: val, label: h.label, shape: "before" });
    }
    spans.push([h.start, h.end + after.length]);
    cursor = h.end + after.length;
  }
  if (!segs.some((s) => s.rank >= 2) && !secondNone) return null;
  // 残りの字（言葉と値を外す）。後ろの形の値の後の尻（「でお願いします」）は残りから落とす
  let rest = "";
  let at = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) { if (a > at) rest += src.slice(at, a) + " "; at = Math.max(at, b); }
  if (at < src.length) rest += src.slice(at);
  rest = rest.replace(/^\s*(?:で(?:お願い(?:いた)?(?:します|致します))|です|お願いします)[\s。！!]*/, "").replace(/[(（]\s*[)）]/g, "").replace(/[(（「『]\s*$/, "").replace(/\s+/g, " ").trim();
  return { segs, rest, secondNone };
}

/** 段ごとの字（第1・第2・第3）をまとめる（同じ段が2回出たら「・」でつなぐ） */
export function rankTextsOf(r: RankRead | null): { first: string | null; second: string | null; third: string | null } {
  const join = (n: RankNo) => { const xs = (r?.segs ?? []).filter((s) => s.rank === n).map((s) => s.text); return xs.length ? xs.join("・") : null; };
  return { first: join(1), second: join(2), third: join(3) };
}
