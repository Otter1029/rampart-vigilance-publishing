-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
-- Grants the tenant app role can use after FORCE RLS is enforced per request.

GRANT SELECT ON public.store_credit_balances, public.loyalty_points_balances, public.fundraiser_campaign_progress,
  public.widget_catalog_public, public.widget_store_profile_public TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_fundraiser_milestones(uuid, uuid) TO cypressbound_app, authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_fundraiser_perk(uuid, uuid) TO cypressbound_app, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cypressbound_app, authenticated;

-- © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
