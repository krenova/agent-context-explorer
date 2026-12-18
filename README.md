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

Milestone 1 (connections) is in place: OpenAI and Anthropic formats, MiniMax presets for both,
a calculator tool, a small agent loop and an MCP client, with a test page. See `PLAN.md`.

## Advice for students

Use a project API key with a monthly spend limit. Untick "Remember the key" on shared computers.
