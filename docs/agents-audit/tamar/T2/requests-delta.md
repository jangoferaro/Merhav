# Seeded capture (CAPTURE_SEED=7), scripted model. Off: code before T2 vs after. Apply: after, switch on.

## Off identity (normalised: run ids, hour of day, render ms)
### he
chat-owner-direct 19 19 differing requests: 0
pipeline-off 8 8 differing requests: 0
pipeline-economy 8 8 differing requests: 0
### it
chat-owner-direct 19 19 differing requests: 0
pipeline-off 8 8 differing requests: 0
pipeline-economy 8 8 differing requests: 0

## Apply deltas per stage (designer requests) and worst-case cost estimate
he chat-owner-direct: total +29262 chars, +3 images, worst-case (no cache, Opus input $4/M) +$0.0678
   open: 9 calls, +8914 chars, +0 img, worst +$0.0143
   make: 1 calls, +4312 chars, +0 img, worst +$0.0069
   fix: 2 calls, +9106 chars, +2 img, worst +$0.0286
   open (turn 2): 2 calls, +6930 chars, +1 img, worst +$0.0181
he pipeline-off: total +8212 chars, +0 images, worst-case (no cache, Opus input $4/M) +$0.0131
   plan: 1 calls, +1041 chars, +0 img, worst +$0.0017
   produce: 1 calls, +3587 chars, +0 img, worst +$0.0057
   fix: 1 calls, +3584 chars, +0 img, worst +$0.0057
he pipeline-economy: total +8595 chars, +3 images, worst-case (no cache, Opus input $4/M) +$0.0348
   plan: 1 calls, +1100 chars, +1 img, worst +$0.0088
   produce: 1 calls, +3723 chars, +1 img, worst +$0.0130
   fix: 1 calls, +3772 chars, +1 img, worst +$0.0130
it chat-owner-direct: total +32533 chars, +3 images, worst-case (no cache, Opus input $4/M) +$0.0582
   open: 9 calls, +10538 chars, +0 img, worst +$0.0120
   make: 1 calls, +5190 chars, +0 img, worst +$0.0059
   fix: 2 calls, +9332 chars, +2 img, worst +$0.0247
   open (turn 2): 2 calls, +7473 chars, +1 img, worst +$0.0155
it pipeline-off: total +9234 chars, +0 images, worst-case (no cache, Opus input $4/M) +$0.0106
   plan: 1 calls, +1222 chars, +0 img, worst +$0.0014
   produce: 1 calls, +4390 chars, +0 img, worst +$0.0050
   fix: 1 calls, +3622 chars, +0 img, worst +$0.0041
it pipeline-economy: total +9617 chars, +3 images, worst-case (no cache, Opus input $4/M) +$0.0320
   plan: 1 calls, +1281 chars, +1 img, worst +$0.0085
   produce: 1 calls, +4526 chars, +1 img, worst +$0.0122
   fix: 1 calls, +3810 chars, +1 img, worst +$0.0114

## Core-change demonstration (make-stage cards)
id/apply-he make/creative - המדידה מצאה חולשה בצילום. שאלי אם היא מסתירה את מה שנמכר או רק פוגעת ביופי. אם רק ביופי,
   - מחיר הוא עובדה ולא קישוט. כתבי אותו בדיוק כמו בפרטי העסק, עם המטבע ויחידת החיוב, ובאותה 
id/demo-he make/creative - שמרי את המוצר כפי שצולם: קו מתאר, כמות, צבע ותוויות. את הסביבה מותר להחליף רק אם הזירה א
   - מחיר הוא עובדה ולא קישוט. כתבי אותו בדיוק כמו בפרטי העסק, עם המטבע ויחידת החיוב, ובאותה 
id/apply-it make/creative - La misurazione ha trovato un punto debole nella foto. Chiediti se nasconde ciò che si ve
   - Il prezzo è un fatto, non un ornamento. Scrivilo esattamente come nei dati dell’attività
id/demo-it make/creative - Il prodotto resta com’è stato fotografato: contorno, quantità, colore, etichette. Puoi c
   - Il prezzo è un fatto, non un ornamento. Scrivilo esattamente come nei dati dell’attività
