"use client";

import { Dialog } from "radix-ui";
import "./hosted-layout.css";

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
