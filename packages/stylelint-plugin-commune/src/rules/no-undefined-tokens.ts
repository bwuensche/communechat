/**
 * Stylelint rule: no-undefined-tokens
 *
 * Enforces that only valid Design System tokens are used in CSS.
 * Reports errors for any CSS custom properties that aren't defined
 * in the Design System's tokens.css file.
 */

import stylelint from "stylelint";
import type { Root, Declaration } from "postcss";
import { loadValidTokens, findSimilarTokens } from "../utils/extract-tokens.js";

const ruleName = "@commune/no-undefined-tokens";

const messages = stylelint.utils.ruleMessages(ruleName, {
  undefined: (token: string, suggestions: string[]) => {
    const suggestionText =
      suggestions.length > 0
        ? ` Did you mean ${suggestions.map((s) => `'${s}'`).join(", ")}?`
        : "";
    return `Undefined Design System token: '${token}'.${suggestionText}`;
  },
});

const meta = {
  url: "https://github.com/your-org/commune/blob/main/packages/stylelint-plugin-commune/docs/no-undefined-tokens.md",
};

const ruleFunction: stylelint.Rule = (
  primary: boolean,
  _secondaryOptions: Record<string, unknown>,
  _context: stylelint.RuleContext,
) => {
  return (root: Root, result: stylelint.PostcssResult) => {
    const validOptions = stylelint.utils.validateOptions(result, ruleName, {
      actual: primary,
    });

    if (!validOptions) {
      return;
    }

    // Load valid tokens once per lint run
    let validTokens: Set<string>;
    try {
      validTokens = loadValidTokens();
    } catch (error) {
      // If we can't load tokens, report a warning and skip validation
      stylelint.utils.report({
        message: `Cannot validate tokens: ${error}`,
        node: root,
        result,
        ruleName,
      });
      return;
    }

    // Walk through all declarations in the CSS
    root.walkDecls((decl: Declaration) => {
      // Match var(--token-name) patterns in the declaration value
      // eslint-disable-next-line security/detect-unsafe-regex -- Pattern bounded by CSS value length
      const varPattern = /var\((--[\w-]+)(?:,\s*[^)]+)?\)/g;

      let match;
      while ((match = varPattern.exec(decl.value)) !== null) {
        const tokenName = match[1]; // Extract --token-name

        // Skip local/component-specific variables (--_ prefix convention)
        if (tokenName.startsWith("--_")) {
          continue;
        }

        // Check if token is defined in Design System
        if (!validTokens.has(tokenName)) {
          const suggestions = findSimilarTokens(tokenName, validTokens);

          stylelint.utils.report({
            message: messages.undefined(tokenName, suggestions),
            node: decl,
            word: tokenName,
            result,
            ruleName,
          });
        }
      }
    });
  };
};

ruleFunction.ruleName = ruleName;
ruleFunction.messages = messages;
ruleFunction.meta = meta;

export default stylelint.createPlugin(ruleName, ruleFunction);
