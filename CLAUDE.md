# VirtualOffice

A desktop office where Claude agents build and improve a GitHub project.

**Asked to set up, install or use this office for a project?** Follow `SETUP.md` from top to bottom. Don't change files in this repository for that; a project's settings live in the project, in `.office/`.

**Asked to change the office itself?**

- `README.md` says how it works, and "Change it" says where things are.
- Nothing about one project belongs in this repository. What differs between projects is a setting in `lib/config.mjs`, explained in `SETUP.md`.
- `npm ci`, then `npm test`. The tests use no tokens. `setup.mjs` and what it imports run before packages are installed, so they may only use Node itself.
- The list of tools (`lib/tools.mjs`), the shared instructions and the map must be word for word the same for every agent, or Claude's reuse of stored instructions breaks and work costs far more.
- In text agents read, never write "on Polish" for the Polish switch. They took it for the language.
- Places in `public/scene.js` are measured in the pixels of `public/floor.webp`.
