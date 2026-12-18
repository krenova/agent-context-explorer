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

## Status

Built so far: OpenAI and Anthropic formats (MiniMax and OpenRouter presets), a small agent loop with
calculator and clock tools, an MCP client, and a Conversation tab with turn buttons and a context
inspector that shows every API call exactly as sent and received. An editable Architecture canvas drives real sub-agents, skills and MCP tools. Next: memory, limits,
retries, knowledge bases, hooks and session files. See `PLAN.md`.

## Advice for students

Use a project API key with a monthly spend limit. Untick "Remember the key" on shared computers.
