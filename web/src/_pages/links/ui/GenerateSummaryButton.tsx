"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { FieldMessage } from "@/shared/ui";
import { generateLinkSummary } from "../api/links";
import type { LinkCard } from "../model";

type GenerateSummaryButtonProps = {
  id: string;
  className: string;
  onStarted: (card: LinkCard) => void;
  onMissing: () => void;
};

export function GenerateSummaryButton({
  id,
  className,
  onStarted,
  onMissing,
}: GenerateSummaryButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function onClick() {
    setPending(true);
    setError(undefined);
    try {
      const card = await generateLinkSummary(id);
      onStarted(card);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        router.replace(dropBrowserSessionAfterAuthFailure(caught.code));
        return;
      }
      if (caught instanceof ApiError && caught.status === 404) {
        onMissing();
        return;
      }
      setError("Не удалось запустить генерацию саммари. Попробуй позже.");
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          void onClick();
        }}
      >
        Сгенерировать саммари
      </button>
      {error ? (
        <FieldMessage tone="error" role="alert">
          {error}
        </FieldMessage>
      ) : null}
    </span>
  );
}
