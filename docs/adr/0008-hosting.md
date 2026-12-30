# 8. Hosting

Date: 30 December 2026. Status: **open, needs the owner's choice**. Nothing is deployed.

## What it must do

Run the web app, the API and later a worker all the time; PostgreSQL 17 with `btree_gist` and
point-in-time recovery; daily encrypted backups with a restore rehearsed; quick from Accra.

## Options

| Option | For | Against |
|---|---|---|
| One platform for apps and database (such as Render, Railway or Fly.io) | Little to run yourself | Check recovery, region and price per provider |
| Managed database plus a separate app host | Stronger database guarantees | Two bills, and delay if they are far apart |
| One virtual server | Cheapest, full control | Backups, recovery and updates are your job |

Recommendation: one platform with a managed database in a western European region. Prices, regions
and recovery terms have **not** been checked; check them, and time requests from Accra, before choosing.
Choosing is needed before the first deployment, not before Phase 2.
