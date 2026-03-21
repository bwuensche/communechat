# React 19 Hooks & APIs Reference

Complete API reference for all new hooks and APIs introduced in React 19.0–19.2.

## Table of Contents

1. [Actions and Async Transitions](#actions-and-async-transitions)
2. [useActionState](#useactionstate)
3. [useFormStatus](#useformstatus)
4. [useOptimistic](#useoptimistic)
5. [use() API](#use-api)
6. [useEffectEvent (19.2)](#useeffectevent)
7. [useDeferredValue initialValue](#usedeferredvalue-initialvalue)
8. [Existing Hooks Changes](#existing-hooks-changes)

---

## Actions and Async Transitions

Actions are the React 19 replacement for manual async state management. An "Action" is any async
function used inside a transition.

### Core Pattern: Async startTransition

In React 19, `startTransition` accepts async functions. While the async function runs,
`isPending` is true. State updates inside the async function are batched.

```tsx
import { useState, useTransition } from "react";

function UpdateProfile() {
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleSave = () => {
    startTransition(async () => {
      const result = await saveProfile({ name });
      // This update is batched — no flicker
      setName(result.name);
    });
  };

  return (
    <div>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <button onClick={handleSave} disabled={isPending}>
        {isPending ? "Saving..." : "Save"}
      </button>
    </div>
  );
}
```

### Form Actions

`<form>`, `<input>`, and `<button>` accept functions for `action` and `formAction` props.
React handles submission, wrapping it in a transition automatically:

```tsx
function SignupForm() {
  async function signup(formData: FormData) {
    "use server"; // marks this as a Server Action (if in RSC context)
    const email = formData.get("email") as string;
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

Key behaviors of form Actions:

- Uncontrolled form fields auto-reset after a successful action
- For manual reset of controlled forms, call `requestFormReset(formElement)`
- The action receives `FormData` as its argument
- Actions integrate with `useActionState`, `useFormStatus`, and `useOptimistic`
- Errors thrown inside actions can be caught by Error Boundaries

---

## useActionState

Manages the full lifecycle of an async action: previous state, dispatch, and pending flag.
This is the primary hook for form submissions in React 19.

### Signature

```ts
function useActionState<State, Payload>(
  action: (previousState: State, payload: Payload) => State | Promise<State>,
  initialState: State,
  permalink?: string,
): [state: State, dispatch: (payload: Payload) => void, isPending: boolean];
```

### Parameters

| Parameter      | Description                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `action`       | Async or sync reducer. Receives previous state + payload (typically `FormData`). Returns next state. |
| `initialState` | State value on first render.                                                                         |
| `permalink`    | Optional URL for progressive enhancement — forms work before JS loads (SSR).                         |

### Return Values

| Value       | Description                                                                               |
| ----------- | ----------------------------------------------------------------------------------------- |
| `state`     | Current state. Equals `initialState` on first render, then the return value of `action`.  |
| `dispatch`  | Stable function to trigger the action. When used as form `action`, payload is `FormData`. |
| `isPending` | `true` while any dispatched action is in flight.                                          |

### Complete Example: Form with Validation and Error Handling

```tsx
import { useActionState } from "react";

type FormState = {
  error: string | null;
  success: boolean;
};

async function createUser(
  prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = formData.get("email") as string;

  if (!email.includes("@")) {
    return { error: "Invalid email address", success: false };
  }

  try {
    await fetch("/api/users", {
      method: "POST",
      body: JSON.stringify({ email }),
      headers: { "Content-Type": "application/json" },
    });
    return { error: null, success: true };
  } catch {
    return { error: "Failed to create account", success: false };
  }
}

function CreateAccountForm() {
  const [state, formAction, isPending] = useActionState(createUser, {
    error: null,
    success: false,
  });

  return (
    <form action={formAction}>
      <label>
        Email
        <input name="email" type="email" required disabled={isPending} />
      </label>

      <button type="submit" disabled={isPending}>
        {isPending ? "Creating..." : "Create Account"}
      </button>

      {state.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      {state.success && <p className="success">Account created!</p>}
    </form>
  );
}
```

### Usage Outside of Forms

`useActionState` works with any async action, not just forms. Call `dispatch` manually:

```tsx
function LikeButton({ postId }: { postId: string }) {
  const [state, dispatch, isPending] = useActionState(
    async (prev: { count: number }) => {
      const result = await toggleLike(postId);
      return { count: result.likeCount };
    },
    { count: 0 },
  );

  return (
    <button onClick={() => dispatch(null)} disabled={isPending}>
      {isPending ? "..." : `♥ ${state.count}`}
    </button>
  );
}
```

### Important: useActionState vs useFormState

`useFormState` was the original name during the React 19 RC. It was renamed to `useActionState`
before the stable release. If you see `useFormState` in older docs/tutorials, it's the same hook.
Import from `'react'`, not `'react-dom'`.

---

## useFormStatus

Reads the status of the closest parent `<form>` that uses an Action. Must be called from a
component that is a **child** of a `<form>`.

### Signature

```ts
function useFormStatus(): {
  pending: boolean;
  data: FormData | null;
  method: "get" | "post" | null;
  action: ((formData: FormData) => void) | null;
};
```

### Usage Pattern: Reusable Submit Button

```tsx
import { useFormStatus } from "react-dom";

function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus();

  return (
    <button type="submit" disabled={pending}>
      {pending ? "Submitting..." : children}
    </button>
  );
}

// Usage — SubmitButton MUST be inside a <form>
function ContactForm() {
  return (
    <form action={submitContact}>
      <input name="message" />
      <SubmitButton>Send Message</SubmitButton>
    </form>
  );
}
```

### Gotchas

- `useFormStatus` is imported from `'react-dom'`, not `'react'`
- It reads the status of the **parent** form — it does not work if called from the same
  component that renders the `<form>`
- If multiple forms exist on the page, each `useFormStatus` instance reads only its own parent form

---

## useOptimistic

Shows a temporary "optimistic" state while an async action is in flight, then reverts to the
real state when the action completes or errors.

### Signature

```ts
function useOptimistic<State, Action>(
  currentState: State,
  updateFn: (currentState: State, optimisticAction: Action) => State,
): [optimisticState: State, addOptimistic: (action: Action) => void];
```

### Parameters

| Parameter      | Description                                                                   |
| -------------- | ----------------------------------------------------------------------------- |
| `currentState` | The "real" state. Optimistic state reverts to this when no action is pending. |
| `updateFn`     | Pure function that merges the current state with the optimistic action.       |

### Complete Example: Optimistic Todo List

```tsx
import { useOptimistic, useActionState } from "react";

type Todo = { id: string; text: string; sending?: boolean };

function TodoList({ todos }: { todos: Todo[] }) {
  const [optimisticTodos, addOptimisticTodo] = useOptimistic(
    todos,
    (current, newTodo: Todo) => [...current, { ...newTodo, sending: true }],
  );

  const [, formAction] = useActionState(
    async (_prev: null, formData: FormData) => {
      const text = formData.get("todo") as string;
      const tempId = crypto.randomUUID();

      // Show optimistic update immediately
      addOptimisticTodo({ id: tempId, text });

      // Actual server call
      await saveTodo(text);
      return null;
    },
    null,
  );

  return (
    <>
      <form action={formAction}>
        <input name="todo" placeholder="Add todo" required />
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

### How It Works

1. `addOptimisticTodo` calls `updateFn` immediately, producing a new optimistic state
2. The optimistic state is shown to the user while the action runs
3. When the action resolves (success or error), the optimistic state reverts to `currentState`
4. If the server call succeeds and the parent re-renders with updated `todos`, the UI
   seamlessly transitions from optimistic → real state

---

## use() API

A new API to read a resource (Promise or Context) during render. Unlike hooks, `use` can be
called **conditionally** and **inside loops**.

### Reading a Promise (Suspense Integration)

```tsx
import { use, Suspense } from "react";

function UserProfile({ userPromise }: { userPromise: Promise<User> }) {
  // Suspends until the promise resolves
  const user = use(userPromise);
  return <h1>{user.name}</h1>;
}

function App() {
  // Promise must be created OUTSIDE the component that calls use()
  const userPromise = fetchUser(userId);

  return (
    <Suspense fallback={<p>Loading...</p>}>
      <UserProfile userPromise={userPromise} />
    </Suspense>
  );
}
```

**Critical rule**: Do NOT create the promise inside the component that calls `use()`. This
causes infinite re-renders because each render creates a new promise. The promise must come from
a parent, a cache, a framework, or a module-level variable.

### Reading Context Conditionally

```tsx
import { use } from "react";

function Greeting({ isLoggedIn }: { isLoggedIn: boolean }) {
  if (isLoggedIn) {
    // This is valid! use() can be called conditionally
    const user = use(UserContext);
    return <p>Welcome, {user.name}</p>;
  }
  return <p>Please log in</p>;
}
```

### use() vs useContext

| Feature                          | `useContext(ctx)` | `use(ctx)` |
| -------------------------------- | ----------------- | ---------- |
| Call in conditionals             | No                | Yes        |
| Call in loops                    | No                | Yes        |
| Read Promises                    | No                | Yes        |
| Requires Suspense (for Promises) | N/A               | Yes        |

`use(Context)` is now the preferred way to read context in new code.

---

## useEffectEvent

_Added in React 19.2_

Creates a function that always reads the latest props/state but is **not** a dependency of
`useEffect`. This solves the classic stale-closure problem where effects re-fire unnecessarily
because a value they read (but don't logically depend on) changes.

### Signature

```ts
function useEffectEvent<T extends (...args: any[]) => any>(fn: T): T;
```

### The Problem It Solves

```tsx
// BEFORE: theme causes effect to re-run and reconnect
function ChatRoom({ roomId, theme }: { roomId: string; theme: string }) {
  useEffect(() => {
    const conn = createConnection(roomId);
    conn.on("connected", () => {
      showNotification(`Connected to ${roomId}`, theme); // reads theme
    });
    conn.connect();
    return () => conn.disconnect();
  }, [roomId, theme]); // theme is a dependency — reconnects on theme change!
}
```

```tsx
// AFTER: useEffectEvent extracts the non-reactive logic
import { useEffect, useEffectEvent } from "react";

function ChatRoom({ roomId, theme }: { roomId: string; theme: string }) {
  const onConnected = useEffectEvent(() => {
    // Always reads the LATEST theme, but doesn't cause effect to re-run
    showNotification(`Connected to ${roomId}`, theme);
  });

  useEffect(() => {
    const conn = createConnection(roomId);
    conn.on("connected", onConnected);
    conn.connect();
    return () => conn.disconnect();
  }, [roomId]); // Only reconnects when roomId changes
}
```

### Rules

- `useEffectEvent` functions are **not reactive** — they always see the latest values
- Do NOT add `useEffectEvent` callbacks to the effect dependency array
- Only call `useEffectEvent` callbacks from inside effects or other event handlers
- Do NOT pass them as props to child components (they are not stable references)

---

## useDeferredValue initialValue

`useDeferredValue` now accepts an `initialValue` option (added in React 19.0):

```tsx
const deferredQuery = useDeferredValue(query, { initialValue: "" });
```

On the initial render, `deferredQuery` is `''`. React then schedules a background re-render with
the actual `query` value. This prevents flashes of stale content on first render and is useful
for search inputs with expensive result rendering.

### Example

```tsx
function SearchResults({ query }: { query: string }) {
  const deferredQuery = useDeferredValue(query, { initialValue: "" });
  const isStale = deferredQuery !== query;

  return (
    <div style={{ opacity: isStale ? 0.7 : 1 }}>
      <ExpensiveResultsList query={deferredQuery} />
    </div>
  );
}
```

---

## Existing Hooks Changes

### useRef Requires an Initial Argument

```tsx
// React 18 — worked but now errors in TypeScript
const ref = useRef<HTMLDivElement>();

// React 19 — must provide initial value
const ref = useRef<HTMLDivElement>(null);
```

### useRef is Always Mutable

`RefObject<T>` is now mutable. The `readonly` distinction between `RefObject` and
`MutableRefObject` is removed. `ref.current` can always be reassigned.

### useId Prefix Changes

- React 19.0: `:r:` prefix
- React 19.1: `«r»` prefix
- React 19.2: `_r_` prefix (supports `view-transition-name` and XML 1.0)

Do not hardcode or test against `useId` values — they are implementation details.
