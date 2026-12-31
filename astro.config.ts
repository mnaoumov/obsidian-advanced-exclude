import { defineDocsSiteConfig } from '@mnaoumov/typescript-dev-toolkit/docs-site/astro-config';

import {
  DOCS_SITE_CONFIG,
  DOCS_SITE_REDIRECTS
} from './scripts/docs-site-config.ts';

export default {
  ...defineDocsSiteConfig(DOCS_SITE_CONFIG),
  redirects: DOCS_SITE_REDIRECTS
};
