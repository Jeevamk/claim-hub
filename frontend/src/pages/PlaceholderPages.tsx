import { Link } from "react-router";
import { Compass, Hammer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/page";

/** Screens that are routed and permission-checked but built in a later part. */
export const ComingSoonPage = ({ title }: { title: string }) => (
  <>
    <PageHeader title={title} />
    <Card>
      <EmptyState icon={<Hammer />} title="This screen is on its way" description="The page is wired into navigation and permissions." />
    </Card>
  </>
);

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
