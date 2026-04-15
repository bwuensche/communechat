// Single source of truth for the CLI version string.
// Bump alongside `tools/commune-cli/package.json`. The schema dump embeds
// this, and `commune-cli --version` reads it.

export const CLI_VERSION = "0.1.0";
