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

// LoginRequest is the JSON body for POST /api/users/login.
type LoginRequest struct {
	Email    string `json:"email" binding:"required" example:"alice@example.com"`
	Password string `json:"password" binding:"required" example:"password1" minLength:"8" maxLength:"72"`
}

// LoginUser is the authenticated user embedded in a login response.
type LoginUser struct {
	ID    string `json:"id" binding:"required" example:"550e8400-e29b-41d4-a716-446655440000"`
	Email string `json:"email" binding:"required" example:"alice@example.com"`
}

// ChangePasswordRequest is the JSON body for POST /api/users/password.
type ChangePasswordRequest struct {
	CurrentPassword string `json:"current_password" binding:"required" example:"password1"`
	NewPassword     string `json:"new_password" binding:"required" example:"password2" minLength:"8" maxLength:"72"`
}

// LoginResponse is returned after a successful login.
type LoginResponse struct {
	AccessToken string    `json:"access_token" binding:"required" example:"dGhpc2lzYXNlY3JldHRva2VuZXhhbXBsZQ"`
	TokenType   string    `json:"token_type" binding:"required" example:"Bearer"`
	User        LoginUser `json:"user" binding:"required"`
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

// LinkAlreadySavedError is the 409 payload when the owner already saved this URL.
// ID is the existing card so the list can highlight it without loading the whole library.
type LinkAlreadySavedError struct {
	Code    string `json:"code" example:"link_already_saved"`
	Message string `json:"message" example:"link is already saved"`
	ID      string `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
}

// LinkAlreadySavedBody is returned by POST /api/links on a duplicate normalized URL.
type LinkAlreadySavedBody struct {
	Error LinkAlreadySavedError `json:"error"`
}

// HealthResponse is returned by GET /health.
type HealthResponse struct {
	Status   string `json:"status" example:"ok"`
	Database string `json:"database" example:"ok"`
}

// CreateLinkRequest is the JSON body for POST /api/links.
type CreateLinkRequest struct {
	URL string `json:"url" example:"https://example.com/article"`
}

// LinkCard is a saved link in list and create responses.
// URL is the normalized address without tracking query params.
// Title and domain are empty until the worker finishes with ready.
// CreatedAt is when the owner saved the link; the list UI formats it on the client.
// ViewCount is how many times the owner opened the reading screen; existing cards start at 0.
// ReadingMinutes is present only for a ready article.
// Read is true when the owner marked the card read. Empty read_at means false.
// SummaryStatus is always present: none, pending, ready or error.
// SummaryText is present only when summary_status is ready.
// SummaryErrorCode is present only when summary_status is error.
type LinkCard struct {
	ID               string `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	URL              string `json:"url" example:"https://example.com/article"`
	Status           string `json:"status" example:"processing"`
	Title            string `json:"title,omitempty" example:"How read-later lists keep articles"`
	Domain           string `json:"domain,omitempty" example:"example.com"`
	CreatedAt        string `json:"created_at" example:"2026-12-22T14:16:00Z"`
	ViewCount        int    `json:"view_count" example:"3"`
	ReadingMinutes   int    `json:"reading_minutes,omitempty" example:"4"`
	Read             bool   `json:"read" example:"false"`
	SummaryStatus    string `json:"summary_status" example:"none"`
	SummaryText      string `json:"summary_text,omitempty" example:"The article explains why a short summary helps decide whether to read."`
	SummaryErrorCode string `json:"summary_error_code,omitempty" example:"summary_failed"`
}

// SetReadRequest is the JSON body for POST /api/links/{id}/read.
type SetReadRequest struct {
	Read *bool `json:"read" example:"true"`
}

// ListLinksResponse is returned by GET /api/links.
// Page is 1-based. PageSize is 10 for the UI list and 100 for poll=1.
// Total is counted after the current status and unread filters, or after the light-poll set.
type ListLinksResponse struct {
	Links    []LinkCard `json:"links"`
	Page     int        `json:"page" example:"1"`
	PageSize int        `json:"page_size" example:"10"`
	Total    int        `json:"total" example:"23"`
}

// LinkRead is a saved link for the reading screen.
// ContentHTML is the cleaned article markup and is present only when status is ready.
// Processing and error cards keep URL and status, without HTML for reading.
// CreatedAt is when the owner saved the link; the reading UI formats it on the client.
// ViewCount is how many times the owner opened this reading screen.
// ReadingMinutes is present only for a ready article.
// Read is true when the owner marked the card read. Empty read_at means false.
// SummaryStatus is always present: none, pending, ready or error.
// SummaryText is present only when summary_status is ready.
// SummaryErrorCode is present only when summary_status is error.
type LinkRead struct {
	ID               string `json:"id" example:"550e8400-e29b-41d4-a716-446655440000"`
	URL              string `json:"url" example:"https://example.com/article"`
	Status           string `json:"status" example:"ready"`
	Title            string `json:"title,omitempty" example:"How read-later lists keep articles"`
	Domain           string `json:"domain,omitempty" example:"example.com"`
	ContentHTML      string `json:"content_html,omitempty" example:"<p>Cleaned article text.</p>"`
	CreatedAt        string `json:"created_at" example:"2026-12-22T14:16:00Z"`
	ViewCount        int    `json:"view_count" example:"3"`
	ReadingMinutes   int    `json:"reading_minutes,omitempty" example:"4"`
	Read             bool   `json:"read" example:"false"`
	SummaryStatus    string `json:"summary_status" example:"pending"`
	SummaryText      string `json:"summary_text,omitempty" example:"The article explains why a short summary helps decide whether to read."`
	SummaryErrorCode string `json:"summary_error_code,omitempty" example:"summary_failed"`
}

// MCPToken is an active personal token without the raw secret.
type MCPToken struct {
	ID         string `json:"id" example:"882601b4-7c1a-4e2b-9f10-2d3e4f5a6b7c"`
	Prefix     string `json:"prefix" example:"882601b4"`
	CreatedAt  string `json:"created_at" example:"2026-12-25T08:59:17Z"`
	ExpiresAt  string `json:"expires_at" example:"2027-03-25T08:59:17Z"`
	LastUsedAt string `json:"last_used_at,omitempty" example:"2026-12-25T09:10:00Z"`
}

// MCPTokenListResponse is returned by GET /api/mcp-tokens.
type MCPTokenListResponse struct {
	Tokens []MCPToken `json:"tokens"`
}

// MCPTokenCreatedResponse is returned once by POST /api/mcp-tokens.
// Token is the raw secret; later list calls never include it.
type MCPTokenCreatedResponse struct {
	MCPToken
	Token string `json:"token" example:"lb_7KqexampleTokenValue"`
}
