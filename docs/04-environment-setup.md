# 4. Environment setup

Do this once. It takes about 1–2 hours, depending on download speed.

> **Current state of this laptop:** WSL and Python are available on Windows. Node, Git, Docker and Ollama
> aren't installed. Everything below gets installed **inside WSL Ubuntu**.

## 4.1 Install Ubuntu in WSL

Open **PowerShell as Administrator**:

```powershell
wsl --install -d Ubuntu
```

Restart if asked. Then open "Ubuntu" from the Start menu and create a Linux username and password.

Check it worked:
```powershell
wsl -l -v        # Ubuntu should show VERSION 2
```

## 4.2 Give WSL enough memory and enable mirrored networking

Create the file `C:\Users\Hello\.wslconfig` with this content:

```ini
[wsl2]
memory=10GB          # Ollama 7B model needs ~5 GB, leave room for Node + browser
processors=8
networkingMode=mirrored   # phone on same Wi-Fi can reach WSL ports directly
```

Apply it:
```powershell
wsl --shutdown
```
Then open Ubuntu again.

## 4.3 Install base tools (inside Ubuntu)

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y build-essential python3 python3-pip python3-venv git ripgrep curl unzip
```

### Node.js through nvm
```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.bashrc
nvm install 22
nvm alias default 22
```

### Git identity
```bash
git config --global user.name  "Your Name"
git config --global user.email "you@example.com"
git config --global init.defaultBranch main
git config --global core.autocrlf input
```

### Verify
```bash
node -v      # v22.x
npm -v
git --version
rg --version
python3 --version
```

## 4.4 Install VS Code on Windows (for building MyIDE)

1. Install VS Code from https://code.visualstudio.com.
2. Install the **WSL** extension.
3. In Ubuntu, run `code .` inside the project folder. VS Code opens connected to WSL.

## 4.5 Install Ollama (local AI). This can wait until step 10.

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen2.5-coder:7b       # ~4.7 GB: chat + agent
ollama pull qwen2.5-coder:1.5b     # ~1 GB: fast, small tasks
ollama run qwen2.5-coder:1.5b "write hello world in python"
```

Ollama serves an API at `http://localhost:11434`. The OpenAI-compatible path is `/v1`.

## 4.6 Optional: free Gemini API key

1. Go to https://aistudio.google.com and sign in with a Google account.
2. Click **Get API key** and create one.
3. Put it in `server/.env` as `AI_KEY`. **Never commit this file.**

## 4.7 Phone access setup. This can wait until step 14.

### Same Wi-Fi
With mirrored networking (4.2), allow the port through the Windows firewall. Run **PowerShell as Administrator**:
```powershell
New-NetFirewallRule -DisplayName "MyIDE dev 5173" -Direction Inbound -LocalPort 5173 -Protocol TCP -Action Allow
New-NetFirewallRule -DisplayName "MyIDE 4000"     -Direction Inbound -LocalPort 4000 -Protocol TCP -Action Allow
# Allow inbound connections to WSL in mirrored mode (Hyper-V firewall):
Set-NetFirewallHyperVVMSetting -Name '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -DefaultInboundAction Allow
```
Find the laptop's IP with `ipconfig` (Wi-Fi adapter → IPv4). On the phone, open `http://<that-ip>:5173`.

### From anywhere: Tailscale (free)
1. Install Tailscale on Windows (https://tailscale.com/download) and sign in.
2. Install the Tailscale app on the Android phone and sign in with the same account.
3. On the phone, open `http://<laptop-tailscale-name>:5173`. The name is shown in the Tailscale admin page.

Tailscale traffic is private and encrypted, and no ports are opened to the internet.

## 4.8 Keep the laptop awake while using it from the phone

Go to Windows Settings → System → Power → Screen and sleep → "When plugged in, put my device to sleep after: **Never**".

## 4.9 Setup checklist

- [ ] Ubuntu runs under WSL 2
- [ ] `.wslconfig` created, WSL restarted
- [ ] Node 22, npm, Git, ripgrep, Python 3 installed in Ubuntu
- [ ] Git identity configured
- [ ] VS Code + WSL extension working (`code .` opens from Ubuntu)
- [ ] (Step 10) Ollama installed, `qwen2.5-coder:7b` pulled
- [ ] (Step 14) Firewall rules or Tailscale set up, laptop sleep disabled
