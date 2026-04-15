// F063 hardening: type-level guard for the artifact RPC endpoints.
//
// This file contains no runtime tests — it's a TypeScript-only compilation
// check. If the hono/client RPC type chain for F063 routes regresses (e.g.
// a new `.refine()` collapses inference, or a route loses its fluent chain
// parent), `tsc --noEmit` fails on this file.
//
// Run via `pnpm --filter @commune/web typecheck`.

import type { api } from "../lib/rpc";

type Api = typeof api;

// Narrow to the artifact "id" route group so errors point at F063 changes.
type ArtifactIdRoutes = Api["api"]["v1"]["artifacts"][":id"];

// These are method types — their existence proves the chain surfaces every
// F063 route on the RPC client, removing the need for `as any` casts in
// stores/artifacts.ts.
//
// Any `$put` / `$post` / `$get` / `$delete` hidden behind a collapsed schema
// will cause a compile error here (TS2339 "does not exist on type").

// PUT /artifacts/:id
type _PutEndpoint = ArtifactIdRoutes["$put"];

// DELETE /artifacts/:id
type _DeleteEndpoint = ArtifactIdRoutes["$delete"];

// POST /artifacts/:id/lock
type _LockPostEndpoint = ArtifactIdRoutes["lock"]["$post"];

// DELETE /artifacts/:id/lock
type _LockDeleteEndpoint = ArtifactIdRoutes["lock"]["$delete"];

// GET /artifacts/:id/versions
type _VersionsListEndpoint = ArtifactIdRoutes["versions"]["$get"];

// GET /artifacts/:id/versions/:versionId
type _VersionContentEndpoint =
  ArtifactIdRoutes["versions"][":versionId"]["$get"];

// POST /artifacts/:id/versions/:versionId/restore
type _VersionRestoreEndpoint =
  ArtifactIdRoutes["versions"][":versionId"]["restore"]["$post"];

// The "never" check catches a silent fall-through where the route type
// collapses to `never` (seen when a schema refinement loses inference).
type AssertNotNever<T> = [T] extends [never] ? false : true;

type _PutOk = AssertNotNever<_PutEndpoint>;
type _DeleteOk = AssertNotNever<_DeleteEndpoint>;
type _LockPostOk = AssertNotNever<_LockPostEndpoint>;
type _LockDeleteOk = AssertNotNever<_LockDeleteEndpoint>;
type _VersionsListOk = AssertNotNever<_VersionsListEndpoint>;
type _VersionContentOk = AssertNotNever<_VersionContentEndpoint>;
type _VersionRestoreOk = AssertNotNever<_VersionRestoreEndpoint>;

// If any of the above collapsed to `never`, the corresponding assertion is
// `false`. Force a static true-check so the compiler surfaces that failure
// at the point where the regression was introduced.
const _guard: {
  put: _PutOk & true;
  del: _DeleteOk & true;
  lockPost: _LockPostOk & true;
  lockDel: _LockDeleteOk & true;
  versionsList: _VersionsListOk & true;
  versionContent: _VersionContentOk & true;
  versionRestore: _VersionRestoreOk & true;
} = {
  put: true,
  del: true,
  lockPost: true,
  lockDel: true,
  versionsList: true,
  versionContent: true,
  versionRestore: true,
};
void _guard;
