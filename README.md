# Friday 4 December 2026: 23 verified stories with actual results, a map and a date check

[![News](https://make.fun/badge/news-image-20261204.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![Rank](https://make.fun/badge/news-image-20261204/fiqirealme52-max/News31/rank.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![Reward](https://make.fun/badge/news-image-20261204/fiqirealme52-max/News31/reward.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)

A one-page newspaper image summing up Friday 4 December 2026: 23 dated stories from six continents, each with its actual result — Kyiv mourns 13 killed, India's surprise rate hike to 6.00%, Iran's unverified mine claim in Hormuz, Sara Duterte taking the stand, Sydney at 41.7°C, US payrolls down 6,000 against a +90,000 forecast, and the Kospi's +21% run ending −5% at the close.

Built in the visual system of a championship newspaper page: cream paper, a big black serif date masthead, a red italic serif subline, a numbers strip, one large lead feature, a numbered world map, twelve illustrated cards, a three-column ALSO ON list, and a DATE CHECK box that proves the stories left out were left out on purpose — they happened on another day.

Every card carries a verification badge (CONFIRMED: two or more outlets · OFFICIAL: an authority's word or count · CLAIM: one side's word, unverified · TODAY: scheduled for 4 Dec) and a named source. All drawings are flat vector illustrations made in code, not photos.

## Run

```sh
node main.ts
```

Writes `out/entry.png` (1024×1024 PNG) and `/output/entry.png`. Node 22+, standard library only, no network, no randomness — two runs produce a byte-identical file. The renderer parses the embedded Liberation TTF fonts itself, fills glyph outlines with the even-odd rule, renders at 2× supersampling, and encodes the PNG by hand.
