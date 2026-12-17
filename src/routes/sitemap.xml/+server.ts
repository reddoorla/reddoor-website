import type { RequestHandler } from "./$types";
import { createClient } from "$lib/prismicio";
import { SITE_URL } from "$lib/site";

const STATIC_ROUTES = [
  "/",
  "/portfolio",
  "/about",
  "/contact",
  "/twenty-for-twenty",
  "/friction-score",
];

export const prerender = true;

export const GET: RequestHandler = async ({ fetch }) => {
  const client = createClient({ fetch });

  const [pages, industries, projects] = await Promise.all([
    client.getAllByType("page"),
    client.getAllByType("industry"),
    client.getAllByType("project"),
  ]);

  // `page` and `industry` share the /:uid namespace, so they share one listing.
  const pagePaths = [...pages, ...industries]
    .filter((doc) => doc.uid && doc.uid !== "home")
    .map((doc) => ({
      url: `/${doc.uid}`,
      lastmod: doc.last_publication_date,
    }));

  // Hidden documents never reach here: the client filters them out of every
  // query unless this deploy shows hidden content (staging), and staging's
  // sitemap is never submitted anywhere.
  const projectPaths = projects
    .filter((doc) => doc.uid)
    .map((doc) => ({
      url: `/portfolio/${doc.uid}`,
      lastmod: doc.last_publication_date,
    }));

  const staticPaths = STATIC_ROUTES.map((url) => ({
    url,
    lastmod: null as string | null,
  }));

  const urls = [...staticPaths, ...pagePaths, ...projectPaths];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    ({ url, lastmod }) =>
      `  <url>\n    <loc>${SITE_URL}${url}</loc>${lastmod ? `\n    <lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}\n  </url>`,
  )
  .join("\n")}
</urlset>
`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "max-age=0, s-maxage=3600",
    },
  });
};
