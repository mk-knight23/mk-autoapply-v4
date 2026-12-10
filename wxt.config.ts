import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

/**
 * MV3 manifest. Permissions are deliberately minimal (spec §16):
 * the extension only reads/writes job sites the user enables via optional host
 * permissions, and never requests `<all_urls>` at install time.
 */
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  srcDir: 'src',
  vite: () => ({
    plugins: [tailwindcss()],
    resolve: {
      alias: { '@': new URL('./src', import.meta.url).pathname },
    },
  }),
  manifest: {
    name: 'MK AutoApply V4',
    description: 'Universal job discovery and mass-application operating system.',
    version: '4.0.0',
    permissions: [
      'sidePanel',
      'tabs',
      'scripting',
      'storage',
      'alarms',
      'notifications',
      'unlimitedStorage',
      'tabGroups',
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    side_panel: { default_path: 'sidepanel.html' },
    action: { default_title: 'MK AutoApply V4' },
    minimum_chrome_version: '120',
  },
});
