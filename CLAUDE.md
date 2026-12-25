# Working agreements

- **Trunk-based.** Commit straight to `main`, in small steps that each leave the tests green.
  No feature branches, no pull requests. Pull before you push; never force-push.
- **TDD.** Write the failing test first, see it fail, then make it pass.
- **BDD.** Describe behaviour as scenarios. A test class is a feature (`"""Feature: ..."""`), a test
  is a scenario (`"""Scenario: ..."""`) with Given / When / Then comments in the body.
- **No family data.** The repository is public. Trees, configs, maps and screenshots stay in the
  ignored files listed in `README.md`; tests and examples only use the invented family in `examples/`.
  Look at `git status` before each commit.

# Running things

- `python3 -m unittest discover -s tests -v` runs every scenario. It must be green before a commit;
  CI runs the same on every push to `main`.
