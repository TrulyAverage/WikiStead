<script lang="ts">
  import type { Lettering } from '@wikistead/core'

  let { wikis, claim }: { wikis: { name: string; url: string; lettering: Lettering }[]; claim: string } = $props()

  // Corner points of the eleven plots, once for wide screens and once for phones. Plots are listed in the order in
  // which they are filled, so that a few wikis already look spread out.
  const LANDSCAPE = [
    ['green', '650,235 905,190 880,400 560,440'], ['pink', '620,0 930,0 905,190 650,235'], ['yellow', '930,0 1180,0 1205,215 905,190'],
    ['blue', '560,440 880,400 850,620 600,620'], ['pink', '1160,430 1400,385 1400,620 1130,620'], ['green', '880,400 1160,430 1130,620 850,620'],
    ['green', '1180,0 1400,0 1400,175 1205,215'], ['blue', '1205,215 1400,175 1400,385 1160,430'], ['pink', '270,425 560,440 600,620 310,620'],
    ['yellow', '0,400 270,425 310,620 0,620'],
  ]
  const PORTRAIT = [
    ['green', '0,0 205,0 190,120 0,130'], ['pink', '205,0 390,0 390,112 190,120'], ['yellow', '0,130 190,120 210,245 0,238'],
    ['blue', '180,385 390,372 390,500 200,505'], ['pink', '0,378 180,385 200,505 0,498'], ['green', '0,498 200,505 185,630 0,622'],
    ['green', '190,120 390,112 390,250 210,245'], ['yellow', '200,505 390,500 390,625 185,630'], ['blue', '0,622 185,630 195,760 0,760'],
    ['pink', '185,630 390,625 390,760 195,760'],
  ]

  /** Long names get smaller letters. Characters of East Asian scripts and emoji are about twice as wide. */
  function sizeOf(name: string): string {
    const wide = name.match(/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\p{Extended_Pictographic}]/gu)?.length ?? 0
    const width = name.length + wide
    const longestWord = Math.max(...name.split(/\s+/).map((word) => word.length))
    return width > 34 || longestWord > 15 ? 'small' : width > 18 || longestWord > 10 ? 'medium' : 'large'
  }
</script>

<nav class="map" aria-label="Wikis on this installation">
  <svg class="landscape" viewBox="0 0 1400 620" preserveAspectRatio="none" aria-hidden="true">
    {#each LANDSCAPE as [color, points] (points)}<polygon class={color} {points} />{/each}
    <path class="river" d="M-20 404 C120 408 190 432 290 430 S500 452 600 436 S800 396 900 404 S1090 440 1180 426 S1330 384 1420 382" />
    <path class="track" d="M1148 -10 C1138 60 1166 130 1154 212" />
    <path class="track" d="M822 640 C816 560 850 510 839 446" />
    <polygon class="free" points="905,190 1205,215 1160,430 880,400" />
  </svg>
  <svg class="portrait" viewBox="0 0 390 760" preserveAspectRatio="none" aria-hidden="true">
    {#each PORTRAIT as [color, points] (points)}<polygon class={color} {points} />{/each}
    <path class="river" d="M-10 380 C60 374 120 392 190 387 S320 366 400 374" />
    <polygon class="free" points="0,238 210,245 390,250 390,372 180,385 0,378" />
  </svg>
  <ul>
    {#each wikis as wiki, index (wiki.url)}
      <li class="plot plot{index + 1}">
        <a class="lettering {wiki.lettering} {sizeOf(wiki.name)}" href={wiki.url}><bdi>{wiki.name}</bdi></a>
      </li>
    {/each}
    <li class="plot claim"><a href={claim}>Empty plot.<br>Yours if you want it.</a></li>
  </ul>
</nav>

<style>
  .map { position: relative; container-type: inline-size; border-bottom: 2px solid var(--ink); overflow: hidden; }
  svg { display: block; width: 100%; }
  .landscape { aspect-ratio: 1400 / 620; }
  .portrait { display: none; height: 760px; }
  polygon { stroke: var(--ink); stroke-width: 2; vector-effect: non-scaling-stroke; }
  path { fill: none; vector-effect: non-scaling-stroke; }
  .pink { fill: var(--pink); }
  .yellow { fill: var(--yellow); }
  .green { fill: var(--green); }
  .blue { fill: var(--blue); }
  .river { stroke: var(--river); stroke-width: 16; }
  .track { stroke: var(--paper); stroke-width: 8; }
  .free { fill: var(--paper); stroke: var(--red); stroke-width: 4; stroke-dasharray: 14 8; }

  ul { margin: 0; padding: 0; list-style: none; }
  .plot { position: absolute; display: flex; align-items: center; justify-content: center; }
  .plot a {
    display: -webkit-box;
    max-width: 100%;
    padding: .15em .25em;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    text-align: center;
    text-decoration: none;
  }
  .plot a:hover { text-decoration: underline; text-decoration-thickness: 2px; }
  .plot a:focus-visible { outline-offset: -3px; }
  .large { font-size: 2.2cqw; }
  .medium { font-size: 1.75cqw; }
  .small { font-size: 1.32cqw; }
  .plot2, .plot4, .plot9 { rotate: -3deg; }
  .plot3, .plot6, .plot10 { rotate: 2deg; }
  .claim a { color: var(--red); font-weight: 700; font-size: max(14px, 1.55cqw); line-height: 1.3; text-decoration: underline; }

  .plot1 { left: 47%; right: 37.6%; top: 41%; bottom: 37%; }
  .plot2 { left: 46.8%; right: 35.8%; top: 5%; bottom: 69%; }
  .plot3 { left: 67.3%; right: 19%; top: 5%; bottom: 69%; }
  .plot4 { left: 43.3%; right: 42.4%; top: 74%; bottom: 3%; }
  .plot5 { left: 83.2%; right: 1%; top: 73%; bottom: 3%; }
  .plot6 { left: 63.4%; right: 20%; top: 73%; bottom: 3%; }
  .plot7 { left: 86.6%; right: 1%; top: 3%; bottom: 72%; }
  .plot8 { left: 86.4%; right: 1%; top: 38%; bottom: 40%; }
  .plot9 { left: 22.6%; right: 60%; top: 74%; bottom: 3%; }
  .plot10 { left: 1.2%; right: 81%; top: 73%; bottom: 3%; }
  .claim { left: 65.2%; right: 18%; top: 37%; bottom: 37%; }

  /* Below this the smallest letters would be hard to read. */
  @media (max-width: 860px) {
    .landscape { display: none; }
    .portrait { display: block; }
    .large { font-size: clamp(17px, 5cqw, 30px); }
    .medium { font-size: clamp(15px, 4cqw, 25px); }
    .small { font-size: clamp(12px, 3cqw, 18px); }
    .claim a { font-size: 18px; }
    .plot2, .plot4, .plot9, .plot3, .plot6, .plot10 { rotate: none; }
    .plot1 { left: 2%; right: 52.5%; top: 1.5%; bottom: 85%; }
    .plot2 { left: 54%; right: 2%; top: 1.5%; bottom: 86%; }
    .plot3 { left: 2%; right: 52.5%; top: 18%; bottom: 69.5%; }
    .plot4 { left: 53%; right: 2%; top: 52%; bottom: 35%; }
    .plot5 { left: 2%; right: 55%; top: 52%; bottom: 35.5%; }
    .plot6 { left: 2%; right: 53.5%; top: 67.5%; bottom: 19%; }
    .plot7 { left: 55%; right: 2%; top: 17%; bottom: 68.5%; }
    .plot8 { left: 53%; right: 2%; top: 67.5%; bottom: 19%; }
    .plot9 { left: 2%; right: 53.5%; top: 84%; bottom: 1.5%; }
    .plot10 { left: 52%; right: 2%; top: 84%; bottom: 1.5%; }
    .claim { left: 5%; right: 5%; top: 34%; bottom: 52%; }
  }
</style>
