# Administrator guide

## First administrator

Start the API and open the dashboard. When setup is required, create the first administrator with a unique email and a password of at least 14 characters. There are no permanent default administrator credentials.

## Workspace users

Open **Workspace users** from the account navigation. Administrators can create users as administrators, operators, or viewers; change roles; and disable or re-enable accounts. Disabling a user revokes their current sessions. The UI prevents self-disable, and the API prevents the last enabled administrator from being demoted or disabled.

New users receive a temporary password through the administrator's chosen secure channel. Do not send passwords through logs, screenshots, or an unprotected channel. Users can change their own password from **Account settings**; other sessions are revoked when they do.

Password recovery, account deletion, email verification, and an administrative session revocation screen are not implemented yet.

## Deployment controls

Generate and back up a private `AUTOPILOT_ENCRYPTION_KEY`; set private database and Valkey passwords; terminate TLS at a trusted proxy; and configure `TRUST_PROXY_HOPS` to match the real proxy chain. Keep database, Valkey, artifacts, and browser worker ports off the public internet. Review [deployment](DEPLOYMENT.md) and [security model](SECURITY_MODEL.md) before use.
