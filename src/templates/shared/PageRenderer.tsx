import { DiagramSection } from "../sections/DiagramSection";
import { activePageStyle, pageStyleCss } from "@/lib/page-style";
import { neutralHeadingCss, sectionHeadingColor } from "@/lib/heading-color";
import { buildPagePath } from "@/lib/parse-page-segments";
import { PLATFORM_ORIGIN } from "@/lib/platform-identity";
import { GameSection } from "../sections/GameSection";
import { ArticleHeaderSection } from "../sections/ArticleHeaderSection";
import { typographyFactors, typographyCss, hasTypography, ROLES, typographySettings } from "@/lib/typography";
import {
  ProfileHeaderSection,
  ProjectCardsSection,
  EntriesSection,
  HeroSection,
  FeaturesSection,
  ScreenshotsSection,
  DownloadSection,
  FaqSection,
  VideoSection,
  PricingSection,
  TestimonialsSection,
  GallerySection,
  TeamSection,
  ScheduleSection,
  SponsorsSection,
  StatsSection,
  ContactSection,
  CtaSection,
  LinksSection,
  AboutSection,
  ActionSection,
  FormSection,
  MediaDownloaderSection,
  ToolSection,
  PdfViewerSection,
  EmbedSection,
  IframeToolSection,
  VideoSubtitleSection,
  SimpleOrderSection,
  VideoAskSection,
} from "./section-components";
import { Suspense } from "react";
import { SectionErrorBoundary } from "./SectionErrorBoundary";
import { normalizeHostedContent, orderedHostedSections } from "@/lib/hosted-content";
import { usesEditorialScreenshots } from "@/lib/screenshot-layout";
import { normalizeVideoData } from "@/lib/video-data";
import { parseVideoUrl } from "@/lib/video-url";
import { normalizeOpaqueHex, proseThemeVariables, readableTextColor } from "@/lib/prose-theme";
import { LoginGate } from "./LoginGate";
import { issueIframeToolSession } from "@/lib/iframe-tool-session";
import { decideSectionAccess, sectionWantsIdentity } from "@/lib/iframe-tool-session-contract";
import { loadBundledVideoCatalog } from "@/lib/hosted-video-catalog";
import { loadBundledMap } from "@/lib/hosted-map";
import { InteractiveMapSection } from "@/templates/sections/InteractiveMapSection";
import { resolveHostedSidebar, type SidebarLink } from "@/lib/page-layout";
import { HostedSidebar } from "./HostedSidebar";
import { projectCardsDefaultSize, type ProjectCardsControls } from "@/lib/project-cards";
import { getSectionDef } from "@/lib/template-registry";

type CompactHeader = "article-header" | "profile-header";

interface PageSectionData extends Record<string, unknown> {
  access?: string;
  backgroundColor?: string;
  description?: string;
  heading?: string;
  id?: string;
}

interface PageSection {
  type: string;
  order?: number;
  id?: string;
  data?: PageSectionData;
}

interface PageContent extends Record<string, unknown> {
  sections?: PageSection[];
  logo?: string;
  features?: unknown;
  appStoreUrl?: string;
  playStoreUrl?: string;
  links?: unknown;
}

/** Who is looking. Sections gate on it; `iframe-tool` can be handed it. */
export interface PageViewer {
  isLoggedIn: boolean;
  isAdmin: boolean;
  userId: string | null;
}

interface PageData {
  videoPageUrl?: string;
  isDefault?: boolean;
  id?: string;
  slug: string;
  template: string;
  title: string;
  tagline?: string | null;
  heroImage?: string | null;
  headerLogo?: string | null;
  content: unknown;
  themeColor?: string | null;
  themeColorSecondary?: string | null;
  fontFamily?: string | null;
  darkMode?: boolean;
  customCss?: string | null;
  privacyPolicy?: string | null;
  termsOfService?: string | null;
  parentSlug?: string | null;
  locale?: string;
}

function asPageContent(value: unknown): PageContent {
  return normalizeHostedContent(value) as PageContent;
}

function autoSecondaryColor(primary: string): string {
  const r = parseInt(primary.slice(1, 3), 16);
  const g = parseInt(primary.slice(3, 5), 16);
  const b = parseInt(primary.slice(5, 7), 16);
  const blend = (c: number) => Math.round(c + (255 - c) * 0.75);
  return `#${blend(r).toString(16).padStart(2, "0")}${blend(g).toString(16).padStart(2, "0")}${blend(b).toString(16).padStart(2, "0")}`;
}

/**
 * Mint the tool's identity, when the section asked for one.
 *
 * This is on the render path rather than behind a fetch so the tool has an
 * identity in its very first request, before any of its own code runs. It costs
 * one HMAC and no I/O. The page is already rendered per-visitor (it reads the
 * session to decide `isLoggedIn`), so a token belonging to one viewer cannot be
 * served to another.
 */
function iframeToolIdentity(
  page: PageData,
  section: PageSection,
  sectionOrder: number,
  viewer: PageViewer,
) {
  if (section.type !== "iframe-tool") return null;
  const src = section.data?.src;
  if (!page.id || typeof src !== "string" || !sectionWantsIdentity(section.data)) return null;
  const grant = issueIframeToolSession({
    src,
    slug: page.slug,
    section: sectionOrder,
    userId: viewer.userId,
  });
  if (!grant) return null;
  return {
    token: grant.token,
    expiresAt: grant.expiresAt.toISOString(),
    pageId: page.id,
    section: sectionOrder,
  };
}

function renderSection(
  section: PageSection,
  index: number,
  themeColor: string,
  themeColorSecondary: string,
  darkMode: boolean,
  page: PageData,
  viewer: PageViewer,
  videoPriority: boolean,
  afterCompactHeader: CompactHeader | undefined,
  cardPagination?: ProjectCardsControls,
  cardSeekQuery?: string,
  catalogNamespace?: string,
  catalogQuery?: string,
) {
  const renderVersion = asPageContent(page.content).renderVersion;
  const modern = typeof renderVersion === "number" && renderVersion >= 2;
  const data = { ...section.data };
  // These fields were ignored before v2. Never reinterpret existing live content.
  if (!modern) {
    if (!["features", "contact", "links", "diagram"].includes(section.type)) delete data.subheading;
    if (["pricing", "faq", "video", "download", "testimonials", "gallery", "team", "schedule", "sponsors", "stats", "embed"].includes(section.type)) delete data.heading;
  }
  const pageStyle = activePageStyle(page.content);
  const props = { renderVersion: modern ? 2 : 1, data: data as never, themeColor, themeColorSecondary, darkMode, isAdmin: viewer.isAdmin, typographyActive: hasTypography(typographySettings(page.content)) };
  const darkBg = darkMode ? "#111827" : undefined;
  const darkBgAlt = darkMode ? "#1f2937" : "#f9fafb";
  const editorial = ["profile-header", "project-cards", "entries"].includes(section.type);
  const followsArticleHeader = afterCompactHeader === "article-header";
  const compactGap = afterCompactHeader ? true : undefined;
  // Keep the article header and its next content block on the page background.
  const articleFlow = section.type === "article-header" || followsArticleHeader;
  const bg = section.data?.backgroundColor || (editorial || (pageStyle && !darkMode) ? undefined : articleFlow ? darkBg : index % 2 === 1 ? darkBgAlt : darkBg);

  const sectionId = section.data?.id || section.id || (
    section.type === "video" && Array.isArray(section.data?.moments) && section.data.moments.length ? `video-${index}` : undefined
  );

  const neutralHeadings = asPageContent(page.content).headingColor === "dark";
  const headingColor = neutralHeadings ? sectionHeadingColor(section.type, data, darkMode, themeColor) : undefined;
  const headingFallback = neutralHeadings && !headingColor ? "theme" : undefined;
  const headingStyle = headingColor ? { "--page-heading-neutral": headingColor } as React.CSSProperties : undefined;

  const mediaHero = section.type === "hero" && data.variant !== "minimal" && data.variant !== "split" && (data.backgroundImage || data.backgroundVideo);
  const explicitSurface = section.type === "cta" || section.type === "download" ? themeColor : data.backgroundColor;
  const explicitHex = normalizeOpaqueHex(explicitSurface);
  const presetHeading = !pageStyle ? undefined : mediaHero ? "#ffffff" : explicitHex ? readableTextColor(explicitHex) : undefined;
  const sectionHeadingStyle = presetHeading
    ? { ...headingStyle, "--preset-heading": presetHeading } as React.CSSProperties : headingStyle;
  const presetAttributes = pageStyle ? {
    "data-page-style-section": section.type,
    "data-page-style-native-heading": explicitSurface && !explicitHex && !mediaHero ? true : undefined,
    "data-page-style-explicit-surface": explicitSurface && !mediaHero ? true : undefined,
  } : undefined;

  let content;
  switch (section.type) {
    case "profile-header":
      content = <ProfileHeaderSection {...props} pageStyle={pageStyle} />;
      break;
    case "project-cards":
      content = <ProjectCardsSection {...props} pageStyle={pageStyle} pagination={cardPagination} locale={page.locale} seekQuery={cardSeekQuery} />;
      break;
    case "entries":
      content = <EntriesSection {...props} pageStyle={pageStyle} />;
      break;
    case "hero":
      content = <HeroSection {...props} />;
      break;
    case "article-header":
      content = <ArticleHeaderSection {...props} />;
      break;
    case "video":
      // Older render versions hide headings, but authored copy still names the video for SEO.
      content = <VideoSection
        {...props}
        locale={page.locale}
        pageTitle={page.title}
        seoHeading={section.data?.heading}
        priority={videoPriority}
        sectionId={sectionId || ""}
        pageUrl={page.videoPageUrl || `${PLATFORM_ORIGIN}${buildPagePath(page.parentSlug || page.slug, page.locale || "en", page.parentSlug ? page.slug : null, page.isDefault ?? true)}`}
      />;
      break;
    case "features":
      content = <FeaturesSection {...props} />;
      break;
    case "screenshots":
      content = <ScreenshotsSection {...props} transparentSurface={pageStyle ? !darkMode : undefined} editorial={usesEditorialScreenshots(asPageContent(page.content).sections || [])} />;
      break;
    case "download":
      content = <DownloadSection {...props} />;
      break;
    case "pricing":
      content = <PricingSection {...props} />;
      break;
    case "testimonials":
      content = <TestimonialsSection {...props} />;
      break;
    case "faq":
      content = <FaqSection {...props} />;
      break;
    case "diagram":
      content = <DiagramSection {...props} locale={page.locale} />;
      break;
    case "gallery":
      content = <GallerySection {...props} />;
      break;
    case "team":
      content = <TeamSection {...props} />;
      break;
    case "schedule":
      content = <ScheduleSection {...props} />;
      break;
    case "sponsors":
      content = <SponsorsSection {...props} />;
      break;
    case "stats":
      content = <StatsSection {...props} />;
      break;
    case "contact":
      content = <ContactSection {...props} locale={page.locale} />;
      break;
    case "cta":
      // CTA already has its own background color
      return <div key={index} id={section.data?.id || section.id || undefined} data-heading-color={headingFallback} data-after-compact-header={compactGap} style={sectionHeadingStyle} {...presetAttributes}><CtaSection {...props} /></div>;
    case "links":
      content = <LinksSection {...props} />;
      break;
    case "about":
      content = <AboutSection {...props} followsArticleHeader={followsArticleHeader} />;
      break;
    case "action":
      content = <ActionSection {...props} />;
      break;
    case "media-downloader":
      content = <MediaDownloaderSection typographyActive={props.typographyActive} data={data as never} themeColor={themeColor} themeColorSecondary={themeColorSecondary} darkMode={darkMode} />;
      break;
    case "video-subtitle":
      content = <VideoSubtitleSection typographyActive={props.typographyActive} data={data as never} themeColor={themeColor} themeColorSecondary={themeColorSecondary} darkMode={darkMode} isAdmin={viewer.isAdmin} />;
      break;
    case "video-ask": {
      const askProps = { catalogNamespace, typographyActive: props.typographyActive, data: data as never, themeColor, darkMode, locale: page.locale ?? "en" };
      content = (data.source as { type?: unknown } | undefined)?.type === "static"
        ? <BundledVideoAsk {...askProps} initialQuery={catalogQuery} />
        : <VideoAskSection {...askProps} />;
      break;
    }
    case "interactive-map":
      content = <BundledInteractiveMap data={data as never} themeColor={themeColor} darkMode={darkMode} locale={page.locale ?? "en"} />;
      break;
    case "tool":
      content = <ToolSection {...props} />;
      break;
    case "pdf-viewer":
      content = <PdfViewerSection {...props} />;
      break;
    case "embed":
      content = <EmbedSection {...props} />;
      break;
    case "iframe-tool": {
      const sectionOrder = typeof section.order === "number" ? section.order : index;
      const pagePath = page.parentSlug
        ? `/p/${page.parentSlug}/${page.slug}`
        : `/p/${page.slug}`;
      const fullscreenHref = `${pagePath}/tools/${sectionOrder}`;
      content = (
        <IframeToolSection
          typographyActive={props.typographyActive}
          data={data as never}
          themeColor={themeColor}
          darkMode={darkMode}
          locale={page.locale ?? "en"}
          fullscreenHref={fullscreenHref}
          identity={iframeToolIdentity(page, section, sectionOrder, viewer)}
        />
      );
      break;
    }
    case "game": {
      const sectionOrder = typeof section.order === "number" ? section.order : index;
      content = <GameSection title={page.title} data={data as never} themeColor={themeColor} darkMode={darkMode} locale={page.locale ?? "en"} typographyActive={props.typographyActive} identity={iframeToolIdentity(page, section, sectionOrder, viewer)} />;
      break;
    }
    case "form":
      content = (
        <FormSection
          typographyActive={props.typographyActive}
          data={data as never}
          themeColor={themeColor}
          pageSlug={page.slug}
          parentSlug={page.parentSlug ?? null}
          locale={page.locale ?? "en"}
          sectionOrder={section.order}
        />
      );
      break;
    case "simple-order": {
      const {
        notificationEmail,
        ...publicData
      } = data as Record<string, unknown> & { notificationEmail?: string };
      content = (
        <SimpleOrderSection
          typographyActive={props.typographyActive}
          data={{
            ...publicData,
            isConfigured: Boolean(notificationEmail && publicData.paymentUrl),
          } as never}
          themeColor={themeColor}
          darkMode={darkMode}
          pageSlug={page.slug}
          parentSlug={page.parentSlug ?? null}
          locale={page.locale ?? "en"}
          sectionOrder={section.order}
        />
      );
      break;
    }
    default:
      return null;
  }

  // Hero section handles its own background
  if (section.type === "hero") {
    return <div key={index} id={sectionId} data-heading-color={headingFallback} data-after-compact-header={compactGap} style={sectionHeadingStyle} {...presetAttributes}>{content}</div>;
  }

  const catalogBackground = section.type === "video-ask" && data.mode === "catalog" ? normalizeOpaqueHex(bg) : undefined;
  const sectionStyle = sectionHeadingStyle || bg ? {
    ...sectionHeadingStyle,
    backgroundColor: bg,
    ...(catalogBackground ? {
      "--hosted-catalog-background": catalogBackground,
      "--hosted-catalog-foreground": readableTextColor(catalogBackground),
    } : {}),
  } : undefined;
  return (
    <div key={index} id={sectionId} data-heading-color={headingFallback} data-after-compact-header={compactGap} data-article-body={section.type === "about" && followsArticleHeader ? true : undefined} style={sectionStyle} {...presetAttributes}
      data-catalog-namespace={section.type === "video-ask" && (data.source as { type?: unknown } | undefined)?.type === "static" ? catalogNamespace ?? "va" : undefined}>
      {content}
    </div>
  );
}

async function BundledInteractiveMap(props: React.ComponentProps<typeof InteractiveMapSection>) {
  const initial = await loadBundledMap(props.data?.source?.url, props.locale);
  return <InteractiveMapSection {...props} initial={initial} />;
}

async function BundledVideoAsk(props: React.ComponentProps<typeof VideoAskSection>) {
  const initialCatalog = await loadBundledVideoCatalog(props.data.source?.url);
  return <VideoAskSection {...props} initialCatalog={initialCatalog} />;
}

// /p is dynamically rendered via auth(): errored RSC chunks reach the client
// boundary. This catch only covers synchronous section setup (e.g. identity).
function SafeSection({ section, index, themeColor, themeColorSecondary, darkMode, page, viewer, videoPriority, afterCompactHeader, cardPagination, cardSeekQuery, catalogNamespace, catalogQuery }: {
  section: PageSection; index: number; themeColor: string; themeColorSecondary: string;
  darkMode: boolean; page: PageData; viewer: PageViewer; videoPriority: boolean;
  afterCompactHeader?: CompactHeader;
  cardPagination?: ProjectCardsControls;
  cardSeekQuery?: string;
  catalogNamespace?: string;
  catalogQuery?: string;
}) {
  try {
    return renderSection(section, index, themeColor, themeColorSecondary, darkMode, page, viewer, videoPriority, afterCompactHeader, cardPagination, cardSeekQuery, catalogNamespace, catalogQuery);
  } catch {
    console.error("Hosted section failed:", section.type);
    return null;
  }
}

// Re-export NavItem from the canonical location so existing imports keep working.
export type { NavItem } from "@/lib/site-nav";

function IssueWave() {
  return <svg data-page-style-wave="true" aria-hidden="true" viewBox="0 0 1200 60" preserveAspectRatio="none">
    <path d="M0 30 Q150 0 300 30 T600 30 T900 30 T1200 30 V60 H0Z" fill="#fed7aa" opacity=".6" />
  </svg>;
}

export function PageRenderer({
  page,
  isLoggedIn = false,
  isAdmin = false,
  userId = null,
  cardPagination,
  cardSeekQuery,
  catalogQuery,
  sidebarLinks,
}: {
  page: PageData;
  isLoggedIn?: boolean;
  isAdmin?: boolean;
  userId?: string | null;
  cardPagination?: ProjectCardsControls;
  cardSeekQuery?: string;
  catalogQuery?: string;
  sidebarLinks?: SidebarLink[];
}) {
  const viewer: PageViewer = { isLoggedIn, isAdmin, userId };
  const themeColor = page.themeColor || "#000000";
  const themeColorSecondary = page.themeColorSecondary || autoSecondaryColor(themeColor);
  const darkMode = page.darkMode ?? false;
  const fontFamily = page.fontFamily || undefined;
  const pageContent = asPageContent(page.content);
  const pageStyle = activePageStyle(pageContent);
  const sortedSections: PageSection[] = orderedHostedSections(page.content);
  const paginatedIndex = cardPagination ? sortedSections.findIndex(section =>
    section.type === "project-cards" && section.data && projectCardsDefaultSize(section.data)) : -1;
  const firstFacade = sortedSections.findIndex(section => {
    if (section.type !== "video" || decideSectionAccess(section.data?.access, viewer) !== "render") return false;
    const { data, issues } = normalizeVideoData(section.data);
    const video = parseVideoUrl(data.url);
    return !issues.some(issue => issue.path[0] !== "thumbnail") && (video?.kind === "youtube" || video?.kind === "vimeo" && !!data.thumbnail);
  });

  // Legacy content uses the same guarded path as explicit sections.
  if (sortedSections.length === 0 && page.template !== "GAME") {
    sortedSections.push({ type: "hero", data: { headline: page.title, subheadline: page.tagline || "", logo: pageContent.logo, backgroundImage: page.heroImage || undefined } });
    if (Array.isArray(pageContent.features)) sortedSections.push({ type: "features", data: { items: pageContent.features } });
    if (pageContent.appStoreUrl || pageContent.playStoreUrl) sortedSections.push({ type: "download", data: { appStoreUrl: pageContent.appStoreUrl, playStoreUrl: pageContent.playStoreUrl } });
    if (Array.isArray(pageContent.links)) sortedSections.push({ type: "links", data: { items: pageContent.links } });
  }

  const fontUrl = fontFamily
    ? `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fontFamily)}:wght@400;500;600;700&display=swap`
    : null;

  const settings = typographySettings(pageContent);
  const activeTypography = hasTypography(settings);
  const scale = activeTypography ? typographyFactors(settings) : null;
  const typographyVars = scale ? Object.fromEntries(ROLES.map(role => [`--ts-${role}`, scale.desktop[role]])) : {};
  const wrapperStyle: React.CSSProperties = {
    ...(pageContent.headingColor === "dark" ? { "--page-heading-neutral": darkMode ? "#f9fafb" : "#111827" } : {}),
    ...typographyVars,
    ...proseThemeVariables(page.themeColor),
    ...(fontFamily ? { fontFamily: `"${fontFamily}", sans-serif` } : {}),
    ...(darkMode ? { backgroundColor: "#111827", color: "#f9fafb" } : {}),
  };

  let catalogNumber = 0;
  let compactHeaderPending: CompactHeader | undefined;
  const sections = sortedSections.map((section, index) => {
    const { type } = section;
    const source = section.data?.source as { type?: string } | undefined;
    const isCatalog = type === "video-ask" && source?.type === "static";
    const catalogNamespace = isCatalog && ++catalogNumber > 1 ? `va.${catalogNumber}` : undefined;
    // Gating primitive: a section may declare data.access="login" or
    // "admin". Either way the section keeps its place on the page and a
    // card explains the wall — the hero and FAQ around it are already
    // describing this tool, so a gap where it should be reads as broken
    // rather than closed.
    const decision = decideSectionAccess(section.data?.access, viewer);
    const afterCompactHeader = compactHeaderPending;
    // Unknown public sections emit no wrapper. A built-in game or access gate still takes up a slot.
    if (afterCompactHeader && decision === "render" && type !== "game" && !getSectionDef(type)) {
      return null;
    }
    // A floating video-ask renders an unpadded launcher, not a block: pass the compact gap through to the next section.
    const floatingAsk = type === "video-ask" && !["inline", "catalog"].includes(String(section.data?.mode ?? ""));
    if (afterCompactHeader && decision === "render" && floatingAsk) {
      return <SectionErrorBoundary key={index} sectionType={type}>
        <Suspense fallback={null}>
          <SafeSection section={section} index={index} themeColor={themeColor} themeColorSecondary={themeColorSecondary} darkMode={darkMode} page={page} viewer={viewer} videoPriority={index === firstFacade} catalogNamespace={catalogNamespace} catalogQuery={catalogQuery} />
        </Suspense>
      </SectionErrorBoundary>;
    }
    const startsCompactGap = type === "article-header"
      || (type === "profile-header" && section.data?.spacing === "compact");
    compactHeaderPending = decision === "render" && startsCompactGap ? type : undefined;
    if (decision !== "render") {
      const path = page.parentSlug
        ? `/p/${page.parentSlug}/${page.slug}`
        : `/p/${page.slug}`;
      // Carry the section's anchor id so in-page CTAs (#subtitle) still
      // scroll here when the tool is replaced by the gate.
      return (
        <div key={index} id={section.data?.id || undefined} data-after-compact-header={afterCompactHeader ? true : undefined}>
          <LoginGate
            mode={decision}
            redirectTo={path}
            heading={section.data?.heading || page.title}
            description={section.data?.description || page.tagline || undefined}
            themeColor={themeColor}
            locale={page.locale ?? "en"}
          />
        </div>
      );
    }
    return <SectionErrorBoundary key={index} sectionType={type}>
      <Suspense fallback={null}>
        <SafeSection section={section} index={index} themeColor={themeColor} themeColorSecondary={themeColorSecondary} darkMode={darkMode} page={page} viewer={viewer} videoPriority={index === firstFacade} afterCompactHeader={afterCompactHeader} cardPagination={index === paginatedIndex ? cardPagination : undefined} cardSeekQuery={cardSeekQuery} catalogNamespace={catalogNamespace} catalogQuery={catalogQuery} />
      </Suspense>
    </SectionErrorBoundary>;
  });
  if (pageStyle === "issue" && !darkMode) {
    const header = page.template === "GAME" ? -1 : sortedSections.findIndex(section =>
      ["profile-header", "hero"].includes(section.type) && decideSectionAccess(section.data?.access, viewer) === "render");
    if ((page.template === "GAME" || header >= 0) && sections.slice(header + 1).some(Boolean)) {
      sections.splice(header + 1, 0, <IssueWave key="issue-wave" />);
    }
  }
  const displayCss = (activeTypography ? typographyCss(settings) : "") + (pageStyle ? pageStyleCss(pageStyle) : "");
  const sidebar = resolveHostedSidebar(pageContent, sidebarLinks);
  return (
    <div style={wrapperStyle} data-page-style={pageStyle} data-heading-color={pageContent.headingColor === "dark" ? "dark" : undefined} data-dark={darkMode} data-typography={activeTypography ? "active" : undefined}>
      {pageContent.headingColor === "dark" && <style>{neutralHeadingCss}</style>}
      {displayCss && <style>{displayCss}</style>}
      {fontUrl && <link rel="stylesheet" href={fontUrl} />}
      {page.template === "GAME" && <header data-page-style-game={pageStyle ? true : undefined} className="mx-auto max-w-5xl px-4 sm:px-6 pt-10 break-words"><h1 className="text-3xl sm:text-5xl font-bold mb-4" data-typography-role={activeTypography ? "display" : undefined}>{page.title}</h1>{page.tagline && <p className="text-lg">{page.tagline}</p>}</header>}
      {sidebar ? <HostedSidebar sidebar={sidebar} locale={page.locale || "en"} darkMode={darkMode}>{sections}</HostedSidebar> : sections}
    </div>
  );
}
