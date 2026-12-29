import type { Linter } from 'eslint';

import { defineEslintConfigs } from '@mnaoumov/obsidian-dev-toolkit/linters/eslint-config';
import { defineConfig } from 'eslint/config';

/**
 * The per-command timeout `scripts/vitest-config.ts` gives the
 * `integration-tests:desktop-performance` project, via
 * `context.performanceTimeoutInMilliseconds`. It has to be repeated here as a literal because an
 * ESLint rule option is data, not a value the vitest config can hand over.
 */
const DESKTOP_PERFORMANCE_CAP_IN_MILLISECONDS = 600_000;

export const configs: Linter.Config[] = defineEslintConfigs({
  customConfigs(context) {
    return defineConfig([
      {
        rules: {
          'obsidianmd/ui/sentence-case': [
            'error',
            {
              brands: ['gitignore']
            }
          ]
        }
      },
      {
        files: context.allFiles(),
        rules: {
          // The title of a published guide, whose address is part of it.
          'typescript-dev-toolkit/no-judging-words': ['error', { ignore: ['whitelist with negation'] }]
        }
      },
      // A function that can return "no value" returns `T | null`; the shared config leaves this rule off until its
      // Consumers migrate.
      {
        files: context.allFiles(),
        rules: {
          'typescript-dev-toolkit/no-undefined-return-type': 'error'
        }
      },
      {
        files: ['src/**/*.desktop-performance.integration.test.ts'],
        rules: {
          /*
           * 30 000 ms is the transport's DEFAULT per-command timeout, not a ceiling, and this project
           * is the one place here that raises it: `editContext` in `scripts/vitest-config.ts` sets
           * `commandTimeoutInMilliseconds` to the 600 000 ms performance budget. So the option carries
           * this project's real cap rather than the rule being turned off: a perf closure that one day
           * asks for more than 600 000 ms is still reported.
           */
          'obsidian-dev-toolkit/no-over-cap-wait-in-eval-in-obsidian': [
            'error',
            {
              capInMilliseconds: DESKTOP_PERFORMANCE_CAP_IN_MILLISECONDS
            }
          ]
        }
      }
    ]);
  }
});
