# Free visual search setup

## Scrape.do (primary)
- Register: https://dashboard.scrape.do/ — choose Free, not a paid trial.
- Product-specific allowance: 1,000 credits per month; Lens uses 10 credits per successful call, so at most 100 Lens calls/month if no other requests consume credits. Source: https://scrape.do/products/ready-api/google-lens-scraper/.
- In Vercel > soutu-pro > Settings > Environment Variables, set `SCRAPEDO_TOKEN` to the account token for Production and Preview, then redeploy. Treat it as a server secret. Do not put it in frontend code, a URL shared with users, a screenshot, or GitHub.

## SerpApi (optional backup)
- Register at https://serpapi.com/users/sign_up and remain on Free. Official allowance: 250 searches/month, shared with any product and supplier queries on the same account. Set `SERPAPI_KEY` as a Vercel server secret.
- The search endpoint uses Scrape.do first, or SerpApi when it is the only configured provider. A 429 response switches to the next configured provider; a valid empty result or ambiguous upstream error does not spend a second request. Both providers require an account token; there is no credential-free general-web reverse image index included here.

## Validation
- GET /api/image-search returns configured provider names (no key values); enabled=true indicates configuration, not a successful live search.
- Upload a non-confidential product image, click the in-site visual search button, and check that the result cards show the API provider, real source page, and any supplied full-image dimensions. A local image may be temporarily hosted via the existing Blob service; the selected provider receives the image URL.
- No automatic paid subscriptions or paid overage configuration are created. Remain on the providers' free plans; check their account dashboards for current quota, commercial terms, and applicable image/privacy policies. Public shared tokens can be exhausted by other visitors; do not treat the free allowance as unlimited. For high traffic, add durable rate limiting and access control before enabling public shared credentials.
- Existing manual engine links continue to work without these API keys. Keyword search remains separate from visual search.

API reference: https://scrape.do/documentation/google-scraper-api/lens/ and https://serpapi.com/google-lens-api.
