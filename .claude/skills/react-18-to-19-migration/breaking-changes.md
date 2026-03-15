# React 19 Breaking Changes Reference

This file catalogs every breaking change, deprecation, and removal in React 19. Use it during
Phase 1 (preparation) and Phase 2 (upgrade) of the migration.

## Table of Contents

1. [Removed APIs](#removed-apis)
2. [Deprecated APIs](#deprecated-apis)
3. [Behavioral Changes](#behavioral-changes)
4. [TypeScript Type Changes](#typescript-type-changes)
5. [Error Handling Changes](#error-handling-changes)
6. [Hydration Changes](#hydration-changes)

---

## Removed APIs

### `ReactDOM.render()` and `ReactDOM.unmountComponentAtNode()`

Removed. Must use `createRoot` (available since React 18).

```jsx
// BEFORE (React 17/18 legacy)
import { render } from "react-dom";
render(<App />, document.getElementById("root"));

// AFTER (React 18+ / 19)
import { createRoot } from "react-dom/client";
const root = createRoot(document.getElementById("root"));
root.render(<App />);
```

### `ReactDOM.hydrate()`

Removed. Must use `hydrateRoot` (available since React 18).

```jsx
// BEFORE
import { hydrate } from "react-dom";
hydrate(<App />, document.getElementById("root"));

// AFTER
import { hydrateRoot } from "react-dom/client";
hydrateRoot(document.getElementById("root"), <App />);
```

### `PropTypes`

The `propType` checks have been removed from the React package. Using them will be silently
ignored — no warning, no error, just nothing. Migrate to TypeScript or remove them.

```jsx
// BEFORE
import PropTypes from 'prop-types';
function Button({ label }) { return <button>{label}</button>; }
Button.propTypes = { label: PropTypes.string.isRequired };

// AFTER — TypeScript
type ButtonProps = { label: string };
function Button({ label }: ButtonProps) { return <button>{label}</button>; }

// AFTER — plain JS (just remove propTypes)
function Button({ label }) { return <button>{label}</button>; }
```

### `defaultProps` on Function Components

Removed for function components. Use ES6 default parameters. Class components still support
`defaultProps` since there is no ES6 alternative.

```jsx
// BEFORE
function Button({ color }) {
  return <button style={{ color }}>{children}</button>;
}
Button.defaultProps = { color: "blue" };

// AFTER
function Button({ color = "blue" }) {
  return <button style={{ color }}>{children}</button>;
}
```

### String Refs

String refs (`this.refs.myRef`) have been removed. Use `useRef`, `createRef`, or callback refs.

```jsx
// BEFORE (class component)
class MyComponent extends React.Component {
  componentDidMount() {
    this.refs.myInput.focus();
  }
  render() {
    return <input ref="myInput" />;
  }
}

// AFTER (class component)
class MyComponent extends React.Component {
  myInputRef = React.createRef();
  componentDidMount() {
    this.myInputRef.current.focus();
  }
  render() {
    return <input ref={this.myInputRef} />;
  }
}

// AFTER (function component — preferred)
function MyComponent() {
  const myInputRef = useRef(null);
  useEffect(() => {
    myInputRef.current.focus();
  }, []);
  return <input ref={myInputRef} />;
}
```

### `React.createFactory()`

Removed. Use JSX directly.

### `react-test-renderer`

Deprecated with a warning. Will be removed in a future version. Migrate to
`@testing-library/react` for DOM testing, or use `react-test-renderer` only for snapshot testing
of non-DOM environments (React Native).

### Legacy Context (`contextTypes`, `getChildContext`)

Removed. Must use the modern `createContext` API (available since React 16.6).

```jsx
// BEFORE (class component legacy context)
class Parent extends React.Component {
  getChildContext() {
    return { theme: "dark" };
  }
  // ...
}
Parent.childContextTypes = { theme: PropTypes.string };

// AFTER
const ThemeContext = React.createContext("light");
function Parent({ children }) {
  return <ThemeContext.Provider value="dark">{children}</ThemeContext.Provider>;
}
```

### `element.ref` Access

Accessing `element.ref` is removed. Use `element.props.ref` instead. React 19 now passes `ref`
as a regular prop.

### `react-dom/test-utils`

`ReactTestUtils.act()` has been moved to `react`. Import `act` from `react` instead:

```jsx
// BEFORE
import { act } from "react-dom/test-utils";

// AFTER
import { act } from "react";
```

---

## Deprecated APIs

### `forwardRef`

Not removed yet but deprecated. In React 19, `ref` is passed as a regular prop to function
components. `forwardRef` still works for backward compatibility but should be migrated.
See `new-features.md` § Ref as Prop for the migration pattern.

---

## Behavioral Changes

### Stricter `useEffect` Cleanup

React 19 runs effect cleanup functions more aggressively. If your cleanup functions had bugs
(e.g., relying on stale state), they may now surface as visible issues.

### Concurrent Rendering by Default

React 19 enables concurrent rendering features by default. Components must be pure (no side
effects during render). StrictMode double-rendering in development catches many issues.

### Batched State Updates

State updates are always batched in React 19 (this was already true in React 18 with
`createRoot`, but React 19 makes it stricter). Libraries like Formik that rely on synchronous
state reads after `setState` may break. Use `React.flushSync()` as a workaround:

```jsx
// Formik workaround
const handleFormSubmit = (values, formikBag) => {
  saveValues(values);
  React.flushSync(() => formikBag.resetForm());
  validateCleanForm(); // Now sees the reset state
};
```

### Ref Callback Return Values

Ref callbacks can now return a cleanup function (called when the element unmounts). Because of
this, TypeScript now rejects implicit returns from ref callbacks:

```jsx
// BEFORE — implicit return (now errors in TypeScript)
<div ref={(node) => (someRef.current = node)} />

// AFTER — explicit no return
<div ref={(node) => { someRef.current = node; }} />

// AFTER — with cleanup
<div ref={(node) => {
  someRef.current = node;
  return () => { someRef.current = null; };  // cleanup
}} />
```

The codemod `no-implicit-ref-callback-return` handles this automatically.

### Suspense Sibling Pre-rendering Removed

In React 18, when a component in a Suspense boundary suspended, React would still render siblings
before switching to the fallback. React 19 immediately shows the fallback without rendering
siblings. This is generally better for performance but may change visible behavior in rare cases.

---

## TypeScript Type Changes

Run the TypeScript codemods first:

```bash
npx types-react-codemod@latest preset-19 ./src
```

Key type changes:

| Change                            | Before                         | After                                               |
| --------------------------------- | ------------------------------ | --------------------------------------------------- |
| `useRef` requires initial arg     | `useRef<T>()`                  | `useRef<T>(null)` or `useRef<T>(undefined)`         |
| Ref objects are always mutable    | `RefObject<T>` (readonly)      | `RefObject<T>` (mutable)                            |
| `Ref` and `RefObject` renamed     | `Ref<T>`, `RefObject<T>`       | `LegacyRef<T>`, `MutableRefObject<T>`               |
| `ReactElement` stricter           | `ReactElement`                 | `ReactElement<TProps>` — may need explicit generics |
| `useReducer` simpler generics     | `useReducer<TReducerParams>()` | `useReducer()` (inferred)                           |
| `ref` callback no implicit return | `(node) => expr`               | `(node) => { expr; }`                               |
| Removed types moved               | Various classic types          | Moved to `create-react-class` package               |

### Types Moved to `create-react-class`

These types were removed from `@types/react`:
`ClassicComponentClass`, `ClassicComponent`, `ClassicElement`, `ComponentSpec`, `Mixin`,
`ReactChildren`, `ReactHTML`, `ReactSVG`, `SFCFactory`

### `SECRET_INTERNALS` Renamed

`__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED` has been renamed to
`__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE` and
`__SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE`.

If any of your code or dependencies access these internals, they need to be updated or replaced.

---

## Error Handling Changes

React 19 changes how errors are reported:

- **Caught errors** (inside Error Boundaries): no longer re-thrown to `window.onerror`. Use the
  new `onCaughtError` option on `createRoot`/`hydrateRoot` instead.
- **Uncaught errors**: reported via `onUncaughtError` on `createRoot`/`hydrateRoot`.
- **Recoverable errors**: reported via `onRecoverableError`.
- **All error callbacks** now receive a second argument with the component stack.

```jsx
const root = createRoot(document.getElementById("root"), {
  onCaughtError: (error, errorInfo) => {
    console.error("Caught:", error, errorInfo.componentStack);
  },
  onUncaughtError: (error, errorInfo) => {
    console.error("Uncaught:", error, errorInfo.componentStack);
  },
  onRecoverableError: (error, errorInfo) => {
    console.error("Recoverable:", error, errorInfo.componentStack);
  },
});
```

If your production error reporting (e.g., Sentry) relied on errors being re-thrown to
`window.onerror`, you need to update to use these new callbacks.

---

## Hydration Changes

- Hydration mismatch errors now include a diff of the mismatched content
- Third-party browser extensions that inject HTML are handled more gracefully
- Hydration no longer silently patches mismatches — it logs detailed warnings
- Suspense boundaries behave consistently between client and server rendering
