import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://bonnker1.github.io',
  integrations: [sitemap({ filter: (page) => !page.includes('/games/pastila3d') })],
  // 'true' сохраняет пробелы между inline-элементами (в v7 по умолчанию 'jsx').
  compressHTML: true,
  build: {
    inlineStylesheets: 'auto',
  },
});
