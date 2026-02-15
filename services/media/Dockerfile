FROM rust:1.83-slim-bookworm AS builder
WORKDIR /app

# Install build dependencies
RUN apt-get update && apt-get install -y pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Copy Cargo files and source
COPY services/media/Cargo.toml services/media/Cargo.lock ./
COPY services/media/src ./src

# Build release binary
RUN cargo build --release

# Runtime stage
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && groupadd -r commune && useradd -r -g commune commune
COPY --from=builder /app/target/release/commune-media /usr/local/bin/commune-media
USER commune
EXPOSE 3002
CMD ["commune-media"]
