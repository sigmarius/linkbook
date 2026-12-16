package httpapi

// RegisterRequest is the JSON body for POST /api/users/register.
type RegisterRequest struct {
	Email    string `json:"email" example:"alice@example.com"`
	Password string `json:"password" example:"password1" minLength:"8" maxLength:"72"`
}

// RegisterResponse is returned after a successful registration.
type RegisterResponse struct {
	ID    string `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	Email string `json:"email" example:"alice@example.com"`
}

// ErrorBody is the standard API error envelope.
type ErrorBody struct {
	Error APIError `json:"error"`
}

// APIError is a machine-readable error code plus a short message.
type APIError struct {
	Code    string `json:"code" example:"invalid_email"`
	Message string `json:"message" example:"email is invalid"`
}

// HealthResponse is returned by GET /health.
type HealthResponse struct {
	Status   string `json:"status" example:"ok"`
	Database string `json:"database" example:"ok"`
}
