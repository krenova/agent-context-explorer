<img src="public/favicon.svg" width="64" height="64" alt="">

# Agent context explorer

A teaching tool that shows, API call by API call, exactly what a multi-agent system sends to
and receives from the LLM. It runs entirely in the browser: no backend, no server to host.
Each user brings their own API key, which goes only to the provider they choose.

## Run locally

```
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (mocked responses, no API credit)
npm run build      # production build in dist/
```

## Publish on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repository: Settings > Pages > Source: **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`. The site appears at
   `https://<username>.github.io/<repository-name>/`.

## Style

Colours, type and icons follow `STYLE.md`: greys, one accent, and part colours shown only as small dots.

## Status

Built: OpenAI and Anthropic formats (MiniMax and OpenRouter presets); an editable Architecture canvas
that drives real agents, with sub-agents, skills, built-in tools, real MCP servers, knowledge bases and
hooks of three kinds (an LLM judge, deterministic rules, or JavaScript in a sealed sandbox, with "Write it for me" and a Test box); memory strategies, run limits and retries; a Conversation tab with turn buttons and a
context inspector (by API call, or grouped by part); sessions that save themselves in the browser, with a session list to switch, duplicate, rename, delete or download one or all (API keys are never included); live progress while a turn runs (streamed thinking, a step list of tool calls, sub-agents and hooks, and the answer as it is written); answers rendered as Markdown with LaTeX maths and mermaid diagrams; a Settings panel (gear, top right) for the connection, generation settings and appearance (light, dark or auto, accent colour, text size); a responsive layout for phones, tablets and desktops; an Architectures menu with a built-in ladder (persona, tools, skills and knowledge, sub-agents, a workflow with a loop, a router, a team step, parallel branches, optional MCP) and your own saved architectures; one kind of canvas, a flow from Start to End (the simplest is one agent node; an orchestrator is an agent node with sub-agents), with workflows as directed graphs (agent nodes that can have their own sub-agents, routers, parallel branches with a Join, conditional arrows, loops with a step cap, and variables passed between steps); recorded examples for each level that run with no API key; a front page for first-time visitors (Guide button to return). Tested with mocked providers. See `PLAN.md`.

Not done yet: a run against real provider keys.

## Before class

1. Everyone needs their own API key with a monthly spend limit.
2. Do a 3 to 5 person trial first. Many students on one provider key or account can hit rate limits.
3. Check that the model you plan to use works from a web page (some providers block browser calls).
4. Tell students that "Remember the key" stores it in the browser; untick it on shared computers.
5. Students without a key can still follow along: Architectures, then "Open the example (no key)" on any level.
6. Sessions (conversations and architectures) are kept in the browser too. On shared computers, untick
   "Keep sessions on this device" in the session list, or use "Delete all" before leaving.

## Advice for students

Use a project API key with a monthly spend limit. Untick "Remember the key" on shared computers.
