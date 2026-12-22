import { describe, expect, it } from "vitest";
import type { ProjectDocument, ShowcaseDocument } from "../../../prismicio-types";
import { pickRelated } from "./related";

const MEDIA = ["branding", "product", "packaging", "print", "environmental", "digital"] as const;

type Options = {
  industry?: string;
  second?: string;
  media?: readonly (typeof MEDIA)[number][];
  tags?: string[];
  overrides?: [string | null, string | null];
};

const link = (uid: string | null | undefined) =>
  uid
    ? { link_type: "Document", id: `id-${uid}`, uid, type: "project" }
    : { link_type: "Document" };

function project(uid: string, options: Options = {}): ProjectDocument {
  const {
    industry = null,
    second = null,
    media = [],
    tags = [],
    overrides = [null, null],
  } = options;
  return {
    id: `id-${uid}`,
    uid,
    tags,
    data: {
      industry,
      second_industry: second,
      ...Object.fromEntries(MEDIA.map((medium) => [medium, media.includes(medium)])),
      relatedprojectoverride1: link(overrides[0]),
      relatedprojectoverride2: link(overrides[1]),
    },
  } as unknown as ProjectDocument;
}

function showcase(uids: (string | null)[], options: { featured?: string; tags?: string[] } = {}) {
  return {
    tags: options.tags ?? [],
    data: {
      featuredproject: link(options.featured),
      projects: uids.map((uid) => ({ project: link(uid) })),
    },
  } as unknown as ShowcaseDocument;
}

const uids = (picked: (ProjectDocument | null)[]) => picked.map((p) => p?.uid ?? null);
const filler = (count: number) => Array.from({ length: count }, (_, i) => project(`filler-${i}`));

describe("pickRelated: overrides", () => {
  const strong = project("strong", { industry: "Healthcare", media: MEDIA });
  const stronger = project("stronger", { industry: "Healthcare", media: MEDIA });
  const weak = project("weak");
  const weaker = project("weaker");
  const all = [strong, stronger, weak, weaker];

  it("gives both filled overrides their own slots over better matches", () => {
    const page = project("page", {
      industry: "Healthcare",
      media: MEDIA,
      overrides: ["weak", "weaker"],
    });
    expect(uids(pickRelated(page, [page, ...all], []))).toEqual(["weak", "weaker"]);
  });

  it("keeps a lone override in its slot and scores the other", () => {
    const first = project("page", { industry: "Healthcare", overrides: ["weak", null] });
    const second = project("page", { industry: "Healthcare", overrides: [null, "weak"] });
    const [one, two] = uids(pickRelated(first, [first, ...all], []));
    expect(one).toBe("weak");
    expect(two).toMatch(/^strong/);
    const [three, four] = uids(pickRelated(second, [second, ...all], []));
    expect(three).toMatch(/^strong/);
    expect(four).toBe("weak");
  });

  it("scores the slot when the override is hidden, missing, or the page itself", () => {
    const hidden = project("hidden", { tags: ["hide"] });
    for (const target of ["hidden", "deleted", "page"]) {
      const page = project("page", { industry: "Healthcare", overrides: [target, null] });
      const picked = uids(pickRelated(page, [page, hidden, ...all], []));
      expect(picked.toSorted()).toEqual(["strong", "stronger"]);
    }
  });

  it("does not repeat an override in the scored slot", () => {
    const page = project("page", { industry: "Healthcare", overrides: ["strong", null] });
    const [one, two] = uids(pickRelated(page, [page, strong, weak, weaker], []));
    expect(one).toBe("strong");
    expect(two).toMatch(/^weak/);
  });

  it("scores the second slot when both overrides name one project", () => {
    const page = project("page", { industry: "Healthcare", overrides: ["strong", "strong"] });
    expect(uids(pickRelated(page, [page, ...all], []))).toEqual(["strong", "stronger"]);
  });
});

describe("pickRelated: scoring", () => {
  it("ranks a shared industry over a shared showcase, every medium and every tag", () => {
    const page = project("page", { industry: "Sports", media: MEDIA, tags: ["a", "b", "c"] });
    const sameIndustry = project("same-industry", { industry: "Sports" });
    const rest = Array.from({ length: 12 }, (_, i) =>
      project(`rest-${i}`, { industry: "Arts", media: MEDIA, tags: ["a", "b", "c"] }),
    );
    const showcases = rest.map((other) => showcase(["page", other.uid]));
    const [one, two] = uids(pickRelated(page, [page, ...rest, sameIndustry], showcases));
    expect(one).toBe("same-industry");
    expect(two).toMatch(/^rest-/);
  });

  it("matches on either of two industries, from both sides", () => {
    const both = project("both", { industry: "Healthcare", second: "Government" });
    const first = project("first", { industry: "Healthcare" });
    const second = project("second", { industry: "Government" });
    const all = [both, first, second, ...filler(12)];
    expect(uids(pickRelated(both, all, [])).toSorted()).toEqual(["first", "second"]);
    expect(uids(pickRelated(first, all, []))[0]).toBe("both");
    expect(uids(pickRelated(second, all, []))[0]).toBe("both");
  });

  it("ranks a shared showcase over every medium and every tag", () => {
    const page = project("page", { media: MEDIA, tags: ["a", "b"] });
    const twins = Array.from({ length: 12 }, (_, i) =>
      project(`twin-${i}`, { media: MEDIA, tags: ["a", "b"] }),
    );
    const shown = project("shown");
    const picked = pickRelated(page, [page, ...twins, shown], [showcase(["page", null, "shown"])]);
    expect(uids(picked)[0]).toBe("shown");
  });

  it("counts a showcase's featured project as part of it", () => {
    const page = project("page");
    const picked = pickRelated(
      page,
      [page, ...filler(12), project("shown")],
      [showcase(["shown"], { featured: "page" })],
    );
    expect(uids(picked)[0]).toBe("shown");
  });

  it("ignores a hidden showcase", () => {
    const page = project("page", { media: ["print"] });
    const all = [
      page,
      project("shown"),
      project("a", { media: ["print"] }),
      project("b", { media: ["print"] }),
    ];
    const picked = pickRelated(page, all, [showcase(["page", "shown"], { tags: ["hide"] })]);
    expect(uids(picked).toSorted()).toEqual(["a", "b"]);
  });

  it("does not treat two projects with no industry as sharing one", () => {
    const page = project("page", { media: ["print"] });
    const all = [
      page,
      project("no-industry"),
      project("a", { industry: "Arts", media: ["print"] }),
      project("b", { industry: "Arts", media: ["print"] }),
    ];
    expect(uids(pickRelated(page, all, [])).toSorted()).toEqual(["a", "b"]);
  });

  it("breaks an industry tie by shared media and tags", () => {
    const page = project("page", { industry: "Arts", media: ["print", "digital"], tags: ["a"] });
    const peers = Array.from({ length: 12 }, (_, i) => project(`peer-${i}`, { industry: "Arts" }));
    const byMedium = project("by-medium", { industry: "Arts", media: ["print", "digital"] });
    const byTag = project("by-tag", { industry: "Arts", tags: ["a"] });
    expect(uids(pickRelated(page, [page, ...peers, byTag, byMedium], []))).toEqual([
      "by-medium",
      "by-tag",
    ]);
  });
});

describe("pickRelated: ties and exclusions", () => {
  it("picks the same projects whatever order they arrive in", () => {
    for (let i = 0; i < 20; i++) {
      const page = project(`page-${i}`);
      const all = [page, ...filler(10)];
      expect(uids(pickRelated(page, all.toReversed(), []))).toEqual(
        uids(pickRelated(page, all, [])),
      );
    }
  });

  it("spreads tied picks over the portfolio instead of repeating two of them", () => {
    const all = filler(30);
    const shown = new Set(all.flatMap((page) => uids(pickRelated(page, all, []))));
    expect(shown.size).toBeGreaterThan(10);
  });

  it("never offers the page itself, one project twice, or a hidden project", () => {
    const all = [
      ...filler(6),
      ...Array.from({ length: 6 }, (_, i) => project(`hidden-${i}`, { tags: ["hide"] })),
    ];
    for (const page of all) {
      const [one, two] = uids(pickRelated(page, all, []));
      expect(one).toMatch(/^filler-/);
      expect(two).toMatch(/^filler-/);
      expect(one).not.toBe(two);
      expect([one, two]).not.toContain(page.uid);
    }
  });

  it("leaves a slot empty when there is nothing left to show", () => {
    const page = project("page");
    expect(uids(pickRelated(page, [page, project("only")], []))).toEqual(["only", null]);
    expect(uids(pickRelated(page, [page], []))).toEqual([null, null]);
  });
});
