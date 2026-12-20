// app/lib/area-plan-line.ts — ブレインの材料のエリアの1行（純関数・2026-12-08 作業員D・統括役の頼み・既定 off・印 area_plan_line）
//
// 竹内さんの依頼（12/08・物件検索の条件整理）: desired_area を駅の表の token の列挙で書くようにした（desired-area-stations.ts）。
//   ブレインがエリアを「元の言い方」と「実際に探す駅」の両方で読み、読めなかった駅・所在地か駅か決め待ちの語はお客様に確かめられるように1行で渡す。
//   例「エリア: 大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）→ 探す駅 17（梅田・大阪・西梅田・北新地・中津・淀屋橋…）／読めなかった駅: 谷町四丁目（お客様に確かめる）」
// 決まり:
//   - 事実だけ（道の言葉・勧めは書かない）。材料は desired_area と other_requests の「エリアの元の言い方」「読めなかった駅」「エリア要確認」の行だけ
//   - 駅の列挙が無く（生の言い方のまま）、言い方から通勤型の駅が読める時は、その駅を「探す駅の案」として出す（customerAreaPlan＝検索と同じ読み）
//   - 何も足す事が無い（ただの区・駅1つ等で、読めない駅も決め待ちも無い）時は出さない（材料を増やさない）
// スイッチ AREA_PLAN_LINE（段で読む・既定 off・統括役が yuma から上げる）
import { customerAreaPlan } from "./area-want";
import { AREA_ORIGINAL_NOTE_HEAD, AREA_UNREAD_NOTE_HEAD } from "./desired-area-stations";
import { AREA_TOWN_PENDING_HEAD } from "./area-town-words";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const areaPlanLineOn = (env?: Env) => stagedOnGlobal("AREA_PLAN_LINE", env);
const SHOW = 8;

const noteOf = (other: string | null | undefined, head: string): string | null => {
  const l = String(other ?? "").split(/\r?\n/).map((x) => x.trim()).find((x) => x.startsWith(head));
  return l ? l.slice(head.length).trim() || null : null;
};
const isStationList = (s: string) => s.includes("・") && !/[、,（）()\s]/.test(s);

export function areaPlanLine(desiredArea: string | null | undefined, otherRequests: string | null | undefined, env?: Env): string | null {
  const area = String(desiredArea ?? "").trim();
  if (!area) return null;
  const original = noteOf(otherRequests, AREA_ORIGINAL_NOTE_HEAD);
  const unread = noteOf(otherRequests, AREA_UNREAD_NOTE_HEAD);
  const pending = noteOf(otherRequests, AREA_TOWN_PENDING_HEAD);
  let stations: string[] = [];
  let label = "探す駅";
  if (original && isStationList(area)) stations = area.split("・").filter(Boolean);
  else {
    const plan = customerAreaPlan(area, null, env);
    if (plan?.stations.length) { stations = plan.stations.map((s) => s.station); label = "探す駅の案"; }
  }
  if (!stations.length && !unread && !pending) return null;
  const head = original ?? area;
  const parts = [`エリア: ${head}`];
  if (stations.length) parts[0] += ` → ${label} ${stations.length}（${stations.slice(0, SHOW).join("・")}${stations.length > SHOW ? "…" : ""}）`;
  if (unread) parts.push(`読めなかった駅: ${unread}（お客様に確かめる）`);
  if (pending) parts.push(`所在地か駅か決め待ち: ${pending}（探し方は竹内さんの決め待ち）`);
  return parts.join("／");
}

/**
 * ブレイン（brain-core）から1文で呼ぶ形（brain-core の関数は大きすぎて分岐を足すと型の検査が止まる＝分岐はここに持つ）。
 * スイッチ off・申込以降・足す事が無い時は同じ text と空の marks を返す。失敗しても止めない
 */
export function areaPlanForBrain(
  pc: { desired_area?: string | null; other_requests?: string | null } | null | undefined,
  postApply: boolean,
  text: string,
  blocks: Array<{ key: string; text: string; from: "cs" | "route" | "intake" }>,
  env?: Env,
): { text: string; marks: Record<string, number> } {
  try {
    if (!areaPlanLineOn(env) || postApply) return { text, marks: {} };
    const ln = areaPlanLine(pc?.desired_area ?? null, pc?.other_requests ?? null, env);
    if (!ln) return { text, marks: {} };
    blocks.push({ key: "area_plan_line", text: ln, from: "cs" });
    return { text: `${text}${text ? "\n\n" : ""}${ln}`, marks: { area_plan_line: ln.length } };
  } catch (e) {
    console.warn("[brain-core] area plan line skipped:", e instanceof Error ? e.message : String(e));
    return { text, marks: {} };
  }
}
