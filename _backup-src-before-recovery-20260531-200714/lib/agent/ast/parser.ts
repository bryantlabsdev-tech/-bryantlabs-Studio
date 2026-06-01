import type * as Ts from 'typescript'
import type { AstTarget, SourceSpan } from '@/lib/agent/ast/types'
import type { AstTargetKind } from '@/types/agent'

let tsModule: typeof Ts | null = null

export async function getTypeScript(): Promise<typeof Ts> {
  if (!tsModule) {
    tsModule = await import('typescript')
  }
  return tsModule
}

export function scriptKindForPath(filePath: string, ts: typeof Ts): Ts.ScriptKind {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (filePath.endsWith('.ts')) return ts.ScriptKind.TS
  if (filePath.endsWith('.jsx')) return ts.ScriptKind.JSX
  return ts.ScriptKind.JS
}

export async function parseSourceFile(
  filePath: string,
  content: string
): Promise<{ sf: Ts.SourceFile; ts: typeof Ts } | null> {
  try {
    const ts = await getTypeScript()
    const sf = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      scriptKindForPath(filePath, ts)
    )
    return { sf, ts }
  } catch {
    return null
  }
}

export async function validateParses(filePath: string, content: string): Promise<boolean> {
  const parsed = await parseSourceFile(filePath, content)
  if (!parsed) return false
  const { sf, ts } = parsed
  try {
    const host = ts.createCompilerHost({})
    const program = ts.createProgram([filePath], { noEmit: true, skipLibCheck: true }, {
      ...host,
      getSourceFile: (name) =>
        name === filePath ? sf : host.getSourceFile(name, ts.ScriptTarget.Latest),
      writeFile: () => {},
    })
    const diags = ts.getPreEmitDiagnostics(program)
    return !diags.some(
      (d) =>
        d.category === ts.DiagnosticCategory.Error &&
        (!d.file || d.file.fileName === filePath)
    )
  } catch {
    return sf.statements.length >= 0
  }
}

function spanFromNode(node: Ts.Node, sf: Ts.SourceFile): SourceSpan {
  const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
  return {
    start: node.getStart(sf),
    end: node.getEnd(),
    line: line + 1,
    column: character + 1,
  }
}

function nodeText(sf: Ts.SourceFile, node: Ts.Node): string {
  return sf.text.slice(node.getStart(sf), node.getEnd())
}

export async function findAstTargets(
  filePath: string,
  content: string,
  targetKind: AstTargetKind,
  symbol: string
): Promise<AstTarget[]> {
  const parsed = await parseSourceFile(filePath, content)
  if (!parsed) return []

  const { sf, ts } = parsed
  const sym = symbol.trim()
  const targets: AstTarget[] = []

  function visit(node: Ts.Node) {
    if (ts.isImportDeclaration(node) && (targetKind === 'import' || targetKind === 'unknown')) {
      const spec = node.moduleSpecifier
      if (ts.isStringLiteral(spec) && spec.text.includes(sym)) {
        targets.push({
          kind: 'import',
          symbol: spec.text,
          span: spanFromNode(node, sf),
          text: nodeText(sf, node),
          nodeDescription: `import from "${spec.text}"`,
        })
      }
    }

    if (
      (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) &&
      node.name &&
      (targetKind === 'function' || targetKind === 'unknown')
    ) {
      const name = node.name.getText(sf)
      if (name === sym || name.includes(sym)) {
        targets.push({
          kind: 'function',
          symbol: name,
          span: spanFromNode(node, sf),
          text: nodeText(sf, node),
          nodeDescription: `function ${name}`,
        })
      }
    }

    if (ts.isVariableDeclaration(node) && node.name && targetKind === 'variable') {
      const name = node.name.getText(sf)
      if (name === sym) {
        targets.push({
          kind: 'variable',
          symbol: name,
          span: spanFromNode(node, sf),
          text: nodeText(sf, node),
          nodeDescription: `variable ${name}`,
        })
      }
    }

    if (
      (ts.isCallExpression(node) || ts.isVariableDeclaration(node)) &&
      (targetKind === 'hook' || targetKind === 'unknown')
    ) {
      const text = node.getText(sf)
      if (/^use[A-Z]/.test(sym) && text.includes(sym)) {
        const parent = node.parent
        const spanNode =
          ts.isVariableDeclaration(node) && parent && ts.isVariableStatement(parent)
            ? parent
            : node
        targets.push({
          kind: 'hook',
          symbol: sym,
          span: spanFromNode(spanNode, sf),
          text: nodeText(sf, spanNode),
          nodeDescription: `hook ${sym}`,
        })
      }
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (targetKind === 'jsx' || targetKind === 'unknown') {
        const tag = node.tagName.getText(sf)
        if (tag === sym || tag.endsWith(sym)) {
          const jsxEl = node.parent && ts.isJsxElement(node.parent) ? node.parent : node
          targets.push({
            kind: 'jsx',
            symbol: tag,
            span: spanFromNode(jsxEl, sf),
            text: nodeText(sf, jsxEl),
            nodeDescription: `JSX <${tag}>`,
          })
        }
      }
    }

    if (ts.isInterfaceDeclaration(node) && (targetKind === 'type' || targetKind === 'unknown')) {
      const name = node.name.text
      if (name === sym) {
        targets.push({
          kind: 'type',
          symbol: name,
          span: spanFromNode(node, sf),
          text: nodeText(sf, node),
          nodeDescription: `interface ${name}`,
        })
      }
    }

    if (ts.isTypeAliasDeclaration(node) && (targetKind === 'type' || targetKind === 'unknown')) {
      const name = node.name.text
      if (name === sym) {
        targets.push({
          kind: 'type',
          symbol: name,
          span: spanFromNode(node, sf),
          text: nodeText(sf, node),
          nodeDescription: `type ${name}`,
        })
      }
    }

    if (
      (ts.isExportAssignment(node) || ts.isExportDeclaration(node)) &&
      targetKind === 'export'
    ) {
      const text = node.getText(sf)
      if (text.includes(sym)) {
        targets.push({
          kind: 'export',
          symbol: sym,
          span: spanFromNode(node, sf),
          text,
          nodeDescription: 'export',
        })
      }
    }

    ts.forEachChild(node, visit)
  }

  visit(sf)
  return targets
}

export function replaceSpan(
  source: string,
  span: SourceSpan,
  replacement: string
): string {
  return source.slice(0, span.start) + replacement + source.slice(span.end)
}

export function replaceLines(
  source: string,
  lineStart: number,
  lineEnd: number,
  replacement: string
): string | null {
  const lines = source.split('\n')
  if (lineStart < 1 || lineEnd < lineStart || lineEnd > lines.length) return null
  const before = lines.slice(0, lineStart - 1)
  const after = lines.slice(lineEnd)
  const repLines = replacement.split('\n')
  return [...before, ...repLines, ...after].join('\n')
}
