# Project Guidelines

- Store account roles exclusively in `public.user_roles` using `public.app_role`; keep `public.perfis` limited to profile data so users cannot escalate privileges through editable profile fields.
- Keep authorization checks in database RLS policies and Edge Functions; interface visibility alone is not an authorization boundary.

- Preserve requisition ownership snapshots when deleting sector accounts; use nullable ownership and ON DELETE SET NULL so account deletion cannot cascade into history.
