import type { ProjectTemplateId, ScaffoldFile } from '@/lib/project-creator/types'
import { CHILD_PREVIEW_DEFAULT_PORT, childPreviewUrl } from '@/lib/dev-server-constants'

export const PROJECT_TEMPLATES: {
  id: ProjectTemplateId
  label: string
  description: string
  techStack: string
  commonCommands: string
  devCommand: string
}[] = [
  {
    id: 'react-vite',
    label: 'React + Vite + TypeScript',
    description: 'TypeScript React SPA with Vite dev server',
    techStack: 'React 19, Vite 6, TypeScript',
    commonCommands: 'npm run dev — start dev server\nnpm run build — production build',
    devCommand: 'npm run dev',
  },
  {
    id: 'react-vite-js',
    label: 'React + Vite',
    description: 'JavaScript React SPA with Vite dev server',
    techStack: 'React 19, Vite 6, JavaScript',
    commonCommands: 'npm run dev — start dev server\nnpm run build — production build',
    devCommand: 'npm run dev',
  },
  {
    id: 'blank',
    label: 'Blank folder',
    description: 'Empty project folder with README only',
    techStack: 'Local files only',
    commonCommands: 'Add your own tooling as needed',
    devCommand: '',
  },
  {
    id: 'nextjs',
    label: 'Next.js',
    description: 'App Router Next.js with TypeScript',
    techStack: 'Next.js 15, React 19, TypeScript',
    commonCommands: 'npm run dev — start dev server\nnpm run build — production build',
    devCommand: 'npm run dev',
  },
  {
    id: 'electron',
    label: 'Electron app',
    description: 'Vite + React UI packaged with Electron',
    techStack: 'Electron, React, Vite, TypeScript',
    commonCommands:
      'npm run dev — Vite only\nnpm run electron:dev — desktop app with hot reload',
    devCommand: 'npm run electron:dev',
  },
  {
    id: 'local',
    label: 'Local-only app',
    description: 'Minimal Vite + TypeScript (no React) — lightweight local tool',
    techStack: 'Vite, TypeScript',
    commonCommands: 'npm run dev — start dev server\nnpm run build — static build',
    devCommand: 'npm run dev',
  },
]

function pkg(name: string, template: ProjectTemplateId): string {
  const base = {
    name,
    private: true,
    version: '0.1.0',
    type: 'module' as const,
  }
  if (template === 'react-vite') {
    return JSON.stringify(
      {
        ...base,
        scripts: {
          dev: 'vite --configLoader runner',
          build: 'tsc --noEmit && vite build --configLoader runner',
          preview: 'vite preview --configLoader runner',
        },
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'lucide-react': '^0.469.0',
        },
        devDependencies: {
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
          '@vitejs/plugin-react': '^4.3.4',
          typescript: '^5.7.0',
          vite: '^6.0.0',
        },
      },
      null,
      2
    )
  }
  if (template === 'react-vite-js') {
    return JSON.stringify(
      {
        ...base,
        scripts: {
          dev: 'vite',
          build: 'vite build',
          preview: 'vite preview',
        },
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
        },
        devDependencies: {
          '@vitejs/plugin-react': '^4.3.4',
          vite: '^6.0.0',
        },
      },
      null,
      2
    )
  }
  if (template === 'blank') {
    return JSON.stringify({ ...base, private: true }, null, 2)
  }
  if (template === 'nextjs') {
    return JSON.stringify(
      {
        ...base,
        scripts: {
          dev: 'next dev',
          build: 'next build',
          start: 'next start',
        },
        dependencies: {
          next: '^15.0.0',
          react: '^19.0.0',
          'react-dom': '^19.0.0',
        },
        devDependencies: {
          '@types/node': '^22.0.0',
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
          typescript: '^5.7.0',
        },
      },
      null,
      2
    )
  }
  if (template === 'electron') {
    return JSON.stringify(
      {
        name,
        private: true,
        version: '0.1.0',
        type: 'module',
        main: 'electron/main.cjs',
        scripts: {
          dev: 'vite --configLoader runner',
          build: 'tsc --noEmit && vite build --configLoader runner',
          'electron:dev':
            `concurrently -k "vite --configLoader runner" "wait-on ${childPreviewUrl()} && electron ."`,
          'electron:build': 'ELECTRON=1 npm run build',
        },
        dependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          'lucide-react': '^0.469.0',
        },
        devDependencies: {
          '@types/react': '^19.0.0',
          '@types/react-dom': '^19.0.0',
          '@vitejs/plugin-react': '^4.3.4',
          concurrently: '^9.0.0',
          electron: '^35.0.0',
          typescript: '^5.7.0',
          vite: '^6.0.0',
          'wait-on': '^8.0.0',
        },
      },
      null,
      2
    )
  }
  return JSON.stringify(
    {
      ...base,
      scripts: {
        dev: 'vite --configLoader runner',
        build: 'tsc && vite build --configLoader runner',
        preview: 'vite preview --configLoader runner',
      },
      devDependencies: {
        typescript: '^5.7.0',
        vite: '^6.0.0',
      },
    },
    null,
    2
  )
}

const GITIGNORE = `node_modules
dist
.DS_Store
*.log
.env
.env.local
`

export function buildTemplateFiles(
  projectName: string,
  folderName: string,
  template: ProjectTemplateId
): ScaffoldFile[] {
  const readme = `# ${projectName}\n\nCreated with BryantLabs Agent.\n`
  const viteServer = `  server: {
    port: ${CHILD_PREVIEW_DEFAULT_PORT},
    strictPort: false,
  },`

  const viteConfig =
    template === 'local'
      ? `import { defineConfig } from 'vite'

export default defineConfig({
${viteServer}
})
`
      : `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
${viteServer}
})
`

  const tsconfig = JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        module: 'ESNext',
        skipLibCheck: true,
        moduleResolution: 'bundler',
        strict: true,
        noEmit: true,
        jsx: template === 'local' ? undefined : 'react-jsx',
        baseUrl: '.',
        paths: { '@/*': ['src/*'] },
      },
      include: ['src'],
    },
    null,
    2
  )

  if (template === 'nextjs') {
    return [
      { path: 'package.json', content: pkg(folderName, template) },
      { path: 'tsconfig.json', content: tsconfig },
      { path: 'next.config.ts', content: `import type { NextConfig } from 'next'\n\nconst nextConfig: NextConfig = {}\n\nexport default nextConfig\n` },
      { path: 'next-env.d.ts', content: `/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n` },
      { path: '.gitignore', content: GITIGNORE },
      { path: 'README.md', content: readme },
      {
        path: 'app/layout.tsx',
        content: `export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
`,
      },
      {
        path: 'app/page.tsx',
        content: `export default function Home() {
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>${projectName}</h1>
      <p>Edit app/page.tsx to get started.</p>
    </main>
  )
}
`,
      },
      {
        path: 'app/globals.css',
        content: `* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, sans-serif; }
`,
      },
    ]
  }

  if (template === 'electron') {
    return [
      { path: 'package.json', content: pkg(folderName, template) },
      { path: 'vite.config.ts', content: viteConfig },
      { path: 'tsconfig.json', content: tsconfig },
      { path: 'index.html', content: `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${projectName}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n` },
      { path: '.gitignore', content: GITIGNORE + '\nrelease\n' },
      { path: 'README.md', content: readme },
      {
        path: 'electron/main.cjs',
        content: `const { app, BrowserWindow } = require('electron')
const path = require('path')

function createWindow() {
  const win = new BrowserWindow({
    width: 960,
    height: 640,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
    },
  })
  const dev = process.env.ELECTRON_DEV === '1'
  if (dev) {
    win.loadURL('${childPreviewUrl()}')
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    win.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
`,
      },
      {
        path: 'electron/preload.cjs',
        content: `const { contextBridge } = require('electron')
contextBridge.exposeInMainWorld('desktop', { isElectron: true })
`,
      },
      {
        path: 'src/main.tsx',
        content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`,
      },
      {
        path: 'src/App.tsx',
        content: `export default function App() {
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>${projectName}</h1>
      <p>Electron + Vite + React</p>
    </div>
  )
}
`,
      },
      { path: 'src/index.css', content: `body { margin: 0; }\n` },
      { path: 'src/vite-env.d.ts', content: `/// <reference types="vite/client" />\n` },
    ]
  }

  if (template === 'blank') {
    return [
      { path: 'README.md', content: readme },
      { path: '.gitkeep', content: '' },
    ]
  }

  if (template === 'react-vite-js') {
    return [
      { path: 'package.json', content: pkg(folderName, template) },
      { path: 'vite.config.js', content: viteConfig.replace(/\.ts/g, '.js') },
      { path: 'index.html', content: `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${projectName}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.jsx"></script>\n  </body>\n</html>\n` },
      { path: '.gitignore', content: GITIGNORE },
      { path: 'README.md', content: readme },
      {
        path: 'src/main.jsx',
        content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`,
      },
      {
        path: 'src/App.jsx',
        content: `export default function App() {
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>${projectName}</h1>
      <p>Edit src/App.jsx to get started.</p>
    </div>
  )
}
`,
      },
      { path: 'src/index.css', content: `body { margin: 0; }\n` },
    ]
  }

  if (template === 'local') {
    return [
      { path: 'package.json', content: pkg(folderName, template) },
      { path: 'vite.config.ts', content: viteConfig },
      { path: 'tsconfig.json', content: tsconfig },
      { path: 'index.html', content: `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <title>${projectName}</title>\n    <link rel="stylesheet" href="/src/style.css" />\n  </head>\n  <body>\n    <main id="app"></main>\n    <script type="module" src="/src/main.ts"></script>\n  </body>\n</html>\n` },
      { path: '.gitignore', content: GITIGNORE },
      { path: 'README.md', content: readme },
      {
        path: 'src/main.ts',
        content: `const app = document.querySelector<HTMLElement>('#app')
if (app) {
  app.innerHTML = '<h1>${projectName}</h1><p>Local Vite + TypeScript app</p>'
}
`,
      },
      { path: 'src/style.css', content: `body { font-family: system-ui, sans-serif; margin: 2rem; }\n` },
    ]
  }

  // react-vite default
  return [
    { path: 'package.json', content: pkg(folderName, template) },
    { path: 'vite.config.ts', content: viteConfig },
    { path: 'tsconfig.json', content: tsconfig },
    { path: 'index.html', content: `<!DOCTYPE html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${projectName}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n` },
    { path: '.gitignore', content: GITIGNORE },
    { path: 'README.md', content: readme },
    {
      path: 'src/main.tsx',
      content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`,
    },
    {
      path: 'src/App.tsx',
      content: `export default function App() {
  return (
    <div style={{ padding: 24, fontFamily: 'system-ui' }}>
      <h1>${projectName}</h1>
      <p>Edit src/App.tsx to get started.</p>
    </div>
  )
}
`,
    },
    { path: 'src/index.css', content: `body { margin: 0; }\n` },
    { path: 'src/vite-env.d.ts', content: `/// <reference types="vite/client" />\n` },
  ]
}
