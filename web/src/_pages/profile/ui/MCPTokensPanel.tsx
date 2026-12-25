"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/shared/api";
import { dropBrowserSessionAfterAuthFailure } from "@/shared/auth";
import { Button, Card, FieldMessage, Input, Label } from "@/shared/ui";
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
      setStatus("Токен создан. Сохрани его сейчас.");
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
        <h2 className="text-2xl font-semibold tracking-tight text-text">
          MCP-токены
        </h2>
        <FieldMessage className="max-w-xl leading-6">
          Подключи агента к своей библиотеке. Токен дает доступ к чтению,
          сохранению и удалению ссылок до отзыва.
        </FieldMessage>
        <FieldMessage className="max-w-xl leading-6">
          Адрес сервера: {mcpServerURL}. Передавай токен в заголовке
          Authorization: Bearer &lt;токен&gt;.
        </FieldMessage>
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
        <Card className="flex flex-col gap-3">
          <h3 className="text-base font-semibold text-text">
            Сохрани токен - он показывается один раз
          </h3>
          <FieldMessage className="leading-6">
            После закрытия или обновления страницы посмотреть его снова нельзя.
            Не передавай токен другим людям.
          </FieldMessage>
          <div className="flex flex-col gap-2">
            <Label htmlFor="issued-mcp-token">Новый MCP-токен</Label>
            <Input
              id="issued-mcp-token"
              readOnly
              value={issuedToken}
              className="min-w-0 bg-canvas px-3 font-mono [overflow-wrap:anywhere]"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={onCopy}>
              {copied ? "Скопировано" : "Скопировать"}
            </Button>
            <Button type="button" variant="secondary" onClick={onSaved}>
              Я сохранил токен
            </Button>
          </div>
        </Card>
      ) : null}

      {actionError ? (
        <FieldMessage tone="error" role="alert">
          {actionError}
        </FieldMessage>
      ) : null}
      {status ? <FieldMessage>{status}</FieldMessage> : null}

      <div className="flex flex-col gap-3">
        <h3 className="text-base font-semibold text-text">Активные токены</h3>
        {!ready ? (
          <FieldMessage>Загружаю токены...</FieldMessage>
        ) : loadError ? (
          <FieldMessage tone="error" role="alert">
            {loadError}
          </FieldMessage>
        ) : tokens.length === 0 ? (
          <FieldMessage>Активных токенов пока нет.</FieldMessage>
        ) : (
          <ul className="flex flex-col gap-4">
            {tokens.map((token) => (
              <li key={token.id}>
                <Card className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-text">
                    Токен {token.prefix}
                  </p>
                  <FieldMessage>
                    Создан: {formatTokenDate(token.created_at)}
                  </FieldMessage>
                  <FieldMessage>
                    Действует до: {formatTokenDate(token.expires_at)}
                  </FieldMessage>
                  <div>
                    <Button
                      type="button"
                      variant="danger"
                      onClick={() => onRevoke(token.id)}
                      disabled={pending}
                    >
                      Отозвать
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
