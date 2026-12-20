// The longer explanations behind each option's ⓘ. Two or three plain sentences, then where to see it working.

export const TIPS = {
  // Agents and agent nodes
  name: 'A label for you. For a sub-agent it also becomes the name of the tool its parent calls to delegate (Maths agent → maths_agent).',
  agentDesc: 'The parent model never sees this agent’s instructions, only this description, sent as a tool description. Say what the agent is for and when to use it: it decides when the parent delegates. See it: Level 4, the orchestrator’s first call.',
  system: 'The standing orders sent at the top of every API call this agent makes: who it is, how to behave, how to answer. Change it and compare two calls in the inspector to see the effect. See it: any level, the first item of a call.',
  formatHint: 'Adds one paragraph telling the model the chat can show Markdown, LaTeX and diagrams. It costs a few tokens on every call; switch it off to see the bare prompt.',

  // Memory
  memory: 'The model remembers nothing between calls: the app resends the conversation each time. These settings choose how much of it is resent. Shorter history is cheaper but the agent forgets more.',
  betweenTasks: 'Each time the parent delegates, the sub-agent gets a task. Fresh: it starts with only that task. Remember: earlier tasks and its answers are sent too, so it can build on them.',
  strategy: 'Everything resends the whole conversation. Last N turns drops older turns. Token budget drops the oldest turns until the history fits. Summarise replaces old turns with a short summary written by an extra API call. See it: the history items in the inspector.',
  turns: 'One turn is your message and the final answer. Older turns are dropped (or summarised) before the call is made.',
  tokenBudget: 'An estimate of how many tokens of history may be sent. The oldest turns go first; your newest message is always kept.',

  // Limits
  limits: 'Guard rails for one run, that is, everything this agent does to answer one message. When a limit is reached the run stops and says why, instead of making another call. 0 means no limit.',
  apiCalls: 'Every round trip to the model counts: each tool call means at least one more API call. This stops an agent that keeps calling tools in a loop.',
  toolCalls: 'Counts the tools the model asks for in this run, sub-agents included as tools. Useful to show what happens when an agent is cut off mid-task.',
  totalTokens: 'A spending cap, not a display. After each API call the app adds its input and output tokens to a running total for this run; once the total reaches the cap, the run stops. It does not shorten any single reply (that is Max tokens in Settings).',

  // Workflow
  maxSteps: 'Loops are allowed, so this is the safety net. Every agent node and router that runs counts once, including each time a loop comes back. Parallel and Join do not count.',
  input: 'What the agent node receives as its message. The previous text: only what came along the arrow. The whole workflow: your message plus everything earlier nodes wrote, labelled. A template: you write the message yourself with {{variables}}. See it: Level 5 (whole workflow) and Level 7 (template).',
  template: 'The exact message this agent node receives. {{input}} is your message, {{last}} is what came along the arrow, and any name saved by an earlier node is filled in too. See it: Level 7, the Writer’s call.',
  passOn: 'What goes along the arrow to the next node. A checker or gate can pass on what it received, so its own reply only decides which arrow to take. See it: Level 5, the Critic.',
  sees: 'Whether this node gets your earlier messages and the final answers as history. Only this turn keeps it focused and cheaper; the conversation lets it build on earlier answers.',
  saveAs: 'Gives what this node passes on a name, so any later node can use it, not just the next one. Write {{name}} in a later node’s instructions or template and the app pastes the text in before the call. See it: Level 7 saves {{plan}} and {{totals}}.',
  routerBody: 'Sent with the list of routes. The router makes one small API call and the model replies with a route name only, so only the chosen branch runs. See it: Level 6, the first call of each turn.',
  arrows: 'Checked from top to bottom on what this node wrote. The first arrow whose condition holds is taken; an arrow with no condition is the default (“otherwise”). Drag from a node’s edge to draw one. See it: Level 5.',
  routes: 'Each route has a name the model must reply with, and a line saying when to pick it. A route without a name is the fallback when the reply matches none.',
  branches: 'All branches start at the same time with the same text, and none sees what the others write. Each must lead to the same Join. See it: Level 8.',

  // Parts
  skillDesc: 'Only this line sits in the agent’s instructions until the agent decides it needs the skill. That keeps the context small. See it: Level 3.',
  skillBody: 'The full instructions, sent only when the agent calls load_skill. Open that call in the inspector to see them arrive.',
  builtin: 'Tools run in your browser. The model only sees each tool’s name, description and arguments; when it asks for one, the app runs it and sends the result back in a new API call. See it: Level 2.',
  mcpUrl: 'An MCP server offers tools over the web. At the start of each run the app asks the server for its tools and adds them to the agent. The server must allow calls from a web page (CORS).',
  mcpAllow: 'Only these tools are offered to the model. Fewer tools means a shorter prompt and fewer wrong choices.',
  retries: 'If the tool fails, the model is told what went wrong and how many tries are left, and can try again. After that the tool is switched off for the run.',
  kbMode: 'Injected: the best passages are added to every message, whether needed or not. Search tool: the agent decides when to search and what to search for. See it: Level 3, the Course notes.',
  topK: 'How many passages each search returns (or each message gets, when injected). More passages give more context but cost more tokens.',
  belongsTo: 'The agent or node that owns this part. Only that agent can use it; others never see it.',

  // Hooks
  hookType: 'LLM judge: another model call answers a yes/no question. Rule: a fixed check, no API call. JavaScript: your own code, run in a sealed sandbox. See it: Level 4 has a rule.',
  hookWhen: 'On each message: before the model reads your message. Before tool calls: can stop a tool. After tool results: can check or add to what comes back. On the answer: checks the final reply before you see it.',
  hookQuestion: 'The judge model reads the answer (or tool call) and this question, and replies yes or no. Phrase it so that YES means everything is fine.',
  judgeModel: 'A smaller, cheaper model is often good enough to judge. Leave empty to use the agent’s own model.',
  hookOnFail: 'Retry gives the agent the reason so it can try again. Block stops it. Warn lets it through and only records the failure. The line under the box says exactly what each choice does at this point in the run.',
  hookInject: 'Text added to your message (or to the tool result) when the check passes, for example a reminder or extra context.',
  hookCode: 'Your own check, as JavaScript. It runs in a sealed sandbox with no network and a short time limit, and makes no API call. The help under the box says what it receives and what to return.',
  hookOnError: 'What happens if your code crashes or runs too long: skip the hook with a warning, or treat it as a failed check.',
} as const
