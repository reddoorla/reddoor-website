<script lang="ts">
  // The Brand Friction lead-gen landing page: Tim's Figma, RD-Sales-Funnel-LP,
  // frame 5575:215 "Lead Gen Landing page" (1440 × 1896). Staging only until
  // the quiz exists; the gate is in +page.server.ts.
  //
  // The copy is the frame's, word for word. There is no phone frame: below
  // 1264 the certificate leaves its overlap on the hero's edge and joins the
  // column, the three points stack, and the red band's kicker sits over its
  // headline.
  //
  // Every "Get My Friction Score" button takes FRICTION_SCORE_CTA_HREF from
  // $lib/friction-score/config and nothing else: a link to
  // #brand-friction-survey, which opens the Brand Friction Survey pop-up
  // (FrictionSurvey). Without JS it reaches the <noscript> note below.
  import DefaultButton from "$lib/components/Buttons/DefaultButton.svelte";
  import FrictionScorecardSheet from "$lib/components/friction-score/FrictionScorecardSheet.svelte";
  import FrictionSurvey from "$lib/components/friction-score/FrictionSurvey.svelte";
  import sampleLogo from "$lib/assets/friction-score/sample-logo-medtech.webp";
  import {
    FALLBACK_ANCHOR,
    FRICTION_SCORE_CTA_HREF,
    SURVEY_ANCHOR,
  } from "$lib/friction-score/config";

  const CTA = "Get My Friction Score";

  // Tim's sample certificate, as drawn in the hero.
  const sample = {
    name: "John Hammersmith",
    title: "VP of Marketing",
    date: "2026-12-12",
    logo: { src: sampleLogo, alt: "MedTech" },
    score: 62,
  };
</script>

<div class="page">
  <section class="hero bg-paper">
    <div class="frame">
      <header class="bar">
        <a href="/" class="wordmark">Reddoor Creative</a>
        <DefaultButton href={FRICTION_SCORE_CTA_HREF} text={CTA} filled red large class="cta" />
      </header>

      <div class="copy">
        <h1 class="headline">Is your brand slowing down your next yes?</h1>
        <p class="lead">
          Investors, clinicians and hospital buyers decide fast. Take the free 4-minute Brand
          Friction Survey and see exactly where your brand is helping you and where it's quietly
          costing you.
        </p>
        <DefaultButton href={FRICTION_SCORE_CTA_HREF} text={CTA} red large class="cta" />
      </div>
    </div>

    <div
      class="certificate"
      role="img"
      aria-label="A sample Brand Friction Scorecard: 62 out of 100, prepared for John Hammersmith, VP of Marketing"
    >
      <!-- An illustration with Tim's sample data: the label above names it, so
           its own text is hidden from assistive tech. -->
      <div class="tilt" aria-hidden="true">
        <FrictionScorecardSheet {...sample} />
      </div>
    </div>
  </section>

  <section class="learn" id={FALLBACK_ANCHOR}>
    <h2 class="learn-title">What you’ll learn:</h2>
    <ol class="points">
      <li>
        <span class="n">01</span>
        <span>Your Brand Friction Score from 0 to 100 and what to do next.</span>
      </li>
      <li>
        <span class="n">02</span>
        <span>How your brand lands with investors, clinicians and hospital buyers.</span>
      </li>
      <li>
        <span class="n">03</span>
        <span>Areas of your brand that need the most work to reduce friction.</span>
      </li>
    </ol>
  </section>

  <section class="friction bg-paper-red">
    <p class="kicker">What do you mean, Friction?</p>
    <div class="friction-body">
      <h2 class="friction-title">Great tech doesn’t sell itself.</h2>
      <p>
        You've built something that can change patient care. But great technology doesn't sell
        itself. When your message is hard to follow, your deck feels scattered or your website looks
        early stage, people hesitate. Hesitation looks like slow follow-ups, extra diligence and
        "let's circle back next quarter."
      </p>
      <p>That's brand friction.</p>
      <p>Most founders can feel it. Few can see where it's coming from.</p>
      <div class="friction-cta">
        <DefaultButton href={FRICTION_SCORE_CTA_HREF} text={CTA} large class="cta" />
      </div>
      <p>PS. It’s free and takes less than 5 minutes.</p>
    </div>
  </section>

  <!-- The survey needs JS. Without it, every CTA lands here. -->
  <noscript>
    <section class="no-js" id={SURVEY_ANCHOR}>
      <p>
        The Brand Friction Survey needs JavaScript. Turn it on and reload, or email
        <a href="mailto:info@reddoorla.com">info@reddoorla.com</a> and we’ll send it to you.
      </p>
    </section>
  </noscript>
</div>

<FrictionSurvey />

<style>
  .no-js {
    padding: 40px var(--edge);
    font-size: 17px;
    font-weight: 300;
  }
  .no-js a {
    color: #d71920;
    text-decoration: underline;
  }

  /* The design is 1440 wide with an 80px gutter (the header sits 10px further
     in); the gutter scales with the page so 1280 keeps the same proportions,
     and bottoms out at 20px on a phone. */
  /* Past 1440 the page does not grow: every section's content sits on a
     1440 stage centred in the window (the paper and red band still run full
     width), and --u is 1% of that stage, so the overlapping certificate and
     the headline beside it scale together and never meet. */
  .page {
    --gutter: clamp(20px, 5.556vw, 80px);
    --u: min(1vw, 14.4px);
    --stage-left: max(0px, (100vw - 1440px) / 2);
    --edge: calc(var(--stage-left) + var(--gutter));
    overflow-x: clip;
    background: #fff;
  }

  .hero {
    position: relative;
  }

  .frame {
    padding: 0 var(--edge) 45px;
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-top: 20px;
    min-height: 75px;
  }

  @media (min-width: 1264px) {
    .bar {
      padding-inline: 10px 20px;
    }
  }

  /* The comp's wordmark grey (#8b8c8d) is 3.3:1 on the paper; this is the
     nearest grey that clears AA. */
  .wordmark {
    margin: 0;
    color: #6b6c6d;
    font-family: pragmatica, helvetica, sans-serif;
    font-size: 17px;
    font-weight: 300;
    line-height: 1.75;
    white-space: nowrap;
    text-decoration: none;
    transition: opacity 0.3s;
  }

  .wordmark:hover {
    opacity: 0.8;
  }

  .bar :global(.cta) {
    margin-bottom: 0;
  }

  .copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 40px;
    margin-top: clamp(32px, 5.07vw, 73px);
  }

  .headline {
    max-width: calc(67.4 * var(--u));
    margin: 0;
    color: var(--color-primary, #d71920);
    font-family: "Besley", serif;
    font-size: clamp(44px, 6.667vw, 96px);
    font-weight: 400;
    line-height: 1.35;
  }

  .lead {
    max-width: 531px;
    margin: 0;
    color: #000;
    font-family: pragmatica, helvetica, sans-serif;
    font-size: 21px;
    font-weight: 300;
    line-height: 30px;
  }

  .copy :global(.cta) {
    margin-bottom: 0;
  }

  /* The certificate lies on the desk, turned and tipped away, as in the comp's
     mock-up (5575:253). The box is #447's, fitted to that mock-up's four
     corners at (766, 495), (1373, 650), (1259, 1054) and (618, 884). The turn
     was refitted with the sheet's bow (FrictionScorecardSheet) to the whole
     outline of Tim's PNG, every edge point, not only the corners: it lands
     within 0.9px rms (1.9px at worst) of it at 1440. Every length is in --u,
     the depth included, so 1264 is the same picture as 1440, only smaller.
     The shadow and light are the sheet's own. */
  .certificate {
    position: absolute;
    left: calc(var(--stage-left) + 47.067 * var(--u));
    bottom: calc(-11.742 * var(--u));
    width: calc(45.107 * var(--u));
    pointer-events: none;
  }

  .tilt {
    transform: perspective(calc(245.206 * var(--u))) rotateZ(18.273deg) rotateX(27.09deg)
      rotateY(-7.792deg);
    transform-origin: 50% 50%;
  }

  /* 56px of white below the paper, then the comp's 50px padding; 101px under
     the points before the red band. */
  .learn {
    padding: 106px var(--edge) 101px;
  }

  .learn-title {
    max-width: 762px;
    margin: 0;
    padding-bottom: 21px;
    border-bottom: 1px solid var(--color-primary, #d71920);
    color: var(--color-primary, #d71920);
    font-family: "Besley", serif;
    font-size: 26px;
    font-weight: 400;
    line-height: 1.45;
  }

  .points {
    display: grid;
    grid-template-columns: repeat(3, 238px);
    gap: 23px;
    margin: 27px 0 0;
    padding: 0;
    list-style: none;
    font-family: pragmatica, helvetica, sans-serif;
    font-size: 21px;
    font-weight: 300;
    line-height: 30px;
    color: #000;
  }

  .points li {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .n {
    color: var(--color-primary, #d71920);
  }

  .friction {
    display: grid;
    /* The comp's column starts at 20% of the PAGE + 51.6px; a % here would
       resolve against the grid's own width, so it is in stage units. */
    grid-template-columns: calc(20 * var(--u) + 51.6px - var(--gutter)) minmax(0, 794px);
    padding: 89px var(--edge) 64px;
    color: #f3f3f3;
  }

  .kicker {
    margin: 20px 0 0;
    max-width: 197px;
    color: #fff;
    font-family: pragmatica, helvetica, sans-serif;
    font-size: 16px;
    font-weight: 700;
    line-height: 1.5;
  }

  .friction-body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    font-family: pragmatica, helvetica, sans-serif;
    font-size: 21px;
    font-weight: 300;
    line-height: 30px;
  }

  /* The type is set on the <p> itself: the global `p` rule in app.css
     (18px, weight 200) would otherwise beat what the column inherits. */
  .friction-body p {
    margin: 0 0 30px;
    font-size: 21px;
    font-weight: 300;
    line-height: 30px;
  }

  .friction-body p:last-child {
    margin-bottom: 0;
  }

  .friction-title {
    margin: 0 0 13px;
    color: #fff;
    font-family: "Besley", serif;
    font-size: 56px;
    font-weight: 400;
    line-height: 1.35;
  }

  .friction-cta {
    margin: 13px 0 43px;
  }

  .friction-cta :global(.cta) {
    margin-bottom: 0;
  }

  /* Below 1264 there is no room beside the hero's copy: narrower, the
     overlapping certificate reaches into the lead's 531px box, and only the
     current line wrap keeps the words clear of it. So below 1264 the
     certificate joins the column under the hero's button, tipped less, and the
     three points and the red band stack. */
  @media (max-width: 1263px) {
    .headline {
      max-width: none;
    }

    .certificate {
      position: relative;
      left: auto;
      bottom: auto;
      width: min(100% - 3 * var(--gutter), 600px);
      margin: 0 auto -48px;
    }

    .tilt {
      transform: perspective(1600px) rotateX(18deg) rotateZ(5deg);
    }

    .learn {
      padding-top: 88px;
      padding-bottom: 72px;
    }

    .points {
      grid-template-columns: minmax(0, 1fr);
      gap: 24px;
    }

    .friction {
      grid-template-columns: minmax(0, 1fr);
      padding-top: 64px;
      padding-bottom: 40px;
    }

    .kicker {
      margin: 0 0 16px;
      max-width: none;
    }

    .friction-title {
      font-size: 40px;
    }
  }

  @media (max-width: 767px) {
    .lead,
    .points,
    .friction-body {
      font-size: 18px;
      line-height: 28px;
    }

    .friction-body p {
      margin-bottom: 28px;
      font-size: 18px;
      line-height: 28px;
    }

    .friction-cta {
      margin-top: 12px;
    }

    .friction-title {
      font-size: 36px;
    }

    .bar :global(.cta.large) {
      padding: 10px 14px;
      font-size: 15px;
    }

    /* At 320 the wordmark and the button do not fit on one line; the wordmark
       gives way and wraps, the button never does. */
    .wordmark {
      min-width: 0;
      white-space: normal;
      line-height: 1.3;
    }
  }
</style>
