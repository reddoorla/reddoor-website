<script lang="ts">
  // The Brand Friction Survey, a pop-up over /friction-score.
  //
  // Content: Tim's Google Doc "Brand Friction Survey: Intro, Email Gate and
  // Questions" ($lib/friction-score/survey). Design: Nicole's column marked
  // ready in RD-Sales-Funnel-LP (intro 5595:238, Q1 5597:592, Q1 answered
  // 5596:399, Q2 5598:658, complete and gate 5601:1494), as a pop-up because
  // Tim said so in his own frame 5605:193: "This will be a pop-up. Most likely
  // people will be filling it out on their phone." Below 640px it fills the
  // screen.
  //
  // "Brand Friction Survey" is display size on the intro only and steps down
  // to the size in Tim's 5605:193 on every later screen. That is a reading of
  // Tim, Discord 2026-12-15: "I would like the headline to get smaller after
  // the first screen."
  //
  // Opened by any link to #brand-friction-survey (FRICTION_SCORE_CTA_HREF), in
  // the capture phase so SvelteKit's router never sees the click, and by
  // landing on the page with that hash (a click before hydration lands there).
  // Without JS the link reaches the page's <noscript> note instead.
  //
  // Modal mechanics are InquiryModal's: trapFocus (Escape closes, focus is
  // restored), the scroll lock, the backdrop, role="dialog" aria-modal, and the
  // radio-card options with real radio inputs.
  import { readSource } from "$lib/attribution";
  import { fade, scale } from "svelte/transition";
  import { tick } from "svelte";
  import { trapFocus } from "$lib/actions/trapFocus";
  import { loadTurnstile } from "$lib/turnstile";
  import {
    landedAt,
    prepareLead,
    readConsent,
    stillAgreed,
    trackLead,
    type PixelWindow,
  } from "$lib/consent/metaPixel";
  import { resolveTimeZone } from "$lib/schedule/slots";
  import * as publicEnv from "$app/env/public";
  import { SURVEY_ANCHOR } from "$lib/friction-score/config";
  import { scoreSurvey, type SurveyResult } from "$lib/friction-score/score";
  import { waitForToken, type TokenWidget } from "$lib/friction-score/token-wait";
  import {
    CATEGORIES,
    GATE,
    INTRO,
    ROLES,
    SCALE,
    STAGES,
    STATEMENTS,
  } from "$lib/friction-score/survey";
  import FrictionScorecardSheet from "./FrictionScorecardSheet.svelte";

  type Screen = "intro" | "question" | "gate" | "result";

  let open = $state(false);
  let screen = $state<Screen>("intro");
  let qIndex = $state(0);
  let answers = $state<(number | undefined)[]>(Array(STATEMENTS.length).fill(undefined));
  let firstName = $state("");
  let email = $state("");
  let company = $state("");
  let role = $state("");
  let stage = $state("");
  let botField = $state("");
  let status = $state<"idle" | "sending" | "error">("idle");
  let error = $state("");
  let result = $state<SurveyResult | null>(null);
  /** The gate field that failed the last check, for aria-invalid. */
  let invalid = $state("");
  /** What the certificate prints, frozen at submit. */
  let printed = $state<{ name: string; title: string; date: string } | null>(null);
  let openedAt = 0;
  let heading = $state<HTMLElement>();
  /** The Lead tag, decided when the gate shows (see decideLead in InquiryModal). */
  let leadTag = $state<{ eventId: string } | null | undefined>(undefined);

  const statement = $derived(STATEMENTS[qIndex]);
  const categoryLabel = $derived(CATEGORIES.find((c) => c.id === statement.category)?.label ?? "");
  const pad = (n: number) => String(n).padStart(2, "0");

  const motionDuration =
    typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 300
      : 0;

  async function go(next: Screen) {
    screen = next;
    error = "";
    status = "idle";
    if (next === "gate") decideLead();
    await tick();
    heading?.focus();
  }

  async function show() {
    if (!openedAt) openedAt = Date.now();
    // Consent may have been taken back while it was closed.
    if (screen === "gate") decideLead();
    open = true;
    await tick();
    heading?.focus();
  }

  function close() {
    open = false;
  }

  // Every CTA on the page is a link to #brand-friction-survey.
  $effect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.(`a[href$="#${SURVEY_ANCHOR}"]`);
      if (!link || (link as HTMLAnchorElement).pathname !== location.pathname) return;
      e.preventDefault();
      void show();
    };
    document.addEventListener("click", onClick, true);
    if (location.hash === `#${SURVEY_ANCHOR}`) void show();
    return () => document.removeEventListener("click", onClick, true);
  });

  // The scroll lock, as InquiryModal does it: scrollbar-gutter keeps the page
  // from jolting sideways when the bar goes; padding is the older fallback.
  $effect(() => {
    if (!open) return;
    const root = document.documentElement;
    const body = document.body;
    const prev = {
      overflow: body.style.overflow,
      gutter: root.style.scrollbarGutter,
      padRight: body.style.paddingRight,
    };
    if (typeof CSS !== "undefined" && CSS.supports?.("scrollbar-gutter", "stable")) {
      root.style.scrollbarGutter = "stable";
    } else {
      const barWidth = window.innerWidth - root.clientWidth;
      if (barWidth > 0) {
        const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${current + barWidth}px`;
      }
    }
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = prev.overflow;
      root.style.scrollbarGutter = prev.gutter;
      body.style.paddingRight = prev.padRight;
    };
  });

  // ---- Turnstile -----------------------------------------------------------
  // The reddoor site row requires Turnstile: central ingest stores a tokenless
  // submission as spam and emails nobody. The survey submits once, so the
  // widget renders on the gate and the submit waits for its token, failing
  // open (tokenless) after TOKEN_WAIT_MS unless a challenge is on screen.
  const siteKey = (publicEnv.PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();
  let turnstileEl = $state<HTMLDivElement>();
  let turnstileToken = "";
  let turnstileWidget: string | undefined;
  let turnstileDown = false;
  /** Cloudflare asked for a click and no token has come since: wait on. */
  let turnstileChallenged = false;
  /** Bumped when the widget is torn down, so a wait can tell it outlived it. */
  let turnstileGeneration = 0;
  /** How long a submit waits on a widget that neither mints nor asks for a
   *  click (a stalled api.js); past it the widget counts as down. */
  const TOKEN_WAIT_MS = 15_000;
  /** However a challenge behaves, a submit never waits longer than this. */
  const TOKEN_WAIT_CAP_MS = 180_000;
  const INTERRUPTED = "The security check was interrupted. Please try again.";

  $effect(() => {
    const el = turnstileEl;
    if (!el || !siteKey) return;
    let cancelled = false;
    let id: string | undefined;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled) return;
        id = turnstile.render(el, {
          sitekey: siteKey,
          appearance: "interaction-only",
          size: el.clientWidth < 300 ? "compact" : "flexible",
          callback: (token) => {
            turnstileToken = token;
            turnstileDown = false;
            turnstileChallenged = false;
          },
          "before-interactive-callback": () => {
            turnstileChallenged = true;
            turnstileDown = false;
            el.scrollIntoView({ block: "nearest" });
          },
          "expired-callback": () => {
            turnstileToken = "";
          },
          "error-callback": () => {
            turnstileToken = "";
          },
          "timeout-callback": () => {
            try {
              if (id !== undefined) turnstile.reset(id);
            } catch {
              // the wait's own timer decides
            }
          },
        });
        turnstileWidget = id;
        if (id === undefined) turnstileDown = true;
      })
      .catch(() => {
        turnstileDown = true;
      });
    return () => {
      cancelled = true;
      turnstileToken = "";
      turnstileWidget = undefined;
      turnstileDown = false;
      turnstileChallenged = false;
      turnstileGeneration++;
      try {
        if (id !== undefined) window.turnstile?.remove(id);
      } catch {
        // already gone
      }
    };
  });

  /**
   * The token for the submit about to go up, as InquiryModal takes it (review
   * round 1). `undefined` sends tokenless: no sitekey, or a widget that cannot
   * mint. `null` means the survey closed or the widget went away mid-wait, or
   * the cap passed: the submit must not go up at all, because ingest files a
   * tokenless post as spam and emails nobody.
   */
  async function takeTurnstileToken(): Promise<string | undefined | null> {
    if (!siteKey) return undefined;
    // A live view of the widget's state for the pure wait (token-wait.ts).
    const w = {
      get token() {
        return turnstileToken;
      },
      set token(v: string) {
        turnstileToken = v;
      },
      get down() {
        return turnstileDown;
      },
      set down(v: boolean) {
        turnstileDown = v;
      },
      get challenged() {
        return turnstileChallenged;
      },
      get generation() {
        return turnstileGeneration;
      },
      get open() {
        return open;
      },
    };
    const token = await waitForToken(w as TokenWidget, {
      waitMs: TOKEN_WAIT_MS,
      capMs: TOKEN_WAIT_CAP_MS,
    });
    if (token) {
      try {
        if (turnstileWidget !== undefined) window.turnstile?.reset(turnstileWidget);
      } catch {
        // the next submit waits for a fresh token or falls through as down
      }
    }
    return token;
  }

  function decideLead() {
    if (leadTag) {
      leadTag = stillAgreed(
        leadTag,
        readConsent(() => localStorage),
      );
      return;
    }
    try {
      leadTag = prepareLead(
        location.pathname,
        readConsent(() => localStorage),
      );
    } catch {
      leadTag = null;
    }
  }

  // Consent taken back in another tab, with the notice on screen here.
  $effect(() => {
    const recheck = () => {
      if (leadTag) decideLead();
    };
    window.addEventListener("storage", recheck);
    return () => window.removeEventListener("storage", recheck);
  });

  // ---- The questions -------------------------------------------------------
  function next(e: SubmitEvent) {
    e.preventDefault();
    if (answers[qIndex] === undefined) {
      // Cleared first, so a second press is announced again.
      error = "";
      void tick().then(() => (error = "Choose how true this is to continue."));
      return;
    }
    if (qIndex < STATEMENTS.length - 1) {
      qIndex += 1;
      error = "";
      void tick().then(() => heading?.focus());
    } else {
      void go("gate");
    }
  }

  function previous() {
    if (qIndex === 0) return;
    qIndex -= 1;
    error = "";
    void tick().then(() => heading?.focus());
  }

  // ---- The gate ------------------------------------------------------------
  const emailLooksValid = $derived(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()));

  function localDate(): string {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (status === "sending") return;
    const missing = !firstName.trim()
      ? ["survey-first-name", "Please tell us your first name."]
      : !emailLooksValid
        ? ["survey-email", "Please provide a valid email address."]
        : !company.trim()
          ? ["survey-company", "Please tell us your company."]
          : !role
            ? ["survey-role", "Please choose your role."]
            : null;
    invalid = "";
    if (missing) {
      status = "idle";
      error = "";
      await tick();
      status = "error";
      error = missing[1];
      invalid = missing[0];
      document.getElementById(missing[0])?.focus();
      return;
    }
    if (answers.some((a) => a === undefined)) {
      qIndex = answers.findIndex((a) => a === undefined);
      await go("question");
      return;
    }
    status = "sending";
    error = "";
    const complete = answers as number[];
    const token = await takeTurnstileToken();
    if (token === null) {
      // Closed mid-wait: nothing was sent, and the gate waits as they left it.
      // A wait that hit its cap, or a widget replaced while the survey stayed
      // open (closed and reopened inside one poll), says so.
      if (open) {
        status = "error";
        error = INTERRUPTED;
      } else {
        status = "idle";
      }
      return;
    }
    // After the wait, during which consent may have been taken back.
    if (leadTag) decideLead();
    const lead = leadTag;
    /** Whether the server counted it: a screened or tokenless post is answered with success too. */
    let counted: boolean;
    try {
      const res = await fetch("/api/friction-survey", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          firstName,
          email,
          company,
          role,
          stage,
          answers: complete,
          botField,
          ts: openedAt,
          // location.href keeps the campaign's utm_* params for the CRM note.
          sourceUrl: location.href,
          referrer: document.referrer,
          source: readSource(),
          timezone: resolveTimeZone(),
          ...(token ? { turnstileToken: token } : {}),
          ...(lead
            ? { metaLead: { eventId: lead.eventId, consent: "accepted", landedAt: landedAt() } }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        status = "error";
        error = data?.error ?? "Something went wrong. Please try again.";
        return;
      }
      counted = data?.lead === true;
    } catch {
      status = "error";
      error = "Something went wrong. Please try again.";
      return;
    }
    if (lead && counted)
      trackLead(
        window as unknown as PixelWindow,
        document,
        lead.eventId,
        readConsent(() => localStorage),
      );
    result = scoreSurvey(complete);
    printed = { name: firstName.trim(), title: company.trim(), date: localDate() };
    await go("result");
  }
</script>

{#if open}
  <div
    class="survey-backdrop"
    transition:fade={{ duration: motionDuration }}
    onclick={(e) => {
      if (e.target === e.currentTarget) close();
    }}
    aria-hidden="true"
  ></div>

  <div class="survey-wrap" transition:scale={{ duration: motionDuration, start: 0.97 }}>
    <div
      class="survey scrollbar-designed"
      role="dialog"
      aria-modal="true"
      aria-labelledby="survey-title"
      use:trapFocus={{ onEscape: close }}
    >
      <button type="button" class="survey-close" onclick={close} aria-label="Close">
        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
          <path d="M1 1L15 15M15 1L1 15" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>

      {#if screen === "intro"}
        <h2
          id="survey-title"
          class="title display"
          tabindex="-1"
          data-autofocus
          bind:this={heading}
        >
          {INTRO.headline}
        </h2>
        <p class="kicker">{INTRO.subhead}</p>
        <p class="intro-body">{INTRO.body}</p>
        <button type="button" class="btn btn-red" onclick={() => go("question")}>
          {INTRO.button}
        </button>
      {:else if screen === "question"}
        <h2 id="survey-title" class="title">{INTRO.headline}</h2>
        <!-- The visible count is decorative; the statement's heading carries
             "Statement N of 18" for assistive tech. -->
        <div class="progress" aria-hidden="true">
          <p class="progress-text">
            <span class="count">{pad(qIndex + 1)} of {STATEMENTS.length}</span>
            <span class="category">/ {categoryLabel}</span>
          </p>
          <span class="track">
            <span class="fill" style="width:{((qIndex + 1) / STATEMENTS.length) * 100}%"></span>
          </span>
        </div>

        <form class="question" onsubmit={next} novalidate>
          <h3
            class="statement"
            id="survey-statement"
            tabindex="-1"
            data-autofocus
            bind:this={heading}
          >
            <span class="sr-only">
              Statement {qIndex + 1} of {STATEMENTS.length}, {categoryLabel}:
            </span>
            {statement.text}
          </h3>
          <p class="lead-in" id="survey-lead-in">This is true:</p>
          <div
            class="options"
            role="radiogroup"
            aria-labelledby="survey-statement survey-lead-in"
            aria-describedby={error ? "survey-error" : undefined}
          >
            {#each SCALE as opt (opt.value)}
              <label class="option" class:is-selected={answers[qIndex] === opt.value}>
                <input
                  type="radio"
                  name="survey-answer-{statement.n}"
                  value={opt.value}
                  checked={answers[qIndex] === opt.value}
                  onchange={() => {
                    answers[qIndex] = opt.value;
                    error = "";
                  }}
                />
                <span>{opt.value} – {opt.label}</span>
              </label>
            {/each}
          </div>
          {#if error}
            <p id="survey-error" class="error" role="alert">{error}</p>
          {/if}
          <div class="nav">
            {#if qIndex > 0}
              <button type="button" class="btn btn-outline" onclick={previous}>
                Previous Question
              </button>
            {/if}
            <button type="submit" class="btn btn-red next">
              {qIndex < STATEMENTS.length - 1 ? "Next Question" : "Finish"}
            </button>
          </div>
        </form>
      {:else if screen === "gate"}
        <h2 id="survey-title" class="title" tabindex="-1" data-autofocus bind:this={heading}>
          {GATE.thanks}
        </h2>
        <div class="progress">
          <p class="progress-text"><span class="count">{GATE.kicker}</span></p>
          <span class="track"><span class="fill" style="width:100%"></span></span>
        </div>
        <h3 class="gate-headline">{GATE.headline}</h3>
        <p class="gate-body">{GATE.body}</p>

        <form class="gate" onsubmit={submit} novalidate>
          <div class="fields">
            <label class="sr-only" for="survey-first-name">First name (required)</label>
            <input
              id="survey-first-name"
              aria-invalid={invalid === "survey-first-name" || undefined}
              oninput={() => {
                if (invalid === "survey-first-name") invalid = "";
              }}
              aria-describedby={invalid === "survey-first-name" ? "survey-gate-error" : undefined}
              class="input"
              type="text"
              autocomplete="given-name"
              placeholder="First Name*"
              maxlength="100"
              required
              bind:value={firstName}
            />
            <label class="sr-only" for="survey-email">Email (required)</label>
            <input
              id="survey-email"
              aria-invalid={invalid === "survey-email" || undefined}
              oninput={() => {
                if (invalid === "survey-email") invalid = "";
              }}
              aria-describedby={invalid === "survey-email" ? "survey-gate-error" : undefined}
              class="input"
              type="email"
              autocomplete="email"
              placeholder="Email*"
              maxlength="254"
              required
              bind:value={email}
            />
            <label class="sr-only" for="survey-company">Company (required)</label>
            <input
              id="survey-company"
              aria-invalid={invalid === "survey-company" || undefined}
              oninput={() => {
                if (invalid === "survey-company") invalid = "";
              }}
              aria-describedby={invalid === "survey-company" ? "survey-gate-error" : undefined}
              class="input"
              type="text"
              autocomplete="organization"
              placeholder="Company*"
              maxlength="200"
              required
              bind:value={company}
            />
            <label class="sr-only" for="survey-role">Your role (required)</label>
            <select
              id="survey-role"
              aria-invalid={invalid === "survey-role" || undefined}
              oninput={() => {
                if (invalid === "survey-role") invalid = "";
              }}
              aria-describedby={invalid === "survey-role" ? "survey-gate-error" : undefined}
              class="input select"
              class:is-empty={!role}
              required
              bind:value={role}
            >
              <option value="" disabled>Your Role*</option>
              {#each ROLES as r (r)}<option value={r}>{r}</option>{/each}
            </select>
            <label class="sr-only" for="survey-stage">Company stage (optional)</label>
            <select
              id="survey-stage"
              class="input select"
              class:is-empty={!stage}
              bind:value={stage}
            >
              <option value="">Company Stage</option>
              {#each STAGES as s (s)}<option value={s}>{s}</option>{/each}
            </select>
          </div>

          <!-- Honeypot: hidden from people and assistive tech, filled by bots. -->
          <div class="hp" aria-hidden="true">
            <label for="survey-website">Website</label>
            <input
              id="survey-website"
              type="text"
              tabindex="-1"
              autocomplete="off"
              bind:value={botField}
            />
          </div>

          <button
            type="submit"
            class="btn btn-red submit"
            disabled={status === "sending"}
            aria-describedby={leadTag ? "survey-lead-note" : undefined}
          >
            {status === "sending" ? "Sending…" : GATE.button}
          </button>
          {#if status === "error"}
            <p id="survey-gate-error" class="error" role="alert">{error}</p>
          {/if}
          <p class="fine">{GATE.fine}</p>
          {#if leadTag}
            <p id="survey-lead-note" class="fine">
              We share a hashed copy of your email, plus your IP address, browser and cookie
              details, with Meta to measure our ads.
            </p>
          {/if}
          <div class="cf-turnstile" bind:this={turnstileEl}></div>
        </form>
      {:else if screen === "result" && result && printed}
        <h2 id="survey-title" class="title" tabindex="-1" data-autofocus bind:this={heading}>
          Your Brand Friction Scorecard
        </h2>
        <div class="progress">
          <p class="progress-text">
            <span class="count">Biggest Barrier</span>
            <span class="category">/ {result.biggestBarrier.label}</span>
          </p>
          <span class="track"><span class="fill" style="width:100%"></span></span>
        </div>

        <div class="certificate">
          <FrictionScorecardSheet
            name={printed.name}
            title={printed.title}
            date={printed.date}
            logo={null}
            score={result.overall}
          />
        </div>

        <h3 class="gate-headline">Your category breakdown</h3>
        <ul class="breakdown">
          {#each result.categories as c (c.id)}
            <li class:is-barrier={c.id === result.biggestBarrier.id}>
              <span class="cat-label">
                {c.label}
                {#if c.id === result.biggestBarrier.id}<span class="barrier-tag">
                    Biggest Barrier
                  </span>{/if}
              </span>
              <span class="cat-score">{c.score}<span class="of">/100</span></span>
              <span class="cat-track" aria-hidden="true">
                <span class="cat-fill" style="width:{c.score}%"></span>
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
{/if}

<style>
  .survey-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgb(38 38 38 / 0.88);
  }
  .survey-wrap {
    position: fixed;
    inset: 0;
    z-index: 61;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    pointer-events: none;
  }
  /* Nicole's frames hold a 760-wide column; the card is that column plus its
     padding. */
  .survey {
    position: relative;
    pointer-events: auto;
    width: 100%;
    max-width: 880px;
    max-height: calc(100dvh - 40px);
    overflow-y: auto;
    /* The sticky × sits in the padding; nothing scrolls sideways. */
    overflow-x: clip;
    padding: 56px 60px 56px;
    border-radius: 24px;
    background: #fff;
    font-family: "pragmatica", "helvetica", sans-serif;
    color: #000;
  }
  /* A phone gets the whole screen: Tim expects most people to answer there. */
  @media (max-width: 640px) {
    .survey-wrap {
      padding: 0;
    }
    .survey {
      max-height: 100dvh;
      height: 100dvh;
      border-radius: 0;
      padding: 64px 20px 32px;
    }
    /* The × sits 16px from the corner: the phone's padding is 64 / 20. */
    .survey .survey-close {
      top: -48px;
      margin: -48px -4px 0 0;
    }
  }

  /* Sticky, so it stays in reach when a long screen scrolls (on a phone it is
     the only way out besides Escape); the negative margins hold it in the
     corner without taking a line of its own. */
  .survey-close {
    position: sticky;
    /* Sticky offsets count from inside the card's padding (56px on top). */
    top: -40px;
    z-index: 1;
    float: right;
    margin: -40px -44px 0 0;
    border-radius: 50%;
    /* Opaque, so text scrolling under it never shows through its strokes. */
    background: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    color: #6e6f72;
    cursor: pointer;
    transition: color 300ms;
  }
  .survey-close:hover {
    color: #000;
  }
  .survey-close svg {
    width: 16px;
    height: 16px;
  }

  /* The headline: display size on the intro, stepped down after it (Tim's
     5605:193). Family and size pinned because the global h2 rule supplies its
     own. */
  .title {
    margin: 0 0 14px;
    font-family: "besley", "georgia", serif;
    font-weight: 400;
    font-size: clamp(26px, 3vw, 38px);
    line-height: 1.15;
    color: #d71920;
  }
  .title.display {
    font-size: clamp(40px, 6.2vw, 64px);
    line-height: 1.08;
    margin-bottom: 18px;
  }
  .title:focus,
  .statement:focus {
    outline: none;
  }

  .kicker {
    margin: 0 0 20px;
    font-size: 14px;
    font-weight: 300;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #d71920;
  }
  .intro-body {
    margin: 0 0 24px;
    max-width: 560px;
    font-family: "besley", "georgia", serif;
    font-size: clamp(19px, 2vw, 23px);
    line-height: 1.45;
  }

  .progress {
    margin-bottom: 24px;
  }
  .progress-text {
    margin: 0 0 6px;
    font-size: 12px;
    font-weight: 300;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .count {
    color: #d71920;
  }
  .category {
    color: #6e6f72;
  }
  .track {
    position: relative;
    display: block;
    height: 2px;
    background: #f5c6c8;
  }
  .fill {
    position: absolute;
    left: 0;
    top: -1px;
    height: 3px;
    background: #d71920;
    transition: width 300ms;
  }

  .statement {
    margin: 0 0 12px;
    font-family: "besley", "georgia", serif;
    font-weight: 400;
    font-size: clamp(21px, 2.3vw, 26px);
    line-height: 1.35;
  }
  .lead-in {
    margin: 0 0 10px;
    font-size: 14px;
    font-weight: 300;
    color: #000;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .option {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 12px;
    border: 1px solid #bbbdbf;
    border-radius: 4px;
    font-size: 15px;
    font-weight: 300;
    line-height: 1.3;
    color: #4d4d4f;
    cursor: pointer;
    transition: border-color 300ms;
  }
  .option:hover {
    border-color: #6e6f72;
  }
  .option.is-selected {
    border-color: #d71920;
    color: #000;
  }
  .option input {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: #d71920;
  }
  .option:has(input:focus-visible) {
    outline: 2px solid #d71920;
    outline-offset: 1px;
  }

  .nav {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    margin-top: 20px;
  }
  /* Tim's 5605:193 puts the lone Next Question on the right; with Previous
     beside it (Nicole's Q2) the pair splits to the two edges. */
  .next {
    margin-left: auto;
  }

  .btn {
    display: inline-block;
    padding: 10px 16px;
    border: 1px solid #d71920;
    border-radius: 4px;
    font-size: 14px;
    font-weight: 300;
    letter-spacing: 0.02em;
    cursor: pointer;
    transition:
      background-color 300ms,
      color 300ms;
  }
  .btn-red {
    background: #d71920;
    color: #fff;
  }
  .btn-red:hover {
    background: #aa1419;
    border-color: #aa1419;
  }
  .btn-red:disabled {
    opacity: 0.7;
    cursor: progress;
  }
  .btn-outline {
    background: #fff;
    color: #d71920;
  }
  .btn-outline:hover {
    background: #aa1419;
    border-color: #aa1419;
    color: #fff;
  }
  .btn:focus-visible {
    outline: 2px solid #d71920;
    outline-offset: 2px;
  }

  .error {
    margin: 12px 0 0;
    font-size: 14px;
    color: #d71920;
  }

  .gate-headline {
    margin: 0 0 8px;
    font-family: "besley", "georgia", serif;
    font-weight: 400;
    font-size: clamp(20px, 2vw, 24px);
    line-height: 1.3;
  }
  .gate-body {
    margin: 0 0 20px;
    font-size: 15px;
    font-weight: 300;
    line-height: 1.45;
    color: #4d4d4f;
  }
  .fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin-bottom: 18px;
  }
  @media (max-width: 640px) {
    .fields {
      grid-template-columns: 1fr;
    }
  }
  .input {
    width: 100%;
    min-height: 42px;
    padding: 9px 12px;
    border: 1px solid #bbbdbf;
    border-radius: 4px;
    background: #fff;
    font: inherit;
    font-size: 15px;
    font-weight: 300;
    color: #000;
  }
  .input::placeholder,
  .select.is-empty {
    color: #6e6f72;
  }
  .input:focus-visible {
    outline: 2px solid #d71920;
    outline-offset: 1px;
  }
  .fine {
    margin: 14px 0 0;
    font-size: 12px;
    line-height: 1.5;
    font-weight: 300;
    color: #4d4d4f;
  }
  .hp {
    position: absolute;
    left: -10000px;
    width: 1px;
    height: 1px;
    overflow: hidden;
  }
  .cf-turnstile {
    margin-top: 12px;
  }

  .certificate {
    margin: 4px 0 28px;
  }
  .breakdown {
    display: grid;
    gap: 14px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  .breakdown li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 12px;
    font-size: 15px;
    font-weight: 300;
  }
  .barrier-tag {
    margin-left: 8px;
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #d71920;
  }
  .cat-score {
    font-variant-numeric: tabular-nums;
  }
  .of {
    color: #6e6f72;
  }
  .cat-track {
    grid-column: 1 / -1;
    position: relative;
    height: 4px;
    background: #f0f0f0;
  }
  .cat-fill {
    position: absolute;
    inset: 0 auto 0 0;
    background: #6e6f72;
  }
  .is-barrier .cat-fill {
    background: #d71920;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
