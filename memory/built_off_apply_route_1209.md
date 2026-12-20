# built_off の振り分け: APPLY_ROUTE の4つ（2026-12-09 作業員C・統括役の頼み）

試験は流していない。スイッチも上げていない。読んだもの:
- コード: `app/lib/apply-route-next.ts`・`apply-route-map.ts`・`route-backplan.ts`・`brain-core.ts`（4850行あたり）
- 前の試験の記録: `.claude/exam-cache/exam-queue/results/results.md` と done の依頼の env
- off の合格: `.claude/exam-cache/brain-exam-baseline`（`loadOffPass`）

## 結論

| # | スイッチ | 分け | 一言の理由 |
|---|---|---|---|
| 617 | APPLY_ROUTE_NEXT_BY_TURN | (b) 試験が要る | ブレインの材料（地図の次の一手）を変える。記録だけ・出口ではない。前の試験は q065・q353 の悪化が出たまま決着していない |
| 871 | APPLY_ROUTE_ACK_SETUP_NOT_TODAY | (b) 試験が要る（617 と組で） | 617 の中だけで効く細かいスイッチ。11/29 の試験は 617 を入れずに回したので off 同士だった |
| 872 | APPLY_ROUTE_GREETING_SENT_SKIP | (b) 試験が要る（617 と組で） | 871 と同じ（617 の中だけで効く・11/29 の試験は off 同士） |
| 873 | APPLY_ROUTE_BACKPLAN | (b) 試験が要る | 材料に1行足す（逆算の計画）。11/26〜27 に悪化0 が3本あるが、基準は古い main（a907fcb）で、Claude の確かめも無い。今の main で回し直す |

(a)（記録だけ・出口の決定論）は無い。4つとも、ブレインに渡るプロンプト（材料）を変える。
- 617・871・872: 地図の次の一手の文
- 873: `applyRouteText` に足す逆算の1行

(c)（要らない）も無い。
- 617: 竹内さんの番の監査（262番）で、合う割合が 57.6% から 61.1% に上がる見込みがある。
- 873: 竹内さんの 11/25 の頼み（「2手先・逆算」）に直接つながっている。
- 871・872: 617 の細部で、監査の B3・B4 で効き目を数えた跡がある。消すより、617 と組で判断する方が安い。

## 大事な見つけ: 871・872 の 11/29 の試験は off 同士だった

- `withRefinedNext` は、`APPLY_ROUTE_NEXT_BY_TURN` が off なら何もせずに返る（apply-route-next.ts 134〜135行）。
- 11/29 の2本は、env に自分のスイッチしか入っていなかった（APPLY_ROUTE_NEXT_BY_TURN が無い）。
  - a-rn-ack-setup-not-today-1129: env = `APPLY_ROUTE_ACK_SETUP_NOT_TODAY=on`
  - a-rn-greeting-sent-skip-1129: env = `APPLY_ROUTE_GREETING_SENT_SKIP=on`
- だから、そこに出た「確かな悪化」（q463 1/1→0/1、q065 4/4→1/4）はスイッチの効き目ではない。揺れか main のずれ。
- q065 は off 同士でも 4/4→1/4 まで揺れる問題だと分かる。今の off の基準でも 0/1 で、余地の側にいる。
- 12/09 に入れた `--add` の関所（`--switch` の名が `--env` に無ければ積まない）は、このような「親のスイッチの抜け」は止めない。
  - 871・872 を積む時は、`--env=APPLY_ROUTE_NEXT_BY_TURN=on,<自分>=on` と親も必ず入れる。

## (b) の効く問題（spec.json の qid）

右の数字は、今の off の基準の合格（合格回/回数）。

### #617 APPLY_ROUTE_NEXT_BY_TURN（単独）
- 余地（off で外れ）:
  - q335（AIX:greeting_viewing・0/1）
  - q053（viewing_invite／property_check_result・0/1）
  - q425（内覧の状態・1/4）
  - q065（返信・0/1・揺れが大きい）
  - q057（返信・0/1）
- 守り（off で合格・前の next_step の組と、印 route_next_by_turn が出た番）:
  - q461（3/4）
  - q462（3/3）
  - q463（1/1）
  - q108（1/1）
  - q414（1/1）
  - q353（1/1・11/30 に道の悪化。ただし原因は決まった書き換え aix_follows_contract なので、確かめに入れる）
  - q043（3/3）
  - q131（2/2）
  - q097（2/2）
  - q344（1/1）
  - q400（1/1）
  - q406（1/1）
- q459・q460 は off の答えが無い（余地不明）。入れるなら守りの側に置く。
- 案: `--only=q335,q053,q425,q065,q057,q461,q463,q108,q414,q353,q344,q406 --eff=q335,q053,q425,q065,q057 --repeat=3`
- 合わせて `--env=APPLY_ROUTE_NEXT_BY_TURN=on`。費用は1回 $0.03 の目安で、3回×12問×前と今 ≒ $1.1。

### #871・#872（617 が悪化0 になってから、617 と組で）
- `--env=APPLY_ROUTE_NEXT_BY_TURN=on,APPLY_ROUTE_ACK_SETUP_NOT_TODAY=on,APPLY_ROUTE_GREETING_SENT_SKIP=on`
- 前の側を「617 だけ on」にして比べるのが本当は良いが、今の試験は「前＝main の既定」なので、組の差でしか見られない。
- 効く場面は ack（内覧の段取りの後のお礼）。exam-switch-reach の印が出たのは q108・q461・q462・q463 の4問で、どれも off で合格（守り）。
  - 871 の余地の問題は spec に無い。
- 872（今日もうご挨拶を送った番）の場面の問題は、spec に見当たらない。
  - 試験では「悪化0」しか示せない。効き目を示すには、本番の影の比べか、問題の追加（今日 greeting_viewing を送った後の番）が要る。
- 案: `--only=q108,q461,q462,q463,q459,q464 --repeat=3`
  - 守りだけなので、値打ちの関所は「余地0」で止める。余地として q464（2/4）を `--eff` に入れるか、問題を足してから積む。

### #873 APPLY_ROUTE_BACKPLAN
- 余地:
  - q425（1/4）
  - q476（0/3）
  - q065（0/1）
  - q057（0/1）
  - q335（0/1）
- 守り（前の組）:
  - q400（1/1）
  - q406（1/1）
  - q341（2/2）
  - q123（1/1）
  - q392
  - q126
- q477 は記録で一度も合格していないので外す。
- 案: `--only=q425,q476,q065,q057,q335,q400,q406,q341,q123 --eff=q425,q476,q065,q057,q335 --repeat=3`、`--env=APPLY_ROUTE_BACKPLAN=on`（≒ $0.8）

## 積む順の案（統括役が晩の予算で決める）
1. 873（単独で、前の悪化0 の確かめ直し）
2. 617（単独）
3. 617 が悪化0 なら、617＋871＋872 の組
