# Cleanup proposal for the course track

This is a list for the owner to approve item by item. **Nothing in it has been deleted, moved or
changed.** Each item says what it is, why it looks unneeded, and the exact command that would remove
or fix it once approved. Items can be approved, refused or postponed one at a time.

| # | Item | What it is | Why it looks unneeded | Proposed action, after approval |
|---|------|------------|-----------------------|---------------------------------|
| 1 | `projects/system-design/VIDEO_STUDY_BRIEF.md` | The owner's original brief for the course track. Untracked, never committed. | Superseded by the spec `projects/system-design/docs/superpowers/specs/2026-12-04-course-track-design.md`, the plan `projects/system-design/docs/superpowers/plans/2026-12-04-course-track.md` and `projects/system-design/docs/course/video-map.md`, which carry every decision it asked for. | Keep it if it is the owner's own record. Otherwise `rm projects/system-design/VIDEO_STUDY_BRIEF.md`. |
| 2 | `_worktrees/course-105/` | The git worktree where chapter 105 was drafted. | Its branch is merged into `course-track` (merge commit `d08e81d`), so the folder is a stale second checkout with nothing uncommitted. | `git worktree remove _worktrees/course-105`, then `rmdir _worktrees` if empty. |
| 3 | Branches `course-104`, `course-105`, `course-106`, `course-107` | One drafting branch per chapter. | Each is merged into `course-track` with a merge commit, so `course-track` keeps their history. | After `course-track` is merged into `main`: `git branch -d course-104 course-105 course-106 course-107` (`-d` refuses to delete an unmerged branch). `course-105` is checked out in `_worktrees/course-105`, so deleting it works only after item 2 has removed that worktree; until then, delete the other three and leave `course-105`. |
| 4 | `projects/system-design/docs/course/briefs/brief-104.md` to `brief-107.md` | The instructions each chapter's drafting model was given. | A record of the process, not of the book; no reader or tool uses them. | Keep as history, or `git rm -r projects/system-design/docs/course/briefs`. |
| 5 | References to `DESIGN.md` in `projects/system-design/tools/fg.py` (line 1), `projects/system-design/tools/steps.py` (line 2), `projects/system-design/tools/tips.py` (line 1), `projects/system-design/tools/svg.py` (line 41) and `packages/book-kit/assets/figures.js` (line 4, "The full authoring rules are in DESIGN.md") | Comments that send the reader to "DESIGN.md section 4" for the figure rules. | No `DESIGN.md` exists anywhere in the repository. `FIGURES.md` is a per-chapter figure inventory, not the rules those comments mean. | Not a deletion: either restore a short design note with the figure rules, or edit the five comments to describe the rule in place. |
| 6 | `.superpowers/sdd/2026-12-04-course-track/` | The git-ignored working folder of the implementation run: progress ledger and review packages. | Useful until the final review is done; after that the git history is the record. | After the final review and the owner's report: `rm -r .superpowers/sdd/2026-12-04-course-track`. |
| 7 | `projects/system-design/docs/course/mapping.md` | The working map from the video's shop to ours. It says of itself that it is not published. | Its decisions now live in the code (`shop.ts`, `contract.ts`) and in `video-map.md`. | Keep: the briefs and `video-map.md` cite it, and it is the place to record the shop's final name. Listed here only so the owner decides. |

## Not proposed

- `code/10N-course-*/random.ts`, `sim.ts`, `contract.ts`, `world.ts` and `shop.ts` repeat in six folders.
  This is deliberate: each folder stands alone, and `test108.ts` fails if a copy drifts.
- The 18 files that `code/108-course-one-order/` copies from chapters 103 to 107 (17 step files and
  `order-core.ts`) are deliberate for the same reason, and `test108.ts` checks each copy. It also checks
  that `order-core.ts` is identical in all five folders that hold one.
- The shop is named A'xoShop in the code, the six chapters, the about page and `mapping.md`. The
  briefs and the plan still say `SHOP_NAME_TBD`, and the spec speaks of a placeholder name: they
  record the work as it was done, so they are left as they are.
