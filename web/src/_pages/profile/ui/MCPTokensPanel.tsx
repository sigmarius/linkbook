"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { Button } from "@/shared/ui";
import { createMCPToken, listMCPTokens, revokeMCPToken } from "../api/tokens";
import { formatTokenDate, type MCPToken } from "../model";

const mcpServerURL = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080"}/mcp`;

type MCPTokensPanelProps = {
  onAuthLost: () => void;
};

export function MCPTokensPanel({ onAuthLost }: MCPTokensPanelProps) {
  const [tokens, setTokens] = useState<MCPToken[]>([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [issuedToken, setIssuedToken] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    listMCPTokens()
      .then((result) => {
        if (!cancelled) {
          setTokens(result.tokens ?? []);
          setLoadError(undefined);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          dropBrowserSessionAfterAuthFailure(error.code);
          onAuthLost();
          return;
        }
        setLoadError("Не удалось загрузить токены. Попробуй позже.");
      })
      .finally(() => {
        if (!cancelled) {
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onAuthLost]);

  async function refreshList() {
    const result = await listMCPTokens();
    setTokens(result.tokens ?? []);
  }

  async function onCreate() {
    setPending(true);
    setActionError(undefined);
    setCopied(false);
    try {
      const created = await createMCPToken();
      setIssuedToken(created.token);
      setStatus("Токен создан. Сохраните его сейчас.");
      await refreshList();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 401) {
        dropBrowserSessionAfterAuthFailure(error.code);
        onAuthLost();
        return;
      }
      setActionError("Не удалось создать токен. Попробуй позже.");
    } finally {
      setPending(false);
    }
  }

  async function onCopy() {
    if (!issuedToken) {
      return;
    }
    try {
      await navigator.clipboard.writeText(issuedToken);
      setCopied(true);
    } catch {
      setActionError("Не удалось скопировать токен. Скопируй его вручную.");
    }
  }

  function onSaved() {
    setIssuedToken(undefined);
    setCopied(false);
    setStatus(undefined);
  }

  async function onRevoke(id: string) {
    setPending(true);
    setActionError(undefined);
    try {
      await revokeMCPToken(id);
      await refreshList();
    } catch (error: unknown) {
      if (error instanceof ApiError && error.status === 401) {
        dropBrowserSessionAfterAuthFailure(error.code);
        onAuthLost();
        return;
      }
      setActionError("Не удалось отозвать токен. Попробуй позже.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          MCP-токены
        </h2>
        <p className="max-w-xl text-sm leading-6 text-muted">
          Подключите агента к своей библиотеке. Токен дает доступ к чтению,
          сохранению и удалению ссылок до отзыва.
        </p>
        <p className="max-w-xl text-sm leading-6 text-muted">
          Адрес сервера: {mcpServerURL}. Передавайте токен в заголовке
          Authorization: Bearer &lt;токен&gt;.
        </p>
      </div>

      <div>
        <Button
          type="button"
          onClick={onCreate}
          disabled={pending || Boolean(issuedToken)}
        >
          Создать MCP-токен
        </Button>
      </div>

      {issuedToken ? (
        <div className="flex flex-col gap-3 rounded-[var(--radius)] border border-foreground/15 bg-white px-4 py-4">
          <h3 className="text-base font-semibold text-foreground">
            Сохраните токен - он показывается один раз
          </h3>
          <p className="text-sm leading-6 text-muted">
            После закрытия или обновления страницы посмотреть его снова нельзя.
            Не передавайте токен другим людям.
          </p>
          <label className="flex flex-col gap-2 text-sm font-medium text-foreground">
            Новый MCP-токен
            <input
              readOnly
              value={issuedToken}
              className="h-12 w-full min-w-0 rounded-[var(--radius)] border border-foreground/20 bg-background px-3 font-mono text-sm text-foreground [overflow-wrap:anywhere]"
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={onCopy}>
              {copied ? "Скопировано" : "Скопировать"}
            </Button>
            <Button type="button" onClick={onSaved}>
              Я сохранил токен
            </Button>
          </div>
        </div>
      ) : null}

      {actionError ? (
        <p className="text-sm text-danger" role="alert">
          {actionError}
        </p>
      ) : null}
      {status ? <p className="text-sm text-muted">{status}</p> : null}

      <div className="flex flex-col gap-3">
        <h3 className="text-base font-semibold text-foreground">
          Активные токены
        </h3>
        {!ready ? (
          <p className="text-sm text-muted">Загружаю токены...</p>
        ) : loadError ? (
          <p className="text-sm text-danger" role="alert">
            {loadError}
          </p>
        ) : tokens.length === 0 ? (
          <p className="text-sm text-muted">Активных токенов пока нет.</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {tokens.map((token) => (
              <li key={token.id} className="flex flex-col gap-2">
                <p className="text-sm font-medium text-foreground">
                  Токен {token.prefix}
                </p>
                <p className="text-sm text-muted">
                  Создан: {formatTokenDate(token.created_at)}
                </p>
                <p className="text-sm text-muted">
                  Действует до: {formatTokenDate(token.expires_at)}
                </p>
                <div>
                  <Button
                    type="button"
                    onClick={() => onRevoke(token.id)}
                    disabled={pending}
                  >
                    Отозвать
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
