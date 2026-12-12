// Demonstrates the minimal plugin from docs/PLUGIN_DEVELOPMENT.md using the production registry.
import { pluginRegistry } from '../src/scripts/renderer/plugins/registry.js';

const plugin = {
  id: 'word-count-report',
  name: 'Word Count Report',
  version: '0.1.0',
  reports: [{
    id: 'word-count',
    label: 'Words per scene',
    build: ({ doc, title }) => ({
      title: `${title} — words per scene`,
      columns: ['Scene', 'Words'],
      rows: [],
    }),
  }],
};

pluginRegistry.register(plugin);
