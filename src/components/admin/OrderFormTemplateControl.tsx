"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";

type Result = { fileName: string; customers: number; matched: number; unmatched: string[] };

/**
 * Upload of the order desk's FOC Order Form. Reps then download it filled in from
 * each saved order (Sold-to code, give-away items, quota check). Upload again
 * whenever the order desk issues a new version.
 */
export function OrderFormTemplateControl({ current }: {
  current: { fileName: string; uploadedAt: string; uploadedByEmail: string; matched: number; active: number } | null;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/admin/order-form-template", { method: "POST", body });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error ?? "Upload failed. Please try again.");
      setResult(json);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="order-form-heading" className="mb-8 border-b border-line pb-6">
      <h2 id="order-form-heading" className="text-base font-semibold text-ink">FOC Order Form</h2>
      <p className="mt-1 text-sm text-muted">
        The order desk&apos;s Excel form. Once it is here, every saved order offers a <span className="text-ink">FOC Order Form</span> download
        with the Sold-to code, the give-away items (DKSH code and quantity) and the quota check already filled in. Upload the new version
        whenever the order desk updates it: its Customer Master also gives each account its Sold-to code.
      </p>
      <p className="mt-2 text-sm text-muted">
        {current
          ? <>Current: <span className="text-ink">{current.fileName}</span>, uploaded {new Date(current.uploadedAt).toLocaleString()} by {current.uploadedByEmail}. Sold-to code found for {current.matched} of {current.active} active accounts.</>
          : "No form uploaded yet: reps cannot download a filled-in form."}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="text-sm">
          <span className="sr-only">FOC Order Form file</span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            disabled={busy}
            className="text-sm"
          />
        </label>
        <Button type="button" onClick={upload} disabled={!file || busy}>
          {busy ? "Uploading..." : current ? "Replace form" : "Upload form"}
        </Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-negative">{error}</p>}
      {result && (
        <div role="status" className="mt-2 text-sm text-positive">
          Saved {result.fileName}: {result.customers.toLocaleString()} customers in its Customer Master, Sold-to code found for {result.matched} active accounts.
          {result.unmatched.length > 0 && (
            <details className="mt-1 text-warning">
              <summary>{result.unmatched.length} active account{result.unmatched.length === 1 ? "" : "s"} not in the form&apos;s Customer Master (reps fill the code in by hand)</summary>
              <ul className="mt-1 list-disc pl-5">
                {result.unmatched.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
