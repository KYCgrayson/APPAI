import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { readPageStyle } from "@/lib/page-style";
import newsletter from "../../../../../../tests/fixtures/pages/192-newsletter.json";
import { PageRenderer } from "@/templates/shared/PageRenderer";
import { videoAskPreview } from "../../../../../../config/video-ask-preview";
import weekly from "../../../../../../tests/fixtures/pages/176-weekly.json";
import indexPage from "../../../../../../tests/fixtures/pages/176-index.json";
import other from "../../../../../../tests/fixtures/pages/176-other.json";

const fixtures = new Map(Object.entries({ weekly, index: indexPage, other }));

/**
 * DEV ONLY: render a hosted page through PageRenderer without a database, for
 * visual checks of layouts (e.g. content.layout "sidebar" + video-ask catalog).
 *   /dev/page-preview            → catalog demo with sidebar and bundled data
 *   /dev/page-preview?layout=stack&dark=1
 *   /dev/page-preview?map=1     → interactive map above the catalog
 *   /dev/page-preview?fixture=weekly (also index or other)
 *   /dev/page-preview?fixture=192&style=classic (any of the five page styles; add dark=1)
 * 404s in production builds.
 */
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function PagePreview({ params, searchParams }: Props) {
  if (process.env.NODE_ENV === "production") notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const one = (key: string) => (Array.isArray(query[key]) ? query[key]?.[0] : query[key]) as string | undefined;
  if (one("fixture") === "192") {
    return <PageRenderer page={{
      slug: "dev-preview",
      template: "PERSON",
      title: "Field Notes",
      locale,
      darkMode: one("dark") === "1",
      content: { ...newsletter, pageStyle: readPageStyle(one("style")) ?? "default" },
    }} />;
  }
  const fixture = fixtures.get(one("fixture") ?? "");
  if (fixture) {
    return <PageRenderer page={{
      slug: "dev-preview",
      template: "PERSON",
      title: fixture.sections[0].data.name ?? "Page preview",
      locale,
      darkMode: one("dark") === "1",
      content: fixture,
    }} />;
  }
  const page = {
    slug: "dev-preview",
    template: "PORTFOLIO",
    title: "Video guide catalog (dev preview)",
    locale,
    themeColor: "#d9467a",
    darkMode: one("dark") === "1",
    content: {
      layout: one("layout") === "stack" ? "stack" : "sidebar",
      sidebar: videoAskPreview.sidebar,
      sections: [
        { type: "hero", order: 0, data: { headline: "Video guide catalog", subheadline: "Unofficial fan index. Videos belong to their creators.", variant: "minimal", heroHeight: "small" } },
        ...(one("map") === "1" ? [{ type: "interactive-map", order: 1, data: { heading: "Map", listAnchor: "videos", source: videoAskPreview.map } }] : []),
        { type: "video-ask", order: 2, data: { id: "videos", mode: "catalog", source: videoAskPreview.source } },
      ],
    },
  };
  const catalogQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) catalogQuery.append(key, entry);
  }
  return <PageRenderer page={page} catalogQuery={catalogQuery.toString()} />;
}
