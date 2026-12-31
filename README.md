# VirtualOffice

**Give Claude one link, and it sets up an office of AI agents for your project.**

<img src="docs/images/demo.webp" alt="Everyone walks into the pixel-art office, an idea is approved, builders work on it, and the finished work is merged" width="560">

Open [Claude Code](https://claude.com/claude-code) in your project's folder, on your own computer, and say:

> Read https://github.com/Jwshin10/VirtualOffice and set up the office for this project.

Claude looks at your project, writes the settings, asks about anything it had to guess, tests them and installs the office. It works for apps, websites, libraries and games made in code. [What you need](#put-it-to-work-on-your-project)

Then a team of Claude agents works in a pixel-art office on your desktop. They find ideas, and once you approve one they build it, check it, review it and hand you a finished pull request. You decide on every idea and on every merge.

![The office on a working day, with two ideas waiting for an answer](docs/images/office.webp)

The pictures show an office for a made-up recipe app. Yours carries the name of your project.

### Where it came from

I saw an AI office in a TikTok video, gave the video to Claude and asked for one of my own. The first attempts were slow, or the agents got things wrong. It took several rounds of fixing before it worked well. This is the version that did, and Claude can set it up for any project on GitHub that fits the list below.

## Put it to work on your project

Open [Claude Code](https://claude.com/claude-code) in your project's folder, on your own computer, and say:

> Read https://github.com/Jwshin10/VirtualOffice and set up the office for this project.

Claude follows [SETUP.md](SETUP.md): it looks at your project, writes two small files with its settings and rules, asks you about anything it had to guess, and tests everything. Then it gives you:

1. **What the office can and can't do for your project**, in two short lists made for it.
2. **Suggestions for making the office fit your project better**, such as other topics for ideas, a specialist on the team or an extra check. Claude builds the ones you approve, and only for this project.

After that the office is on your desktop. For more improvements later, open Claude Code in your project again and say:

> Read https://github.com/Jwshin10/VirtualOffice and suggest how this project's office could fit it better.

> **If you are Claude:** go to [SETUP.md](SETUP.md) and follow it from top to bottom. If the project already has an office and the owner wants to improve it, start at "Later" there.

**You need**

- A project on GitHub that you may push to, with at least one commit. Any language works. JavaScript, TypeScript, Python, Go, Rust, Flutter, .NET, Gradle and Maven projects are recognised by themselves; for others, Claude fills in the commands.
- Claude Code, signed in on your computer. The office works only with Claude, and its work counts toward your Claude plan.
- [Node.js](https://nodejs.org) 22 or newer, [Git](https://git-scm.com), and Microsoft Edge or Google Chrome for the window.
- Windows 10 or 11, where it was made and is used. It should also run on a Mac, but has had little use there.

## One office for each project

Every project gets its own office, with its own desktop icon, people, chats, notes and history. Several can be open at the same time. They share one thing: the limits of your Claude plan.

| Where | What is there |
| --- | --- |
| `.office/` in your project | `config.json`: name, areas, how to install and check, what is sensitive. `brief.md`: what every agent must know |
| `VirtualOffice-<project>` in your user folder, only if you approved changes to the office itself | This project's own version of the office. `CUSTOM.md` in it lists the changes. Updates of the plain office leave it alone |
| `.agent-office/owner--repository` in your user folder | The installed office, its saved history and its own copy of the project |

The office never touches the files you have open. Its copy is outside your project on purpose, and away from OneDrive, which would try to sync thousands of package files.

To change the settings or update the office, see [Later in SETUP.md](SETUP.md#later).

## The window

The app starts with an empty office. Press **Open the Office** and everyone walks in; nobody works before that. When you close the window it asks "Close the Office?". After a yes everyone walks out and the app closes. A job under way is saved and goes on when you open the office again, but a talk or a plan in the middle is lost. Closing the window a second time, while they walk, closes it at once. The computer stays awake while someone works and the window is on screen; if you minimise it, your normal sleep settings apply.

The window is Edge or Chrome showing only the office, with its own settings folder, so it doesn't mix with your normal browsing. The office talks to it over private pipes. There is no localhost, and the window can't load any other site. There is no program file of our own because Smart App Control in Windows 11 blocks programs without a paid signature. If something goes wrong, `office.log` in the office's folder says more.

## How work moves

<img src="docs/images/ideas.webp" alt="Two ideas with the board's votes, and buttons to approve or turn them down" width="294" align="right">

1. **An opening check** tries what a job needs: git, a copy of the repository, sending to GitHub, the Claude sign-in and disk space. Nothing starts until those work.
2. **Theo finds ideas, and you say yes or no.** Every idea waits under Ideas, big or small, three at a time. He looks for more once you have answered most of them. The board of directors (Vera, Otis and June) adds a vote and one sentence each, but you decide and nothing waits for them. After your yes, nobody asks you again about code or commands.
3. **A builder takes it** at their own desk, a copy of the repository with the packages already installed. Two people never work on the same part of the project at once.
4. **Checks and a review run at the same time.** If something is wrong, the same builder fixes it, up to two more times.
5. **It goes to GitHub as a pull request.** Press **Merge** under Work when you like it. The office waits for GitHub's checks, then merges exactly the version you saw. Nothing is merged without that button, and no agent can press it. If the main version changed in the same places meanwhile, a builder sorts it out and you are asked again. If a change touches something sensitive (the files you listed as sensitive, such as the database, sign-in or packages), it waits for your yes first, unless you approved it as a big feature.

The **Build / Polish** switch changes which ideas you get. On Build they are new features. On Polish they improve what exists; something new is fine when it makes an existing feature better or safer. What you approved or asked for is done on either.

No new ideas come while five finished pieces wait for you. All new work waits when a plan limit passes the stop line. **Autopilot off** stops Theo from looking for ideas by himself; work you approved goes on.

## The rooms

| Room | What you see there |
| --- | --- |
| Lobby | Mina's desk, new employees arriving, and one parcel for each idea (pink ribbon) or finished piece of work (cream ribbon) waiting for you. Gus carries them in, and out again once you have dealt with them |
| Coding Department | Builders at work on what the project does and how it looks, and reviewers checking it. Sonnet writes and Opus reviews, unless you change that in Settings |
| Marketing & Research | Reports, words and launch plans, and Theo's own desk |
| Conference Room | The meetings you call. Without one, Theo planning and the board meeting. Everyone else talks with you from wherever they are |
| Break Room and lobby | Whoever is free: with a coffee, asleep on a sofa, at the arcade, dancing, or on a stroll |

Only people at work hold a desk. When a room is full, they take a free seat in another one.

Outside, a day passes in 24 minutes: the office opens at seven in the morning, and the sky and the city go through day, sunset and night. The clock at the top says **Office time**, and the one on the lobby wall agrees with it. It is only for looks. Chats, jobs, usage and plan limits run on your real time. In Settings you can let the city follow your real time instead.

![The office late at night, seen from outside](docs/images/night.webp)

## Talking to people

Choose anyone in **Talk to**. Mina is the manager: tell her what you need and she gives it to the right person. Everyone else answers for themselves. Someone who is working hears you at their next step and can change course.

Under **Talk**, each person has a chat with just the two of you. The groups are Everyone, Board and Theo, and one for each department. News, such as finished work, goes to Everyone. When you write in a group, one quick run on the lightest model speaks for up to three members who have something to add, so a group costs about as much as a word with Mina. If the answer is in the code or on the web, one member looks and answers there. Asking a group for work starts it, except in Board and Theo, where you can ask for new ideas.

## Meetings in the Conference Room

![Five people around the table, working out timers for a recipe app](docs/images/meeting.webp)

For working out one idea properly. Click the Conference Room, or open it under **Talk**, and choose who should come: one person, a few, or a whole group. You can also just say it, to a person, in a group or to Mina: "come to the conference room". There are twelve chairs.

- **They stay until you let them leave**, one by one or all together. Until then they get no work, and Theo looks for no ideas while he is in there. The meeting is still there after you close and open the office.
- **Someone at work finishes first** and then comes. **Bring them now** puts a builder's work aside; it is saved, and they go on with it after the meeting.
- **They only plan.** They talk, read the code and look on the web, but can't change anything or start work. One agent run speaks for everyone at the table, so a full room costs about as much as a small one.
- **Write the proposal** turns the meeting into a card under Ideas: what it is, what you settled, what is still open, and the steps. It is on top of the usual three ideas and waits for your yes like any other. Go on talking and ask again to get a new version in its place.

While you hold a meeting, the board gives its views on ideas from wherever it is.

## Hiring

Mina can hire up to six specialists, for one task or until you let them go. Tell her a name and the new person gets exactly that name, in any language; otherwise the agent who brings someone in makes one up. No two people here share a name, and names that were here lately are not used again soon. She can let them go too. An employee with nothing to do uses no tokens. Core members always stay.

The team shares one notebook: short lessons, and a note from each builder for whoever works on that part next. You can read it under Notes and remove a line.

## The meters

- **5-hour and weekly limits** are your real Claude plan limits, as percentages. They include everything you do with Claude, not only the office. New work waits once one passes the stop line (60% unless you change it).
- **Usage** counts the tokens this office used today, in the last 7 days, in the last 30 days, or since the count began. They limit nothing. Text that Claude reads again from its cache is much cheaper, so it is shown apart.

Work already under way may finish, so it can go a little past the line. The plan limits come from a part of the Claude Agent SDK that is marked experimental. When they can't be read for an hour, new work waits and the office tries again every few minutes. **Work without it** goes on without the stop line until they can be read again.

An `ANTHROPIC_API_KEY` on the computer is ignored, so work uses your plan and not pay-per-token billing. Set `OFFICE_USE_API_KEY=1` to use the key.

## What agents can't do

Commands run without asking you, after Claude's automatic safety check. Agents can't push, merge or publish, and the app keeps your GitHub sign-in, and the usual keys for publishing and hosting, away from them. Only the office itself sends a finished branch, and only your click merges one.

They do run on your computer, as you. This is not a sandbox, so use the office for projects and settings you trust, and keep passwords and keys out of the project.

## Change it

Settings of one project belong in its `.office/` folder. These change the office for all your projects:

| What | Where |
| --- | --- |
| People, names, manners | `lib/staff.mjs` |
| What each role is told | `lib/prompts.mjs` |
| What each role may run | `lib/agents.mjs`, `KINDS` |
| How work moves | `lib/office.mjs` |
| Meetings in the Conference Room | `lib/conference.mjs` |
| Desks, packages and checks | `lib/workspace.mjs` |
| The map of the code, and the languages it reads | `lib/map.mjs` |
| Pull requests and merging | `lib/github.mjs` |
| The settings of a project | `lib/config.mjs`, and `lib/detect.mjs` for the draft |
| Installing and updating | `setup.mjs` |
| Starting and closing the app | `app/start.mjs`, `app/main.mjs` |
| The window | `app/browser.mjs`, and `public/bridge.js` on the page's side |
| The floor and the people | `public/scene.js`, `public/people.js`, and `public/props.js` for rewards and small pictures |
| The picture of the rooms | `public/floor.webp` with the lights on, `public/floor-dark.webp` with them off (places in `scene.js` are measured in its pixels) |
| The city around the building | `public/city.webp` by day, `public/city-dark.webp` by night, both open where the sky is |
| The sky and the light at each hour | `public/daytime.js`, `SKY` |

`npm ci`, then `npm test` runs the tests. They use no tokens. The fonts are free to use under the [SIL Open Font License](public/fonts/LICENSE.txt).

## License

[MIT](LICENSE). The fonts have their own license, linked above.
