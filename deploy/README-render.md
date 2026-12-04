# Host Rift on Render (free, no credit card)

Rift runs on Render's free plan with HTTPS at an address like `https://rift-abcd.onrender.com`. You open it from
any browser or your phone and log in with your access token.

**Know the free plan's limits first:**

| Limit | What it means for you |
|---|---|
| **The disk is wiped** when the server sleeps, restarts or redeploys | Your project lives on **GitHub**. Rift clones it on every start, and you **commit and push** your changes. Unpushed changes are lost. Chat history and Undo checkpoints also reset. |
| **Sleeps after 15 minutes** without visitors | The next visit wakes it in about a minute. Open the address and wait. |
| **512 MB memory**, a small share of CPU | The editor, terminal, autocomplete and API models fit. Big builds or many tools at once may be slow or run out of memory. |
| **750 free hours a month** | Enough for one server running all month. |

Claude Code's sign-in isn't kept between restarts, so on Render use an **API model** (a free Gemini key works) in the
Agent panel. Antigravity isn't available there.

**Time:** about 20 minutes the first time.

---

## 1. Get Rift into your own GitHub

Render deploys from a repository you control. Open **https://github.com/Gopikalyan19/rift-ide** and click **Fork**
(top right) → **Create fork**. You now have `https://github.com/<you>/rift-ide`.

## 2. Put your project on GitHub and make a token

1. Your project needs to be a GitHub repository, for example `https://github.com/<you>/my-site`. (New project?
   Create an empty repository on GitHub and add a README.)
2. Make a token so Rift can clone and push it: **https://github.com/settings/personal-access-tokens/new**
   - **Repository access:** *Only select repositories* → your project.
   - **Permissions → Repository permissions → Contents:** *Read and write*.
   - **Generate token** and copy it (it starts with `github_pat_`). Treat it like a password.

## 3. Create the Render account

Go to **https://render.com** → **Get Started** → **Sign up with GitHub**. No card is needed for the free plan.

## 4. Deploy with the Blueprint

1. In the Render dashboard: **New → Blueprint**.
2. Connect GitHub if asked, and pick your **rift-ide** fork.
3. Render reads `render.yaml` and asks for a few values:

   | Name | What to put |
   |---|---|
   | `WORKSPACE_REPO` | your project, e.g. `https://github.com/<you>/my-site.git` |
   | `GITHUB_TOKEN` | the token from step 2 |
   | `GIT_NAME`, `GIT_EMAIL` | the name and email your commits use |
   | `GEMINI_API_KEY` | optional: a free key from https://aistudio.google.com/apikey for the Agent panel |

4. **Apply**. The first build takes about 10 minutes; watch it under the service's **Logs**.

## 5. Log in

1. In Render, open the **rift** service → **Environment** → find **RIFT_TOKEN** → reveal and copy it.
   (Render made it randomly. This is the password for every device.)
2. Open the service's address (top of its page, `https://rift-….onrender.com`) and log in with the token.
3. Your phone: in Rift click the **person icon** (bottom left) → **Connect Your Phone…** → scan the QR code.

---

## Working on Render: push before you leave

Rift shows a reminder on its start page: **this server's files are deleted when it sleeps or restarts.**
When you've made changes, save them to GitHub:

- **Source Control** panel: write a message → **Commit**, then push from the terminal, or
- in Rift's **terminal**: `git add -A && git commit -m "My change" && git push`

Next time Rift starts, it clones the latest version again.

## Updating Rift

On GitHub, open your fork → **Sync fork → Update branch**. Render redeploys automatically.

## Safety

- The **RIFT_TOKEN** opens a shell on your server. Only use it on your own devices. To change it, edit it under
  **Environment** in Render (every device then logs in again).
- The **GitHub token** only has access to the repositories you picked in step 2.

## Troubleshooting

| Problem | Fix |
|---|---|
| The page takes long to load | The server was asleep. Wait about a minute. |
| The workspace is empty | Check `WORKSPACE_REPO` and `GITHUB_TOKEN` under Environment, then **Manual Deploy → Restart**. The **Logs** show "Couldn't clone …" when the URL or token is wrong. |
| `git push` asks for a password | `GITHUB_TOKEN` is missing or lacks *Contents: Read and write* on that repository. |
| "That token isn't right" | Copy **RIFT_TOKEN** again from Environment (no spaces). |
| The server restarts or a language server stops | It ran out of the 512 MB of memory. Close tabs or terminals you don't need. |
