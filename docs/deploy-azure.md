# Putting Slate on Azure (student offer)

Not yet done on a real Azure account: the settings and code are rehearsed with `pnpm hosted:check` on
one machine, the server scripts are not. Portal wording may differ a little.

## 1. Sign up

[Azure for Students](https://azure.microsoft.com/en-us/free/students/), with your university email.
No card. Set a budget alert in the portal (Cost Management), so credit does not run out unnoticed.

## 2. The server

Create a virtual machine:

- Image **Ubuntu Server 24.04 LTS (x64)**, size **B2ats_v2** (in the free services)
- Region: West Europe, or the nearest one your subscription allows
- Sign in with an SSH key; download it and keep it safe
- Inbound ports: 80 and 443 from anywhere, 22 **from your own IP only**

On its public IP address, set a **DNS name label**. The address is then
`NAME.REGION.cloudapp.azure.com`. A public IP may use a little of the credit.

## 3. The database

Create **Azure Database for PostgreSQL, flexible server**:

- Version **17**, compute **Burstable B1ms**, storage **32GB** (the free amounts), same region
- Administrator name `slateadmin`, with a long password you keep in a password manager
- Networking: allow only the server's public IP address
- Under **Server parameters**, set `azure.extensions` to `BTREE_GIST` and save
- Under **Databases**, add one called `slate`

Automatic backups are on by default; check the retention shows at least 7 days.

## 4. Install

Sign in to the server with `ssh`, then:

```bash
sudo git clone https://github.com/kkbaidu/Slate.git /opt/slate
```

```bash
cd /opt/slate && sudo bash deploy/setup.sh
```

```bash
sudo nano /etc/slate/env
```

Fill in the database host, the web address and, when you want texts, your Arkesel key and sender ID.

```bash
sudo bash deploy/update.sh
```

It asks for the database administrator password. The first build is slow on a small server.

## 5. Your shop

```bash
cd /opt/slate && sudo bash -c 'set -a; . /etc/slate/env; node scripts/hosted.ts owner'
```

Then sign in, set up the authenticator app, add services and people, and publish.

## Keep safe

- A copy of `NOTES_KEY` and `BETTER_AUTH_SECRET` from `/etc/slate/env`, somewhere other than the
  server. Without the notes key, client notes and saved Paystack keys cannot be read again.
- Shop photos are in `/var/lib/slate/uploads` and are **not** in the database backup.

## Later updates

```bash
cd /opt/slate && sudo -u slate git pull && sudo bash deploy/update.sh
```

Logs: `sudo journalctl -u slate-api -u slate-web -n 100`
