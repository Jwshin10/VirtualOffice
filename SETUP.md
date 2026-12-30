# Setting up the office for a project

These are instructions for Claude Code. The owner of a project has asked you to set up this office for it, and you can do that by following this page from top to bottom. People can follow it too.

The office is a desktop app in which Claude agents build and improve one project on GitHub. You are not adding code to the project's own app. You write two small files in the project, `.office/config.json` and `.office/brief.md`, and install the office on the owner's computer.

## 1. Check that it can work

You must be running **on the owner's own computer**. In a cloud session you can still do steps 3 to 5 and hand the two files over as a pull request. Then the owner does steps 2 and 6 on their computer; give them the commands.

Check each of these and fix what is missing, asking the owner before you install anything:

- Windows 10 or 11, or macOS. It was made and used on Windows.
- `node --version` says 22 or newer.
- `git --version` works.
- Microsoft Edge or Google Chrome is installed. The office uses one of them as its window.
- Claude Code is signed in on this computer. The office uses the same sign-in, and its work counts toward the owner's Claude plan.
- The project is a git repository whose `origin` is on github.com, with at least one commit pushed, and `git push` works from its folder. The owner needs write access to it.

## 2. Get the office

Clone it once, outside the project and outside any synced folder such as OneDrive. If it is already there, pull instead.

```sh
git clone https://github.com/Jwshin10/VirtualOffice "$HOME/VirtualOffice"
```

One clone serves every project. In the commands below, `<office>` is that folder and `<project>` is the project's folder.

## 3. Make a draft

```sh
node "<office>/setup.mjs" draft "<project>"
```

This writes `.office/config.json` and `.office/brief.md` in the project. It recognises JavaScript and TypeScript, Python, Go, Rust, Flutter, .NET, Gradle and Maven, and fills in how to install packages and which checks to run. For anything else those lists are empty and you fill them in. Every `TODO` is yours to replace.

## 4. Fill in `config.json`

Read the project first: its README, any `CLAUDE.md` or `AGENTS.md`, the folder layout and the CI workflows. Then correct the draft. A finished one looks like this:

```json
{
  "name": "Recipe Box HQ",
  "project": "Recipe Box",
  "about": "a web app for sharing recipes with family",
  "base": "main",
  "areas": ["recipes", "search", "shopping list", "family", "sign-in", "settings", "style"],
  "install": [
    { "in": ".", "run": "npm ci", "files": ["package.json", "package-lock.json"], "keep": ["node_modules"] }
  ],
  "checks": [
    { "name": "Types", "in": ".", "run": "npm run typecheck" },
    { "name": "Tests", "in": ".", "run": "npm test", "for": ["src/", "tests/"] }
  ],
  "map": ["src"],
  "quickTest": "npx vitest run <files>",
  "commands": ["npx vitest run"],
  "tryIt": "in the browser, after npm run dev",
  "sensitive": ["package.json", "package-lock.json", "src/db/migrations/", "src/auth/"],
  "publishes": ["src/"],
  "afterMerge": "Merging also puts it on the website."
}
```

| Setting | What it is |
| --- | --- |
| `name` | The name of the office, on its window and desktop icon. Different for each office on one computer |
| `project` | The name of the project, as the owner says it |
| `about` | What it is and for whom, in a few words that fit after "Recipe Box is …" |
| `areas` | Five to twelve parts that can be worked on at the same time. Two builders never work in one area at once. "other" is added by itself |
| `base` | Optional. The branch that work starts from and goes back to. Without it, the main branch on GitHub |
| `install` | Optional. How a fresh copy gets its packages. `run` is the command and `in` the folder. It runs again when one of `files` changes. `keep` names folders it makes, which stay between jobs and are never committed |
| `checks` | Optional. What must pass before the owner sees a change. `for` limits a check to changes in those folders or files; without it, it always runs. Each may take ten minutes, and all run at once |
| `map` | Optional. The folders whose files are listed for every agent. Without it, all code. Leave out generated code |
| `quickTest` | Optional. How a builder tests only the files they touched |
| `commands` | Optional. Beginnings of commands that builders run all day and that are safe. They skip Claude's safety review of each command. The checks are included by themselves |
| `tryIt` | Optional. How the owner tries a change |
| `sensitive` | Optional. Files and folders (ending in `/`) whose changes wait for the owner's yes before they go to GitHub: database, sign-in, payments, packages, deployment. `.office/`, `.github/` and `.claude/` are always included |
| `publishes`, `afterMerge` | Optional, and only together. If merging changes in these places publishes something by itself, the sentence that tells the owner so |
| `topics` | Optional. `{ "build": [...], "polish": [...] }`: what the ideas person thinks about in each round, one topic at a time. Leave it out at first |

Rules for commands (`install`, `checks`):

- They run in a fresh copy of the repository in another folder, without the project's `.env` files or anything else git ignores. Nobody is there to answer a question.
- They must end by themselves. No watch mode and no servers.
- Use the project's own scripts where there are any, and the same checks as its CI.
- When Windows needs another command, write `"run": { "windows": "gradlew.bat test", "other": "./gradlew test" }`.
- Leave out a check that fails on the main branch today, and tell the owner about it.
- **Never put a password, key or token in these files.** They are committed, and every agent reads the brief.

## 5. Write `brief.md`

Every agent reads the brief before every job, so it is the most important part. Replace the whole draft, including the DRAFT line, with 150 to 400 words of plain Markdown:

- What the project is, who uses it, and how far along it is.
- Rules that always hold. Ask the owner if you can't find any written down.
- How the code is laid out, and the conventions a newcomer would get wrong.
- What can't be tried in a fresh copy, such as anything that needs a secret, a real phone or a paid service.
- Which documents in the repository say more, and when to open them.

Write only what you found in the project or heard from the owner. The agents don't load the project's `CLAUDE.md`, so carry over the parts that matter. Don't list files; the office makes a map of the code by itself.

Then **show the owner both files in a few sentences** and ask about anything you guessed, above all `about`, `areas`, `sensitive` and the rules.

## 6. Test and install

```sh
node "<office>/setup.mjs" test "<project>"
```

This checks the settings, makes a separate copy of the project, installs its packages and runs every check once. It uses no Claude tokens. Fix what it reports and run it again until it says **All good**. Allow it several minutes the first time.

```sh
node "<office>/setup.mjs" "<project>" --no-open
```

This installs the office. On Windows its icon is on the desktop afterwards; on a Mac it prints the command that opens it.

Commit `.office/` to the project the way the owner likes changes to be made, for example on a branch with a pull request. The office works without that, but then the settings live only on this computer.

## 7. Tell the owner

- Open the office with the icon and press **Open the Office**. Leave opening it to them.
- Nothing is built until they approve an idea or ask for work, and nothing is merged without their click on **Merge**.
- The agents use their Claude plan. New work waits at 60% of a plan limit; Settings changes that.
- Which settings you guessed.

## Later

| To | Do |
| --- | --- |
| Change the settings | Edit `.office/`, close the office, run `node "<office>/setup.mjs" "<project>"` |
| Get a newer version of the office | Close every office, `git pull` in `<office>`, run `node "<office>/setup.mjs"` without a folder. It updates every office on the computer |
| Add another project | Steps 3 to 7 with its folder. Each project has its own office, icon, people, chats and history |
| Remove an office | Close it, delete its icon and its folder `owner--repository` in `.agent-office` in the user folder. Unmerged work that was not sent to GitHub is deleted with it, so ask first |

## When something goes wrong

- **The office opens but nothing starts.** Its opening check says what is missing: git, sending to GitHub, the Claude sign-in or disk space (5 GB).
- **There is a link instead of a Merge button.** Git has no saved GitHub sign-in for HTTPS on this computer. Run `git push` once over HTTPS and sign in. With an SSH remote the office can send work, but it needs that sign-in to open and merge pull requests.
- **It doesn't open.** `office.log` in the office's folder in `.agent-office` says why.
- **"That is the office itself".** You gave the folder of the office where the folder of the project belongs.
