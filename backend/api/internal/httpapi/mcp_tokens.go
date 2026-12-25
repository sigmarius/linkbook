package httpapi

import (
	"errors"
	"net/http"
	"time"

	"linkbook/api/internal/mcptoken"
)

// listMCPTokensHandler serves GET /api/mcp-tokens for the authenticated owner.
//
// @Summary		List MCP tokens
// @Description	Возвращает активные MCP-токены текущего пользователя без секрета. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. В списке только живые токены: срок 90 дней еще не истек и токен не отозван. Поля: id, prefix для экрана, даты создания и окончания, last_used_at после первого вызова /mcp.
// @Tags			MCP tokens
// @ID				listMCPTokens
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Success		200	{object}	MCPTokenListResponse
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/mcp-tokens [get]
func listMCPTokensHandler(tokens *mcptoken.Store) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		rows, err := tokens.ListActive(userID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		items := make([]MCPToken, 0, len(rows))
		for i := range rows {
			items = append(items, mcpTokenFromModel(rows[i]))
		}
		writeJSON(w, http.StatusOK, MCPTokenListResponse{Tokens: items})
	}
}

// createMCPTokenHandler serves POST /api/mcp-tokens for the authenticated owner.
//
// @Summary		Create MCP token
// @Description	Создает личный MCP-токен текущего пользователя. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 201 и полный token вида lb_... один раз: повторно секрет уже не отдается. В базе хранится только хеш. Токен открывает только /mcp и живет 90 дней. Другие токены того же пользователя остаются действующими.
// @Tags			MCP tokens
// @ID				createMCPToken
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Success		201	{object}	MCPTokenCreatedResponse
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/mcp-tokens [post]
func createMCPTokenHandler(tokens *mcptoken.Store) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		created, err := tokens.Create(userID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		writeJSON(w, http.StatusCreated, MCPTokenCreatedResponse{
			MCPToken: mcpTokenFromModel(created.Token),
			Token:    created.Raw,
		})
	}
}

// deleteMCPTokenHandler serves DELETE /api/mcp-tokens/{id} for the authenticated owner.
//
// @Summary		Revoke MCP token
// @Description	Отзывает MCP-токен текущего пользователя по id. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 204 без тела: после этого Bearer этого токена больше не открывает /mcp. Чужой или неизвестный id дает 404 not_found без данных владельца.
// @Tags			MCP tokens
// @ID				revokeMCPToken
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path	string	true	"MCP token id"
// @Success		204	"No Content"
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/mcp-tokens/{id} [delete]
func deleteMCPTokenHandler(tokens *mcptoken.Store) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		if err := tokens.Revoke(userID, r.PathValue("id")); err != nil {
			if errors.Is(err, mcptoken.ErrNotFound) {
				writeError(w, http.StatusNotFound, "not_found", "mcp token not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func mcpTokenFromModel(row mcptoken.Token) MCPToken {
	item := MCPToken{
		ID:        row.ID,
		Prefix:    row.TokenPrefix,
		CreatedAt: row.CreatedAt.UTC().Format(time.RFC3339Nano),
		ExpiresAt: row.ExpiresAt.UTC().Format(time.RFC3339Nano),
	}
	if row.LastUsedAt != nil {
		item.LastUsedAt = row.LastUsedAt.UTC().Format(time.RFC3339Nano)
	}
	return item
}
