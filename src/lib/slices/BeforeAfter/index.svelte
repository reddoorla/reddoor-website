<script lang="ts">
  import { isFilled } from "@prismicio/client";
  import { PrismicImage } from "@prismicio/svelte";
  import ContentWidth from "$lib/components/ContentWidth/ContentWidth.svelte";
  import SliceSection from "$lib/components/SliceSection.svelte";
  import { resolvePadding } from "$lib/utils/slicePadding";
  import handleIcon from "$lib/assets/icons/before-after/handle.svg";
  import type { BeforeAfterSlice } from "../../../../prismicio-types";
  import {
    GLIDE_MS,
    START_POSITION,
    glidePosition,
    positionFromKey,
    positionFromPointer,
    valueText,
  } from "./position";

  let { slice }: { slice: BeforeAfterSlice } = $props();

  const BEFORE_LABEL_COLOR: string = "#8B8C8D";
  const AFTER_LABEL_COLOR: string = "#FFFFFF";
  const HANDLE_LOW: string = "78.2%";
  const HANDLE_MIDDLE: string = "50%";
  const SLOP: number = 6;

  let position: number = $state(START_POSITION);
  let shownPosition: number = $state(START_POSITION);
  let glideFrame: number | null = null;
  let glideFrom: number = START_POSITION;
  let glideStart: number = 0;
  let dragging: boolean = $state(false);
  let activePointer: number | null = null;
  let pressStart: { x: number; y: number } | null = null;
  let dragStartPosition: number = START_POSITION;
  let box: HTMLDivElement | undefined = $state();
  let handle: HTMLDivElement | undefined = $state();

  const pad = $derived(resolvePadding(slice.primary));
  const hasBoth: boolean = $derived(
    isFilled.image(slice.primary.before_image) && isFilled.image(slice.primary.after_image),
  );
  const beforeLabel: string = $derived(slice.primary.before_label?.trim() || "Before");
  const afterLabel: string = $derived(slice.primary.after_label?.trim() || "After");
  const handleY: string = $derived(
    slice.primary.handle_height === "middle" ? HANDLE_MIDDLE : HANDLE_LOW,
  );

  function stopGlide(): void {
    if (glideFrame !== null) cancelAnimationFrame(glideFrame);
    glideFrame = null;
  }

  function jumpTo(next: number): void {
    stopGlide();
    position = next;
    shownPosition = next;
  }

  // Blends from where the glide began to the live `position`, so a drag that
  // starts mid-glide closes its gap in what is left of GLIDE_MS, then is 1:1.
  function onGlideFrame(now: number): void {
    const elapsed: number = now - glideStart;
    shownPosition = glidePosition(glideFrom, position, elapsed);
    glideFrame = elapsed < GLIDE_MS ? requestAnimationFrame(onGlideFrame) : null;
  }

  function glideTo(clientX: number): void {
    if (!box) return;
    const next: number = pointerPosition(box, clientX);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      jumpTo(next);
      return;
    }
    stopGlide();
    position = next;
    glideFrom = shownPosition;
    glideStart = performance.now();
    glideFrame = requestAnimationFrame(onGlideFrame);
  }

  function dragTo(clientX: number): void {
    if (!box) return;
    position = pointerPosition(box, clientX);
    if (glideFrame === null) shownPosition = position;
  }

  function pointerPosition(surface: HTMLDivElement, clientX: number): number {
    const rect: DOMRect = surface.getBoundingClientRect();
    return positionFromPointer(clientX, rect.left, rect.width);
  }

  $effect(() => stopGlide);

  function beginDrag(event: PointerEvent): void {
    box?.setPointerCapture(event.pointerId);
    dragging = true;
    pressStart = null;
    dragStartPosition = position;
    glideTo(event.clientX);
  }

  // Focus follows a finished drag, never a started one: the browser may still
  // turn a touch into a page scroll and cancel it.
  function focusHandle(): void {
    handle?.focus({ preventScroll: true });
  }

  function reset(): void {
    activePointer = null;
    pressStart = null;
    dragging = false;
  }

  function onPointerDown(event: PointerEvent): void {
    if (activePointer !== null) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    activePointer = event.pointerId;
    if (event.pointerType === "mouse") {
      event.preventDefault();
      beginDrag(event);
      return;
    }
    pressStart = { x: event.clientX, y: event.clientY };
  }

  function onPointerMove(event: PointerEvent): void {
    if (event.pointerId !== activePointer) return;
    // A mouse release can be lost (a ctrl-click menu on macOS, a window switch).
    if (event.pointerType === "mouse" && event.buttons === 0) {
      reset();
      return;
    }
    if (dragging) {
      dragTo(event.clientX);
      return;
    }
    if (!pressStart) return;
    const dx: number = Math.abs(event.clientX - pressStart.x);
    const dy: number = Math.abs(event.clientY - pressStart.y);
    if (dx > SLOP && dx > dy) beginDrag(event);
    else if (dy > SLOP) reset();
  }

  function onPointerUp(event: PointerEvent): void {
    if (event.pointerId !== activePointer) return;
    if (pressStart) glideTo(event.clientX);
    if (dragging) focusHandle();
    if (box?.hasPointerCapture(event.pointerId)) box.releasePointerCapture(event.pointerId);
    reset();
  }

  function onPointerCancel(event: PointerEvent): void {
    if (event.pointerId !== activePointer) return;
    // The browser took the touch for a scroll: put the divider back.
    if (dragging) jumpTo(dragStartPosition);
    reset();
  }

  function onKeyDown(event: KeyboardEvent): void {
    const next: number | null = positionFromKey(event.key, shownPosition);
    if (next === null) return;
    event.preventDefault();
    jumpTo(next);
  }
</script>

{#if hasBoth}
  <SliceSection
    {slice}
    class="w-screen relative {pad.padTop ? 'pt-12' : ''} {pad.padBottom ? 'pb-12' : ''}"
  >
    <ContentWidth>
      <div class="w-full flex justify-end">
        <div class="w-full {slice.primary.isFullContentWidth ? '' : 'md:w-4/5'}">
          <!-- The pointer surface repeats the slider below, which owns the keys. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            bind:this={box}
            data-before-after
            class="relative w-full aspect-[1018/876] overflow-clip select-none touch-pan-y {dragging
              ? 'cursor-grabbing'
              : 'cursor-ew-resize'}"
            style:--ba-position="{shownPosition}%"
            style:--ba-handle-y={handleY}
            onpointerdown={onPointerDown}
            onpointermove={onPointerMove}
            onpointerup={onPointerUp}
            onpointercancel={onPointerCancel}
          >
            <div
              data-before-after-side="before"
              class="absolute inset-0"
              style:background-color={slice.primary.before_background ?? undefined}
            >
              <PrismicImage
                class="absolute inset-0 w-full h-full object-cover pointer-events-none"
                field={slice.primary.before_image}
                imgixParams={{ auto: ["format", "compress"], fit: "max" }}
                widths={[640, 1024, 1600, 2400]}
                sizes="(min-width: 768px) 75vw, 92vw"
                loading="lazy"
                decoding="async"
                draggable="false"
              />
              <p
                aria-hidden="true"
                class="ba-label absolute top-3 left-3 md:top-4 md:left-4 m-0"
                style:color={slice.primary.before_label_color ?? BEFORE_LABEL_COLOR}
              >
                {beforeLabel}
              </p>
            </div>

            <div
              data-before-after-side="after"
              class="absolute inset-0"
              style:background-color={slice.primary.after_background ?? undefined}
              style:clip-path="inset(0 0 0 var(--ba-position))"
            >
              <PrismicImage
                class="absolute inset-0 w-full h-full object-cover pointer-events-none"
                field={slice.primary.after_image}
                imgixParams={{ auto: ["format", "compress"], fit: "max" }}
                widths={[640, 1024, 1600, 2400]}
                sizes="(min-width: 768px) 75vw, 92vw"
                loading="lazy"
                decoding="async"
                draggable="false"
              />
              <p
                aria-hidden="true"
                class="ba-label absolute top-3 right-3 md:top-4 md:right-4 m-0"
                style:color={slice.primary.after_label_color ?? AFTER_LABEL_COLOR}
              >
                {afterLabel}
              </p>
            </div>

            <span aria-hidden="true" class="ba-line ba-line-top absolute"></span>
            <span aria-hidden="true" class="ba-line ba-line-bottom absolute"></span>

            <div
              bind:this={handle}
              role="slider"
              tabindex="0"
              aria-label="{beforeLabel} and {afterLabel} comparison"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(position)}
              aria-valuetext={valueText(position, beforeLabel, afterLabel)}
              class="ba-handle absolute rounded-full focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-dark"
              onkeydown={onKeyDown}
            >
              <img src={handleIcon} alt="" class="block w-full h-full" draggable="false" />
            </div>
          </div>
        </div>
      </div>
    </ContentWidth>
  </SliceSection>
{/if}

<style>
  .ba-label {
    font-family: pragmatica, helvetica, sans-serif;
    font-weight: 700;
    font-size: 19px;
    line-height: 1.6;
    text-transform: uppercase;
    pointer-events: none;
  }

  [data-before-after] {
    --ba-handle: 48px;
  }

  .ba-handle {
    left: var(--ba-position);
    top: var(--ba-handle-y);
    width: var(--ba-handle);
    height: var(--ba-handle);
    transform: translate(-50%, -50%);
  }

  .ba-line {
    left: var(--ba-position);
    width: 1px;
    background-color: #bf1d1d;
    forced-color-adjust: none;
    transform: translateX(-50%);
    pointer-events: none;
  }

  .ba-line-top {
    top: 0;
    height: calc(var(--ba-handle-y) - var(--ba-handle) / 2);
  }

  .ba-line-bottom {
    top: calc(var(--ba-handle-y) + var(--ba-handle) / 2);
    bottom: 0;
  }

  @media (min-width: 768px) {
    [data-before-after] {
      --ba-handle: 77px;
    }
  }
</style>
