import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://habainsumos.com',
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/404'),
      changefreq: 'weekly',
      priority: 0.7,
      lastmod: new Date(),
      customPages: [],
      serialize(item) {
        // Prioridades por importancia de página
        if (item.url === 'https://habainsumos.com/') item.priority = 1.0;
        else if (item.url.includes('/catalogo')) item.priority = 0.9;
        else if (item.url.includes('/cursos')) item.priority = 0.9;
        else if (item.url.includes('/contacto')) item.priority = 0.8;
        else if (item.url.includes('/nosotros')) item.priority = 0.7;
        return item;
      },
    }),
  ],
  compressHTML: true,
});
