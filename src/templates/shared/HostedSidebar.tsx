import type { HostedSidebarData } from "@/lib/page-layout";
import { HostedSheet } from "./HostedSheet";
import { Prose } from "./Prose";
import { sidebarStrings } from "./sidebar-strings";
import "./hosted-layout.css";

export function HostedSidebar({ sidebar, locale, darkMode, children }: {
  sidebar: HostedSidebarData;
  locale: string;
  darkMode: boolean;
  children: React.ReactNode;
}) {
  const strings = sidebarStrings(locale);
  const title = sidebar.title ?? strings.guides;
  const muted = darkMode ? "text-gray-300" : "text-gray-600";
  const border = darkMode ? "border-gray-700" : "border-gray-200";
  const surface = darkMode ? "bg-gray-900" : "bg-white";
  const links = (
    <div className="min-w-0 space-y-3 break-words">
      <Prose className={`prose prose-sm max-w-none leading-relaxed ${muted}`}>{sidebar.text}</Prose>
      {sidebar.links.length > 0 && (
        <ul className="grid gap-2 max-lg:sm:grid-cols-2">
          {sidebar.links.map(({ href, label, description }, index) => (
            <li key={index} className="min-w-0">
              <a href={href} className={`flex min-h-11 flex-col justify-center rounded-lg border px-3 py-2 text-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 ${border}`}>
                <span className="font-semibold">{label}</span>
                {description && <span className={muted}>{description}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="hosted-sidebar-layout" data-position={sidebar.position}>
      <aside aria-label={title} className={`hosted-sidebar-rail mx-4 mt-4 min-w-0 rounded-xl border p-3 sm:mx-6 lg:m-0 lg:p-4 ${border} ${surface}`}>
        <h2 className="mb-2 break-words text-lg font-semibold">{title}</h2>
        {links}
      </aside>
      <div className={`hosted-sidebar-bar sticky z-30 border-t border-b px-4 lg:hidden ${border} ${surface}`}>
        <HostedSheet title={title} closeLabel={strings.close} darkMode={darkMode} trigger={
          <button type="button" className="flex h-11 w-full min-w-0 items-center justify-between gap-3 px-1 text-start text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2">
            <span className="truncate">{title}</span>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        }>{links}</HostedSheet>
      </div>
      <div className="hosted-sidebar-main min-w-0">{children}</div>
    </div>
  );
}
