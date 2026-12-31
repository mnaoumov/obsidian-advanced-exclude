/**
 * @file
 *
 * This plugin's documentation site, built from its demo vault, shared by `astro.config.ts` and the `docs:*` scripts.
 */

import type { PluginDocsSiteConfig } from '@mnaoumov/obsidian-dev-toolkit/docs-site/plugin-docs-site';

export const DOCS_SITE_CONFIG: PluginDocsSiteConfig = {
  repo: 'obsidian-advanced-exclude',
  repoHomepage: 'set',
  sidebarExcludedPages: {
    'guides/whitelist-with-negation/': 'only redirects to the guide renamed to `Allowlist with negation`'
  },
  title: 'Advanced Exclude'
};

/**
 * The old addresses of renamed guides, each with the new one. Astro does not add the site's base path to a target.
 */
export const DOCS_SITE_REDIRECTS: Record<string, string> = {
  '/guides/whitelist-with-negation/': '/obsidian-advanced-exclude/guides/allowlist-with-negation/'
};
