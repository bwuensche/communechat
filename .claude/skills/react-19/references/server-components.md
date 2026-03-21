# React Server Components & Server Actions Reference

Architecture guide for React Server Components (RSC), Server Actions, directives, data fetching,
and the server/client boundary in React 19.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Server Components](#server-components)
3. [Client Components](#client-components)
4. [Directives: 'use client' and 'use server'](#directives)
5. [Server Actions](#server-actions)
6. [Composition Rules](#composition-rules)
7. [Data Fetching Patterns](#data-fetching-patterns)
8. [Serialization Boundary](#serialization-boundary)
9. [Suspense and Streaming](#suspense-and-streaming)
10. [Partial Pre-rendering (19.2)](#partial-pre-rendering)
11. [cacheSignal (19.2)](#cachesignal)
12. [Framework Integration](#framework-integration)

---

## Architecture Overview

React Server Components introduce a split-architecture model:

```
┌─────────────────────────────────────────┐
│              Server                      │
│  ┌───────────────────────────────────┐  │
│  │    Server Components              │  │
│  │    - Async functions OK           │  │
│  │    - Direct DB / FS access        │  │
│  │    - Zero JS sent to client       │  │
│  │    - No state, no effects         │  │
│  │    - Can import Client Components │  │
│  └───────────────────────────────────┘  │
│                  │                       │
│          Renders RSC payload             │
│                  ▼                       │
├─────────────────────────────────────────┤
│              Client                      │
│  ┌───────────────────────────────────┐  │
│  │    Client Components              │  │
│  │    - useState, useEffect, etc.    │  │
│  │    - Event handlers               │  │
│  │    - Browser APIs                 │  │
│  │    - Receives Server Component    │  │
│  │      output as rendered JSX       │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

The key insight: Server Components render to a serializable format (RSC payload) that is streamed
to the client. The client stitches together the Server Component output with hydrated Client
Components.

---

## Server Components

Server Components are the **default** in React 19. Any component without `'use client'` is a
Server Component (when using a framework that supports RSC).

### What Server Components Can Do

- Be `async` functions that `await` data
- Directly access databases, filesystems, and server-only APIs
- Import and use server-only packages (e.g., `pg`, `fs`, `prisma`)
- Import and render Client Components
- Pass serializable props to Client Components

### What Server Components Cannot Do

- Use `useState`, `useEffect`, `useRef`, or any client-side hook
- Use browser APIs (`window`, `document`, `localStorage`)
- Handle user events (`onClick`, `onChange`, etc.)
- Use `createContext` (but can render `<Context>` providers with static values)

### Async Server Components

```tsx
// This is a Server Component — no directive needed
async function ProductPage({ id }: { id: string }) {
  const product = await db.products.findUnique({ where: { id } });
  const reviews = await db.reviews.findMany({ where: { productId: id } });

  return (
    <article>
      <title>{product.name}</title>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
      <AddToCartButton productId={id} /> {/* Client Component */}
      <ReviewList reviews={reviews} />
    </article>
  );
}
```

### Build-Time Server Components

Server Components can also run at build time (static site generation):

```tsx
// Runs at build time — reads from filesystem
async function BlogPost({ slug }: { slug: string }) {
  const content = await fs.readFile(`./posts/${slug}.md`, "utf-8");
  const html = markdownToHtml(content);
  return <article dangerouslySetInnerHTML={{ __html: html }} />;
}
```

---

## Client Components

Components that need interactivity must be marked with `'use client'` at the top of their file.

```tsx
"use client";

import { useState } from "react";

export function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount((c) => c + 1)}>Count: {count}</button>;
}
```

### Key Points

- `'use client'` marks the **boundary** — everything imported by this file also becomes part
  of the client bundle
- Client Components can render other Client Components
- Client Components **cannot** import Server Components
- Client Components **can** accept Server Components as `children` or props (passed as pre-rendered JSX)

---

## Directives

### `'use client'`

Placed at the top of a file to mark all exports as Client Components.

```tsx
"use client";
// Everything exported from this file is a Client Component
```

**Common misunderstanding**: `'use client'` does NOT mean the component only runs on the client.
Client Components are still server-side rendered (SSR) for the initial HTML. The directive means
the component is included in the client JavaScript bundle and can hydrate with interactivity.

### `'use server'`

Placed at the top of a file or inside an async function to mark it as a Server Action.

```tsx
// Option 1: File-level — all exports are Server Actions
"use server";

export async function createPost(formData: FormData) {
  const title = formData.get("title") as string;
  await db.posts.create({ data: { title } });
}
```

```tsx
// Option 2: Inline in a Server Component
async function MyForm() {
  async function handleSubmit(formData: FormData) {
    "use server";
    await db.save(formData);
  }

  return <form action={handleSubmit}>...</form>;
}
```

**There is no `'use server'` directive for Server Components.** Components are Server Components
by default. The `'use server'` directive is only for Server Actions (functions callable from
the client).

---

## Server Actions

Server Actions are async functions that run on the server but can be called from Client
Components. They're the React 19 replacement for many API routes.

### Creating Server Actions

```tsx
// app/actions.ts
"use server";

import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";

export async function createTodo(formData: FormData) {
  const text = formData.get("text") as string;

  await db.todos.create({ data: { text, completed: false } });

  // Revalidate the page data (framework-specific)
  revalidatePath("/todos");
}

export async function toggleTodo(id: string) {
  const todo = await db.todos.findUnique({ where: { id } });
  await db.todos.update({
    where: { id },
    data: { completed: !todo.completed },
  });
  revalidatePath("/todos");
}
```

### Using Server Actions in Client Components

```tsx
"use client";

import { useActionState } from "react";
import { createTodo } from "@/app/actions";

export function AddTodoForm() {
  const [state, formAction, isPending] = useActionState(
    async (prev: { error: string | null }, formData: FormData) => {
      try {
        await createTodo(formData);
        return { error: null };
      } catch {
        return { error: "Failed to create todo" };
      }
    },
    { error: null },
  );

  return (
    <form action={formAction}>
      <input name="text" required disabled={isPending} />
      <button type="submit" disabled={isPending}>
        {isPending ? "Adding..." : "Add"}
      </button>
      {state.error && <p className="error">{state.error}</p>}
    </form>
  );
}
```

### Server Actions Outside Forms

Server Actions work with any event handler, not just forms:

```tsx
"use client";

import { toggleTodo } from "@/app/actions";
import { startTransition } from "react";

function TodoItem({ todo }: { todo: Todo }) {
  return (
    <li>
      <input
        type="checkbox"
        checked={todo.completed}
        onChange={() => {
          startTransition(() => toggleTodo(todo.id));
        }}
      />
      {todo.text}
    </li>
  );
}
```

### Security Considerations

- Server Actions are exposed as POST endpoints — treat their inputs as untrusted
- Always validate and sanitize inputs inside Server Actions
- Use authentication checks at the start of every Server Action
- Never pass sensitive data (secrets, tokens) from client to server via Server Actions

---

## Composition Rules

Understanding what can import/render what is critical:

| From ↓ / Can import → | Server Component | Client Component | Server Action                        |
| --------------------- | ---------------- | ---------------- | ------------------------------------ |
| **Server Component**  | ✅               | ✅               | ✅ (can define inline)               |
| **Client Component**  | ❌ Cannot import | ✅               | ✅ (import from `'use server'` file) |

### The Children Pattern

Client Components can't import Server Components, but they CAN receive them as `children`:

```tsx
// Server Component
function Dashboard() {
  return (
    <Sidebar>
      {" "}
      {/* Client Component */}
      <UserProfile /> {/* Server Component, passed as children */}
    </Sidebar>
  );
}
```

```tsx
"use client";

function Sidebar({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <aside className={isOpen ? "open" : "closed"}>
      <button onClick={() => setIsOpen(!isOpen)}>Toggle</button>
      {children} {/* Server Component output rendered here */}
    </aside>
  );
}
```

This works because the Server Component is pre-rendered on the server and its output (serialized
JSX) is passed as a prop to the Client Component.

---

## Data Fetching Patterns

### Pattern 1: Direct Fetch in Server Components (Recommended)

```tsx
async function ProductList() {
  const products = await db.products.findMany();
  return (
    <ul>
      {products.map((p) => (
        <li key={p.id}>{p.name}</li>
      ))}
    </ul>
  );
}
```

### Pattern 2: Parallel Data Fetching

```tsx
async function Dashboard() {
  // Fire all requests in parallel
  const [user, orders, analytics] = await Promise.all([
    fetchUser(),
    fetchOrders(),
    fetchAnalytics(),
  ]);

  return (
    <>
      <UserCard user={user} />
      <OrderList orders={orders} />
      <AnalyticsChart data={analytics} />
    </>
  );
}
```

### Pattern 3: Streaming with Suspense

```tsx
function Dashboard() {
  return (
    <div>
      <h1>Dashboard</h1>
      {/* Shows immediately */}
      <QuickStats />

      {/* Streams in when ready */}
      <Suspense fallback={<OrdersSkeleton />}>
        <SlowOrdersList />
      </Suspense>

      <Suspense fallback={<AnalyticsSkeleton />}>
        <HeavyAnalytics />
      </Suspense>
    </div>
  );
}
```

### Anti-Pattern: Waterfall Fetching

```tsx
// BAD — sequential fetches, each waits for the previous
async function Dashboard() {
  const user = await fetchUser(); // 200ms
  const orders = await fetchOrders(user.id); // 300ms (waits for user)
  const analytics = await fetchAnalytics(); // 400ms (waits for orders)
  // Total: 900ms
}

// GOOD — parallel where possible, Suspense for independent data
async function Dashboard() {
  const user = await fetchUser();
  // orders depends on user, but analytics doesn't
  const [orders, analytics] = await Promise.all([
    fetchOrders(user.id),
    fetchAnalytics(),
  ]);
  // Total: ~600ms
}
```

---

## Serialization Boundary

Data passed from Server Components to Client Components must be serializable. Supported types:

| Type                                                          | Supported |
| ------------------------------------------------------------- | --------- |
| Primitives (string, number, boolean, null, undefined, bigint) | ✅        |
| Arrays and plain objects (of serializable values)             | ✅        |
| Date                                                          | ✅        |
| FormData                                                      | ✅        |
| Map, Set                                                      | ✅        |
| TypedArrays, ArrayBuffer                                      | ✅        |
| Promises (for `use()`)                                        | ✅        |
| JSX elements (rendered Server Components)                     | ✅        |
| Server Actions (functions with `'use server'`)                | ✅        |

**NOT serializable** (cannot be passed as props to Client Components):

- Functions (unless they're Server Actions)
- Classes / class instances
- Symbols
- DOM nodes
- Event handlers

---

## Suspense and Streaming

React 19 uses `<Suspense>` as the universal boundary for async operations:

- Server Components that `await` trigger Suspense boundaries
- The `use()` API triggers Suspense for Promises
- Streaming SSR sends the shell immediately, then streams in suspended content as it resolves

```tsx
// Layout renders immediately; nested Suspenses stream in as data arrives
function Page() {
  return (
    <Layout>
      <Suspense fallback={<HeaderSkeleton />}>
        <Header />
      </Suspense>
      <main>
        <Suspense fallback={<ContentSkeleton />}>
          <MainContent />
        </Suspense>
        <Suspense fallback={<SidebarSkeleton />}>
          <Sidebar />
        </Suspense>
      </main>
    </Layout>
  );
}
```

### React 19.2: Batched Suspense Boundary Reveals

In 19.2, multiple Suspense boundaries that resolve around the same time are batched and revealed
together. This creates smoother visual transitions and is especially noticeable with
`<ViewTransition>` animations.

---

## Partial Pre-rendering

_Added in React 19.2 (react-dom/server)_

Pre-render a static shell, serve it from a CDN, then resume with dynamic content:

```tsx
import { prerender, resume } from "react-dom/server";

// Step 1: Pre-render at build time
const controller = new AbortController();
const { prelude, postponed } = await prerender(<App />, {
  signal: controller.signal,
  // ...options
});

// Step 2: Serve the prelude shell immediately (from CDN)
// Step 3: Resume on the server at request time
const stream = await resume(<App />, postponed);
```

This combines the speed of static sites with the dynamism of server rendering.

---

## cacheSignal

_Added in React 19.2 (RSC only)_

`cacheSignal()` provides a way to know when the `cache()` lifetime is over, enabling cleanup
of resources like database connections:

```tsx
import { cache } from "react";
import { cacheSignal } from "react";

const getDB = cache(async () => {
  const signal = cacheSignal();
  const connection = await createConnection();

  signal.addEventListener("abort", () => {
    connection.close();
  });

  return connection;
});
```

---

## Framework Integration

### Next.js 15+ (App Router)

- Server Components are the default in the `app/` directory
- `'use client'` marks interactive boundaries
- Server Actions work via `'use server'` files
- Built-in streaming and Suspense support
- `revalidatePath()` and `revalidateTag()` for cache invalidation

### Remix / React Router 7+

- Transitioning to RSC support
- `loader` / `action` pattern aligns with Server Actions
- Streaming support via `defer()`

### Vite SPA (Client-Only)

If you're building a pure SPA without a server framework:

- All components are Client Components by default
- Server Components are not available (no server to run them)
- Server Actions are not available
- All other React 19 features work (hooks, Actions, Compiler, Activity, etc.)
- Consider adding a framework if you need RSC benefits
