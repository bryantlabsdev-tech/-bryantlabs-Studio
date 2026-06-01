/** Detect full-line destructive commands before sending to shell (renderer pre-check) */
const DESTRUCTIVE_LINE =
  /^\s*(sudo\s+|rm\s+-rf\b|rm\s+-\S*f|mkfs\b|dd\s+if=|diskutil\s+erase|chmod\s+-R\s+777\s+\/)/i

export function looksDestructiveLine(line: string): boolean {
  return DESTRUCTIVE_LINE.test(line.trim())
}

export async function confirmDestructiveCommand(line: string): Promise<boolean> {
  const trimmed = line.trim()
  return window.confirm(
    `This command may be destructive:\n\n${trimmed}\n\nWorking directory is shown in the terminal header.\n\nRun anyway?`
  )
}
