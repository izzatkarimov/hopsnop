"use client";

import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

type Slot = {
  element: HTMLElement | null;
  setElement: (element: HTMLElement | null) => void;
};

const RailSlotContext = createContext<Slot>({ element: null, setElement: () => {} });

export function RailSlotProvider({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ element, setElement }), [element]);
  return <RailSlotContext value={value}>{children}</RailSlotContext>;
}

/** Where a page's own card goes in the right panel. */
export function RailSlot() {
  const { setElement } = useContext(RailSlotContext);
  return <div ref={setElement} className="empty:hidden" />;
}

/** Shown in the panel, with the page's own state: nothing is loaded twice. */
export function RailCard({ children }: { children: ReactNode }) {
  const { element } = useContext(RailSlotContext);
  return element && createPortal(children, element);
}
