<script lang="ts">
  // The certificate as a sheet of paper lying on a desk: Tim's "envelope"
  // (Discord, 2026-12-14). His mock-up (5575:253, re-exported with the labels
  // flipped) is not a flat plane: the long edges bow, the sheet is lit from
  // the upper left, and its shadow is tight where it touches the desk and
  // wider where it lifts. This draws that around the live FrictionScorecard,
  // so a certificate with anyone's name, logo and score sits on the desk the
  // same way. The bow is drawn whatever the parent does; the hero's .tilt
  // (and the phone layout's gentler turn) lays the bowed sheet on the desk.
  //
  // It is an illustration: the sheet is one image whose label carries the
  // certificate's words. Its eight copies print their words as generated
  // content (FrictionScorecard's `ghost`), which no browser's find-in-page
  // matches and no crawler reads as text; each strip is also `inert`, so
  // nothing in it is focused or read out. A page that already labels
  // it (the hero) can hide it whole. Its shadow reaches about 9% of its width
  // beyond its box on the right and bottom, so a parent that clips overflow
  // needs that much room.
  //
  // The bow. Fitted to the outline of Tim's PNG (alpha > 250) through the
  // hero's own transform chain, the sheet's middle drops by SAG of its width
  // in its own plane, falling off as a parabola to nothing at the short
  // edges, which stay straight. A real bent sheet cannot do this: a cylinder
  // fitted the same way bows its edges 2.5px where Tim's bow 6px. His is an
  // envelope warp, a 2D drawing operation, and so is this one.
  //
  // CSS cannot bend an element, so the sheet is cut into STRIPS vertical
  // strips, each a whole copy of the certificate clipped to its own slice,
  // each moved down and skewed so its two edges sit on the parabola. The
  // slices meet exactly: a strip's right edge and the next one's left edge
  // land on the same two points. The chord between them is off the curve by
  // SAG / STRIPS² of the width, a tenth of a pixel at the hero's size.
  //
  // That is what the server renders, and what shows without JavaScript or
  // WebGL2. Skewing each copy resamples it, which softens the certificate in
  // Chromium (#453), so on the client sheet-gl.ts draws the same sheet with
  // WebGL, bent and turned in one step, reading every position, font and
  // colour from these strips; the paper is hidden once the canvas holds it.
  import { onMount } from "svelte";
  import FrictionScorecard from "./FrictionScorecard.svelte";
  import { SAG, drop } from "$lib/friction-score/bow";
  import type { SheetGL } from "$lib/friction-score/sheet-gl";
  import { bandLabel, frictionBand, normaliseScore } from "$lib/friction-score/score";

  interface Props {
    name: string;
    title: string;
    date: string;
    logo?: { src: string; alt: string } | null;
    score: number;
    /** The image's accessible name. By default it reads the certificate. */
    label?: string;
    class?: string;
  }

  let { class: className = "", label, ...card }: Props = $props();

  const name = $derived(
    label ??
      `A Brand Friction Scorecard: ${normaliseScore(card.score)} out of 100, ${bandLabel(frictionBand(card.score))}, prepared for ${card.name}, ${card.title}`,
  );

  const STRIPS = 8;
  /** Each strip reaches this far (% of the width) back over the one to its
      left (it paints later), so no hairline of the desk shows between two
      antialiased edges. Every copy's paper is opaque, so the overlap is
      invisible. */
  const OVERLAP = 0.4;

  const strips = Array.from({ length: STRIPS }, (_, i) => {
    const x0 = i / STRIPS;
    const x1 = (i + 1) / STRIPS;
    // Straight line through the parabola's points at x0 and x1, about x0.
    const y0 = SAG * drop(x0);
    const slope = (SAG * (drop(x1) - drop(x0))) / (x1 - x0);
    const left = i === 0 ? -1 : x0 * 100 - OVERLAP;
    const right = i === STRIPS - 1 ? -1 : 100 - x1 * 100;
    return {
      clip: `inset(-10% ${right.toFixed(3)}% -10% ${left.toFixed(3)}%)`,
      origin: `${(x0 * 100).toFixed(3)}% 50%`,
      // cqw: 1% of the sheet's width (the sheet is the container).
      transform: `translateY(${(y0 * 100).toFixed(4)}cqw) skewY(${Math.atan(slope).toFixed(5)}rad)`,
    };
  });

  // The shadow on the desk, in the certificate's design units (997 × 721).
  // Measured off Tim's PNG, whose shadow is black at partial alpha: none on
  // the top and left edges, a long soft one all along the right edge, and on
  // the bottom edge almost nothing at the middle, where the sheet touches the
  // desk, widening to the right edge's toward both corners, where it lifts.
  // The right edge's falloff is two blurred shapes tucked under the paper
  // (the CSS sets their blur). Each shape's bottom edge rises toward the
  // middle by `rise`, so the middle's shadow is hidden under the paper.
  const W = 997;
  const H = 721;
  function ground(inset: {
    top: number;
    right: number;
    left: number;
    bottom: number;
    rise: number;
  }) {
    // Along the top and bottom the shape follows the paper's bow, so its
    // inset holds; the bottom also rises by `rise`, cubed so that the lift
    // stays near the middle and the corners keep the right edge's shadow.
    const pts: string[] = [];
    const xAt = (x: number) => (inset.left + x * (W - inset.left - inset.right)).toFixed(1);
    for (let i = 0; i <= 16; i++) {
      const x = i / 16;
      pts.push(`${xAt(x)},${(inset.top + SAG * W * drop(x)).toFixed(1)}`);
    }
    for (let i = 16; i >= 0; i--) {
      const x = i / 16;
      const y = H - inset.bottom + SAG * W * drop(x) - inset.rise * drop(x) ** 3;
      pts.push(`${xAt(x)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  }
  let sheet: HTMLDivElement;
  let gl: SheetGL | null = null;
  let drawn = $state(false);

  onMount(() => {
    let gone = false;
    import("$lib/friction-score/sheet-gl")
      .then(({ mountSheetGL }) => {
        if (!gone) gl = mountSheetGL(sheet, (ok) => (drawn = ok));
      })
      .catch(() => {});
    return () => {
      gone = true;
      gl?.destroy();
    };
  });

  // Draw again when the certificate's words, logo or score change. Effects
  // run after the DOM has been updated, so the strips already hold them.
  $effect(() => {
    void [card.name, card.title, card.date, card.logo?.src, card.score];
    gl?.redraw();
  });

  const near = ground({ top: 45, right: 12, left: 49, bottom: 4, rise: 55 });
  const far = ground({ top: 160, right: 46, left: 177, bottom: 30, rise: 185 });
</script>

<div
  class="sheet {className}"
  role="img"
  aria-label={name}
  data-gl={drawn ? "" : undefined}
  bind:this={sheet}
>
  <svg class="ground near" viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
    <polygon points={near} />
  </svg>
  <svg class="ground far" viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
    <polygon points={far} />
  </svg>
  <div class="paper">
    {#each strips as s, i (i)}
      <div
        class="strip"
        style:clip-path={s.clip}
        style:transform-origin={s.origin}
        style:transform={s.transform}
        inert
      >
        <FrictionScorecard {...card} inkFilter={i === 0} ghost />
        <div class="light"></div>
      </div>
    {/each}
  </div>
</div>

<style>
  .sheet {
    container-type: inline-size;
    position: relative;
    width: 100%;
    aspect-ratio: 997 / 721;
  }

  .paper,
  .strip,
  .light {
    position: absolute;
    inset: 0;
  }

  /* Once the canvas holds the sheet, the paper is not shown (the ground
     shadows still are). It stays in the document, laid out and visible to
     style: it is what the canvas is drawn from, and drawn again from when the
     props or the size change. */
  .sheet[data-gl] .paper {
    opacity: 0;
  }

  /* Where the sheet touches the desk: a hairline of shadow hugging the bent
     outline, offset down so the top and left edges barely carry it. */
  .paper {
    filter: drop-shadow(0 0.08cqw 0.1cqw rgb(0 0 0 / 0.3));
  }

  /* The shadow cast on the desk (the polygons above). Blur radii are the
     right edge's two fitted falloffs, 12.8px and 54px on a 649.5px sheet. */
  .ground {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    /* Each shape its own layer (two in all). Without it, Chromium rasterises the wide blur and the
       paper together at a low scale under the hero's 3D turn, and the whole
       certificate goes soft: Laplacian variance 110 against 468 with it
       (a 2x crop of the hero at 1440). WebKit is sharp either way. */
    will-change: transform;
  }

  .near {
    filter: blur(1.97cqw);
  }

  .far {
    opacity: 0.275;
    filter: blur(8.3cqw);
  }

  /* The light: brightest at the upper left, falling off about 6% to the
     right edge and 3% to the bottom, as Tim's paper does. Multiplied, so it
     darkens the paper and the ink alike. */
  .light {
    background:
      linear-gradient(to right, #fff 12%, rgb(240 240 240)),
      linear-gradient(to bottom, #fff 15%, rgb(247 247 247));
    background-blend-mode: multiply;
    mix-blend-mode: multiply;
    pointer-events: none;
  }
</style>
