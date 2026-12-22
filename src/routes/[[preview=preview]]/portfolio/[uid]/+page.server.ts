import { createClient } from "$lib/prismicio";
import { error } from "@sveltejs/kit";
import { ogCardPath } from "$lib/og/url";
import { pickRelated } from "$lib/portfolio/related";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, fetch, cookies }) => {
  const client = createClient({ fetch, cookies });

  let page;

  try {
    // fetchLinks resolves each ContentWidthMedia item's `gallery` relationship so a
    // slideshow item can render its gallery's images (one level: gallery.images).
    page = await client.getByUID("project", params.uid, { fetchLinks: ["gallery.images"] });
  } catch {
    throw error(404, "Project Not Found");
  }

  const [allProjects, showcases] = await Promise.all([
    client.getAllByType("project", {
      orderings: {
        field: "document.first_publication_date",
        direction: "desc",
      },
    }),
    client.getAllByType("showcase"),
  ]);

  // A hide-tagged project isn't in allProjects: findIndex yields -1, and
  // allProjects[-1 + 1] would silently serve allProjects[0] as "previous".
  // Hidden pages get no prev/next nav instead of wrong nav.
  const currentIndex = allProjects.findIndex((project) => project.uid === params.uid);
  const prevProject = currentIndex === -1 ? null : allProjects[currentIndex + 1] || null;
  const nextProject = currentIndex === -1 ? null : allProjects[currentIndex - 1] || null;

  const [relatedProjectOne, relatedProjectTwo] = pickRelated(page, allProjects, showcases);

  return {
    page,
    title: page.data.title + " | Reddoor Creative",
    heroHeading: page.data.title,
    meta_description:
      page.data.meta_description || page.data.tagline || "Check out our work on " + page.data.title,
    meta_title: page.data.meta_title || page.data.title + " | Reddoor Creative",
    meta_image:
      page.data.meta_image.url || page.data.hero?.url || ogCardPath("project", params.uid),
    prevProject,
    nextProject,
    relatedProjectOne,
    relatedProjectTwo,
  };
};

export async function entries() {
  const client = createClient();

  const pages = await client.getAllByType("project");

  // Hide-tagged projects stay prerendered on purpose (reachable by URL,
  // unlisted); only null uids are filtered — they can't be routed.
  return pages
    .filter((page) => page.uid)
    .map((page) => {
      return { uid: page.uid };
    });
}
