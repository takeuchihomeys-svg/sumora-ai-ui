// scripts/lib/ledger-dedup.ts — 台帳（work_items）に足す前の重ね防止（純関数）
//
// 2026-12-10 作業員F（統括役の頼み・朝の点検「二重の台帳の行 21」の根本）:
//   brain-reach の「連携: 届いていない <SWITCH>」は毎朝同じ題で足されていた（ROUTE_SUBSTATE_ALSO_AT が #1019・#1032・#1051・#1077）。
//   原因: 重ね防止の「開いた題」を switch_name のある行だけから作っていた（.not("switch_name","is",null)）のに、足す行には switch_name を入れない
//   → 足した行が次の朝の「開いた題」に入らず、毎朝もう1行足していた。
//   直し: 開いた行（dropped・done 以外）を switch_name の有無に関わらず読み、題の頭（「（」の前）か switch_name が同じ物があれば足さずに next_step を更新する。
export type OpenRow = { id: number; title: string; stage: string; switch_name?: string | null; next_step?: string | null };

/** 題の頭（「（」の前・空白を1つに）。「連携: 届いていない ROUTE_X（本番に入って7日で…）」→「連携: 届いていない ROUTE_X」 */
export function titleHeadOf(title: string): string {
  return String(title ?? "").split("（")[0].replace(/\s+/g, " ").trim();
}
/** 題の頭がこれより短い時は頭で重ねない（「記録に残らない」「週の学び」のような短い頭で中身の違う行を寄せない・統括役 12/10） */
export const HEAD_MIN_CHARS = 12;
export const headMergeable = (head: string) => head.length >= HEAD_MIN_CHARS;
export const isOpenStage = (stage: string) => stage !== "done" && stage !== "dropped";

/**
 * 足そうとしている行と重なる開いた行。題の頭が同じ物を先に・無ければ switch_name が同じ物（題の頭が同じ札で始まる物を先に）。無ければ null
 */
export function findOpenDuplicate(rows: ReadonlyArray<OpenRow>, add: { title: string; switchName?: string | null }): OpenRow | null {
  const open = rows.filter((r) => isOpenStage(r.stage));
  const head = titleHeadOf(add.title);
  // 頭が短い時は題の全文が同じ物だけに重ねる
  const full = String(add.title ?? "").replace(/\s/g, "");
  const same = (r: OpenRow) => (headMergeable(head) ? titleHeadOf(r.title) === head : r.title.replace(/\s/g, "") === full);
  const byHead = open.filter(same).sort((a, b) => a.id - b.id);
  if (byHead.length) return byHead[0];
  const sw = String(add.switchName ?? "").trim();
  if (!sw) return null;
  const tag = head.split(" ")[0];
  const bySw = open.filter((r) => String(r.switch_name ?? "").trim() === sw)
    .sort((a, b) => Number(titleHeadOf(b.title).startsWith(tag)) - Number(titleHeadOf(a.title).startsWith(tag)) || a.id - b.id);
  return bySw[0] ?? null;
}

/** 既にある next_step に今朝の一言を前に足す。同じ一言が既にあれば null（書かない＝毎朝同じ文で更新しない） */
export function mergeNextStep(old: string | null | undefined, add: string, day: string, cap = 1500): string | null {
  const prev = String(old ?? "").trim();
  const note = String(add ?? "").trim();
  if (!note || prev.includes(note)) return null;
  return `${day} ${note}${prev ? `／前: ${prev}` : ""}`.slice(0, cap);
}

/** 開いた行の重なり（題の全文から空白を除き小文字で同じ物）と、題の頭で同じ物の組（12/24 から system-check の「二重の台帳の行」は ledgerDupExtraOf＝この2つを合わせた数） */
export function duplicateGroups(rows: ReadonlyArray<OpenRow>): { byTitle: OpenRow[][]; byHead: OpenRow[][]; extraByTitle: number; extraByHead: number } {
  const open = rows.filter((r) => isOpenStage(r.stage));
  const group = (key: (r: OpenRow) => string) => {
    const m = new Map<string, OpenRow[]>();
    for (const r of open) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => a.id - b.id)).sort((a, b) => b.length - a.length || a[0].id - b[0].id);
  };
  const byTitle = group((r) => r.title.replace(/\s/g, "").toLowerCase());
  const byHead = group((r) => { const h = titleHeadOf(r.title); return headMergeable(h) ? h.replace(/\s/g, "").toLowerCase() : `#${r.id}`; });
  const extra = (gs: OpenRow[][]) => gs.reduce((a, g) => a + g.length - 1, 0);
  return { byTitle, byHead, extraByTitle: extra(byTitle), extraByHead: extra(byHead) };
}
