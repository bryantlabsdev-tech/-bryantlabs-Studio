/** Tool-loop JSON response shape (documentation / typing only — no runtime constants). */
export interface ToolLoopJsonShape {
  thought?: string
  tool: string
  args: Record<string, unknown>
  done?: boolean
}
