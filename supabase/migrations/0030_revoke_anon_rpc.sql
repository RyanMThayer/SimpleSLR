-- 0030: stop anonymous callers from reaching SECURITY DEFINER functions.
--
-- Postgres grants EXECUTE on new functions to PUBLIC, and Supabase also
-- grants it to anon, so every RPC below was callable through
-- /rest/v1/rpc/<name> without signing in (Supabase advisor lint 0028).
-- Each function already checks auth.uid(), so an anonymous call did
-- nothing useful, but the surface should not be there at all.
--
-- What the app needs, checked against src/:
--   * Every .rpc() call runs with a signed-in user's session
--     (dashboard, project pages, /api/delete-account), so the
--     `authenticated` role keeps EXECUTE on the RPCs.
--   * is_member / is_owner / shares_project_with are used inside RLS
--     policies. All policies apply to `authenticated` only, so anon
--     never evaluates them.
--   * handle_new_user is only a trigger on auth.users. Triggers fire
--     regardless of EXECUTE grants, so nobody needs to call it directly.
--   * service_role keeps its own explicit grant (used by the admin client).
--
-- Safe to run more than once.

-- RPCs the signed-in app calls, plus the RLS helpers: signed-in only.
revoke execute on function public.claim_project_invites() from public, anon;
revoke execute on function public.create_project(text) from public, anon;
revoke execute on function public.delete_own_account() from public, anon;
revoke execute on function public.delete_reason_and_reset(uuid) from public, anon;
revoke execute on function public.find_similar_pairs(uuid, real) from public, anon;
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_owner(uuid) from public, anon;
revoke execute on function public.join_project_by_code(text) from public, anon;
revoke execute on function public.leave_project(uuid) from public, anon;
revoke execute on function public.merge_concepts(uuid, uuid) from public, anon;
revoke execute on function public.remove_project_member(uuid, uuid) from public, anon;
revoke execute on function public.reset_record_decisions(uuid, text) from public, anon;
revoke execute on function public.resolve_inclusion_code(uuid, text, uuid, boolean) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, text) from public, anon;
revoke execute on function public.shares_project_with(uuid) from public, anon;
revoke execute on function public.update_reason(uuid, text, boolean) from public, anon;

grant execute on function public.claim_project_invites() to authenticated;
grant execute on function public.create_project(text) to authenticated;
grant execute on function public.delete_own_account() to authenticated;
grant execute on function public.delete_reason_and_reset(uuid) to authenticated;
grant execute on function public.find_similar_pairs(uuid, real) to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;
grant execute on function public.join_project_by_code(text) to authenticated;
grant execute on function public.leave_project(uuid) to authenticated;
grant execute on function public.merge_concepts(uuid, uuid) to authenticated;
grant execute on function public.remove_project_member(uuid, uuid) to authenticated;
grant execute on function public.reset_record_decisions(uuid, text) to authenticated;
grant execute on function public.resolve_inclusion_code(uuid, text, uuid, boolean) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.shares_project_with(uuid) to authenticated;
grant execute on function public.update_reason(uuid, text, boolean) to authenticated;

-- Trigger-only function: nobody calls it over the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Note for later migrations: Postgres grants EXECUTE on every new
-- function to PUBLIC, so a new SECURITY DEFINER RPC needs its own
-- `revoke execute ... from public, anon;` line like the ones above.
