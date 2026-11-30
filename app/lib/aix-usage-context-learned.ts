// app/lib/aix-usage-context-learned.ts — 生成物（scripts/learn-aix-usage-context.ts が作る・手で直さない・台帳 #688）
// 作った時: 2026-11-30 07:00 JST・200日・竹内さん本人の動き 1503（AIX 783・返信 720）・申込以降とテストの会話は除く。数だけ（本文・名前・物件名は無い）
import type { UsageProfile } from "./aix-usage-context";

export const AIX_USAGE_CONTEXT_GENERATED_AT = "2026-11-30 07:00";
/** 作った時の分け方の版（aix-usage-context.OURS_KIND_VERSION）。この表は初めの7種の分け方で作った（版を持つ前の表＝v1 と書き足した・11/30） */
export const AIX_USAGE_CONTEXT_KIND_VERSION = "v1";
export const AIX_USAGE_CONTEXT: Readonly<Record<string, UsageProfile>> = {
 "application_push": {
  "n": 26,
  "cust": [
   [
    "申込・審査",
    0.42
   ],
   [
    "お礼・了承",
    0.31
   ],
   [
    "費用",
    0.08
   ],
   [
    "物件の質問",
    0.04
   ]
  ],
  "ours": [
   [
    "その他",
    0.54
   ],
   [
    "見積の案内",
    0.23
   ],
   [
    "内覧の日程",
    0.12
   ],
   [
    "確認の約束",
    0.08
   ]
  ],
  "prevAix": [
   [
    "estimate_sheet",
    0.31
   ],
   [
    "property_check_result",
    0.27
   ],
   [
    "property_recommendation",
    0.19
   ],
   [
    "greeting_viewing",
    0.08
   ]
  ],
  "priors": [
   [
    "property_send",
    0.77
   ],
   [
    "property_recommendation",
    0.73
   ],
   [
    "estimate_sheet",
    0.65
   ]
  ],
  "gapMedianMin": 15,
  "neighbors": [
   {
    "ctx": "お礼・了承|その他|estimate_sheet",
    "n": 9,
    "self": 0.22,
    "others": [
     [
      "返信",
      0.33
     ],
     [
      "property_recommendation",
      0.23
     ],
     [
      "estimate_sheet",
      0.23
     ]
    ]
   },
   {
    "ctx": "申込・審査|見積の案内|estimate_sheet",
    "n": 7,
    "self": 0.29,
    "others": [
     [
      "返信",
      0.29
     ],
     [
      "property_check_result",
      0.14
     ],
     [
      "phone_call",
      0.14
     ]
    ]
   },
   {
    "ctx": "申込・審査|その他|property_check_result",
    "n": 6,
    "self": 0.33,
    "others": [
     [
      "返信",
      0.67
     ]
    ]
   }
  ]
 },
 "condition_hearing": {
  "n": 27,
  "cust": [
   [
    "お礼・了承",
    0.26
   ],
   [
    "その他",
    0.15
   ],
   [
    "物件の共有",
    0.15
   ],
   [
    "条件",
    0.11
   ]
  ],
  "ours": [
   [
    "なし",
    0.52
   ],
   [
    "見積の案内",
    0.19
   ],
   [
    "確認の約束",
    0.15
   ],
   [
    "その他",
    0.07
   ]
  ],
  "prevAix": [
   [
    "なし",
    0.7
   ],
   [
    "estimate_sheet",
    0.22
   ],
   [
    "property_check_result",
    0.07
   ]
  ],
  "priors": [],
  "gapMedianMin": 30,
  "neighbors": [
   {
    "ctx": "その他|なし|なし",
    "n": 9,
    "self": 0.44,
    "others": [
     [
      "返信",
      0.44
     ],
     [
      "property_check_result",
      0.11
     ]
    ]
   },
   {
    "ctx": "条件|なし|なし",
    "n": 24,
    "self": 0.13,
    "others": [
     [
      "返信",
      0.62
     ],
     [
      "property_recommendation",
      0.12
     ],
     [
      "property_send",
      0.09
     ]
    ]
   },
   {
    "ctx": "物件の共有|なし|なし",
    "n": 53,
    "self": 0.06,
    "others": [
     [
      "返信",
      0.6
     ],
     [
      "estimate_sheet",
      0.3
     ],
     [
      "property_check_result",
      0.04
     ]
    ]
   }
  ]
 },
 "estimate_sheet": {
  "n": 177,
  "cust": [
   [
    "物件の共有",
    0.34
   ],
   [
    "費用",
    0.3
   ],
   [
    "お礼・了承",
    0.23
   ],
   [
    "その他",
    0.07
   ]
  ],
  "ours": [
   [
    "見積の案内",
    0.31
   ],
   [
    "その他",
    0.21
   ],
   [
    "内覧の日程",
    0.18
   ],
   [
    "確認の約束",
    0.17
   ]
  ],
  "prevAix": [
   [
    "property_recommendation",
    0.44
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
    "ctx": "費用|内覧の日程|property_recommendation",
    "n": 35,
    "self": 0.57,
    "others": [
     [
      "返信",
      0.34
     ],
     [
      "property_recommendation",
      0.06
     ],
     [
      "property_send",
      0.03
     ]
    ]
   },
   {
    "ctx": "物件の共有|なし|なし",
    "n": 53,
    "self": 0.3,
    "others": [
     [
      "返信",
      0.6
     ],
     [
      "condition_hearing",
      0.06
     ],
     [
      "property_check_result",
      0.03
     ]
    ]
   },
   {
    "ctx": "お礼・了承|見積の案内|property_recommendation",
    "n": 25,
    "self": 0.36,
    "others": [
     [
      "property_recommendation",
      0.28
     ],
     [
      "返信",
      0.28
     ],
     [
      "property_check_result",
      0.04
     ]
    ]
   }
  ]
 },
 "meeting_place": {
  "n": 33,
  "cust": [
   [
    "お礼・了承",
    0.42
   ],
   [
    "物件の質問",
    0.24
   ],
   [
    "費用",
    0.12
   ],
   [
    "内覧",
    0.09
   ]
  ],
  "ours": [
   [
    "内覧の日程",
    0.73
   ],
   [
    "その他",
    0.24
   ],
   [
    "問い返し",
    0.03
   ]
  ],
  "prevAix": [
   [
    "viewing_invite",
    0.67
   ],
   [
    "property_check_result",
    0.18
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
    0.82
   ],
   [
    "property_send",
    0.79
   ],
   [
    "property_recommendation",
    0.79
   ],
   [
    "estimate_sheet",
    0.67
   ]
  ],
  "gapMedianMin": 9,
  "neighbors": [
   {
    "ctx": "お礼・了承|内覧の日程|viewing_invite",
    "n": 12,
    "self": 0.75,
    "others": [
     [
      "返信",
      0.25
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
   },
   {
    "ctx": "お礼・了承|内覧の日程|property_check_result",
    "n": 5,
    "self": 0.4,
    "others": [
     [
      "property_recommendation",
      0.4
     ],
     [
      "property_send",
      0.2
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
    "問い返し",
    0.33
   ],
   [
    "見積の案内",
    0.33
   ],
   [
    "内覧の日程",
    0.17
   ],
   [
    "その他",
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
  "neighbors": [
   {
    "ctx": "申込・審査|見積の案内|estimate_sheet",
    "n": 7,
    "self": 0.14,
    "others": [
     [
      "application_push",
      0.28
     ],
     [
      "返信",
      0.28
     ],
     [
      "property_check_result",
      0.15
     ]
    ]
   }
  ]
 },
 "property_check_result": {
  "n": 108,
  "cust": [
   [
    "物件の共有",
    0.49
   ],
   [
    "お礼・了承",
    0.25
   ],
   [
    "物件の質問",
    0.11
   ],
   [
    "その他",
    0.05
   ]
  ],
  "ours": [
   [
    "その他",
    0.44
   ],
   [
    "確認の約束",
    0.2
   ],
   [
    "見積の案内",
    0.19
   ],
   [
    "内覧の日程",
    0.09
   ]
  ],
  "prevAix": [
   [
    "property_recommendation",
    0.42
   ],
   [
    "property_check_result",
    0.17
   ],
   [
    "なし",
    0.16
   ],
   [
    "estimate_sheet",
    0.09
   ]
  ],
  "priors": [
   [
    "property_recommendation",
    0.72
   ],
   [
    "property_send",
    0.7
   ]
  ],
  "gapMedianMin": 131,
  "neighbors": [
   {
    "ctx": "物件の共有|その他|property_recommendation",
    "n": 32,
    "self": 0.25,
    "others": [
     [
      "返信",
      0.43
     ],
     [
      "estimate_sheet",
      0.1
     ],
     [
      "property_send",
      0.1
     ]
    ]
   },
   {
    "ctx": "物件の共有|その他|property_check_result",
    "n": 17,
    "self": 0.41,
    "others": [
     [
      "返信",
      0.29
     ],
     [
      "estimate_sheet",
      0.18
     ],
     [
      "property_recommendation",
      0.06
     ]
    ]
   },
   {
    "ctx": "お礼・了承|確認の約束|property_recommendation",
    "n": 16,
    "self": 0.44,
    "others": [
     [
      "estimate_sheet",
      0.32
     ],
     [
      "property_recommendation",
      0.12
     ],
     [
      "property_send",
      0.06
     ]
    ]
   }
  ]
 },
 "property_recommendation": {
  "n": 205,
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
    "その他",
    0.44
   ],
   [
    "見積の案内",
    0.25
   ],
   [
    "内覧の日程",
    0.12
   ],
   [
    "探す約束",
    0.08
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
    0.62
   ]
  ],
  "gapMedianMin": 525,
  "neighbors": [
   {
    "ctx": "お礼・了承|その他|property_recommendation",
    "n": 50,
    "self": 0.3,
    "others": [
     [
      "返信",
      0.3
     ],
     [
      "property_send",
      0.24
     ],
     [
      "property_check_result",
      0.14
     ]
    ]
   },
   {
    "ctx": "お礼・了承|その他|なし",
    "n": 48,
    "self": 0.29,
    "others": [
     [
      "property_send",
      0.29
     ],
     [
      "返信",
      0.29
     ],
     [
      "estimate_sheet",
      0.11
     ]
    ]
   },
   {
    "ctx": "お礼・了承|見積の案内|なし",
    "n": 43,
    "self": 0.3,
    "others": [
     [
      "property_send",
      0.37
     ],
     [
      "返信",
      0.16
     ],
     [
      "estimate_sheet",
      0.12
     ]
    ]
   }
  ]
 },
 "property_send": {
  "n": 135,
  "cust": [
   [
    "お礼・了承",
    0.53
   ],
   [
    "その他",
    0.13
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
    "その他",
    0.44
   ],
   [
    "見積の案内",
    0.2
   ],
   [
    "探す約束",
    0.11
   ],
   [
    "なし",
    0.08
   ]
  ],
  "prevAix": [
   [
    "なし",
    0.46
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
  "gapMedianMin": 484,
  "neighbors": [
   {
    "ctx": "お礼・了承|見積の案内|なし",
    "n": 43,
    "self": 0.37,
    "others": [
     [
      "property_recommendation",
      0.3
     ],
     [
      "返信",
      0.16
     ],
     [
      "estimate_sheet",
      0.12
     ]
    ]
   },
   {
    "ctx": "お礼・了承|その他|なし",
    "n": 48,
    "self": 0.29,
    "others": [
     [
      "property_recommendation",
      0.29
     ],
     [
      "返信",
      0.29
     ],
     [
      "estimate_sheet",
      0.11
     ]
    ]
   },
   {
    "ctx": "お礼・了承|その他|property_recommendation",
    "n": 50,
    "self": 0.24,
    "others": [
     [
      "property_recommendation",
      0.3
     ],
     [
      "返信",
      0.3
     ],
     [
      "property_check_result",
      0.14
     ]
    ]
   }
  ]
 },
 "viewing_invite": {
  "n": 47,
  "cust": [
   [
    "内覧",
    0.51
   ],
   [
    "その他",
    0.17
   ],
   [
    "物件の共有",
    0.11
   ],
   [
    "物件の質問",
    0.09
   ]
  ],
  "ours": [
   [
    "内覧の日程",
    0.55
   ],
   [
    "その他",
    0.26
   ],
   [
    "見積の案内",
    0.13
   ],
   [
    "問い返し",
    0.04
   ]
  ],
  "prevAix": [
   [
    "estimate_sheet",
    0.38
   ],
   [
    "property_recommendation",
    0.26
   ],
   [
    "viewing_invite",
    0.11
   ],
   [
    "property_check_result",
    0.09
   ]
  ],
  "priors": [
   [
    "property_send",
    0.79
   ],
   [
    "property_recommendation",
    0.77
   ],
   [
    "estimate_sheet",
    0.66
   ]
  ],
  "gapMedianMin": 35,
  "neighbors": [
   {
    "ctx": "内覧|内覧の日程|property_recommendation",
    "n": 9,
    "self": 0.67,
    "others": [
     [
      "返信",
      0.33
     ]
    ]
   },
   {
    "ctx": "内覧|内覧の日程|estimate_sheet",
    "n": 7,
    "self": 0.71,
    "others": [
     [
      "返信",
      0.29
     ]
    ]
   },
   {
    "ctx": "内覧|その他|estimate_sheet",
    "n": 4,
    "self": 0.75,
    "others": [
     [
      "返信",
      0.25
     ]
    ]
   }
  ]
 }
};
