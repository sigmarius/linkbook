package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"linkbook/api/internal/user"
)

// Caps register JSON so huge email/password strings cannot be buffered into memory.
const maxRegisterBodyBytes = 1024

type registerRequest struct {
	Email    *string `json:"email"`
	Password *string `json:"password"`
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
		r.Body = http.MaxBytesReader(w, r.Body, maxRegisterBodyBytes)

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
