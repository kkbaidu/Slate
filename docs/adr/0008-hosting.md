# 8. Hosting

Date: 30 December 2026. Status: **Azure for Students, chosen by the owner for the pilot**. Nothing is deployed.

## What it must do

Run the web app, the API and later a worker all the time; PostgreSQL 17 with `btree_gist` and
point-in-time recovery; daily encrypted backups with a restore rehearsed; quick from Accra.

## Options

| Option | For | Against |
|---|---|---|
| One platform for apps and database (such as Render, Railway or Fly.io) | Little to run yourself | Check recovery, region and price per provider |
| Managed database plus a separate app host | Stronger database guarantees | Two bills, and delay if they are far apart |
| One virtual server | Cheapest, full control | Backups, recovery and updates are your job |

## Choice

The owner has no money for hosting. Azure for Students needs no card and gives 12 months of a small
server and a managed PostgreSQL with backups: one server running the web app and API behind Caddy,
and the managed database. See [the steps](../deploy-azure.md).

Accepted: the server is small (about 1GB), photos are not in the database backup, and Microsoft frames
the offer as for education and non-commercial research, so a paid service must move to a paid plan.
Speed from Accra has not been measured.
