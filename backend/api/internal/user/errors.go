package user

import "errors"

var (
	// ErrInvalidEmail means the email is missing or fails format checks.
	ErrInvalidEmail = errors.New("invalid email")
	// ErrInvalidPassword means the password is missing or outside allowed length.
	ErrInvalidPassword = errors.New("invalid password")
	// ErrEmailTaken means a user with this normalized email already exists.
	ErrEmailTaken = errors.New("email taken")
	// ErrInvalidCredentials means the email/password pair does not match an account.
	ErrInvalidCredentials = errors.New("invalid credentials")
	// ErrInvalidCurrentPassword means the presented current password does not match the account.
	ErrInvalidCurrentPassword = errors.New("invalid current password")
)
