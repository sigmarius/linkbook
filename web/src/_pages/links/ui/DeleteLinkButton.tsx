"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { Button } from "@/shared/ui";
import { deleteLink } from "../api/links";

type DeleteLinkButtonProps = {
  id: string;
  label: string;
  onDeleted: () => void;
  onDeletingChange?: (deleting: boolean) => void;
};

export function DeleteLinkButton({
  id,
  label,
  onDeleted,
  onDeletingChange,
}: DeleteLinkButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onClick() {
    setPending(true);
    setError(undefined);
    onDeletingChange?.(true);
    try {
      await deleteLink(id);
      onDeleted();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        onDeletingChange?.(false);
        router.replace(dropBrowserSessionAfterAuthFailure(caught.code));
        return;
      }
      // Owner 404 means the card is already gone: another tab, retry, or stale list.
      if (caught instanceof ApiError && caught.status === 404) {
        onDeleted();
        return;
      }
      onDeletingChange?.(false);
      setError("Не удалось удалить карточку. Попробуй позже.");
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
        aria-label={label}
        className="h-11 min-w-11 px-3 text-danger hover:underline"
        onClick={() => {
          void onClick();
        }}
      >
        {pending ? "Удаляю..." : "Удалить"}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
