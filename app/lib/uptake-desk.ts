// app/lib/uptake-desk.ts — こちらの直前の送信の受け取られ方を AIX の統括の状況のまとめへ事実の1行で（訴求の土台の「持つ→使う」をつなぐ・作業員A・2026-11-30）
//
// 受け持ち表の 訴求（n.appeal）は「持つ read.uptake 済・使う conductor.aix_desk 欠け」。ブレインは同じ呼び出しで our_send_uptake
//   （BRAIN_OUR_SEND_UPTAKE・既定 on）を読んでいるのに、AIX の統括（runAixCommander）の状況のまとめに入っていなかった。
//   UPTAKE_TO_AIX_DESK（既定 off・段階で読む）: AIX の番だけ、受け取られ方を事実の1行で足す。どのボタンにせよ・次の一手は書かない
//   （道筋の SUBSTATE_FACT_LINE と同じやり方）。こちらの文の抜き出し（part）は入れない＝種類・受け取られ方・刺さり方・刺さった点だけ。印 uptake_desk
// 統括役の決め 11/30: 取り出しを aix_desk の前に移す（同じ値・プロンプトとキャッシュは変えない）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { OUR_SEND_PART_LABEL, UPTAKE_LABEL, type OurSendUptakeRow } from "./our-send-uptake";

type Env = Record<string, string | undefined>;
export const uptakeToAixDeskOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("UPTAKE_TO_AIX_DESK", env, STAGE_OFF);

const DEGREE_LABEL: Record<string, string> = { curious: "気になる", strong: "かなり", decide: "決めたい" };

/** 事実の1行（空なら ""）。部分は5つまで（normalizeOurSendUptake と同じ） */
export function uptakeDeskLine(rows: readonly OurSendUptakeRow[] | null | undefined): string {
  if (!rows?.length) return "";
  const parts = rows.slice(0, 5).map((r) => {
    const hook = r.hook === "hooked" ? `（刺さった${r.point ? `: ${r.point}` : ""}${r.degree ? `・${DEGREE_LABEL[r.degree] ?? r.degree}` : ""}）`
      : r.hook === "not_hooked" ? `（刺さらなかった${r.point ? `: ${r.point}` : ""}）` : "";
    return `${OUR_SEND_PART_LABEL[r.kind]}＝${UPTAKE_LABEL[r.uptake]}${hook}`;
  });
  return `直前のこちらの送信の受け取られ方（事実だけ）: ${parts.join("／")}`;
}
