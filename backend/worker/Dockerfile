FROM golang:1.27-alpine

RUN apk add --no-cache git build-base \
  && go install github.com/air-verse/air@latest

WORKDIR /app

COPY go.mod ./
RUN go mod download

COPY . .

CMD ["air", "-c", ".air.toml"]
