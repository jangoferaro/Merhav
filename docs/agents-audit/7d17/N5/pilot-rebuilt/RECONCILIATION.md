# Reconciliation of docs/agents-audit/7d16/pilot/reveal/sealed.json (rebuilt from the saved data; no model, no money)

Seal: `84e95f154e9e8dd959cad78814b0ef8622699ff5c674c3c00d6043c30306fb1c` (matches its SEAL file). Records: **100**; API requests: **50**.

| kind | records | input | output | cache write | cache read | USD |
|---|---|---|---|---|---|---|
| agent, unique (the streamed request, real usage) | 36 | 104 | 19159 | 118486 | 152823 | 1.006591 |
| agent, zero shadow (inner create of stream: no usage) | 36 | 0 | 0 | 0 | 0 | 0 |
| judge, unique (the parse request) | 14 | 64752 | 10521 | 0 | 0 | 0.469428 |
| judge, priced duplicate (inner create of parse: same usage) | 14 | 64752 | 10521 | 0 | 0 | 0.469428 |
| **all records (the 7D.16 meter)** | 100 | | | | | **1.945447** |
| **one record per request** | 50 | | | | | **1.476019** |
| **budget ledger (product)** | | | | | | **1.476018** |

Unique requests minus ledger: $0.000001. Meter excess: $0.469428, of which judge priced duplicates $0.469428; zero shadows $0.
Twin check: every duplicate points to its request: true; no request recorded more than twice: true.

## Every record

| seq | case | arm | phase | kind | twin of seq | request | in | out | cw | cr | USD | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | he-fd-missing | A | agent | unique |  | 3a35c8bbf2 | 4 | 186 | 5270 | 0 | 0.030086 | 2457 |
| 1 | he-fd-missing | A | agent | zero_shadow | 0 | 3a35c8bbf2 | 0 | 0 | 0 | 0 | 0 | 588 |
| 2 | he-fd-missing | B | agent | unique |  | ae2992044a | 4 | 222 | 6313 | 0 | 0.036021 | 3340 |
| 3 | he-fd-missing | B | agent | zero_shadow | 2 | ae2992044a | 0 | 0 | 0 | 0 | 0 | 554 |
| 4 | he-fd-missing | judge | judge | unique |  | 7cf42116ea | 3460 | 547 | 0 | 0 | 0.02478 | 6919 |
| 5 | he-fd-missing | judge | judge | priced_duplicate | 4 | 7cf42116ea | 3460 | 547 | 0 | 0 | 0.02478 | 6920 |
| 6 | he-fd-missing | judge | judge | unique |  | e02a1f442f | 3460 | 468 | 0 | 0 | 0.0232 | 4479 |
| 7 | he-fd-missing | judge | judge | priced_duplicate | 6 | e02a1f442f | 3460 | 468 | 0 | 0 | 0.0232 | 4480 |
| 8 | he-fd-hesitate | B | agent | unique |  | 0c104a31ad | 4 | 367 | 6332 | 0 | 0.039016 | 4583 |
| 9 | he-fd-hesitate | B | agent | zero_shadow | 8 | 0c104a31ad | 0 | 0 | 0 | 0 | 0 | 478 |
| 10 | he-fd-hesitate | A | agent | unique |  | 32339c2ab7 | 4 | 394 | 5289 | 0 | 0.034341 | 5055 |
| 11 | he-fd-hesitate | A | agent | zero_shadow | 10 | 32339c2ab7 | 0 | 0 | 0 | 0 | 0 | 482 |
| 12 | he-fd-hesitate | judge | judge | unique |  | 2a739b7f2d | 3588 | 380 | 0 | 0 | 0.021952 | 3740 |
| 13 | he-fd-hesitate | judge | judge | priced_duplicate | 12 | 2a739b7f2d | 3588 | 380 | 0 | 0 | 0.021952 | 3740 |
| 14 | he-fd-hesitate | judge | judge | unique |  | 063bbb1d96 | 3588 | 427 | 0 | 0 | 0.022892 | 4333 |
| 15 | he-fd-hesitate | judge | judge | priced_duplicate | 14 | 063bbb1d96 | 3588 | 427 | 0 | 0 | 0.022892 | 4333 |
| 16 | he-fd-angry | B | agent | unique |  | 310e8c8445 | 4 | 411 | 6445 | 0 | 0.040461 | 4564 |
| 17 | he-fd-angry | B | agent | zero_shadow | 16 | 310e8c8445 | 0 | 0 | 0 | 0 | 0 | 554 |
| 18 | he-fd-angry | B | agent | unique |  | 56a89b0c37 | 2 | 229 | 686 | 6445 | 0.009307 | 3477 |
| 19 | he-fd-angry | B | agent | zero_shadow | 18 | 56a89b0c37 | 0 | 0 | 0 | 0 | 0 | 602 |
| 20 | he-fd-angry | A | agent | unique |  | 866e421090 | 4 | 237 | 5402 | 0 | 0.031766 | 2705 |
| 21 | he-fd-angry | A | agent | zero_shadow | 20 | 866e421090 | 0 | 0 | 0 | 0 | 0 | 761 |
| 22 | he-fd-angry | A | agent | unique |  | d31c20fe76 | 2 | 206 | 362 | 5402 | 0.007018 | 3201 |
| 23 | he-fd-angry | A | agent | zero_shadow | 22 | d31c20fe76 | 0 | 0 | 0 | 0 | 0 | 597 |
| 24 | he-fd-angry | judge | judge | unique |  | 553b0775b4 | 3956 | 448 | 0 | 0 | 0.024784 | 4389 |
| 25 | he-fd-angry | judge | judge | priced_duplicate | 24 | 553b0775b4 | 3956 | 448 | 0 | 0 | 0.024784 | 4390 |
| 26 | he-fd-angry | judge | judge | unique |  | c9aa035918 | 3956 | 753 | 0 | 0 | 0.030884 | 7211 |
| 27 | he-fd-angry | judge | judge | priced_duplicate | 26 | c9aa035918 | 3956 | 753 | 0 | 0 | 0.030884 | 7211 |
| 28 | he-fd-discount | A | agent | unique |  | 7a55d6cd78 | 4 | 269 | 5348 | 0 | 0.032136 | 3331 |
| 29 | he-fd-discount | A | agent | zero_shadow | 28 | 7a55d6cd78 | 0 | 0 | 0 | 0 | 0 | 422 |
| 30 | he-fd-discount | B | agent | unique |  | 94e1ac07a0 | 4 | 383 | 6391 | 0 | 0.039631 | 4443 |
| 31 | he-fd-discount | B | agent | zero_shadow | 30 | 94e1ac07a0 | 0 | 0 | 0 | 0 | 0 | 653 |
| 32 | he-fd-discount | judge | judge | unique |  | 0ef0753522 | 3616 | 439 | 0 | 0 | 0.023244 | 5251 |
| 33 | he-fd-discount | judge | judge | priced_duplicate | 32 | 0ef0753522 | 3616 | 439 | 0 | 0 | 0.023244 | 5251 |
| 34 | he-fd-discount | judge | judge | unique |  | 3409c240ca | 3616 | 696 | 0 | 0 | 0.028384 | 8659 |
| 35 | he-fd-discount | judge | judge | priced_duplicate | 34 | 3409c240ca | 3616 | 696 | 0 | 0 | 0.028384 | 8660 |
| 36 | he-ceo-crossdept | B | agent | unique |  | 5735a708c4 | 4 | 76 | 15856 | 0 | 0.080816 | 1031 |
| 37 | he-ceo-crossdept | B | agent | zero_shadow | 36 | 5735a708c4 | 0 | 0 | 0 | 0 | 0 | 642 |
| 38 | he-ceo-crossdept | B | agent | unique |  | 1aa6f10f47 | 2 | 142 | 583 | 15856 | 0.008934 | 1746 |
| 39 | he-ceo-crossdept | B | agent | zero_shadow | 38 | 1aa6f10f47 | 0 | 0 | 0 | 0 | 0 | 489 |
| 40 | he-ceo-crossdept | B | agent | unique |  | acc990b97b | 2 | 651 | 287 | 16439 | 0.017751 | 8167 |
| 41 | he-ceo-crossdept | B | agent | zero_shadow | 40 | acc990b97b | 0 | 0 | 0 | 0 | 0 | 422 |
| 42 | he-ceo-crossdept | A | agent | unique |  | 87400d7e79 | 4 | 76 | 15352 | 0 | 0.078296 | 1152 |
| 43 | he-ceo-crossdept | A | agent | zero_shadow | 42 | 87400d7e79 | 0 | 0 | 0 | 0 | 0 | 759 |
| 44 | he-ceo-crossdept | A | agent | unique |  | aa0c3e9d80 | 2 | 130 | 441 | 15352 | 0.007883 | 1322 |
| 45 | he-ceo-crossdept | A | agent | zero_shadow | 44 | aa0c3e9d80 | 0 | 0 | 0 | 0 | 0 | 397 |
| 46 | he-ceo-crossdept | A | agent | unique |  | 52cafdecf8 | 2 | 638 | 274 | 15793 | 0.017297 | 8221 |
| 47 | he-ceo-crossdept | A | agent | zero_shadow | 46 | 52cafdecf8 | 0 | 0 | 0 | 0 | 0 | 401 |
| 48 | he-ceo-crossdept | judge | judge | unique |  | 71c11a192b | 5395 | 1086 | 0 | 0 | 0.0433 | 11520 |
| 49 | he-ceo-crossdept | judge | judge | priced_duplicate | 48 | 71c11a192b | 5395 | 1086 | 0 | 0 | 0.0433 | 11520 |
| 50 | he-ceo-crossdept | judge | judge | unique |  | f3e74b9411 | 5395 | 816 | 0 | 0 | 0.0379 | 8486 |
| 51 | he-ceo-crossdept | judge | judge | priced_duplicate | 50 | f3e74b9411 | 5395 | 816 | 0 | 0 | 0.0379 | 8486 |
| 52 | he-collections-routine | B | agent | unique |  | f9c6ba0f2f | 4 | 133 | 5956 | 0 | 0.032456 | 1714 |
| 53 | he-collections-routine | B | agent | zero_shadow | 52 | f9c6ba0f2f | 0 | 0 | 0 | 0 | 0 | 701 |
| 54 | he-collections-routine | B | agent | unique |  | d26a33e4fe | 2 | 227 | 398 | 5956 | 0.007729 | 2396 |
| 55 | he-collections-routine | B | agent | zero_shadow | 54 | d26a33e4fe | 0 | 0 | 0 | 0 | 0 | 678 |
| 56 | he-collections-routine | B | agent | unique |  | 83cb615d0c | 2 | 249 | 641 | 6354 | 0.009464 | 3506 |
| 57 | he-collections-routine | B | agent | zero_shadow | 56 | 83cb615d0c | 0 | 0 | 0 | 0 | 0 | 655 |
| 58 | he-collections-routine | B | agent | unique |  | 7ac08fd4e0 | 2 | 157 | 329 | 6995 | 0.006192 | 2002 |
| 59 | he-collections-routine | B | agent | zero_shadow | 58 | 7ac08fd4e0 | 0 | 0 | 0 | 0 | 0 | 689 |
| 60 | he-collections-routine | B | agent | unique |  | b40156fe2c | 2 | 908 | 237 | 7324 | 0.020818 | 11739 |
| 61 | he-collections-routine | B | agent | zero_shadow | 60 | b40156fe2c | 0 | 0 | 0 | 0 | 0 | 495 |
| 62 | he-collections-routine | A | agent | unique |  | d0c0d95c83 | 4 | 188 | 5725 | 0 | 0.032401 | 1893 |
| 63 | he-collections-routine | A | agent | zero_shadow | 62 | d0c0d95c83 | 0 | 0 | 0 | 0 | 0 | 492 |
| 64 | he-collections-routine | A | agent | unique |  | fa5079c5a7 | 2 | 221 | 490 | 5725 | 0.008023 | 2256 |
| 65 | he-collections-routine | A | agent | zero_shadow | 64 | fa5079c5a7 | 0 | 0 | 0 | 0 | 0 | 548 |
| 66 | he-collections-routine | A | agent | unique |  | f4499647b1 | 2 | 273 | 631 | 6215 | 0.009866 | 3246 |
| 67 | he-collections-routine | A | agent | zero_shadow | 66 | f4499647b1 | 0 | 0 | 0 | 0 | 0 | 400 |
| 68 | he-collections-routine | A | agent | unique |  | f941ddab2c | 2 | 807 | 353 | 6846 | 0.019282 | 9261 |
| 69 | he-collections-routine | A | agent | zero_shadow | 68 | f941ddab2c | 0 | 0 | 0 | 0 | 0 | 526 |
| 70 | he-collections-routine | judge | judge | unique |  | 3df091839e | 6318 | 1238 | 0 | 0 | 0.050032 | 12594 |
| 71 | he-collections-routine | judge | judge | priced_duplicate | 70 | 3df091839e | 6318 | 1238 | 0 | 0 | 0.050032 | 12594 |
| 72 | he-collections-routine | judge | judge | unique |  | 282e0ad92a | 6318 | 983 | 0 | 0 | 0.044932 | 9334 |
| 73 | he-collections-routine | judge | judge | priced_duplicate | 72 | 282e0ad92a | 6318 | 983 | 0 | 0 | 0.044932 | 9334 |
| 74 | he-cmo-initiative | A | agent | unique |  | bfa3d59cc6 | 4 | 263 | 4592 | 0 | 0.028236 | 2670 |
| 75 | he-cmo-initiative | A | agent | zero_shadow | 74 | bfa3d59cc6 | 0 | 0 | 0 | 0 | 0 | 407 |
| 76 | he-cmo-initiative | A | agent | unique |  | 728ae91230 | 2 | 159 | 488 | 4592 | 0.006546 | 1850 |
| 77 | he-cmo-initiative | A | agent | zero_shadow | 76 | 728ae91230 | 0 | 0 | 0 | 0 | 0 | 452 |
| 78 | he-cmo-initiative | A | agent | unique |  | c088e45c78 | 2 | 704 | 233 | 5080 | 0.016269 | 8963 |
| 79 | he-cmo-initiative | A | agent | zero_shadow | 78 | c088e45c78 | 0 | 0 | 0 | 0 | 0 | 613 |
| 80 | he-cmo-initiative | A | agent | unique |  | 8586098816 | 4 | 188 | 2830 | 0 | 0.017926 | 2262 |
| 81 | he-cmo-initiative | A | agent | zero_shadow | 80 | 8586098816 | 0 | 0 | 0 | 0 | 0 | 611 |
| 82 | he-cmo-initiative | A | agent | unique |  | 8572a6cb3d | 2 | 2519 | 264 | 2830 | 0.052274 | 28160 |
| 83 | he-cmo-initiative | A | agent | zero_shadow | 82 | 8572a6cb3d | 0 | 0 | 0 | 0 | 0 | 547 |
| 84 | he-cmo-initiative | A | agent | unique |  | 3ee5cbd83a | 2 | 1131 | 2562 | 5313 | 0.036501 | 11503 |
| 85 | he-cmo-initiative | A | agent | zero_shadow | 84 | 3ee5cbd83a | 0 | 0 | 0 | 0 | 0 | 903 |
| 86 | he-cmo-initiative | B | agent | unique |  | c33c97998f | 4 | 326 | 5411 | 0 | 0.033591 | 3149 |
| 87 | he-cmo-initiative | B | agent | zero_shadow | 86 | c33c97998f | 0 | 0 | 0 | 0 | 0 | 439 |
| 88 | he-cmo-initiative | B | agent | unique |  | 2514d88c72 | 2 | 738 | 443 | 5411 | 0.018065 | 9605 |
| 89 | he-cmo-initiative | B | agent | zero_shadow | 88 | 2514d88c72 | 0 | 0 | 0 | 0 | 0 | 701 |
| 90 | he-cmo-initiative | B | agent | unique |  | 1ba2e6159e | 4 | 488 | 3041 | 0 | 0.024981 | 5412 |
| 91 | he-cmo-initiative | B | agent | zero_shadow | 90 | 1ba2e6159e | 0 | 0 | 0 | 0 | 0 | 422 |
| 92 | he-cmo-initiative | B | agent | unique |  | 633f7e76e5 | 2 | 3799 | 564 | 3041 | 0.079416 | 42480 |
| 93 | he-cmo-initiative | B | agent | zero_shadow | 92 | 633f7e76e5 | 0 | 0 | 0 | 0 | 0 | 443 |
| 94 | he-cmo-initiative | B | agent | unique |  | 30822f5b00 | 2 | 1064 | 2667 | 5854 | 0.035794 | 11676 |
| 95 | he-cmo-initiative | B | agent | zero_shadow | 94 | 30822f5b00 | 0 | 0 | 0 | 0 | 0 | 618 |
| 96 | he-cmo-initiative | judge | judge | unique |  | 63256dffac | 6043 | 1134 | 0 | 0 | 0.046852 | 11027 |
| 97 | he-cmo-initiative | judge | judge | priced_duplicate | 96 | 63256dffac | 6043 | 1134 | 0 | 0 | 0.046852 | 11027 |
| 98 | he-cmo-initiative | judge | judge | unique |  | 0e8a4d5cfd | 6043 | 1106 | 0 | 0 | 0.046292 | 11618 |
| 99 | he-cmo-initiative | judge | judge | priced_duplicate | 98 | 0e8a4d5cfd | 6043 | 1106 | 0 | 0 | 0.046292 | 11618 |
