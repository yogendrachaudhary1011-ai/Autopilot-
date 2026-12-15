# API reference

The NestJS API uses the `/api` prefix. JSON request bodies are validated by shared Zod schemas where defined. Browser execution endpoints require a session; state-changing requests also pass the CSRF middleware.

## Authentication

| Method | Path                 | Purpose                                        |
| ------ | -------------------- | ---------------------------------------------- |
| GET    | `/api/setup/status`  | Check whether first-admin setup is required    |
| POST   | `/api/setup`         | Create the initial administrator and workspace |
| GET    | `/api/auth/me`       | Return the current user                        |
| POST   | `/api/auth/login`    | Start a session                                |
| POST   | `/api/auth/logout`   | Revoke the current session                     |
| POST   | `/api/auth/password` | Change password; other sessions are revoked    |

## Workspace user administration

| Method | Path                   | Purpose                                    |
| ------ | ---------------------- | ------------------------------------------ |
| GET    | `/api/admin/users`     | List workspace users (ADMIN)               |
| POST   | `/api/admin/users`     | Create a workspace user (ADMIN)            |
| PATCH  | `/api/admin/users/:id` | Change role or enable/disable user (ADMIN) |

## Automations and schedules

| Method | Path                         | Purpose                                           |
| ------ | ---------------------------- | ------------------------------------------------- |
| GET    | `/api/automations`           | Workspace-scoped list with search and pagination  |
| GET    | `/api/automations/:id`       | Read one automation in the current workspace      |
| POST   | `/api/automations`           | Create an automation (ADMIN/OPERATOR)             |
| PATCH  | `/api/automations/:id`       | Update an automation (ADMIN/OPERATOR)             |
| DELETE | `/api/automations/:id`       | Archive an automation (ADMIN/OPERATOR)            |
| POST   | `/api/automations/:id/start` | Persist and enqueue an execution (ADMIN/OPERATOR) |
| GET    | `/api/schedules`             | List workspace schedules                          |
| POST   | `/api/schedules`             | Add a cron schedule (ADMIN/OPERATOR)              |
| PATCH  | `/api/schedules/:id`         | Enable or pause a schedule (ADMIN/OPERATOR)       |
| DELETE | `/api/schedules/:id`         | Delete a schedule (ADMIN/OPERATOR)                |

Schedule create input is `{ "automationId": "…", "cron": "0 9 * * 1-5", "timezone": "Asia/Kathmandu" }`. Cron expressions use five fields and minute precision.

## Executions, workflows and health

| Method | Path                                        | Purpose                                            |
| ------ | ------------------------------------------- | -------------------------------------------------- |
| GET    | `/api/executions`                           | Workspace-scoped execution history                 |
| GET    | `/api/executions/:id`                       | Read an execution in the current workspace         |
| POST   | `/api/executions/:id/pause`                 | Pause (ADMIN/OPERATOR)                             |
| POST   | `/api/executions/:id/resume`                | Resume (ADMIN/OPERATOR)                            |
| POST   | `/api/executions/:id/stop`                  | Stop (ADMIN/OPERATOR)                              |
| GET    | `/api/executions/:id/artifacts/:artifactId` | Download authorized evidence                       |
| GET    | `/api/workflows`                            | List workflow versions in the current workspace    |
| POST   | `/api/workflows`                            | Save a validated workflow version (ADMIN/OPERATOR) |
| GET    | `/api/health`                               | Service health check                               |
| GET    | `/api/health/metrics`                       | Authenticated workspace and process metrics        |

Live Socket.IO events use the `/events` namespace. A client must authenticate with its session cookie and join an execution room after the API verifies workspace ownership.

This reference reflects implemented routes only. User administration, recorder APIs, network profiles, import/export, and other brief requirements do not have endpoints yet.
