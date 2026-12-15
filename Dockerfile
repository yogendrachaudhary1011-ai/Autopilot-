FROM node:26.9.0-bookworm

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH

WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.29.0 --activate
COPY . .
ARG NEXT_PUBLIC_API_ORIGIN=http://localhost:3001
ARG NEXT_PUBLIC_ENABLE_FIXTURE=false
ENV NEXT_PUBLIC_API_ORIGIN=${NEXT_PUBLIC_API_ORIGIN}
ENV NEXT_PUBLIC_ENABLE_FIXTURE=${NEXT_PUBLIC_ENABLE_FIXTURE}
RUN pnpm install --frozen-lockfile \
    && pnpm db:generate \
    && pnpm build \
    && pnpm --filter @autopilot/worker exec playwright install --with-deps chromium

RUN useradd --create-home --uid 10001 autopilot \
    && mkdir -p /app/artifacts \
    && chown -R autopilot:autopilot /app/artifacts

USER autopilot
ENV NODE_ENV=production
