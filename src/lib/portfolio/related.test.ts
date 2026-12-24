import { describe, expect, it } from "vitest";
import type { ProjectDocument, ShowcaseDocument } from "../../../prismicio-types";
import { pickRelated } from "./related";

const MEDIA = ["branding", "product", "packaging", "print", "environmental", "digital"] as const;

type Options = {
  industry?: string;
  second?: string;
  media?: readonly (typeof MEDIA)[number][];
  tags?: string[];
  published?: string;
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
    first_publication_date: options.published,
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

/** The route fetches the page apart from the list, so it is never the same object. */
const pick = (page: ProjectDocument, projects: ProjectDocument[], showcases: ShowcaseDocument[]) =>
  pickRelated(structuredClone(page), projects, showcases);

const uids = (picked: (ProjectDocument | null)[]) => picked.map((p) => p?.uid ?? null);
/** Each filler is a day newer than the one before it. */
const filler = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    project(`filler-${i}`, { published: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }),
  );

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
    expect(uids(pick(page, [page, ...all], []))).toEqual(["weak", "weaker"]);
  });

  it("keeps a lone override in its slot and scores the other", () => {
    const first = project("page", { industry: "Healthcare", overrides: ["weak", null] });
    const second = project("page", { industry: "Healthcare", overrides: [null, "weak"] });
    const [one, two] = uids(pick(first, [first, ...all], []));
    expect(one).toBe("weak");
    expect(two).toMatch(/^strong/);
    const [three, four] = uids(pick(second, [second, ...all], []));
    expect(three).toMatch(/^strong/);
    expect(four).toBe("weak");
  });

  it("scores the slot when the override is hidden, missing, or the page itself", () => {
    const hidden = project("hidden", { tags: ["hide"] });
    for (const target of ["hidden", "deleted", "page"]) {
      for (const overrides of [
        [target, null],
        [null, target],
      ] as [string | null, string | null][]) {
        const page = project("page", { industry: "Healthcare", overrides });
        const picked = uids(pick(page, [page, hidden, ...all], []));
        expect(picked.toSorted()).toEqual(["strong", "stronger"]);
      }
    }
  });

  it("does not repeat an override in the scored slot", () => {
    const page = project("page", { industry: "Healthcare", overrides: ["strong", null] });
    const [one, two] = uids(pick(page, [page, strong, weak, weaker], []));
    expect(one).toBe("strong");
    expect(two).toMatch(/^weak/);
  });

  it("scores the second slot when both overrides name one project", () => {
    const page = project("page", { industry: "Healthcare", overrides: ["strong", "strong"] });
    expect(uids(pick(page, [page, ...all], []))).toEqual(["strong", "stronger"]);
  });
});

// Repeated for several pages so that no test passes on one page's lucky hash.
describe.each(["page", "msot", "worthe", "enzos", "aura"])("pickRelated: scoring on %s", (self) => {
  it("ranks a shared industry over a shared showcase, every medium and every tag", () => {
    const page = project(self, { industry: "Sports", media: MEDIA, tags: ["a", "b", "c"] });
    const sameIndustry = project("same-industry", { industry: "Sports" });
    const rest = Array.from({ length: 12 }, (_, i) =>
      project(`rest-${i}`, { industry: "Arts", media: MEDIA, tags: ["a", "b", "c"] }),
    );
    const showcases = rest.map((other) => showcase([self, other.uid]));
    const [one, two] = uids(pick(page, [page, ...rest, sameIndustry], showcases));
    expect(one).toBe("same-industry");
    expect(two).toMatch(/^rest-/);
  });

  it("matches on either of two industries, from both sides", () => {
    const both = project("both", { industry: "Healthcare", second: "Government" });
    const first = project("first", { industry: "Healthcare" });
    const second = project("second", { industry: "Government" });
    const all = [both, first, second, ...filler(12)];
    expect(uids(pick(both, all, [])).toSorted()).toEqual(["first", "second"]);
    expect(uids(pick(first, all, []))[0]).toBe("both");
    expect(uids(pick(second, all, []))[0]).toBe("both");
  });

  it("ranks a shared showcase over every medium and every tag", () => {
    const page = project(self, { media: MEDIA, tags: ["a", "b"] });
    const twins = Array.from({ length: 12 }, (_, i) =>
      project(`twin-${i}`, { media: MEDIA, tags: ["a", "b"] }),
    );
    const shown = project("shown");
    const picked = pick(page, [page, ...twins, shown], [showcase([self, null, "shown"])]);
    expect(uids(picked)[0]).toBe("shown");
  });

  it("counts a showcase's featured project as part of it", () => {
    const page = project(self);
    const picked = pick(
      page,
      [page, ...filler(12), project("shown")],
      [showcase(["shown"], { featured: self })],
    );
    expect(uids(picked)[0]).toBe("shown");
  });

  it("ignores a hidden showcase", () => {
    const page = project(self, { media: ["print"] });
    const all = [
      page,
      project("shown"),
      project("a", { media: ["print"] }),
      project("b", { media: ["print"] }),
    ];
    const picked = pick(page, all, [showcase([self, "shown"], { tags: ["hide"] })]);
    expect(uids(picked).toSorted()).toEqual(["a", "b"]);
  });

  it("does not treat two projects with no industry as sharing one", () => {
    const page = project(self, { media: ["print"] });
    const all = [
      page,
      project("no-industry"),
      project("a", { industry: "Arts", media: ["print"] }),
      project("b", { industry: "Arts", media: ["print"] }),
    ];
    expect(uids(pick(page, all, [])).toSorted()).toEqual(["a", "b"]);
  });

  it("breaks an industry tie by shared media and tags", () => {
    const page = project(self, { industry: "Arts", media: ["print", "digital"], tags: ["a"] });
    const peers = Array.from({ length: 12 }, (_, i) => project(`peer-${i}`, { industry: "Arts" }));
    const byMedium = project("by-medium", { industry: "Arts", media: ["print", "digital"] });
    const byTag = project("by-tag", { industry: "Arts", tags: ["a"] });
    expect(uids(pick(page, [page, ...peers, byTag, byMedium], []))).toEqual([
      "by-medium",
      "by-tag",
    ]);
  });

  it("counts a candidate that is the featured project", () => {
    const page = project(self);
    const all = [page, ...filler(12), project("shown")];
    expect(uids(pick(page, all, [showcase([self], { featured: "shown" })]))[0]).toBe("shown");
  });

  it("breaks an industry tie by a shared showcase before media", () => {
    const page = project(self, { industry: "Arts", media: ["print"] });
    const peers = Array.from({ length: 12 }, (_, i) =>
      project(`peer-${i}`, { industry: "Arts", media: ["print"] }),
    );
    const shown = project("shown", { industry: "Arts" });
    const picked = pick(page, [page, ...peers, shown], [showcase([self, "shown"])]);
    expect(uids(picked)[0]).toBe("shown");
  });

  it("does not rank sharing both industries over sharing one", () => {
    const page = project(self, { industry: "Healthcare", second: "Government" });
    const both = project("both", { industry: "Healthcare", second: "Government" });
    const shown = project("shown", { industry: "Government" });
    const picked = pick(page, [page, both, shown], [showcase([self, "shown"])]);
    expect(uids(picked)).toEqual(["shown", "both"]);
  });

  it.each(MEDIA)("counts %s as something in common", (medium) => {
    const page = project(self, { media: [medium] });
    const all = [page, ...filler(12), project("alike", { media: [medium] })];
    expect(uids(pick(page, all, []))[0]).toBe("alike");
  });

  it("prefers a project like the page to one that ticks every medium", () => {
    const page = project(self, { media: ["print", "digital"] });
    const everything = Array.from({ length: 12 }, (_, i) =>
      project(`everything-${i}`, { media: MEDIA }),
    );
    const all = [page, ...everything, project("print-only", { media: ["print"] })];
    expect(uids(pick(page, all, []))[0]).toBe("print-only");
  });
});

describe("pickRelated: ties and exclusions", () => {
  it("picks the same projects whatever order they arrive in", () => {
    for (let i = 0; i < 20; i++) {
      const page = project(`page-${i}`);
      const all = [page, ...filler(10)];
      expect(uids(pick(page, all.toReversed(), []))).toEqual(uids(pick(page, all, [])));
    }
  });

  it("spreads tied picks over the portfolio instead of repeating two of them", () => {
    const all = filler(30);
    const shown = new Set(all.flatMap((page) => uids(pick(page, all, []))));
    expect(shown.size).toBeGreaterThan(10);
  });

  it("never offers the page itself, one project twice, or a hidden project", () => {
    const all = [
      ...filler(6),
      ...Array.from({ length: 6 }, (_, i) => project(`hidden-${i}`, { tags: ["hide"] })),
    ];
    for (const page of all) {
      const [one, two] = uids(pick(page, all, []));
      expect(one).toMatch(/^filler-/);
      expect(two).toMatch(/^filler-/);
      expect(one).not.toBe(two);
      expect([one, two]).not.toContain(page.uid);
    }
  });

  it("leaves a slot empty when there is nothing left to show", () => {
    const page = project("page");
    expect(uids(pick(page, [page, project("only")], []))).toEqual(["only", null]);
    expect(uids(pick(page, [page], []))).toEqual([null, null]);
  });
});
