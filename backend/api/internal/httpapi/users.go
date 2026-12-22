package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"

	"linkbook/api/internal/ratelimit"
	"linkbook/api/internal/session"
	"linkbook/api/internal/user"

	"gorm.io/gorm"
)

// Caps auth JSON so huge email/password strings cannot be buffered into memory.
const maxAuthBodyBytes = 1024

type registerRequest struct {
	Email    *string `json:"email"`
	Password *string `json:"password"`
}

type loginRequest struct {
	Email    *string `json:"email"`
	Password *string `json:"password"`
}

type changePasswordRequest struct {
	CurrentPassword *string `json:"current_password"`
	NewPassword     *string `json:"new_password"`
}

// registerUserHandler registers POST /api/users/register.
//
// @Summary		Register user
// @Description	Создает аккаунт по email и паролю. Сессию и токен не возвращает. Тело запроса не больше 1024 байт. Email только ASCII, обрезается и приводится к нижнему регистру; адреса с +tag и точками считаются разными. Пароль: 8..72 руны и не больше 72 байт UTF-8.
// @Tags			Users
// @ID				registerUser
// @Accept			json
// @Produce		json
// @Param			body	body		RegisterRequest	true	"Registration payload"
// @Success		201		{object}	RegisterResponse
// @Failure		400		{object}	ErrorBody	"invalid_body, invalid_email, or invalid_password"
// @Failure		409		{object}	ErrorBody	"email_taken"
// @Failure		413		{object}	ErrorBody	"invalid_body (body too large)"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/users/register [post]
func registerUserHandler(svc *user.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)

		var req registerRequest
		dec := json.NewDecoder(r.Body)
		if err := dec.Decode(&req); err != nil {
			var maxBytesErr *http.MaxBytesError
			switch {
			case errors.Is(err, io.EOF):
				writeError(w, http.StatusBadRequest, "invalid_body", "request body is required")
			case errors.As(err, &maxBytesErr):
				writeError(w, http.StatusRequestEntityTooLarge, "invalid_body", "request body is too large")
			default:
				writeError(w, http.StatusBadRequest, "invalid_body", "request body must be valid JSON")
			}
			return
		}

		if req.Email == nil {
			writeError(w, http.StatusBadRequest, "invalid_email", "email is required")
			return
		}
		if req.Password == nil {
			writeError(w, http.StatusBadRequest, "invalid_password", "password is required")
			return
		}

		created, err := svc.Register(*req.Email, *req.Password)
		if err != nil {
			switch {
			case errors.Is(err, user.ErrInvalidEmail):
				writeError(w, http.StatusBadRequest, "invalid_email", "email is invalid")
			case errors.Is(err, user.ErrInvalidPassword):
				writeError(w, http.StatusBadRequest, "invalid_password", "password is invalid")
			case errors.Is(err, user.ErrEmailTaken):
				writeError(w, http.StatusConflict, "email_taken", "email is already registered")
			default:
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
			return
		}

		writeJSON(w, http.StatusCreated, RegisterResponse{
			ID:    created.ID,
			Email: created.Email,
		})
	}
}

// loginUserHandler authenticates POST /api/users/login.
//
// @Summary		Login user
// @Description	Проверяет email и пароль, создает серверную сессию на 30 дней, ставит HttpOnly cookie и возвращает access_token той же сессии. Неверный email и неверный пароль дают один ответ 401 invalid_credentials. Не больше 10 попыток с одного IP за минуту (429 rate_limited). Тело запроса не больше 1024 байт. Email обрезается и приводится к нижнему регистру.
// @Tags			Users
// @ID				loginUser
// @Accept			json
// @Produce		json
// @Param			body	body		LoginRequest	true	"Login payload"
// @Success		200		{object}	LoginResponse
// @Failure		400		{object}	ErrorBody	"invalid_body, invalid_email, or invalid_password"
// @Failure		401		{object}	ErrorBody	"invalid_credentials"
// @Failure		413		{object}	ErrorBody	"invalid_body (body too large)"
// @Failure		429		{object}	ErrorBody	"rate_limited"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/users/login [post]
func loginUserHandler(svc *user.Service, sessions *session.Store, jwtSecret string, loginLimiter *ratelimit.Limiter) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if loginLimiter != nil && !loginLimiter.Allow(clientIP(r)) {
			writeError(w, http.StatusTooManyRequests, "rate_limited", "too many login attempts")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)

		var req loginRequest
		dec := json.NewDecoder(r.Body)
		if err := dec.Decode(&req); err != nil {
			var maxBytesErr *http.MaxBytesError
			switch {
			case errors.Is(err, io.EOF):
				writeError(w, http.StatusBadRequest, "invalid_body", "request body is required")
			case errors.As(err, &maxBytesErr):
				writeError(w, http.StatusRequestEntityTooLarge, "invalid_body", "request body is too large")
			default:
				writeError(w, http.StatusBadRequest, "invalid_body", "request body must be valid JSON")
			}
			return
		}

		if req.Email == nil {
			writeError(w, http.StatusBadRequest, "invalid_email", "email is required")
			return
		}
		if req.Password == nil {
			writeError(w, http.StatusBadRequest, "invalid_password", "password is required")
			return
		}

		// Fail before credential checks so a missing secret cannot leak account existence via 401 vs 500.
		if jwtSecret == "" {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		loggedIn, err := svc.Login(*req.Email, *req.Password)
		if err != nil {
			switch {
			case errors.Is(err, user.ErrInvalidEmail):
				writeError(w, http.StatusBadRequest, "invalid_email", "email is invalid")
			case errors.Is(err, user.ErrInvalidPassword):
				writeError(w, http.StatusBadRequest, "invalid_password", "password is invalid")
			case errors.Is(err, user.ErrInvalidCredentials):
				writeError(w, http.StatusUnauthorized, "invalid_credentials", "email or password is incorrect")
			default:
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
			return
		}

		token, expiresAt, err := sessions.Create(loggedIn.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		setSessionCookie(w, token, expiresAt)
		writeJSON(w, http.StatusOK, LoginResponse{
			AccessToken: token,
			TokenType:   "Bearer",
			User: LoginUser{
				ID:    loggedIn.ID,
				Email: loggedIn.Email,
			},
		})
	}
}

// meHandler serves GET /api/users/me for the authenticated user.
//
// @Summary		Current user
// @Description	Возвращает id и email текущей серверной сессии без секрета. Нужен шапке после перезагрузки, потому что браузер не читает HttpOnly cookie. Без секрета отвечает 401 unauthorized. Предъявленный мертвый секрет дает 401 session_expired; если секрет пришел в cookie, API ее сбрасывает.
// @Tags			Users
// @ID				getCurrentUser
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Success		200	{object}	LoginUser
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/users/me [get]
func meHandler(svc *user.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		current, err := svc.ByID(userID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		writeJSON(w, http.StatusOK, LoginUser{
			ID:    current.ID,
			Email: current.Email,
		})
	}
}

// logoutHandler serves POST /api/users/logout for the current server session.
//
// @Summary		Logout user
// @Description	Удаляет только текущую серверную сессию и очищает cookie. Другие сессии того же пользователя остаются живыми. Принимает cookie или Bearer. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Запросы без Origin и Sec-Fetch-Site, как из Postman, CSRF не режет. Успех возвращает 204 без тела и без новой сессии. После выхода старый cookie и старый Bearer этой сессии больше не открывают закрытый API.
// @Tags			Users
// @ID				logoutUser
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Success		204	"No Content"
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/users/logout [post]
func logoutHandler(sessions *session.Store) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, _ string) {
		secret, _ := presentedSessionSecret(r)
		if err := sessions.DeleteBySecret(secret); err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		clearSessionCookie(w)
		w.WriteHeader(http.StatusNoContent)
	}
}

// changePasswordHandler serves POST /api/users/password for the current user.
//
// @Summary		Change password
// @Description	Проверяет текущий пароль и пишет новый хэш по правилам регистрации: 8..72 руны и не больше 72 байт UTF-8. Повтор нового пароля проверяет форма, API его не принимает. Неверный текущий пароль дает 400 invalid_current_password, не 401: сессия жива, пароль не меняется. Новый пароль вне правил дает 400 invalid_password. Успех в одной транзакции пишет новый хэш и удаляет все сессии пользователя, очищает cookie текущей сессии и не выполняет автоматический вход. Принимает cookie или Bearer. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Запросы без Origin и Sec-Fetch-Site, как из Postman, CSRF не режет. Успех возвращает 204 без тела. После успеха старый cookie и старый Bearer всех сессий этого пользователя больше не открывают закрытый API.
// @Tags			Users
// @ID				changePassword
// @Accept			json
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			body	body		ChangePasswordRequest	true	"Current and new password"
// @Success		204		"No Content"
// @Failure		400		{object}	ErrorBody	"invalid_body, invalid_current_password, or invalid_password"
// @Failure		401		{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403		{object}	ErrorBody	"csrf_rejected"
// @Failure		413		{object}	ErrorBody	"invalid_body (body too large)"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/users/password [post]
func changePasswordHandler(svc *user.Service, gdb *gorm.DB) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		r.Body = http.MaxBytesReader(w, r.Body, maxAuthBodyBytes)

		var req changePasswordRequest
		dec := json.NewDecoder(r.Body)
		if err := dec.Decode(&req); err != nil {
			var maxBytesErr *http.MaxBytesError
			switch {
			case errors.Is(err, io.EOF):
				writeError(w, http.StatusBadRequest, "invalid_body", "request body is required")
			case errors.As(err, &maxBytesErr):
				writeError(w, http.StatusRequestEntityTooLarge, "invalid_body", "request body is too large")
			default:
				writeError(w, http.StatusBadRequest, "invalid_body", "request body must be valid JSON")
			}
			return
		}

		if req.CurrentPassword == nil {
			writeError(w, http.StatusBadRequest, "invalid_current_password", "current password is required")
			return
		}
		if req.NewPassword == nil {
			writeError(w, http.StatusBadRequest, "invalid_password", "password is required")
			return
		}

		if err := svc.CheckCurrentPassword(userID, *req.CurrentPassword); err != nil {
			if errors.Is(err, user.ErrInvalidCurrentPassword) {
				writeError(w, http.StatusBadRequest, "invalid_current_password", "current password is incorrect")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		hash, err := svc.HashNewPassword(*req.NewPassword)
		if err != nil {
			if errors.Is(err, user.ErrInvalidPassword) {
				writeError(w, http.StatusBadRequest, "invalid_password", "password is invalid")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		// ADR 0008: new hash and deletion of every session of this user commit together.
		if err := gdb.Transaction(func(tx *gorm.DB) error {
			if err := tx.Model(&user.User{}).Where("id = ?", userID).Update("password_hash", hash).Error; err != nil {
				return err
			}
			return tx.Where("user_id = ?", userID).Delete(&session.Session{}).Error
		}); err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		clearSessionCookie(w)
		w.WriteHeader(http.StatusNoContent)
	}
}

// clientIP returns the caller IP for rate limiting.
// Behind Next rewrite the peer is the web process, so prefer X-Forwarded-For
// (leftmost) or X-Real-IP when present.
func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if ip := strings.TrimSpace(strings.Split(xff, ",")[0]); ip != "" {
			return ip
		}
	}
	if xri := strings.TrimSpace(r.Header.Get("X-Real-IP")); xri != "" {
		return xri
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}
