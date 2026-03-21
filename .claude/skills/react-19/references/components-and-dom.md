# React 19 Components & DOM Features Reference

New components, DOM behaviors, and rendering features in React 19.0–19.2.

## Table of Contents

1. [Activity Component (19.2)](#activity-component)
2. [ViewTransition Component (Canary → Stable)](#viewtransition-component)
3. [Ref as Prop (forwardRef Removal)](#ref-as-prop)
4. [Ref Cleanup Functions](#ref-cleanup-functions)
5. [Context Provider Shorthand](#context-provider-shorthand)
6. [Document Metadata](#document-metadata)
7. [Resource Preloading APIs](#resource-preloading-apis)
8. [Custom Elements Support](#custom-elements-support)
9. [Async Scripts](#async-scripts)
10. [Stylesheet Precedence](#stylesheet-precedence)

---

## Activity Component

_Added in React 19.2_

`<Activity>` controls the visibility and lifecycle of parts of your UI. It pre-renders hidden
content, preserves state across visibility changes, and defers updates to hidden subtrees.

### Import

```tsx
import { Activity } from "react";
```

### Props

| Prop       | Type                    | Description                                |
| ---------- | ----------------------- | ------------------------------------------ |
| `mode`     | `'visible' \| 'hidden'` | Controls visibility and lifecycle behavior |
| `children` | `ReactNode`             | The UI subtree to manage                   |

### Mode Behaviors

| Mode      | DOM          | Effects                | State Updates       | State     |
| --------- | ------------ | ---------------------- | ------------------- | --------- |
| `visible` | Shown        | Mounted and running    | Processed normally  | Preserved |
| `hidden`  | Hidden (CSS) | Unmounted / cleaned up | Deferred until idle | Preserved |

### Primary Use Cases

**Tab interfaces** — Pre-render inactive tabs, preserve form state when switching:

```tsx
import { Activity } from "react";

function TabPanel({ activeTab }: { activeTab: string }) {
  return (
    <>
      <Activity mode={activeTab === "home" ? "visible" : "hidden"}>
        <HomeTab />
      </Activity>
      <Activity mode={activeTab === "profile" ? "visible" : "hidden"}>
        <ProfileTab />
      </Activity>
      <Activity mode={activeTab === "settings" ? "visible" : "hidden"}>
        <SettingsTab />
      </Activity>
    </>
  );
}
```

**Pre-rendering** — Load data, CSS, and images in the background for likely navigations:

```tsx
function App() {
  const [route, setRoute] = useState("/home");

  return (
    <>
      <Activity mode={route === "/home" ? "visible" : "hidden"}>
        <HomePage />
      </Activity>
      {/* Pre-render the dashboard so it's instant when navigated to */}
      <Activity mode={route === "/dashboard" ? "visible" : "hidden"}>
        <Dashboard />
      </Activity>
    </>
  );
}
```

### Activity vs Conditional Rendering

```tsx
// BEFORE: conditional rendering destroys and recreates state
{
  isVisible && <ExpensiveForm />;
}

// AFTER: Activity preserves state — form inputs, scroll position, etc.
<Activity mode={isVisible ? "visible" : "hidden"}>
  <ExpensiveForm />
</Activity>;
```

### Important Notes

- When `mode="hidden"`, effects are cleaned up (unmounted). When switching back to `"visible"`,
  effects re-run. Design effects to be safe for mount/unmount cycles.
- Updates to hidden subtrees are deferred until React has nothing left to work on — they don't
  block visible content.
- Hidden content is still in the DOM (hidden via CSS) — it is not removed.

---

## ViewTransition Component

_Available in React Canary, shipping path toward stable. Experimental in 19.2._

`<ViewTransition>` wraps the browser's View Transition API, coordinating animations with React's
rendering cycle. It enables smooth, declarative animations for enters, exits, updates, and shared
element transitions.

### Import

```tsx
// Currently experimental — import path may change
import { unstable_ViewTransition as ViewTransition } from "react";
```

### Basic Usage

```tsx
import { useState, startTransition } from "react";
import { unstable_ViewTransition as ViewTransition } from "react";

function Gallery({ items }: { items: Item[] }) {
  const [selected, setSelected] = useState<Item | null>(null);

  const handleSelect = (item: Item) => {
    startTransition(() => setSelected(item));
  };

  if (selected) {
    return (
      <ViewTransition name={`item-${selected.id}`}>
        <FullView
          item={selected}
          onBack={() => {
            startTransition(() => setSelected(null));
          }}
        />
      </ViewTransition>
    );
  }

  return (
    <div className="grid">
      {items.map((item) => (
        <ViewTransition key={item.id} name={`item-${item.id}`}>
          <Thumbnail item={item} onClick={() => handleSelect(item)} />
        </ViewTransition>
      ))}
    </div>
  );
}
```

### Animation Triggers

`<ViewTransition>` activates automatically when elements inside it change during a React
transition:

| Trigger    | Description                                                        |
| ---------- | ------------------------------------------------------------------ |
| **Enter**  | ViewTransition is added to the DOM                                 |
| **Exit**   | ViewTransition is removed from the DOM                             |
| **Update** | Content inside changes (props, children)                           |
| **Share**  | Named ViewTransitions coordinate between mounting/unmounting trees |

### Shared Element Transitions

When two `<ViewTransition>` components share the same `name` prop, and one unmounts while the
other mounts in the same transition, React creates a shared element transition — the element
appears to morph from one location/size to another.

```tsx
// Thumbnail view
<ViewTransition name={`poster-${movie.id}`}>
  <img src={movie.poster} className="thumbnail" />
</ViewTransition>

// Detail view (different component tree, same name)
<ViewTransition name={`poster-${movie.id}`}>
  <img src={movie.poster} className="hero-image" />
</ViewTransition>
```

### Custom Animations via CSS

Default is a smooth cross-fade. Customize with view transition pseudo-selectors:

```css
/* Change default for all transitions */
::view-transition-old(*),
::view-transition-new(*) {
  animation-duration: 0.3s;
}

/* Slide animation for a specific transition */
::view-transition-old(.slide-out) {
  animation: slide-out 0.3s ease-in;
}
::view-transition-new(.slide-in) {
  animation: slide-in 0.3s ease-out;
}
```

### Transition Types (addTransitionType)

For different animations based on navigation direction:

```tsx
import { addTransitionType } from "react";

function navigate(url: string, direction: "forward" | "back") {
  startTransition(() => {
    addTransitionType(direction === "forward" ? "nav-forward" : "nav-back");
    setRoute(url);
  });
}
```

### Browser Support

- Chrome 111+, Edge 111+, Safari 18+, Firefox 133+
- ViewTransition is a progressive enhancement — unsupported browsers skip animations silently
- Requires `startTransition` to activate (not raw `setState`)

---

## Ref as Prop

In React 19, `ref` is a regular prop on function components. `forwardRef` is deprecated.

### New Pattern

```tsx
type InputProps = {
  placeholder: string;
  ref?: React.Ref<HTMLInputElement>;
};

function CustomInput({ placeholder, ref }: InputProps) {
  return <input placeholder={placeholder} ref={ref} />;
}

// Usage — unchanged
function App() {
  const inputRef = useRef<HTMLInputElement>(null);
  return <CustomInput ref={inputRef} placeholder="Type here" />;
}
```

### With useImperativeHandle

```tsx
type Handle = { focus: () => void; clear: () => void };

function FancyInput({ ref, ...props }: Props & { ref?: React.Ref<Handle> }) {
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    clear: () => {
      if (inputRef.current) inputRef.current.value = "";
    },
  }));

  return <input ref={inputRef} {...props} />;
}
```

---

## Ref Cleanup Functions

Ref callbacks can now return a cleanup function, called when the element unmounts:

```tsx
<div
  ref={(node) => {
    if (!node) return;

    // Setup
    const observer = new IntersectionObserver(handleIntersect);
    observer.observe(node);

    // Cleanup — called when element unmounts
    return () => observer.disconnect();
  }}
/>
```

### TypeScript Impact

Because ref callbacks can now return cleanup functions, implicit returns are rejected:

```tsx
// ERROR — implicit return value
<div ref={(node) => (someRef.current = node)} />

// CORRECT — explicit block body
<div ref={(node) => { someRef.current = node; }} />
```

---

## Context Provider Shorthand

Render `<Context>` directly instead of `<Context.Provider>`:

```tsx
const ThemeContext = createContext("light");

// React 19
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

## Document Metadata

Render `<title>`, `<meta>`, and `<link>` tags anywhere in your component tree. React
automatically hoists them to `<head>`.

```tsx
function ProductPage({ product }: { product: Product }) {
  return (
    <article>
      <title>{product.name} — MyStore</title>
      <meta name="description" content={product.description} />
      <meta property="og:title" content={product.name} />
      <meta property="og:image" content={product.imageUrl} />
      <link
        rel="canonical"
        href={`https://mystore.com/products/${product.slug}`}
      />

      <h1>{product.name}</h1>
      <p>{product.description}</p>
    </article>
  );
}
```

This replaces `react-helmet` and `react-helmet-async`. Remove those packages after migration.

### Limitations

- Works for `<title>`, `<meta>`, and `<link>` only
- For full `<head>` control (scripts, complex stylesheets), use your framework's head management

---

## Resource Preloading APIs

Module-level APIs to optimize resource loading:

```tsx
import { prefetchDNS, preconnect, preload, preinit } from "react-dom";

// DNS prefetch
prefetchDNS("https://api.example.com");

// Preconnect (DNS + TCP + TLS handshake)
preconnect("https://cdn.example.com");

// Preload a resource (download early, use later)
preload("/fonts/inter.woff2", {
  as: "font",
  type: "font/woff2",
  crossOrigin: "anonymous",
});

// Pre-initialize (download + execute immediately)
preinit("https://cdn.example.com/analytics.js", { as: "script" });
```

These can be called from components, effects, or event handlers. They emit the appropriate
`<link rel="...">` tags into `<head>`.

---

## Custom Elements Support

React 19 fully supports Web Components / Custom Elements:

- **Client-side**: Props matching a property on the element instance are set as properties;
  others are set as attributes
- **SSR**: Primitive props are rendered as attributes; objects/functions are omitted
- Passes all tests on customelementeverywhere.com

```tsx
// Works in React 19 — props are set correctly
<my-component
  message="hello"
  config={{ theme: "dark" }}
  onCustomEvent={handleEvent}
/>
```

---

## Async Scripts

Async scripts can be rendered anywhere in the component tree:

```tsx
function Analytics() {
  return (
    <>
      <script async src="https://cdn.example.com/analytics.js" />
      <div>Content that needs analytics</div>
    </>
  );
}
```

React deduplicates async scripts — if multiple components render the same `src`, only one
`<script>` tag is emitted. During SSR, async scripts are placed in `<head>` but prioritized
below stylesheets, fonts, and image preloads.

---

## Stylesheet Precedence

React 19 supports stylesheet `precedence` to control ordering:

```tsx
function Component() {
  return (
    <>
      <link rel="stylesheet" href="/base.css" precedence="default" />
      <link rel="stylesheet" href="/theme.css" precedence="high" />
      <link rel="stylesheet" href="/overrides.css" precedence="high" />
    </>
  );
}
```

React deduplicates stylesheets by `href` and orders them by `precedence` within the `<head>`.
During SSR, stylesheets with `precedence` are included in `<head>` and the page won't paint
until they're loaded.
