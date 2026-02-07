import { describe, it, expect } from "vitest";
import { parseMarkdown } from "./markdown";

describe("parseMarkdown", () => {
  describe("basic inline formatting", () => {
    it("renders bold text", () => {
      expect(parseMarkdown("**hello**")).toContain("<strong>hello</strong>");
    });

    it("renders italic text", () => {
      expect(parseMarkdown("*hello*")).toContain("<em>hello</em>");
    });

    it("renders strikethrough text", () => {
      expect(parseMarkdown("~~hello~~")).toContain("<del>hello</del>");
    });

    it("renders inline code", () => {
      const result = parseMarkdown("`const x = 1`");
      expect(result).toContain('<code class="inline-code">const x = 1</code>');
    });
  });

  describe("code blocks", () => {
    it("renders code block without language", () => {
      const result = parseMarkdown("```\nconst x = 1;\n```");
      expect(result).toContain('<pre class="code-block">');
      expect(result).toContain("const x = 1;");
      expect(result).not.toContain("code-block-wrapper");
    });

    it("renders code block with language label", () => {
      const result = parseMarkdown("```js\nconsole.log('hello');\n```");
      expect(result).toContain("code-block-wrapper");
      expect(result).toContain("code-block-lang");
      expect(result).toContain("js");
    });

    it("applies syntax highlighting when language is specified", () => {
      const result = parseMarkdown("```javascript\nconst x = 1;\n```");
      // highlight.js wraps keywords in span tags
      expect(result).toContain("hljs-keyword");
    });

    it("does not process bold/italic inside code blocks", () => {
      const result = parseMarkdown("```\n**not bold** *not italic*\n```");
      expect(result).not.toContain("<strong>");
      expect(result).not.toContain("<em>");
      // The asterisks should be preserved (HTML-escaped)
      expect(result).toContain("**not bold**");
    });

    it("does not process mentions inside code blocks", () => {
      const result = parseMarkdown("```\n@username\n```");
      expect(result).not.toContain('class="mention"');
    });

    it("does not process inline code content for bold/italic", () => {
      const result = parseMarkdown("`**not bold**`");
      expect(result).not.toContain("<strong>");
      expect(result).toContain("**not bold**");
    });
  });

  describe("@everyone mention", () => {
    it("renders @everyone with mention-everyone class", () => {
      const result = parseMarkdown("hey @everyone check this out");
      expect(result).toContain('class="mention mention-everyone"');
      expect(result).toContain("@everyone");
    });

    it("renders @everyone separately from @username", () => {
      const result = parseMarkdown("@everyone @john");
      expect(result).toContain('class="mention mention-everyone"');
      expect(result).toContain('<span class="mention">@john</span>');
    });
  });

  describe("XSS prevention", () => {
    it("escapes HTML in regular text", () => {
      const result = parseMarkdown('<script>alert("xss")</script>');
      expect(result).not.toContain("<script>");
      expect(result).toContain("&lt;script&gt;");
    });

    it("escapes HTML inside code blocks", () => {
      const result = parseMarkdown('```\n<script>alert("xss")</script>\n```');
      expect(result).not.toContain("<script>");
      expect(result).toContain("&lt;script&gt;");
    });

    it("escapes HTML inside inline code", () => {
      const result = parseMarkdown('`<img onerror="alert(1)">`');
      expect(result).not.toContain("<img");
      expect(result).toContain("&lt;img");
    });

    it("sanitizes javascript: URLs in links", () => {
      const result = parseMarkdown("[click](javascript:alert(1))");
      expect(result).toContain('href="#"');
      expect(result).not.toContain("javascript:");
    });
  });

  describe("mixed content", () => {
    it("handles text with code blocks and mentions", () => {
      const input =
        "Hey @alice, check this:\n```js\nconst x = 1;\n```\n**done!**";
      const result = parseMarkdown(input);
      expect(result).toContain('<span class="mention">@alice</span>');
      expect(result).toContain("code-block");
      expect(result).toContain("<strong>done!</strong>");
    });

    it("handles multiple code blocks", () => {
      const input = "```js\nconst a = 1;\n```\ntext\n```py\nx = 1\n```";
      const result = parseMarkdown(input);
      // Should have two code blocks
      const codeBlockCount = (result.match(/code-block/g) || []).length;
      expect(codeBlockCount).toBeGreaterThanOrEqual(2);
    });

    it("handles inline code mixed with formatting", () => {
      const result = parseMarkdown("Use `parseMarkdown` for **bold** text");
      expect(result).toContain(
        '<code class="inline-code">parseMarkdown</code>',
      );
      expect(result).toContain("<strong>bold</strong>");
    });
  });

  describe("links", () => {
    it("renders markdown links", () => {
      const result = parseMarkdown("[click here](https://example.com)");
      expect(result).toContain('href="https://example.com"');
      expect(result).toContain("click here");
    });

    it("auto-links URLs", () => {
      const result = parseMarkdown("visit https://example.com today");
      expect(result).toContain('href="https://example.com"');
    });
  });

  describe("line breaks", () => {
    it("converts newlines to <br>", () => {
      const result = parseMarkdown("line1\nline2");
      expect(result).toContain("line1<br>line2");
    });
  });
});
