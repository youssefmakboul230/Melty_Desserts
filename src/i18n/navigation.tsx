import type { ComponentProps } from "react";
import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

const nav = createNavigation(routing);
export const { redirect, usePathname, useRouter } = nav;

/** No background prefetching unless a link asks for it: every prefetch is a full server render, and one page shows a dozen links or more. */
export function Link(props: ComponentProps<typeof nav.Link>) {
  return <nav.Link prefetch={false} {...props} />;
}
