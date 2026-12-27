# Trillion on your own free server

About 30 to 45 minutes, best done on the laptop. Everything here is free.

**The one rule that keeps it free:** never press **Upgrade** in Oracle. Oracle
says your card "will not be charged unless you upgrade your account"
([source](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm)).

## On a Chromebook, start here

Check these two first, because a school or work Chromebook may block them:

1. **Linux terminal:** Settings > **About ChromeOS** > **Developers** > **Linux
   development environment** > **Set up**. It takes about 10 minutes and ends with
   a terminal window.
2. **Tailscale:** install it from the **Play Store** and sign in.

Then make a key in the Linux terminal. This replaces downloading one from Oracle:

```bash
ssh-keygen -t rsa -b 4096 -f ~/.ssh/id_rsa -N ""
```

```bash
cat ~/.ssh/id_rsa.pub
```

The second command shows one long line starting with `ssh-rsa`. In step 2, under
**SSH keys**, choose **Paste public keys** and paste that whole line. It is safe to
share; the other file, `id_rsa`, is not. In step 3, connect with:

```bash
ssh ubuntu@YOUR-IP
```

To paste in the terminal, use Ctrl + Shift + V.

## 1. Make the three accounts ready

1. **Tailscale** (free Personal plan): sign up at <https://tailscale.com>, then
   install the app on your phone and laptop and sign in on both.
2. **Oracle Cloud**: sign up at <https://www.oracle.com/cloud/free/>. It asks for
   a card to check who you are. For **home region** pick **US West (Phoenix)** or
   **US West (San Jose)**. Choose carefully: the free server can only be made there.
3. **Netlify token**, so the server can copy your data. In Netlify: your picture >
   **User settings** > **Applications** > **Personal access tokens** > **New access
   token**. Give it the shortest expiry. Keep the page open; you paste it once, in
   step 3. Never put it in a chat.

## 2. Create the server

In Oracle: menu > **Compute** > **Instances** > **Create instance**.

| Setting | Choose |
| --- | --- |
| Name | `trillion` |
| Image | Change image > **Ubuntu** > 24.04 (not "Minimal") |
| Shape | Change shape > Virtual machine > **Ampere** > `VM.Standard.A1.Flex` |
| Size | **1 OCPU, 2 GB memory** |
| Networking | Leave as is, with a **public IPv4 address** |
| SSH keys | **Generate a key pair for me**, then **Save private key** (Chromebook: **Paste public keys**, see above) |

The shape should be marked **Always Free-eligible**. Press **Create**, wait for
**Running**, and copy the **Public IP address**.

Why so small: Oracle can take back servers it sees as idle, and for this type
that includes using under 20% of the memory. 2 GB is enough for Trillion and is
less likely to look idle than 12 GB would.

If it says **Out of capacity**, Oracle has no free machines at that moment. Try
another availability domain if there is one, or try again later in the day.

## 3. Install Trillion

On a Chromebook, connect as shown at the top. Otherwise open **Terminal** (Mac) or
**PowerShell** (Windows) and connect, using your own key file name and IP address:

```bash
ssh -i Downloads/YOUR-KEY.key ubuntu@YOUR-IP
```

If a Mac says the key's permissions are too open, run
`chmod 400 Downloads/YOUR-KEY.key` and connect again. Then paste this:

```bash
curl -fsSL https://raw.githubusercontent.com/babney03/trillion/claude/trillion-trading-agent-cxyybe/trillion-app/server/trillion.sh | sudo bash -s setup
```

It asks for three things:

1. **A link to open**, to add the server to your Tailscale.
2. **A PIN**, typed twice. It locks your journal and settings.
3. **The Netlify token.** It stays hidden and is not saved.

The first time, Tailscale may show one more link, to turn on https. Open it and
accept. (This puts the server's name, "trillion", and your Tailscale network name
in a public list of certificates. Nobody can open the app from that.)

It ends by showing your private address, like `https://trillion.something.ts.net`.
If anything stops it, run the same command again: it carries on.

## 4. Finish in the app

1. In the Tailscale admin console > **Machines**, open the menu beside `trillion`
   and choose **Disable key expiry**. Otherwise it signs itself out after 180 days.
2. Open the private address on the phone and laptop, with Tailscale on, and
   install it like before (Settings in Trillion shows how).
3. **Phone alerts:** turn them on again in the new app, and off in the old one.
4. **Obsidian:** press Disconnect in the **old** app's Settings first, then connect
   in the new one. Two Trillions must not write to one vault.
5. Delete the Netlify token.

From then on, log trades only in the new one. If you logged something in the old
one after copying, `sudo trillion import` copies everything again. That replaces
what is on the server; the version it replaces is kept.

## Looking after it

It updates itself every hour, backs itself up every day and starts again after a
restart. If you ever need them, connect as in step 3 and use:

| Command | What it does |
| --- | --- |
| `sudo trillion status` | Is it running, memory, disk, latest backup |
| `sudo trillion logs` | What it has been doing |
| `sudo trillion update` | Look for a new version now |
| `sudo trillion backup` | Back up now |
| `sudo trillion restore` | List the backups; add a name to go back to it |
| `sudo trillion set-pin` | Change the PIN |

Updates come from this project's GitHub branch, so anyone who can push to it can
change what runs on your server. Keep two-step sign-in on for GitHub. The backups
are on the same server, so if Oracle ever removes it they go with it.
