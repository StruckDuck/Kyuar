# Any Link

Free QR code force tool for magicians. Runs on Cloudflare Pages with a D1 database.

## Setup (one time)

1. In Cloudflare, go to Storage and Databases, then D1, and create a database (any name).
2. Open the database's Console tab, paste in all of `schema.sql`, and run it.
3. Open your Pages project, then Settings, then Bindings, and add a D1 database binding.
   The variable name must be `DB`. Pick the database from step 1.
4. Redeploy the project (Deployments, then the three dots, then Retry deployment).

## Layout

- `index.html` front page
- `panel/index.html` control panel
- `functions/[[path]].js` scan links: the first 4 characters are the room, the last 6 are the code
- `functions/api/` calls the control panel uses
- `schema.sql` database setup
