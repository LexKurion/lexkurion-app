# LexKurion App

One GitHub App that checks pull requests with the LexKurion open-source developer tools. Install it once. There is no workflow file to write.

> **Status:** not open for installation yet. The code is tested, and the hosted App is being set up.

Each tool runs only when a pull request changes a file it knows, and reports its own check with notes on the changed files.

| Check | Runs when a pull request changes | Looks for |
| --- | --- | --- |
| [pg-deploycheck](https://github.com/LexKurion/pg-deploycheck) | PostgreSQL migrations | Statements that lock tables or delete data |
| [mcp-safeproxy](https://github.com/LexKurion/mcp-safeproxy) | MCP configs, such as `.mcp.json` | Secrets written in the file |
| [edgeflag](https://github.com/LexKurion/edgeflag) | `flags.json` | Invalid flags and risky changes, compared with the base branch |
| [hookvault](https://github.com/LexKurion/hookvault) | `hookvault.json` | Invalid settings and secrets written in the file |
| [tracegate](https://github.com/LexKurion/tracegate) | `tracegate.config.json` and `traces/*.json` | AI agent runs that break your rules or got worse |

## Results

- **Failure:** at least one error.
- **Neutral:** only warnings, or something could not be checked. GitHub lets a neutral check pass, even when the check is required.
- **Success:** everything was checked and nothing was found.

## Turn a tool off

Every tool is on by default. To turn one off, add `.github/lexkurion.json` to your base branch:

```json
{ "tools": { "edgeflag": false } }
```

The App reads this file from the base branch, so a pull request cannot turn off its own checks.

## Permissions

| Permission | Why |
| --- | --- |
| Contents: read | Read the changed files |
| Pull requests: read | Know when a pull request opens or changes |
| Checks: write | Report the results |

The App cannot change your code. See [PRIVACY.md](PRIVACY.md) for what happens to your data.

## Known limits

- GitHub lists the first 300 changed files of a pull request. The App says so when it reaches that limit.
- The App reads up to 43 files per pull request, and files of up to 1 MB. It names the files it did not check.
- GitHub's "Re-run" button does nothing on pull requests from forks. Push a commit instead.
- hookvault's server and mcp-safeproxy's firewall keep running next to your own software, so they are not part of the App. The App checks their config files.

## Add a tool

1. Write `src/tools/<name>.ts`, which exports a `Tool` (see [`src/tool.ts`](src/tool.ts)): the files it matches and the check to run.
2. Add it to the list in [`src/tools/index.ts`](src/tools/index.ts).
3. Add a risky sample to `RISKY` in `test/fake-github.ts`, and a row to the table above.

## Development

Needs Node.js 22.18 or newer.

```bash
npm ci
npm run typecheck
npm test
```

`npm test` also runs the App in Cloudflare's own runtime, against a fake GitHub.

### Run your own copy

1. Change `routes` in `wrangler.jsonc` and the addresses in `scripts/register.ts` to your own.
2. `npm run register <organization>` opens GitHub's form already filled in, and saves the keys to `.secrets.json`.
3. `npx wrangler deploy`, then `npx wrangler secret bulk .secrets.json`.
4. Delete `.secrets.json`.

## Support

Open an [issue](https://github.com/LexKurion/lexkurion-app/issues) or write to contact@lexkurion.com. Please report security problems by email, not in an issue.

## License

MIT
