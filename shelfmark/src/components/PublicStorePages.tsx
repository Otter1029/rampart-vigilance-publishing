// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { PublicCatalogSearch } from "@/components/PublicCatalogSearch";
import { PoweredByPill } from "@/components/m6/PoweredByPill";
import { StorefrontHero } from "@/components/StorefrontHero";
import { publicHoursLines, type PublicStoreProfile } from "@/lib/store-profile";

const SOCIAL_LABEL: Record<string, string> = {
  website: "Website",
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  tiktok: "TikTok",
};

export function PublicStorefront({
  profile,
  showPoweredBy = true,
  poweredByUrl,
}: {
  profile: PublicStoreProfile;
  showPoweredBy?: boolean;
  poweredByUrl: string;
}) {
  const hours = publicHoursLines(profile);
  return (
    <main className="public-store">
      <StorefrontHero
        slug={profile.slug}
        displayName={profile.display_name}
        uploadedLogoUrl={profile.logo_url}
        tagline={profile.tagline}
        eyebrow="Bookstore"
      />
      <div className="public-store-actions">
        <a className="btn primary" href={`/s/${profile.slug}/about`}>About this store</a>
        <a className="btn" href={`/s/${profile.slug}/account`}>Reader account</a>
      </div>
      <PublicCatalogSearch storeSlug={profile.slug} />
      <section className="public-store-card">
        <h2>Visit</h2>
        <p>{profile.address}</p>
        {hours.length ? (
          <ul className="public-store-hours">
            {hours.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : null}
      </section>
      <PoweredByPill href={poweredByUrl} show={showPoweredBy} />
    </main>
  );
}

export function PublicStoreAbout({
  profile,
  showPoweredBy = true,
  poweredByUrl,
}: {
  profile: PublicStoreProfile;
  showPoweredBy?: boolean;
  poweredByUrl: string;
}) {
  const hours = publicHoursLines(profile);
  const social = Object.entries(profile.social).filter((entry): entry is [string, string] => Boolean(entry[1]));
  return (
    <main className="public-store">
      <p className="public-store-back"><a href={`/s/${profile.slug}`}>Back to {profile.display_name}</a></p>
      <StorefrontHero
        slug={profile.slug}
        displayName={profile.display_name}
        uploadedLogoUrl={profile.logo_url}
        tagline={profile.tagline}
        eyebrow="About the store"
      />
      {profile.about_text ? (
        <section className="public-store-card">
          <h2>Our story</h2>
          <p className="public-store-story">{profile.about_text}</p>
        </section>
      ) : null}
      <section className="public-store-card">
        <h2>Hours</h2>
        {hours.length ? (
          <ul className="public-store-hours">
            {hours.map((line) => <li key={line}>{line}</li>)}
          </ul>
        ) : <p>Hours are posted at the store.</p>}
      </section>
      <section className="public-store-card">
        <h2>Find us</h2>
        <p>{profile.address}</p>
        {profile.public_phone ? <p><a href={`tel:${profile.public_phone}`}>{profile.public_phone}</a></p> : null}
        {profile.public_email ? <p><a href={`mailto:${profile.public_email}`}>{profile.public_email}</a></p> : null}
      </section>
      {social.length ? (
        <section className="public-store-card">
          <h2>Online</h2>
          <ul className="public-store-social">
            {social.map(([key, href]) => (
              <li key={key}><a href={href} rel="noopener noreferrer">{SOCIAL_LABEL[key] || key}</a></li>
            ))}
          </ul>
        </section>
      ) : null}
      <PoweredByPill href={poweredByUrl} show={showPoweredBy} />
    </main>
  );
}
