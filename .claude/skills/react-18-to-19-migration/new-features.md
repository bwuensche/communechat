# React 19 New Features Reference

This file covers every new API and feature in React 19 with signatures, examples, TypeScript types,
and before/after migration patterns. Read the relevant section when adopting each feature in Phase 3.

## Table of Contents

1. [Ref as Prop (forwardRef removal)](#ref-as-prop)
2. [Context Provider Shorthand](#context-provider-shorthand)
3. [Actions and Form Integration](#actions)
4. [useActionState](#useactionstate)
5. [useFormStatus](#useformstatus)
6. [useOptimistic](#useoptimistic)
7. [use() API](#use-api)
8. [Document Metadata](#document-metadata)
9. [Resource Preloading APIs](#resource-preloading)
10. [useDeferredValue initialValue](#usedeferredvalue-initialvalue)
11. [Custom Elements Support](#custom-elements)
12. [React 19.1+ Features](#react-191-features)
13. [React 19.2+ Features](#react-192-features)

---

## Ref as Prop

In React 19, `ref` is passed as a regular prop to function components. `forwardRef` is no longer
needed and will be deprecated in a future release.

### Before (React 18)

```tsx
import React, { forwardRef, useRef } from "react";

const CustomInput = forwardRef<HTMLInputElement, { placeholder: string }>(
  ({ placeholder }, ref) => {
    return <input placeholder={placeholder} ref={ref} />;
  },
);

// Usage
function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  return <CustomInput ref={inputRef} placeholder="Type here" />;
}
```

### After (React 19)

```tsx
import { useRef } from "react";

type CustomInputProps = {
  placeholder: string;
  ref?: React.Ref<HTMLInputElement>;
};

function CustomInput({ placeholder, ref }: CustomInputProps) {
  return <input placeholder={placeholder} ref={ref} />;
}

// Usage — identical
function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  return <CustomInput ref={inputRef} placeholder="Type here" />;
}
```

### Migration Steps

1. Run the codemod: `npx codemod react/19/remove-forward-ref --target ./src`
2. Manually verify components that use `useImperativeHandle` — they still work, but destructure
   `ref` from props instead of receiving it as a second argument.
3. Class components are unaffected — `ref` still references the component instance.

### With `useImperativeHandle`

```tsx
// BEFORE
const FancyInput = forwardRef<FancyInputHandle, Props>((props, ref) => {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));
  return <input ref={inputRef} />;
});

// AFTER
function FancyInput({
  ref,
  ...props
}: Props & { ref?: React.Ref<FancyInputHandle> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }));
  return <input ref={inputRef} />;
}
```

### Ref Cleanup Functions

React 19 supports returning a cleanup function from ref callbacks:

```tsx
<div
  ref={(node) => {
    // Setup: called when element mounts
    const observer = new IntersectionObserver(callback);
    if (node) observer.observe(node);

    // Cleanup: called when element unmounts
    return () => observer.disconnect();
  }}
/>
```

---

## Context Provider Shorthand

In React 19, you can render `<Context>` directly as a provider instead of `<Context.Provider>`.

### Before

```tsx
const ThemeContext = createContext("light");

function App() {
  return (
    <ThemeContext.Provider value="dark">
      <Page />
    </ThemeContext.Provider>
  );
}
```

### After

```tsx
const ThemeContext = createContext("light");

function App() {
  return (
    <ThemeContext value="dark">
      <Page />
    </ThemeContext>
  );
}
```

`<Context.Provider>` still works but will be deprecated in a future release.

---

## Actions

React 19 introduces Actions — async functions that work with transitions to handle pending states,
errors, optimistic updates, and form submissions automatically.

### Core Concept: Async Transitions

```tsx
import { useTransition } from "react";

function UpdateName() {
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleSubmit = () => {
    startTransition(async () => {
      const result = await updateNameOnServer(name);
      // State updates after await are batched
      setName(result.name);
    });
  };

  return (
    <div>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <button onClick={handleSubmit} disabled={isPending}>
        {isPending ? "Updating..." : "Update"}
      </button>
    </div>
  );
}
```

### Form Actions

`<form>`, `<input>`, and `<button>` elements now accept functions for their `action` and
`formAction` props. React handles submission automatically:

```tsx
function SignupForm() {
  async function signup(formData: FormData) {
    const email = formData.get("email");
    await createAccount(email);
  }

  return (
    <form action={signup}>
      <input name="email" type="email" required />
      <button type="submit">Sign Up</button>
    </form>
  );
}
```

Key behaviors:

- The form is automatically reset after a successful action (for uncontrolled components)
- Use `requestFormReset()` for manual reset of controlled forms
- Actions integrate with `useActionState`, `useFormStatus`, and `useOptimistic`

### Before/After: Form Submission Pattern

```tsx
// BEFORE (React 18) — manual state management
function ContactForm() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsPending(true);
    setError(null);
    try {
      const formData = new FormData(e.target as HTMLFormElement);
      await submitContact(formData);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <input name="message" />
      <button disabled={isPending}>{isPending ? "Sending..." : "Send"}</button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

// AFTER (React 19) — using Actions + useActionState
function ContactForm() {
  const [state, formAction, isPending] = useActionState(
    async (prevState, formData: FormData) => {
      try {
        await submitContact(formData);
        return { success: true, error: null };
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    { success: false, error: null },
  );

  return (
    <form action={formAction}>
      <input name="message" />
      <button disabled={isPending}>{isPending ? "Sending..." : "Send"}</button>
      {state.error && <p className="error">{state.error}</p>}
      {state.success && <p className="success">Sent!</p>}
    </form>
  );
}
```

---

## useActionState

Manages the state lifecycle of an async action. Returns the current state, a dispatch function,
and a pending flag.

### Signature

```ts
const [state, dispatchAction, isPending] = useActionState(
  reducerAction: (previousState: T, payload: P) => T | Promise<T>,
  initialState: T,
  permalink?: string  // optional, for progressive enhancement with SSR
): [T, (payload: P) => void, boolean];
```

### Parameters

- `reducerAction` — An async (or sync) function. Receives the previous state and a payload
  (typically `FormData` when used with form actions). Returns the next state.
- `initialState` — The state value on first render.
- `permalink` — Optional URL for progressive enhancement (forms work before JS loads).

### Return Values

- `state` — Current state. Matches `initialState` on first render, then the return value of
  `reducerAction` after each dispatch.
- `dispatchAction` — Stable function to trigger the action. When used as a form `action`, the
  payload is `FormData`. Can also be called manually with `startTransition`.
- `isPending` — Boolean, true while any dispatched action is in flight.

### Example: Form with Error Handling

```tsx
import { useActionState } from "react";

async function createUser(prevState: State, formData: FormData) {
  const email = formData.get("email") as string;
  const res = await fetch("/api/users", {
    method: "POST",
    body: JSON.stringify({ email }),
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) return { error: "Failed to create user", email: null };
  const data = await res.json();
  return { error: null, email: data.email };
}

function SignUpForm() {
  const [state, action, isPending] = useActionState(createUser, {
    error: null,
    email: null,
  });

  return (
    <form action={action}>
      <input name="email" type="email" placeholder="Enter email" required />
      <button type="submit" disabled={isPending}>
        {isPending ? "Signing Up…" : "Sign Up"}
      </button>
      {state.error && <p className="error">{state.error}</p>}
      {state.email && <p>Welcome, {state.email}!</p>}
    </form>
  );
}
```

### Example: Non-Form Usage with startTransition

```tsx
import { useActionState, startTransition } from "react";

function Counter() {
  const [count, dispatch, isPending] = useActionState(
    async (prev: number, action: { type: "INC" | "DEC" }) => {
      await updateCountOnServer(action.type === "INC" ? prev + 1 : prev - 1);
      return action.type === "INC" ? prev + 1 : prev - 1;
    },
    0,
  );

  return (
    <div>
      <p>Count: {count}</p>
      <button onClick={() => startTransition(() => dispatch({ type: "DEC" }))}>
        -
      </button>
      <button onClick={() => startTransition(() => dispatch({ type: "INC" }))}>
        +
      </button>
      {isPending && <span>Saving...</span>}
    </div>
  );
}
```

### Gotchas

- Multiple dispatches are queued and executed sequentially — each call to `reducerAction`
  receives the result of the previous call.
- `dispatchAction` has a stable identity (safe to omit from dependency arrays).
- For complex state, use a switch statement on the payload (just like `useReducer`).

---

## useFormStatus

Provides the status of the nearest parent `<form>` — useful for building reusable submit buttons,
loading indicators, etc. without prop drilling.

### Signature

```ts
import { useFormStatus } from "react-dom";

const { pending, data, method, action } = useFormStatus();
```

### Return Values

- `pending` — `boolean`. True while the form is submitting.
- `data` — `FormData | null`. The data being submitted.
- `method` — `string`. The HTTP method (`'get'` or `'post'`).
- `action` — The function passed to the form's `action` prop.

### Key Rule

`useFormStatus` must be called from a component **rendered inside a `<form>`**. It reads the
status of the nearest parent form. If called outside a form, `pending` is always `false`.

### Example: Reusable Submit Button

```tsx
import { useFormStatus } from "react-dom";

function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending}>
      {pending ? "Submitting…" : children}
    </button>
  );
}

// Used in any form — automatically reflects submission state
function MyForm() {
  return (
    <form action={someAction}>
      <input name="name" />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}
```

---

## useOptimistic

Allows you to show a temporary state update immediately while an async operation completes in
the background. If the operation fails, the optimistic state is automatically reverted.

### Signature

```ts
const [optimisticState, addOptimistic] = useOptimistic(
  state: T,
  updateFn?: (currentState: T, optimisticValue: V) => T
): [T, (optimisticValue: V) => void];
```

### Parameters

- `state` — The real, source-of-truth state value.
- `updateFn` — A pure function that takes the current state and the optimistic value, and
  returns the new optimistic state to display.

### Return Values

- `optimisticState` — The state to render. Equals `state` when no action is pending, or the
  result of `updateFn` while an action is in flight.
- `addOptimistic` — Call this to trigger an optimistic update.

### Example: Optimistic Todo List

```tsx
import { useOptimistic, useActionState } from "react";

type Todo = { id: string; text: string; sending?: boolean };

function TodoList({ todos }: { todos: Todo[] }) {
  const [optimisticTodos, addOptimisticTodo] = useOptimistic(
    todos,
    (currentTodos, newTodo: Todo) => [
      ...currentTodos,
      { ...newTodo, sending: true },
    ],
  );

  const [, formAction] = useActionState(
    async (prevState: null, formData: FormData) => {
      const text = formData.get("todo") as string;
      const tempId = crypto.randomUUID();
      addOptimisticTodo({ id: tempId, text });
      await saveTodoOnServer(text);
      return null;
    },
    null,
  );

  return (
    <>
      <form action={formAction}>
        <input name="todo" placeholder="Add todo" />
        <button type="submit">Add</button>
      </form>
      <ul>
        {optimisticTodos.map((todo) => (
          <li key={todo.id} style={{ opacity: todo.sending ? 0.5 : 1 }}>
            {todo.text}
          </li>
        ))}
      </ul>
    </>
  );
}
```

---

## use() API

A new API to read the value of a resource (Promise or Context) during render. Unlike hooks,
`use` can be called conditionally and inside loops.

### Reading a Promise

```tsx
import { use, Suspense } from "react";

function UserProfile({ userPromise }: { userPromise: Promise<User> }) {
  const user = use(userPromise);
  return <h1>{user.name}</h1>;
}

// Must be wrapped in Suspense
function App() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <UserProfile userPromise={fetchUser()} />
    </Suspense>
  );
}
```

**Important**: The promise must come from a Suspense-compatible source (a framework, a cache, or
lifted above the component). Do not create promises inside the component that calls `use()` —
this will cause infinite re-renders.

### Reading Context Conditionally

```tsx
import { use } from "react";

function UserGreeting({ isLoggedIn }: { isLoggedIn: boolean }) {
  if (isLoggedIn) {
    const user = use(UserContext); // Can be called conditionally!
    return <p>Welcome, {user.name}</p>;
  }
  return <p>Please log in</p>;
}
```

### Before/After: Data Fetching Pattern

```tsx
// BEFORE (React 18) — useEffect + useState
function UserProfile({ userId }: { userId: string }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchUser(userId).then((data) => {
      setUser(data);
      setLoading(false);
    });
  }, [userId]);

  if (loading) return <p>Loading...</p>;
  return <h1>{user?.name}</h1>;
}

// AFTER (React 19) — use() + Suspense
// The promise must be created outside the component (e.g., in a parent or cache)
function UserProfile({ userPromise }: { userPromise: Promise<User> }) {
  const user = use(userPromise);
  return <h1>{user.name}</h1>;
}

function App() {
  const userPromise = useMemo(() => fetchUser(userId), [userId]);
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <UserProfile userPromise={userPromise} />
    </Suspense>
  );
}
```

---

## Document Metadata

In React 19, you can render `<title>`, `<meta>`, and `<link>` tags anywhere in your component
tree, and React will hoist them to the document `<head>`.

```tsx
function BlogPost({ post }: { post: Post }) {
  return (
    <article>
      <title>{post.title}</title>
      <meta name="description" content={post.excerpt} />
      <meta property="og:title" content={post.title} />
      <link rel="canonical" href={`https://example.com/posts/${post.slug}`} />

      <h1>{post.title}</h1>
      <p>{post.content}</p>
    </article>
  );
}
```

### Migrating from react-helmet / react-helmet-async

```tsx
// BEFORE (react-helmet)
import { Helmet } from "react-helmet";
function Page() {
  return (
    <>
      <Helmet>
        <title>My Page</title>
        <meta name="description" content="My page description" />
      </Helmet>
      <div>Content</div>
    </>
  );
}

// AFTER (React 19 native)
function Page() {
  return (
    <>
      <title>My Page</title>
      <meta name="description" content="My page description" />
      <div>Content</div>
    </>
  );
}
```

You can remove `react-helmet` / `react-helmet-async` as a dependency after migration.

---

## Resource Preloading

React 19 ships APIs to optimize resource loading at the module level:

```tsx
import { prefetchDNS, preconnect, preload, preinit } from "react-dom";

// DNS prefetch
prefetchDNS("https://api.example.com");

// Preconnect (DNS + TCP + TLS)
preconnect("https://api.example.com");

// Preload a resource
preload("https://example.com/font.woff2", {
  as: "font",
  type: "font/woff2",
  crossOrigin: "anonymous",
});

// Pre-initialize (load + execute)
preinit("https://example.com/script.js", { as: "script" });
```

These can be called from components, effects, or event handlers. They emit the appropriate
`<link rel="preload">`, `<link rel="preconnect">`, etc. into the document head.

### Use Case: Font Preloading

```tsx
function App() {
  preload("/fonts/inter.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  return <div>...</div>;
}
```

---

## useDeferredValue initialValue

`useDeferredValue` now accepts an `initialValue` option:

```tsx
const deferredQuery = useDeferredValue(query, { initialValue: "" });
```

On the initial render, `deferredQuery` equals `''` (the initial value). React then schedules a
background re-render with the actual `query` value. This is useful for avoiding flashes of stale
content on first render.

---

## Custom Elements

React 19 fully supports Web Components / Custom Elements, passing all tests on
Custom Elements Everywhere. Properties are now set correctly:

- **SSR**: primitive props are rendered as attributes; non-primitive (object, function) are omitted.
- **Client**: props matching a property on the Custom Element instance are set as properties;
  otherwise as attributes.

---

## React 19.1+ Features

Released June 2025:

- `useId` prefix changed from `:r:` to `«r»`
- Various bug fixes and performance improvements
- Improved support for View Transitions

---

## React 19.2+ Features

Released October 2025:

### `<Activity>` Component

A new component for pre-rendering and preserving state of hidden UI:

```tsx
import { Activity } from "react";

function App({ currentTab }) {
  return (
    <>
      <Activity mode={currentTab === "home" ? "visible" : "hidden"}>
        <HomeTab />
      </Activity>
      <Activity mode={currentTab === "profile" ? "visible" : "hidden"}>
        <ProfileTab />
      </Activity>
    </>
  );
}
```

- `hidden` mode: hides children, unmounts effects, defers updates
- `visible` mode: shows children, mounts effects, processes updates normally
- Preserves state (form inputs, scroll positions) when switching between modes

### `useEffectEvent`

Creates a callback that always reads the latest props/state but is not a dependency of the
hosting `useEffect`:

```tsx
import { useEffect, useEffectEvent } from "react";

function ChatRoom({ roomId, theme }) {
  const onConnected = useEffectEvent(() => {
    showNotification(`Connected to ${roomId}`, theme);
  });

  useEffect(() => {
    const connection = createConnection(roomId);
    connection.on("connected", onConnected);
    connection.connect();
    return () => connection.disconnect();
  }, [roomId]); // theme is NOT a dependency thanks to useEffectEvent
}
```

### Partial Pre-rendering

Server-side feature for pre-rendering static shells and resuming with dynamic content later.

### Performance Tracks in DevTools

New Chrome DevTools tracks for React scheduler priority, render timing, and update scheduling.

### `useId` Prefix Change

Changed from `«r»` (19.1) to `_r_` to support `view-transition-name` and XML 1.0 naming.
