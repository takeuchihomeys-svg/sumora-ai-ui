// app/lib/desk-card-screening-watch.ts — AIX の担当の札（aix_desk_cards）が審査の事情の網に当たるかの見張り（純関数・記録だけ）
// 2026-12-15 作業員W2（統括役・exam-null-sensitive-1213 の続き・DESK_CARD_SCREENING_WATCH 既定 off）
//   札は週1の cron（/api/cron/aix-desk-cards）で設計知見の題と竹内さんの送信から作り直される。札に「名義貸し」等の語が入ると、
//   aix_desk_consult の本文が網（llm-alt-provider・screening-sensitive）に当たって DeepSeek に出せず、試験（deepseek-all）では止まって null になる。
//   12/10 作業員C の取り除く表（screening-static-texts-extra.ts）は一字一句の一致なので、KB の題や札の作り方が変わると黙って外れる
//   （実際に 12/14 の作り直しで「竹内さんの決定: 名義貸し…」の行は札から消えた＝今は当たらないが、別の題が入れば気づけない）。
//   → 札を作り直した時に、網に当たる行を数えて cron の記録に残す。札の本文は出さない（鍵・語・区分・行の種類だけ）。
//   行の種類: kb_title（設計知見の題の行＝こちらの決まった文）・staff_example（「竹内さんの番: 客「…」」＝お客様の実際の文。本物の事情の時がある）・other。
//   こちらの文（kb_title・other＝ボタンやピッカーの決まった行）で取り除く表に入っていない当たりが「黙って網の null に戻る」候補（表に足すか、言い換えるかを人が決める）。答えは変えない。
//   12/15 の札（12/14 作り直し）: mgmt_screening の入力欄の行と題の行の「外国籍」が当たり、表に無い（12/13 の晩に当たった「名義貸し」の代わり）
import { screeningSensitiveSignal, type ScreeningSensitiveCategory } from "./screening-sensitive";
import { stripScreeningStaticTexts } from "./screening-static-texts";
import { stripScreeningStaticExtra } from "./screening-static-texts-extra";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export function deskCardScreeningWatchOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("DESK_CARD_SCREENING_WATCH", env);
}

export type DeskCardLineKind = "kb_title" | "staff_example" | "other";
export type DeskCardScreeningHit = {
  key: string;
  category: ScreeningSensitiveCategory;
  /** 当たった語（網の決まった語だけ・16字まで） */
  word: string;
  kind: DeskCardLineKind;
  /** 取り除く表（SCREENING_STATIC_TEXTS_EXTRA）を on にすると外れるか */
  coveredByExtra: boolean;
};

// 設計知見の id（頭8字）か「竹内さんの決定」「【決定】」で始まる題の行
const KB_TITLE_RE = /(?:^|[\s／/])[0-9a-f]{8}\s|竹内さんの決定|【(?:決定|絶対・最優先)】/;
const STAFF_EXAMPLE_RE = /^\s*竹内さんの番|客「/;

export function deskCardLineKind(line: string): DeskCardLineKind {
  if (STAFF_EXAMPLE_RE.test(line)) return "staff_example";
  if (KB_TITLE_RE.test(line)) return "kb_title";
  return "other";
}

/** 札ごと・行ごとに網を当てる（網と同じく決まりの文を取り除いてから・EXTRA は off の時の当たりを見る＝本番の今の動き） */
export function deskCardScreeningHits(cards: ReadonlyArray<{ key: string; text: string | null | undefined }>): DeskCardScreeningHit[] {
  const out: DeskCardScreeningHit[] = [];
  for (const c of cards) {
    for (const line of String(c.text ?? "").split("\n")) {
      const base = stripScreeningStaticTexts(line);
      const hit = screeningSensitiveSignal(base);
      if (!hit) continue;
      const covered = !screeningSensitiveSignal(stripScreeningStaticExtra(base, true));
      out.push({ key: c.key, category: hit.category, word: hit.word.slice(0, 16), kind: deskCardLineKind(line), coveredByExtra: covered });
    }
  }
  return out;
}

/** cron の記録に残す要約（本文なし） */
/** ownTextUncovered: こちらの文（題の行・ボタンやピッカーの決まった行）で、取り除く表でも外れない当たり＝黙って網の null に戻る候補 */
export function deskCardScreeningSummary(hits: ReadonlyArray<DeskCardScreeningHit>): { hits: number; ownTextUncovered: number; staffExample: number; items: DeskCardScreeningHit[] } {
  return {
    hits: hits.length,
    ownTextUncovered: hits.filter((h) => h.kind !== "staff_example" && !h.coveredByExtra).length,
    staffExample: hits.filter((h) => h.kind === "staff_example").length,
    items: hits.slice(0, 20),
  };
}

/**
 * 朝の1行（self-improve・既定 on・記録だけ・DESK_CARD_SCREENING_MORNING=off で止まる）。
 *   今の札を読んで当てる（cron の DESK_CARD_SCREENING_WATCH が off でも見える）。こちらの文で表に無い当たりが1つでもあれば 🔴。
 *   週1の作り直しで KB の題や札の作り方が変わり、取り除く表から黙って外れた時に朝に気づくため（12/14 の作り直しで「名義貸し」→「外国籍」に移った）
 */
export function deskCardScreeningMorningOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("DESK_CARD_SCREENING_MORNING", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}
export function deskCardScreeningMorningLine(s: ReturnType<typeof deskCardScreeningSummary>, o: { cards: number; generatedAt: string | null }): string {
  const own = s.items.filter((h) => h.kind !== "staff_example" && !h.coveredByExtra);
  const head = `${own.length ? "🔴 " : ""}札の審査の事情の網: 札 ${o.cards}枚（作り直し ${String(o.generatedAt ?? "?").slice(5, 16)}）・こちらの文で表に無い当たり ${s.ownTextUncovered}・竹内さんの番 ${s.staffExample}`;
  if (!own.length) return `- ${head}`;
  const detail = own.slice(0, 3).map((h) => `${h.key}「${h.word}」(${h.kind})`).join("・");
  return `- ${head}｜${detail}｜試験の aix_desk_consult が網の null になる→ screening-static-texts-extra.ts の表に足すか言い換える（scripts/check-desk-card-screening.ts）`;
}
