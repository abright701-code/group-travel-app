# Group trip app (working name TBD)

Plan a shared trip, claim meals, merge groceries and settle up by household.

Web app first (installable, phone-width), wrapped for the app stores later.

## Stack
- Next.js 16 (App Router), TypeScript, client-side data with Supabase
- Supabase: Postgres with row-level security, email auth, realtime, storage (receipts)
- Hosted on Vercel; every push to `main` deploys

## Run locally
```
cp .env.example .env.local
npm install
npm run dev
npm test        # share weights, meal slots, dates
```

## Database
Migrations live in `supabase/migrations` and are applied in order to the `pitch-in` Supabase project.

## Status
Round 1: accounts, households (kids, birth dates, shares, food notes), trips, invite links, arrival and departure,
recurring blocks, meal times, Today, meal claiming (cook, order in, eat out), cleanup.
Next: ideas and Explore drafts, grocery list, expenses and settle-up.
