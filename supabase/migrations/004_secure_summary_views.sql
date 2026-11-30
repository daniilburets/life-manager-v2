BEGIN;
ALTER VIEW IF EXISTS public.task_time_summary_view SET (security_invoker = true);
ALTER VIEW IF EXISTS public.project_financials_view SET (security_invoker = true);
ALTER VIEW IF EXISTS public.account_balances_view SET (security_invoker = true);
ALTER VIEW IF EXISTS public.daily_metrics_summary SET (security_invoker = true);
ALTER VIEW IF EXISTS public.weekly_summary_view SET (security_invoker = true);
ALTER VIEW IF EXISTS public.monthly_summary_view SET (security_invoker = true);
REVOKE ALL ON public.task_time_summary_view, public.project_financials_view, public.account_balances_view, public.daily_metrics_summary, public.weekly_summary_view, public.monthly_summary_view FROM anon, PUBLIC;
COMMIT;
