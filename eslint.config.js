import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

const nodeBuiltinRestricted = {
  paths: [
    { name: 'path', message: 'Do not import Node path in renderer code — use Electron IPC.' },
    { name: 'fs', message: 'Do not import Node fs in renderer code — use Electron IPC.' },
    { name: 'fs/promises', message: 'Do not import Node fs in renderer code — use Electron IPC.' },
    { name: 'child_process', message: 'Do not import child_process in renderer code.' },
    {
      name: '@/lib/agent/internal-agent-self-repair',
      message: 'Use internal-agent-self-repair-client (IPC) in renderer code.',
    },
  ],
}

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: [
      'src/main.tsx',
      'src/App.tsx',
      'src/pages/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/store/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', nodeBuiltinRestricted],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
])
