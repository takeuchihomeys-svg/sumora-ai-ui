// scripts/lib/duty-placed.ts — 受け持ち表の行を、流れの置き場（scripts/lib/flow-placement）と連携の地図（app/lib/linkage-map）から自動で作る（純・LLM/DB なし）
//
// 2027-01-02 統括役（台帳 #2253・竹内さん 01/02「オフをオンにするところ…今の土台とか連携とかちゃんとできるようになってるんか」・KB 180ef0ef）。
//   見つけた穴（01/02 14時・本番の DB とコードで数えた）: 作ったまま off の名あり 175本のうち、試験に通った後の関所を全部通れる形は 56本だけ。
//   一番多い訳は「受け持ち表に行が無い」67本（12/08 以降に作った物は行が無いと自動で on にしない・KB b250ded1）。行は手で2つの表（部品の表＋土台の下）に書く決まりで、書き忘れが溜まっていた。
//   67本は全部、流れの置き場の表（1本1行・作った時に書く決まり）か連携の地図の行に載っていた（どこにも無い物 0）＝同じ事を2か所に書かせていた。
// 理解の書面（CLAUDE.md 8）
//   ① 形: 分かれ道。手で書いた行（部品の表＋土台の下）が先 → 無ければ流れの置き場から土台を決める → それも無ければ連携の地図の行の土台 → どれも無い物だけ関所で止まる。
//   ② 前提: 入口は置き場の表と地図（どちらも棚卸し audit-flow-canon が「置けない物」を数える）。出口は段上げの関所（switch-duty-gate）と毎朝の部品の数え（audit-conductor-ownership）。
//   ③ 入れ物: 受け持ち表の行に placed（自動で載せたスイッチの名）の欄を足す。partKeys は手で書いた部品だけ（「部品は全部どれか1つの土台の下」の試験をそのまま保つ）。
//   ④ 言い直し: 「統括が数えない部品は on にしない」は変えない。数えるための行を、人が2回書かなくても出来るようにする。
import { FLOW_PLACEMENT, type PlaceId } from "./flow-placement";
import { LINKAGE_MAP, type StageId } from "../../app/lib/linkage-map";
import { OWN_ROWS, type OwnRow } from "../../app/lib/conductor-ownership";

/** 流れの置き場 → 土台（同じ手の部品が手で書いた表でどの土台の下にあるかに合わせた・統括役 01/02） */
export const PLACE_TO_DUTY: Readonly<Record<PlaceId, string>> = {
  aixmeta_rag: "n.flex", // 手本・決めを状況で引く（kb_situation・rag_examples と同じ）
  situation: "route.now", // 今の状況の読み（seven_fields・viewing_confirmed_ack と同じ）
  brain_read: "n.asks", // 今の番の読み・材料の条件（asks_map と同じ）
  map_pos: "route.now", tree: "route.path", goal: "route.path",
  check_order: "n.flex", // 確かめの順は臨機応変の「使う」（conductor.check_order）
  act: "route.path", // 返信か AIX か・組と順番（search_now_keep_aix・tiers_keep_pickup_aix と同じ）
  writer: "l.writer_reach", writer_aix: "l.writer_reach", check: "l.writer_reach",
  next: "n.lessons", tool: "n.appeal", staff: "l.writer_reach", ops: "l.intake_reach",
  aixmeta_writeback: "n.lessons", // ⑦ 次の番の ⓪ の鍵に書き戻す（地図の段 next と同じ）
};
/** 連携の地図の段 → 土台（行がどの土台の段にも出ていない時だけ使う） */
export const LINK_STAGE_TO_DUTY: Readonly<Record<StageId, string>> = {
  in: "l.intake_reach", read: "n.asks", staff: "l.writer_reach", conductor: "l.intake_reach", combo: "route.path" /* 組の段＝一手と同じ */, rag: "n.flex", writer: "l.writer_reach", check: "l.writer_reach",
  sent: "l.writer_reach", next: "n.lessons", tool_cond: "n.appeal", tool_rank: "n.appeal", tool_api: "n.appeal", tool_react: "n.appeal", bridge: "l.writer_reach",
};

type DutyBase = { id: string; have: readonly string[]; use: readonly string[]; reflect: readonly string[] };
type LinkLite = { id: string; stage: string; switches?: readonly string[] };

/** 土台の id → 自動で載せるスイッチの名（純関数）。置き場の表が先・地図の行は土台の段に出ていればその土台、無ければ段の表 */
export function placedByDuty(duty: readonly DutyBase[], placement: Readonly<Record<string, string>> = FLOW_PLACEMENT, links: readonly LinkLite[] = LINKAGE_MAP as unknown as readonly LinkLite[]): Map<string, string[]> {
  const ids = new Set(duty.map((d) => d.id));
  const out = new Map<string, string[]>();
  const seen = new Set<string>();
  const put = (id: string | undefined, sw: string) => { if (!id || !ids.has(id) || seen.has(sw)) return; seen.add(sw); out.set(id, [...(out.get(id) ?? []), sw]); };
  for (const [sw, place] of Object.entries(placement)) put((PLACE_TO_DUTY as Record<string, string>)[place], sw);
  for (const l of links) for (const sw of l.switches ?? []) {
    const d = duty.find((x) => [...x.have, ...x.use, ...x.reflect].includes(l.id));
    put(d?.id ?? (LINK_STAGE_TO_DUTY as Record<string, string>)[l.stage], sw);
  }
  return out;
}

const namesSwitch = (name: string, sw: string) => new RegExp(`(?:^|[^A-Z0-9_])${sw}(?:[^A-Z0-9_]|$)`).test(name);
/** 毎朝の部品の数えに足す行: 材料の印があるのに手で書いた行の無いスイッチ（印ごとに1行）。載せただけで数えない、を作らないため */
export function placedOwnRows(targetMark: Readonly<Record<string, string>>, own: readonly OwnRow[] = OWN_ROWS): OwnRow[] {
  const marks = new Set(own.map((r) => r.mark).filter((x): x is string => !!x));
  const keys = new Set(own.map((r) => r.key));
  const out: OwnRow[] = [];
  for (const [sw, mark] of Object.entries(targetMark)) {
    if (marks.has(mark) || keys.has(mark) || own.some((r) => namesSwitch(r.name, sw))) continue;
    marks.add(mark); keys.add(mark);
    out.push({ key: mark, name: `${sw}（流れの置き場から自動）`, owner: "自動", mark });
  }
  return out;
}
