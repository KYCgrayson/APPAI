"use client";

import { Dialog } from "radix-ui";
import { useEffect, useRef } from "react";
import "./hosted-layout.css";

export function HostedSidebarBar({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = ref.current;
    // HostedSidebar renders the inline rail immediately before its sticky bar.
    const rail = bar?.previousElementSibling;
    if (!bar || !(rail instanceof HTMLElement)) return;
    if (typeof IntersectionObserver === "undefined") {
      bar.dataset.railVisible = "false";
      return;
    }
    const header = bar.closest("[data-chrome-locale]")?.querySelector<HTMLElement>(":scope > header");
    let observer: IntersectionObserver | undefined;
    const observeRail = () => {
      observer?.disconnect();
      observer = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting && bar.contains(document.activeElement)) {
          rail.focus({ preventScroll: true });
        }
        bar.dataset.railVisible = String(entry.isIntersecting);
      }, { rootMargin: `-${header?.offsetHeight ?? 0}px 0px 0px` });
      observer.observe(rail);
    };
    observeRail();
    const resize = header && typeof ResizeObserver !== "undefined" ? new ResizeObserver(observeRail) : null;
    if (header) resize?.observe(header);
    return () => {
      observer?.disconnect();
      resize?.disconnect();
    };
  }, []);

  return <div ref={ref} className={className} data-rail-visible="true">{children}</div>;
}

export function HostedSheet({ title, closeLabel, darkMode, sideOnDesktop, trigger, returnFocus, onClose, children }: {
  title: string;
  closeLabel: string;
  darkMode: boolean;
  sideOnDesktop?: boolean;
  trigger?: { className: string; children: React.ReactNode };
  returnFocus?: () => HTMLElement | null;
  onClose?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={onClose ? true : undefined} onOpenChange={onClose ? open => { if (!open) onClose(); } : undefined}>
      {trigger && <Dialog.Trigger className={trigger.className}>{trigger.children}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="hosted-sheet-backdrop fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          aria-modal="true"
          aria-describedby={undefined}
          onCloseAutoFocus={returnFocus ? event => {
            event.preventDefault();
            const target = returnFocus();
            if (target?.isConnected) target.focus({ preventScroll: true });
          } : undefined}
          data-dark={darkMode}
          className={`hosted-sheet fixed inset-x-0 bottom-0 z-[61] flex max-h-[85dvh] min-h-0 flex-col rounded-t-2xl border shadow-2xl
            ${sideOnDesktop ? "hosted-sheet-side lg:inset-y-0 lg:left-auto lg:w-[min(34rem,100vw)] lg:max-h-none lg:rounded-none" : ""}
            ${darkMode ? "border-gray-700 bg-gray-900 text-gray-100" : "border-gray-200 bg-white text-gray-900"}`}
        >
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-inherit px-4 py-1 sm:px-6">
            <Dialog.Title className="line-clamp-3 min-w-0 break-words text-lg font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label={closeLabel} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-gray-500/15 focus-visible:outline-2">
              <span aria-hidden="true" className="text-2xl leading-none">&times;</span>
            </Dialog.Close>
          </header>
          <div className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
