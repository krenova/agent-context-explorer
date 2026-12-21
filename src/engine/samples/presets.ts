// The built-in architectures: a ladder from one persona to workflows. Every one is a flow from Start to End;
// Levels 1 to 4 have a single agent node, Levels 5 to 8 several.
// Each has lesson notes (what to look for in the inspector), and most come with a recorded example
// conversation: scripted model replies that the real engine replays, so it can be explored without a key.
import { sampleGraph } from '../setup/sample'
import { DEFAULT_LIMITS, DEFAULT_MEMORY, type GNode } from '../setup/types'
import { unify } from '../setup/unify'

/** One scripted model reply, in OpenAI chat-completions JSON (what the replay's fake provider returns). */
export type ScriptedReply = Record<string, unknown>

export interface SampleScript {
  /** One entry per user message: the message and the model replies in the order the engine asks for them. */
  turns: { user: string; replies: ScriptedReply[] }[]
}

export interface Preset {
  id: string
  /** Shown before the name, e.g. "Level 2". */
  level: string
  name: string
  summary: string
  /** What to look for in the inspector. */
  lookFor: string[]
  graph: () => GNode[]
  sample?: SampleScript
  /** Shown as a caution, e.g. for presets that need an outside server. */
  caution?: string
}

const usage = (i: number, o: number) => ({ prompt_tokens: i, completion_tokens: o })
const say = (text: string, thinking: string, u = usage(400, 80)): ScriptedReply =>
  ({ model: 'sample-model', choices: [{ finish_reason: 'stop', message: { content: text, reasoning_content: thinking } }], usage: u })
const call = (id: string, name: string, args: Record<string, unknown>, thinking: string, u = usage(400, 40)): ScriptedReply =>
  ({ model: 'sample-model', choices: [{ finish_reason: 'tool_calls', message: { content: null, reasoning_content: thinking, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage: u })

const user = (): GNode => ({ id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the flow.', x: 40, y: 260 })
/** The one agent node of Levels 1 to 4. unify() adds the arrows from Start and to End. */
const orch = (body: string, extra: Partial<GNode> = {}): GNode => ({
  id: 'orch', kind: 'step', title: 'Orchestrator', input: 'last', passOn: 'output', desc: 'Receives your message and answers it.', body, x: 380, y: 260,
  memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS }, ...extra,
})

const COURSE_NOTES = `# Agent design basics

## Context window
The context window is everything the model reads in one API call: the system instructions, the tool definitions, the conversation history and the newest message. The model has no other memory. Anything not in the window does not exist for it.

## Tools
A tool is code the application runs on the model's behalf. The model only sees the tool's name, description and arguments. When it wants a tool, it replies with a tool call instead of an answer; the application runs the tool and sends the result back in a new API call.

## Skills
A skill is a set of instructions the agent loads only when it needs them. Until then only a one-line description sits in the system prompt, which keeps the context small.

## Memory
Because every call replays the history, long conversations get expensive. A memory strategy trims the history: keep the last few turns, keep a token budget, or replace old turns with a summary.`

export const PRESETS: Preset[] = [
  {
    id: 'persona', level: 'Level 1', name: 'Persona',
    summary: 'One agent with a character and no tools. The simplest possible agent: a system prompt and a conversation.',
    lookFor: [
      'The canvas is the smallest flow: Start, one agent node, End. Your message goes to the agent node and its answer comes back to you. Every level is built from these parts.',
      'Open the first API call: it has only two parts, the system instructions and your message.',
      'Send a second message and open its call: the first exchange is now in the history. The model remembers nothing by itself; the app sends the history every time.',
      'Change the persona on the Architecture tab, ask the same question, and compare the two calls.',
    ],
    graph: () => [user(), orch(
      'You are a Socratic tutor for a university course. Never give the answer straight away. Reply with one or two short guiding questions that help the student reason towards it, and build on what they already said. If the student is stuck after two attempts, give a small hint. Be warm and encouraging.',
      { title: 'Socratic tutor', desc: 'A tutor who answers questions with questions.', formatHint: false },
    )],
    sample: {
      turns: [
        {
          user: 'What is a p-value?',
          replies: [say(
            'Good question to start with. Imagine you flip a coin 10 times and get 9 heads. Before deciding whether the coin is unfair, what would you want to know about how often 9 or more heads happens with a fair coin?',
            'The student wants a definition. As a Socratic tutor I should not define it, but lead them to the idea of "how surprising is this result if nothing special is going on".',
          )],
        },
        {
          user: 'I guess how likely it is to happen by chance?',
          replies: [say(
            'Exactly, that is the heart of it. Now, if that chance turned out to be very small, say 1 in 100, what would that make you think about the idea that the coin is fair?',
            'They got the key idea: probability under the "nothing special" assumption. Next, connect a small probability to doubting that assumption, which is what the p-value is used for.',
            usage(520, 70),
          )],
        },
      ],
    },
  },
  {
    id: 'tools', level: 'Level 2', name: 'Tools',
    summary: 'One agent with a calculator and a clock. It shows how the model asks for a tool and the app runs it.',
    lookFor: [
      'Call 1 has a new part, the tool definitions: the model sees only names, descriptions and arguments, never the code.',
      'Call 1 ends with a tool call instead of an answer. The app runs the calculator and sends the result back in call 2.',
      'Turn 2 says "that": the model can only work out what "that" means because turn 1 is in its history.',
    ],
    graph: () => [user(),
      orch('You are a helpful assistant in a teaching demo. Use the calculator for any arithmetic and get_current_time for dates or times. Keep answers short.', { title: 'Assistant', desc: 'Answers questions, using tools when it needs them.' }),
      { id: 'T1', kind: 'tool', title: 'Calculator', desc: 'Arithmetic.', builtin: 'calculator', parent: 'orch', x: 300, y: 60 },
      { id: 'T2', kind: 'tool', title: 'Clock', desc: 'Current date and time.', builtin: 'get_current_time', parent: 'orch', x: 560, y: 60 },
    ],
    sample: {
      turns: [
        {
          user: 'What is (17.5 × 4) − 2^5?',
          replies: [
            call('call_1', 'calculator', { expression: '(17.5*4)-2^5' }, 'This is arithmetic, so I should use the calculator rather than work it out myself.'),
            say('(17.5 × 4) − 2⁵ = **38**.', 'The calculator returned 38.', usage(470, 20)),
          ],
        },
        {
          user: 'And if I divide that by 4?',
          replies: [
            call('call_2', 'calculator', { expression: '38/4' }, '"That" is the 38 from before. Divide it by 4 with the calculator.', usage(520, 30)),
            say('38 ÷ 4 = **9.5**.', 'The calculator returned 9.5.', usage(560, 15)),
          ],
        },
      ],
    },
  },
  {
    id: 'skills', level: 'Level 3', name: 'Skills and knowledge',
    summary: 'An agent with a skill it loads only when needed and a knowledge base it can search. It shows what gets added to the context, and when.',
    lookFor: [
      'In call 1 the skill is just one line in the system instructions. In call 2 its full text arrives as a tool result.',
      'The knowledge base is a search tool: the passages appear as a tool result in call 3, ranked by keyword match.',
      'Compare the input tokens of calls 1, 2 and 3: each loaded skill or passage makes the next call bigger.',
    ],
    graph: () => [user(),
      orch('You are a course assistant in a teaching demo. Answer questions about the course using the course notes; search them before answering. Keep answers short.', { title: 'Course assistant', desc: 'Answers questions about the course.' }),
      {
        id: 'S1', kind: 'skill', title: 'Brief writer', desc: 'Write answers as a two-line brief.',
        body: '# Brief writer\n\nWhen asked for a brief, answer in exactly two lines:\n1. The answer in one sentence.\n2. One line saying where it was found.',
        parent: 'orch', x: 300, y: 60,
      },
      { id: 'K1', kind: 'kb', title: 'Course notes', desc: 'Notes on agent design.', kbMode: 'tool', topK: 2, docs: [{ name: 'agent-design-basics.md', text: COURSE_NOTES }], parent: 'orch', x: 560, y: 60 },
    ],
    sample: {
      turns: [{
        user: 'Give me a brief: what is a context window?',
        replies: [
          call('call_1', 'load_skill', { name: 'brief_writer' }, 'The user asked for a brief, and there is a skill for that. Load it first.'),
          call('call_2', 'search_course_notes', { query: 'context window' }, 'Now find what the course notes say about the context window.', usage(560, 30)),
          say('1. The context window is everything the model reads in one API call: instructions, tool definitions, history and the newest message.\n2. Found in the course notes, section "Context window".',
            'The passage defines it clearly. Write it as the two-line brief the skill asks for.', usage(900, 60)),
        ],
      }],
    },
  },
  {
    id: 'subagents', level: 'Level 4', name: 'Orchestrator and sub-agents',
    summary: 'An orchestrator that delegates calculations to a maths agent, with a rule that checks the answer. It shows nested calls and fresh context for each sub-agent.',
    lookFor: [
      'An orchestrator is just an agent node with a sub-agent. Give any agent node a sub-agent and it can delegate.',
      'The orchestrator never sees the calculator. It sees a tool called maths_agent and writes it a task.',
      'The maths agent’s calls are nested under the orchestrator’s: they start with no history, only the task.',
      'The step list shows the hook “Answer length” running on the final answer with no API call: it is a rule.',
    ],
    graph: () => [user(),
      orch('You are the orchestrator in a teaching demo. Delegate any calculation to the Maths agent. Answer simple questions yourself and use get_current_time for the date or time. Keep answers short.', { desc: 'Receives your message and decides who should handle it.' }),
      { id: 'T1', kind: 'tool', title: 'Clock', desc: 'Current date and time.', builtin: 'get_current_time', parent: 'orch', x: 300, y: 60 },
      {
        id: 'H1', kind: 'hook', title: 'Answer length', desc: 'A rule: keeps answers under 600 characters.', hookType: 'rule', hookEvent: 'output',
        rule: { check: 'longer_than', value: '600', caseSensitive: false, inject: '' }, onFail: 'retry', parent: 'orch', x: 560, y: 60,
      },
      {
        id: 'A2', kind: 'agent', title: 'Maths agent', desc: 'Delegate any calculation. Returns the final answer only.',
        body: 'You are a maths agent. Always use the calculator tool for arithmetic and reply with the number and one short sentence.',
        parent: 'orch', x: 760, y: 300, memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS },
      },
      { id: 'T2', kind: 'tool', title: 'Calculator', desc: 'Arithmetic.', builtin: 'calculator', parent: 'A2', x: 1040, y: 300 },
    ],
    sample: {
      turns: [{
        user: 'A class of 28 students splits into groups of 4. How many groups is that, and how many if 8 more students join?',
        replies: [
          call('call_1', 'maths_agent', { task: 'Work out 28 / 4, and (28 + 8) / 4. Give both numbers.' }, 'Two calculations. Delegate them to the Maths agent with a clear task.'),
          call('call_2', 'calculator', { expression: '28/4' }, 'First calculation.', usage(300, 25)),
          call('call_3', 'calculator', { expression: '(28+8)/4' }, 'Second calculation.', usage(340, 25)),
          say('28 / 4 = 7 groups, and (28 + 8) / 4 = 9 groups.', 'Both results are in.', usage(380, 25)),
          say('That is **7 groups** of 4. With 8 more students (36 in total) it becomes **9 groups**.', 'The Maths agent answered both. Reply briefly.', usage(620, 40)),
        ],
      }],
    },
  },
  {
    id: 'workflow', level: 'Level 5', name: 'Workflow with a loop',
    summary: 'A writer and a critic joined by arrows. The app, not the model, decides what runs next: the draft goes back to the writer until the critic approves it.',
    lookFor: [
      'The step list numbers each agent node as it runs: Writer, Critic, Writer again, Critic again. No model chose that order; the app followed the arrows.',
      'The Critic receives only the draft. Its reply starts with "REVISE", so the arrow "if it contains APPROVED" does not hold and the "otherwise" arrow sends the work back.',
      'The Writer’s second call receives the whole workflow so far: your message, its first draft and the Critic’s feedback, each labelled.',
      'Turn 2 takes the short path: the Critic approves the first draft. Select each turn and compare the numbered path on the canvas.',
    ],
    graph: () => [
      { id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the workflow.', x: 40, y: 120, maxSteps: 8, next: [{ id: 'L1', to: 'P1' }] },
      {
        id: 'P1', kind: 'step', title: 'Writer', desc: 'Writes the explanation.', x: 330, y: 120, input: 'all', passOn: 'output',
        body: 'You write short, clear explanations for first-year students. If you are given feedback from a reviewer, rewrite your draft to fix it. Reply with the explanation only.',
        memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'P2' }],
      },
      {
        id: 'P2', kind: 'step', title: 'Critic', desc: 'Approves the draft or asks for changes.', x: 620, y: 120, input: 'last', passOn: 'input', memory: { ...DEFAULT_MEMORY, strategy: 'none' },
        body: 'You review an explanation written for a first-year student. If it uses jargon without explaining it, or is longer than three sentences, reply "REVISE:" followed by one line of feedback. Otherwise reply "APPROVED".',
        limits: { ...DEFAULT_LIMITS },
        next: [{ id: 'L1', to: 'E1', when: { check: 'contains', value: 'APPROVED', caseSensitive: true } }, { id: 'L2', to: 'P1' }],
      },
      { id: 'E1', kind: 'end', title: 'End', desc: 'The answer you see.', x: 910, y: 120 },
    ],
    sample: {
      turns: [
        {
          user: 'Explain what a context window is, for a first-year student.',
          replies: [
            say('A context window is the maximum number of tokens an LLM can attend to in a single forward pass, including the system prompt, tool schemas and message history.',
              'Define it precisely.', usage(180, 45)),
            say('REVISE: "tokens", "attend to" and "forward pass" are jargon a first-year student will not know. Use everyday words.',
              'The draft is accurate but full of unexplained terms.', usage(160, 30)),
            say('A context window is everything the model can read at once: its instructions, the conversation so far and your newest message. Anything outside it, the model simply cannot see.',
              'The reviewer wants plain words. Keep the idea, drop the jargon.', usage(300, 45)),
            say('APPROVED', 'Plain words, two sentences, accurate.', usage(170, 5)),
          ],
        },
        {
          user: 'Now one sentence on why long chats cost more.',
          replies: [
            say('Every message sends the whole conversation again, so the longer the chat, the more the model has to read each time, and you pay for all of it.',
              'Earlier turn: the context window. Build on it in one sentence.', usage(260, 35)),
            say('APPROVED', 'One sentence, no jargon.', usage(150, 5)),
          ],
        },
      ],
    },
  },
  {
    id: 'router', level: 'Level 6', name: 'Router',
    summary: 'A router sends each message to the right agent node: maths questions to one with a calculator, writing requests to a writer. Only the chosen node runs.',
    lookFor: [
      'Each turn starts with a router call: a small API call whose only job is to reply with a route name. Open it in the inspector.',
      'Only the chosen node runs. Turn 1 uses the Maths node and its calculator; turn 2 never touches them.',
      'Compare with Level 4: there the orchestrator model decides when to delegate. Here the app routes, and the model only picks a label.',
    ],
    graph: () => [
      { id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the workflow.', x: 40, y: 120, maxSteps: 6, next: [{ id: 'L1', to: 'R1' }] },
      {
        id: 'R1', kind: 'router', title: 'Triage', desc: 'Picks the next node.', x: 330, y: 120,
        body: 'Decide whether the message needs a calculation or a piece of writing.',
        next: [
          { id: 'L1', to: 'P1', route: 'maths', routeDesc: 'any calculation or question about numbers' },
          { id: 'L2', to: 'P2', route: 'writing', routeDesc: 'anything to write, explain or rephrase' },
        ],
      },
      {
        id: 'P1', kind: 'step', title: 'Maths', desc: 'Calculations.', x: 620, y: 0, input: 'last', passOn: 'output', memory: { ...DEFAULT_MEMORY, strategy: 'none' },
        body: 'You answer calculation questions. Always use the calculator for arithmetic, then reply with the number and one short sentence.',
        limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'E1' }],
      },
      { id: 'T1', kind: 'tool', title: 'Calculator', desc: 'Arithmetic.', builtin: 'calculator', parent: 'P1', x: 620, y: -200 },
      {
        id: 'P2', kind: 'step', title: 'Writer', desc: 'Short pieces of writing.', x: 620, y: 260, input: 'last', passOn: 'output',
        body: 'You write what is asked, briefly and clearly.',
        memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'E1' }],
      },
      { id: 'E1', kind: 'end', title: 'End', desc: 'The answer you see.', x: 910, y: 120 },
    ],
    sample: {
      turns: [
        {
          user: 'What is 15% of 240?',
          replies: [
            say('maths', '', usage(120, 2)),
            call('call_1', 'calculator', { expression: '0.15*240' }, 'Percentage of a number: use the calculator.', usage(210, 25)),
            say('15% of 240 is **36**.', 'The calculator returned 36.', usage(250, 15)),
          ],
        },
        {
          user: 'Write a one-line motto for a study group.',
          replies: [
            say('writing', '', usage(125, 2)),
            say('"Alone we cram, together we understand."', 'Short, memorable, about learning together.', usage(140, 15)),
          ],
        },
      ],
    },
  },
  {
    id: 'team', level: 'Level 7', name: 'Workflow with a team node',
    summary: 'A fixed pipeline where one agent node is a small team: the Budget node delegates the sums to its own Maths agent. Nodes save their results as variables that later nodes use.',
    lookFor: [
      'The Planner saves its reply as {{plan}}. Open the Budget node’s first call: its message is a template with the plan filled in.',
      'The Budget node works like a Level 4 orchestrator inside the workflow: it sees a tool called maths_agent, and the Maths agent’s calls nest under it with a fresh context.',
      'The Writer receives a template that combines {{input}} (your message), {{plan}} and {{totals}}. It never sees the Maths agent’s working.',
      'Compare with Level 4: there the model chose the order. Here the arrows fix it, and only one node is allowed to delegate.',
    ],
    graph: () => [
      { id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the workflow.', x: 40, y: 120, maxSteps: 6, next: [{ id: 'L1', to: 'P1' }] },
      {
        id: 'P1', kind: 'step', title: 'Planner', desc: 'Plans the trip.', x: 330, y: 120, input: 'last', passOn: 'output', memory: { ...DEFAULT_MEMORY, strategy: 'none' }, saveAs: 'plan',
        body: 'You plan school trips. Write a short day-by-day plan, then list every cost that needs working out, with the numbers. Do not do the sums.',
        limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'P2' }],
      },
      {
        id: 'P2', kind: 'step', title: 'Budget', desc: 'Works out the costs with its team.', x: 620, y: 120, input: 'template', passOn: 'output', memory: { ...DEFAULT_MEMORY, strategy: 'none' }, saveAs: 'totals',
        inputTemplate: 'Work out the costs in this plan:\n\n{{plan}}',
        body: 'You lead the budget. Delegate every calculation to the Maths agent in one task, then reply with each cost, the total and the cost per student.',
        limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'P3' }],
      },
      {
        id: 'A1', kind: 'agent', title: 'Maths agent', desc: 'Delegate any calculation. Returns the numbers only.', parent: 'P2', x: 620, y: 300,
        body: 'You are a maths agent. Use the calculator for every sum and reply with the results only.',
        memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS },
      },
      { id: 'T1', kind: 'tool', title: 'Calculator', desc: 'Arithmetic.', builtin: 'calculator', parent: 'A1', x: 680, y: 420 },
      {
        id: 'P3', kind: 'step', title: 'Writer', desc: 'Writes the note for parents.', x: 910, y: 120, input: 'template', passOn: 'output',
        inputTemplate: 'Request:\n{{input}}\n\nPlan:\n{{plan}}\n\nCosts:\n{{totals}}',
        body: 'You write a short, friendly note for parents: the plan in three lines and the cost per student. Use Markdown.',
        memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'E1' }],
      },
      { id: 'E1', kind: 'end', title: 'End', desc: 'The answer you see.', x: 1200, y: 120 },
    ],
    sample: {
      turns: [{
        user: 'Plan a 3-day class trip for 20 students: coach hire $600 in total, hostel $35 per student per night for 2 nights, meals $15 per student per day.',
        replies: [
          say('Day 1: coach to the coast, check in, beach walk.\nDay 2: marine centre visit and rock-pool study.\nDay 3: museum in the morning, coach home.\n\nCosts to work out:\n- Coach: $600 in total\n- Hostel: 20 students × $35 × 2 nights\n- Meals: 20 students × $15 × 3 days',
            'Plan three days, then list the costs without calculating.', usage(220, 110)),
          call('call_1', 'maths_agent', { task: 'Work out 20*35*2 and 20*15*3. Then the total with 600 added, and that total divided by 20.' }, 'Hand all the sums to the Maths agent in one task.', usage(330, 45)),
          call('call_2', 'calculator', { expression: '20*35*2' }, 'Hostel.', usage(180, 20)),
          call('call_3', 'calculator', { expression: '20*15*3' }, 'Meals.', usage(210, 20)),
          call('call_4', 'calculator', { expression: '600+1400+900' }, 'Total.', usage(240, 20)),
          call('call_5', 'calculator', { expression: '2900/20' }, 'Per student.', usage(270, 20)),
          say('Hostel 1400, meals 900, total 2900, per student 145.', 'All four results are in.', usage(300, 20)),
          say('- Coach: $600\n- Hostel: $1,400\n- Meals: $900\n- **Total: $2,900**, which is **$145 per student**.', 'The Maths agent returned the numbers. Lay them out.', usage(420, 50)),
          say('**Class trip to the coast, 3 days**\n\nDay 1 we travel by coach and walk the beach, day 2 is the marine centre and rock pools, and day 3 a museum visit before the coach home.\n\nThe cost is **$145 per student**, covering travel, two nights in a hostel and all meals.',
            'Combine the request, the plan and the totals into a short note.', usage(520, 90)),
        ],
      }],
    },
  },
  {
    id: 'parallel', level: 'Level 8', name: 'Parallel branches',
    summary: 'Two agent nodes argue for and against at the same time. A Join waits for both and passes their answers on, labelled, to a Judge.',
    lookFor: [
      'The For and Against branches start at the same time and neither waits for the other. The inspector lists their calls in the order they finished.',
      'Both branches receive the same text: your question. Neither sees what the other wrote.',
      'The Join makes no API call. It labels each branch’s answer and saves them as {{views}}.',
      'The Judge’s message is the combined text. Open it to see exactly how the two branches reach it.',
    ],
    graph: () => [
      { id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the workflow.', x: 40, y: 120, maxSteps: 6, next: [{ id: 'L1', to: 'F1' }] },
      { id: 'F1', kind: 'fork', title: 'Parallel', desc: 'Runs every branch at the same time.', x: 330, y: 120, next: [{ id: 'L1', to: 'P1' }, { id: 'L2', to: 'P2' }] },
      {
        id: 'P1', kind: 'step', title: 'For', desc: 'Makes the case for.', x: 620, y: 0, input: 'last', passOn: 'output', memory: { ...DEFAULT_MEMORY, strategy: 'none' },
        body: 'You argue FOR the proposal in the message. Give your three strongest points in one short paragraph.',
        limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'J1' }],
      },
      {
        id: 'P2', kind: 'step', title: 'Against', desc: 'Makes the case against.', x: 620, y: 260, input: 'last', passOn: 'output', memory: { ...DEFAULT_MEMORY, strategy: 'none' },
        body: 'You argue AGAINST the proposal in the message. Give your three strongest points in one short paragraph.',
        limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'J1' }],
      },
      { id: 'J1', kind: 'join', title: 'Join', desc: 'Waits for every branch and combines them.', x: 910, y: 120, saveAs: 'views', next: [{ id: 'L1', to: 'P3' }] },
      {
        id: 'P3', kind: 'step', title: 'Judge', desc: 'Weighs both sides.', x: 1200, y: 120, input: 'last', passOn: 'output',
        body: 'You are given two opposing views. Weigh them fairly and give a balanced recommendation in at most four sentences.',
        memory: { ...DEFAULT_MEMORY }, limits: { ...DEFAULT_LIMITS }, next: [{ id: 'L1', to: 'E1' }],
      },
      { id: 'E1', kind: 'end', title: 'End', desc: 'The answer you see.', x: 1490, y: 120 },
    ],
    sample: {
      turns: [{
        user: 'Should students be allowed to use AI tutors for homework?',
        replies: [
          { ...say('AI tutors give every student patient, instant help at the moment they are stuck, which most homes cannot offer. They can explain the same idea five different ways without frustration. Used well, they free class time for discussion instead of re-teaching basics.',
            'Strongest points for: access, patience, better use of class time.', usage(160, 70)), _for: 'argue FOR' },
          { ...say('Homework exists to practise struggling with a problem, and an AI tutor makes it too easy to skip that struggle. Teachers lose sight of what students can do alone. Students without good devices or guidance fall further behind.',
            'Strongest points against: less practice, hidden gaps, unequal access.', usage(160, 70)), _for: 'argue AGAINST' },
          say('Both sides agree the tool is powerful; they differ on whether it replaces or supports practice. Allow AI tutors for explanations and feedback, but ask students to show their own working and do some homework without them. Schools should also make sure every student can get to the tool.',
            'Weigh access and support against practice and fairness.', usage(420, 80)),
        ],
      }],
    },
  },
  {
    id: 'mcp', level: 'Extra', name: 'MCP server',
    summary: 'Level 4 plus a Star Wars agent whose tools come from a public MCP server on the web.',
    lookFor: [
      'The Star Wars agent’s tool definitions come from the server at the start of the run: open its first call to see them.',
      'Tool names are prefixed with the server’s name, e.g. star_wars_mcp__…',
    ],
    caution: 'Needs an outside server (swapi.build). If that server changes or goes away, this example stops working. No recorded example.',
    graph: sampleGraph,
  },
]

/** Starting points with nothing in them, for building your own. */
// Every preset is a flow: older-style graphs (one agent node, no arrows yet) get their arrows and End here.
for (const p of PRESETS) { const g = p.graph; p.graph = () => unify(g()) }

/** "Start from scratch": Start, one agent node, End. */
export const BLANKS: { id: string; name: string; summary: string; graph: () => GNode[] }[] = [
  {
    id: 'blank', name: 'Blank',
    summary: 'Start, one agent node with plain instructions, and End. Give it tools, skills, knowledge, hooks or sub-agents, or add more nodes and arrows.',
    graph: () => unify([user(), orch('You are a helpful assistant. Keep answers short.', { id: 'P1', title: 'Assistant', desc: 'Answers your messages.' })]),
  },
]

/** The architecture shown on the first visit. */
export const DEFAULT_PRESET = 'subagents'

export function presetGraph(id: string): GNode[] {
  return (PRESETS.find((p) => p.id === id) ?? PRESETS.find((p) => p.id === DEFAULT_PRESET)!).graph()
}
