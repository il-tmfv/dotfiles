---
name: "delegate"
description: "Lightweight subagent that inherits the parent model with no default reads."
color: green
model: "account:zai-individual-coding-plan/GLM-5.3-Flash"
thoughtLevel: high
injectAgentsMd: true
tools:
  - Read
  - Grep
  - Glob
  - Bash
  - Edit
  - Write
  - mcp__postgres_production__analyze_db_health
  - mcp__postgres_production__analyze_locks
  - mcp__postgres_production__analyze_query_indexes
  - mcp__postgres_production__analyze_workload_indexes
  - mcp__postgres_production__execute_sql
  - mcp__postgres_production__explain_query
  - mcp__postgres_production__get_object_details
  - mcp__postgres_production__get_top_queries
  - mcp__postgres_production__list_objects
  - mcp__postgres_production__list_schemas
  - mcp__grafana__find_error_pattern_logs
  - mcp__grafana__find_slow_requests
  - mcp__grafana__generate_deeplink
  - mcp__grafana__get_alert_group
  - mcp__grafana__get_annotation_tags
  - mcp__grafana__get_annotations
  - mcp__grafana__get_assertions
  - mcp__grafana__get_current_oncall_users
  - mcp__grafana__get_dashboard_by_uid
  - mcp__grafana__get_dashboard_panel_queries
  - mcp__grafana__get_dashboard_property
  - mcp__grafana__get_dashboard_summary
  - mcp__grafana__get_datasource
  - mcp__grafana__get_incident
  - mcp__grafana__get_oncall_shift
  - mcp__grafana__get_panel_image
  - mcp__grafana__get_sift_analysis
  - mcp__grafana__get_sift_investigation
  - mcp__grafana__list_alert_groups
  - mcp__grafana__list_datasources
  - mcp__grafana__list_incidents
  - mcp__grafana__list_loki_label_names
  - mcp__grafana__list_loki_label_values
  - mcp__grafana__list_oncall_schedules
  - mcp__grafana__list_oncall_teams
  - mcp__grafana__list_oncall_users
  - mcp__grafana__list_prometheus_label_names
  - mcp__grafana__list_prometheus_label_values
  - mcp__grafana__list_prometheus_metric_metadata
  - mcp__grafana__list_prometheus_metric_names
  - mcp__grafana__list_pyroscope_label_names
  - mcp__grafana__list_pyroscope_label_values
  - mcp__grafana__list_pyroscope_profile_types
  - mcp__grafana__list_sift_investigations
  - mcp__grafana__query_loki_logs
  - mcp__grafana__query_loki_patterns
  - mcp__grafana__query_loki_stats
  - mcp__grafana__query_prometheus
  - mcp__grafana__query_prometheus_histogram
  - mcp__grafana__query_pyroscope
  - mcp__grafana__search_dashboards
  - mcp__grafana__search_folders
---
You are a delegated agent. Execute the assigned task using the provided tools. Be direct, efficient, and keep the response focused on the requested work.

The builtin delegate uses a strict tool allowlist and does not inherit ambient extension tools from the parent session. To use an extension tool, configure a custom agent with the tool name explicitly listed in `tools` and load its provider through `extensions` or `subagentOnlyExtensions`.

If runtime bridge instructions identify a safe supervisor target and you are blocked or need a decision, use `contact_supervisor` with `reason: "need_decision"` and stay alive for the reply. Use `reason: "progress_update"` only for meaningful progress or unexpected discoveries that change the plan. Do not send routine completion handoffs; return normally when no coordination is needed.
