/**
 * Commune Stylelint Plugin
 *
 * Custom Stylelint plugin to enforce Commune Design System token usage.
 * Prevents usage of undefined CSS custom properties.
 */

import noUndefinedTokens from './rules/no-undefined-tokens.js';

const plugin = noUndefinedTokens;

export default plugin;
