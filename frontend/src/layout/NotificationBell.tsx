import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api, type PageMeta } from "@/lib/api";
import { cn, formatDateTime } from "@/lib/utils";

interface Notification {
  _id: string;
  type: string;
  title: string;
  message: string;
  claimId?: string;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 60_000;

/** In-app notifications: unread count on the bell, latest ten in the menu, refreshed every minute. */
export const NotificationBell = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const notifications = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const page = await api.page<Notification>("/notifications", { limit: 10 });
      return { items: page.data, unread: (page.meta as PageMeta & { unread?: number }).unread ?? 0 };
    },
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications"] });
  const markRead = useMutation({ mutationFn: (id: string) => api.patch(`/notifications/${id}/read`), onSuccess: refresh });
  const markAll = useMutation({ mutationFn: () => api.post("/notifications/read-all"), onSuccess: refresh });

  const unread = notifications.data?.unread ?? 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
          <Bell />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white dark:text-background">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1.5rem)]">
        <div className="flex items-center justify-between">
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <Button variant="link" size="sm" className="px-2 text-xs" onClick={() => markAll.mutate()}>
              <CheckCheck className="size-3.5" /> Mark all read
            </Button>
          )}
        </div>
        <DropdownMenuSeparator />
        {!notifications.data?.items.length ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">You're all caught up.</p>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            {notifications.data.items.map((n) => (
              <DropdownMenuItem
                key={n._id}
                className="items-start py-2"
                onSelect={() => {
                  if (!n.readAt) markRead.mutate(n._id);
                  if (n.claimId) navigate(`/claims/${n.claimId}`);
                }}
              >
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-primary")} aria-label={n.readAt ? undefined : "Unread"} />
                <span className="min-w-0">
                  <span className={cn("block truncate", !n.readAt && "font-medium")}>{n.title}</span>
                  <span className="line-clamp-2 block text-xs text-muted-foreground">{n.message}</span>
                  <span className="block text-[11px] text-muted-foreground">{formatDateTime(n.createdAt)}</span>
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
