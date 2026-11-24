"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Narrows the tab to flagged accounts: KPI Priority, or FOC with no sale over its limit (the `sig` search param), like the other toggles next to the detail table. */
export function OverQuotaToggle() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function toggle(checked: boolean) {
    const params = new URLSearchParams(searchParams.toString());
    if (checked) params.set("sig", "1");
    else params.delete("sig");
    // scroll: false keeps the page where it is instead of jumping while the new figures load.
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <label className="flex items-center gap-2 text-sm text-ink">
      <input
        type="checkbox"
        aria-label="Only accounts marked Priority or Over limit"
        checked={searchParams.get("sig") === "1"}
        onChange={(e) => toggle(e.target.checked)}
        className="h-4 w-4 rounded border-line-strong accent-brand"
      />
      Priority or Over limit only
    </label>
  );
}
