/** Directories skipped during recursive scan */
export const IGNORED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  '.git',
  '.next',
  'build',
  'coverage',
  '.turbo',
  '.cache',
  'out',
  '.expo',
  'Pods',
  '.gradle',
  'vendor',
  '__pycache__',
  '.vercel',
  '.nuxt',
  '.output',
  'DerivedData',
  '.idea',
  '.svn',
  '.hg',
  'target',
  'bin',
  'obj',
  '.pnpm-store',
  'bower_components',
])

/** Dotfiles we still index */
export const ALLOWED_DOTFILES = new Set([
  '.env.example',
  '.gitignore',
  '.cursorrules',
  '.prettierrc',
  '.prettierignore',
  '.eslintrc',
  '.eslintignore',
  '.npmrc',
  '.nvmrc',
  '.editorconfig',
  '.dockerignore',
])

export const INDEXABLE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'json',
  'md',
  'mdx',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'svg',
  'sql',
  'yaml',
  'yml',
  'toml',
  'xml',
  'vue',
  'svelte',
  'py',
  'rs',
  'go',
  'java',
  'kt',
  'swift',
  'rb',
  'php',
  'sh',
  'bash',
  'zsh',
  'env',
  'txt',
  'prisma',
  'graphql',
  'gql',
])

export const PRIORITY_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'sql',
  'json',
  'md',
])

export const MAX_FILE_BYTES = 120_000
export const MAX_CONTENT_CHARS = 48_000
export const MAX_FILES_PER_PROJECT = 6_000
export const MAX_SEARCH_RESULTS = 8
export const MAX_SNIPPET_CHARS = 500
export const MAX_REPO_CONTEXT_CHARS = 18_000
