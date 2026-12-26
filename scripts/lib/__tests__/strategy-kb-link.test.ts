// scripts/lib/__tests__/strategy-kb-link.test.ts — 設計知見と第2の竹内の考えを作戦の表の葉に結ぶ試験（台帳 #1681 ④・2026-12-25 作業員W1・純関数・合成の行だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/strategy-kb-link.test.ts（リポジトリの根から）
// 見る物: 第2の竹内の考えが全部結んであるか外す訳がある（増えたら穴）・id の形が第2の竹内と同じ・話題の見分け（ほかの地図は入れない）・
//   直に結ぶ／語で結ぶ（言い換えも）／駅の名だけでは結ばない・欄に結ぶ候補・穴（結び付かない決まり・決まりの無い葉）・朝の1行
import { kbTopicsOf, linkKbRow, kbLinkReportOf, kbLinkMorningLine, leafTermsOf, kbFieldLevelOf, type KbRow } from "../strategy-kb-link";
import { STRATEGY_THOUGHT_LINKS, STRATEGY_THOUGHT_ID_RE, thoughtUnlinked, strategyLeaf, STRATEGY_LEAVES } from "../../../app/lib/strategy-table";
import { seedThoughts } from "../second-takeuchi-thoughts";
import { ST2_THOUGHT_ID_RE } from "../../../app/lib/second-takeuchi-records";

let ok = 0;
let ng = 0;
const t = (name: string, cond: boolean, info?: unknown) => {
  if (cond) ok++;
  else { ng++; console.error(`NG ${name}`, info === undefined ? "" : JSON.stringify(info)); }
};

// ── 1. 第2の竹内の考え ──
{
  const seeds = seedThoughts().map((s) => s.id);
  t("考えの種は 30（軸9・原則10・足した11＝書き方4・順番7）", seeds.length === 30, seeds.length);
  t("考えは全部、葉に結んだか外す訳がある", thoughtUnlinked(seeds).length === 0, thoughtUnlinked(seeds));
  t("結んだ考えは全部、種に在る（古い id が残らない）", STRATEGY_THOUGHT_LINKS.every((x) => seeds.includes(x.id)), STRATEGY_THOUGHT_LINKS.filter((x) => !seeds.includes(x.id)).map((x) => x.id));
  t("考えの id の形は第2の竹内と同じ", STRATEGY_THOUGHT_ID_RE.source === ST2_THOUGHT_ID_RE.source);
  t("増えた考えは穴になる（書き方は外す）", JSON.stringify(thoughtUnlinked([...seeds, "or:new_order", "st:new_style"])) === JSON.stringify(["or:new_order"]));
  t("進める／待つの原則は進める／待つの欄に結ぶ", STRATEGY_THOUGHT_LINKS.filter((x) => x.id === "pr:move_next_step" || x.id === "pr:no_push").every((x) => x.field === "push"));
  const orders = STRATEGY_THOUGHT_LINKS.filter((x) => x.id.startsWith("or:"));
  t("順番の考えは全部、手の欄で葉に結ぶ（all にしない）", orders.length === seeds.filter((s) => s.startsWith("or:")).length && orders.every((x) => x.field === "moves" && x.leaves !== "all" && x.leaves.length >= 2), orders.filter((x) => x.field !== "moves" || x.leaves === "all").map((x) => x.id));
  // 2026-12-26 作業員W1（#1763・KB a033d71a）: 今の状況→今回返す事→次の予想 は、次（葉の next）が2つ以上に分かれる葉にだけ結ぶ＝次の予想が要る所
  {
    const sn = STRATEGY_THOUGHT_LINKS.find((x) => x.id === "or:situation_then_next");
    const ls: readonly string[] = sn && sn.leaves !== "all" ? sn.leaves : [];
    const notFork = ls.filter((id) => (strategyLeaf(id)?.next.length ?? 0) < 2);
    t("次の予想の考えは next が2つ以上の葉に結ぶ（1つしか無い葉・無い葉は結ばない）", !!sn && ls.length >= 2 && notFork.length === 0 && ls.every((id) => !!strategyLeaf(id)), notFork);
    const forks = STRATEGY_LEAVES.filter((l) => l.next.length >= 2).map((l) => l.id);
    t("次が分かれる葉は全部結んである（葉が増えたら穴）", forks.every((id) => ls.includes(id)), forks.filter((id) => !ls.includes(id)));
  }
}

// ── 2. 話題と語 ──
{
  t("話題: 地図", JSON.stringify(kbTopicsOf({ title: "地図の次の一手", tags: [] })) === JSON.stringify(["map", "strategy"]));
  t("話題: 申込までの地図でない地図は入れない（拡張の流れの地図・こだわりの地図）", kbTopicsOf({ title: "流れの地図の手順書", tags: [] }).length === 0 && kbTopicsOf({ title: "こだわりの地図で NG", tags: [] }).length === 0);
  t("話題: 札のピッカー", kbTopicsOf({ title: "x", tags: ["ピッカー"] }).includes("picker"));
  t("話題: 内覧か見積か", kbTopicsOf({ title: "見積の後は内覧へ", tags: null }).includes("view_or_estimate"));
  t("話題の無い行", kbTopicsOf({ title: "書き方の改行", tags: ["書き方"] }).length === 0);
  const ks = strategyLeaf("kr_silent");
  t("葉の語: 追客と分かれ道 音信不通", !!ks && leafTermsOf(ks).some((x) => x.term === "追客" && x.kind === "aix") && leafTermsOf(ks).some((x) => x.term === "音信不通" && x.kind === "branch"));
  t("欄: AIX の選び方", kbFieldLevelOf("AIX のボタンとピッカーの選び") === "moves_pick");
  t("欄: 書き手の誘導", kbFieldLevelOf("文の要素と誘導先") === "push_say");
  t("欄: 表の形", kbFieldLevelOf("地図は道筋") === "table");
  t("欄に当たらない", kbFieldLevelOf("関心の話") === null);
}

// ── 3. 1行を葉に結ぶ ──
{
  const row = (id: string, title: string, insight = "", priority = 1): KbRow => ({ id, title, insight, tags: [], priority });
  const d = linkKbRow(row("a8af7479-0000-0000-0000-000000000000", "内覧か見積かはブレイン判断"));
  t("直に結ぶ: 葉の kb 欄の id", d.direct.includes("va_invite") && d.direct.includes("ec_sheet"), d.direct);
  const s = linkKbRow(row("00000001-x", "音信不通は7日で追客する"));
  t("語で結ぶ: 分かれ道＋AIX の語 → 返事が止まった", s.links[0]?.leaf === "kr_silent" && s.links[0].score >= 6, s.links);
  const e = linkKbRow(row("00000002-x", "見積書を送った後の答え", "費用を気にする人には見積書"));
  t("語で結ぶ: 見積書 → 見積の葉", e.links.some((x) => x.leaf === "ec_sheet"), e.links);
  const p = linkKbRow(row("00000004-x", "AIX【物件について→入居日について】のピッカーの文の型"));
  t("言い換え: 物件について（物件確認した のボタン）→ 確かめた結果", p.links.some((x) => x.leaf === "cr_result"), p.links);
  const rk = linkKbRow(row("00000005-x", "申込状況について（何人待ち）の文・番手のご案内"));
  t("言い換え: 番手 → 番手で抑える", rk.links.some((x) => x.leaf === "hf_rank"), rk.links);
  const vi = linkKbRow(row("00000006-x", "退去予定の部屋で AIX【内覧誘導】を送る番"));
  t("前の名: 内覧誘導 → 内覧日調整の葉", vi.links.some((x) => x.leaf === "va_slots" || x.leaf === "va_invite"), vi.links);
  const st = linkKbRow(row("00000003-x", "内覧予定の駅の話"));
  t("駅の名だけでは結ばない（手・分かれ道・締めの語が要る）", st.links.length === 0 && st.direct.length === 0, st.links);
  t("結ぶのは一番の点から1点差まで・6つまで", e.links.every((x) => x.score >= (e.links[0]?.score ?? 0) - 1) && e.links.length <= 6);
}

// ── 4. 穴と朝の1行 ──
{
  const rows: KbRow[] = [
    { id: "a8af7479-aaaa", title: "内覧か見積かはブレイン判断・迷う時は内覧へ", insight: "", tags: [], priority: 1 },
    { id: "bbbbbbbb-0001", title: "関心の話（語なし）", insight: "", tags: [], priority: 1 },
    { id: "cccccccc-0002", title: "音信不通は7日で追客（作戦）", insight: "", tags: [], priority: 2 },
    { id: "dddddddd-0003", title: "話題の無い行", insight: "見積書", tags: [], priority: 1 },
    { id: "eeeeeeee-0004", title: "地図は道筋でブレインが考える（語なし）", insight: "", tags: [], priority: 1 },
    { id: "ffffffff-0005", title: "流れの地図の手順書（拡張）", insight: "", tags: [], priority: 1 },
  ];
  const r = kbLinkReportOf(rows);
  t("話題の行だけ数える（ほかの地図は話題の外）", r.rows === 6 && r.topicRows === 4, { rows: r.rows, topicRows: r.topicRows });
  t("結び付かない決まり（葉にも欄にも）", r.unlinked.length === 1 && r.unlinked[0].id8 === "bbbbbbbb" && r.unlinked[0].topics.includes("interest"), r.unlinked);
  t("欄に結ぶ候補（表の形）", r.byField.table.length === 1 && r.byField.table[0].id8 === "eeeeeeee", r.byField);
  t("話題の無い行の語は数えない（話題の外）", !r.byLeaf.ec_sheet.matched.some((x) => x.id8 === "dddddddd"));
  t("直に結んだ行", r.byLeaf.va_invite.direct.some((x) => x.id8 === "a8af7479"));
  t("P2 だけの葉は決まりの無い葉（P0〜P1 が無い）", r.ruleless.includes("kr_silent") && !r.bare.includes("kr_silent"), { ruleless: r.ruleless.includes("kr_silent"), bare: r.bare.includes("kr_silent") });
  t("何も無い葉は bare", r.bare.includes("kr_support"));
  t("話題ごとの数", r.byTopic.map.rows === 1 && r.byTopic.map.field === 1 && r.byTopic.strategy.rows === 1 && r.byTopic.strategy.leaf === 1 && r.byTopic.interest.rows === 1, r.byTopic);
  const line = kbLinkMorningLine(r, STRATEGY_LEAVES.length, { linked: 22, all: 26 });
  t("朝の1行", line.startsWith("作戦の表の決まり: 決まり（P0〜P1）のある葉 ") && line.includes("作戦の決まり 4 のうち葉に結ばない 2（欄に結ぶ候補 1・どこにも結ばない 1）") && line.includes("22/26"), line);
}

console.log(`strategy-kb-link: ${ok} ok / ${ng} ng`);
if (ng) process.exit(1);
