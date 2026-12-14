// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Edge functions run on Deno, with their own imports.
    ignores: ['dist/*', 'supabase/functions/*/index.ts', 'supabase/functions/mcp/tools.js', 'supabase/functions/_shared/server.ts', 'supabase/functions/_shared/sync.ts'],
  },
]);
