import { isFilled } from "@prismicio/client";
import type { ProjectDocument, ShowcaseDocument } from "../../../prismicio-types";

// The same tag as `$lib/server/content-visibility`, which reads the private
// environment on import and would tie this pure function to it.
const HIDE_TAG = "hide";
const MEDIA = ["branding", "product", "packaging", "print", "environmental", "digital"] as const;

type Slot = ProjectDocument | null;

/**
 * The two projects a portfolio page links to at its foot.
 *
 * An editor's override takes its slot whenever it names another visible
 * project; two overrides naming the same one fill a single slot. The remaining slots go to the best matches, compared in this order:
 * an industry in common, then a showcase in common, then how alike their media and tags
 * are. Each step is only read when the one before it ties, so no number of
 * shared media can outrank an industry. What still ties is ordered by a hash of
 * the two uids: fixed for a page, different between pages, blind to dates.
 *
 * Projects tagged `hide` are dropped here as well as by the production client,
 * so staging picks what production will.
 */
export function pickRelated(
  page: ProjectDocument,
  projects: ProjectDocument[],
  showcases: ShowcaseDocument[],
): [Slot, Slot] {
  const others = projects.filter(({ id, tags }) => id !== page.id && !tags.includes(HIDE_TAG));

  const overrideFor = (field: ProjectDocument["data"]["relatedprojectoverride1"]): Slot =>
    (isFilled.contentRelationship(field) && others.find(({ id }) => id === field.id)) || null;

  let one = overrideFor(page.data.relatedprojectoverride1);
  let two = overrideFor(page.data.relatedprojectoverride2);
  if (one && one === two) two = null;

  const showcased = showcasedWith(page, showcases);
  const ranked = others
    .filter((project) => project !== one && project !== two)
    .map((project) => ({
      project,
      industry: Number(!industries(page).isDisjointFrom(industries(project))),
      showcase: Number(showcased.has(project.id)),
      likeness: likeness(page, project),
      hash: hash(`${page.uid}|${project.uid}`),
    }))
    .sort(
      (a, b) =>
        b.industry - a.industry ||
        b.showcase - a.showcase ||
        b.likeness - a.likeness ||
        a.hash - b.hash,
    )
    .map(({ project }) => project);

  one ??= ranked.shift() ?? null;
  two ??= ranked.shift() ?? null;
  return [one, two];
}

function industries({ data }: ProjectDocument): Set<string> {
  return new Set([data.industry, data.second_industry].filter((name) => name != null));
}

/** Ids of every project that shares a visible showcase with the page. */
function showcasedWith(page: ProjectDocument, showcases: ShowcaseDocument[]): Set<string> {
  const together = new Set<string>();
  for (const { data, tags } of showcases) {
    if (tags.includes(HIDE_TAG)) continue;
    const ids = [data.featuredproject, ...data.projects.map(({ project }) => project)].flatMap(
      (field) => (isFilled.contentRelationship(field) ? [field.id] : []),
    );
    if (ids.includes(page.id)) ids.forEach((id) => together.add(id));
  }
  return together;
}

/**
 * Shared traits over all traits, 0 to 1. Counting shared media alone would
 * favour the projects that tick every box on every page.
 */
function likeness(a: ProjectDocument, b: ProjectDocument): number {
  const traitsA = traits(a);
  const traitsB = traits(b);
  const all = traitsA.union(traitsB).size;
  return all ? traitsA.intersection(traitsB).size / all : 0;
}

function traits({ data, tags }: ProjectDocument): Set<string> {
  return new Set([
    ...MEDIA.filter((medium) => data[medium]),
    ...tags.filter((tag) => tag !== HIDE_TAG).map((tag) => `tag:${tag}`),
  ]);
}

/** FNV-1a, 32 bit. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  }
  return value >>> 0;
}
