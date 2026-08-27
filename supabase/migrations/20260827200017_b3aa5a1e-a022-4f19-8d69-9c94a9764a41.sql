revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_view_detail(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_group_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.friends_leaderboard(text) from public, anon;
revoke all on function public.search_people(text) from public, anon;
grant execute on function public.friends_leaderboard(text) to authenticated;
grant execute on function public.search_people(text) to authenticated;