# AGENTS — sales-fliers-scraper

Vercel hosts this app at `https://sales-fliers.vercel.app` from
`git@github.com:mildew/sales-fliers-scraper.git` — **`master` auto-deploys to
production**. There is no local service and no dashboard card.

## Always ship

1. Run the checks: `npm test`, `npm run typecheck`, `npm run build`.
2. Commit the change.
3. Push `HEAD` to `master`.
4. Confirm the new Vercel deployment is `● Ready` (`vercel ls sales-fliers`).

b's `gh` account (`mocha444`) cannot write to `mildew/sales-fliers-scraper`.
The repo's push credential on this host is dev's SSH deploy key; from b push
with:

```bash
sudo -n env GIT_TERMINAL_PROMPT=0 \
  GIT_SSH_COMMAND='ssh -i /home/dev/.ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/home/dev/.ssh/known_hosts' \
  git -c safe.directory=/home/b/Applications/sales-fliers-scraper push origin HEAD:master
```

`vercel` CLI is logged in as `walnuts-9215`.

## Things that keep breaking

Store pages change their markup and date wording. `lib/probes.ts` uses a
generic date-range scanner (full/abbreviated months, `-`/`–`/`to`, optional
years, numeric and ISO ranges, nearest-to-today selection) rather than one
exact regex per store. Add any new markup shape to `lib/probes.test.mjs`
before changing the parser. Co-op falls back to its last cached date range if
parsing fails.
