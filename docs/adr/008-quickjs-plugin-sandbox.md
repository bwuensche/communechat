# ADR-008: QuickJS Plugin Sandbox

## Status

Accepted

## Context

The plugin system (F021) requires secure code isolation to run third-party JavaScript safely. The standard approach in Node.js is `isolated-vm` which provides V8 isolates. However, Bun runtime uses JavaScriptCore (from WebKit), not V8, making `isolated-vm` incompatible.

We need a sandboxing solution that:

- Provides strong security isolation
- Works with the Bun runtime
- Allows configurable resource limits (memory, CPU time)
- Exposes a controlled API surface for plugins

## Decision

Use QuickJS WebAssembly via `@sebastianwessel/quickjs` for plugin sandboxing:

- 128 MB memory limit per isolate
- 5 second CPU time limit per handler
- No access to Node.js APIs, environment, or filesystem
- Controlled API surface via `Commune.*` bridge

## Consequences

### Positive

- Works with Bun runtime (no V8 dependency)
- Strong security isolation (WASM sandbox)
- Configurable resource limits
- Portable across JavaScript runtimes

### Negative

- Smaller ecosystem than V8 isolated-vm
- Some ES6+ features may have edge case differences
- Less community resources/examples

### Neutral

- Performance acceptable for plugin use case (not real-time games)

## Alternatives Considered

### Alternative 1: isolated-vm

- Pros: Industry standard, well-documented, V8 native
- Cons: Requires V8, incompatible with Bun
- Why rejected: Fundamental incompatibility with chosen runtime

### Alternative 2: Deno core

- Pros: Rust-based, V8 isolates, good security
- Cons: Requires replacing Bun with Deno runtime
- Why rejected: Would require major architecture change

### Alternative 3: Custom WASM sandbox

- Pros: Full control over sandbox behavior
- Cons: Significant development effort, security audit required
- Why rejected: QuickJS already provides proven solution

## References

- [F021: Plugin System](../features/f021-plugin-system.md)
- [@sebastianwessel/quickjs](https://github.com/aspect-build/aspect-cli)
