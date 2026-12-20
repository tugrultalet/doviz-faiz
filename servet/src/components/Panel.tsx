import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type PanelProps = { title?: string; children: ReactNode; className?: string };

export function Panel({ title, children, className }: PanelProps) {
  return (
    <section className={cn("rounded-lg border border-border bg-card px-3.5 py-3", className)}>
      {title && (
        <h2 className="mb-2 text-[13px] font-normal uppercase tracking-[0.06em] text-muted-foreground">{title}</h2>
      )}
      {children}
    </section>
  );
}
