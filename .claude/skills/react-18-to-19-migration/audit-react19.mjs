#!/usr/bin/env node

/**
 * React 18 → 19 Migration Audit Script
 *
 * Scans a React codebase for patterns that need to be updated for React 19.
 * Produces a summary report with file locations and recommended actions.
 *
 * Usage: node audit-react19.mjs [src-directory]
 * Default: scans ./src
 */

import { readdir, readFile, stat } from 'fs/promises';
import { join, extname, relative } from 'path';

const SRC_DIR = process.argv[2] || './src';

const PATTERNS = [
  {
    id: 'forwardRef',
    name: 'forwardRef Usage',
    regex: /\bforwardRef\b/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'medium',
    action: 'Remove forwardRef — ref is now a regular prop in React 19. Run: npx codemod react/19/remove-forward-ref --target ./src',
  },
  {
    id: 'propTypes',
    name: 'PropTypes Usage',
    regex: /\.propTypes\s*=/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'high',
    action: 'Remove PropTypes — silently ignored in React 19. Migrate to TypeScript or delete.',
  },
  {
    id: 'propTypesImport',
    name: 'PropTypes Import',
    regex: /import\s+PropTypes\s+from\s+['"]prop-types['"]/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'high',
    action: 'Remove prop-types import and package dependency.',
  },
  {
    id: 'defaultProps',
    name: 'defaultProps on Function Components',
    regex: /\.defaultProps\s*=/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'high',
    action: 'Replace defaultProps with ES6 default parameters in function signature.',
  },
  {
    id: 'reactDomRender',
    name: 'ReactDOM.render()',
    regex: /ReactDOM\.render\s*\(/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Replace with createRoot().render() — removed in React 19.',
  },
  {
    id: 'reactDomHydrate',
    name: 'ReactDOM.hydrate()',
    regex: /ReactDOM\.hydrate\s*\(/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Replace with hydrateRoot() — removed in React 19.',
  },
  {
    id: 'stringRef',
    name: 'String Refs',
    regex: /ref\s*=\s*["'][^"']+["']/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Replace string refs with useRef() or createRef(). Run: npx codemod@latest react/19/replace-string-ref',
  },
  {
    id: 'contextTypes',
    name: 'Legacy Context (contextTypes)',
    regex: /\.contextTypes\s*=/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Migrate to createContext() / useContext(). Legacy context is removed in React 19.',
  },
  {
    id: 'getChildContext',
    name: 'Legacy Context (getChildContext)',
    regex: /getChildContext\s*\(\s*\)/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Migrate to createContext() Provider. Legacy context is removed in React 19.',
  },
  {
    id: 'createFactory',
    name: 'React.createFactory()',
    regex: /React\.createFactory\s*\(/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'critical',
    action: 'Replace with JSX — createFactory is removed in React 19.',
  },
  {
    id: 'testRenderer',
    name: 'react-test-renderer',
    regex: /from\s+['"]react-test-renderer['"]/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'medium',
    action: 'Migrate to @testing-library/react — react-test-renderer is deprecated.',
  },
  {
    id: 'testUtilsAct',
    name: 'act from react-dom/test-utils',
    regex: /from\s+['"]react-dom\/test-utils['"]/g,
    phase: 'Phase 1 (Prepare)',
    severity: 'high',
    action: 'Import act from "react" instead of "react-dom/test-utils". Run: npx codemod@latest react/19/replace-act-import',
  },
  {
    id: 'contextProvider',
    name: '<Context.Provider> (can simplify)',
    regex: /\.Provider\s*>/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'low',
    action: 'Can simplify <Context.Provider value={x}> to <Context value={x}> in React 19.',
  },
  {
    id: 'reactHelmet',
    name: 'react-helmet Usage',
    regex: /from\s+['"]react-helmet(?:-async)?['"]/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'medium',
    action: 'Can replace react-helmet with native <title>, <meta>, <link> in React 19 components.',
  },
  {
    id: 'useMemo',
    name: 'useMemo (compiler candidate)',
    regex: /\buseMemo\s*\(/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'info',
    action: 'Can be auto-handled by React Compiler. Keep for now, remove gradually after compiler adoption.',
  },
  {
    id: 'useCallback',
    name: 'useCallback (compiler candidate)',
    regex: /\buseCallback\s*\(/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'info',
    action: 'Can be auto-handled by React Compiler. Keep for now, remove gradually after compiler adoption.',
  },
  {
    id: 'reactMemo',
    name: 'React.memo (compiler candidate)',
    regex: /\bmemo\s*\(/g,
    phase: 'Phase 3 (Adopt)',
    severity: 'info',
    action: 'Can be auto-handled by React Compiler. Keep for now, remove gradually after compiler adoption.',
  },
  {
    id: 'useRefNoArg',
    name: 'useRef() without initial argument (TypeScript)',
    regex: /useRef<[^>]+>\(\s*\)/g,
    phase: 'Phase 2 (Upgrade)',
    severity: 'high',
    action: 'useRef now requires an initial argument. Add null or undefined: useRef<T>(null)',
  },
  {
    id: 'implicitRefReturn',
    name: 'Potential implicit ref callback return',
    regex: /ref=\{[^}]*=>\s*[^{]/g,
    phase: 'Phase 2 (Upgrade)',
    severity: 'medium',
    action: 'Ref callbacks must not implicitly return. Wrap in braces: ref={(node) => { expr; }}',
  },
];

const EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.mts']);

async function* walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === 'build') continue;
      yield* walkFiles(fullPath);
    } else if (EXTENSIONS.has(extname(entry.name))) {
      yield fullPath;
    }
  }
}

async function main() {
  console.log(`\n🔍 React 18 → 19 Migration Audit`);
  console.log(`   Scanning: ${SRC_DIR}\n`);

  const findings = new Map(); // pattern.id → [{ file, line, match }]
  let fileCount = 0;

  try {
    await stat(SRC_DIR);
  } catch {
    console.error(`Error: Directory "${SRC_DIR}" not found.`);
    process.exit(1);
  }

  for await (const filePath of walkFiles(SRC_DIR)) {
    fileCount++;
    const content = await readFile(filePath, 'utf-8');
    const lines = content.split('\n');

    for (const pattern of PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const matches = line.match(pattern.regex);
        if (matches) {
          if (!findings.has(pattern.id)) findings.set(pattern.id, []);
          findings.get(pattern.id).push({
            file: relative(process.cwd(), filePath),
            line: i + 1,
            text: line.trim().substring(0, 100),
          });
        }
      }
    }
  }

  console.log(`   Scanned ${fileCount} files\n`);
  console.log('━'.repeat(80));

  // Group by phase
  const phases = ['Phase 1 (Prepare)', 'Phase 2 (Upgrade)', 'Phase 3 (Adopt)'];
  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

  let totalFindings = 0;

  for (const phase of phases) {
    const phasePatterns = PATTERNS
      .filter(p => p.phase === phase && findings.has(p.id))
      .sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

    if (phasePatterns.length === 0) continue;

    console.log(`\n📋 ${phase}`);
    console.log('─'.repeat(80));

    for (const pattern of phasePatterns) {
      const matches = findings.get(pattern.id);
      totalFindings += matches.length;
      const icon = {
        critical: '🔴',
        high: '🟠',
        medium: '🟡',
        low: '🔵',
        info: 'ℹ️ ',
      }[pattern.severity];

      console.log(`\n${icon} ${pattern.name} — ${matches.length} occurrence(s)`);
      console.log(`   Action: ${pattern.action}`);
      console.log(`   Locations:`);

      // Show up to 10 locations, then summarize
      const shown = matches.slice(0, 10);
      for (const m of shown) {
        console.log(`     ${m.file}:${m.line}  →  ${m.text}`);
      }
      if (matches.length > 10) {
        console.log(`     ... and ${matches.length - 10} more`);
      }
    }
  }

  console.log('\n' + '━'.repeat(80));
  console.log(`\n✅ Audit complete: ${totalFindings} findings across ${fileCount} files.`);

  if (totalFindings === 0) {
    console.log('   Your codebase looks ready for React 19! 🎉');
  } else {
    const criticals = PATTERNS.filter(p => p.severity === 'critical' && findings.has(p.id));
    if (criticals.length > 0) {
      console.log(`\n⚠️  ${criticals.length} critical issue(s) must be fixed before upgrading.`);
    }
  }
  console.log('');
}

main().catch(console.error);
