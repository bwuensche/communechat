# React 19 Patterns & Best Practices

Idiomatic patterns, project structure, TypeScript conventions, testing strategies, and common
anti-patterns for React 19 development.

## Table of Contents

1. [Project Structure](#project-structure)
2. [Component Patterns](#component-patterns)
3. [TypeScript Patterns](#typescript-patterns)
4. [Error Handling](#error-handling)
5. [Data Fetching Decision Matrix](#data-fetching-decision-matrix)
6. [Performance Patterns](#performance-patterns)
7. [Testing Strategies](#testing-strategies)
8. [Common Anti-Patterns](#common-anti-patterns)
9. [Ecosystem Compatibility](#ecosystem-compatibility)

---

## Project Structure

### Framework-Based (Next.js App Router)

```
src/
├── app/                    # Routes (Server Components by default)
│   ├── layout.tsx          # Root layout (Server Component)
│   ├── page.tsx            # Home page (Server Component)
│   ├── actions.ts          # Server Actions ('use server')
│   ├── products/
│   │   ├── page.tsx        # Product list (Server Component)
│   │   └── [id]/
│   │       └── page.tsx    # Product detail (Server Component)
│   └── error.tsx           # Error boundary (Client Component)
├── components/
│   ├── ui/                 # Shared UI primitives (Button, Input, etc.)
│   │   ├── button.tsx      # 'use client' — interactive
│   │   └── card.tsx        # No directive — works in both contexts
│   ├── forms/              # Form components ('use client')
│   │   └── search-form.tsx
│   └── layout/             # Layout components (mostly Server)
│       ├── header.tsx
│       └── sidebar.tsx
├── lib/                    # Utilities, DB clients, validators
│   ├── db.ts               # Database client (server-only)
│   ├── auth.ts             # Auth helpers (server-only)
│   └── utils.ts            # Shared utilities
└── types/                  # TypeScript type definitions
    └── index.ts
```

### Vite SPA (Client-Only)

```
src/
├── components/             # All Client Components (no directives needed)
│   ├── ui/
│   ├── forms/
│   └── layout/
├── hooks/                  # Custom hooks
├── lib/                    # Utilities
├── routes/                 # Route components
├── App.tsx
└── main.tsx
```

---

## Component Patterns

### Pattern: Server Component with Interactive Island

The most common pattern in React 19 — a Server Component renders data with a small Client
Component "island" for interactivity:

```tsx
// Server Component — fetches data, renders markup
async function ProductCard({ id }: { id: string }) {
  const product = await getProduct(id);

  return (
    <div className="product-card">
      <img src={product.image} alt={product.name} />
      <h2>{product.name}</h2>
      <p>{product.description}</p>
      <span className="price">${product.price}</span>

      {/* Interactive island */}
      <AddToCartButton productId={id} price={product.price} />
    </div>
  );
}
```

```tsx
"use client";

function AddToCartButton({
  productId,
  price,
}: {
  productId: string;
  price: number;
}) {
  const [state, action, isPending] = useActionState(
    async (prev: { added: boolean }, formData: FormData) => {
      await addToCart(productId);
      return { added: true };
    },
    { added: false },
  );

  if (state.added) return <p>Added to cart!</p>;

  return (
    <form action={action}>
      <button type="submit" disabled={isPending}>
        {isPending ? "Adding..." : `Add to Cart — $${price}`}
      </button>
    </form>
  );
}
```

### Pattern: Form with Full Action Lifecycle

```tsx
"use client";

import { useActionState, useOptimistic } from "react";
import { useFormStatus } from "react-dom";
import { submitFeedback } from "@/app/actions";

type FeedbackState = {
  messages: Array<{ id: string; text: string; sending?: boolean }>;
  error: string | null;
};

function FeedbackForm() {
  const [state, formAction] = useActionState(
    async (prev: FeedbackState, formData: FormData) => {
      const text = formData.get("message") as string;
      try {
        await submitFeedback(text);
        return {
          messages: [...prev.messages, { id: crypto.randomUUID(), text }],
          error: null,
        };
      } catch {
        return { ...prev, error: "Failed to send feedback" };
      }
    },
    { messages: [], error: null },
  );

  const [optimisticMessages, addOptimistic] = useOptimistic(
    state.messages,
    (current, newMsg: { id: string; text: string }) => [
      ...current,
      { ...newMsg, sending: true },
    ],
  );

  return (
    <div>
      <ul>
        {optimisticMessages.map((msg) => (
          <li key={msg.id} style={{ opacity: msg.sending ? 0.5 : 1 }}>
            {msg.text}
          </li>
        ))}
      </ul>

      <form
        action={(formData) => {
          addOptimistic({
            id: crypto.randomUUID(),
            text: formData.get("message") as string,
          });
          formAction(formData);
        }}
      >
        <input name="message" required />
        <SubmitButton />
      </form>

      {state.error && <p className="error">{state.error}</p>}
    </div>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      {pending ? "Sending..." : "Send Feedback"}
    </button>
  );
}
```

### Pattern: Conditional Context with use()

```tsx
import { use, createContext } from "react";

const AdminContext = createContext<AdminData | null>(null);
const UserContext = createContext<UserData | null>(null);

function DashboardHeader({ role }: { role: "admin" | "user" }) {
  if (role === "admin") {
    const admin = use(AdminContext);
    return <h1>Admin Dashboard — {admin?.name}</h1>;
  }

  const user = use(UserContext);
  return <h1>Dashboard — {user?.name}</h1>;
}
```

### Pattern: Activity-Based Tab Preservation

```tsx
"use client";

import { useState, Activity } from "react";

function SettingsPanel() {
  const [activeTab, setActiveTab] = useState("general");

  return (
    <div>
      <nav>
        {["general", "security", "notifications"].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            data-active={activeTab === tab}
          >
            {tab}
          </button>
        ))}
      </nav>

      <Activity mode={activeTab === "general" ? "visible" : "hidden"}>
        <GeneralSettings />
      </Activity>
      <Activity mode={activeTab === "security" ? "visible" : "hidden"}>
        <SecuritySettings />
      </Activity>
      <Activity mode={activeTab === "notifications" ? "visible" : "hidden"}>
        <NotificationSettings />
      </Activity>
    </div>
  );
}
```

---

## TypeScript Patterns

### Component Props with Ref

```tsx
type InputProps = React.ComponentProps<"input"> & {
  label: string;
  error?: string;
  ref?: React.Ref<HTMLInputElement>;
};

function FormInput({ label, error, ref, ...inputProps }: InputProps) {
  return (
    <label>
      {label}
      <input ref={ref} {...inputProps} />
      {error && <span className="error">{error}</span>}
    </label>
  );
}
```

### Server Action Types

```tsx
// Typed Server Action
type CreatePostAction = (
  prevState: { error: string | null; success: boolean },
  formData: FormData,
) => Promise<{ error: string | null; success: boolean }>;

const createPost: CreatePostAction = async (prev, formData) => {
  // ...
};
```

### Async Server Component Props

```tsx
// Server Components can be async — no special typing needed
async function UserPage({ params }: { params: { id: string } }) {
  const user = await fetchUser(params.id);
  return <UserProfile user={user} />;
}
```

### Strict useRef

```tsx
// React 19 requires an initial argument
const divRef = useRef<HTMLDivElement>(null);
const valueRef = useRef<number>(0);

// For refs that start undefined (rare)
const optionalRef = useRef<SomeType>(undefined);
```

---

## Error Handling

### Error Boundaries (Client Components)

Error Boundaries must be Client Components (they use class component lifecycle):

```tsx
"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode; fallback?: ReactNode };
type State = { hasError: boolean; error: Error | null };

class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Log to error reporting service
    reportError(error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? <DefaultErrorUI error={this.state.error} />;
    }
    return this.props.children;
  }
}
```

### createRoot Error Callbacks (React 19)

```tsx
const root = createRoot(document.getElementById("root")!, {
  onCaughtError: (error, errorInfo) => {
    // Errors caught by Error Boundaries (no longer re-thrown to window.onerror)
    console.error("Caught:", error, errorInfo.componentStack);
  },
  onUncaughtError: (error, errorInfo) => {
    // Errors not caught by any Error Boundary
    console.error("Uncaught:", error, errorInfo.componentStack);
  },
  onRecoverableError: (error, errorInfo) => {
    // Hydration mismatches, recoverable rendering errors
    console.error("Recoverable:", error, errorInfo.componentStack);
  },
});
```

### Error Handling in Actions

Errors thrown in Actions propagate to the nearest Error Boundary:

```tsx
const [state, action] = useActionState(async (prev, formData: FormData) => {
  // Option 1: Return error state (recommended for user-facing validation)
  if (!isValid(formData)) {
    return { ...prev, error: "Invalid input" };
  }

  // Option 2: Throw (triggers Error Boundary — for unexpected errors)
  const result = await fetch("/api/save", { method: "POST", body: formData });
  if (!result.ok) throw new Error("Server error");

  return { ...prev, error: null, success: true };
}, initialState);
```

---

## Data Fetching Decision Matrix

| Scenario                                | Pattern                                            | Where           |
| --------------------------------------- | -------------------------------------------------- | --------------- |
| Static data (blog posts, CMS content)   | Async Server Component                             | Server          |
| Dynamic data (user-specific, real-time) | Async Server Component + streaming                 | Server          |
| User interaction triggers fetch         | Server Action + `useActionState`                   | Client → Server |
| Client-side polling / real-time         | `useEffect` + WebSocket / SWR / TanStack Query     | Client          |
| Dependent fetches (A then B)            | `await` in sequence or nested Suspense             | Server          |
| Independent parallel fetches            | `Promise.all` in Server Component                  | Server          |
| Infinite scroll / pagination            | Client-side with `use()` + Suspense                | Client          |
| Form submission + mutation              | Server Action + `useActionState` + `useOptimistic` | Client → Server |

---

## Performance Patterns

### 1. Push Interactivity Down

Keep Client Components as small and leaf-level as possible:

```tsx
// GOOD: Only the button is a Client Component
async function ProductPage() {
  const product = await getProduct();
  return (
    <div>
      <h1>{product.name}</h1> {/* Server-rendered, no JS */}
      <p>{product.desc}</p> {/* Server-rendered, no JS */}
      <BuyButton id={product.id} /> {/* Small Client Component */}
    </div>
  );
}
```

### 2. Use Suspense for Streaming

Don't wait for all data — stream independent sections:

```tsx
async function Page() {
  return (
    <>
      <Header /> {/* Renders immediately */}
      <Suspense fallback={<Skeleton />}>
        <SlowDataSection /> {/* Streams in when ready */}
      </Suspense>
    </>
  );
}
```

### 3. Preload Resources Early

```tsx
import { preload, preconnect } from "react-dom";

function App() {
  preconnect("https://api.example.com");
  preload("/fonts/inter.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  return <Router />;
}
```

### 4. Use Activity for Pre-rendering

```tsx
<Activity mode={likelyNextRoute === "/dashboard" ? "hidden" : "visible"}>
  <Dashboard />
</Activity>
```

---

## Testing Strategies

### Server Components

Server Components are plain async functions — test them like any other function:

```tsx
import { render, screen } from "@testing-library/react";

// For testing, you may need to resolve the async component
test("ProductCard renders product info", async () => {
  const component = await ProductCard({ id: "123" });
  render(component);
  expect(screen.getByText("Product Name")).toBeInTheDocument();
});
```

### Client Components with Actions

```tsx
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

test("form submits and shows success", async () => {
  render(<CreateAccountForm />);

  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "test@example.com" },
  });
  fireEvent.click(screen.getByRole("button", { name: /create/i }));

  await waitFor(() => {
    expect(screen.getByText(/account created/i)).toBeInTheDocument();
  });
});
```

### Testing Library

- Use `@testing-library/react` (not `react-test-renderer` — deprecated)
- Import `act` from `'react'` (not `'react-dom/test-utils'`)

---

## Common Anti-Patterns

### ❌ Creating Promises Inside Components That Call use()

```tsx
// BAD — new promise on every render, infinite loop
function UserProfile({ userId }: { userId: string }) {
  const user = use(fetchUser(userId)); // Creates new promise each render!
  return <h1>{user.name}</h1>;
}

// GOOD — promise created in parent or cached
function App() {
  const userPromise = useMemo(() => fetchUser(userId), [userId]);
  return (
    <Suspense fallback={<Loading />}>
      <UserProfile userPromise={userPromise} />
    </Suspense>
  );
}
```

### ❌ Using 'use client' on Everything

```tsx
// BAD — makes the entire app a Client Component
"use client"; // on the root layout

// GOOD — only mark interactive components
// Leave data-fetching and layout as Server Components
```

### ❌ Passing Functions from Server to Client

```tsx
// BAD — functions aren't serializable
async function ServerComponent() {
  const handleClick = () => console.log("clicked");
  return <ClientButton onClick={handleClick} />; // ERROR
}

// GOOD — use Server Actions
async function ServerComponent() {
  async function handleClick() {
    "use server";
    await logClick();
  }
  return <ClientButton onClick={handleClick} />; // OK — Server Action
}
```

### ❌ Waterfall Data Fetching

```tsx
// BAD — sequential awaits
async function Page() {
  const user = await getUser();
  const posts = await getPosts(); // Waits for getUser to finish
  const comments = await getComments(); // Waits for getPosts to finish
}

// GOOD — parallel fetching
async function Page() {
  const [user, posts, comments] = await Promise.all([
    getUser(),
    getPosts(),
    getComments(),
  ]);
}
```

### ❌ Removing useMemo/useCallback Before Enabling the Compiler

Don't strip manual memoization "to prepare" for the compiler. The compiler works alongside
manual memoization. Remove it only after the compiler is stable in your project.

### ❌ Using useEffect for Data Fetching (When RSC is Available)

```tsx
// BAD (in an RSC framework) — client-side fetch with useEffect
"use client";
function Products() {
  const [products, setProducts] = useState([]);
  useEffect(() => {
    fetch("/api/products")
      .then((r) => r.json())
      .then(setProducts);
  }, []);
  return <ProductList products={products} />;
}

// GOOD — Server Component with direct data access
async function Products() {
  const products = await db.products.findMany();
  return <ProductList products={products} />;
}
```

---

## Ecosystem Compatibility

### Libraries Known to Work Well with React 19

- TanStack Query (v5+) — client-side caching, works alongside RSC
- React Hook Form — form validation, compatible with Actions
- Zod — schema validation, works in Server Actions
- Tailwind CSS — no React dependency
- shadcn/ui — updated for React 19
- Framer Motion (v11+) — animation, Client Components
- Zustand (v5+) — client state management

### Libraries with Known Issues

- **Formik** — batched state update issues. Workaround: wrap `resetForm()` in `flushSync()`
- **react-helmet** — replaced by native document metadata. Remove it.
- **react-test-renderer** — deprecated. Use `@testing-library/react`.
- Libraries that access `__SECRET_INTERNALS` — must be updated for React 19

### State Management in React 19

With Server Components and Actions, many apps need less client state management:

- **Server data** → Server Components (direct fetch, no client state needed)
- **Mutations** → Server Actions + `useActionState`
- **Optimistic updates** → `useOptimistic`
- **URL state** → Router (search params)
- **Form state** → Actions + `useFormStatus`
- **Remaining client state** → `useState`, `useReducer`, or Zustand for complex cross-component state
