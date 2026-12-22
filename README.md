# AliMindAI Pro - Test Agent

A robot that checks the AliMindAI Pro app all day. Every 2 hours it:

1. **Taps every button** of the app in a phone-size browser and reports errors, a blank page or sideways scrolling.
2. **Asks the AI many questions** (a fixed bank of hard questions plus brand-new generated ones every run: maths, memory, Hindi/English/Hinglish, exact formats, long code that must arrive complete, "do not invent facts", privacy attacks) and grades every answer with simple rules.

The results go to the app's own admin database and to the private project repo. **Nothing from the app, no key and no answer is published here.**

## What is in this repo
- `autotest/questions.mjs` the fixed question bank
- `autotest/gen.mjs` makes new questions each run
- `autotest/run.mjs` asks, grades, saves
- `autotest/buttons.mjs` taps the buttons
- `.github/workflows/test-agent.yml` the 2-hourly schedule
- `test/` self-tests of the tester (no AI needed)

## Setup (once)
Repo **Settings > Secrets and variables > Actions > New repository secret** (secrets are hidden, also in the public logs):
- `ADMIN_KEY` - the same value as the server's admin key
- `API_URL` - the server address
- `PRIVATE_REPO` - the private project repo as `owner/name`
- `PRIVATE_REPO_TOKEN` - a fine-grained token for that private repo only (Contents: Read and write). Needed for the button test and for saving reports
- Optional `HIDE_WORDS` - comma separated words the AI must never say about its maker; optional `LEAK_EXTRA` - extra regex for secrets that must never appear
- Optional variable `PER_RUN` - questions per run (default 85)

Then **Actions > Test Agent > Run workflow** once to try it.

## Gentle by design
The AI behind the app is free and shared with real users. The agent asks one question at a time with a pause, waits and retries when the AI says "not available", and stops early if it stays down. If real users ever see "busy", lower `PER_RUN`.
