// app/lib/root-cause-reconnect.ts — 根本の層で「①読み違い」と出た番から、竹内さん（スタッフ）の送った文の「読み」を取り出し、
//   判断の手本（brain-judge-examples.ts の JudgeExample）に渡せる形にする（純関数・DB も fetch も LLM も持たない）
//
// 2026-12-10 作業員F（統括役 19:11・竹内さん「ブレインの連携も俺の基準のようによみとれるようにちゃんと連携させるようにする」）:
//   root-cause-diff（scripts/root-cause-diff.ts・app/lib/root-cause-diff.ts）は、直して送った番の差を 読み違い/材料/上書き/生成/最終チェック/言い回し に分ける。
//   読み違い（layer=read）の番は、ブレインの方向そのものが竹内さんの一手と違った番＝ブレインに「竹内さんならどう読んだか」を返す番。
//   読み＝ ①受け入れ方（受け止めの一文があるか）②答えたか・確認を約束したか ③次の一手（その文の頭）④内覧へ進めたか（＋申込・押さえの提案か）。
//   ここは形を作るまで。つなぎ（手本のデータへ足す・材料へ入れる）は別。手本 v2 が外している場面（お礼・了承・検討中・その他＝JUDGE_EXAMPLE_SKIP_SCENES）は
//   入れる線を試験で決めるので、ここでは null を返す（作らない）。
import { moveOfText, moveOfDirection, partsOf, PART_JA, type Move, type Part, type Verdict } from "./root-cause-diff";
import { JUDGE_EXAMPLE_SKIP_SCENES, type JudgeExample } from "./brain-judge-examples";
import type { ReplyScene } from "./reply-scene";

/** 竹内さん（スタッフ）の送った文の読み */
export type StaffRead = Move & {
  /** 受け止めの一文（頭40字・無ければ null） */
  acceptText: string | null;
  /** 次の一手の文（頭50字・無ければ null） */
  nextText: string | null;
};

const head = (s: string | undefined, n: number) => (s ? Array.from(s.replace(/\s+/g, " ").trim()).slice(0, n).join("") : null);

/** 送った文の読み（決定論・root-cause-diff の部分の分け方と同じ） */
export function staffReadOf(sent: string): StaffRead {
  const P = partsOf(sent);
  return { ...moveOfText(sent), acceptText: head(P.get("accept")?.[0], 40), nextText: head(P.get("next")?.[0] ?? P.get("proposal")?.[0], 50) };
}

/** 手の短い書き方（「受け止め→答えた・内覧へ」の形） */
export function moveLabel(m: Move | null): string {
  if (!m) return "方向なし";
  const mode = m.mode === "promise" ? "確認を約束した" : m.mode === "answer" ? "その場で答えた" : "答え・約束なし";
  const tail = [m.viewing ? "内覧へ進めた" : "", m.proposal ? "申込・押さえを勧めた" : ""].filter(Boolean);
  return `${m.accept ? "受け止め→" : ""}${mode}${tail.length ? `・${tail.join("・")}` : ""}`;
}
/** 竹内さんの読みの書き方（手＋次の一手の文） */
export function staffReadLabel(r: StaffRead): string {
  return `${moveLabel(r)}${r.nextText ? `（次の一手「${r.nextText}」）` : ""}`;
}

/** つなぎ戻しの1行（exam-cache/root-cause/reconnect-<day>.json の形） */
export type ReconnectRow = {
  key: string; conv: string; at: string; scene: ReplyScene;
  customer: string; brain: string; actual: string;
  part: Part; layer: "read";
  writer: JudgeExample["writer"];
};

/**
 * 読み違いの番 → つなぎ戻しの行（読み違いの差が無い・場面が手本の外・お客様の文が空の時は null）。
 * customer / sent / brainDir は呼ぶ側で伏せた（maskText）文を渡す。conv は頭8字に切る。
 */
export function reconnectRowOf(i: {
  conv: string; at: string; scene: ReplyScene; customer: string; brainDir: string | null; sent: string;
  verdicts: ReadonlyArray<Pick<Verdict, "layer" | "key" | "part">>; writer?: JudgeExample["writer"];
}): ReconnectRow | null {
  const v = i.verdicts.find((x) => x.layer === "read");
  if (!v || JUDGE_EXAMPLE_SKIP_SCENES.has(i.scene)) return null;
  const customer = head(i.customer, 120);
  if (!customer || !String(i.sent ?? "").trim()) return null;
  return {
    key: v.key, conv: String(i.conv).slice(0, 8), at: i.at, scene: i.scene, customer,
    brain: moveLabel(moveOfDirection(i.brainDir)), actual: staffReadLabel(staffReadOf(i.sent)),
    part: v.part, layer: "read", writer: i.writer ?? "unknown",
  };
}

/** つなぎ戻しの行 → 判断の手本の形（返信の番どうしの読みの差。道の差は見張りの手本が持つ） */
export function toJudgeExample(r: ReconnectRow, fp?: string[]): JudgeExample {
  return {
    conv: r.conv, at: r.at, scene: r.scene, customer: r.customer,
    state: `根本の層: 読み違い（${PART_JA[r.part]}）`,
    brain: `返信（${r.brain}）`, actual: `返信（${r.actual}）`,
    reason: `read:${r.key.replace(/^read:/, "")}`, writer: r.writer, ...(fp?.length ? { fp } : {}),
  };
}
