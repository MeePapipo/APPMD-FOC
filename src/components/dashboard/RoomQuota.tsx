/** Per-model quota of one item, for an account that runs both a 6800/8800 and a 5800 (eLP). */
export type RoomQuotaValue = { "6800": number; "5800": number; "4800"?: number; unassigned: number };
export type RoomLabels = { "6800": string; "5800": string };

/** Hover text: which instrument earns how much of the item's quota. */
export function roomQuotaTitle(q: RoomQuotaValue, labels?: RoomLabels | null): string {
  const parts = [
    `cobas 6800/8800${labels ? ` (${labels["6800"]})` : ""}: ${q["6800"].toLocaleString()}`,
    `cobas 5800${labels ? ` (${labels["5800"]})` : ""}: ${q["5800"].toLocaleString()}`,
  ];
  if ((q["4800"] ?? 0) > 0) parts.push(`cobas 4800: ${q["4800"]!.toLocaleString()}`);
  if (q.unassigned > 0) parts.push(`not split (assays with no usage in eLP, worked out as before): ${q.unassigned.toLocaleString()}`);
  return `Quota by instrument, from the tests each one ran in eLP — ${parts.join(" · ")}. What was given is billed to the account as a whole, so it is compared with the total.`;
}

/**
 * Small line under a quota figure: "68 94 · 58 27". Nothing for single-model accounts (no split), and
 * nothing when the whole quota sits on one model with nothing else to show.
 */
export function RoomQuotaNote({ q, labels, className }: { q?: RoomQuotaValue; labels?: RoomLabels | null; className?: string }) {
  if (!q) return null;
  const parts: string[] = [];
  if (q["6800"] > 0) parts.push(`68 ${q["6800"].toLocaleString()}`);
  if (q["5800"] > 0) parts.push(`58 ${q["5800"].toLocaleString()}`);
  if ((q["4800"] ?? 0) > 0) parts.push(`48 ${q["4800"]!.toLocaleString()}`);
  if (q.unassigned > 0) parts.push(`other ${q.unassigned.toLocaleString()}`);
  if (parts.length === 0) return null;
  return (
    <span className={className ?? "block whitespace-nowrap text-[11px] font-normal leading-tight text-muted"} title={roomQuotaTitle(q, labels)}>
      {parts.join(" · ")}
    </span>
  );
}
