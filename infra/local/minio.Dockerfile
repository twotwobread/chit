# Local development only: upstream no longer distributes the community images.
# Build the official pinned releases; no application files or secrets enter the context.
FROM golang:1.27.4-alpine AS build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local

FROM build AS minio-build
RUN go install github.com/minio/minio@RELEASE.2025-10-15T17-29-55Z

FROM build AS mc-build
RUN go install github.com/minio/mc@RELEASE.2025-08-13T08-35-41Z

FROM alpine:3.23 AS minio
COPY --from=minio-build /go/bin/minio /usr/local/bin/minio
ENTRYPOINT ["minio"]

FROM alpine:3.23 AS mc
COPY --from=mc-build /go/bin/mc /usr/local/bin/mc
ENTRYPOINT ["mc"]
