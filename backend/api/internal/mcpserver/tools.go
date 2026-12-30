package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"linkbook/api/internal/link"
	"linkbook/api/internal/urlnormalize"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const articleURITemplate = "linkbook://links/{id}"

type saveLinkInput struct {
	URL string `json:"url" jsonschema:"HTTP or HTTPS URL to save in the library"`
}

type saveLinkOutput struct {
	ID     string `json:"id" jsonschema:"saved card id"`
	URL    string `json:"url" jsonschema:"normalized URL without tracking query params"`
	Status string `json:"status" jsonschema:"card status: processing, ready, or error"`
}

type listLinksInput struct {
	Cursor string `json:"cursor,omitempty" jsonschema:"page cursor from a previous list_links call; omit for the first page"`
	Limit  *int   `json:"limit,omitempty" jsonschema:"page size; omit or send 10, the same page size as the library list"`
}

type listLinkItem struct {
	ID            string `json:"id" jsonschema:"saved card id"`
	URL           string `json:"url" jsonschema:"normalized URL without tracking query params"`
	Status        string `json:"status" jsonschema:"card status: processing, ready, or error"`
	Title         string `json:"title,omitempty" jsonschema:"article title when the card is ready"`
	Domain        string `json:"domain,omitempty" jsonschema:"source domain when the card is ready"`
	SummaryStatus string `json:"summary_status" jsonschema:"summary status: none, pending, ready, or error"`
	SummaryText   string `json:"summary_text,omitempty" jsonschema:"generated summary paragraph when summary_status is ready"`
	ResourceURI   string `json:"resource_uri" jsonschema:"MCP resource URI for the saved article text"`
}

type listLinksOutput struct {
	Links      []listLinkItem `json:"links" jsonschema:"saved cards on this page, newest first"`
	NextCursor string         `json:"next_cursor,omitempty" jsonschema:"cursor for the next page; empty when this is the last page"`
}

type getLinkInput struct {
	ID string `json:"id" jsonschema:"saved card id from list_links or save_link"`
}

type linkCardOutput struct {
	ID            string `json:"id" jsonschema:"saved card id"`
	URL           string `json:"url" jsonschema:"normalized URL without tracking query params"`
	Status        string `json:"status" jsonschema:"card status: processing, ready, or error"`
	Generation    int    `json:"generation" jsonschema:"processing generation; pass this value to retry_link"`
	Title         string `json:"title,omitempty" jsonschema:"article title when the card is ready"`
	Domain        string `json:"domain,omitempty" jsonschema:"source domain when the card is ready"`
	SummaryStatus string `json:"summary_status" jsonschema:"summary status: none, pending, ready, or error"`
	SummaryText   string `json:"summary_text,omitempty" jsonschema:"generated summary paragraph when summary_status is ready"`
	ResourceURI   string `json:"resource_uri" jsonschema:"MCP resource URI for the saved article text"`
}

type retryLinkInput struct {
	ID         string `json:"id" jsonschema:"saved card id from get_link"`
	Generation int    `json:"generation" jsonschema:"generation from the latest get_link card"`
}

type deleteLinkInput struct {
	ID string `json:"id" jsonschema:"saved card id to delete"`
}

type deleteLinkOutput struct {
	ID      string `json:"id" jsonschema:"deleted card id"`
	Deleted bool   `json:"deleted" jsonschema:"true when the card was removed"`
}

func saveLinkTool(links *link.Service, userID string) mcp.ToolHandlerFor[saveLinkInput, saveLinkOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in saveLinkInput) (*mcp.CallToolResult, saveLinkOutput, error) {
		created, err := links.Create(userID, in.URL)
		if err != nil {
			return nil, saveLinkOutput{}, toolSaveError(err)
		}
		return nil, saveLinkOutput{
			ID:     created.ID,
			URL:    normalizedURL(created),
			Status: created.Status,
		}, nil
	}
}

func listLinksTool(links *link.Service, userID string) mcp.ToolHandlerFor[listLinksInput, listLinksOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in listLinksInput) (*mcp.CallToolResult, listLinksOutput, error) {
		page, err := parseListCursor(in.Cursor)
		if err != nil {
			return nil, listLinksOutput{}, err
		}
		if in.Limit != nil && *in.Limit != link.ListPageSize {
			return nil, listLinksOutput{}, fmt.Errorf("limit is invalid: send %d or omit the field", link.ListPageSize)
		}

		result, err := links.List(userID, page, "", false)
		if err != nil {
			if errors.Is(err, link.ErrInvalidPage) {
				return nil, listLinksOutput{}, errors.New("cursor is invalid: omit it for the first page or send next_cursor from the previous list_links call")
			}
			return nil, listLinksOutput{}, errors.New("could not list links")
		}

		items := make([]listLinkItem, 0, len(result.Items))
		for i := range result.Items {
			item := result.Items[i]
			items = append(items, listLinkItem{
				ID:            item.ID,
				URL:           normalizedURL(&item),
				Status:        item.Status,
				Title:         item.Title,
				Domain:        item.Domain,
				SummaryStatus: summaryStatus(&item),
				SummaryText:   summaryText(&item),
				ResourceURI:   articleURI(item.ID),
			})
		}

		out := listLinksOutput{Links: items}
		if result.Page*result.PageSize < result.Total {
			out.NextCursor = strconv.Itoa(result.Page + 1)
		}
		return nil, out, nil
	}
}

func getLinkTool(links *link.Service, userID string) mcp.ToolHandlerFor[getLinkInput, linkCardOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in getLinkInput) (*mcp.CallToolResult, linkCardOutput, error) {
		item, err := loadOwnedLink(links, userID, in.ID)
		if err != nil {
			return nil, linkCardOutput{}, err
		}
		return nil, cardFromLink(item), nil
	}
}

func retryLinkTool(links *link.Service, userID string) mcp.ToolHandlerFor[retryLinkInput, linkCardOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in retryLinkInput) (*mcp.CallToolResult, linkCardOutput, error) {
		item, err := loadOwnedLink(links, userID, in.ID)
		if err != nil {
			return nil, linkCardOutput{}, err
		}
		if item.RetryCount != in.Generation {
			return nil, linkCardOutput{}, errors.New("generation is invalid: call get_link and retry with the current generation")
		}

		retried, err := links.Retry(userID, item.ID)
		if err != nil {
			return nil, linkCardOutput{}, toolRetryError(err)
		}
		return nil, cardFromLink(retried), nil
	}
}

func deleteLinkTool(links *link.Service, userID string) mcp.ToolHandlerFor[deleteLinkInput, deleteLinkOutput] {
	return func(_ context.Context, _ *mcp.CallToolRequest, in deleteLinkInput) (*mcp.CallToolResult, deleteLinkOutput, error) {
		if strings.TrimSpace(in.ID) == "" {
			return nil, deleteLinkOutput{}, errors.New("id is required: send a card id from list_links or save_link")
		}
		if err := links.Delete(userID, in.ID); err != nil {
			return nil, deleteLinkOutput{}, toolLinkError(err)
		}
		return nil, deleteLinkOutput{ID: in.ID, Deleted: true}, nil
	}
}

func loadOwnedLink(links *link.Service, userID, id string) (*link.Link, error) {
	if strings.TrimSpace(id) == "" {
		return nil, errors.New("id is required: send a card id from list_links or save_link")
	}
	item, err := links.Get(userID, id)
	if err != nil {
		return nil, toolLinkError(err)
	}
	return item, nil
}

func cardFromLink(item *link.Link) linkCardOutput {
	return linkCardOutput{
		ID:            item.ID,
		URL:           normalizedURL(item),
		Status:        item.Status,
		Generation:    item.RetryCount,
		Title:         item.Title,
		Domain:        item.Domain,
		SummaryStatus: summaryStatus(item),
		SummaryText:   summaryText(item),
		ResourceURI:   articleURI(item.ID),
	}
}

func summaryStatus(item *link.Link) string {
	if item.SummaryStatus == "" {
		return link.SummaryNone
	}
	return item.SummaryStatus
}

func summaryText(item *link.Link) string {
	if item.SummaryStatus != link.SummaryReady {
		return ""
	}
	return item.SummaryText
}

func parseListCursor(cursor string) (int, error) {
	cursor = strings.TrimSpace(cursor)
	if cursor == "" {
		return 1, nil
	}
	page, err := strconv.Atoi(cursor)
	if err != nil || page < 1 || strconv.Itoa(page) != cursor {
		return 0, errors.New("cursor is invalid: omit it for the first page or send next_cursor from the previous list_links call")
	}
	return page, nil
}

func articleURI(id string) string {
	return "linkbook://links/" + id
}

func normalizedURL(item *link.Link) string {
	normalized := item.NormalizedURL
	if next, err := urlnormalize.NormalizeURL(item.URL); err == nil {
		normalized = next
	}
	return normalized
}

func toolSaveError(err error) error {
	switch {
	case errors.Is(err, link.ErrInvalidURL):
		return errors.New("url is invalid: send an http or https URL")
	case errors.Is(err, link.ErrAlreadySaved):
		existingID := ""
		var already *link.AlreadySavedError
		if errors.As(err, &already) {
			existingID = already.ExistingID
		}
		if existingID == "" {
			return errors.New("link is already saved")
		}
		return fmt.Errorf("link is already saved: existing card id %s", existingID)
	default:
		return errors.New("could not save the link")
	}
}

func toolLinkError(err error) error {
	if errors.Is(err, link.ErrNotFound) {
		return errors.New("link not found: check the id with list_links")
	}
	return errors.New("could not load the link")
}

func toolRetryError(err error) error {
	switch {
	case errors.Is(err, link.ErrNotFound):
		return errors.New("link not found: check the id with list_links")
	case errors.Is(err, link.ErrRetryNotAllowed):
		return errors.New("retry is not allowed: call get_link and retry only a card with status error")
	default:
		return errors.New("could not retry the link")
	}
}
