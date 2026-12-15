<script lang="ts">
  // The Brand Friction Scorecard certificate, Figma 5573:192 (997 × 721).
  //
  // It is laid out on the frame's own coordinates: every position is a
  // percentage of the frame and every type size is in container-query width
  // units (1cqw = 9.97px of the 997px design), so the certificate scales as one
  // piece, from the tilted hero illustration to a full-width card, without a
  // breakpoint. The paper and guilloché border are one optimised image
  // (scorecard-paper.webp, exported from the frame's background layer); the
  // score bar is drawn here, because it moves with the score.
  import paper from "$lib/assets/friction-score/scorecard-paper.webp";
  import {
    BANDS,
    bandLabel,
    fillPercent,
    frictionBand,
    normaliseScore,
  } from "$lib/friction-score/score";

  interface Props {
    name: string;
    title: string;
    /** A calendar date, "2026-12-12", printed as "12 December 2026". A date,
        not a moment: no time zone can move it to the day before. Any other
        string is printed as given. */
    date: string;
    /** The client's logo. Absent, the logo slot stays empty and holds its place. */
    logo?: { src: string; alt: string } | null;
    /** 0–100; clamped and rounded. */
    score: number;
    /** Emit the ink filter's <svg>. FrictionScorecardSheet draws the
        certificate eight times and emits it from one copy, so a sheet adds
        one #scorecard-ink, not eight. (Two certificates on one page still
        emit two identical filters under one id; the first wins, harmlessly.) */
    inkFilter?: boolean;
    /** Print the words as CSS generated content instead of text. They look
        the same, but no browser's find-in-page matches them and they are not
        in the HTML's text, so a page that draws the certificate several
        times (FrictionScorecardSheet) is not searched or indexed eight times.
        `inert` was not enough: WebKit's find still matches inert text. */
    ghost?: boolean;
    class?: string;
  }

  let {
    name,
    title,
    date,
    logo = null,
    score,
    inkFilter = true,
    ghost = false,
    class: className = "",
  }: Props = $props();

  const shown = $derived(normaliseScore(score));
  const band = $derived(frictionBand(score));
  const fill = $derived(fillPercent(score));
  const printedDate = $derived(formatDate(date));

  // Ghost mode: an element's words go in data-text (shown by ::before) and its
  // text is left empty.
  const v = (text: string) => (ghost ? "" : text);
  const g = (text: string) => (ghost ? text : undefined);
  const FOOTER_BY = "Prepared by ";
  const FOOTER_TAIL = " Saving MedTech companies credibility through design and messaging.";

  function formatDate(value: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!m) return value;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    // "2026-13-01" or "2026-02-30" would roll over into a real, wrong date.
    if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return value;
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(d);
  }
</script>

<div class="scorecard {className}" data-band={band} data-score={shown}>
  <img class="paper" src={paper} alt="" aria-hidden="true" decoding="async" />

  <p class="kicker" class:ghost data-text={g("The Reddoor")} style="left: 12.889%; top: 19.636%">
    {v("The Reddoor")}
  </p>
  <h2 class="title" class:ghost data-text={g("Brand Friction Scorecard")}>
    {v("Brand Friction Scorecard")}
  </h2>

  <!-- The logo and its white card are painted before the recipient, so a long
       name or title that runs down into them prints over the card instead of
       vanishing under it (#448). -->
  <div class="logo" data-logo={logo?.src ? "set" : "empty"}>
    {#if logo?.src}
      <img src={logo.src} alt={logo.alt} decoding="async" />
    {/if}
  </div>

  <p class="kicker" class:ghost data-text={g("Prepared for")} style="left: 63.183%; top: 20.607%">
    {v("Prepared for")}
  </p>
  <div class="recipient">
    <p class="name" class:ghost data-text={g(name)}>{v(name)}</p>
    <p class="meta" class:ghost data-text={g(title)}>{v(title)}</p>
    <p class="meta date" class:ghost data-text={g(printedDate)}>{v(printedDate)}</p>
  </div>

  <p class="score">
    <span class="mine" class:ghost data-text={g(String(shown))}>{v(String(shown))}</span>
    <span class="of" class:ghost data-text={g("/ 100")}>{v("/ 100")}</span>
  </p>

  <!-- The bar is the comp's own drawing (5573:206, a 735.6 × 24.85 SVG): the
       grey track, the red fill to the score, and a tick at each band edge. -->
  <svg
    class="bar"
    role="img"
    aria-label="Score {shown} out of 100: {bandLabel(band)}"
    viewBox="0 0 735.6 24.85"
    preserveAspectRatio="none"
  >
    <rect class="track" x="0" y="8.24" width="735.6" height="5.73" />
    <rect class="fill" x="0" y="8.24" width={(735.6 * fill) / 100} height="5.73" />
    {#each [0.5, 245.37, 490.24, 735.1] as x (x)}
      <line class="tick" x1={x} x2={x} y1="0" y2="24.85" vector-effect="non-scaling-stroke" />
    {/each}
  </svg>
  <ul class="bands" aria-hidden="true">
    {#each BANDS as b (b.id)}
      <li class:current={b.id === band} class:ghost data-text={g(b.label)}>{v(b.label)}</li>
    {/each}
  </ul>

  <!-- A hair of roughness on every printed edge, as ink spreads into paper
       fibres; the displacement is under a pixel at the page's sizes. -->
  {#if inkFilter}
    <svg class="ink-filter" aria-hidden="true" focusable="false">
      <filter id="scorecard-ink" x="-2%" y="-2%" width="104%" height="104%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
        <feDisplacementMap
          in="SourceGraphic"
          scale="0.8"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  {/if}

  <p class="footer" class:ghost data-text={g(FOOTER_BY)} data-after={g(FOOTER_TAIL)}>
    {v(FOOTER_BY)}<span class="by" class:ghost data-text={g("Reddoor Creative.")}>
      {v("Reddoor Creative.")}
    </span>{v(FOOTER_TAIL)}
  </p>
</div>

<style>
  .scorecard {
    container-type: inline-size;
    position: relative;
    width: 100%;
    aspect-ratio: 997 / 721;
    color: #8b8c8d;
    font-family: pragmatica, helvetica, sans-serif;
  }

  .scorecard > * {
    position: absolute;
    margin: 0;
  }

  /* Printed, not pasted on: the ink is laid down at 80%, so the paper's grain
     and tone show through it. That is the colour of the comp's mock-up
     (5575:253), whose "62" reads rgb(226 67 91) on its paper; multiplying the
     ink in (#446) read rgb(197 20 31), a darker red than Tim drew. The logo
     is not ink: a client's small print would blur under the filter. It sits
     on its own white card (5573:205), as in Tim's comp and his mock-up; the
     operator took the card off and put it back on 2026-12-14. */
  .scorecard > :not(.paper, .ink-filter, .logo) {
    opacity: 0.8;
    filter: url(#scorecard-ink);
  }

  /* On a desktop the ink is plain (the operator, 2026-12-14: "Drop filter on
     desktop"). Drawing text through an SVG filter softens it, whatever the
     filter does: with its displacement at 0 the ink read as soft as at 0.8,
     on an edge-width measure against one flat strip (retina, 1440@2: 0.906
     in Chromium and 1.004 in WebKit with the filter, 0.993 and 1.220
     without). A desktop is a mouse or trackpad that hovers, at least 1024
     px wide, the test the 2026-12-15 measurements used; phones and tablets
     keep the roughened ink. The WebGL sheet, which draws on 1× screens,
     never drew the filter. */
  @media (pointer: fine) and (hover: hover) and (min-width: 1024px) {
    .scorecard > :not(.paper, .ink-filter, .logo) {
      filter: none;
    }
  }

  .ghost::before {
    content: attr(data-text);
  }

  .footer.ghost::after {
    content: attr(data-after);
  }

  .ink-filter {
    width: 0;
    height: 0;
  }

  .paper {
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .kicker {
    color: var(--color-primary, #d71920);
    font-size: 1.605cqw;
    font-weight: 700;
    line-height: 1.5;
  }

  .title {
    left: 12.689%;
    top: 22.965%;
    width: 45.94%;
    color: var(--color-primary, #d71920);
    font-family: "Besley", serif;
    font-size: 6.018cqw;
    font-weight: 400;
    line-height: 1.25;
  }

  .recipient {
    left: 63.183%;
    top: 25.4%;
    width: 26.08%;
  }

  .recipient p {
    margin: 0;
  }

  /* Every text role sets its own weight: the global `p` rule (weight 200)
     would otherwise win over what the certificate inherits. */
  .name {
    font-weight: 400;
    font-family: "Besley", serif;
    font-size: 2.608cqw;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .meta {
    font-size: 1.605cqw;
    font-weight: 400;
    line-height: 1.82;
  }

  .date {
    margin-top: 1.82em !important;
  }

  .score {
    left: 12.889%;
    top: 50.92%;
    font-size: 10.03cqw;
    font-weight: 700;
    line-height: 1;
    white-space: nowrap;
  }

  .mine {
    color: var(--color-primary, #d71920);
  }

  .of {
    color: #b2b2b2;
  }

  .logo {
    left: 62.617%;
    top: 48.526%;
    width: 22.305%;
    height: 12.243%;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 1.103cqw;
    padding: 0.8cqw 1.2cqw;
    background: #fff;
  }

  /* An empty slot keeps its place but shows no blank card. */
  .logo[data-logo="empty"] {
    background: none;
  }

  .logo img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }

  .bar {
    left: 13.579%;
    top: 67.226%;
    width: 73.676%;
    height: 3.446%;
  }

  .track {
    fill: #d9d9d9;
  }

  .fill {
    fill: var(--color-primary, #d71920);
  }

  .tick {
    stroke: #b2b2b2;
    stroke-width: 1;
  }

  /* The labels sit where the comp sets them, not centred in thirds: the first
     starts at x 210.6 of 997, the middle is centred on 512.8, and the last
     ends at 812 (5573:200, 5573:203, 5573:202). As percentages of the bar's
     span (135.4 to 870): 10.23%, 51.38% and 92.11%. */
  .bands {
    left: 13.579%;
    top: 70.67%;
    width: 73.676%;
    height: 1.5em;
    padding: 0;
    list-style: none;
    font-size: 1.605cqw;
    line-height: 1.5;
  }

  /* First and last by position, not by count. The bar (its ticks, the
     FrictionBand type) is drawn for three bands; with a fourth, the two middle
     labels would share the centre and need placing. */
  .bands li {
    position: absolute;
    top: 0;
    white-space: nowrap;
    left: 51.38%;
    translate: -50% 0;
  }

  .bands li:first-child {
    left: 10.23%;
    translate: none;
  }

  .bands li:last-child {
    left: auto;
    right: 7.89%;
    translate: none;
  }

  .footer {
    font-weight: 400;
    left: 13.579%;
    top: 79.97%;
    white-space: nowrap;
    font-size: 1.605cqw;
    line-height: 1.5;
  }

  .by {
    color: #bf1d1d;
  }
</style>
