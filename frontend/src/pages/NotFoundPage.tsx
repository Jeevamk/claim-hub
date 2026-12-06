import { Link } from "react-router";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";

export const NotFoundPage = () => (
  <EmptyState
    className="min-h-[60vh]"
    icon={<Compass />}
    title="Page not found"
    description="The link may be broken or the page may have moved."
    action={
      <Button asChild variant="outline">
        <Link to="/">Back to home</Link>
      </Button>
    }
  />
);
