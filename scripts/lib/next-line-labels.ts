// scripts/lib/next-line-labels.ts — 判断の後の記録 digest.nl（次に来やすい通の種類の上位2つを「・」でつないだ文字）を種類の名前に戻す（台帳 #1761・純関数・LLM 0・DB 0）
//
// 2026-12-26 03時台 作業員W2（台帳 #1761「次の予想が当たったかを毎朝数える」の前に、数え方の穴を直す）:
//   理解の書面 ① 形: 順に行う手（文字を名前に戻す → 実際の次の通の種類が入ったかを数える）。
//   ② 前提: digest.nl は REACTION_JA の名前を「・」でつないだ文字（本番 14日 437行: お礼・了承・質問 208／質問・返事なし 72／お礼・了承・その他 60 …）。
//      名前そのものに「・」を含む種類が3つある（thanks＝お礼・了承・stall＝止まる・検討・proceed＝内覧・申込へ進む）。scripts/audit-next-line-ready.ts は「・」で割っていた
//      ＝「お礼・了承」が「お礼」「了承」に割れて、次の通が お礼・了承 の番（一番多い種類）は当たりに数えられなかった（物差しの NEXT_LINE_BASE は配列なので正しく数えていた
//      ＝備えの当たりだけが低く出て「同じ2つの物差しより弱い」に見えていた）。
//      例外: 一覧に無い名前（これから種類が増えた時）は「・」までを1つとして残す・空は空の配列・配列で来た時はそのまま。
//   ③ 入れ物: 文字の形（brain-core の書く形）は変えない。読む側だけ名前の一覧の長い順に頭から当てる。
//   ④ 言い直し: 「上位2つの文字を種類の名前の一覧で切って読み、実際の次の通の種類が2つに入ったかを正しく数える」。
import { REACTION_JA } from "../../app/lib/customer-reaction-predict";

const LABELS: readonly string[] = [...new Set(Object.values(REACTION_JA))].sort((a, b) => b.length - a.length);

/** digest.nl → 種類の名前の並び（純関数） */
export function nextLineLabelsOf(nl: unknown, labels: readonly string[] = LABELS): string[] {
  if (Array.isArray(nl)) return nl.map((x) => String(x ?? "").trim()).filter(Boolean);
  const s = String(nl ?? "").trim();
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "・") { i++; continue; }
    const hit = labels.find((l) => s.startsWith(l, i) && (i + l.length === s.length || s[i + l.length] === "・"));
    if (hit) { out.push(hit); i += hit.length; continue; }
    const j = s.indexOf("・", i);
    const seg = (j < 0 ? s.slice(i) : s.slice(i, j)).trim();
    if (seg) out.push(seg);
    i = j < 0 ? s.length : j + 1;
  }
  return out;
}
