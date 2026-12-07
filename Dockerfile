FROM node:22-alpine AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-alpine AS server
WORKDIR /build
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/*.go ./
RUN CGO_ENABLED=0 go build -trimpath -o /duel-server .

FROM alpine:3
WORKDIR /app
COPY --from=server /duel-server ./
COPY --from=frontend /build/dist ./dist
RUN mkdir -p /data
ENV PORT=8090
EXPOSE 8090
CMD ["sh", "-c", "exec /app/duel-server -addr 0.0.0.0:${PORT} -web /app/dist -db /data/duels.db"]
