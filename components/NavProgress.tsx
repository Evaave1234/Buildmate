"use client";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Thin orange bar at the top while moving between pages. */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [active, setActive] = useState(false);
  useEffect(() => { setActive(false); }, [path, search]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement)?.closest?.("a");
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
      const href = a.getAttribute("href");
      if (!href || !href.startsWith("/") || href === window.location.pathname + window.location.search) return;
      setActive(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return (
    <div className={`pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden transition-opacity ${active ? "opacity-100" : "opacity-0"}`}>
      <div className="h-full w-1/3 animate-[navbar_1s_ease-in-out_infinite] bg-brand" />
    </div>
  );
}
