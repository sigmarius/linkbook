package httpapi

import (
	"encoding/json"
	"net/http"
)

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, ErrorBody{
		Error: APIError{Code: code, Message: message},
	})
}

// writeLinkAlreadySaved answers 409 with the existing card id for list highlight.
func writeLinkAlreadySaved(w http.ResponseWriter, existingID string) {
	writeJSON(w, http.StatusConflict, LinkAlreadySavedBody{
		Error: LinkAlreadySavedError{
			Code:    "link_already_saved",
			Message: "link is already saved",
			ID:      existingID,
		},
	})
}
