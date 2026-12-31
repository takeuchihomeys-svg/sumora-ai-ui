// app/lib/aix-usage-context-learned.ts — 生成物（scripts/learn-aix-usage-context.ts が作る・手で直さない・台帳 #688）
// 作った時: 2026-12-25 22:21 JST・200日・竹内さん本人の動き 1568（AIX 814・返信 754）・申込以降とテストの会話は除く。数だけ（本文・名前・物件名は無い）
import type { UsageProfile } from "./aix-usage-context";

export const AIX_USAGE_CONTEXT_GENERATED_AT = "2026-12-25 22:21";
/** 作った時の分け方の版（aix-usage-context.OURS_KIND_VERSION） */
export const AIX_USAGE_CONTEXT_KIND_VERSION = "v4";
export const AIX_USAGE_CONTEXT: Readonly<Record<string, UsageProfile>> = {
 "application_push": {
  "n": 27,
  "cust": [
   [
    "申込・審査",
    0.41
   ],
   [
    "お礼・了承",
    0.33
   ],
   [
    "費用",
    0.07
   ],
   [
    "物件の質問",
    0.04
   ]
  ],
  "ours": [
   [
    "申込の案内",
    0.33
   ],
   [
    "内覧の日程",
    0.15
   ],
   [
    "確認の結果",
    0.15
   ],
   [
    "確認の約束",
    0.11
   ]
  ],
  "prevAix": [
   [
    "property_check_result",
    0.3
   ],
   [
    "estimate_sheet",
    0.3
   ],
   [
    "property_recommendation",
    0.19
   ],
   [
    "greeting_viewing",
    0.07
   ]
  ],
  "priors": [
   [
    "property_send",
    0.78
   ],
   [
    "property_recommendation",
    0.74
   ],
   [
    "estimate_sheet",
    0.67
   ]
  ],
  "gapMedianMin": 13,
  "neighbors": [
   {
    "ctx": "お礼・了承|申込の案内|property_check_result",
    "n": 7,
    "self": 0.43,
    "others": [
     [
      "返信",
      0.43
     ],
     [
      "property_recommendation",
      0.14
     ]
    ]
   }
  ]
 },
 "condition_hearing": {
  "n": 30,
  "cust": [
   [
    "お礼・了承",
    0.23
   ],
   [
    "物件の共有",
    0.23
   ],
   [
    "その他",
    0.13
   ],
   [
    "条件",
    0.1
   ]
  ],
  "ours": [
   [
    "なし",
    0.57
   ],
   [
    "確認の約束",
    0.17
   ],
   [
    "物件を送った",
    0.13
   ],
   [
    "確認の結果",
    0.03
   ]
  ],
  "prevAix": [
   [
    "なし",
    0.73
   ],
   [
    "estimate_sheet",
    0.2
   ],
   [
    "property_check_result",
    0.07
   ]
  ],
  "priors": [],
  "gapMedianMin": 34,
  "neighbors": [
   {
    "ctx": "物件の共有|なし|なし",
    "n": 62,
    "self": 0.1,
    "others": [
     [
      "返信",
      0.57
     ],
     [
      "estimate_sheet",
      0.26
     ],
     [
      "property_check_result",
      0.08
     ]
    ]
   },
   {
    "ctx": "その他|なし|なし",
    "n": 10,
    "self": 0.4,
    "others": [
     [
      "返信",
      0.5
     ],
     [
      "property_check_result",
      0.1
     ]
    ]
   },
   {
    "ctx": "条件|なし|なし",
    "n": 25,
    "self": 0.12,
    "others": [
     [
      "返信",
      0.64
     ],
     [
      "property_recommendation",
      0.12
     ],
     [
      "property_send",
      0.08
     ]
    ]
   }
  ]
 },
 "estimate_sheet": {
  "n": 183,
  "cust": [
   [
    "物件の共有",
    0.33
   ],
   [
    "費用",
    0.29
   ],
   [
    "お礼・了承",
    0.23
   ],
   [
    "その他",
    0.09
   ]
  ],
  "ours": [
   [
    "物件を送った",
    0.22
   ],
   [
    "確認の約束",
    0.2
   ],
   [
    "見積の案内",
    0.11
   ],
   [
    "内覧の日程",
    0.1
   ]
  ],
  "prevAix": [
   [
    "property_recommendation",
    0.43
   ],
   [
    "なし",
    0.32
   ],
   [
    "estimate_sheet",
    0.09
   ],
   [
    "property_check_result",
    0.05
   ]
  ],
  "priors": [
   [
    "property_recommendation",
    0.68
   ],
   [
    "property_send",
    0.66
   ]
  ],
  "gapMedianMin": 120,
  "neighbors": [
   {
    "ctx": "費用|物件を送った|property_recommendation",
    "n": 42,
    "self": 0.57,
    "others": [
     [
      "返信",
      0.33
     ],
     [
      "property_recommendation",
      0.05
     ],
     [
      "viewing_invite",
      0.03
     ]
    ]
   },
   {
    "ctx": "物件の共有|なし|なし",
    "n": 62,
    "self": 0.26,
    "others": [
     [
      "返信",
      0.56
     ],
     [
      "condition_hearing",
      0.1
     ],
     [
      "property_check_result",
      0.08
     ]
    ]
   },
   {
    "ctx": "お礼・了承|確認の約束|なし",
    "n": 28,
    "self": 0.43,
    "others": [
     [
      "property_check_result",
      0.18
     ],
     [
      "返信",
      0.14
     ],
     [
      "property_send",
      0.11
     ]
    ]
   }
  ]
 },
 "meeting_place": {
  "n": 35,
  "cust": [
   [
    "お礼・了承",
    0.4
   ],
   [
    "物件の質問",
    0.26
   ],
   [
    "内覧",
    0.11
   ],
   [
    "費用",
    0.11
   ]
  ],
  "ours": [
   [
    "内覧の日程",
    0.69
   ],
   [
    "その他",
    0.11
   ],
   [
    "確認の結果",
    0.09
   ],
   [
    "探す約束",
    0.06
   ]
  ],
  "prevAix": [
   [
    "viewing_invite",
    0.69
   ],
   [
    "property_check_result",
    0.17
   ],
   [
    "meeting_place",
    0.06
   ],
   [
    "property_recommendation",
    0.06
   ]
  ],
  "priors": [
   [
    "viewing_invite",
    0.83
   ],
   [
    "property_send",
    0.8
   ],
   [
    "property_recommendation",
    0.8
   ],
   [
    "estimate_sheet",
    0.63
   ]
  ],
  "gapMedianMin": 11,
  "neighbors": [
   {
    "ctx": "お礼・了承|内覧の日程|viewing_invite",
    "n": 11,
    "self": 0.73,
    "others": [
     [
      "返信",
      0.27
     ]
    ]
   },
   {
    "ctx": "費用|内覧の日程|viewing_invite",
    "n": 8,
    "self": 0.38,
    "others": [
     [
      "estimate_sheet",
      0.5
     ],
     [
      "返信",
      0.13
     ]
    ]
   }
  ]
 },
 "phone_call": {
  "n": 6,
  "cust": [
   [
    "申込・審査",
    0.5
   ],
   [
    "その他",
    0.17
   ],
   [
    "物件の質問",
    0.17
   ],
   [
    "物件の共有",
    0.17
   ]
  ],
  "ours": [
   [
    "確認の結果",
    0.17
   ],
   [
    "確認の約束",
    0.17
   ],
   [
    "電話の案内",
    0.17
   ],
   [
    "問い返し",
    0.17
   ]
  ],
  "prevAix": [
   [
    "estimate_sheet",
    0.33
   ],
   [
    "なし",
    0.33
   ],
   [
    "property_recommendation",
    0.17
   ],
   [
    "property_check_result",
    0.17
   ]
  ],
  "priors": [
   [
    "estimate_sheet",
    0.67
   ]
  ],
  "gapMedianMin": 9,
  "neighbors": []
 },
 "property_check_result": {
  "n": 116,
  "cust": [
   [
    "物件の共有",
    0.51
   ],
   [
    "お礼・了承",
    0.23
   ],
   [
    "物件の質問",
    0.11
   ],
   [
    "その他",
    0.04
   ]
  ],
  "ours": [
   [
    "確認の約束",
    0.23
   ],
   [
    "物件を送った",
    0.22
   ],
   [
    "探す約束",
    0.12
   ],
   [
    "確認の結果",
    0.11
   ]
  ],
  "prevAix": [
   [
    "property_recommendation",
    0.4
   ],
   [
    "なし",
    0.18
   ],
   [
    "property_check_result",
    0.17
   ],
   [
    "estimate_sheet",
    0.09
   ]
  ],
  "priors": [
   [
    "property_recommendation",
    0.7
   ],
   [
    "property_send",
    0.68
   ]
  ],
  "gapMedianMin": 129,
  "neighbors": [
   {
    "ctx": "物件の共有|物件を送った|property_recommendation",
    "n": 44,
    "self": 0.23,
    "others": [
     [
      "返信",
      0.36
     ],
     [
      "estimate_sheet",
      0.16
     ],
     [
      "property_recommendation",
      0.12
     ]
    ]
   },
   {
    "ctx": "お礼・了承|確認の約束|property_recommendation",
    "n": 22,
    "self": 0.41,
    "others": [
     [
      "estimate_sheet",
      0.27
     ],
     [
      "返信",
      0.18
     ],
     [
      "property_recommendation",
      0.09
     ]
    ]
   },
   {
    "ctx": "物件の共有|確認の結果|property_check_result",
    "n": 24,
    "self": 0.29,
    "others": [
     [
      "estimate_sheet",
      0.29
     ],
     [
      "返信",
      0.29
     ],
     [
      "property_send",
      0.04
     ]
    ]
   }
  ]
 },
 "property_recommendation": {
  "n": 207,
  "cust": [
   [
    "お礼・了承",
    0.48
   ],
   [
    "物件の質問",
    0.11
   ],
   [
    "費用",
    0.1
   ],
   [
    "条件",
    0.1
   ]
  ],
  "ours": [
   [
    "探す約束",
    0.43
   ],
   [
    "物件を送った",
    0.23
   ],
   [
    "確認の結果",
    0.08
   ],
   [
    "確認の約束",
    0.07
   ]
  ],
  "prevAix": [
   [
    "property_recommendation",
    0.36
   ],
   [
    "なし",
    0.29
   ],
   [
    "property_check_result",
    0.11
   ],
   [
    "property_send",
    0.1
   ]
  ],
  "priors": [
   [
    "property_send",
    0.91
   ],
   [
    "property_recommendation",
    0.61
   ]
  ],
  "gapMedianMin": 564,
  "neighbors": [
   {
    "ctx": "お礼・了承|探す約束|なし",
    "n": 81,
    "self": 0.37,
    "others": [
     [
      "property_send",
      0.38
     ],
     [
      "返信",
      0.22
     ],
     [
      "estimate_sheet",
      0.01
     ]
    ]
   },
   {
    "ctx": "お礼・了承|探す約束|property_recommendation",
    "n": 49,
    "self": 0.39,
    "others": [
     [
      "property_send",
      0.29
     ],
     [
      "返信",
      0.12
     ],
     [
      "estimate_sheet",
      0.1
     ]
    ]
   },
   {
    "ctx": "物件の質問|物件を送った|property_recommendation",
    "n": 32,
    "self": 0.31,
    "others": [
     [
      "返信",
      0.31
     ],
     [
      "property_check_result",
      0.22
     ],
     [
      "property_send",
      0.12
     ]
    ]
   }
  ]
 },
 "property_send": {
  "n": 137,
  "cust": [
   [
    "お礼・了承",
    0.53
   ],
   [
    "その他",
    0.14
   ],
   [
    "条件",
    0.11
   ],
   [
    "費用",
    0.08
   ]
  ],
  "ours": [
   [
    "探す約束",
    0.56
   ],
   [
    "物件を送った",
    0.13
   ],
   [
    "なし",
    0.08
   ],
   [
    "確認の結果",
    0.07
   ]
  ],
  "prevAix": [
   [
    "なし",
    0.47
   ],
   [
    "property_recommendation",
    0.3
   ],
   [
    "property_send",
    0.07
   ],
   [
    "property_check_result",
    0.07
   ]
  ],
  "priors": [],
  "gapMedianMin": 487,
  "neighbors": [
   {
    "ctx": "お礼・了承|探す約束|なし",
    "n": 81,
    "self": 0.38,
    "others": [
     [
      "property_recommendation",
      0.37
     ],
     [
      "返信",
      0.22
     ],
     [
      "estimate_sheet",
      0.01
     ]
    ]
   },
   {
    "ctx": "お礼・了承|探す約束|property_recommendation",
    "n": 49,
    "self": 0.29,
    "others": [
     [
      "property_recommendation",
      0.39
     ],
     [
      "返信",
      0.12
     ],
     [
      "estimate_sheet",
      0.1
     ]
    ]
   },
   {
    "ctx": "費用|なし|なし",
    "n": 107,
    "self": 0.07,
    "others": [
     [
      "返信",
      0.84
     ],
     [
      "property_recommendation",
      0.07
     ],
     [
      "condition_hearing",
      0.01
     ]
    ]
   }
  ]
 },
 "viewing_invite": {
  "n": 53,
  "cust": [
   [
    "内覧",
    0.51
   ],
   [
    "その他",
    0.15
   ],
   [
    "物件の共有",
    0.13
   ],
   [
    "物件の質問",
    0.09
   ]
  ],
  "ours": [
   [
    "物件を送った",
    0.3
   ],
   [
    "内覧の日程",
    0.3
   ],
   [
    "確認の結果",
    0.17
   ],
   [
    "検討の待ち",
    0.06
   ]
  ],
  "prevAix": [
   [
    "estimate_sheet",
    0.34
   ],
   [
    "property_recommendation",
    0.28
   ],
   [
    "viewing_invite",
    0.11
   ],
   [
    "property_check_result",
    0.11
   ]
  ],
  "priors": [
   [
    "property_send",
    0.77
   ],
   [
    "property_recommendation",
    0.75
   ],
   [
    "estimate_sheet",
    0.6
   ]
  ],
  "gapMedianMin": 44,
  "neighbors": [
   {
    "ctx": "内覧|物件を送った|property_recommendation",
    "n": 5,
    "self": 0.8,
    "others": [
     [
      "property_check_result",
      0.2
     ]
    ]
   },
   {
    "ctx": "物件の共有|物件を送った|property_recommendation",
    "n": 44,
    "self": 0.09,
    "others": [
     [
      "返信",
      0.36
     ],
     [
      "property_check_result",
      0.23
     ],
     [
      "estimate_sheet",
      0.16
     ]
    ]
   }
  ]
 }
};
