"use client";

import { useState } from "react";
import { ApiError } from "@/shared/api";
import { Button } from "@/shared/ui";
import { deleteLink } from "../api/links";

type DeleteLinkButtonProps = {
  id: string;
  label: string;
  onDeleted: () => void;
  onUnauthorized: () => void;
};

export function DeleteLinkButton({
  id,
  label,
  onDeleted,
  onUnauthorized,
}: DeleteLinkButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onClick() {
    setPending(true);
    setError(undefined);
    try {
      await deleteLink(id);
      onDeleted();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        onUnauthorized();
        return;
      }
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
