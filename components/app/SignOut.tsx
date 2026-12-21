"use client";
import { useState } from "react";
import { signOut } from "@/app/actions/auth";
import { forgetDevice } from "@/components/app/Notifications";
import Spinner from "@/components/app/Spinner";

export default function SignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--primary btn--sm btn--danger-solid"
      disabled={busy}
      aria-busy={busy}
      onClick={async () => {
        setBusy(true);
        await forgetDevice();
        await signOut();
      }}
    >
      {busy && <Spinner />}
      Se déconnecter
    </button>
  );
}
