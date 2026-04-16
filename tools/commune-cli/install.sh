#!/usr/bin/env sh
# commune-cli installer
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/bwuensche/communechat/main/tools/commune-cli/install.sh | sh
#   COMMUNE_CLI_VERSION=commune-cli-v0.1.0 sh install.sh    # pin a specific version
#   PREFIX=/opt/commune sh install.sh                        # install to /opt/commune/bin
#
# Private-repo usage:
#   export GITHUB_TOKEN="$(gh auth token)"     # or a PAT with repo:read
#   export COMMUNE_CLI_GITHUB_REPO=owner/repo  # if forking
#   curl -fsSL …/install.sh | sh
#
# Behavior:
#   - Detects platform via `uname -sm`, maps to the matching release asset.
#   - Downloads binary + .sha256 sidecar from the GitHub Release.
#   - Verifies the checksum (fails hard on mismatch).
#   - Installs to $PREFIX/bin/commune-cli with 0755 perms.
#   - If GITHUB_TOKEN is set, its value is forwarded as a Bearer header so
#     the installer works against private repos.
#   - No self-update is baked into the installed binary — re-run this
#     script to upgrade. (DESIGN §7 non-goal.)
#
# Failure modes exit non-zero with a diagnostic line on stderr.

set -eu

# ---------------------------------------------------------------------------
# Configuration — edit these when the repo/tap moves.
# ---------------------------------------------------------------------------

GITHUB_REPO="${COMMUNE_CLI_GITHUB_REPO:-bwuensche/communechat}"
INSTALL_PREFIX="${PREFIX:-$HOME/.local}"
INSTALL_BIN="$INSTALL_PREFIX/bin"
TARGET_NAME="commune-cli"

# Forward GITHUB_TOKEN (if set) as a Bearer header for private repos.
if [ -n "${GITHUB_TOKEN:-}" ]; then
  AUTH_HEADER="Authorization: Bearer $GITHUB_TOKEN"
else
  AUTH_HEADER=""
fi

# ---------------------------------------------------------------------------
# Platform detection
# ---------------------------------------------------------------------------

detect_target() {
  uname_s="$(uname -s)"
  uname_m="$(uname -m)"
  case "$uname_s" in
    Darwin)
      case "$uname_m" in
        arm64) echo "darwin-arm64" ;;
        x86_64) echo "darwin-x64" ;;
        *) echo "unsupported-darwin-$uname_m" ;;
      esac
      ;;
    Linux)
      case "$uname_m" in
        x86_64) echo "linux-x64" ;;
        aarch64|arm64) echo "linux-arm64" ;;
        *) echo "unsupported-linux-$uname_m" ;;
      esac
      ;;
    *)
      echo "unsupported-os-$uname_s"
      ;;
  esac
}

die() {
  printf 'install.sh: %s\n' "$*" >&2
  exit 1
}

command -v curl >/dev/null 2>&1 || die "curl is required"
command -v shasum >/dev/null 2>&1 || command -v sha256sum >/dev/null 2>&1 || die "shasum or sha256sum is required"

# gh_curl — curl with GITHUB_TOKEN forwarded when set. For asset downloads
# from github.com/.../releases/download/ the header is dropped by curl on
# the 302 redirect to S3 (the pre-signed URL does not need auth), so the
# same helper works for both API and binary fetches.
gh_curl() {
  if [ -n "$AUTH_HEADER" ]; then
    curl -fsSL -H "$AUTH_HEADER" "$@"
  else
    curl -fsSL "$@"
  fi
}

# ---------------------------------------------------------------------------
# Resolve version
# ---------------------------------------------------------------------------

resolve_version() {
  if [ -n "${COMMUNE_CLI_VERSION:-}" ]; then
    printf '%s' "$COMMUNE_CLI_VERSION"
    return
  fi
  # Latest release tag via the GitHub API. Redirect-follow so we work
  # whether or not the user has `jq`.
  api_url="https://api.github.com/repos/$GITHUB_REPO/releases/latest"
  tag="$(gh_curl "$api_url" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1 || true)"
  if [ -z "$tag" ]; then
    die "Could not resolve latest commune-cli release from $api_url. Set COMMUNE_CLI_VERSION=vX.Y.Z to pin. (Private repo? Set GITHUB_TOKEN.)"
  fi
  printf '%s' "$tag"
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

main() {
  target="$(detect_target)"
  case "$target" in
    unsupported-*) die "Unsupported platform: $target" ;;
  esac

  version="$(resolve_version)"
  asset="commune-cli-$target"
  download_base="https://github.com/$GITHUB_REPO/releases/download/$version"
  binary_url="$download_base/$asset"
  sha_url="$binary_url.sha256"

  printf 'install.sh: installing commune-cli %s (%s)\n' "$version" "$target" >&2
  printf 'install.sh: source: %s\n' "$binary_url" >&2

  tmpdir="$(mktemp -d 2>/dev/null || mktemp -d -t commune-cli)"
  # shellcheck disable=SC2064
  trap "rm -rf '$tmpdir'" EXIT INT TERM

  binary_path="$tmpdir/$asset"
  sha_path="$tmpdir/$asset.sha256"

  gh_curl -o "$binary_path" "$binary_url" || die "Failed to download binary from $binary_url"
  gh_curl -o "$sha_path" "$sha_url" || die "Failed to download checksum from $sha_url"

  # Verify checksum
  expected="$(cut -d' ' -f1 <"$sha_path")"
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$binary_path" | cut -d' ' -f1)"
  else
    actual="$(shasum -a 256 "$binary_path" | cut -d' ' -f1)"
  fi
  if [ "$expected" != "$actual" ]; then
    die "Checksum mismatch: expected $expected, got $actual"
  fi

  mkdir -p "$INSTALL_BIN"
  install_path="$INSTALL_BIN/$TARGET_NAME"
  mv "$binary_path" "$install_path"
  chmod 0755 "$install_path"

  printf 'install.sh: installed %s\n' "$install_path" >&2

  case ":$PATH:" in
    *":$INSTALL_BIN:"*)
      ;;
    *)
      printf 'install.sh: note: %s is not on PATH. Add it to your shell rc, or run: export PATH="%s:$PATH"\n' "$INSTALL_BIN" "$INSTALL_BIN" >&2
      ;;
  esac

  printf 'install.sh: next — run `%s doctor` to verify the install.\n' "$TARGET_NAME" >&2
}

main "$@"
