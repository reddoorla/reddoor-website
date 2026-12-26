import { describe, expect, it } from "vitest";
import { ssr, renderText } from "$lib/report/ssr-test-harness";

/**
 * WCAG 2.5.3, Label in Name, on what the card renders. cardLabel.test.ts works
 * out "visible" from the helper's own inputs, so it cannot see the slice stop
 * passing one of them, or the caption gain a line the name does not carry.
 */
const FeaturedProject = await ssr<{ slice: unknown }>(
  "src/lib/slices/FeaturedProject/index.svelte",
);

const slice = (title: string | null, services: string | null) => ({
  id: "featured",
  slice_type: "featured_project",
  variation: "default",
  primary: {
    title,
    services,
    image: {
      url: "https://images.prismic.io/reddoor/plate.jpg",
      alt: "An iMac showing the MSOT site",
      dimensions: { width: 2400, height: 1551 },
      edit: { x: 0, y: 0, zoom: 1, background: "transparent" },
    },
    link: { link_type: "Web", url: "https://reddoorla.com/portfolio/msot" },
    isAnimated: false,
  },
  items: [],
});

/** Lowercased with punctuation stripped, as axe's `label-content-name-mismatch` compares. */
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

function cardLink(html: string) {
  const [, attributes, inner] = html.match(/<a\b([^>]*)>(.*?)<\/a>/s)!;
  return {
    name: attributes!.match(/\baria-label="([^"]*)"/)?.[1] ?? "",
    visible: inner!.replace(/<svg\b.*?<\/svg>/gs, " ").replace(/<[^>]+>/g, " "),
  };
}

describe("the featured project card's link", () => {
  it.each([
    ["Medical Solutions of Texas", "brand, digital"],
    ["Medical Solutions of Texas", null],
    [null, "brand, digital"],
  ])("has everything its caption shows in its name (title %s, services %s)", (title, services) => {
    const { name, visible } = cardLink(
      renderText(FeaturedProject, { slice: slice(title, services) }),
    );
    // The control: the caption did render what the document holds.
    for (const shown of [title, services]) if (shown) expect(visible).toContain(shown);
    expect(normalize(name)).toContain(normalize(visible));
  });
});
