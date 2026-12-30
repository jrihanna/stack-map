# Stack map

See what all your side projects run on. No sign-up and no email access.

Say "map my projects" and give it a folder. It finds each project's languages and services, guesses plans where the code gives them away, looks up when your domains expire, warns about `.env` and key files tracked by Git, and draws it all as a graph. To correct anything, just say so: "The recipe app is on the free Firebase plan."

## Install

In Claude Code 2.1.275 or later:

```
/plugin install stack-map --marketplace jrihanna/stack-map
```

**Needs:** an assistant that can run commands on your computer, such as Claude Code, and Node.js 18 or later. If Node is missing, the assistant offers to install it and asks first.

## How to use it

You use it by talking to your assistant. There are no commands to learn.

**1. Make your first map.** Name the folder that holds your projects. You can give more than one.

> Map my projects in C:\Projects

**2. Answer a few questions.** After the scan, it lists what it could not work out, such as which services you pay for. Answer in one line, or skip any of them.

> 1 yes, 2 pay as you go, 3 they share one account

**3. Open the graph.** It is saved as `stack-map.html` in the `.stack-map` folder in your home folder. Ask your assistant to open it, or open it in any browser.

- Circles are projects. Boxes are services, and orange boxes are shared by several projects.
- Drag to move, scroll or pinch to zoom, and press **Show all** to see everything again.
- Click a node to see what it connects to and where each detail came from.

**4. Correct anything.** Your corrections are kept when you scan again.

| To do this | Say something like |
|---|---|
| Set a plan | "The recipe app is on the free Firebase plan" |
| Add a cost and renewal date | "ElevenLabs costs me 22 US dollars a month and renews on 5 January" |
| Remove a service | "The recipe app doesn't use OpenAI any more" |
| Share one subscription | "Both apps use the same OpenAI account" |
| Add a domain | "lantern.example belongs to Lantern, and I bought it from Namecheap" |
| Rename or hide a project | "Call it Lantern" or "Hide the test project" |
| Join or split projects | "Those two folders are one project" |

**5. Ask about your projects.**

- "What renews in the next three months?"
- "What breaks if I cancel Firebase?"
- "Are any of my `.env` files in Git?"

**6. Keep it up to date.** It only runs when you ask. Say "update my stack map", then reopen or refresh the graph. It remembers your folders.

### Without an assistant

Download this repository, then run the scanner yourself:

```
node skills/stack-map/scripts/map.mjs scan C:\Projects
node skills/stack-map/scripts/map.mjs help
```

## What it reads, runs and sends

- **Runs:** its own Node scripts, in `skills/stack-map/scripts`. They have no dependencies and are not minified. Nothing runs in the background.
- **Reads:** the folders you name. From `.env` files it keeps variable names only, never values. It reads Git's file list to see whether secret files are tracked, but never opens key files.
- **Saves:** results and your corrections in `~/.stack-map` on your computer. It never changes your projects.
- **Sends:** your domain names, to the public RDAP registries (`data.iana.org` and the registry for each domain ending), to find expiry dates. Use `--offline` to turn that off. There is no tracking.
- **Your assistant** sees the results it reports to you, including folder paths and repository addresses.
- **Installs:** Node.js, only if it is missing or too old and you say yes.

## Limits

- It recognises about 50 services. Add more in `skills/stack-map/scripts/catalog.mjs`, or name one in chat.
- It cannot see prices. Costs and renewal dates come from you.
- The secrets check covers files Git tracks now, not old commits or keys written in code.
- Public domain records name the registrar, which may be a wholesaler rather than the shop you paid.
- Online-only cloud files are skipped and listed, not downloaded.

## Tests

`node --test tests/map.test.mjs`
