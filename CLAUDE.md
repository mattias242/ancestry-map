# Working agreements

- **Trunk-based.** Commit straight to `main`, in small steps that each leave the tests green.
  No feature branches, no pull requests. Pull before you push; never force-push.
- **TDD.** Write the failing test first, see it fail, then make it pass.
- **BDD.** Describe behaviour as scenarios with `feature` and `scenario` from `test/scenario.mjs`, and
  Given / When / Then comments in the body.
- **No family data.** The repository is public. Trees and screenshots stay out of it, and so do names
  and places taken from a real tree; tests only use the invented family in `web/example.gedcom.txt`.
  Look at `git status` before each commit.
- **The file stays in the browser.** Never send the file, or more of a tree than one question needs.
  The one exception is `web/app/lookup.mjs`: when the user presses a search button for one person, that
  person's and the closest family's names, years and parish or county go through `web/_worker.js` to
  the archives named beside the button (Riksarkivet, Digitalarkivet, Open Archives, WikiTree). A new
  receiver must be named there too. Nothing about anyone who may be alive, nothing without a press, and the
  server stores and logs nothing. Do not loosen `connect-src` or `form-action` in `web/_headers`.

# Running things

- `npm test` runs every scenario, the browser ones too. It must be green before a commit; CI runs the
  same on every push to `main`, and `python3 -m unittest tools.test_tools` for the data scripts.
- `web/` is the site, without a build step. `web/data/` is made by `tools/`; never edit it by hand.
- API keys never go in the repository or a chat: they are secrets of the Cloudflare Pages project.
