"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, FieldMessage } from "@/shared/ui";
import { logoutCurrentSession } from "./session";

/** Ends the current browser session and sends the guest to the public home page. */
export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onClick() {
    setPending(true);
    setError(undefined);
    try {
      await logoutCurrentSession();
      router.replace("/");
    } catch {
      setError("Не удалось выйти. Попробуй позже.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        disabled={pending}
        className="h-11 min-w-11 px-3"
        onClick={() => {
          void onClick();
        }}
      >
        {pending ? "Выхожу..." : "Выйти"}
      </Button>
      {error ? (
        <FieldMessage tone="error" role="alert">
          {error}
        </FieldMessage>
      ) : null}
    </div>
  );
}
