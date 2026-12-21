# Agent context explorer: build plan (browser-only)

This tool is for teaching. Students chat with a multi-agent system. For every API call, they can
see exactly what was sent to the LLM and what came back.

- **Browser-only:** the app is TypeScript with Vite and React. It is a static site with no backend,
  hosted free on GitHub Pages at `https://<username>.github.io/<repository-name>/`. A Hugging Face
  static Space works too.
- **Bring your own key:** each user pastes an API key. It is sent only to the provider they pick.
- **No server state:** everything lives in the browser tab. A reset clears it, unless the user
  downloads the session as a JSON file. That file holds the setup and every trace, and the user can
  upload it again later.
- **Location:** `~/Desktop/backup/eh_teaching/agent-context-explorer/`, a new project that is
  independent of `bma5278_codes`.

The earlier plan, with a Python and Pydantic AI backend, is kept as `PLAN_20261218-1203.md`.

---

## 1. Goals

1. **Chat:** students chat with an **orchestrator** that can delegate to **sub-agents** and use
   **skills**, built-in **tools**, real **MCP** tools and **knowledge bases**.
2. **Editable setup:** the architecture is edited on the canvas. The same setup drives the running
   agents and the diagram.
3. **Turns broken down:** every turn is split into its API calls, and every call into
   **components**. Each component can be clicked to see its exact content. Because the browser
   makes the calls itself, the "exact as sent" view is the real request body, not a reconstruction.
4. **Nested sub-agents:** a sub-agent's calls appear under the orchestrator call that started them.
5. **Session files:** sessions can be downloaded and uploaded as one JSON file, containing the
   setup, the layout and the traces.
6. **Providers:** both the OpenAI Chat Completions and the Anthropic Messages formats work, and
   with them MiniMax and other compatible services.

Out of scope for now: accounts, a shared database, and running code that users type in.

---

## 2. Decisions

| Topic | Decision |
|---|---|
| Backend | None. All logic is TypeScript in the browser. |
| Agent framework | Our own small loop (`src/engine/`) instead of Pydantic AI, which is Python-only. The loop is short and readable, so it doubles as teaching material. |
| Tools | Pure TypeScript functions with JSON Schema arguments, such as the calculator. New ones are written in the repo (with an LLM's help when convenient). No database. |
| MCP | Real remote servers over Streamable HTTP. They must allow browser access (CORS). Starters: Star Wars (`https://swapi.build/mcp`) and weather (`https://gateway.pipeworx.io/weather/mcp`). |
| Hooks | Three types: an LLM judge (a yes/no question to a model), a rule picked from a menu, or the user's own JavaScript. Code runs only in a sealed sandbox, and code hooks from an opened file arrive switched off. |
| Knowledge bases | The user uploads documents. Keyword search (BM25) runs in the browser, and the documents are saved in the session file. |
| Keys | Kept for the tab only by default, with an opt-in "Remember on this device". Never written to session files or traces. |
| Cost | Each user pays for their own calls. We recommend a project key with a spend limit. |

---

## 3. Project layout

```
agent-context-explorer/
  README.md
  PLAN.md
  PLAN_20261218-1203.md         earlier plan (Python backend), for reference
  package.json
  vite.config.ts                base path from BASE_PATH (set by the deploy workflow)
  index.html
  .github/workflows/deploy.yml  test, build and publish to GitHub Pages
  public/
    samples/                    sample setups and sample sessions (JSON)
    skills/                     sample SKILL.md files bundled with the site
  src/
    main.tsx
    App.tsx
    index.css                   Tailwind v4 and theme tokens
    engine/                     no React in here; unit tested
      providers/
        types.ts                provider-neutral Message, ToolDef, ModelRequest, ModelResponse
        openaiChat.ts           OpenAI Chat Completions format
        anthropicMessages.ts    Anthropic Messages format
        presets.ts              OpenAI, Anthropic, MiniMax (both formats), Custom
        http.ts                 fetch, error kinds (network/CORS, auth, rate limit...), key redaction
        index.ts                callModel(): one API call -> CallRecord
      mcp/
        client.ts               Streamable HTTP client: initialize, tools/list, tools/call
      tools/
        registry.ts             name -> tool
        calculator.ts
        clock.ts                current date and time
        units.ts                unit conversion
      loop.ts                   one agent run: call, run tools, repeat, with limits
      agents/
        build.ts                setup -> runnable agents (instructions, tools, sub-agents as tools)
        delegation.ts           a sub-agent exposed as a tool on its parent
        skills.ts               skill list in the instructions plus a load_skill tool
        knowledge.ts            BM25 index, inject mode and search_<name> tool mode
        memory.ts               history trimming: all, last_n, summarise, token_budget
        hooks.ts                LLM judge on output or on a tool call
        rules.ts                rule and code hooks (deterministic), checks and examples
        hookWriter.ts           "Write it for me": the model fills in a rule or writes code
      tracing/
        model.ts                Session, Turn, AgentRun, ApiCall, AppStep
        recorder.ts             collects records while a turn runs
      inspection/
        components.ts           splits an ApiCall into components
        diff.ts                 marks what is new since the agent's previous call
      session/
        schema.ts               session file format and version
        io.ts                   download and upload, with validation
    features/
      connections/              provider and key settings, connection test, MCP test
      architecture/             React Flow canvas, palette, node panel, config view
      chat/
      turns/
      inspector/
      settings/                 theme, text size, accent
    components/ui/              shadcn/ui components
    shared/                     CodeBlock, small hooks
```

Every engine folder has tests next to it in `__tests__/`.

### How to extend

| To add | Do this |
|---|---|
| A tool | New file in `engine/tools/` exporting a `LoopTool`, then add it to `registry.ts`. It appears in the canvas palette. |
| A provider | If it speaks one of the two formats, add a preset in `presets.ts`. A new format means a new adapter that implements `ProtocolAdapter`. |
| An MCP server | Add its URL on an agent in the canvas, or in `public/samples/`. |
| A skill | Create it in the canvas (the SKILL.md text lives in the setup), or add a file in `public/skills/`. |
| A component kind | Register it in `inspection/components.ts` and give it a label in the inspector. |
| A UI panel | New folder in `src/features/`. |

---

## 4. Providers (`src/engine/providers/`), built

Every call goes through `callModel(connection, request)`:

1. The adapter turns the provider-neutral request into a `WireRequest` (URL, headers, body).
2. `http.ts` sends it with `fetch` and classifies any failure.
3. The adapter turns the JSON response back into neutral parts: text, thinking and tool calls.
4. The `CallRecord` keeps the request, the wire request with the key replaced by `•••`, the raw
   response, usage, timing and any error.

| Format | Endpoint | Auth header | Notes |
|---|---|---|---|
| OpenAI Chat Completions | `{base}/chat/completions` | `Authorization: Bearer` | Tool results become `role: "tool"` messages. Tool arguments are a JSON string, and invalid JSON is kept rather than lost. |
| Anthropic Messages | `{base}/v1/messages` | `x-api-key` plus `anthropic-version` (or Bearer only, for MiniMax) | Also sends `anthropic-dangerous-direct-browser-access: true`, which Anthropic requires for calls from a web page. `max_tokens` is required and defaults to 4096. Tool results come first in the user message. |

| Preset | Format | Base URL |
|---|---|---|
| OpenAI | OpenAI | `https://api.openai.com/v1` |
| Anthropic | Anthropic | `https://api.anthropic.com` |
| MiniMax (OpenAI format) | OpenAI | `https://api.minimax.io/v1` |
| MiniMax (Anthropic format) | Anthropic | `https://api.minimax.io/anthropic` |
| OpenRouter | OpenAI | `https://openrouter.ai/api/v1` |
| Custom | either | any, for example Ollama or LM Studio |

**Generation settings** are set on the Connections page and sent only when filled in: `max_tokens`
(Anthropic format: default 4096), `thinking` (`adaptive`, `enabled` or `disabled`, sent as
`thinking.type`) and effort (`low` to `max`, sent as `output_config.effort`, or `reasoning_effort`
in the OpenAI format). MiniMax M4 cannot turn thinking off, so use a lower effort.

**OpenRouter:** one key for many models, in the OpenAI format. Checked from the live site: browser calls
get through. Effort is sent as `reasoning: {effort}` (the connection's `effortParam`), reasoning comes
back in `reasoning`, and `reasoning_details` are sent back unchanged with tool calls, as OpenRouter asks.

**Reasoning is passed back.** MiniMax returns `reasoning_content` in the OpenAI format and
`thinking` blocks in the Anthropic format. Both must be sent back with tool calls, and both
adapters do this.

**Browser access (CORS)** decides whether a provider can be used from GitHub Pages:

- **Anthropic:** checked, and it works. A real call from the test page reached the API and got a readable answer.
- **OpenAI:** works, but there were short outages in Oct 2025 and Jan 2026, both fixed by OpenAI.
- **OpenRouter:** works from a web page (checked from the live site).
- **MiniMax:** works from a web page, with a catch. Tested from the live site: its CORS rules let a page send only `content-type` and `Authorization`. The Anthropic-format preset therefore sends the key as `Authorization: Bearer` and leaves out `x-api-key`, `anthropic-version` and the browser-access header (`headerStyle: 'bearer'`). The OpenAI format works as normal.
- **The two MCP servers:** checked from the live site, and both work.

If a provider blocks browser calls, the app explains this instead of showing "Failed to fetch". The
fallback is a tiny proxy (for example a free Cloudflare Worker) set as a Custom base URL. That
proxy would be optional, not part of the app.

---

## 5. MCP (`src/engine/mcp/client.ts`), built

- **Hand-written client:** a small Streamable HTTP client, so every JSON-RPC message can be shown
  in the inspector.
- **Sequence:** `initialize`, then `notifications/initialized`, `tools/list` (with paging) and
  `tools/call`.
- **Sessions and replies:** it keeps the `Mcp-Session-Id` header and reads replies sent either as
  JSON or as a short SSE stream.
- **Tool names:** MCP tools become loop tools named `<server>__<tool>`, filtered by the allow list
  set on the canvas.
- **Server requirements:** the server must send CORS headers and expose `Mcp-Session-Id`.
  Servers that need OAuth are out of scope.

---

## 6. Agent engine (`src/engine/`)

- **`loop.ts` (built):** calls the model, runs the tool calls in parallel, sends back the results,
  and repeats. It stops when the model returns no tool calls or when `max_api_calls` is reached.
  Each step is recorded.
- **Sub-agents:** each sub-agent is a tool on its parent with one `task` argument. It runs its own
  loop and returns only its final answer. Its calls are recorded under the parent's tool call.
- **Skills:** the agent's instructions list each skill's name and description. A `load_skill(name)`
  tool returns the SKILL.md text.
- **Knowledge bases:**
  - `inject` mode adds the top passages for the user message to every request;
  - `tool` mode adds a `search_<name>` tool.
- **Memory**, per agent and applied before every request:
  - orchestrator: `all`, `last_n` turns, `summarise` (older turns replaced by a summary) or
    `token_budget`;
  - sub-agent: `between_tasks` is either `fresh` or `remember_last` N, plus a `within_task` strategy.

  A tool call is never separated from its result. A summarise step is its own API call
  ("memory: summary").
- **Limits** per run: `max_api_calls`, `max_tool_calls` and `max_tokens`. A sub-agent that hits a
  limit returns an error to its parent as the tool result.
- **Retries** per tool: when a tool throws or gets invalid arguments, the model sees the error and
  may try again, up to `retries` times.
- **Hooks (LLM judge):** the hook asks a chosen model a yes/no question with a reason. It runs on
  `output` (it then acts as an output validator) or before a tool call (to approve it). `on_fail`
  is `retry` (the reason goes back to the model), `block` or `warn`. Each judge call is its own
  API call ("hook: judge").
- **Deterministic hooks (built):** a hook's type is `llm`, `rule` or `code`. Rules and code make no
  API call, so the same input always gives the same result. They can run at four moments:
  `turn_start` (when the agent gets a message or task; can stop it, or add text to it), `tool_call`
  (before a tool runs; can stop it), `tool_result` (after a tool returns; can withhold the result, or
  add text to it) and `output` (on the final answer; retry, block or warn as for the judge).
  - **Rules** (`engine/agents/rules.ts`): fail when the text contains or lacks some text, matches or
    misses a regular expression, is longer than N characters, is not valid JSON, or the tool is one of
    a list; or never fail and only add text.
  - **Code:** the body of a function that receives `input` (event, agent, text, tool, args) and
    returns nothing or true (pass), false / a reason / `{pass: false, reason}` (fail), or
    `{inject: "..."}` (add text). It runs in `public/hook-sandbox.html`: an iframe with
    `sandbox="allow-scripts"` (no access to the app, its storage or the key) whose own policy forbids
    network access, in a fresh worker stopped after 1 second. "If the code throws": skip with a
    warning (default) or count as failed. Code hooks in a session or setup file are switched off on
    opening; the user reads the code and switches them on.
  - **Write it for me:** one API call turns a plain description into a rule (checked against the
    menu's options) or into code. The user sees the result and can try it in the **Test** box, which
    runs the rule or the code (in the sandbox) on a sample.
  - The step list shows each hook with its verdict, any added text, and "no API call"; the canvas
    highlights rule and code hooks that ran.
- **Model choice:** each agent and each hook can use its own connection and model. By default they
  use the global one.

---

## 7. Tracing and components

```
Session
  setup, layout
  turns: [Turn]
Turn
  user_message, final_output
  runs:  [AgentRun]   agent_id, parent_run_id, parent_tool_call_id
  calls: [ApiCall]    numbered 1..n within the turn
  steps: [AppStep]    tools, MCP calls, skill loads, sub-agent runs, searches, hooks
ApiCall
  call_no, run_id, agent_id, purpose (agent | hook_judge | memory_summary)
  request (neutral), wire (exact body, key redacted), raw_response, response, usage
  history_kept, history_total, started_at, duration_ms, error
AppStep
  tool_call_id, name, kind (tool | mcp | skill | subagent | knowledge | hook | memory)
  args, result, duration_ms, requested_in_call, returned_in_call
```

| Component | Source |
|---|---|
| System instructions | `request.system` |
| Tool definitions | `request.tools` |
| Conversation history | messages before this turn (orchestrator), or remembered tasks (sub-agent) |
| History trimmed | note of kept and total messages after the memory step |
| Memory summary | the summary text that replaced older turns |
| Your message / Task from orchestrator | first message of the run |
| Skill injected | `load_skill` call and its result |
| Knowledge injected / Retrieved passages | inject-mode passages, or a `search_<name>` call and its result |
| Tool call and result / MCP tool call and result | the call and its result |
| Tool retry | the error sent back after a failed tool call |
| Sub-agent answer | the delegation call and its answer |
| Hook judge / Validation retry | the judge's verdict, and the retry prompt when it fails |
| Thinking | reasoning returned by the model |
| Response | text and tool calls returned |
| Limit reached | the limit that stopped the run |

---

## 8. Session file

One JSON file, downloaded from the session list (the ↓ next to a session) and opened with **Open file**:

```json
{
  "format": "agent-context-explorer-session",
  "version": 1,
  "savedAt": "2026-12-18T12:00:00Z",
  "name": "Maths demo",
  "setup": [ { "id": "orch", "kind": "orch", "x": 400, "y": 260 } ],
  "connection": { "presetId": "openai", "protocol": "openai-chat", "baseUrl": "https://api.openai.com/v1", "model": "gpt-4.1" },
  "turns": [ ],
  "history": [ ]
}
```

- `setup` is the whole graph: every node with its settings and canvas position (so the layout travels with it, including knowledge-base documents).
- `turns` holds every API call exactly as recorded; `history` is the conversation (your messages and the final answers) and `memories` is each agent node's own history by node id, so a conversation can carry on. Older files have only `history` (the orchestrator's messages); it becomes the converted node's memory.
- **Never saved:** API keys. The key is also scrubbed from the text if it ever appeared in a message. A test checks this.
- **On open:** the file is checked in `session/io.ts` (`parseSession`); damaged or foreign files give a clear message. The setup, turns and history are restored; the user's own connection and key are left alone.
- **Download all** writes every session into one file: `{"format": "agent-context-explorer-sessions", "version": 1, "savedAt": "…", "sessions": [ …session files… ]}`. **Open file** reads either kind (`parseSessions`) and adds the sessions next to the ones already there, so nothing is overwritten. Older files without a `name` still open.
- **Setup only:** an architecture download (Architectures menu) uses the same file with no turns.
- **Samples:** not built yet. Sample sessions for no-key exploring are a possible later addition.

---

## 9. Frontend

The frontend is the current prototype ported to React components:

- **Visual style:** Tailwind and shadcn/ui in the OptionsLens style: zinc neutrals, one accent
  colour, segmented tabs, Outfit headings.
- **Architecture tab (built):** a React Flow canvas. Drag nodes to move them; drag a skill, tool or MCP node onto another agent to move it there; **+ Add** opens a menu of parts grouped by job (Flow in workflows, Delegate, Abilities, Context and checks), each with one line on what it does, and a search box; click a part to add it to the selected agent or step, or drag it onto the canvas (`AddMenu.tsx`). Round trips (prompt and respond, task and result, call and result for tools, solid, and MCP, dotted, load and inject for skills, dashed) are drawn as two curved arrows that form a small loop (`RoundTripEdge.tsx`), so they never look like a one-way workflow arrow. The side panel edits the selected node: name, description, instructions, SKILL.md text, MCP URL and allowed tools, built-in tool, parent. **Architectures** opens Start from scratch (Blank: Start, one agent node, End), the built-in and saved architectures, **Config** shows the agent setup the graph produces, and **Tidy** and **Fit** arrange the view. Nodes used by the selected turn are marked and the rest fade. The graph is saved in `localStorage`. Warnings (no End, a node with no arrow out, an agent without a description, an MCP node without a URL) show above the canvas. Tidy lays the flow out in columns; an agent node's own parts sit in a row above it and its sub-agents straight under it, each with its parts to its right.
- **Tabs:** Conversation (chat, turn list, inspector) and Architecture (React Flow canvas,
  palette, node panel with memory, limits, retries and hooks).
- **Connections:** a new **Connections** panel holds the provider, key and model settings, with a
  connection test and an MCP test. A first version is built.
- **Resizable panels:** drag the bars between the chat, the inspector and the turn list to resize them (the chat takes the remaining space). Double-click a bar to reset it, or focus it and use the arrow keys. Widths are remembered in `localStorage`.
- **Preferences:** theme, text size and accent, saved in `localStorage`.

### Live progress (built)

While a turn runs, the chat shows what is happening, in the style of Claude and Gemini:

- a status line with a timer ("Thinking…", "Asking Maths agent…", "Using Calculator…", "Writing the answer…") and a **Stop** button;
- a step list: thinking (streamed as it arrives), remarks the model makes before a tool call, tool and MCP calls with their arguments and results, sub-agents (their own steps indented below), skills loaded, knowledge-base searches, hooks with their verdict, and memory trimming;
- the answer, written out as it streams.

When the turn ends the steps fold into one line ("Thought for 8 s · 3 steps") above the answer; click it to open them again. Steps are kept in the session file.

How it works: `callModel` streams when the app is watching (`stream: true`; OpenAI format also sends `stream_options.include_usage`) and rebuilds the normal response from the events (`providers/stream.ts`), so the inspector and loop are unchanged; the raw view says "rebuilt from N stream events". The engine sends progress events (`tracing/live.ts`), and `applyLive` turns them into steps. Streaming can be turned off on the Connection tab if a provider rejects it.

Thinking text: a **Show thinking** switch on the Connection tab (on by default) works the same for every provider; whether thinking appears depends on the provider and model, so the user tries it. When on, the Anthropic format also sends `thinking.display: "summarized"` (recent Claude models hide thinking otherwise; on Claude Opus 4.7/4.8 this also turns adaptive thinking on), and the OpenAI format shows whatever reasoning comes back. When off, thinking is neither requested nor shown in the chat; the inspector still shows anything returned.

### Formatted answers (built)

Answers in the chat are rendered as Markdown (`src/shared/markdown/Markdown.tsx`): GitHub-flavoured Markdown (tables, task lists, code blocks), LaTeX maths with KaTeX (`$…$`, `$$…$$`, and `\(…\)` / `\[…\]`, which are converted), and mermaid diagrams from ```` ```mermaid ```` blocks. Mermaid is large, so it loads only when the first diagram appears; diagrams are drawn once the answer has finished streaming, follow light and dark mode, and have a "Show mermaid source" link. Raw HTML in an answer is shown as text, never run, and mermaid runs in strict mode, so an answer cannot run code on the page (where the API key lives).

Every agent node has **Ask for formatted replies** (on by default). It adds a short paragraph to the node's system prompt about Markdown, LaTeX and mermaid; it is visible in the inspector like the rest of the prompt. Sub-agents do not get it, because they answer an agent node, not you.

### Settings (built)

A gear at the top right opens Settings, a panel that slides in from the right, with three sections:

- **Connection:** provider, format, base URL, model, API key, "Remember the key" and **Forget key**, the connection and tool-call tests, and the MCP server test.
- **Generation:** max tokens, thinking, effort, streaming and "Show thinking".
- **Appearance:** theme (Light, Dark, or Auto, which follows the computer), accent colour (indigo, blue, teal, rose; chosen for contrast in light and dark), and text size.

A status pill in the header shows the provider and model (green) or "No API key" (red) and opens the Connection section. Settings open by themselves on the first visit, when there is no key. The panel closes with Esc or a click outside, and keeps keyboard focus inside while open. The session list (☰) sits next to it. The Connection tab is gone; the app has two tabs, Conversation and Architecture. All choices are saved on the device.

Accent colours work by swapping the shades of the one colour family the app uses for highlights (`[data-accent]` in `index.css`), so every highlight follows the choice, including the canvas arrows.

### Saved sessions (built)

Every conversation is a **session**: its own copy of the architecture, its turns (with every API call) and
the orchestrator's history. Sessions save themselves in the browser as you work, so a refresh or a closed
tab loses nothing.

- **Where:** the browser's database (IndexedDB, `ace-sessions`), in two stores: a small list entry and
  the full session, so the list opens quickly (`features/sessions/idb.ts`). The logic is in
  `engine/session/library.ts` (tested with an in-memory store).
- **Never saved:** the API key. It stays where it was (this tab, or "Remember the key"), and it is
  scrubbed from a session before it is stored or downloaded. A test checks this.
- **Session list** (the ☰ button in the header): switch, **New** (empty conversation, same
  architecture), **Duplicate** (same architecture and conversation, to change one thing and compare),
  rename, download, delete, **Download all**, **Open file** and **Delete all**. The turn rail's
  "New conversation" also starts a new session; the old one stays in the list. Sessions are named by
  their first message until renamed.
- **Several tabs:** each tab holds a lock on its open session (Web Locks API), so two tabs never write
  to the same one. Another tab's session shows as "open in another tab" and cannot be opened or deleted
  there. **Delete all** keeps sessions that are open in other tabs. A new tab opens the newest session
  that is free, or starts a new one.
- **Shared computers:** "Keep sessions on this device" (in the session list, on by default). Unticking
  it deletes the saved sessions after a confirmation, and from then on sessions last only until the tab
  closes. The choice applies to every tab.
- **Saving:** about 0.6 s after the architecture or the conversation changes, and when the tab is
  hidden. If the browser refuses (for example, storage is full), the list shows a message suggesting a
  download.

### Built-in architectures, saved architectures and recorded examples (built)

- **Architectures button** (first in the Architecture toolbar) replaces Save setup, Open setup and Reset sample.
- **Built-in ladder** (`src/engine/samples/presets.ts`): Level 1 Persona (a Socratic tutor, one agent, no tools),
  Level 2 Tools (Calculator and Clock), Level 3 Skills and knowledge (a "Brief writer" skill and a "Course notes"
  knowledge base), Level 4 Orchestrator and sub-agents (a Maths agent with its own calculator and an "Answer length"
  rule hook), and an Extra level with a real MCP server (marked as optional, since public servers can disappear).
  Each level has "What to look for" notes. The default canvas is now Level 4, with no MCP.
- **Using an architecture** starts a new session, or reuses the open one when it has no turns yet.
- **Yours:** save the canvas by name, open, save over, rename, download, delete, or open a file. Saved in
  `localStorage` (`ace-architectures-v1`). Code hooks from opened files arrive switched off.
- **Recorded examples (no key):** Levels 1 to 8 each have a scripted conversation (`replay.ts`). The real agent
  loop runs, with tools, skills, knowledge-base search and hooks, against a fake provider at
  `recorded-example.invalid`, so the inspector shows real API calls. The session is labelled "Recorded example"
  and the lesson notes sit above the chat. Examples open from the Architectures menu or the session list.
  The scripted replies can later be swapped for real recordings.

### Workflows (built)

Every architecture is a flow: a directed graph from Start to End that the app walks itself. The smallest is
Start → one agent node → End, which is what Levels 1 to 4 are. There is no separate orchestrator: an orchestrator is
an agent node with sub-agents, and any agent node can have them. Older setups with an `orch` node are converted when
they are opened (`setup/unify.ts`: the orchestrator becomes an agent node with the same id, arrows from Start and to a
new End are added, and an old session's history becomes that node's memory). Nodes:

- **Start** (the user node): the message enters here. Holds the step cap (`maxSteps`, default 10).
- **Agent node** (kind `step`; called Step before): one agent run (instructions, tools, skills, knowledge, MCP, hooks, and sub-agents of its own, so a step can
  be a small orchestrator). Options: what goes in (the previous text, the user message plus everything written so far,
  or a template with variables), what goes on (its own output, or the
  text it was given, for checkers), Ask for formatted replies, and Memory. Each agent node keeps its own history (what it
  received and everything it did, tool calls included), across turns and across loops in one turn; its memory setting
  (everything, nothing, last N turns, token budget, summarise) trims a copy before each run. The old "Earlier turns:
  only this turn" option became Memory: nothing.
- **Router**: one non-streamed API call; the model replies with a route name (`readRoute`: exact, then contained,
  then the unnamed fallback route).
- **Parallel** (kind `fork`): every arrow out starts at once with the same text (`Promise.all`). Each branch runs
  until it reaches a Join; all branches must reach the same one.
- **Join**: no API call. Combines the branches as "<last step of the branch> wrote: ..." and follows its one arrow.
- **End**: the last text that reaches it is the answer.

Variables: `{{input}}` is always your message. A step or Join with **Save as** keeps what it passes on under that
name. `{{name}}` is filled into step and router instructions and into step templates (`{{last}}` there is the previous
text). A name with no value yet shows as "(name: no value yet)", and the canvas warns about unknown names.

Arrows (`next: FlowLink[]`) carry an optional condition that reuses the hook rule checks (contains, missing, matches,
longer than, not JSON). Conditional arrows are tried first, then the "otherwise" arrow. Loops are allowed; the step
cap stops runaway loops. `runWorkflow` (`agents/workflow.ts`) sends `flow_start`/`flow_end` events, so each step is a
group in the step list and the inspector, with its API calls nested under it. The canvas numbers the nodes in the order
the selected turn visited them. Drag from a node's edge to another node to add an arrow; the side panel edits arrows
(target, condition or route, order). Recorded examples: Level 5 (Writer and Critic loop), Level 6 (Router), Level 7 (a team step with a Maths sub-agent, and
variables) and Level 8 (For and Against in parallel, a Join, then a Judge). In the replay, a scripted reply can carry
`_for: "text"` so parallel branches each get their own reply whatever order they ask in.

### Option tips (built)

Every option that needs more than its label has an ⓘ (`shared/Tip.tsx`): hover, tap or press Enter to open, Escape or
a click elsewhere to close. It is a span with role="button", so it can sit inside a `<label>` without taking the label's
click. The texts live in `features/architecture/tips.ts` (two or three sentences, then "See it: Level N"); Settings has
tips on Max tokens, Thinking and Effort.

### Front page (built)

`src/features/home/Home.tsx`, from mock-up A. Shown on the first visit (localStorage `ace-seen-home`), and again from the
**Guide** button or by clicking the title. Sections: a hero with "Try an example, no key needed" (Level 2), an
interactive "Anatomy of one API call" (system, tools, history, knowledge, your message, response), the architecture
ladder (opens each example, or uses the MCP architecture), and "Get started in 4 steps" with an Open Settings button.
Settings no longer open over it; they open when the student leaves it with no key.

### Colour theme (built)

Rules in `STYLE.md`, tokens in `src/index.css` (`--color-part-*`), helpers in `src/shared/parts.tsx`. Greys plus one
accent; part colours appear only as dots or thin edges on the landing page, the inspector rows and the canvas
nodes. The landing page shows the "agent is like a computer" picture (`public/agent-computer.svg`).

### Responsive layout (built)

The app works on phones, tablets, laptops and desktops (breakpoints: phone under 768 px, tablet under
1280 px, desktop above).

- Header: the title shortens, the session button shows only its icon below 1024 px, and the status
  pill shows only its dot on phones. The session list opens as a panel across the screen on phones.
- Conversation: on desktop it is unchanged (chat, inspector beside it, turn rail). On phones and tablets
  the turns become a sideways strip of chips above the chat, and the inspector opens over the page
  (full screen on phones, a right drawer on tablets). Esc or Close shuts it.
- Architecture: the toolbar scrolls sideways on phones. The Edit and Config panel is a bottom sheet on
  phones and a right drawer on tablets, with a Done button. The canvas can be pinch-zoomed; on a phone
  the full diagram is small at first.
- Settings: the side panel fills the screen on phones.

---

## 10. Deployment

- **GitHub Pages:**
  - `.github/workflows/deploy.yml` runs the tests, builds with `BASE_PATH=/<repo>/` and publishes
    `dist/` with GitHub's Pages actions;
  - one-time setup: Settings > Pages > Source: GitHub Actions;
  - a public repository is free.
- **Hugging Face:** a static Space with the contents of `dist/`, built with `BASE_PATH=/`.
- **Local:** `npm run dev`.

---

## 11. Milestones

| # | Milestone | Done when |
|---|---|---|
| 1 | Connections | Both formats, MiniMax presets, calculator, loop, MCP client and test page; unit tests pass. **Built**; a live check with real keys is still needed. |
| 1b | Live chat and inspector | **Built.** Chat with the orchestrator (calculator and clock tools), turn buttons, and a closable inspector: API calls, components, NEW markers and exact request and response. Checked with a mock provider in a real browser, light and dark. A content security policy is added at build time. |
| 2a | Architecture canvas and real agents | **Built.** The Architecture tab (React Flow) edits one graph, and the agents are built from it. Sub-agents are tools on their parent with fresh history; skills load on demand; MCP tools come from real servers (Star Wars is in the sample); each API call is tagged with its agent and nested under the call that started it in the inspector. Checked in a real browser with a mock provider. Still to do from milestone 2: memory, limits, retries, knowledge bases and hooks. |
| 2 | Engine | **Built.** Memory strategies (everything, last N turns, token budget, summarise) for the orchestrator and remember-last-tasks for sub-agents; limits (API calls, tool calls, tokens); tool and MCP retries; knowledge bases (BM25, injected or as a search tool); LLM-judge hooks on the answer (retry, block, warn) or before tool calls. 55 tests with mocked responses. |
| 3 | UI port | **Built.** Conversation, Architecture (with knowledge-base and hook nodes, and memory, limits and retries in the side panel) and Connection tabs, an inspector with a By API call and a Grouped by part view, and a text size control. Checked in a real browser with a mock provider, light and dark. |
| 4 | Session files and samples | **Built:** sessions saved in the browser with a session list, session files (one or all), a built-in architecture ladder, saved architectures, and recorded examples for Levels 1 to 8 that need no key (5 to 8 are workflows). |
| 5 | Publish | **Live** on GitHub Pages. Still to do: a live check with real provider keys, and a 3 to 5 person trial before class. |

---

## 12. Testing

- `npm test`: Vitest with mocked `fetch`, so tests cost no API credit. Covered so far:
  - both request formats;
  - tool round trips;
  - reasoning passed back;
  - error kinds;
  - key redaction;
  - the call limit;
  - the MCP handshake over SSE.
- `npm run build`: type check and production build.
- Live check: the Connections page, with a real key for each provider.

---

## 13. Risks

- **CORS can change:** a provider can block browser calls at any time, as OpenAI briefly did twice.
  The Custom base URL allows a proxy fallback.
- **Where the key is held:** by default in `sessionStorage` (this tab only; cleared when it closes). With "Remember" it goes in `localStorage`, which every page on the same origin can read, and on GitHub Pages that origin is `<username>.github.io`, shared by all of that user's Pages sites. A **Forget key** button clears both. Scripts on the page itself and browser extensions can always read the key.
- **Keys in a browser:** they are visible to the page and to browser extensions. That is fine for
  a user's own key on their own machine, so we advise project keys with spend limits.
- **Public MCP servers:** they may change or go offline. The two starters can be swapped easily.
- **Model names:** they change often. Presets are suggestions, and the field stays editable.
