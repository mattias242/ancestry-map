# Working agreements

- **Trunk-based.** Commit straight to `main`, in small steps that each leave the tests green.
  No feature branches, no pull requests. Pull before you push; never force-push.
- **TDD.** Write the failing test first, see it fail, then make it pass.
- **BDD.** Describe behaviour as scenarios with `feature` and `scenario` from `test/scenario.mjs`, and
  Given / When / Then comments in the body.
- **No family data.** The repository is public. Trees and screenshots stay out of it, and so do names
  and places taken from a real tree; tests only use the invented family in `web/example.gedcom.txt`.
  Look at `git status` before each commit.
- **The file stays in the browser.** Nothing may send any part of a tree anywhere. Do not loosen
  `connect-src` or `form-action` in `web/_headers`.

# Running things

- `npm test` runs every scenario, the browser ones too. It must be green before a commit; CI runs the
  same on every push to `main`, and `python3 -m unittest tools.test_tools` for the data scripts.
- `web/` is the site, without a build step. `web/data/` is made by `tools/`; never edit it by hand.
