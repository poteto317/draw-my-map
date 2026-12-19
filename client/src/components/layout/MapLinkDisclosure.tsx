import { useId, type ReactNode } from "react";

export type MapLinkDisclosureState = {
  expanded: boolean;
  toggle: () => void;
};

export function MapLinkDisclosure({
  title,
  state,
  children,
}: {
  title: string;
  state?: MapLinkDisclosureState;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
        {state ? (
          <button
            type="button"
            className="flex w-full items-center justify-between py-1"
            aria-expanded={state.expanded}
            onClick={state.toggle}
          >
            {title}
            <span
              aria-hidden="true"
              className={`mr-1 size-2 border-r-2 border-b-2 ${state.expanded ? "rotate-45" : "-rotate-45"}`}
            />
          </button>
        ) : title}
      </h2>
      {(!state || state.expanded) && children}
    </section>
  );
}
