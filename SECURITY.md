# Security policy

AutoPilot Web is for websites and networks the operator is authorized to test or monitor. It does not include CAPTCHA bypass, anti-bot evasion, fingerprint spoofing, public proxy rotation, or artificial ad engagement.

The browser worker is an SSRF boundary. It must block loopback, private, link-local, multicast, IPv4-mapped, and cloud metadata destinations by default; validate every redirect and subresource; and re-check DNS answers to reduce rebinding exposure. Only explicit host allowlists are eligible for execution. Local fixture access is a development-only exception.

Do not expose the worker's browser debugging protocol or artifact directory publicly. Set strong random database and Valkey passwords, generate `AUTOPILOT_ENCRYPTION_KEY` from 32 random bytes, use TLS, and configure least-privilege database credentials. Preserve the encryption key with the database backups; losing it makes saved workflow fill values unrecoverable. The queue worker validates every HTTP request and WebSocket URL and applies Chromium DNS rules, but the current Compose bridge does not impose kernel-level IP egress filtering. Add host or orchestration network rules before running untrusted automation at scale. Never place credentials in logs or screenshots; workflows that fill values suppress screenshots.

Report security issues privately to the project maintainer. This initial policy is not a claim that the application has passed a security audit.
