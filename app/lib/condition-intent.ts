import Anthropic from "@anthropic-ai/sdk";
import { detectConditionExpansion } from "@/app/lib/condition-expansion";
import { condMergeAddKeepOn } from "@/app/lib/condition-merge";

/**
 * 2026-12-09 作業員E (a)（COND_MERGE_ADD_KEEP 既定 off）: 広げる問いの形。本番30日で3日以内に戻った書き込みの文
 *   （「広めのワンルームや1kとかならどうですか？」「八戸ノ里まで広げると…出ますかね」「ほか、西宮市の下辺りで…あったりしますか」
 *   「1LDKを望むと家賃はどれぐらいあがりますか？」）は、スタッフが全部「〜も含めて」で足していた＝ADD。差し替えの語がある時は使わない
 */
export function widenQuestionCue(text: string): string | null {
  const t = String(text ?? "").normalize("NFKC");
  const m = t.match(/(?:とか|や[^。!?？\n]{0,10}?)?(?:なら|だったら|でしたら)(?:どう|いかが|あります|ありませ|出ます|ござい)/)
    ?? t.match(/まで\s*(?:広げ|拡げ|伸ばし|延ばし)(?:ると|たら|れば)/)
    ?? t.match(/^(?:ほか|他|ほかに|他に)[、,\s]/)
    ?? t.match(/(?:を望むと|にすると|にしたら|だと)[^。!?？\n]{0,8}?(?:家賃|いくら|どれ(?:ぐらい|くらい)|相場)/);
  return m ? m[0] : null;
}

export type ConditionIntent = "FORMAL" | "ADD" | "REPLACE" | "EXCLUDE";

export type IntentResult = {
  intent: ConditionIntent;
  excludeTargets?: string[]; // EXCLUDE時: 除外すべきエリア名リスト
  confidence: "keyword" | "ai";
};

// ── キーワードで即判定（AIコスト0） ─────────────────────────────────────────
export function classifyByKeywords(text: string, existingArea?: string | null): IntentResult | null {
  // 丸数字2個以上 → 正式フォーマット
  const circled = (text.match(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮]/g) ?? []).length;
  if (circled >= 2) return { intent: "FORMAL", confidence: "keyword" };

  // EXCLUDE: 除外意図キーワード
  const excludePatterns = ["は無し", "はなし", "以外", "やめ", "NG", "除外", "抜い", "外して", "キャンセル"];
  if (excludePatterns.some((k) => text.includes(k))) {
    const targets = extractExcludeTargets(text, existingArea);
    return { intent: "EXCLUDE", excludeTargets: targets, confidence: "keyword" };
  }

  // ADD: 追加意図キーワード
  const addPatterns = ["追加", "も見たい", "も含め", "も検討", "プラス", "も良い", "もOK", "も可", "もあり", "もお願い", "もいいです", "も希望"];
  if (addPatterns.some((k) => text.includes(k))) return { intent: "ADD", confidence: "keyword" };
  // REPLACE: 差し替え意図キーワード
  const replacePatterns = ["じゃなくて", "ではなく", "に変えて", "に変更", "やっぱり", "にしてほしい"];
  if (replacePatterns.some((k) => text.includes(k))) return { intent: "REPLACE", confidence: "keyword" };
  if (condMergeAddKeepOn() && widenQuestionCue(text)) return { intent: "ADD", confidence: "keyword" }; // 2026-12-09 作業員E (a)

  // 2026-09-30（YUMA の入口テスト）: 「天満橋の方にも広げて探してもらえますか」は上の語に当たらず AI で REPLACE に倒れ、
  //   希望エリア「福島・野田・中津」が「天満橋」に置き換わった。追加・許容の言い方は condition-expansion（実データ 36件で作った決定論）で決める（差し替えの語がある時は上の REPLACE が先）
  if (/にも\s*(?:広げ|拡げ)/.test(text) || detectConditionExpansion(text).expanded) return { intent: "ADD", confidence: "keyword" };


  return null; // 判定不能 → AI分類へ
}

function extractExcludeTargets(text: string, existingArea: string | null | undefined): string[] {
  if (!existingArea) return [];
  // 既存エリアを区切り文字で分割し、テキストに含まれるものを除外対象とする
  const areas = existingArea.split(/[・、,\s]+/).filter(Boolean);
  return areas.filter((a) => text.includes(a));
}

// ── 判定不能時: Claude Haikuで分類（max_tokens: 10 で激安） ─────────────────
export async function classifyByAI(
  anthropic: Anthropic,
  text: string,
  existingArea?: string | null,
): Promise<IntentResult> {
  const prompt = `お客さんからの物件条件メッセージの意図を判定してください。
現在設定中のエリア: ${existingArea ?? "（未設定）"}
メッセージ: 「${text}」

以下の1単語のみで回答（他の文字は一切不要）:
- ADD（既存条件に追加する）
- REPLACE（既存条件の一部を差し替える）
- EXCLUDE（既存条件の一部を除外・NG化する）`;

  try {
    const res = await anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 10,
      // 2026-09-14: 省略すると思考した時に 10 の枠を思考が使い、content[0] が思考ブロック＝空文字 → 常に REPLACE になる
      thinking: { type: "disabled" },
      messages: [{ role: "user", content: prompt }],
    });
    const raw =
      (res.content?.[0] as { type: string; text?: string })?.text?.trim().toUpperCase() ?? "";
    if (raw.includes("ADD")) return { intent: "ADD", confidence: "ai" };
    if (raw.includes("EXCLUDE")) {
      const targets = extractExcludeTargets(text, existingArea);
      return { intent: "EXCLUDE", excludeTargets: targets, confidence: "ai" };
    }
    return { intent: "REPLACE", confidence: "ai" };
  } catch {
    // フォールバック: REPLACEは最も安全（既存条件を過剰に上書きしない）
    return { intent: "REPLACE", confidence: "ai" };
  }
}
