package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"linkbook/api/internal/link"
	"linkbook/api/internal/urlnormalize"
)

// Caps link JSON so oversized URL strings cannot be buffered into memory.
const maxLinkBodyBytes = 4096

type createLinkRequest struct {
	URL *string `json:"url"`
}

// createLinkHandler saves POST /api/links for the authenticated owner.
//
// @Summary		Create link
// @Description	Сохраняет URL в списке текущего пользователя. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. URL нормализуется: невалидный адрес дает 400 invalid_url и карточку не создает. Повтор того же нормализованного URL дает 409 link_already_saved, дубликата нет. В ответе 409 есть id существующей карточки, чтобы список мог подсветить ее, если она на текущей странице. В карточке возвращается нормализованный URL без трекинг-меток вроде utm_* и ysclid. Успех сразу возвращает карточку в статусе processing, список не ждет фоновой обработки. Заголовок появляется позже, когда worker запишет ready. Тело запроса не больше 4096 байт.
// @Tags			Links
// @ID				createLink
// @Accept			json
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			body	body		CreateLinkRequest	true	"Link payload"
// @Success		201		{object}	LinkCard
// @Failure		400		{object}	ErrorBody	"invalid_body or invalid_url"
// @Failure		401		{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403		{object}	ErrorBody	"csrf_rejected"
// @Failure		409		{object}	LinkAlreadySavedBody	"link_already_saved"
// @Failure		413		{object}	ErrorBody	"invalid_body (body too large)"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/links [post]
func createLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		r.Body = http.MaxBytesReader(w, r.Body, maxLinkBodyBytes)

		var req createLinkRequest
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

		if req.URL == nil {
			writeError(w, http.StatusBadRequest, "invalid_url", "url is required")
			return
		}

		created, err := svc.Create(userID, *req.URL)
		if err != nil {
			switch {
			case errors.Is(err, link.ErrInvalidURL):
				writeError(w, http.StatusBadRequest, "invalid_url", "url is invalid")
			case errors.Is(err, link.ErrAlreadySaved):
				existingID := ""
				var already *link.AlreadySavedError
				if errors.As(err, &already) {
					existingID = already.ExistingID
				}
				writeLinkAlreadySaved(w, existingID)
			default:
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
			return
		}

		writeJSON(w, http.StatusCreated, linkCardFromModel(created))
	}
}

// listLinksHandler serves GET /api/links for the authenticated owner.
//
// @Summary		List links
// @Description	Возвращает страницу карточек текущего пользователя, новые сверху. Размер страницы фиксирован: 10. Порядок created_at DESC, id DESC. Query page начинается с 1; без параметра отдается первая страница. Query status принимает ready, error или processing; без параметра отдаются все статусы. Query unread=1 оставляет только карточки без момента прочтения и сочетается со статусом "все" или ready; сочетание с error или processing дает 400 invalid_unread. Иное значение unread тоже дает 400 invalid_unread. Страница режет уже отфильтрованный набор, total считается после текущего фильтра. Легкий опрос обработки: status=processing и poll=1, без HTML, без фильтра непрочитанных и без нарезки страницей 10, потолок 100. Легкий опрос готовящегося саммари: summary_status=pending и poll=1, без HTML, без UI-фильтра status и unread и без нарезки страницей 10, тот же потолок 100. poll=1 без status=processing и без summary_status=pending дает 400 invalid_poll. Сочетание status=processing и summary_status=pending с poll=1 тоже дает 400 invalid_poll. summary_status без poll=1 дает 400 invalid_poll. Обычный фильтр processing без poll остается страницей из 10. Карточка списка без HTML статьи. В карточке есть дата сохранения created_at в RFC3339; относительную и точную дату клиент считает сам. В карточке есть счетчик просмотров view_count: сколько раз владелец открывал экран чтения. Существующие карточки стартуют с нуля. У готовой статьи есть reading_minutes: целые минуты чтения из очищенного текста. У processing и error поля reading_minutes нет. В карточке есть признак read: true если владелец отметил карточку прочитанной. Пустой момент прочтения значит read false. Прочитанная карточка из списка не пропадает, пока фильтр unread выключен. На всех статусах есть summary_status: none, pending, ready или error. summary_text есть только при ready. summary_error_code есть только при error. Старые готовые карточки без саммари отдают none. Невалидный page дает 400 invalid_page. Неизвестный status дает 400 invalid_status. Невалидный poll дает 400 invalid_poll. Страница за концом набора - пустой links и тот же total. Перед выборкой просроченная обработка переводится в error. Зависшее pending-саммари примерно через 2 минуты становится error, статус извлечения и HTML статьи не меняются. Принимает cookie или Bearer серверной сессии. В поле url - нормализованный адрес без трекинг-меток. Статус processing, ready или error. При ready в карточке есть заголовок и домен источника. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Чужие карточки в список не попадают.
// @Tags			Links
// @ID				listLinks
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			page	query		int		false	"Page number starting from 1"
// @Param			status	query		string	false	"Filter by card status"	Enums(ready, error, processing)
// @Param			unread	query		string	false	"Set to 1 to list unread cards; allowed with all or ready"
// @Param			summary_status	query		string	false	"Set to pending with poll=1 for a light pending-summary poll"
// @Param			poll	query		string	false	"Set to 1 with status=processing or summary_status=pending for a light poll"
// @Success		200		{object}	ListLinksResponse
// @Failure		400		{object}	ErrorBody	"invalid_page, invalid_status, invalid_unread or invalid_poll"
// @Failure		401		{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/links [get]
func listLinksHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		page, err := parseListPageQuery(r.URL.Query())
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_page", "page is invalid")
			return
		}
		status, err := parseListStatusQuery(r.URL.Query())
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_status", "status is invalid")
			return
		}
		poll, err := parseListPollQuery(r.URL.Query())
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_poll", "poll is invalid")
			return
		}
		summaryStatus, err := parseListSummaryStatusQuery(r.URL.Query())
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_poll", "poll is invalid")
			return
		}
		processingPoll := poll && status == link.StatusProcessing && summaryStatus == ""
		pendingSummaryPoll := poll && status == "" && summaryStatus == link.SummaryPending
		if poll && !processingPoll && !pendingSummaryPoll {
			writeError(w, http.StatusBadRequest, "invalid_poll", "poll is invalid")
			return
		}
		if !poll && summaryStatus != "" {
			writeError(w, http.StatusBadRequest, "invalid_poll", "poll is invalid")
			return
		}
		unread, err := parseListUnreadQuery(r.URL.Query())
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_unread", "unread is invalid")
			return
		}

		var result link.ListPage
		switch {
		case processingPoll:
			result, err = svc.ListProcessingPoll(userID)
		case pendingSummaryPoll:
			result, err = svc.ListPendingSummaryPoll(userID)
		default:
			result, err = svc.List(userID, page, status, unread)
		}
		if err != nil {
			if errors.Is(err, link.ErrInvalidPage) {
				writeError(w, http.StatusBadRequest, "invalid_page", "page is invalid")
				return
			}
			if errors.Is(err, link.ErrInvalidStatus) {
				writeError(w, http.StatusBadRequest, "invalid_status", "status is invalid")
				return
			}
			if errors.Is(err, link.ErrInvalidUnread) {
				writeError(w, http.StatusBadRequest, "invalid_unread", "unread is invalid")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}

		cards := make([]LinkCard, 0, len(result.Items))
		for i := range result.Items {
			cards = append(cards, linkCardFromModel(&result.Items[i]))
		}
		writeJSON(w, http.StatusOK, ListLinksResponse{
			Links:    cards,
			Page:     result.Page,
			PageSize: result.PageSize,
			Total:    result.Total,
		})
	}
}

// parseListPageQuery reads page from the query. A missing page is the first page.
func parseListPageQuery(query map[string][]string) (int, error) {
	values, ok := query["page"]
	if !ok {
		return 1, nil
	}
	raw := ""
	if len(values) > 0 {
		raw = values[0]
	}
	return parseListPage(raw)
}

// parseListSummaryStatusQuery reads summary_status from the query.
// Missing value is a normal list request. Only pending is accepted, and only with poll=1.
func parseListSummaryStatusQuery(query map[string][]string) (string, error) {
	values, ok := query["summary_status"]
	if !ok {
		return "", nil
	}
	raw := ""
	if len(values) > 0 {
		raw = values[0]
	}
	if raw == link.SummaryPending {
		return raw, nil
	}
	return "", link.ErrInvalidPoll
}

// parseListPollQuery reads poll from the query. Missing poll is a normal list request.
// Only poll=1 is accepted; any other present value is invalid.
func parseListPollQuery(query map[string][]string) (bool, error) {
	values, ok := query["poll"]
	if !ok {
		return false, nil
	}
	raw := ""
	if len(values) > 0 {
		raw = values[0]
	}
	if raw == "1" {
		return true, nil
	}
	return false, link.ErrInvalidPoll
}

// parseListUnreadQuery reads unread from the query. Missing unread lists read and unread cards.
// Only unread=1 is accepted; any other present value is invalid.
func parseListUnreadQuery(query map[string][]string) (bool, error) {
	values, ok := query["unread"]
	if !ok {
		return false, nil
	}
	raw := ""
	if len(values) > 0 {
		raw = values[0]
	}
	if raw == "1" {
		return true, nil
	}
	return false, link.ErrInvalidUnread
}

// parseListStatusQuery reads status from the query. A missing status lists every card.
func parseListStatusQuery(query map[string][]string) (string, error) {
	values, ok := query["status"]
	if !ok {
		return "", nil
	}
	raw := ""
	if len(values) > 0 {
		raw = values[0]
	}
	return parseListStatus(raw)
}

// parseListStatus accepts ready, error or processing. Empty and unknown values are invalid.
func parseListStatus(raw string) (string, error) {
	switch raw {
	case link.StatusReady, link.StatusError, link.StatusProcessing:
		return raw, nil
	default:
		return "", link.ErrInvalidStatus
	}
}

// parseListPage reads the list page query. Only a decimal integer >= 1 is accepted;
// empty, 0, negatives, leading zeros and junk are invalid.
func parseListPage(raw string) (int, error) {
	if raw == "" {
		return 0, link.ErrInvalidPage
	}
	for i := 0; i < len(raw); i++ {
		if raw[i] < '0' || raw[i] > '9' {
			return 0, link.ErrInvalidPage
		}
	}
	if raw[0] == '0' {
		return 0, link.ErrInvalidPage
	}
	page, err := strconv.Atoi(raw)
	if err != nil || page < 1 {
		return 0, link.ErrInvalidPage
	}
	return page, nil
}

// getLinkHandler serves GET /api/links/{id} for the authenticated owner.
//
// @Summary		Get link
// @Description	Возвращает карточку текущего пользователя по id. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. При статусе ready в ответе есть заголовок, очищенный HTML статьи и reading_minutes: целые минуты чтения из очищенного текста. При processing или error карточка возвращается со статусом и URL, без очищенного HTML для чтения и без reading_minutes. На всех статусах в карточке есть дата сохранения created_at в RFC3339; относительную и точную дату клиент считает сам. На всех статусах есть счетчик просмотров view_count. Этот GET счетчик не пишет: повторный опрос, пока статья обрабатывается, просмотры не увеличивает. На всех статусах есть признак read: true если владелец отметил карточку прочитанной. Пустой момент прочтения значит read false. Этот GET пометку не ставит. На всех статусах есть summary_status: none, pending, ready или error. summary_text есть только при ready. summary_error_code есть только при error. Этот GET генерацию не запускает. Зависшее pending-саммари примерно через 2 минуты становится error. Ошибка генерации не прячет HTML готовой статьи. Чужая или несуществующая карточка дает 404 not_found без данных владельца.
// @Tags			Links
// @ID				getLink
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path		string	true	"Link id"
// @Success		200	{object}	LinkRead
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id} [get]
func getLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		item, err := svc.Get(userID, r.PathValue("id"))
		if err != nil {
			if errors.Is(err, link.ErrNotFound) {
				writeError(w, http.StatusNotFound, "not_found", "link not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		writeJSON(w, http.StatusOK, linkReadFromModel(item))
	}
}

// viewLinkHandler serves POST /api/links/{id}/view for the authenticated owner.
//
// @Summary		Record link view
// @Description	Учитывает один заход владельца на экран чтения своей карточки в любом статусе, включая обработку и ошибку. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 200 и карточку списка с view_count, увеличенным на 1. Повторный заход снова увеличивает счетчик: это число открытий, не уникальных читателей. Polling экрана этот метод не вызывает. После "Попробовать снова" повторный POST view не нужен: retry не новый заход. Чужая или несуществующая карточка дает 404 not_found без данных владельца. Гость счетчик не меняет.
// @Tags			Links
// @ID				viewLink
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path		string	true	"Link id"
// @Success		200	{object}	LinkCard
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id}/view [post]
func viewLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		item, err := svc.RecordView(userID, r.PathValue("id"))
		if err != nil {
			if errors.Is(err, link.ErrNotFound) {
				writeError(w, http.StatusNotFound, "not_found", "link not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		writeJSON(w, http.StatusOK, linkCardFromModel(item))
	}
}

// readLinkHandler serves POST /api/links/{id}/read for the authenticated owner.
//
// @Summary		Set link read mark
// @Description	Ставит или снимает пометку "прочитано" на своей карточке. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Тело JSON: read true ставит момент прочтения, read false очищает его. Пустой момент значит "непрочитано". Открытие статьи, прокрутка и время на экране этот метод не вызывают. Успех возвращает 200 и карточку списка с признаком read. Повтор обработки пометку сохраняет. Чужая или несуществующая карточка дает 404 not_found без данных владельца. Нет поля read или битый JSON - 400 invalid_body.
// @Tags			Links
// @ID				setLinkRead
// @Accept			json
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id		path		string			true	"Link id"
// @Param			body	body		SetReadRequest	true	"Desired read mark"
// @Success		200		{object}	LinkCard
// @Failure		400		{object}	ErrorBody	"invalid_body"
// @Failure		401		{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403		{object}	ErrorBody	"csrf_rejected"
// @Failure		404		{object}	ErrorBody	"not_found"
// @Failure		500		{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id}/read [post]
func readLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		r.Body = http.MaxBytesReader(w, r.Body, maxLinkBodyBytes)

		var req struct {
			Read *bool `json:"read"`
		}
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
		if req.Read == nil {
			writeError(w, http.StatusBadRequest, "invalid_body", "read is required")
			return
		}

		item, err := svc.SetRead(userID, r.PathValue("id"), *req.Read)
		if err != nil {
			if errors.Is(err, link.ErrNotFound) {
				writeError(w, http.StatusNotFound, "not_found", "link not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		writeJSON(w, http.StatusOK, linkCardFromModel(item))
	}
}

// retryLinkHandler serves POST /api/links/{id}/retry for the authenticated owner.
//
// @Summary		Retry link processing
// @Description	Снова ставит свою карточку в обработку, если она в статусе error, в том числе после таймаута. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 200 и ту же карточку в статусе processing: новый deadline около 2 минут, пустой claimed_at, очищенные заголовок, HTML и домен. Вместе с ними очищаются текст, код и статус саммари: summary_status становится none. После нового успешного извлечения саммари снова считается автоматически. Просмотры и пометка "прочитано" при retry сохраняются. Повторный retry, пока карточка уже processing после успешного повтора, возвращает текущую карточку и не сдвигает deadline. Retry из ready или из еще не истекшей обработки без успешного retry дает 409 retry_not_allowed. Чужая или несуществующая карточка дает 404 not_found без данных владельца. Лимита попыток нет.
// @Tags			Links
// @ID				retryLink
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path		string	true	"Link id"
// @Success		200	{object}	LinkCard
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		409	{object}	ErrorBody	"retry_not_allowed"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id}/retry [post]
func retryLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		item, err := svc.Retry(userID, r.PathValue("id"))
		if err != nil {
			switch {
			case errors.Is(err, link.ErrNotFound):
				writeError(w, http.StatusNotFound, "not_found", "link not found")
			case errors.Is(err, link.ErrRetryNotAllowed):
				writeError(w, http.StatusConflict, "retry_not_allowed", "link cannot be retried")
			default:
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
			return
		}
		writeJSON(w, http.StatusOK, linkCardFromModel(item))
	}
}

// generateSummaryHandler serves POST /api/links/{id}/summary for the authenticated owner.
//
// @Summary		Generate link summary
// @Description	Ставит ручную генерацию саммари своей готовой карточки, если готового саммари еще нет. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 200 и ту же карточку со статусом саммари pending: новый deadline саммари около 2 минут, пустой summary_claimed_at, очищенные текст и код ошибки. Модель этот метод не вызывает: pending ставит API, генерацию делает worker. Без настроек генерации POST все равно ставит pending. Повторный POST, пока саммари уже pending, возвращает текущую карточку и не ставит второй job. Готовое саммари, карточка не в ready и processing дают 409 summary_not_allowed без новой генерации. Чужая или несуществующая карточка дает 404 not_found без данных владельца.
// @Tags			Links
// @ID				generateLinkSummary
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path		string	true	"Link id"
// @Success		200	{object}	LinkCard
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		409	{object}	ErrorBody	"summary_not_allowed"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id}/summary [post]
func generateSummaryHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		item, err := svc.GenerateSummary(userID, r.PathValue("id"))
		if err != nil {
			switch {
			case errors.Is(err, link.ErrNotFound):
				writeError(w, http.StatusNotFound, "not_found", "link not found")
			case errors.Is(err, link.ErrSummaryNotAllowed):
				writeError(w, http.StatusConflict, "summary_not_allowed", "summary cannot be generated")
			default:
				writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			}
			return
		}
		writeJSON(w, http.StatusOK, linkCardFromModel(item))
	}
}

// deleteLinkHandler serves DELETE /api/links/{id} for the authenticated owner.
//
// @Summary		Delete link
// @Description	Удаляет карточку текущего пользователя по id в любом статусе. Принимает cookie или Bearer серверной сессии. Без секрета отвечает 401 unauthorized, мертвый секрет - 401 session_expired. Cookie-запрос с чужого сайта дает 403 csrf_rejected. Успех возвращает 204 без тела. Чужая или несуществующая карточка дает 404 not_found без данных владельца. Корзины и отмены нет.
// @Tags			Links
// @ID				deleteLink
// @Produce		json
// @Security		BearerAuth
// @Security		CookieAuth
// @Param			id	path	string	true	"Link id"
// @Success		204	"No Content"
// @Failure		401	{object}	ErrorBody	"unauthorized or session_expired"
// @Failure		403	{object}	ErrorBody	"csrf_rejected"
// @Failure		404	{object}	ErrorBody	"not_found"
// @Failure		500	{object}	ErrorBody	"internal_error"
// @Router			/api/links/{id} [delete]
func deleteLinkHandler(svc *link.Service) func(http.ResponseWriter, *http.Request, string) {
	return func(w http.ResponseWriter, r *http.Request, userID string) {
		if err := svc.Delete(userID, r.PathValue("id")); err != nil {
			if errors.Is(err, link.ErrNotFound) {
				writeError(w, http.StatusNotFound, "not_found", "link not found")
				return
			}
			writeError(w, http.StatusInternalServerError, "internal_error", "internal server error")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func linkCardFromModel(item *link.Link) LinkCard {
	normalized := item.NormalizedURL
	if next, err := urlnormalize.NormalizeURL(item.URL); err == nil {
		normalized = next
	}
	card := LinkCard{
		ID:        item.ID,
		URL:       normalized,
		Status:    item.Status,
		Title:     item.Title,
		Domain:    item.Domain,
		CreatedAt: item.CreatedAt.UTC().Format(time.RFC3339Nano),
		ViewCount: item.ViewCount,
		Read:      item.ReadAt != nil,
	}
	if item.Status == link.StatusReady && item.ReadingMinutes > 0 {
		card.ReadingMinutes = item.ReadingMinutes
	}
	applySummaryFields(&card.SummaryStatus, &card.SummaryText, &card.SummaryErrorCode, item)
	return card
}

func linkReadFromModel(item *link.Link) LinkRead {
	card := linkCardFromModel(item)
	out := LinkRead{
		ID:        card.ID,
		URL:       card.URL,
		Status:    card.Status,
		Title:     card.Title,
		Domain:    card.Domain,
		CreatedAt: card.CreatedAt,
		ViewCount: card.ViewCount,
		Read:      card.Read,
	}
	if item.Status == link.StatusReady {
		out.ContentHTML = item.ContentHTML
		out.ReadingMinutes = card.ReadingMinutes
	}
	applySummaryFields(&out.SummaryStatus, &out.SummaryText, &out.SummaryErrorCode, item)
	return out
}

func applySummaryFields(status, text, errorCode *string, item *link.Link) {
	summaryStatus := item.SummaryStatus
	if summaryStatus == "" {
		summaryStatus = link.SummaryNone
	}
	*status = summaryStatus
	*text = ""
	*errorCode = ""
	if summaryStatus == link.SummaryReady {
		*text = item.SummaryText
	}
	if summaryStatus == link.SummaryError {
		*errorCode = item.SummaryErrorCode
	}
}
