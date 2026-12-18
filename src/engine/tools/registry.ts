import type { LoopTool } from '../loop'
import { calculator } from './calculator'
import { clock } from './clock'

/** Every built-in tool, by name. Add a new tool here and it becomes available to agents. */
export const BUILTIN_TOOLS: Record<string, LoopTool> = {
  [calculator.name]: calculator,
  [clock.name]: clock,
}
