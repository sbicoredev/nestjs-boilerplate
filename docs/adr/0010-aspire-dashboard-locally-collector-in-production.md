# 10. Aspire Dashboard locally, an OpenTelemetry Collector in production

Date: 2026-12-14

## Status

Accepted

## Context

Local development used an all-in-one Grafana container (Grafana, Loki, Tempo, Prometheus and an OTLP receiver). The app doesn't depend on any of them. It exports traces, metrics and optionally logs over standard OTLP, and production telemetry goes to a Grafana stack this repository doesn't provision. Locally we only need an OTLP receiver and a viewer.

Options considered:

- Keep the Grafana container. It works and matches production tooling, but runs four backends where a local viewer needs none of their query or alerting features.
- Run the Aspire Dashboard everywhere. Its documentation positions it for development and short-term diagnostics. It keeps telemetry in memory (or an unencrypted SQLite file), caps what it holds, and accepts OTLP from any sender unless an API key is set. That doesn't fit production retention, access control or alerting.
- Aspire Dashboard locally and your own Grafana stack in production. The app uses standard OTLP exporters and `OTEL_*` variables, so the backend is a deployment choice.

## Decision

We will run the standalone Aspire Dashboard (`mcr.microsoft.com/aspire/dashboard`, pinned to a patch version) as the local OTLP backend in `docker-compose.yaml`, published on `127.0.0.1` only.

In production the app will send OTLP/HTTP to an OpenTelemetry Collector that forwards to Tempo, Loki and Prometheus or Mimir. The Collector and backends are provisioned outside this repository. The app-side settings are in [Observability](../operations/observability.md#production).

## Consequences

Local setup is one container with nothing to configure, and its trace, log and metric views are enough to debug a request. Grafana, PromQL and LogQL are no longer available locally, so dashboards and alert rules can't be tried against the local stack.

The dashboard runs without a login and with an open OTLP endpoint. That is safe only while the ports stay bound to loopback and `AllowedHosts` is set.

Logs reach the dashboard only with `APP_LOG_SERVICE=opentelemetry`, which replaces console output.

The image moved from `mcr.microsoft.com/dotnet/aspire-dashboard` (still serving the 13.x line) to `mcr.microsoft.com/aspire/dashboard`. Dependabot's `docker-compose` ecosystem tracks the pinned tag.

Reopen this if the team needs to develop Grafana dashboards or alerts locally, or if a dashboard release changes the OTLP settings the compose file relies on.
