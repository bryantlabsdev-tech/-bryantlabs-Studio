import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'
import { IGNORED_DIR_NAMES } from '@/lib/repo/constants'

export interface TreeNode {
  name: string
  path: string
  type: 'file' | 'dir'
  children?: TreeNode[]
}

const IGNORED = new Set([...IGNORED_DIR_NAMES, 'node_modules', '.git', 'dist', '.next', 'build', 'coverage'])

export function shouldShowInTree(path: string): boolean {
  const p = path.replace(/\\/g, '/')
  if (isGeneratedOrBuildArtifact(p)) return false
  const parts = p.split('/')
  return !parts.some((part) => IGNORED.has(part))
}

export function buildFileTree(paths: string[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', type: 'dir', children: [] }

  for (const filePath of paths.filter(shouldShowInTree).sort()) {
    const parts = filePath.split('/')
    let current = root
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      const isFile = i === parts.length - 1
      const nodePath = parts.slice(0, i + 1).join('/')
      if (!current.children) current.children = []
      let child = current.children.find((c) => c.name === part)
      if (!child) {
        child = {
          name: part,
          path: nodePath,
          type: isFile ? 'file' : 'dir',
          children: isFile ? undefined : [],
        }
        current.children.push(child)
      }
      if (!isFile) current = child
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
        return a.name.localeCompare(b.name)
      })
      .map((n) => ({
        ...n,
        children: n.children ? sortNodes(n.children) : undefined,
      }))

  return sortNodes(root.children ?? [])
}

export function flattenTreeFiles(nodes: TreeNode[]): string[] {
  const out: string[] = []
  function walk(ns: TreeNode[]) {
    for (const n of ns) {
      if (n.type === 'file') out.push(n.path)
      if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return out
}

export function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return nodes

  function filterNode(node: TreeNode): TreeNode | null {
    if (node.type === 'file') {
      return node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)
        ? node
        : null
    }
    const kids = (node.children ?? [])
      .map(filterNode)
      .filter((c): c is TreeNode => c != null)
    if (kids.length > 0) return { ...node, children: kids }
    return node.name.toLowerCase().includes(q) ? { ...node, children: [] } : null
  }

  return nodes.map(filterNode).filter((n): n is TreeNode => n != null)
}

/** All folder paths in the tree (for collapse-all / expand). */
export function collectFolderPaths(nodes: TreeNode[]): string[] {
  const out: string[] = []
  function walk(ns: TreeNode[]) {
    for (const n of ns) {
      if (n.type === 'dir' && n.path) {
        out.push(n.path)
        if (n.children?.length) walk(n.children)
      }
    }
  }
  walk(nodes)
  return out
}

export interface FlatTreeRow {
  node: TreeNode
  depth: number
}

/** Visible rows in display order (respects expanded set). */
export function flattenVisibleTree(
  nodes: TreeNode[],
  expanded: Set<string>,
  depth = 0
): FlatTreeRow[] {
  const rows: FlatTreeRow[] = []
  for (const node of nodes) {
    rows.push({ node, depth })
    if (node.type === 'dir' && expanded.has(node.path) && node.children?.length) {
      rows.push(...flattenVisibleTree(node.children, expanded, depth + 1))
    }
  }
  return rows
}
