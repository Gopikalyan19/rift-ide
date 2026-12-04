# Host Rift on Oracle Cloud (free, always on)

This puts all of Rift (editor, terminal, agents, autocomplete) on a free Oracle Cloud server, with HTTPS.
You open one address from any browser or phone and log in with your access token. Vercel isn't needed:
the server serves the frontend too.

**What you get:** an Ampere (ARM) VM with up to 4 CPU cores and 24 GB of memory in Oracle's *Always Free* tier,
a free HTTPS certificate (Caddy + Let's Encrypt), and Rift running in Docker, restarting by itself.

**Time:** about 30–45 minutes the first time.

> Oracle's free-tier limits and rules change now and then. Check the current ones on Oracle's site while you sign up.

---

## 1. Create the Oracle Cloud account

1. Go to **https://www.oracle.com/cloud/free/** → **Start for free**.
2. Pick your **home region** carefully. It can't be changed later, and free ARM servers sometimes run out in busy
   regions, so a region near you that isn't the busiest is a good choice.
3. Oracle asks for a card to verify you. Always Free resources don't charge it.

## 2. Create the server

1. In the console: **☰ → Compute → Instances → Create instance**.
2. **Name:** `rift`.
3. **Image and shape → Edit:**
   - Image: **Canonical Ubuntu 24.04** (or 22.04).
   - Shape: **Change shape → Ampere → VM.Standard.A1.Flex**, set **2 OCPUs and 12 GB memory**
     (Always Free covers up to 4 OCPUs / 24 GB in total).
4. **Networking:** keep "Create new virtual cloud network" and "Assign a public IPv4 address".
5. **SSH keys:** choose **Generate a key pair** and **download the private key** (`ssh-key-….key`). Keep it safe.
6. **Create.** If you see *Out of host capacity*, try another availability domain in the same form, or try again later.
7. When it's running, copy its **Public IP address** (for example `129.146.10.20`).

## 3. Open ports 80 and 443

Two firewalls need opening: Oracle's network and the server's own.

**Oracle's network:** on the instance page, click the **subnet** → **Security Lists → Default Security List →
Add Ingress Rules**. Add two rules, both with Source CIDR `0.0.0.0/0`, IP protocol TCP:
destination port **80**, and destination port **443**.

**The server's firewall** comes in the next step, once you're logged in.

## 4. Log in to the server and install Docker

On your Windows computer, open **PowerShell** in the folder with the downloaded key:

```powershell
ssh -i .\ssh-key-XXXX.key ubuntu@129.146.10.20
```

(If Windows says the key's permissions are too open, right-click it → Properties → Security → Advanced → Disable
inheritance → remove everyone except yourself.)

Then, **on the server**:

```bash
# the server's firewall: Oracle's Ubuntu images only allow SSH until you open these
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
exit
```

Log in again with the same `ssh` command (so the `docker` group applies).

## 5. Get Rift and set it up

```bash
git clone https://github.com/Gopikalyan19/rift-ide.git
cd rift-ide

# DOMAIN: a free name for your IP (sslip.io turns 129-146-10-20.sslip.io into 129.146.10.20)
# RIFT_TOKEN: the password every device uses to log in. Long and random.
printf 'DOMAIN=%s.sslip.io\nRIFT_TOKEN=%s\nGIT_NAME=%s\nGIT_EMAIL=%s\n' \
  "$(curl -s https://ifconfig.me | tr . -)" "$(openssl rand -hex 24)" "Your Name" "you@example.com" > .env
cat .env        # note the DOMAIN and RIFT_TOKEN
```

If the repository is private, GitHub asks you to sign in. Use a
[personal access token](https://github.com/settings/tokens) as the password.

**Optional: API keys** for the API models (Gemini, Claude, OpenAI…):

```bash
cp server/.env.example server/.env
nano server/.env      # add GEMINI_API_KEY=… etc., then Ctrl+O, Enter, Ctrl+X
```

## 6. Start Rift

```bash
docker compose up -d --build
```

The first build takes about 5–10 minutes. Then open **`https://<your DOMAIN>`** (for example
`https://129-146-10-20.sslip.io`). The first visit can take half a minute while Caddy gets the certificate.

Log in with your **RIFT_TOKEN**. To add your phone: click the **person icon** (bottom left) → **Connect Your Phone…**
and scan the QR code. The phone is logged in for 30 days.

## 7. Sign in to Claude Code (optional)

Claude Code comes installed in the server. Sign it in to your Claude subscription once:

```bash
docker compose exec -it rift claude auth login
```

It prints a link. Open it in your browser, sign in, and paste the code it shows back into the terminal.
After that, **Claude Code** appears under Agents in Rift's Agent panel.

(Antigravity isn't included on the server. Use Claude Code or an API model there.)

## 8. Your projects

Rift's workspace on the server is a Docker volume. Open Rift's terminal and clone what you need:

```bash
git clone https://github.com/you/your-project.git
```

Commit and push from the Git panel or the terminal as usual.

---

## Everyday commands (on the server, in `~/rift-ide`)

| What | Command |
|---|---|
| Update Rift | `git pull && docker compose up -d --build` |
| See logs | `docker compose logs -f rift` |
| Restart | `docker compose restart rift` |
| Stop | `docker compose down` (your files stay) |
| Change the token (logs every device out) | edit `RIFT_TOKEN` in `.env`, then `docker compose up -d` |
| Back up the workspace | `docker run --rm -v rift-ide_workspace:/w -v "$PWD":/b alpine tar czf /b/workspace.tgz -C /w .` |

## Keep it safe

- **The token is a password to a shell on your server.** Anyone with it can run anything there. Only put it on your
  own devices, and change it if it leaks.
- Only ports 80 and 443 (Caddy) and 22 (SSH) are open. Rift itself isn't reachable directly.
- Keep the server updated now and then: `sudo apt update && sudo apt upgrade -y`.
- Oracle may reclaim Always Free servers that sit idle for a long time. Check Oracle's current policy. Using Rift
  regularly, or upgrading the account to Pay As You Go (still free within the limits), avoids that.

## Troubleshooting

| Problem | Fix |
|---|---|
| The page doesn't load at all | Check both firewalls (step 3 and the `iptables` lines in step 4). `docker compose ps` should show both containers *running*. |
| Browser warns about the certificate | Caddy couldn't get one yet: ports 80/443 must be open and DOMAIN must match the server's IP. See `docker compose logs caddy`. |
| "That token isn't right" | Use the exact `RIFT_TOKEN` from `.env` (`cat .env`). |
| Terminal or agents disconnect | `docker compose logs rift` shows why. `docker compose restart rift` usually helps. |
| Out of host capacity when creating the VM | Try another availability domain, fewer OCPUs, or again later. |
