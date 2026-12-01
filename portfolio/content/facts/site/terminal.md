---
id: site-terminal
tags: [terminal, commands, ls, cat, joke, cheatsheet, sudo, init, whoami, neofetch, prompt, disco, matrix, rainbow, fortune, superuser, sound, sounds, audio, mute, wake up, arch, architecture, notes, draw, doodle]
priority: 7
category: site
---

The home terminal opens with a `guest@dhruv:~$` prompt and a neofetch-style card: an ASCII sketchbook with a D on the cover beside short facts about Dhruv. It accepts real commands: help, about, projects, notes, arch, draw, contact, socials, ls, cat [file], open [file], clear, joke, skills, resume, cv, chat, feedback, guestbook, sign, stickers, cheatsheet, disco, sudo [cmd], init, whoami, neofetch, date, github, and linkedin. `whoami` answers `guest`, and `neofetch` reprints the card. `arch` renders a live system topology card with backend health status, `notes` jumps to the `/notes` Engineering Lab Notebook, and `draw` toggles Chalk/Pen Doodle Mode on the page. `ls` lists fake files such as about.md, projects.json, cropio.md, resume.pdf, contact.txt, and secrets.env. `cat` reads available files, `resume`, `cv`, and `open resume.pdf` open the Resume note on the about page, where the PDF can be downloaded, and `joke` uses JokeAPI.

Site interactions have lightweight, procedurally synthesized Web Audio sounds for page turns, chat, stickers, themes, terminal input, and modals. A sitewide speaker toggle mutes those sounds plus disco and Matrix music. It respects browser autoplay rules and quiets when the tab is hidden.

`sudo` commands are denied until the visitor earns every sticker. After root unlock, `sudo help` lists hidden commands and `sudo cheatsheet` shows sticker progress. Hidden commands include `sudo matrix`, `sudo rainbow`, `sudo fortune`, `sudo whoami`, and destructive `sudo reset yes`. The exact unlock trigger remains for visitors to discover.

`disco`, `disco yes`, `disco no`, and `disco off` are public commands. `disco` and `sudo matrix` require a second confirmation with `yes`; `no` aborts. Matrix mode persists across navigation and refresh, and only its on-screen `WAKE UP` or later escape button can dismiss it. Disco exits through `disco off` and stays dark.
