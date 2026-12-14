# Deployment checklist — DAKRORY SUPERMARKET

- [ ] Create Cloudflare D1 database and copy its ID into wrangler.toml.
- [ ] Create KV namespace for image storage and copy its ID into wrangler.toml.
- [ ] Set ADMIN_HASH using the output of node hash.mjs with a strong password.
- [ ] Set SESSION_SECRET as a long random secret with wrangler secret put.
- [ ] Apply schema: npx wrangler d1 execute dakrory-db --remote --file=migrations/0001_initial.sql
- [ ] Run npm install and npm run check.
- [ ] Deploy with npx wrangler deploy.
- [ ] Open /admin, configure store contact, address, delivery fee, logo and hero.
- [ ] Test product creation, image upload, order placement, status change and cancellation/restock.
- [ ] Configure Cloudflare rate limiting for login and order endpoints before public launch.
