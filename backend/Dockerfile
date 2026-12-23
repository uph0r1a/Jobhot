# syntax=docker/dockerfile:1
# The API image (DEP-01): the ASP.NET Core API (.NET 10) in two stages, so the SDK, the source and the NuGet cache never reach the image that runs.
# The build context is the backend/ folder:
#
#   docker build -f backend/Dockerfile -t jobhot-api backend
#
# What the image is:
#   - runs as the non-root `app` user (UID in $APP_UID, set by the base image), listens on 8080 (ASPNETCORE_URLS=http://+:8080); nothing below port 1024 is needed
#   - HEALTHCHECK on /health/ready (the database must answer, see DatabaseHealthCheck); /health/live needs nothing and is for liveness probes
#   - NO secrets and no environment-specific values baked in: the connection string, Security__HashKey, DataProtection__KeysPath, Email__Smtp__* arrive at run time
#     (environment variables or `Section__Key_FILE=/run/secrets/...`, docs/configuration.md). In Production the API refuses to start without them (DEP-05).
#   - the key ring directory /var/lib/jobhot/keys exists and belongs to the app user, so a named volume mounted there is writable by it. Mount one and set
#     DataProtection__KeysPath=/var/lib/jobhot/keys; the image does not set it for you on purpose, because the start-up check that catches a forgotten
#     volume (tokens would all be lost at every redeploy) would then never fire.
#   - the same for uploaded CVs and avatars: /var/lib/jobhot/files exists and belongs to the app user; mount a named volume there and set
#     Storage__Path=/var/lib/jobhot/files (the API refuses to start in Production without it, and the files belong in the backup with the database dump).
#   - Alpine with ICU: the code normalises Vietnamese text (Input.Clean uses Unicode normalisation), which needs ICU, so globalization stays ON and the image
#     carries icu-libs and tzdata. wget (busybox) is what the HEALTHCHECK uses.
# The base images are pinned to exact versions (a tag moves only when you change it here, so a rebuild cannot silently change the runtime); bump them deliberately
# and rebuild to take .NET security patches (NEW-84 covers who watches for them).
# Tags (DEP-20): Microsoft publishes fixed runtime tags only with the Alpine version in them (`10.0.0-alpine3.22`); `10.0.0-alpine` is not one of them, and that was the
# likely first build failure (a public Dockerfile uses sdk:10.0.100-alpine3.22 with aspnet:10.0.0-alpine3.22; the MCR tag list shows 10.0-alpine and 10.0.301-alpine3.23). Not built here (no Docker daemon, no .NET SDK):
# scripts/smoke-api-image.sh builds it, starts it against a real MariaDB and checks it, and CI runs that (job `api-image`).
ARG DOTNET_SDK_TAG=10.0.100
ARG DOTNET_RUNTIME_TAG=10.0.0-alpine3.22

# ---- build: restore (cached while the project files do not change), then publish ----
FROM mcr.microsoft.com/dotnet/sdk:${DOTNET_SDK_TAG} AS build
WORKDIR /src
# global.json pins the SDK version the repository was built with; Directory.*.props carry the warnings-as-errors and the central package versions.
COPY global.json Directory.Build.props Directory.Packages.props ./
COPY src/JobHot.Domain/JobHot.Domain.csproj src/JobHot.Domain/
COPY src/JobHot.Application/JobHot.Application.csproj src/JobHot.Application/
COPY src/JobHot.Infrastructure/JobHot.Infrastructure.csproj src/JobHot.Infrastructure/
COPY src/JobHot.Api/JobHot.Api.csproj src/JobHot.Api/
RUN --mount=type=cache,target=/root/.nuget/packages dotnet restore src/JobHot.Api/JobHot.Api.csproj
COPY src ./src
# Framework-dependent and portable (the managed packages only), so one publish runs on the Alpine runtime. No apphost: the entry point is `dotnet JobHot.Api.dll`.
RUN --mount=type=cache,target=/root/.nuget/packages \
    dotnet publish src/JobHot.Api/JobHot.Api.csproj -c Release --no-restore -o /out /p:UseAppHost=false

# ---- runtime: ASP.NET Core and the published app, nothing else ----
FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET_RUNTIME_TAG} AS runtime
RUN apk add --no-cache icu-libs tzdata \
    && mkdir -p /var/lib/jobhot/keys /var/lib/jobhot/files \
    && chown "$APP_UID" /var/lib/jobhot/keys /var/lib/jobhot/files
ENV ASPNETCORE_URLS=http://+:8080 \
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false
WORKDIR /app
COPY --from=build /out ./
USER $APP_UID
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/health/ready || exit 1
ENTRYPOINT ["dotnet", "JobHot.Api.dll"]
