import type { LoopTool } from '../loop'

export const clock: LoopTool = {
  name: 'get_current_time',
  description: 'Get the current date and time in the user\'s time zone.',
  parameters: { type: 'object', properties: {} },
  async run() {
    const d = new Date()
    return `${d.toString()} (ISO: ${d.toISOString()})`
  },
}
