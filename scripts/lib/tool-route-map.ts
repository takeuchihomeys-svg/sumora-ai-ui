// scripts/lib/tool-route-map.ts — 道具（スイッチ）の道筋の地図（純関数・LLM なし・作業員L・2026-11-29）
// 竹内さん 11/29「道具の道筋の地図は特に細分化して作りこむ・かなり強いものにするために」（統括役の頼み）。申込までの地図と同じ形
//   （駅・細かい状態・分かれ道・次の一手・ゴール）。駅の名前は作業員A の自動返信の地図（auto:*）とそろえた（key は tool:<駅>・状態は <駅>.<状態>・毎朝の数は toolmap:*）。
//   今ある表をつなぐだけ（スイッチの一生 switch-life・台帳・試験の土台 exam-foundation・つながりの表 switch-links・段階の名簿・本番の段・on の後の見張り）。
//   既定は記録だけ（判断や本番の動きは変えない）。

export const TOOL_STATIONS = [
  { key: "tool:built", no: 1, ja: "作った" },
  { key: "tool:marked", no: 2, ja: "印" },
  { key: "tool:linked", no: 3, ja: "つながり" },
  { key: "tool:eff", no: 4, ja: "効く問題" },
  { key: "tool:exam", no: 5, ja: "試験" },
  { key: "tool:staged", no: 6, ja: "段階で読む形" },
  { key: "tool:prod", no: 7, ja: "本番" },
  { key: "tool:watch", no: 8, ja: "本番の見張り" },
  { key: "tool:settled", no: 9, ja: "決まった" },
] as const;
export type ToolStation = (typeof TOOL_STATIONS)[number]["key"];

/** 部品1つの材料（作る側の表から決まった計算で集める） */
export type ToolPart = {
  sw: string;
  ledgerId?: number | null; ledgerStage?: string | null; owner?: string | null; updatedAt?: string | null;
  /** コードにある（読む所がある） */
  inCode: boolean;
  /** 記録・数えだけ（返信の文・AIX・ブレインの判断・お客様に見える物を変えない） */
  recordOnly: boolean;
  /** コードの既定の値（off／shadow／log／on 等） */
  codeDefault: string | null;
  mark: string | null;
  /** つながりの穴（switch-links の ①unused・②unreached の相手） */
  linkOff: string[];
  effN: number; guardN: number; noBaseN: number; flakyN?: number;
  /** 前の試験の分け（exam-foundation の last.cls） */
  lastExam: "決まった" | "比べた問題が少ない" | "基準なし" | "悪化あり" | "読めない" | null;
  queued?: boolean; claudeWait?: boolean;
  /** 段階の名簿にある */
  staged: boolean;
  /** 本番の段（rollout_overrides か env か既定）: off／yuma／pct／all／rolled_back */
  prod: "off" | "yuma" | "pct" | "all" | "rolled_back";
  /** on の後の本番の動き（on_after） */
  onAfter?: "ok" | "worse" | "few" | null;
  kbIds?: string[];
};
export type ToolPlace = { sw: string; station: ToolStation; state: string; next: string; who: string; back: ToolStation | null; why: string; days: number | null; links: string[]; ledgerId: number | null; kbIds: string[] };

// "staged"（段階で読む・既定の段は名簿と本番の段で決まる）と shadow・log は「本番で on」と数えない
const isOn = (v: string | null) => !!v && !["off", "0", "false", "", "?", "なし", "staged", "shadow", "log"].includes(v.trim().toLowerCase());

/** 分かれ道と次の一手（駅.状態 → 次の一手・戻り道）。決まった計算で持つ */
export const TOOL_NEXT: Record<string, { next: string; back: ToolStation | null }> = {
  "tool:built.missing": { next: "コードに読む所が無い＝退役か配線（台帳だけに名前が残る）", back: null },
  "tool:marked.no_mark": { next: "材料に入った番に material_marks の印を足し、SWITCH_TARGET_MARK へ", back: null },
  "tool:linked.partner_off": { next: "相手のスイッチと同じ組で試す（SWITCH_LINK_COMBO）", back: null },
  "tool:eff.eff0": { next: "効く問題を足す（過去の LINE から場面の番を拾い brain-exam-add）", back: "tool:marked" },
  "tool:eff.eff1_2": { next: "効く問題をあと少し足す（3問以上に）", back: null },
  "tool:eff.no_guard": { next: "守りの問題を足す（効かない場面の番）", back: null },
  "tool:eff.no_base": { next: "基準の回を作る（EXAM_AUTO_BASELINE）", back: null },
  "tool:exam.not_run": { next: "試験の組を積む（EXAM_AUTO_QUEUE）", back: null },
  "tool:exam.queued": { next: "流れるのを待つ", back: null },
  "tool:exam.no_reach": { next: "材料が届いていない＝印か問題を見直す", back: "tool:marked" },
  "tool:exam.few": { next: "比べた問題が少ない＝問題を足すか回数を増やす", back: "tool:eff" },
  "tool:exam.no_base": { next: "基準の回を作ってから読み直す", back: "tool:eff" },
  "tool:exam.worse": { next: "悪化した問題の原因を分ける組へ（揺れを除いて読み直す）", back: "tool:eff" },
  "tool:exam.claude_wait": { next: "最後の Claude の確かめを積む（場面ごとに1〜2回）", back: null },
  "tool:staged.not_listed": { next: "段階で読む形に移す（今の答えと同じ defaultStage）", back: null },
  "tool:prod.off": { next: "YUMA で確かめてから pct の段へ（rollout_overrides）", back: null },
  "tool:prod.yuma": { next: "pct の段へ", back: null },
  "tool:prod.pct": { next: "見張りで悪化0なら all へ", back: null },
  "tool:prod.rolled_back": { next: "戻された原因を読む（rollout-watch の記録）", back: "tool:exam" },
  "tool:watch.worse": { next: "本番で悪化＝戻して原因を分ける", back: "tool:exam" },
  "tool:watch.few": { next: "on の後の数がそろうのを待つ", back: null },
  "tool:settled.on": { next: "（ゴール）既定 on に移す・台帳を on/done に", back: null },
  "tool:settled.retired": { next: "（ゴール）退役", back: null },
  "tool:settled.owner_wait": { next: "竹内さんの答えを待つ", back: null },
  "tool:settled.blocked": { next: "台帳の止まっている訳を解く", back: null },
};

/** 部品1つの今の駅（純関数）: 下の駅から順に、満たしていない最初の駅で止まる */
export function toolPlaceOf(p: ToolPart, nowMs: number): ToolPlace {
  const days = p.updatedAt ? Math.floor((nowMs - Date.parse(p.updatedAt)) / 86_400_000) : null;
  const mk = (station: ToolStation, state: string, why: string): ToolPlace => {
    const n = TOOL_NEXT[`${station}.${state}`] ?? { next: "", back: null };
    return { sw: p.sw, station, state, next: n.next, who: p.owner ?? "統括役", back: n.back, why, days, links: p.linkOff, ledgerId: p.ledgerId ?? null, kbIds: p.kbIds ?? [] };
  };
  const st = (p.ledgerStage ?? "").trim();
  if (st === "dropped") return mk("tool:settled", "retired", "台帳で退役");
  if (st === "waiting_owner") return mk("tool:settled", "owner_wait", "台帳で竹内さん待ち");
  // 台帳で on・done の物は、読み方の拾いが外れていてもコードにある（数の読み AUTO_STAR_BULK_CHUNK など）
  // 台帳で作り終えた・作っている物は、読み方の拾いが外れていてもコードにある（数の読み・const v = (env.X ?? …) の形など）
  if (!p.inCode && !["on", "done", "building", "testing", "blocked", "passed"].includes(st)) return mk("tool:built", "missing", "コードに読む所が無い");
  if (st === "blocked") return mk("tool:settled", "blocked", "台帳で止まっている（訳は台帳の blocker）");
  const prodOn = p.prod === "all" || (p.prod === "off" && isOn(p.codeDefault)) || (p.prod === "off" && !p.inCode && (st === "on" || st === "done"));
  // 本番で動いている物は見張りの駅から（印・試験は後から足しても良いが、今は動いている）
  if (prodOn || p.prod === "pct" || p.prod === "yuma" || p.prod === "rolled_back") {
    if (p.prod === "rolled_back") return mk("tool:prod", "rolled_back", "本番で戻された");
    if (p.prod === "pct" || p.prod === "yuma") return mk("tool:prod", p.prod, `本番は ${p.prod} の段`);
    if (p.recordOnly) return mk("tool:settled", "on", "記録だけ・本番で on");
    if (p.onAfter === "worse") return mk("tool:watch", "worse", "on の後の本番で悪化");
    if (p.onAfter !== "ok") return mk("tool:watch", "few", "on の後の本番の数が足りない");
    return mk("tool:settled", "on", "本番で on・見張りで悪化なし");
  }
  if (!p.recordOnly) {
    if (!p.mark) return mk("tool:marked", "no_mark", "材料の印が無い");
    if (p.linkOff.length) return mk("tool:linked", "partner_off", `相手が off: ${p.linkOff.join("・")}`);
    if (p.effN === 0) return mk("tool:eff", "eff0", "効く問題が0");
    if (p.effN < 3) return mk("tool:eff", "eff1_2", `効く問題が ${p.effN}`);
    if (p.lastExam === null) {
      if (!p.guardN) return mk("tool:eff", "no_guard", "守りの問題が無い");
      if (p.noBaseN) return mk("tool:eff", "no_base", `基準の無い問題 ${p.noBaseN}`);
      return mk("tool:exam", p.queued ? "queued" : "not_run", p.queued ? "積んだ" : "試験がまだ");
    }
    if (p.lastExam === "悪化あり") return mk("tool:exam", "worse", "確かな悪化あり");
    if (p.lastExam === "比べた問題が少ない") return mk("tool:exam", "few", "比べた問題が少ない");
    if (p.lastExam === "基準なし") return mk("tool:exam", "no_base", "基準の回が無い");
    if (p.lastExam === "読めない") return mk("tool:exam", "no_reach", "結果が読めない");
    if (p.claudeWait) return mk("tool:exam", "claude_wait", "Claude の確かめ待ち");
  } else if (p.linkOff.length) return mk("tool:linked", "partner_off", `相手が off: ${p.linkOff.join("・")}`);
  if (!p.staged) return mk("tool:staged", "not_listed", "段階の名簿に無い");
  return mk("tool:prod", "off", p.recordOnly ? "記録だけ・本番はまだ off" : "試験で悪化0・本番はまだ off");
}

/** 朝の1枚の1行（駅ごとの部品の数・止まっている上位3・ゴールの数） */
export function toolMapMorningLine(places: ReadonlyArray<ToolPlace>): string {
  const c = new Map<string, number>(); for (const p of places) c.set(p.station, (c.get(p.station) ?? 0) + 1);
  const goal = places.filter((p) => p.station === "tool:settled" && (p.state === "on" || p.state === "retired")).length;
  const stuck = places.filter((p) => p.station !== "tool:settled" && p.days != null).sort((a, b) => (b.days ?? 0) - (a.days ?? 0)).slice(0, 3);
  return `- 道具の道筋の地図（部品 ${places.length}）: ${TOOL_STATIONS.map((s) => `${s.ja} ${c.get(s.key) ?? 0}`).join("・")}｜ゴール ${goal}｜止まっている上位 ${stuck.map((p) => `${p.sw}（${p.station.replace("tool:", "")}.${p.state}・${p.days}日）`).join("・") || "なし"}`;
}
/** quality_daily の行（toolmap:station:<駅>:n・toolmap:move_days:<駅>＝その駅の部品の日数の中央値） */
export function toolMapQualityRows(places: ReadonlyArray<ToolPlace>, day: string, source: string) {
  return TOOL_STATIONS.flatMap((s) => {
    const xs = places.filter((p) => p.station === s.key);
    const ds = xs.map((p) => p.days).filter((d): d is number => d != null).sort((a, b) => a - b);
    const med = ds.length ? ds[Math.floor(ds.length / 2)] : null;
    const k = s.key.replace("tool:", "");
    return [{ day, scope: "all", metric: `toolmap:station:${k}:n`, value: xs.length, n: xs.length, source }, { day, scope: "all", metric: `toolmap:move_days:${k}`, value: med, n: ds.length, source }];
  });
}
/** 台帳の段との食い違い（地図の駅から出した段と台帳の段が違う部品） */
/** 台帳の段が地図の駅と食い違うか（done は on より先・blocked はそのまま・testing は試験の駅より前でも積んだ印として許す） */
export function ledgerStageMismatch(p: ToolPlace, ledgerStage: string): boolean {
  const m = ledgerStageOf(p);
  if (ledgerStage === m) return false;
  if (m === "on" && ledgerStage === "done") return false;
  if (p.state === "blocked" && ledgerStage === "blocked") return false;
  return true;
}
export function ledgerStageOf(p: ToolPlace): string {
  if (p.state === "blocked") return "blocked";
  if (p.station === "tool:settled") return p.state === "retired" ? "dropped" : p.state === "owner_wait" ? "waiting_owner" : "on";
  if (p.station === "tool:prod" || p.station === "tool:watch") return p.state === "off" ? "passed" : "on";
  if (p.station === "tool:exam" && p.state === "queued") return "testing";
  return "built_off";
}
