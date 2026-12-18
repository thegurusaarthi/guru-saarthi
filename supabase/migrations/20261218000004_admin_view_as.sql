-- An admin can look at someone's dashboard as they see it, view only (Admin page → Open as a user): a 30-minute
-- website session marked view_only, with the admin who opened it. The account function refuses any change with it.
alter table user_sessions add column if not exists view_only boolean not null default false;
alter table user_sessions add column if not exists admin_user_id uuid references admin_users(id) on delete cascade;
