// npx tsx scripts/lib/__tests__/owner-question-principles.test.ts
// 2027-01-01 統括役（#2005 (5'')）: 聞く前に設計知見の決めを引いた印の自己点検（合成の値だけ・DB なし・LLM なし）
import { KB_MARK_RE, PRINCIPLE_MAX, PRINCIPLE_MIN_SIM, hasKbMark, kbMarkIds, kbMarkOf, kbMarkTally, principleCandidatesOf, withKbMark } from "../owner-question-principles";
import { parseVerdictText } from "../../../app/lib/second-takeuchi-records";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };
const id = (h: string) => `${h}-0000-4000-8000-000000000000`;

// --- 候補の選び方 ---
const hits = [
  { id: id("aaaaaaaa"), title: "【決定】清掃中の部屋の入居日は管理会社に確認", priority: 1, raw: 0.52 },
  { id: id("bbbbbbbb"), title: "【絶対・最優先】人だけが知る情報は AIX", priority: 0, raw: 0.41 },
  { id: id("cccccccc"), title: "実装の知見（P2）", priority: 2, raw: 0.9 },
  { id: id("dddddddd"), title: "遠い決め", priority: 1, raw: 0.39 },
  { id: id("aaaaaaaa"), title: "同じ id の2つ目", priority: 1, raw: 0.6 },
  { id: id("eeeeeeee"), title: "近さの無い決め", priority: 1, raw: null },
  { id: id("ffffffff"), title: "段の無い行", priority: undefined, raw: 0.8 },
  { id: id("11111111"), title: "三つ目の近い決め", priority: 1, raw: 0.45 },
];
const c = principleCandidatesOf(hits);
t("段 0・1 で近さ 0.40 以上だけ・同じ id は1つ・近い順（段で先にしない）・3つまで",
  PRINCIPLE_MIN_SIM === 0.4 && PRINCIPLE_MAX === 3 && c.length === 3 && c[0].id8 === "aaaaaaaa" && c[0].sim === 0.52 && c[1].id8 === "11111111" && c[2].id8 === "bbbbbbbb" && c[2].priority === 0, c);
t("P2・近さ不足・近さ無し・段無しは入れない", !principleCandidatesOf(hits, { max: 10 }).some((x) => ["cccccccc", "dddddddd", "eeeeeeee", "ffffffff"].includes(x.id8)), principleCandidatesOf(hits, { max: 10 }));
t("題の頭の札【…】を落とし、28字まで", c[0].title === "清掃中の部屋の入居日は管理会社に確認" && c.every((x) => x.title.length <= 28), c);
// 69749c06 の形: どの問いにも近い大きな P0（0.42）が、ずっと近い細かい決め（0.8）を押し出さない
const near = principleCandidatesOf([{ id: id("44444444"), title: "大きな P0", priority: 0, raw: 0.42 }, { id: id("55555555"), title: "細かい決め", priority: 1, raw: 0.8 }, { id: id("66666666"), title: "同じ近さの P1", priority: 1, raw: 0.42 }]);
t("大きな P0 より近い細かい P1 が先・同じ近さなら P0 が先", near.length === 3 && near[0].id8 === "55555555" && near[1].id8 === "44444444" && near[2].id8 === "66666666", near);
t("候補が無い時は空", principleCandidatesOf([]).length === 0 && principleCandidatesOf([{ id: id("22222222"), title: "x", priority: 2, raw: 0.99 }]).length === 0);

// --- 印 ---
t("印の形: 候補あり〔KB: id8 P段 題〕・無し〔KB: なし〕", kbMarkOf(c) === "〔KB: aaaaaaaa P1 清掃中の部屋の入居日は管理会社に確認・11111111 P1 三つ目の近い決め・bbbbbbbb P0 人だけが知る情報は AIX〕" && kbMarkOf([]) === "〔KB: なし〕", kbMarkOf(c));
const v0 = "予想: 約束の返信が先｜軸: 入居日の聞かれ方｜原則: 退去予定と同じ扱い｜自信: 中";
const v1 = withKbMark(v0, c)!;
const p1 = parseVerdictText(v1);
t("予想・軸・自信は変えず、原則の欄に元の原則＋印", !!p1 && p1.predicted === "約束の返信が先" && p1.axis === "入居日の聞かれ方" && p1.confidence === "中" && p1.principle.startsWith("退去予定と同じ扱い 〔KB: aaaaaaaa") && hasKbMark(v1), { v1, p1 });
t("印の id を読める（〔KB: なし〕は空）", JSON.stringify(kbMarkIds(v1)) === JSON.stringify(["aaaaaaaa", "11111111", "bbbbbbbb"]) && kbMarkIds(withKbMark(v0, [])).length === 0 && hasKbMark(withKbMark(v0, [])), kbMarkIds(v1));
const v2 = withKbMark(v1, [])!;
t("付け直すと前の印を置き換える（印は1つだけ）", (v2.match(/〔KB:/g) ?? []).length === 1 && v2.includes("〔KB: なし〕") && parseVerdictText(v2)?.principle === "退去予定と同じ扱い 〔KB: なし〕", v2);
t("読めない行・空は null（書かない）", withKbMark(null, c) === null && withKbMark("", c) === null && withKbMark("予想だけの文", c) === null);
t("元の原則が「なし」なら印だけ", parseVerdictText(withKbMark("予想: A｜軸: B｜原則: なし｜自信: 低", c))?.principle.startsWith("〔KB: aaaaaaaa") === true);
// 壊す入力: 題に「｜」「〕」があっても行が壊れない
const bad = principleCandidatesOf([{ id: id("33333333"), title: "区切り｜を含む〕題", priority: 1, raw: 0.7 }]);
const vb = withKbMark(v0, bad);
t("題の「｜」「〕」で行が壊れない（読める・印は1つ）", !!vb && !!parseVerdictText(vb) && KB_MARK_RE.test(vb) && kbMarkIds(vb)[0] === "33333333", vb);

// --- 数え ---
const tl = kbMarkTally([{ ai_verdict: v1 }, { ai_verdict: v2 }, { ai_verdict: v0 }, { ai_verdict: null }]);
t("数え: 印あり 2（候補あり 1）・印なし 1・予想の行が無い 1", tl.open === 4 && tl.marked === 2 && tl.withCand === 1 && tl.unmarked === 1 && tl.noVerdict === 1, tl);

console.log(process.exitCode ? `NG（${n}件中に失敗あり）` : `ok ${n}件`);
