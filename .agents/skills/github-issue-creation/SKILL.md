---
name: github-issue-creation
description: Create a GitHub issue for the current repository through the gh CLI using the repository's issue template.
---

# GitHub issue creation

Use this skill when the user explicitly asks to create a GitHub issue for the current repository.

## Workflow

1. Inspect `.github/ISSUE_TEMPLATE` and read the applicable issue template before drafting the issue. Preserve its section names and required frontmatter conventions, including any default assignee when applicable.
2. Confirm the repository from `git remote -v` and use `gh issue create --repo OWNER/REPO` so the issue is created in the intended repository.
3. Check `gh auth status`. If authentication is missing or invalid, run `gh auth login -h github.com -p https -w` through the CLI and pause for the user to complete device authentication when required. Do not use browser automation as a replacement when the user requested CLI usage.
4. Draft only the issue content requested by the user. Keep the template's headings and omit template comments from the submitted body.
5. Use a temporary body file with `gh issue create --body-file` when the issue contains multiline Markdown or shell-sensitive characters. Do not leave the temporary file in the repository after successful creation.
6. Create the issue with an explicit title, body file, repository, and template-derived assignee if one is specified. The user's request to create the issue authorizes this external mutation; do not create additional issues, labels, milestones, or projects unless requested. This title should start with an all uppercase conventional commit tag, such as [FIX], or [CHORE]
7. Verify that `gh issue create` returned an issue URL. Report the URL and state that the issue was created. If creation fails, report the concrete blocker and do not claim success.

## Boundaries

- Do not modify source code or issue templates as part of issue creation.
- Do not infer a title or scope that materially expands the user's request; use a concise title grounded in the supplied context.
- Do not use the GitHub API or browser UI when the user specifically requests the CLI.
