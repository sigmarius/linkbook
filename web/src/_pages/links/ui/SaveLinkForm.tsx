"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { ArrowUpRight, Button, Input, Label } from "@/shared/ui";
import { createLink } from "../api/links";
import {
  duplicateSaveNotice,
  validateSaveLinkUrl,
  type LinkCard,
} from "../model";

type SaveLinkFormProps = {
  onSaved: (card: LinkCard) => void;
  visibleIds: readonly string[];
  onDuplicate: (highlightId: string | undefined) => void;
  canSubmit: boolean;
};

function mapApiError(error: ApiError): string {
  switch (error.code) {
    case "invalid_url":
      return "Некорректный URL";
    case "invalid_body":
      return "Некорректное тело запроса";
    default:
      return "Не удалось сохранить ссылку. Попробуй позже.";
  }
}

export function SaveLinkForm({
  onSaved,
  visibleIds,
  onDuplicate,
  canSubmit,
}: SaveLinkFormProps) {
  const router = useRouter();
  const idPrefix = useId();
  const errorId = `${idPrefix}-url-error`;
  const noticeId = `${idPrefix}-url-notice`;
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const describedBy = error ? errorId : notice ? noticeId : undefined;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    const nextError = validateSaveLinkUrl(url);
    if (nextError) {
      setNotice(undefined);
      setError(nextError);
      return;
    }

    setPending(true);
    setError(undefined);
    setNotice(undefined);

    try {
      const card = await createLink({ url: url.trim() });
      setUrl("");
      onDuplicate(undefined);
      onSaved(card);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        router.replace(dropBrowserSessionAfterAuthFailure(caught.code));
        return;
      }
      if (caught instanceof ApiError && caught.code === "link_already_saved") {
        const duplicate = duplicateSaveNotice(caught.id, visibleIds);
        setUrl("");
        setNotice(duplicate.message);
        onDuplicate(duplicate.highlightId);
        return;
      }
      if (caught instanceof ApiError) {
        setError(mapApiError(caught));
      } else {
        setError("Не удалось сохранить ссылку. Попробуй позже.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
      <Label htmlFor="save-link-url">URL статьи</Label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input
          id="save-link-url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="https://example.com/article"
          value={url}
          invalid={Boolean(error)}
          aria-describedby={describedBy}
          onChange={(event) => {
            setUrl(event.target.value);
            if (error) {
              setError(undefined);
            }
            if (notice) {
              setNotice(undefined);
            }
          }}
        />
        <Button
          type="submit"
          disabled={pending || !canSubmit}
          className="shrink-0 justify-between sm:min-w-40"
        >
          <span>{pending ? "Сохраняю..." : "Сохранить"}</span>
          <ArrowUpRight className="size-4" />
        </Button>
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : notice ? (
        <p id={noticeId} role="status" className="text-sm text-muted">
          {notice}
        </p>
      ) : (
        <p className="text-sm text-muted">
          Вставь адрес статьи. Карточка появится сразу, обработка идет в фоне.
        </p>
      )}
    </form>
  );
}
