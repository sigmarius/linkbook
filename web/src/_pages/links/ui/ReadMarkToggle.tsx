"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { FieldMessage } from "@/shared/ui";
import { setLinkRead } from "../api/links";
import { cardIsRead, type LinkCard } from "../model";

type ReadMarkToggleProps = {
  id: string;
  read: boolean | undefined;
  className: string;
  onChanged: (card: LinkCard) => void;
  onMissing: () => void;
};

export function ReadMarkToggle({
  id,
  read,
  className,
  onChanged,
  onMissing,
}: ReadMarkToggleProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const marked = cardIsRead(read);

  async function onChange() {
    const next = !marked;
    setPending(true);
    setError(undefined);
    onChanged({
      id,
      url: "",
      status: "ready",
      created_at: "",
      view_count: 0,
      read: next,
    });
    try {
      const card = await setLinkRead(id, next);
      onChanged(card);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        router.replace(dropBrowserSessionAfterAuthFailure(caught.code));
        return;
      }
      if (caught instanceof ApiError && caught.status === 404) {
        onMissing();
        return;
      }
      onChanged({
        id,
        url: "",
        status: "ready",
        created_at: "",
        view_count: 0,
        read: marked,
      });
      setError("Не удалось сохранить пометку. Попробуй позже.");
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <label className={`${className} inline-flex items-center gap-2`}>
        <input
          type="checkbox"
          checked={marked}
          disabled={pending}
          onChange={() => {
            void onChange();
          }}
        />
        Прочитано
      </label>
      {error ? (
        <FieldMessage tone="error" role="alert">
          {error}
        </FieldMessage>
      ) : null}
    </span>
  );
}
