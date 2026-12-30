# SpendWise Migration Reconciliation Map

**Target Pre-Launch Dev Database:** `oxsnubephyhdpjrldzqz`  
**Last Verified:** 2026-12-30 (Phase 3B complete — 41/41 applied)

## Why Some Local Filenames Differ from Remote Versions

The Supabase MCP `apply_migration` tool assigns the **UTC wall-clock timestamp at apply time** as the version recorded in `supabase_migrations.schema_migrations`, rather than using the prefix of the local file in `supabase/migrations/`. Earlier Lovable-applied migrations also placed `atomic_mark_wishlist_bought` at `20261016134125` on the remote database while the local file is named `20261016170000_atomic_mark_wishlist_bought.sql`.

**Rules to prevent duplicate execution and preserve audit history:**

1. Never edit or rename previously applied files in `supabase/migrations/`.
2. Never mutate or delete rows in `supabase_migrations.schema_migrations`.
3. Never run `supabase db push` blindly against `oxsnubephyhdpjrldzqz` without first reconciling the 13 version mismatches below via `supabase migration repair --status applied <version>` (if you ever adopt Supabase CLI later).
4. Continue applying new migrations strictly via `spendwise-supabase_db / apply_migration` after inspecting `list_migrations`, and record each new local filename ↔ remote timestamp pair here.

## Complete Reconciliation Table (41 Local ↔ 41 Remote)

| #   | Local File (`supabase/migrations/`)                                 | Remote Version (`schema_migrations`) | Remote Name                                      | Status                    |
| :-- | :------------------------------------------------------------------ | :----------------------------------- | :----------------------------------------------- | :------------------------ |
| 1   | `20260827195953_56aab286-959a-477a-a633-2cb8f9352d98.sql`           | `20260827195953`                     | `56aab286-959a-477a-a633-2cb8f9352d98`           | Exact match               |
| 2   | `20260827200017_b3aa5a1e-a022-4f19-8d69-9c94a9764a41.sql`           | `20260827200017`                     | `b3aa5a1e-a022-4f19-8d69-9c94a9764a41`           | Exact match               |
| 3   | `20260901101951_8fdd7045-23f2-451b-a9f4-71857c390e40.sql`           | `20260901101951`                     | `8fdd7045-23f2-451b-a9f4-71857c390e40`           | Exact match               |
| 4   | `20260901102043_c86237ec-99c9-4d7e-83d3-0b301ca7f1db.sql`           | `20260901102043`                     | `c86237ec-99c9-4d7e-83d3-0b301ca7f1db`           | Exact match               |
| 5   | `20260901102131_2d141c29-667b-4b4d-b5cb-4d8dd5c3375d.sql`           | `20260901102131`                     | `2d141c29-667b-4b4d-b5cb-4d8dd5c3375d`           | Exact match               |
| 6   | `20260901102156_35263f7a-fb7e-458f-acbc-bfed455ff5f0.sql`           | `20260901102156`                     | `35263f7a-fb7e-458f-acbc-bfed455ff5f0`           | Exact match               |
| 7   | `20260903061913_756b1efb-0c7d-43c1-9576-f2a8f5139768.sql`           | `20260903061913`                     | `756b1efb-0c7d-43c1-9576-f2a8f5139768`           | Exact match               |
| 8   | `20260906051456_c522602d-d4f0-4048-a651-161b5c2c50c2.sql`           | `20260906051456`                     | `c522602d-d4f0-4048-a651-161b5c2c50c2`           | Exact match               |
| 9   | `20261014220000_guest_mode_server_enforcement.sql`                  | `20261014220000`                     | `guest_mode_server_enforcement`                  | Exact match               |
| 10  | `20261014230000_guest_profile_update_trigger.sql`                   | `20261014230000`                     | `guest_profile_update_trigger`                   | Exact match               |
| 11  | `20261015180000_grant_rls_helper_functions.sql`                     | `20261015180000`                     | `grant_rls_helper_functions`                     | Exact match               |
| 12  | `20261015190000_move_rls_helpers_to_private_schema.sql`             | `20261015190000`                     | `move_rls_helpers_to_private_schema`             | Exact match               |
| 13  | `20261016140000_demo_data_and_backdating_integrity.sql`             | `20261016140000`                     | `demo_data_and_backdating_integrity`             | Exact match               |
| 14  | `20261016150000_default_currency_inr.sql`                           | `20261016150000`                     | `default_currency_inr`                           | Exact match               |
| 15  | `20261016160000_plan_to_buy_wishlist.sql`                           | `20261016160000`                     | `plan_to_buy_wishlist`                           | Exact match               |
| 16  | `20261016170000_atomic_mark_wishlist_bought.sql`                    | `20261016134125`                     | `atomic_mark_wishlist_bought`                    | Same SQL; do not re-apply |
| 17  | `20261211180000_phase1a_security_hardening.sql`                     | `20261214144216`                     | `phase1a_security_hardening`                     | Applied via MCP           |
| 18  | `20261211180100_phase1a_profile_private_columns.sql`                | `20261214144254`                     | `phase1a_profile_private_columns`                | Applied via MCP           |
| 19  | `20261211180200_phase1a_friendships_update.sql`                     | `20261214144333`                     | `phase1a_friendships_update`                     | Applied via MCP           |
| 20  | `20261211180300_phase1a_profile_select_contract.sql`                | `20261214144342`                     | `phase1a_profile_select_contract`                | Applied via MCP           |
| 21  | `20261214200000_phase1a_seed_default_categories_and_privileges.sql` | `20261214144351`                     | `phase1a_seed_default_categories_and_privileges` | Applied via MCP           |
| 22  | `20261214210000_phase1b_rls_initplan_optimization.sql`              | `20261214145415`                     | `phase1b_rls_initplan_optimization`              | Applied via MCP           |
| 23  | `20261214220000_phase2a_ledger_schema.sql`                          | `20261214160126`                     | `phase2a_ledger_schema`                          | Applied via MCP           |
| 24  | `20261214220100_phase2a_ledger_rpcs.sql`                            | `20261214160202`                     | `phase2a_ledger_rpcs`                            | Applied via MCP           |
| 25  | `20261214220200_phase2a_ledger_composite_indexes.sql`               | `20261214160254`                     | `phase2a_ledger_composite_indexes`               | Applied via MCP           |
| 26  | `20261214220300_phase2a_view_privileges_hardening.sql`              | `20261214161113`                     | `phase2a_view_privileges_hardening`              | Applied via MCP           |
| 27  | `20261214220400_fix_handle_new_user_race.sql`                       | `20261214161330`                     | `fix_handle_new_user_race`                       | Applied via MCP           |
| 28  | `20261220201500_phase2c_user_preferences.sql`                       | `20261220144251`                     | `phase2c_user_preferences`                       | Applied via MCP           |
| 29  | `20261221100000_phase2e_enums.sql`                                  | `20261220153202`                     | `phase2e_enums`                                  | Applied via MCP           |
| 30  | `20261221100100_phase2e_schema_and_views.sql`                       | `20261220153254`                     | `phase2e_schema_and_views`                       | Applied via MCP           |
| 31  | `20261221100200_phase2e_rpcs_core.sql`                              | `20261220154057`                     | `phase2e_rpcs_core`                              | Applied via MCP           |
| 32  | `20261221100210_phase2e_rpcs_cards.sql`                             | `20261220154126`                     | `phase2e_rpcs_cards`                             | Applied via MCP           |
| 33  | `20261221100220_phase2e_rpcs_loans.sql`                             | `20261220154200`                     | `phase2e_rpcs_loans`                             | Applied via MCP           |
| 34  | `20261221100230_phase2e_composite_indexes.sql`                      | `20261220154223`                     | `phase2e_composite_indexes`                      | Applied via MCP           |
| 35  | `20261230130000_phase3a_recurring_prefs.sql`                        | `20261230081432`                     | `phase3a_recurring_prefs`                        | Applied via MCP           |
| 36  | `20261230130010_phase3a_recurring_table.sql`                        | `20261230081450`                     | `phase3a_recurring_table`                        | Applied via MCP           |
| 37  | `20261230130020_phase3a_recurring_rpcs.sql`                         | `20261230081511`                     | `phase3a_recurring_rpcs`                         | Applied via MCP           |
| 38  | `20261230133000_phase3b_investments_enum.sql`                       | `20261230082052`                     | `phase3b_investments_enum`                       | Applied via MCP           |
| 39  | `20261230133010_phase3b_investments_schema.sql`                     | `20261230082136`                     | `phase3b_investments_schema`                     | Applied via MCP           |
| 40  | `20261230133020_phase3b_investments_rpcs.sql`                       | `20261230082158`                     | `phase3b_investments_rpcs`                       | Applied via MCP           |
| 41  | `20261230133030_phase3b_investments_loss_fix.sql`                   | `20261230082242`                     | `phase3b_investments_loss_fix`                   | Applied via MCP           |
