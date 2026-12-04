# MacPilot

Control your Mac from your phone over the internet: a native Swift menu bar agent on the Mac,
a web app (Nuxt PWA on Vercel), Supabase for sign-in and data, and Ably for realtime messages.

- What works today and what is still pending: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)
- Setting up Supabase, Ably and Vercel: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- Building the Mac agent: `cd apps/macos && swift build && scripts/build-mac-app.sh`
- Security model: [docs/SECURITY.md](docs/SECURITY.md)
