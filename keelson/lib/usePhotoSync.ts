"use client";

// Copies new photos to the account in the background: on start, when a photo
// is added, when the signal comes back, and every minute.

import { useEffect } from "react";
import type { Account } from "./account";
import { uploadPending } from "./photos";

export function usePhotoSync(account: Account | null, sample: boolean) {
  const active = !!account?.plan?.active;
  useEffect(() => {
    // Photos stay on the device until there's a plan, then upload.
    if (!account || !active || sample) return;
    const run = () => void uploadPending();
    run();
    window.addEventListener("keelson:photos", run);
    window.addEventListener("online", run);
    const id = setInterval(run, 60_000);
    return () => {
      window.removeEventListener("keelson:photos", run);
      window.removeEventListener("online", run);
      clearInterval(id);
    };
  }, [account, active, sample]);
}
