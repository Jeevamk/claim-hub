import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PageMeta } from "@/lib/api";
import { Button } from "./button";

/** "Showing 21–40 of 92" with previous / next; the page itself lives in the URL. */
export const Pagination = ({ meta, onPageChange }: { meta: PageMeta; onPageChange: (page: number) => void }) => {
  if (meta.total === 0) return null;
  const first = (meta.page - 1) * meta.limit + 1;
  const last = Math.min(meta.page * meta.limit, meta.total);

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 pt-3 text-sm">
      <p className="text-muted-foreground">
        {first}–{last} of {meta.total}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => onPageChange(meta.page - 1)} disabled={meta.page <= 1} aria-label="Previous page">
          <ChevronLeft />
          <span className="hidden sm:inline">Previous</span>
        </Button>
        <span className="text-muted-foreground tabular-nums">
          {meta.page} / {Math.max(meta.totalPages, 1)}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(meta.page + 1)}
          disabled={meta.page >= meta.totalPages}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight />
        </Button>
      </div>
    </nav>
  );
};
