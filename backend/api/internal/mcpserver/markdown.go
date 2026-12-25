package mcpserver

import (
	"html"
	"strings"
	"unicode"

	"linkbook/api/internal/link"
)

// htmlToMarkdown converts cleaned article HTML to markdown.
// Unknown or broken markup falls back to the same plain-text strip used for reading time.
func htmlToMarkdown(rawHTML string) string {
	converted, ok := convertHTML(rawHTML)
	if !ok {
		return strings.TrimSpace(collapseSpace(link.TextFromHTML(rawHTML)))
	}
	return strings.TrimSpace(converted)
}

func convertHTML(rawHTML string) (string, bool) {
	var b strings.Builder
	href := ""
	i := 0
	for i < len(rawHTML) {
		if rawHTML[i] != '<' {
			next := strings.IndexByte(rawHTML[i:], '<')
			chunk := rawHTML[i:]
			if next >= 0 {
				chunk = rawHTML[i : i+next]
			}
			b.WriteString(html.UnescapeString(chunk))
			if next < 0 {
				break
			}
			i += next
			continue
		}

		end := strings.IndexByte(rawHTML[i:], '>')
		if end < 0 {
			return "", false
		}
		tag := rawHTML[i+1 : i+end]
		i += end + 1
		name, closing, _ := parseTag(tag)
		if name == "" {
			continue
		}

		switch name {
		case "br":
			b.WriteByte('\n')
		case "p", "div", "section", "article", "blockquote":
			if closing {
				b.WriteString("\n\n")
			} else if name == "blockquote" {
				b.WriteString("> ")
			}
		case "h1", "h2", "h3", "h4", "h5", "h6":
			if closing {
				b.WriteString("\n\n")
			} else {
				b.WriteString("\n\n")
				b.WriteString(strings.Repeat("#", int(name[1]-'0')))
				b.WriteByte(' ')
			}
		case "li":
			if closing {
				b.WriteByte('\n')
			} else {
				b.WriteString("- ")
			}
		case "ul", "ol":
			if closing {
				b.WriteByte('\n')
			} else {
				b.WriteByte('\n')
			}
		case "strong", "b":
			b.WriteString("**")
		case "em", "i":
			b.WriteByte('*')
		case "code":
			b.WriteByte('`')
		case "pre":
			if closing {
				b.WriteString("\n```\n\n")
			} else {
				b.WriteString("\n```\n")
			}
		case "a":
			if closing {
				b.WriteString("](")
				b.WriteString(href)
				b.WriteByte(')')
				href = ""
			} else {
				href = tagAttr(tag, "href")
				b.WriteByte('[')
			}
		case "img":
			if closing {
				continue
			}
			alt := tagAttr(tag, "alt")
			src := tagAttr(tag, "src")
			if src != "" {
				b.WriteString("![")
				b.WriteString(alt)
				b.WriteString("](")
				b.WriteString(src)
				b.WriteByte(')')
			}
		}
	}
	return collapseMarkdown(b.String()), true
}

func parseTag(tag string) (name string, closing bool, selfClosing bool) {
	tag = strings.TrimSpace(tag)
	if tag == "" || strings.HasPrefix(tag, "!") {
		return "", false, false
	}
	if strings.HasPrefix(tag, "/") {
		closing = true
		tag = strings.TrimSpace(tag[1:])
	}
	if strings.HasSuffix(tag, "/") {
		selfClosing = true
		tag = strings.TrimSpace(strings.TrimSuffix(tag, "/"))
	}
	fields := strings.Fields(tag)
	if len(fields) == 0 {
		return "", closing, selfClosing
	}
	return strings.ToLower(fields[0]), closing, selfClosing
}

func tagAttr(tag, key string) string {
	lower := strings.ToLower(tag)
	needle := key + "="
	idx := strings.Index(lower, needle)
	if idx < 0 {
		return ""
	}
	rest := strings.TrimSpace(tag[idx+len(needle):])
	if rest == "" {
		return ""
	}
	quote := rest[0]
	if quote == '"' || quote == '\'' {
		end := strings.IndexByte(rest[1:], quote)
		if end < 0 {
			return html.UnescapeString(rest[1:])
		}
		return html.UnescapeString(rest[1 : 1+end])
	}
	end := strings.IndexFunc(rest, unicode.IsSpace)
	if end < 0 {
		return html.UnescapeString(rest)
	}
	return html.UnescapeString(rest[:end])
}

func collapseMarkdown(text string) string {
	lines := strings.Split(text, "\n")
	out := make([]string, 0, len(lines))
	blank := 0
	for _, line := range lines {
		trimmed := strings.TrimRightFunc(line, unicode.IsSpace)
		if strings.TrimSpace(trimmed) == "" {
			blank++
			if blank <= 1 && len(out) > 0 {
				out = append(out, "")
			}
			continue
		}
		blank = 0
		out = append(out, trimmed)
	}
	return strings.Join(out, "\n")
}

func collapseSpace(text string) string {
	return strings.Join(strings.Fields(text), " ")
}
