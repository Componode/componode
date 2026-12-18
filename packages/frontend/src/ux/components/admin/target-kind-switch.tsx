import { Link } from "react-router-dom";
import { cn } from "@/ux/lib/utils";
import { ux } from "@/ux/lib/paths";

/** Spec 104: switches between the combined, Docker and OpenShift Hub-managed target lists. */
export function TargetKindSwitch({ active }: { active: "all" | "docker" | "openshift" }) {
  const items = [
    { key: "all", label: "All", href: ux("/targets") },
    { key: "docker", label: "Docker", href: ux("/docker-targets") },
    { key: "openshift", label: "OpenShift", href: ux("/openshift-targets") },
  ] as const;
  return (
    <nav aria-label="Target kind" className="flex gap-1 text-sm">
      {items.map((i) => (
        <Link
          key={i.key}
          to={i.href}
          aria-current={i.key === active ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5",
            i.key === active ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
